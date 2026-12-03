-- Migration 011: Transactional backfill into unified users architecture + safe conflict archival (Phase 2A)
-- Preserves all legacy tables/data intact, handles overlapping PK IDs via legacy_identity_map,
-- and isolates conflicting admin/candidate email records without attaching candidate data to admin users.
-- DO NOT RUN ON PRODUCTION WITHOUT EXPLICIT APPROVAL AND ISOLATED VERIFICATION.

DO $$
DECLARE
    adm RECORD;
    mem RECORD;
    new_user_id BIGINT;
    conflict_user_id BIGINT;
    conflict_user_role VARCHAR(30);
    conflict_admin_legacy_id BIGINT;
    bad_domain_count INTEGER;
    invalid_admin_count INTEGER;
    dup_admin_email_count INTEGER;
    dup_member_email_count INTEGER;
    expected_admins INTEGER;
    actual_admins INTEGER;
    expected_members INTEGER;
    migrated_profiles INTEGER;
    archived_profiles INTEGER;
    expected_oauth INTEGER;
    migrated_oauth INTEGER;
    archived_oauth INTEGER;
    bad_ownership INTEGER;
BEGIN
    -- 1. Pre-flight invariant checks (fail fast without silent truncation/transformation)
    SELECT COUNT(*)::int INTO dup_admin_email_count
    FROM (
        SELECT LOWER(TRIM(college_email))
        FROM public.admins
        GROUP BY 1
        HAVING COUNT(*) > 1
    ) t;
    IF dup_admin_email_count > 0 THEN
        RAISE EXCEPTION 'Found % duplicate case-insensitive email(s) inside public.admins.', dup_admin_email_count;
    END IF;

    SELECT COUNT(*)::int INTO dup_member_email_count
    FROM (
        SELECT LOWER(TRIM(email))
        FROM public.members
        GROUP BY 1
        HAVING COUNT(*) > 1
    ) t;
    IF dup_member_email_count > 0 THEN
        RAISE EXCEPTION 'Found % duplicate case-insensitive email(s) inside public.members.', dup_member_email_count;
    END IF;

    SELECT COUNT(*)::int INTO invalid_admin_count
    FROM public.admins
    WHERE password_hash IS NULL
       OR LENGTH(TRIM(password_hash)) = 0
       OR role IS DISTINCT FROM 'admin'
       OR LOWER(TRIM(college_email)) NOT LIKE '%@bitmesra.ac.in';
    IF invalid_admin_count > 0 THEN
        RAISE EXCEPTION 'Found % admin record(s) violating non-null password/domain/role constraints.', invalid_admin_count;
    END IF;

    SELECT COUNT(*)::int INTO bad_domain_count
    FROM public.members
    WHERE NOT (COALESCE(domains, ARRAY[]::TEXT[]) <@ ARRAY['CP/DSA', 'Development', 'Design']::TEXT[]);
    IF bad_domain_count > 0 THEN
        RAISE EXCEPTION 'Found % member record(s) with unsupported domain values outside (CP/DSA, Development, Design).', bad_domain_count;
    END IF;

    -- 2. Backfill admins into public.users (role = 'admin'), preserving legacy IDs cleanly when free
    FOR adm IN
        SELECT * FROM public.admins ORDER BY id ASC
    LOOP
        IF EXISTS (
            SELECT 1 FROM public.legacy_identity_map lm
            WHERE lm.source_table = 'admins' AND lm.legacy_id = adm.id
        ) THEN
            CONTINUE;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = adm.id) THEN
            INSERT INTO public.users (
                id, name, email, password_hash, role, is_active, created_at, updated_at
            )
            OVERRIDING SYSTEM VALUE
            VALUES (
                adm.id,
                TRIM(adm.name),
                LOWER(TRIM(adm.college_email)),
                adm.password_hash,
                'admin',
                adm.is_active,
                adm.created_at,
                adm.created_at
            )
            RETURNING id INTO new_user_id;
        ELSE
            INSERT INTO public.users (
                name, email, password_hash, role, is_active, created_at, updated_at
            )
            VALUES (
                TRIM(adm.name),
                LOWER(TRIM(adm.college_email)),
                adm.password_hash,
                'admin',
                adm.is_active,
                adm.created_at,
                adm.created_at
            )
            RETURNING id INTO new_user_id;
        END IF;

        INSERT INTO public.legacy_identity_map (source_table, legacy_id, user_id, disposition)
        VALUES ('admins', adm.id, new_user_id, 'migrated_admin');
    END LOOP;

    -- Sync users identity sequence past max assigned admin ID before allocating candidate IDs
    PERFORM setval(
        pg_get_serial_sequence('public.users', 'id'),
        COALESCE((SELECT MAX(id) FROM public.users), 1),
        TRUE
    );

    -- 3. Process members: archive conflicts against admin emails; migrate clean candidates
    FOR mem IN
        SELECT * FROM public.members ORDER BY id ASC
    LOOP
        IF EXISTS (
            SELECT 1 FROM public.legacy_identity_map lm
            WHERE lm.source_table = 'members' AND lm.legacy_id = mem.id
        ) THEN
            CONTINUE;
        END IF;

        SELECT u.id, u.role INTO conflict_user_id, conflict_user_role
        FROM public.users u
        WHERE LOWER(u.email) = LOWER(TRIM(mem.email))
        LIMIT 1;

        IF FOUND THEN
            IF conflict_user_role <> 'admin' THEN
                RAISE EXCEPTION 'Unexpected email collision for member % against non-admin user % (role %).',
                    mem.id, conflict_user_id, conflict_user_role;
            END IF;

            SELECT lm.legacy_id INTO conflict_admin_legacy_id
            FROM public.legacy_identity_map lm
            WHERE lm.source_table = 'admins' AND lm.user_id = conflict_user_id
            LIMIT 1;

            IF conflict_admin_legacy_id IS NULL THEN
                RAISE EXCEPTION 'Missing legacy_identity_map entry for conflicting admin user %.', conflict_user_id;
            END IF;

            -- Preserve full candidate profile & OAuth metadata in isolated archive tables only
            INSERT INTO public.archived_duplicate_candidate_profiles (
                legacy_member_id, name, email, hacker_rank_id, roll_number, branch,
                leetcode_id, codeforces_id, github_profile_id, domains,
                avatar_url, avatar_data, avatar_mime_type,
                legacy_created_at, legacy_updated_at,
                conflict_admin_legacy_id, conflict_reason, archived_registration_ids
            )
            VALUES (
                mem.id,
                mem.name,
                LOWER(TRIM(mem.email)),
                mem.hacker_rank_id,
                mem.roll_number,
                mem.branch,
                mem.leetcode_id,
                mem.codeforces_id,
                mem.github_profile_id,
                COALESCE(mem.domains, ARRAY[]::TEXT[]),
                mem.avatar_url,
                mem.avatar_data,
                mem.avatar_mime_type,
                mem.created_at,
                mem.updated_at,
                conflict_admin_legacy_id,
                'shared_email_with_admin',
                COALESCE(
                    (SELECT ARRAY_AGG(er.id ORDER BY er.id)
                     FROM public.event_registrations er
                     WHERE er.member_id = mem.id),
                    ARRAY[]::BIGINT[]
                )
            )
            ON CONFLICT (legacy_member_id) DO NOTHING;

            INSERT INTO public.archived_duplicate_oauth_accounts (
                provider, provider_user_id, legacy_member_id, legacy_created_at
            )
            SELECT mo.provider, mo.provider_user_id, mem.id, mo.created_at
            FROM public.member_oauth_accounts mo
            WHERE mo.member_id = mem.id
            ON CONFLICT (provider, provider_user_id) DO NOTHING;

            -- Record conflict in map with user_id = NULL so candidate records NEVER link to admin user
            INSERT INTO public.legacy_identity_map (source_table, legacy_id, user_id, disposition)
            VALUES ('members', mem.id, NULL, 'archived_admin_email_conflict');
        ELSE
            INSERT INTO public.users (
                name, email, password_hash, role, is_active, created_at, updated_at
            )
            VALUES (
                TRIM(mem.name),
                LOWER(TRIM(mem.email)),
                NULL,
                'candidate',
                TRUE,
                mem.created_at,
                mem.updated_at
            )
            RETURNING id INTO new_user_id;

            INSERT INTO public.legacy_identity_map (source_table, legacy_id, user_id, disposition)
            VALUES ('members', mem.id, new_user_id, 'migrated_candidate');

            INSERT INTO public.candidate_profiles (
                user_id, hacker_rank_id, roll_number, branch,
                leetcode_id, codeforces_id, github_profile_id, domains,
                avatar_url, avatar_data, avatar_mime_type, created_at, updated_at
            )
            VALUES (
                new_user_id,
                mem.hacker_rank_id,
                mem.roll_number,
                mem.branch,
                mem.leetcode_id,
                mem.codeforces_id,
                mem.github_profile_id,
                COALESCE(mem.domains, ARRAY[]::TEXT[]),
                mem.avatar_url,
                mem.avatar_data,
                mem.avatar_mime_type,
                mem.created_at,
                mem.updated_at
            );

            INSERT INTO public.oauth_accounts (provider, provider_user_id, user_id, created_at)
            SELECT mo.provider, mo.provider_user_id, new_user_id, mo.created_at
            FROM public.member_oauth_accounts mo
            WHERE mo.member_id = mem.id
            ON CONFLICT (provider, provider_user_id) DO NOTHING;
        END IF;
    END LOOP;

    -- 4. Backfill event_registrations.user_id strictly for non-conflicting migrated candidates
    UPDATE public.event_registrations r
    SET user_id = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'members'
      AND lm.disposition = 'migrated_candidate'
      AND lm.legacy_id = r.member_id
      AND r.member_id IS NOT NULL
      AND r.user_id IS NULL;

    -- 5. Remap admin audit FKs on events, site_features, admin_activity_logs to public.users(id)
    ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_created_by_fkey;
    ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_updated_by_fkey;
    ALTER TABLE public.events DROP CONSTRAINT IF EXISTS events_archived_by_fkey;
    ALTER TABLE public.site_features DROP CONSTRAINT IF EXISTS site_features_updated_by_fkey;
    ALTER TABLE public.admin_activity_logs DROP CONSTRAINT IF EXISTS admin_activity_logs_admin_id_fkey;

    UPDATE public.events e
    SET created_by = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'admins'
      AND lm.legacy_id = e.created_by
      AND e.created_by IS DISTINCT FROM lm.user_id;

    UPDATE public.events e
    SET updated_by = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'admins'
      AND lm.legacy_id = e.updated_by
      AND e.updated_by IS DISTINCT FROM lm.user_id;

    UPDATE public.events e
    SET archived_by = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'admins'
      AND lm.legacy_id = e.archived_by
      AND e.archived_by IS DISTINCT FROM lm.user_id;

    UPDATE public.site_features sf
    SET updated_by = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'admins'
      AND lm.legacy_id = sf.updated_by
      AND sf.updated_by IS DISTINCT FROM lm.user_id;

    UPDATE public.admin_activity_logs al
    SET admin_id = lm.user_id
    FROM public.legacy_identity_map lm
    WHERE lm.source_table = 'admins'
      AND lm.legacy_id = al.admin_id
      AND al.admin_id IS DISTINCT FROM lm.user_id;

    ALTER TABLE public.events
        ADD CONSTRAINT events_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;
    ALTER TABLE public.events
        ADD CONSTRAINT events_updated_by_fkey
        FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
    ALTER TABLE public.events
        ADD CONSTRAINT events_archived_by_fkey
        FOREIGN KEY (archived_by) REFERENCES public.users(id) ON DELETE SET NULL;
    ALTER TABLE public.site_features
        ADD CONSTRAINT site_features_updated_by_fkey
        FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
    ALTER TABLE public.admin_activity_logs
        ADD CONSTRAINT admin_activity_logs_admin_id_fkey
        FOREIGN KEY (admin_id) REFERENCES public.users(id) ON DELETE SET NULL;

    -- 6. Post-backfill mathematical accounting assertions
    SELECT COUNT(*)::int INTO expected_admins FROM public.admins;
    SELECT COUNT(*)::int INTO actual_admins FROM public.users WHERE role = 'admin';
    IF actual_admins <> expected_admins THEN
        RAISE EXCEPTION 'Admin backfill count mismatch: expected %, got %.', expected_admins, actual_admins;
    END IF;

    SELECT COUNT(*)::int INTO expected_members FROM public.members;
    SELECT COUNT(*)::int INTO migrated_profiles FROM public.candidate_profiles;
    SELECT COUNT(*)::int INTO archived_profiles FROM public.archived_duplicate_candidate_profiles;
    IF migrated_profiles + archived_profiles <> expected_members THEN
        RAISE EXCEPTION 'Member accounting mismatch: migrated (%) + archived (%) <> legacy members (%).',
            migrated_profiles, archived_profiles, expected_members;
    END IF;

    SELECT COUNT(*)::int INTO expected_oauth FROM public.member_oauth_accounts;
    SELECT COUNT(*)::int INTO migrated_oauth FROM public.oauth_accounts;
    SELECT COUNT(*)::int INTO archived_oauth FROM public.archived_duplicate_oauth_accounts;
    IF migrated_oauth + archived_oauth <> expected_oauth THEN
        RAISE EXCEPTION 'OAuth accounting mismatch: migrated (%) + archived (%) <> legacy oauth (%).',
            migrated_oauth, archived_oauth, expected_oauth;
    END IF;

    SELECT COUNT(*)::int INTO bad_ownership
    FROM public.users u
    WHERE u.role = 'admin'
      AND (
          EXISTS (SELECT 1 FROM public.candidate_profiles cp WHERE cp.user_id = u.id)
          OR EXISTS (SELECT 1 FROM public.oauth_accounts oa WHERE oa.user_id = u.id)
          OR EXISTS (SELECT 1 FROM public.event_registrations er WHERE er.user_id = u.id)
      );
    IF bad_ownership > 0 THEN
        RAISE EXCEPTION 'Detected % admin user(s) holding candidate_profiles, oauth_accounts, or event_registrations.user_id!',
            bad_ownership;
    END IF;
END
$$;
