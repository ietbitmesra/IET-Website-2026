import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const migrationsDir = path.join(backendDir, 'migrations');
const rollbackSqlPath = path.join(migrationsDir, 'rollback', '010_011_rollback_unified_users.sql');

const dbUrl = process.env.DATABASE_URL || '';
const isIsolatedLocal =
    process.env.RUN_ISOLATED_SCALE_TESTS === 'true' &&
    Boolean(dbUrl) &&
    !/supabase/i.test(dbUrl) &&
    /^postgres(ql)?:\/\/[^@]*@?(127\.0\.0\.1|localhost)(:\d+)?\//i.test(dbUrl);

function runMigrateCli(args = []) {
    return execFileSync(
        process.execPath,
        [path.join(backendDir, 'scripts', 'migrate.js'), ...args],
        {
            cwd: backendDir,
            env: {
                ...process.env,
                DB_SSL: 'false',
            },
            encoding: 'utf8',
        }
    );
}

describe.skipIf(!isIsolatedLocal)('Isolated PG18 Phase 2A Unified Users Migration & Rollback Verification', () => {
    let pool;
    const expectedAdminPasswords = new Map();
    const expectedHashes = new Map();

    beforeAll(async () => {
        pool = new pg.Pool({ connectionString: dbUrl, ssl: false });

        // Reset public schema cleanly in isolated local test database & ensure anon/authenticated roles exist
        await pool.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                    CREATE ROLE anon NOLOGIN;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                    CREATE ROLE authenticated NOLOGIN;
                END IF;
            END
            $$;

            DROP SCHEMA public CASCADE;
            CREATE SCHEMA public;
            GRANT ALL ON SCHEMA public TO postgres;
            GRANT USAGE ON SCHEMA public TO anon, authenticated;
        `);
    }, 30000);

    afterAll(async () => {
        if (pool) {
            await pool.end().catch(() => {});
        }
    });

    it('reconstructs missing 006 schema accurately and enforces clean pre-009 through 012 migration order', async () => {
        const dryRunOut = runMigrateCli(['--dry-run']);

        // Confirm duplicate historical prefixes (002, 006) only warn cleanly, while 010 & 011 are non-destructive
        expect(dryRunOut).toContain('006_one_click_member_event_registration.sql');
        expect(dryRunOut).toContain('006_site_features_and_audit_logs.sql');
        expect(dryRunOut).toContain('009_security_rls_and_scale_indexes.sql');
        expect(dryRunOut).toContain('010_create_unified_users_schema.sql');
        expect(dryRunOut).toContain('011_backfill_unified_users_and_archives.sql');
        expect(dryRunOut).not.toMatch(/010_create_unified_users_schema\.sql \[WARN/);
        expect(dryRunOut).not.toMatch(/011_backfill_unified_users_and_archives\.sql \[WARN/);

        // Apply 001..008 sequentially first (matching production state before 009)
        const pre009Files = fs
            .readdirSync(migrationsDir)
            .filter((f) => /^\d+.*\.sql$/.test(f))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
            .filter((f) => Number.parseInt(f, 10) <= 8);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.schema_migrations (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL UNIQUE,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Simulate production permissive pre-009 defaults so 009 lockdown is also verified
        await pool.query(`
            ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
        `);

        for (const file of pre009Files) {
            const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
            await pool.query('BEGIN');
            await pool.query(sql);
            await pool.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file]);
            await pool.query('COMMIT');
        }

        // Verify reconstructed site_features and admin_activity_logs exact schema columns/FKs
        const sfColsRes = await pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'site_features'
            ORDER BY ordinal_position
        `);
        expect(sfColsRes.rows.map((r) => r.column_name)).toEqual([
            'key',
            'label',
            'description',
            'category',
            'is_enabled',
            'is_important',
            'display_order',
            'updated_by',
            'updated_by_email',
            'updated_at',
        ]);

        const logColsRes = await pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'admin_activity_logs'
            ORDER BY ordinal_position
        `);
        expect(logColsRes.rows.map((r) => r.column_name)).toEqual([
            'id',
            'admin_id',
            'actor_email',
            'actor_role',
            'action',
            'entity_type',
            'entity_id',
            'metadata',
            'ip_address',
            'user_agent',
            'created_at',
        ]);

        // Confirm pending queue shows exactly 009 through 012
        const pendingOut = runMigrateCli(['--dry-run']);
        expect(pendingOut).toContain('4 pending, 10 skipped');
    });

    it('migrates anonymized production-shaped counts cleanly, isolates conflict (admin 1 / member 3), and enforces triggers & RLS', async () => {
        // Seed 4 admins (id 1..4) with bcrypt cost 12 hashes
        const adminSeeds = [
            { id: 1, name: 'Admin One Shared', email: 'shared.lead.25@bitmesra.ac.in', pass: 'AdminOneSecret12!' },
            { id: 2, name: 'Admin Two', email: 'admin.two.25@bitmesra.ac.in', pass: 'AdminTwoSecret12!' },
            { id: 3, name: 'Admin Three', email: 'admin.three.24@bitmesra.ac.in', pass: 'AdminThreeSecret12!' },
            { id: 4, name: 'Admin Four', email: 'admin.four.25@bitmesra.ac.in', pass: 'AdminFourSecret12!' },
        ];

        for (const adm of adminSeeds) {
            const hash = await bcrypt.hash(adm.pass, 12);
            expectedAdminPasswords.set(adm.email, adm.pass);
            expectedHashes.set(adm.email, hash);
            await pool.query(
                `INSERT INTO public.admins (id, name, college_email, password_hash, role, is_active)
                 OVERRIDING SYSTEM VALUE
                 VALUES ($1, $2, $3, $4, 'admin', TRUE)`,
                [adm.id, adm.name, adm.email, hash]
            );
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('public.admins', 'id'), 4, TRUE)`);

        // Seed 12 site_features rows matching live counts
        for (let i = 1; i <= 12; i++) {
            await pool.query(
                `INSERT INTO public.site_features (key, label, description, category, display_order)
                 VALUES ($1, $2, $3, 'sections', $4)`,
                [`feature_${i}`, `Feature ${i}`, `Description ${i}`, i]
            );
        }

        // Seed 5 candidates using non-contiguous IDs {1, 2, 3, 4, 19} overlapping admins 1..4,
        // with member 3 sharing exact email with admin 1, and exercising all supported domain values.
        const binaryAvatar = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
        const memberSeeds = [
            {
                id: 1,
                name: 'Candidate One',
                email: 'cand.one.25@bitmesra.ac.in',
                hr: 'cand1_hr',
                roll: 'BTECH/10111/25',
                branch: 'CSE',
                domains: ['CP/DSA', 'Development'],
                avatarUrl: 'https://example.com/a1.png',
                avatarData: null,
                avatarMime: null,
            },
            {
                id: 2,
                name: 'Candidate Two',
                email: 'cand2@gmail.com',
                hr: 'cand2_hr',
                roll: null,
                branch: null,
                domains: ['Design'],
                avatarUrl: 'https://example.com/a2.png',
                avatarData: null,
                avatarMime: null,
            },
            {
                id: 3, // Shares email with Admin ID 1!
                name: 'Candidate Three Shared',
                email: 'shared.lead.25@bitmesra.ac.in',
                hr: 'shared_hr_3',
                roll: null,
                branch: null,
                domains: [],
                avatarUrl: null,
                avatarData: binaryAvatar,
                avatarMime: 'image/png',
            },
            {
                id: 4,
                name: 'Candidate Four',
                email: 'cand.four.24@bitmesra.ac.in',
                hr: 'cand4_hr',
                roll: 'BTECH/10444/24',
                branch: 'Chemical Engineering',
                domains: ['CP/DSA', 'Development', 'Design'],
                avatarUrl: 'https://example.com/a4.png',
                avatarData: null,
                avatarMime: null,
            },
            {
                id: 19, // Non-contiguous max ID = 19 matching live PG topology
                name: 'Candidate Nineteen',
                email: 'cand19@outlook.com',
                hr: 'cand19_hr',
                roll: null,
                branch: null,
                domains: [],
                avatarUrl: 'https://example.com/a19.png',
                avatarData: null,
                avatarMime: null,
            },
        ];

        for (const mem of memberSeeds) {
            await pool.query(
                `INSERT INTO public.members (
                    id, name, email, hacker_rank_id, roll_number, branch, domains,
                    avatar_url, avatar_data, avatar_mime_type
                 )
                 OVERRIDING SYSTEM VALUE
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                    mem.id,
                    mem.name,
                    mem.email,
                    mem.hr,
                    mem.roll,
                    mem.branch,
                    mem.domains,
                    mem.avatarUrl,
                    mem.avatarData,
                    mem.avatarMime,
                ]
            );
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('public.members', 'id'), 19, TRUE)`);

        // Seed 6 OAuth links: 3 Google + 3 GitHub (member 1 has both; member 3 has Google)
        await pool.query(`
            INSERT INTO public.member_oauth_accounts (provider, provider_user_id, member_id) VALUES
                ('google', 'g-sub-1', 1),
                ('github', 'gh-id-1', 1),
                ('google', 'g-sub-2', 2),
                ('google', 'g-sub-3-conflict', 3),
                ('github', 'gh-id-4', 4),
                ('github', 'gh-id-19', 19)
        `);

        // Seed 3 active events referencing admins 2, 3, 4 (3 created_by, 2 updated_by, 0 archived_by)
        await pool.query(`
            INSERT INTO public.events (
                id, title, slug, description, event_type, event_date, status,
                is_published, registration_enabled, created_by, updated_by
            )
            OVERRIDING SYSTEM VALUE
            VALUES
                (101, 'Event Alpha', 'event-alpha', 'Alpha desc', 'Hackathon', '2026-12-20', 'published', TRUE, TRUE, 2, 2),
                (102, 'Event Beta', 'event-beta', 'Beta desc', 'Workshop', '2026-12-21', 'published', TRUE, TRUE, 3, 4),
                (103, 'Event Gamma', 'event-gamma', 'Gamma desc', 'Contest', '2026-12-22', 'published', TRUE, TRUE, 4, NULL)
        `);
        await pool.query(`SELECT setval(pg_get_serial_sequence('public.events', 'id'), 103, TRUE)`);

        // Seed 9 event registrations: 3 for conflicting member 3, 3 for clean candidates, 3 guest
        await pool.query(`
            INSERT INTO public.event_registrations (event_id, member_id, data, user_email) VALUES
                (101, 3, '{"name":"Candidate Three Shared","email":"shared.lead.25@bitmesra.ac.in","hacker_rank_id":"shared_hr_3"}', 'shared.lead.25@bitmesra.ac.in'),
                (102, 3, '{"name":"Candidate Three Shared","email":"shared.lead.25@bitmesra.ac.in","hacker_rank_id":"shared_hr_3"}', 'shared.lead.25@bitmesra.ac.in'),
                (103, 3, '{"name":"Candidate Three Shared","email":"shared.lead.25@bitmesra.ac.in","hacker_rank_id":"shared_hr_3"}', 'shared.lead.25@bitmesra.ac.in'),
                (101, 1, '{"name":"Candidate One","email":"cand.one.25@bitmesra.ac.in","roll_no":"BTECH/10111/25","branch":"CSE"}', 'cand.one.25@bitmesra.ac.in'),
                (102, 4, '{"name":"Candidate Four","email":"cand.four.24@bitmesra.ac.in","roll_no":"BTECH/10444/24","branch":"Chemical Engineering"}', 'cand.four.24@bitmesra.ac.in'),
                (103, 19, '{"name":"Candidate Nineteen","email":"cand19@outlook.com"}', 'cand19@outlook.com'),
                (101, NULL, '{"name":"Guest One","email":"guest1@bitmesra.ac.in"}', 'guest1@bitmesra.ac.in'),
                (102, NULL, '{"name":"Guest Two","email":"guest2@bitmesra.ac.in"}', 'guest2@bitmesra.ac.in'),
                (103, NULL, '{"name":"Guest Three","email":"guest3@bitmesra.ac.in"}', 'guest3@bitmesra.ac.in')
        `);

        // Execute 009 -> 010 -> 011 -> 012 via migrate.js WITHOUT --allow-destructive
        const applyOut = runMigrateCli([]);
        expect(applyOut).toContain('4 applied, 10 skipped');

        // Re-check migrate.js --dry-run (idempotency -> 0 pending)
        const afterDryRun = runMigrateCli(['--dry-run']);
        expect(afterDryRun).toContain('0 pending, 14 skipped');

        // Verify unified users table counts, hashes, roles, lowercase normalization
        const usersRes = await pool.query(`
            SELECT id, name, email, password_hash, role, admin_level, is_active
            FROM public.users
            ORDER BY id ASC
        `);
        expect(usersRes.rows).toHaveLength(8);
        const migratedAdmins = usersRes.rows.filter((u) => u.role === 'admin');
        const migratedCandidates = usersRes.rows.filter((u) => u.role === 'candidate');
        expect(migratedAdmins).toHaveLength(4);
        expect(migratedCandidates).toHaveLength(4);
        expect(migratedAdmins.every((user) => user.admin_level === 1)).toBe(true);
        expect(migratedCandidates.every((user) => user.admin_level === null)).toBe(true);

        for (const u of migratedAdmins) {
            expect(u.password_hash).toBe(expectedHashes.get(u.email));
            expect(await bcrypt.compare(expectedAdminPasswords.get(u.email), u.password_hash)).toBe(true);
            expect(u.is_active).toBe(true);
        }
        for (const u of migratedCandidates) {
            expect(u.password_hash).toBeNull();
            expect(u.email).toBe(u.email.toLowerCase());
            expect(u.email).not.toBe('shared.lead.25@bitmesra.ac.in');
        }

        // Verify candidate ID 3 was NOT attached to admin ID 1
        const adminShared = migratedAdmins.find((a) => a.email === 'shared.lead.25@bitmesra.ac.in');
        expect(String(adminShared.id)).toBe('1');
        const [cpAdmin1, oaAdmin1, regAdmin1] = await Promise.all([
            pool.query('SELECT COUNT(*)::int AS cnt FROM public.candidate_profiles WHERE user_id = $1', [adminShared.id]),
            pool.query('SELECT COUNT(*)::int AS cnt FROM public.oauth_accounts WHERE user_id = $1', [adminShared.id]),
            pool.query('SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE user_id = $1', [adminShared.id]),
        ]);
        expect(cpAdmin1.rows[0].cnt).toBe(0);
        expect(oaAdmin1.rows[0].cnt).toBe(0);
        expect(regAdmin1.rows[0].cnt).toBe(0);

        // Verify candidate ID 3 profile, OAuth, and registration IDs safely preserved in isolated archive tables
        const archProfile = await pool.query('SELECT * FROM public.archived_duplicate_candidate_profiles');
        expect(archProfile.rows).toHaveLength(1);
        expect(Number(archProfile.rows[0].legacy_member_id)).toBe(3);
        expect(Number(archProfile.rows[0].conflict_admin_legacy_id)).toBe(1);
        expect(archProfile.rows[0].hacker_rank_id).toBe('shared_hr_3');
        expect(Buffer.compare(archProfile.rows[0].avatar_data, binaryAvatar)).toBe(0);
        expect(archProfile.rows[0].archived_registration_ids).toHaveLength(3);

        const archOauth = await pool.query('SELECT * FROM public.archived_duplicate_oauth_accounts');
        expect(archOauth.rows).toHaveLength(1);
        expect(archOauth.rows[0]).toMatchObject({ provider: 'google', provider_user_id: 'g-sub-3-conflict' });

        // Verify candidate ID 3 registrations keep user_id = NULL & untouched data/member_id=3
        const conflictRegs = await pool.query(
            `SELECT id, member_id, user_id, user_email, data
             FROM public.event_registrations
             WHERE member_id = 3
             ORDER BY event_id ASC`
        );
        expect(conflictRegs.rows).toHaveLength(3);
        for (const r of conflictRegs.rows) {
            expect(r.user_id).toBeNull();
            expect(r.user_email).toBe('shared.lead.25@bitmesra.ac.in');
            expect(r.data.hacker_rank_id).toBe('shared_hr_3');
        }

        // Verify non-conflicting candidates (4 profiles, 5 oauth links, 3 event_registrations.user_id)
        const [cpRes, oaRes, linkedRegsRes] = await Promise.all([
            pool.query('SELECT * FROM public.candidate_profiles ORDER BY user_id ASC'),
            pool.query('SELECT * FROM public.oauth_accounts ORDER BY provider, provider_user_id'),
            pool.query('SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE user_id IS NOT NULL'),
        ]);
        expect(cpRes.rows).toHaveLength(4);
        expect(oaRes.rows).toHaveLength(5);
        expect(linkedRegsRes.rows[0].cnt).toBe(3);

        // Verify triggers block candidate_profiles, oauth_accounts, and event_registrations.user_id for admin user
        await expect(
            pool.query(
                `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id) VALUES (1, 'bad_admin_profile')`
            )
        ).rejects.toMatchObject({ code: '23514' });

        await expect(
            pool.query(
                `INSERT INTO public.oauth_accounts (provider, provider_user_id, user_id) VALUES ('github', 'bad-gh', 1)`
            )
        ).rejects.toMatchObject({ code: '23514' });

        await expect(
            pool.query(
                `INSERT INTO public.event_registrations (event_id, user_id, data, user_email)
                 VALUES (101, 1, '{"name":"Bad"}', 'bad@bitmesra.ac.in')`
            )
        ).rejects.toMatchObject({ code: '23514' });

        // Verify role-change trigger blocks candidate -> admin when candidate owns profile / oauth / registration
        const candMapRes = await pool.query(
            `SELECT legacy_id, user_id FROM public.legacy_identity_map
             WHERE source_table = 'members' AND disposition = 'migrated_candidate'`
        );
        const candMap = new Map(candMapRes.rows.map((r) => [Number(r.legacy_id), Number(r.user_id)]));
        const cand2Uid = candMap.get(2); // owns profile + oauth (0 regs)
        const cand19Uid = candMap.get(19); // owns profile + oauth + 1 reg

        await expect(
            pool.query(`UPDATE public.users SET role = 'admin', password_hash = '$2b$12$dummyhashforcheckconstraintcheckconstraint1234567890' WHERE id = $1`, [cand2Uid])
        ).rejects.toMatchObject({ code: '23514' });

        // Delete profile only -> still blocked because oauth_accounts row exists
        await pool.query('DELETE FROM public.candidate_profiles WHERE user_id = $1', [cand2Uid]);
        await expect(
            pool.query(`UPDATE public.users SET role = 'admin', password_hash = '$2b$12$dummyhashforcheckconstraintcheckconstraint1234567890' WHERE id = $1`, [cand2Uid])
        ).rejects.toMatchObject({ code: '23514' });

        // Verify registration-only guard on cand19 (drop profile + oauth temporarily in a savepoint)
        await pool.query('BEGIN');
        await pool.query('DELETE FROM public.candidate_profiles WHERE user_id = $1', [cand19Uid]);
        await pool.query('DELETE FROM public.oauth_accounts WHERE user_id = $1', [cand19Uid]);
        await expect(
            pool.query(`UPDATE public.users SET role = 'admin', password_hash = '$2b$12$dummyhashforcheckconstraintcheckconstraint1234567890' WHERE id = $1`, [cand19Uid])
        ).rejects.toMatchObject({ code: '23514' });
        await pool.query('ROLLBACK');

        // Verify candidate_profiles domains CHECK rejects unsupported values and preserves existing values verbatim
        const cand4Uid = candMap.get(4);
        await expect(
            pool.query(`UPDATE public.candidate_profiles SET domains = ARRAY['CP / DSA']::TEXT[] WHERE user_id = $1`, [cand4Uid])
        ).rejects.toMatchObject({ code: '23514' });

        await expect(
            pool.query(`UPDATE public.users SET role = 'admin', email = 'bad@gmail.com', password_hash = '$2b$12$dummy' WHERE id = $1`, [cand4Uid])
        ).rejects.toMatchObject({ code: '23514' });

        await expect(
            pool.query(`INSERT INTO public.users (name, email, password_hash, role) VALUES ('NoPass', 'nopass.25@bitmesra.ac.in', NULL, 'admin')`)
        ).rejects.toMatchObject({ code: '23514' });

        const cand4Profile = await pool.query('SELECT domains FROM public.candidate_profiles WHERE user_id = $1', [cand4Uid]);
        expect(cand4Profile.rows[0].domains).toEqual(['CP/DSA', 'Development', 'Design']);

        // Restore cand2's profile before rollback test cleanly
        await pool.query(
            `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, domains)
             VALUES ($1, 'cand2_hr', ARRAY['Design']::TEXT[])`,
            [cand2Uid]
        );

        // Verify RLS enabled across all 17 tables & anon/authenticated denied 42501 on unified + internal tables
        const rlsRes = await pool.query(`
            SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'
            ORDER BY c.relname
        `);
        expect(rlsRes.rows).toHaveLength(17);
        for (const row of rlsRes.rows) {
            expect(row.rls_enabled).toBe(true);
        }

        const restrictedTables = [
            'users',
            'candidate_profiles',
            'oauth_accounts',
            'sessions',
            'legacy_identity_map',
            'archived_duplicate_candidate_profiles',
            'archived_duplicate_oauth_accounts',
            'admins',
            'members',
            'events',
            'event_registrations',
            'site_features',
            'admin_activity_logs',
        ];

        for (const roleName of ['anon', 'authenticated']) {
            for (const table of restrictedTables) {
                const c = await pool.connect();
                try {
                    await c.query('BEGIN');
                    await c.query(`SET LOCAL ROLE ${roleName}`);
                    await expect(c.query(`SELECT COUNT(*) FROM public.${table}`)).rejects.toMatchObject({ code: '42501' });
                    await c.query('ROLLBACK');
                } finally {
                    c.release();
                }
            }
        }
    });

    it('executes collision-safe rollback cleanly even after new unified admins, candidates, OAuth links, events, and registrations exist', async () => {
        // 1. Create a brand-new admin in unified users & use it across events, site_features, and admin_activity_logs
        const newAdminHash = await bcrypt.hash('PostMigrationAdmin12!', 12);
        const newAdminRes = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active, admin_level)
             VALUES ('Post Cutover Admin', 'post.admin.25@bitmesra.ac.in', $1, 'admin', TRUE, 1)
             RETURNING id`,
            [newAdminHash]
        );
        const postAdminUid = Number(newAdminRes.rows[0].id);

        const newEventRes = await pool.query(
            `INSERT INTO public.events (title, slug, description, event_type, event_date, status, is_published, registration_enabled, created_by, updated_by)
             VALUES ('Post Cutover Event', 'post-cutover-event', 'Created post migration', 'Workshop', '2026-12-25', 'published', TRUE, TRUE, $1, $1)
             RETURNING id`,
            [postAdminUid]
        );
        const postEventId = Number(newEventRes.rows[0].id);

        await pool.query(
            `UPDATE public.site_features SET is_enabled = FALSE, updated_by = $1, updated_by_email = 'post.admin.25@bitmesra.ac.in' WHERE key = 'feature_1'`,
            [postAdminUid]
        );
        await pool.query(
            `INSERT INTO public.admin_activity_logs (admin_id, actor_email, action, entity_type, entity_id)
             VALUES ($1, 'post.admin.25@bitmesra.ac.in', 'toggle_feature', 'site_feature', 'feature_1')`,
            [postAdminUid]
        );

        // 2. Create a brand-new candidate in unified users + profile + OAuth + registration
        const newCandRes = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ('Post Cutover Candidate', 'post.cand@gmail.com', NULL, 'candidate', TRUE)
             RETURNING id`
        );
        const postCandUid = Number(newCandRes.rows[0].id);

        await pool.query(
            `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, roll_number, branch, domains)
             VALUES ($1, 'post_cand_hr', 'BTECH/10901/25', 'IT', ARRAY['Development']::TEXT[])`,
            [postCandUid]
        );
        await pool.query(
            `INSERT INTO public.oauth_accounts (provider, provider_user_id, user_id)
             VALUES ('google', 'g-post-cand', $1)`,
            [postCandUid]
        );

        // 3. Update existing non-contiguous migrated candidate (legacy member 19 -> distinct users.id) + add OAuth + register for new event
        const map19Res = await pool.query(
            `SELECT user_id FROM public.legacy_identity_map WHERE source_table = 'members' AND legacy_id = 19`
        );
        const cand19Uid = Number(map19Res.rows[0].user_id);
        expect(cand19Uid).not.toBe(19); // Proves IDs are non-interchangeable!

        await pool.query(
            `UPDATE public.candidate_profiles
             SET roll_number = 'BTECH/10888/25', branch = 'ECE', domains = ARRAY['Design']::TEXT[]
             WHERE user_id = $1`,
            [cand19Uid]
        );
        await pool.query(
            `INSERT INTO public.oauth_accounts (provider, provider_user_id, user_id)
             VALUES ('github', 'gh-id-19-post', $1)`,
            [cand19Uid]
        );

        await pool.query(
            `INSERT INTO public.event_registrations (event_id, member_id, user_id, data, user_email) VALUES
             ($1, NULL, $2, '{"name":"Post Cutover Candidate","email":"post.cand@gmail.com"}', 'post.cand@gmail.com'),
             ($1, NULL, $3, '{"name":"Candidate Nineteen","email":"cand19@outlook.com","roll_no":"BTECH/10888/25"}', 'cand19@outlook.com')`,
            [postEventId, postCandUid, cand19Uid]
        );

        // 4. Execute verbatim rollback SQL script
        const rollbackSql = fs.readFileSync(rollbackSqlPath, 'utf8');
        await pool.query(rollbackSql);

        // 5. Verify unified tables, triggers, functions, and user_id column are cleanly removed
        const leftoverTables = await pool.query(`
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN ('users', 'candidate_profiles', 'oauth_accounts', 'sessions', 'legacy_identity_map', 'archived_duplicate_candidate_profiles', 'archived_duplicate_oauth_accounts')
        `);
        expect(leftoverTables.rows).toHaveLength(0);

        const userIdColLeft = await pool.query(`
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'event_registrations' AND column_name = 'user_id'
        `);
        expect(userIdColLeft.rows).toHaveLength(0);

        // 6. Verify collision-safe preservation of BOTH pre-migration AND post-migration records!
        const adminsAfter = await pool.query(`SELECT id, college_email, password_hash FROM public.admins ORDER BY id ASC`);
        expect(adminsAfter.rows).toHaveLength(5); // 4 original + 1 post-migration admin
        const rolledBackNewAdmin = adminsAfter.rows.find((a) => a.college_email === 'post.admin.25@bitmesra.ac.in');
        expect(rolledBackNewAdmin).toBeTruthy();
        expect(await bcrypt.compare('PostMigrationAdmin12!', rolledBackNewAdmin.password_hash)).toBe(true);

        // Verify post-migration event, site_features, and admin_activity_logs repointed to rolledBackNewAdmin.id
        const postEvAfter = await pool.query('SELECT created_by, updated_by FROM public.events WHERE id = $1', [postEventId]);
        expect(String(postEvAfter.rows[0].created_by)).toBe(String(rolledBackNewAdmin.id));

        const sfAfter = await pool.query(`SELECT updated_by FROM public.site_features WHERE key = 'feature_1'`);
        expect(String(sfAfter.rows[0].updated_by)).toBe(String(rolledBackNewAdmin.id));

        const logAfter = await pool.query('SELECT admin_id FROM public.admin_activity_logs');
        expect(String(logAfter.rows[0].admin_id)).toBe(String(rolledBackNewAdmin.id));

        // Verify legacy member 19 synced updates/OAuth/new registration WITHOUT colliding with users.id!
        const m19After = await pool.query('SELECT roll_number, branch, domains FROM public.members WHERE id = 19');
        expect(m19After.rows[0]).toEqual({
            roll_number: 'BTECH/10888/25',
            branch: 'ECE',
            domains: ['Design'],
        });

        const m19PostReg = await pool.query(
            `SELECT member_id FROM public.event_registrations WHERE event_id = $1 AND user_email = 'cand19@outlook.com'`,
            [postEventId]
        );
        expect(Number(m19PostReg.rows[0].member_id)).toBe(19);

        // Verify new candidate synced cleanly into members + member_oauth_accounts + registration
        const postCandMem = await pool.query(
            `SELECT id, hacker_rank_id, roll_number FROM public.members WHERE email = 'post.cand@gmail.com'`
        );
        expect(postCandMem.rows).toHaveLength(1);
        const rolledBackNewMemId = Number(postCandMem.rows[0].id);

        const postCandReg = await pool.query(
            `SELECT member_id FROM public.event_registrations WHERE event_id = $1 AND user_email = 'post.cand@gmail.com'`,
            [postEventId]
        );
        expect(Number(postCandReg.rows[0].member_id)).toBe(rolledBackNewMemId);

        // Verify conflicting candidate ID 3 kept untouched (member 3 + 3 historical registrations + Google OAuth)
        const m3Regs = await pool.query('SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE member_id = 3');
        const m3Oauth = await pool.query('SELECT provider FROM public.member_oauth_accounts WHERE member_id = 3');
        expect(m3Regs.rows[0].cnt).toBe(3);
        expect(m3Oauth.rows[0].provider).toBe('google');

        // 7. Confirm round-trip re-migration (010 through 012 again) succeeds cleanly after rollback!
        const reApplyOut = runMigrateCli([]);
        expect(reApplyOut).toContain('3 applied, 11 skipped');
    });
});
