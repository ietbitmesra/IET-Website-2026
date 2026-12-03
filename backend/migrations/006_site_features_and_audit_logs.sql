-- Reconstructed Migration 006: Website feature toggles & admin activity audit logs
-- Reconstructed strictly from repository transcript history (step 291) and verified
-- live PostgreSQL catalog evidence (columns, constraints, and indexes).
-- Recorded in production public.schema_migrations as id = 7 (2026-12-01T16:17:39.448Z).

CREATE TABLE IF NOT EXISTS public.site_features (
    key VARCHAR(100) PRIMARY KEY,
    label VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'sections',
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    is_important BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL DEFAULT 0,
    updated_by BIGINT REFERENCES public.admins(id) ON DELETE SET NULL,
    updated_by_email VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT site_features_category_check
        CHECK (category IN ('sections', 'events', 'registrations', 'recruitment'))
);

CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    admin_id BIGINT REFERENCES public.admins(id) ON DELETE SET NULL,
    actor_email VARCHAR(255) NOT NULL,
    actor_role VARCHAR(30) NOT NULL DEFAULT 'admin',
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address VARCHAR(64),
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at
    ON public.admin_activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_entity
    ON public.admin_activity_logs (entity_type, entity_id, created_at DESC);
