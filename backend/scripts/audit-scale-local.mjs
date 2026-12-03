import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');

function assertLocalIsolation() {
    const dbUrl = process.env.DATABASE_URL || '';
    if (!dbUrl) {
        throw new Error('DATABASE_URL must be explicitly set to a local PostgreSQL instance (e.g. 127.0.0.1:55432).');
    }
    const parsed = new URL(dbUrl);
    if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) || /supabase/i.test(dbUrl)) {
        throw new Error(`REFUSING TO RUN against non-local database host "${parsed.hostname}".`);
    }
    if (!process.env.SESSION_SECRET) {
        process.env.SESSION_SECRET = 'isolated-audit-benchmark-secret-min-32-chars!';
    }
    process.env.DB_SSL = 'false';
    return parsed;
}

const parsedUrl = assertLocalIsolation();
const baseAdminUrl = new URL(parsedUrl.toString());
baseAdminUrl.pathname = '/postgres';

const targetDbName = parsedUrl.pathname.replace(/^\//, '') || 'iet_audit_bench';
if (!/^[a-z0-9_]+$/i.test(targetDbName) || targetDbName === 'postgres') {
    throw new Error(`Use a dedicated scratch database name (not "postgres"), got "${targetDbName}".`);
}

async function resetScratchDatabase() {
    const adminPool = new pg.Pool({ connectionString: baseAdminUrl.toString(), ssl: false });
    try {
        await adminPool.query(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [targetDbName]
        );
        await adminPool.query(`DROP DATABASE IF EXISTS "${targetDbName}"`);
        await adminPool.query(`CREATE DATABASE "${targetDbName}"`);
    } finally {
        await adminPool.end();
    }
}

async function main() {
    console.log('=== Step 1: Reset isolated scratch database ===');
    await resetScratchDatabase();

    const pool = new pg.Pool({ connectionString: parsedUrl.toString(), ssl: false, max: 20 });

    try {
        // Simulate Supabase PostgREST roles (real site_features & admin_activity_logs come from 006)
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
            GRANT USAGE ON SCHEMA public TO anon, authenticated;
        `);

        console.log('=== Step 2: Test migrate.js --dry-run ===');
        const dryRunOut = execFileSync(
            process.execPath,
            [path.join(backendDir, 'scripts', 'migrate.js'), '--dry-run'],
            {
                cwd: backendDir,
                env: { ...process.env },
                encoding: 'utf8',
            }
        );
        console.log(dryRunOut.trim());

        console.log('=== Step 3: Verify destructive SQL safety block without --allow-destructive ===');
        const tmpScriptsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iet-migrate-safety-'));
        const tmpMigrations = path.join(tmpScriptsRoot, 'migrations');
        const tmpScripts = path.join(tmpScriptsRoot, 'scripts');
        const tmpSrcConfig = path.join(tmpScriptsRoot, 'src', 'config');
        fs.mkdirSync(tmpMigrations, { recursive: true });
        fs.mkdirSync(tmpScripts, { recursive: true });
        fs.mkdirSync(tmpSrcConfig, { recursive: true });
        fs.writeFileSync(path.join(tmpScriptsRoot, 'package.json'), JSON.stringify({ type: 'module' }), 'utf8');
        fs.symlinkSync(path.join(backendDir, 'node_modules'), path.join(tmpScriptsRoot, 'node_modules'));
        fs.copyFileSync(path.join(backendDir, 'scripts', 'migrate.js'), path.join(tmpScripts, 'migrate.js'));
        fs.copyFileSync(path.join(backendDir, 'src', 'config', 'db.js'), path.join(tmpSrcConfig, 'db.js'));
        fs.writeFileSync(
            path.join(tmpMigrations, '001_destructive_probe.sql'),
            'DROP TABLE IF EXISTS public.site_features;\n',
            'utf8'
        );
        let destructiveBlocked = false;
        try {
            execFileSync(process.execPath, [path.join(tmpScripts, 'migrate.js')], {
                cwd: tmpScriptsRoot,
                env: { ...process.env },
                encoding: 'utf8',
                stdio: 'pipe',
            });
        } catch (err) {
            const output = `${err.stdout || ''}\n${err.stderr || ''}`;
            destructiveBlocked = /Safety block on unapplied destructive migration/i.test(output);
        } finally {
            fs.rmSync(tmpScriptsRoot, { recursive: true, force: true });
        }
        if (!destructiveBlocked) {
            throw new Error('migrate.js failed to block destructive unapplied DDL!');
        }
        console.log('Verified: migrate.js blocked destructive unapplied DROP TABLE without --allow-destructive.');

        console.log('=== Step 4: Apply 001..008, simulate permissive Supabase grants, then apply 009..011 ===');
        const migrationFiles = fs
            .readdirSync(path.join(backendDir, 'migrations'))
            .filter((f) => /^\d+.*\.sql$/.test(f))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

        const pre009Files = migrationFiles.filter((f) => Number.parseInt(f, 10) < 9);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.schema_migrations (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL UNIQUE,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        for (const file of pre009Files) {
            const sql = fs.readFileSync(path.join(backendDir, 'migrations', file), 'utf8');
            await pool.query('BEGIN');
            await pool.query(sql);
            await pool.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file]);
            await pool.query('COMMIT');
            console.log(`Applied pre-009: ${file}`);
        }
        await pool.query(`
            INSERT INTO public.site_features (key, label, description, category, is_enabled)
            VALUES ('events_enabled', 'Events Section', 'Public event listings', 'events', TRUE)
            ON CONFLICT (key) DO NOTHING;
        `);

        // Simulate Supabase default schema privileges exposing tables to PostgREST anon/authenticated
        await pool.query(`
            GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
            GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
        `);

        // Confirm pre-009 exposure exists on unprotected tables
        const pre009Check = await (async () => {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                await client.query('SET LOCAL ROLE anon');
                const res = await client.query('SELECT key FROM public.site_features LIMIT 1');
                await client.query('ROLLBACK');
                return res.rows.length;
            } finally {
                client.release();
            }
        })();
        console.log(`Pre-009 anon read of site_features rows exposed: ${pre009Check}`);

        // Now run real scripts/migrate.js to apply 009_security_rls_and_scale_indexes.sql!
        const migrate009Out = execFileSync(
            process.execPath,
            [path.join(backendDir, 'scripts', 'migrate.js')],
            {
                cwd: backendDir,
                env: { ...process.env },
                encoding: 'utf8',
            }
        );
        console.log(migrate009Out.trim());

        // Verify idempotency (second run skips everything)
        const migrateIdempotentOut = execFileSync(
            process.execPath,
            [path.join(backendDir, 'scripts', 'migrate.js')],
            {
                cwd: backendDir,
                env: { ...process.env },
                encoding: 'utf8',
            }
        );
        if (!/0 applied/i.test(migrateIdempotentOut)) {
            throw new Error(`Expected idempotent second migration run to apply 0, got:\n${migrateIdempotentOut}`);
        }

        console.log('=== Step 5: Verify RLS & PostgREST role isolation across all 17 public tables ===');
        const rlsState = await pool.query(`
            SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'
            ORDER BY c.relname;
        `);
        console.table(rlsState.rows);
        for (const row of rlsState.rows) {
            if (!row.rls_enabled) {
                throw new Error(`Table public.${row.table_name} does NOT have RLS enabled after 009..011!`);
            }
        }

        const restrictedTables = [
            'admins',
            'admin_sessions',
            'admin_activity_logs',
            'site_features',
            'schema_migrations',
            'events',
            'members',
            'member_oauth_accounts',
            'member_sessions',
            'event_registrations',
            'users',
            'candidate_profiles',
            'oauth_accounts',
            'sessions',
            'legacy_identity_map',
            'archived_duplicate_candidate_profiles',
            'archived_duplicate_oauth_accounts',
        ];

        for (const role of ['anon', 'authenticated']) {
            for (const table of restrictedTables) {
                const client = await pool.connect();
                let denied = false;
                try {
                    await client.query('BEGIN');
                    await client.query(`SET LOCAL ROLE ${role}`);
                    await client.query(`SELECT 1 FROM public.${table} LIMIT 1`);
                    await client.query('ROLLBACK');
                } catch (err) {
                    await client.query('ROLLBACK').catch(() => {});
                    denied = err.code === '42501';
                } finally {
                    client.release();
                }
                if (!denied) {
                    throw new Error(`Role "${role}" was NOT denied SELECT on public.${table}!`);
                }
            }
        }
        console.log(`Verified: both anon and authenticated are denied access to all ${restrictedTables.length} public tables.`);

        console.log('=== Step 6: Seed 2,200 registrations + 500 candidates and run scale benchmarks ===');
        const eventsInsert = await pool.query(`
            INSERT INTO public.events (
                title, slug, tagline, description, event_type, event_date, event_time, venue,
                status, is_published, registration_enabled, max_capacity, custom_fields
            ) VALUES
            ('Flagship Hackathon 2026', 'flagship-hack-2026', '24h Build', 'Large scale hackathon event.', 'Hackathon', '2026-12-20', '09:00', 'Main Auditorium', 'published', TRUE, TRUE, NULL, '[{"id":"name","label":"Full Name","type":"text","required":true},{"id":"email","label":"College Email","type":"email","required":true},{"id":"team_name","label":"Team Name","type":"text","required":false}]'::jsonb),
            ('Competitive CP Bootcamp', 'cp-bootcamp-2026', 'Algorithms', 'High concurrency coding lab.', 'Workshop', '2026-12-21', '17:00', 'RnD 214', 'published', TRUE, TRUE, NULL, '[{"id":"name","label":"Full Name","type":"text","required":true},{"id":"email","label":"College Email","type":"email","required":true}]'::jsonb),
            ('Concurrency Cap-20 Lab', 'concurrency-cap-20', 'Limited Seats', 'Tests SELECT FOR UPDATE row lock race.', 'Workshop', '2026-12-22', '18:00', 'Lab 3', 'published', TRUE, TRUE, 20, '[{"id":"name","label":"Full Name","type":"text","required":true},{"id":"email","label":"College Email","type":"email","required":true}]'::jsonb),
            ('Hidden Draft Event', 'hidden-draft-2026', 'Draft', 'Must remain hidden from public & anon.', 'Workshop', '2026-12-25', '17:00', 'TBD', 'draft', FALSE, FALSE, NULL, '[]'::jsonb)
            RETURNING id, slug;
        `);
        const eventMap = Object.fromEntries(eventsInsert.rows.map((r) => [r.slug, r.id]));

        // Verify anon still cannot query events directly after migration 009..011
        {
            const client = await pool.connect();
            let denied = false;
            try {
                await client.query('BEGIN');
                await client.query('SET LOCAL ROLE anon');
                await client.query('SELECT slug FROM public.events ORDER BY id');
                await client.query('ROLLBACK');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => {});
                denied = err.code === '42501';
            } finally {
                client.release();
            }
            if (!denied) {
                throw new Error('Anon was NOT denied direct SELECT on public.events after 009..011!');
            }
        }

        // Insert 500 unified candidates (users + candidate_profiles) in bulk
        const branches = ['CSE', 'AIML', 'ECE', 'EEE', 'MECH', 'Chemical Engineering', 'BIOTECH', 'PIE'];
        const userValues = [];
        const userParams = [];
        let mIdx = 1;
        for (let i = 1; i <= 500; i++) {
            const email = `member${i}@bitmesra.ac.in`;
            userValues.push(`($${mIdx++}, $${mIdx++}, NULL, 'candidate', TRUE)`);
            userParams.push(`Member ${i}`, email);
        }
        const insertedUsersRes = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ${userValues.join(',')}
             RETURNING id, email, name`,
            userParams
        );

        const profileValues = [];
        const profileParams = [];
        let cpIdx = 1;
        const memberIds = insertedUsersRes.rows.map((u, idx) => {
            const i = idx + 1;
            const roll = `BTECH/${10000 + i}/25`;
            const branch = branches[i % branches.length];
            profileValues.push(`($${cpIdx++}, $${cpIdx++}, $${cpIdx++}, $${cpIdx++}, $${cpIdx++})`);
            profileParams.push(u.id, roll, branch, `hr_${i}`, ['CP/DSA', 'Development']);
            return { id: u.id, email: u.email, name: u.name, roll_number: roll, branch };
        });
        await pool.query(
            `INSERT INTO public.candidate_profiles (user_id, roll_number, branch, hacker_rank_id, domains)
             VALUES ${profileValues.join(',')}`,
            profileParams
        );

        // Batch-insert 1,800 registrations for flagship-hack-2026 + 400 for cp-bootcamp-2026 = 2,200 total
        const batchValues = [];
        const batchParams = [];
        let pIdx = 1;
        for (let i = 1; i <= 2200; i++) {
            const isFirst = i <= 1800;
            const eventId = isFirst ? eventMap['flagship-hack-2026'] : eventMap['cp-bootcamp-2026'];
            const m = isFirst
                ? i <= 500
                    ? memberIds[i - 1]
                    : null
                : i <= 2000
                  ? memberIds[i - 1801]
                  : null;
            const forceEmailMatchGuest = i === 2005;
            const roll = m ? m.roll_number : `BTECH/${10000 + (i % 900)}/25`;
            const branch = m ? m.branch : branches[i % branches.length];
            const email = forceEmailMatchGuest
                ? memberIds[250].email
                : m
                  ? m.email
                  : `guest${i}@bitmesra.ac.in`;
            const data = {
                name: m ? `${m.name} (#${i})` : `Guest Candidate ${i}`,
                email,
                roll_no: roll,
                branch,
                hacker_rank_id: `hr_user_${i}`,
                team_name: `Team-${(i % 250) + 1}`,
            };
            const createdAt = new Date(Date.UTC(2026, 11, 1, 0, 0, 0) - i * 1000).toISOString();
            batchValues.push(`($${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++})`);
            batchParams.push(eventId, m ? m.id : null, JSON.stringify(data), email, createdAt);
        }
        await pool.query(
            `INSERT INTO public.event_registrations (event_id, user_id, data, user_email, created_at)
             VALUES ${batchValues.join(',')}`,
            batchParams
        );
        await pool.query('VACUUM ANALYZE');

        console.log('=== Step 7: EXPLAIN ANALYZE + latency + heap benchmarks (2,200 rows) ===');
        const explainPaginated = await pool.query(
            `EXPLAIN (ANALYZE, BUFFERS)
             SELECT r.id, r.event_id, r.user_id, r.data, r.user_email, r.created_at
             FROM public.event_registrations r
             WHERE r.event_id = $1
             ORDER BY r.created_at DESC, r.id DESC
             LIMIT 50 OFFSET 950`,
            [eventMap['flagship-hack-2026']]
        );
        console.log('EXPLAIN ANALYZE (Page 20 of 1,800 rows):\n' + explainPaginated.rows.map((r) => r['QUERY PLAN']).join('\n'));

        const explainAll = await pool.query(
            `EXPLAIN (ANALYZE, BUFFERS)
             SELECT r.id, r.event_id, r.created_at
             FROM public.event_registrations r
             INNER JOIN public.events e ON e.id = r.event_id
             LEFT JOIN public.users u ON u.id = r.user_id AND u.role = 'candidate'
             LEFT JOIN public.candidate_profiles cp ON cp.user_id = u.id
             ORDER BY r.created_at DESC, r.id DESC
             LIMIT 50 OFFSET 0`
        );
        console.log('EXPLAIN ANALYZE (All-events page 1):\n' + explainAll.rows.map((r) => r['QUERY PLAN']).join('\n'));

        const repo = await import('../src/repositories/event.repository.js');
        const { buildRegistrationsCsv } = await import('../src/controllers/event.controllers.js');

        async function timeFn(label, fn) {
            const t0 = performance.now();
            const res = await fn();
            const ms = +(performance.now() - t0).toFixed(2);
            return { label, ms, res };
        }

        const memBefore = process.memoryUsage().heapUsed;
        const b1 = await timeFn('findLiveEvents()', () => repo.findLiveEvents());
        const b2 = await timeFn('findRegistrationsByEventId(p1, 50)', () =>
            repo.findRegistrationsByEventId(eventMap['flagship-hack-2026'], { page: 1, limit: 50, offset: 0 })
        );
        const b3 = await timeFn('findRegistrationsByEventId(p20, 50)', () =>
            repo.findRegistrationsByEventId(eventMap['flagship-hack-2026'], { page: 20, limit: 50, offset: 950 })
        );
        const b4 = await timeFn('findRegistrationsByEventId(search)', () =>
            repo.findRegistrationsByEventId(eventMap['flagship-hack-2026'], {
                page: 1,
                limit: 50,
                offset: 0,
                search: 'BTECH/10555/25',
            })
        );
        const b5 = await timeFn('findAllEventRegistrations(p1, 50)', () =>
            repo.findAllEventRegistrations({ page: 1, limit: 50, offset: 0 })
        );
        const b6 = await timeFn('findAllEventRegistrations(branch=CSE, p1)', () =>
            repo.findAllEventRegistrations({ branch: 'CSE', page: 1, limit: 50, offset: 0 })
        );
        const targetMember = memberIds[250];
        const b7 = await timeFn('findRegistrationsByMember(p1, 10)', () =>
            repo.findRegistrationsByMember(targetMember, { page: 1, limit: 10, offset: 0 })
        );
        const b8 = await timeFn('CSV export 1,800 rows (fetch + format)', async () => {
            const allRows = await repo.findRegistrationsByEventId(eventMap['flagship-hack-2026']);
            const csv = buildRegistrationsCsv(allRows);
            return { rows: allRows.length, bytes: Buffer.byteLength(csv, 'utf8') };
        });
        const memAfter = process.memoryUsage().heapUsed;

        console.table([
            { benchmark: b1.label, ms: b1.ms, count: b1.res.length },
            { benchmark: b2.label, ms: b2.ms, count: `${b2.res.rows.length}/${b2.res.total}` },
            { benchmark: b3.label, ms: b3.ms, count: `${b3.res.rows.length}/${b3.res.total}` },
            { benchmark: b4.label, ms: b4.ms, count: `${b4.res.rows.length}/${b4.res.total}` },
            { benchmark: b5.label, ms: b5.ms, count: `${b5.res.rows.length}/${b5.res.total}` },
            { benchmark: b6.label, ms: b6.ms, count: `${b6.res.rows.length}/${b6.res.total}` },
            { benchmark: b7.label, ms: b7.ms, count: `${b7.res.rows.length}/${b7.res.total}` },
            { benchmark: b8.label, ms: b8.ms, count: `${b8.res.rows} rows / ${(b8.res.bytes / 1024).toFixed(1)} KB` },
        ]);
        console.log(`Heap delta during 2,200-row benchmark + CSV generation: ${((memAfter - memBefore) / (1024 * 1024)).toFixed(2)} MB`);

        console.log('=== Step 8: 50-way concurrent capacity race (max_capacity = 20) ===');
        const racePromises = Array.from({ length: 50 }, (_, idx) =>
            repo.createRegistrationTransactional('concurrency-cap-20', {
                name: `Racer ${idx + 1}`,
                email: `racer${idx + 1}@bitmesra.ac.in`,
                roll_no: `BTECH/${10200 + idx}/25`,
                branch: 'CSE',
            })
        );
        const raceResults = await Promise.allSettled(racePromises);
        const succeeded = raceResults.filter((r) => r.status === 'fulfilled').length;
        const capRejected = raceResults.filter(
            (r) => r.status === 'rejected' && r.reason?.status === 409 && /capacity/i.test(r.reason?.message)
        ).length;
        const dbCapCount = await pool.query(
            'SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE event_id = $1',
            [eventMap['concurrency-cap-20']]
        );
        console.log(`Capacity race results: succeeded=${succeeded}, capacity_409_rejected=${capRejected}, db_count=${dbCapCount.rows[0].cnt}`);
        if (succeeded !== 20 || capRejected !== 30 || dbCapCount.rows[0].cnt !== 20) {
            throw new Error('Capacity concurrency test failed exact 20/30 invariant!');
        }

        // Close imported repo default pool too
        const { default: repoPool } = await import('../src/config/db.js');
        await repoPool.end().catch(() => {});
        console.log('ALL ISOLATED AUDIT BENCHMARKS AND INVARIANTS PASSED!');
    } finally {
        await pool.end().catch(() => {});
    }
}

main().catch((err) => {
    console.error('ISOLATED AUDIT FAILED:', err);
    process.exit(1);
});
