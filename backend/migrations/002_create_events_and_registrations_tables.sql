-- Migration 002: Create events table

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
    created_by BIGINT REFERENCES public.admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_events_status ON public.events (status);
CREATE INDEX IF NOT EXISTS idx_events_slug ON public.events (slug);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON public.events (created_at DESC);
