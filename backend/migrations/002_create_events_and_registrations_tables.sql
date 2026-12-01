-- Migration 002: Create events and event registrations tables

CREATE TABLE IF NOT EXISTS public.events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    tagline VARCHAR(350),
    description TEXT NOT NULL,
    event_type VARCHAR(100) NOT NULL DEFAULT 'Event',
    banner_url TEXT,
    event_date VARCHAR(150) NOT NULL,
    venue VARCHAR(200) NOT NULL DEFAULT 'IET / BIT Mesra',
    status VARCHAR(50) NOT NULL DEFAULT 'live',
    google_sheet_url TEXT,
    custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by BIGINT REFERENCES public.admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_events_status ON public.events (status);
CREATE INDEX IF NOT EXISTS idx_events_slug ON public.events (slug);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON public.events (created_at DESC);

CREATE TABLE IF NOT EXISTS public.event_registrations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id BIGINT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    user_email VARCHAR(255),
    synced_to_sheet BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_event_registrations_event_id ON public.event_registrations (event_id);
CREATE INDEX IF NOT EXISTS idx_event_registrations_email ON public.event_registrations (event_id, user_email);
