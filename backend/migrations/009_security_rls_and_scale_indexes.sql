-- 1. Enable RLS on internal/admin tables currently exposed to Supabase PostgREST roles.
-- Existing policy `events_public_read_published` on `public.events` is preserved in schema
-- metadata, though revoking table privileges below supersedes direct PostgREST reads
-- because all public event listing/detail queries flow through the Express backend.
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

-- 2. Defense-in-depth: revoke all PostgREST anon/authenticated privileges on public tables
-- and sequences. Express connects as the database owner role (`postgres`, rolbypassrls = true)
-- and retains full access; `service_role` is intentionally left untouched.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.admins FROM anon;
        REVOKE ALL ON TABLE public.admin_sessions FROM anon;
        REVOKE ALL ON TABLE public.admin_activity_logs FROM anon;
        REVOKE ALL ON TABLE public.site_features FROM anon;
        REVOKE ALL ON TABLE public.schema_migrations FROM anon;
        REVOKE ALL ON TABLE public.events FROM anon;
        REVOKE ALL ON TABLE public.event_registrations FROM anon;
        REVOKE ALL ON TABLE public.members FROM anon;
        REVOKE ALL ON TABLE public.member_oauth_accounts FROM anon;
        REVOKE ALL ON TABLE public.member_sessions FROM anon;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

        IF pg_has_role(current_user, 'postgres', 'MEMBER') THEN
            ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
                REVOKE ALL ON TABLES FROM anon;
            ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
                REVOKE ALL ON SEQUENCES FROM anon;
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.admins FROM authenticated;
        REVOKE ALL ON TABLE public.admin_sessions FROM authenticated;
        REVOKE ALL ON TABLE public.admin_activity_logs FROM authenticated;
        REVOKE ALL ON TABLE public.site_features FROM authenticated;
        REVOKE ALL ON TABLE public.schema_migrations FROM authenticated;
        REVOKE ALL ON TABLE public.events FROM authenticated;
        REVOKE ALL ON TABLE public.event_registrations FROM authenticated;
        REVOKE ALL ON TABLE public.members FROM authenticated;
        REVOKE ALL ON TABLE public.member_oauth_accounts FROM authenticated;
        REVOKE ALL ON TABLE public.member_sessions FROM authenticated;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;

        IF pg_has_role(current_user, 'postgres', 'MEMBER') THEN
            ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
                REVOKE ALL ON TABLES FROM authenticated;
            ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
                REVOKE ALL ON SEQUENCES FROM authenticated;
        END IF;
    END IF;
END
$$;

-- 3. Composite & partial indexes for 2,000+ registration pagination, sorting, and lookups
CREATE INDEX IF NOT EXISTS idx_event_registrations_event_created
    ON public.event_registrations (event_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_event_registrations_created_id
    ON public.event_registrations (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_event_registrations_guest_email
    ON public.event_registrations (LOWER(user_email), created_at DESC)
    WHERE member_id IS NULL AND user_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_member_oauth_accounts_member_id
    ON public.member_oauth_accounts (member_id);

CREATE INDEX IF NOT EXISTS idx_events_active_order
    ON public.events (deleted_at, created_at DESC);
