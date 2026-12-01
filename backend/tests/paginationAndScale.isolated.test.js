import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';

const dbUrl = process.env.DATABASE_URL || '';
const isIsolatedLocal =
    process.env.RUN_ISOLATED_SCALE_TESTS === 'true' &&
    Boolean(dbUrl) &&
    !/supabase/i.test(dbUrl) &&
    /^postgres(ql)?:\/\/[^@]*@?(127\.0\.0\.1|localhost)(:\d+)?\//i.test(dbUrl);

describe.skipIf(!isIsolatedLocal)('Isolated Postgres 2,200+ Scale, Concurrency & RLS Integration', () => {
    let app;
    let dbPool;
    let adminPool;
    let seededEventSlug = 'flagship-hack-2026';

    afterAll(async () => {
        if (dbPool) await dbPool.end().catch(() => {});
        if (adminPool) await adminPool.end().catch(() => {});
    });

    it('initializes local Express app and confirms 2,200+ seeded rows + readiness probe', async () => {
        process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'isolated-audit-benchmark-secret-min-32-chars!';
        process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
        process.env.DB_SSL = 'false';

        ({ default: dbPool } = await import('../src/config/db.js'));
        ({ default: app } = await import('../src/app.js'));
        adminPool = new pg.Pool({ connectionString: dbUrl, ssl: false });

        const ready = await request(app).get('/api/health/ready');
        expect(ready.status).toBe(200);
        expect(ready.body.database).toBe('connected');

        const totalRes = await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.event_registrations');
        expect(totalRes.rows[0].cnt).toBeGreaterThanOrEqual(2200);
    });

    it('returns paginated HTTP responses via admin session without loading all rows', async () => {
        // Insert deterministic admin user & sign in via real HTTP /api/auth/login
        const bcrypt = (await import('bcryptjs')).default;
        const passHash = await bcrypt.hash('AuditPass123!', 10);
        await adminPool.query(
            `INSERT INTO public.admins (name, college_email, password_hash, role, is_active)
             VALUES ('Scale Auditor', 'scale.auditor.25@bitmesra.ac.in', $1, 'admin', TRUE)
             ON CONFLICT (college_email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE`,
            [passHash]
        );

        const agent = request.agent(app);
        const loginRes = await agent
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .send({ email: 'scale.auditor.25@bitmesra.ac.in', password: 'AuditPass123!' });
        expect(loginRes.status).toBe(200);

        const eventPage1 = await agent.get(`/api/events/admin/${seededEventSlug}/registrations?page=1&limit=25`);
        expect(eventPage1.status).toBe(200);
        expect(eventPage1.body.registrations).toHaveLength(25);
        expect(eventPage1.body.totalCount).toBe(1800);
        expect(eventPage1.body.pagination).toEqual({
            page: 1,
            limit: 25,
            total: 1800,
            totalPages: 72,
            hasNext: true,
            hasPrev: false,
        });

        const allPage2 = await agent.get('/api/events/admin/registrations/all?page=2&limit=50');
        expect(allPage2.status).toBe(200);
        expect(allPage2.body.registrations).toHaveLength(50);
        expect(allPage2.body.pagination.page).toBe(2);
        expect(allPage2.body.totalCount).toBeGreaterThanOrEqual(2200);

        const csvRes = await agent.get(`/api/events/admin/${seededEventSlug}/registrations/export`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.headers['content-type']).toContain('text/csv');
        const lines = csvRes.text.trim().split('\n');
        expect(lines.length).toBe(1801); // header + 1800 rows
    });

    it('enforces public registration rate limit (30/15m) and duplicate-email concurrency safety', async () => {
        const raceSlug = `dup-race-${Date.now()}`;
        const dupEvent = await adminPool.query(
            `INSERT INTO public.events (title, slug, description, event_type, event_date, status, is_published, registration_enabled, max_capacity)
             VALUES ('Dup Race Event', $1, 'Tests concurrent dup email', 'Workshop', '2026-12-23', 'published', TRUE, TRUE, 50)
             RETURNING id`,
            [raceSlug]
        );
        expect(dupEvent.rows[0].id).toBeTruthy();

        const repo = await import('../src/repositories/event.repository.js');
        const sameEmailRace = await Promise.allSettled(
            Array.from({ length: 15 }, (_, idx) =>
                repo.createRegistrationTransactional(raceSlug, {
                    name: `Duplicate Racer ${idx}`,
                    email: 'same.person@bitmesra.ac.in',
                    roll_no: 'BTECH/10999/25',
                    branch: 'CSE',
                })
            )
        );
        const inserted = sameEmailRace.filter((r) => r.status === 'fulfilled').length;
        const dupRejected = sameEmailRace.filter((r) => r.status === 'rejected' && r.reason?.status === 409).length;
        expect(inserted).toBe(1);
        expect(dupRejected).toBe(14);

        // Also confirm public event registration endpoint enforces 30 req/15m rate limit -> 429 on 31st
        const statuses = [];
        for (let i = 1; i <= 31; i++) {
            const r = await request(app)
                .post(`/api/events/register/${raceSlug}`)
                .set('Origin', 'http://localhost:5173')
                .send({ name: `Rate ${i}` }); // 400 validation before limit, hits 429 on #31
            statuses.push(r.status);
        }
        expect(statuses.slice(0, 30).every((s) => s === 400)).toBe(true);
        expect(statuses[30]).toBe(429);
    });
});
