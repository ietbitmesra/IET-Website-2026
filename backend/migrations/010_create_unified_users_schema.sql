-- Migration 010: Expand schema for Unified Role-Based Authentication (Phase 2A)
-- Additive and non-destructive: preserves all legacy tables and data intact.
-- DO NOT RUN ON PRODUCTION WITHOUT EXPLICIT APPROVAL AND ISOLATED VERIFICATION.

-- 1. Canonical users identity table (role IN ('admin', 'candidate'))
CREATE TABLE IF NOT EXISTS public.users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NULL,
    role VARCHAR(30) NOT NULL DEFAULT 'candidate',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT users_role_check
        CHECK (role IN ('admin', 'candidate')),
    CONSTRAINT users_email_lowercase_check
        CHECK (email = LOWER(TRIM(email))),
    CONSTRAINT users_admin_credentials_check
        CHECK (
            role <> 'admin'
            OR (password_hash IS NOT NULL AND email LIKE '%@bitmesra.ac.in')
        )
);

CREATE INDEX IF NOT EXISTS idx_users_role_active
    ON public.users (role, is_active);

-- 2. Candidate-only profile table (1:1 for users with role = 'candidate')
CREATE TABLE IF NOT EXISTS public.candidate_profiles (
    user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    hacker_rank_id VARCHAR(100),
    roll_number VARCHAR(20),
    branch VARCHAR(100),
    leetcode_id VARCHAR(255),
    codeforces_id VARCHAR(255),
    github_profile_id VARCHAR(255),
    domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    avatar_url TEXT,
    avatar_data BYTEA,
    avatar_mime_type VARCHAR(32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT candidate_profiles_roll_number_format_check
        CHECK (roll_number IS NULL OR roll_number ~ '^BTECH/10[0-9]{3}/2[0-9]$'),
    CONSTRAINT candidate_profiles_domains_check
        CHECK (domains <@ ARRAY['CP/DSA', 'Development', 'Design']::TEXT[])
);

-- 3. Candidate-only OAuth identities table (1:N for users with role = 'candidate')
CREATE TABLE IF NOT EXISTS public.oauth_accounts (
    provider VARCHAR(16) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (provider, provider_user_id),
    CONSTRAINT oauth_accounts_provider_check
        CHECK (provider IN ('google', 'github'))
);

CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user_id
    ON public.oauth_accounts (user_id);

-- 4. Unified session table (connect-pg-simple compatible)
CREATE TABLE IF NOT EXISTS public.sessions (
    sid VARCHAR NOT NULL PRIMARY KEY,
    sess JSON NOT NULL,
    expire TIMESTAMP(6) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expire
    ON public.sessions (expire);

-- 5. Additive user_id FK on event_registrations (legacy member_id remains intact)
ALTER TABLE public.event_registrations
    ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_event_registrations_event_user
    ON public.event_registrations (event_id, user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_registrations_user_id
    ON public.event_registrations (user_id, created_at DESC)
    WHERE user_id IS NOT NULL;

-- 6. Explicit identity map + isolated duplicate-candidate archive tables (never linked to admin users)
CREATE TABLE IF NOT EXISTS public.legacy_identity_map (
    source_table VARCHAR(32) NOT NULL,
    legacy_id BIGINT NOT NULL,
    user_id BIGINT NULL REFERENCES public.users(id) ON DELETE SET NULL,
    disposition VARCHAR(64) NOT NULL,
    migrated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (source_table, legacy_id),
    CONSTRAINT legacy_identity_map_source_check
        CHECK (source_table IN ('admins', 'members')),
    CONSTRAINT legacy_identity_map_disposition_check
        CHECK (disposition IN ('migrated_admin', 'migrated_candidate', 'archived_admin_email_conflict'))
);

CREATE INDEX IF NOT EXISTS idx_legacy_identity_map_user_id
    ON public.legacy_identity_map (user_id)
    WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.archived_duplicate_candidate_profiles (
    legacy_member_id BIGINT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(254) NOT NULL,
    hacker_rank_id VARCHAR(100),
    roll_number VARCHAR(20),
    branch VARCHAR(100),
    leetcode_id VARCHAR(255),
    codeforces_id VARCHAR(255),
    github_profile_id VARCHAR(255),
    domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    avatar_url TEXT,
    avatar_data BYTEA,
    avatar_mime_type VARCHAR(32),
    legacy_created_at TIMESTAMPTZ,
    legacy_updated_at TIMESTAMPTZ,
    conflict_admin_legacy_id BIGINT NOT NULL,
    conflict_reason VARCHAR(100) NOT NULL DEFAULT 'shared_email_with_admin',
    archived_registration_ids BIGINT[] NOT NULL DEFAULT ARRAY[]::BIGINT[],
    archived_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.archived_duplicate_oauth_accounts (
    provider VARCHAR(16) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    legacy_member_id BIGINT NOT NULL REFERENCES public.archived_duplicate_candidate_profiles(legacy_member_id) ON DELETE CASCADE,
    legacy_created_at TIMESTAMPTZ,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (provider, provider_user_id),
    CONSTRAINT archived_duplicate_oauth_provider_check
        CHECK (provider IN ('google', 'github'))
);

-- 7. Database role-ownership triggers & role-transition guard
CREATE OR REPLACE FUNCTION public.enforce_candidate_role_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    target_role VARCHAR(30);
BEGIN
    IF NEW.user_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT role INTO target_role
    FROM public.users
    WHERE id = NEW.user_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced user % does not exist in public.users.', NEW.user_id
            USING ERRCODE = '23503';
    END IF;

    IF target_role IS DISTINCT FROM 'candidate' THEN
        RAISE EXCEPTION 'Only candidate accounts (role = ''candidate'') may own records in %.%.',
            TG_TABLE_SCHEMA, TG_TABLE_NAME
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_candidate_profiles_enforce_role ON public.candidate_profiles;
CREATE TRIGGER trg_candidate_profiles_enforce_role
    BEFORE INSERT OR UPDATE OF user_id ON public.candidate_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_candidate_role_ownership();

DROP TRIGGER IF EXISTS trg_oauth_accounts_enforce_role ON public.oauth_accounts;
CREATE TRIGGER trg_oauth_accounts_enforce_role
    BEFORE INSERT OR UPDATE OF user_id ON public.oauth_accounts
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_candidate_role_ownership();

DROP TRIGGER IF EXISTS trg_event_registrations_enforce_candidate_user ON public.event_registrations;
CREATE TRIGGER trg_event_registrations_enforce_candidate_user
    BEFORE INSERT OR UPDATE OF user_id ON public.event_registrations
    FOR EACH ROW
    WHEN (NEW.user_id IS NOT NULL)
    EXECUTE FUNCTION public.enforce_candidate_role_ownership();

CREATE OR REPLACE FUNCTION public.guard_user_role_change_from_candidate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.role = 'candidate' AND NEW.role IS DISTINCT FROM 'candidate' THEN
        IF EXISTS (SELECT 1 FROM public.candidate_profiles cp WHERE cp.user_id = NEW.id) THEN
            RAISE EXCEPTION 'Cannot change user % role from candidate to % while candidate_profiles record exists.',
                NEW.id, NEW.role
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (SELECT 1 FROM public.oauth_accounts oa WHERE oa.user_id = NEW.id) THEN
            RAISE EXCEPTION 'Cannot change user % role from candidate to % while oauth_accounts records exist.',
                NEW.id, NEW.role
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (SELECT 1 FROM public.event_registrations er WHERE er.user_id = NEW.id) THEN
            RAISE EXCEPTION 'Cannot change user % role from candidate to % while event_registrations.user_id links exist.',
                NEW.id, NEW.role
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_guard_role_change ON public.users;
CREATE TRIGGER trg_users_guard_role_change
    BEFORE UPDATE OF role ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_user_role_change_from_candidate();

-- 8. Supabase PostgREST RLS & privilege lockdown for all newly created tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_identity_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archived_duplicate_candidate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archived_duplicate_oauth_accounts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.users FROM anon;
        REVOKE ALL ON TABLE public.candidate_profiles FROM anon;
        REVOKE ALL ON TABLE public.oauth_accounts FROM anon;
        REVOKE ALL ON TABLE public.sessions FROM anon;
        REVOKE ALL ON TABLE public.legacy_identity_map FROM anon;
        REVOKE ALL ON TABLE public.archived_duplicate_candidate_profiles FROM anon;
        REVOKE ALL ON TABLE public.archived_duplicate_oauth_accounts FROM anon;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.users FROM authenticated;
        REVOKE ALL ON TABLE public.candidate_profiles FROM authenticated;
        REVOKE ALL ON TABLE public.oauth_accounts FROM authenticated;
        REVOKE ALL ON TABLE public.sessions FROM authenticated;
        REVOKE ALL ON TABLE public.legacy_identity_map FROM authenticated;
        REVOKE ALL ON TABLE public.archived_duplicate_candidate_profiles FROM authenticated;
        REVOKE ALL ON TABLE public.archived_duplicate_oauth_accounts FROM authenticated;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    END IF;
END
$$;
