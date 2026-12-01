-- Migration 005: Event CRUD lifecycle, publish & registration toggles, capacity & soft-delete support

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_time VARCHAR(100),
    ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS registration_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS registration_start_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS registration_end_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS max_capacity INTEGER,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_by BIGINT REFERENCES public.admins(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.admins(id) ON DELETE SET NULL;

-- Normalize legacy status values and backfill publish/registration state without data loss
UPDATE public.events
SET
    is_published = CASE
        WHEN status IN ('live', 'upcoming', 'published', 'past', 'completed') THEN TRUE
        ELSE FALSE
    END,
    registration_enabled = CASE
        WHEN status IN ('live', 'upcoming', 'published')
             AND jsonb_array_length(COALESCE(custom_fields, '[]'::jsonb)) > 0 THEN TRUE
        ELSE FALSE
    END,
    status = CASE
        WHEN status IN ('live', 'upcoming') THEN 'published'
        WHEN status = 'past' THEN 'completed'
        WHEN status IN ('draft', 'published', 'completed', 'cancelled') THEN status
        ELSE 'draft'
    END;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'events_status_check'
          AND conrelid = 'public.events'::regclass
    ) THEN
        ALTER TABLE public.events
            ADD CONSTRAINT events_status_check
            CHECK (status IN ('draft', 'published', 'completed', 'cancelled'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'events_max_capacity_check'
          AND conrelid = 'public.events'::regclass
    ) THEN
        ALTER TABLE public.events
            ADD CONSTRAINT events_max_capacity_check
            CHECK (max_capacity IS NULL OR max_capacity > 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'events_registration_window_check'
          AND conrelid = 'public.events'::regclass
    ) THEN
        ALTER TABLE public.events
            ADD CONSTRAINT events_registration_window_check
            CHECK (
                registration_start_at IS NULL
                OR registration_end_at IS NULL
                OR registration_end_at > registration_start_at
            );
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_events_published_deleted
    ON public.events (is_published, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_deleted_at
    ON public.events (deleted_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_event_registrations_event_email
    ON public.event_registrations (event_id, LOWER(user_email))
    WHERE user_email IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_event_registration_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    ev RECORD;
    current_count INTEGER;
BEGIN
    SELECT id, status, is_published, registration_enabled,
           registration_start_at, registration_end_at, max_capacity, deleted_at
    INTO ev
    FROM public.events
    WHERE id = NEW.event_id
    FOR UPDATE;

    IF NOT FOUND OR ev.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Event not found or archived.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT ev.is_published OR ev.status <> 'published' THEN
        RAISE EXCEPTION 'Registrations are not open for this event.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT ev.registration_enabled THEN
        RAISE EXCEPTION 'Registrations are currently closed for this event.' USING ERRCODE = 'P0001';
    END IF;

    IF ev.registration_start_at IS NOT NULL AND CURRENT_TIMESTAMP < ev.registration_start_at THEN
        RAISE EXCEPTION 'Registrations have not opened yet.' USING ERRCODE = 'P0001';
    END IF;

    IF ev.registration_end_at IS NOT NULL AND CURRENT_TIMESTAMP > ev.registration_end_at THEN
        RAISE EXCEPTION 'Registration deadline has passed.' USING ERRCODE = 'P0001';
    END IF;

    IF ev.max_capacity IS NOT NULL THEN
        SELECT COUNT(*)::int
        INTO current_count
        FROM public.event_registrations
        WHERE event_id = NEW.event_id;

        IF current_count >= ev.max_capacity THEN
            RAISE EXCEPTION 'Event registration capacity has been reached.' USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_event_registration_rules ON public.event_registrations;

CREATE TRIGGER trg_enforce_event_registration_rules
    BEFORE INSERT ON public.event_registrations
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_event_registration_rules();
