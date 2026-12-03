-- Collision-safe rollback for unified authentication and admin levels (migrations 010 through 012).
-- Legacy administrator accounts have no level field, so rolling back discards the assigned levels.
-- Safe even after new admins, candidates, profiles, OAuth accounts, events,
-- site_features updates, admin_activity_logs, or event_registrations were created
-- in unified mode. Uses explicit ID mapping tables — never assumes ID equality.

BEGIN;

CREATE TEMP TABLE _rollback_admin_map (
    user_id BIGINT PRIMARY KEY,
    legacy_admin_id BIGINT NOT NULL UNIQUE
) ON COMMIT DROP;

CREATE TEMP TABLE _rollback_member_map (
    user_id BIGINT PRIMARY KEY,
    legacy_member_id BIGINT NOT NULL UNIQUE
) ON COMMIT DROP;

DO $$
DECLARE
    adm_rec RECORD;
    cand_rec RECORD;
    mapped_legacy_id BIGINT;
    inserted_legacy_id BIGINT;
BEGIN
    -- 1. Map existing and newly created admin users back to public.admins
    FOR adm_rec IN
        SELECT * FROM public.users WHERE role = 'admin' ORDER BY id ASC
    LOOP
        SELECT lm.legacy_id INTO mapped_legacy_id
        FROM public.legacy_identity_map lm
        WHERE lm.source_table = 'admins' AND lm.user_id = adm_rec.id
        LIMIT 1;

        IF mapped_legacy_id IS NOT NULL THEN
            UPDATE public.admins
            SET name = adm_rec.name,
                college_email = adm_rec.email,
                password_hash = adm_rec.password_hash,
                is_active = adm_rec.is_active
            WHERE id = mapped_legacy_id;

            INSERT INTO _rollback_admin_map (user_id, legacy_admin_id)
            VALUES (adm_rec.id, mapped_legacy_id);
        ELSE
            SELECT id INTO inserted_legacy_id
            FROM public.admins
            WHERE LOWER(college_email) = LOWER(adm_rec.email)
            LIMIT 1;

            IF inserted_legacy_id IS NULL THEN
                INSERT INTO public.admins (name, college_email, password_hash, role, is_active, created_at)
                VALUES (adm_rec.name, LOWER(TRIM(adm_rec.email)), adm_rec.password_hash, 'admin', adm_rec.is_active, adm_rec.created_at)
                RETURNING id INTO inserted_legacy_id;
            ELSE
                UPDATE public.admins
                SET name = adm_rec.name,
                    password_hash = adm_rec.password_hash,
                    is_active = adm_rec.is_active
                WHERE id = inserted_legacy_id;
            END IF;

            INSERT INTO _rollback_admin_map (user_id, legacy_admin_id)
            VALUES (adm_rec.id, inserted_legacy_id);
        END IF;
    END LOOP;

    -- 2. Map existing and newly created candidate users + profiles back to public.members
    FOR cand_rec IN
        SELECT usr.*,
               cp.hacker_rank_id, cp.roll_number, cp.branch,
               cp.leetcode_id, cp.codeforces_id, cp.github_profile_id,
               cp.domains, cp.avatar_url, cp.avatar_data, cp.avatar_mime_type,
               cp.updated_at AS profile_updated_at
        FROM public.users usr
        LEFT JOIN public.candidate_profiles cp ON cp.user_id = usr.id
        WHERE usr.role = 'candidate'
        ORDER BY usr.id ASC
    LOOP
        SELECT lm.legacy_id INTO mapped_legacy_id
        FROM public.legacy_identity_map lm
        WHERE lm.source_table = 'members'
          AND lm.disposition = 'migrated_candidate'
          AND lm.user_id = cand_rec.id
        LIMIT 1;

        IF mapped_legacy_id IS NOT NULL THEN
            UPDATE public.members
            SET name = cand_rec.name,
                email = LOWER(TRIM(cand_rec.email)),
                hacker_rank_id = cand_rec.hacker_rank_id,
                roll_number = cand_rec.roll_number,
                branch = cand_rec.branch,
                leetcode_id = cand_rec.leetcode_id,
                codeforces_id = cand_rec.codeforces_id,
                github_profile_id = cand_rec.github_profile_id,
                domains = COALESCE(cand_rec.domains, ARRAY[]::TEXT[]),
                avatar_url = cand_rec.avatar_url,
                avatar_data = cand_rec.avatar_data,
                avatar_mime_type = cand_rec.avatar_mime_type,
                updated_at = COALESCE(cand_rec.profile_updated_at, cand_rec.updated_at, CURRENT_TIMESTAMP)
            WHERE id = mapped_legacy_id;

            INSERT INTO _rollback_member_map (user_id, legacy_member_id)
            VALUES (cand_rec.id, mapped_legacy_id);
        ELSE
            SELECT id INTO inserted_legacy_id
            FROM public.members
            WHERE LOWER(email) = LOWER(TRIM(cand_rec.email))
            LIMIT 1;

            IF inserted_legacy_id IS NULL THEN
                INSERT INTO public.members (
                    name, email, hacker_rank_id, roll_number, branch,
                    leetcode_id, codeforces_id, github_profile_id, domains,
                    avatar_url, avatar_data, avatar_mime_type, created_at, updated_at
                )
                VALUES (
                    cand_rec.name, LOWER(TRIM(cand_rec.email)),
                    cand_rec.hacker_rank_id, cand_rec.roll_number, cand_rec.branch,
                    cand_rec.leetcode_id, cand_rec.codeforces_id, cand_rec.github_profile_id,
                    COALESCE(cand_rec.domains, ARRAY[]::TEXT[]),
                    cand_rec.avatar_url, cand_rec.avatar_data, cand_rec.avatar_mime_type,
                    cand_rec.created_at, COALESCE(cand_rec.profile_updated_at, cand_rec.updated_at, CURRENT_TIMESTAMP)
                )
                RETURNING id INTO inserted_legacy_id;
            ELSE
                UPDATE public.members
                SET name = cand_rec.name,
                    hacker_rank_id = COALESCE(cand_rec.hacker_rank_id, hacker_rank_id),
                    roll_number = COALESCE(cand_rec.roll_number, roll_number),
                    branch = COALESCE(cand_rec.branch, branch),
                    leetcode_id = COALESCE(cand_rec.leetcode_id, leetcode_id),
                    codeforces_id = COALESCE(cand_rec.codeforces_id, codeforces_id),
                    github_profile_id = COALESCE(cand_rec.github_profile_id, github_profile_id),
                    domains = COALESCE(cand_rec.domains, domains, ARRAY[]::TEXT[]),
                    avatar_url = COALESCE(cand_rec.avatar_url, avatar_url),
                    avatar_data = COALESCE(cand_rec.avatar_data, avatar_data),
                    avatar_mime_type = COALESCE(cand_rec.avatar_mime_type, avatar_mime_type),
                    updated_at = COALESCE(cand_rec.profile_updated_at, cand_rec.updated_at, CURRENT_TIMESTAMP)
                WHERE id = inserted_legacy_id;
            END IF;

            INSERT INTO _rollback_member_map (user_id, legacy_member_id)
            VALUES (cand_rec.id, inserted_legacy_id);
        END IF;
    END LOOP;
END
$$;

-- 3. Back-sync new or updated candidate OAuth links into public.member_oauth_accounts
INSERT INTO public.member_oauth_accounts (provider, provider_user_id, member_id, created_at)
SELECT oa.provider, oa.provider_user_id, rm.legacy_member_id, oa.created_at
FROM public.oauth_accounts oa
JOIN _rollback_member_map rm ON rm.user_id = oa.user_id
ON CONFLICT (provider, provider_user_id) DO UPDATE
SET member_id = EXCLUDED.member_id;

-- 4. Back-sync event_registrations.user_id -> member_id via collision-safe _rollback_member_map
UPDATE public.event_registrations r
SET member_id = rm.legacy_member_id
FROM _rollback_member_map rm
WHERE r.user_id = rm.user_id
  AND (r.member_id IS DISTINCT FROM rm.legacy_member_id);

-- 5. Repoint admin audit FKs safely from users(id) -> public.admins(id) using _rollback_admin_map
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_created_by_fkey;
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_updated_by_fkey;
ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_archived_by_fkey;
ALTER TABLE public.site_features DROP CONSTRAINT IF EXISTS site_features_updated_by_fkey;
ALTER TABLE public.admin_activity_logs DROP CONSTRAINT IF EXISTS admin_activity_logs_admin_id_fkey;

UPDATE public.events e
SET created_by = am.legacy_admin_id
FROM _rollback_admin_map am
WHERE e.created_by = am.user_id
  AND e.created_by IS DISTINCT FROM am.legacy_admin_id;

UPDATE public.events e
SET updated_by = am.legacy_admin_id
FROM _rollback_admin_map am
WHERE e.updated_by = am.user_id
  AND e.updated_by IS DISTINCT FROM am.legacy_admin_id;

UPDATE public.events e
SET archived_by = am.legacy_admin_id
FROM _rollback_admin_map am
WHERE e.archived_by = am.user_id
  AND e.archived_by IS DISTINCT FROM am.legacy_admin_id;

UPDATE public.site_features sf
SET updated_by = am.legacy_admin_id
FROM _rollback_admin_map am
WHERE sf.updated_by = am.user_id
  AND sf.updated_by IS DISTINCT FROM am.legacy_admin_id;

UPDATE public.admin_activity_logs al
SET admin_id = am.legacy_admin_id
FROM _rollback_admin_map am
WHERE al.admin_id = am.user_id
  AND al.admin_id IS DISTINCT FROM am.legacy_admin_id;

ALTER TABLE public.events
    ADD CONSTRAINT events_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.admins(id) ON DELETE SET NULL;
ALTER TABLE public.events
    ADD CONSTRAINT events_updated_by_fkey
    FOREIGN KEY (updated_by) REFERENCES public.admins(id) ON DELETE SET NULL;
ALTER TABLE public.events
    ADD CONSTRAINT events_archived_by_fkey
    FOREIGN KEY (archived_by) REFERENCES public.admins(id) ON DELETE SET NULL;
ALTER TABLE public.site_features
    ADD CONSTRAINT site_features_updated_by_fkey
    FOREIGN KEY (updated_by) REFERENCES public.admins(id) ON DELETE SET NULL;
ALTER TABLE public.admin_activity_logs
    ADD CONSTRAINT admin_activity_logs_admin_id_fkey
    FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE SET NULL;

-- 6. Drop 010/011 triggers, indexes, user_id column, and unified tables cleanly
DROP TRIGGER IF EXISTS trg_users_guard_role_change ON public.users;
DROP TRIGGER IF EXISTS trg_event_registrations_enforce_candidate_user ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_oauth_accounts_enforce_role ON public.oauth_accounts;
DROP TRIGGER IF EXISTS trg_candidate_profiles_enforce_role ON public.candidate_profiles;

DROP INDEX IF EXISTS public.uq_event_registrations_event_user;
DROP INDEX IF EXISTS public.idx_event_registrations_user_id;

ALTER TABLE public.event_registrations DROP COLUMN IF EXISTS user_id;

DROP TABLE IF EXISTS public.archived_duplicate_oauth_accounts;
DROP TABLE IF EXISTS public.archived_duplicate_candidate_profiles;
DROP TABLE IF EXISTS public.legacy_identity_map;
DROP TABLE IF EXISTS public.sessions;
DROP TABLE IF EXISTS public.oauth_accounts;
DROP TABLE IF EXISTS public.candidate_profiles;
DROP TABLE IF EXISTS public.users;

DROP FUNCTION IF EXISTS public.guard_user_role_change_from_candidate();
DROP FUNCTION IF EXISTS public.enforce_candidate_role_ownership();

DELETE FROM public.schema_migrations
WHERE name IN (
    '010_create_unified_users_schema.sql',
    '011_backfill_unified_users_and_archives.sql',
    '012_add_admin_levels.sql'
);

COMMIT;
