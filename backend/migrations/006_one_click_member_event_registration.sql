-- Migration 006: Link event registrations to authenticated member accounts and harden Supabase RLS

ALTER TABLE public.event_registrations
    ADD COLUMN IF NOT EXISTS member_id BIGINT REFERENCES public.members(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_event_registrations_event_member
    ON public.event_registrations (event_id, member_id)
    WHERE member_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_registrations_member_id
    ON public.event_registrations (member_id, created_at DESC)
    WHERE member_id IS NOT NULL;

-- Harden Supabase PostgREST Data API tables while keeping Express (postgres role with rolbypassrls = true) unaffected
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_oauth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_sessions ENABLE ROW LEVEL SECURITY;

-- Keep published non-archived events readable if ever accessed via Supabase anon/authenticated roles
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'events'
          AND policyname = 'events_public_read_published'
    ) THEN
        CREATE POLICY events_public_read_published
            ON public.events
            FOR SELECT
            TO anon, authenticated
            USING (
                is_published = TRUE
                AND deleted_at IS NULL
                AND status <> 'draft'
            );
    END IF;
END
$$;
