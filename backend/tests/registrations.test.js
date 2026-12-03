import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import pool from '../src/config/db.js';
import * as adminRepo from '../src/repositories/admin.repository.js';
import * as userRepo from '../src/repositories/user.repository.js';
import * as eventRepo from '../src/repositories/event.repository.js';

describe('Admin Event Registration Retrieval API', () => {
    let adminAgent;
    let mockAdmin;

    beforeAll(async () => {
        const rawPassword = 'TestAdminPassword123!';
        const passwordHash = await bcrypt.hash(rawPassword, 8);
        mockAdmin = {
            id: '9999',
            name: 'Test Admin',
            college_email: 'testverify.25@bitmesra.ac.in',
            password_hash: passwordHash,
            role: 'admin',
            is_active: true,
        };

        const emailSpy = vi.spyOn(adminRepo, 'findAdminByEmail').mockResolvedValue(mockAdmin);
        const idSpy = vi.spyOn(adminRepo, 'findActiveAdminById').mockResolvedValue(mockAdmin);

        adminAgent = request.agent(app);
        const loginRes = await adminAgent.post('/api/auth/login').send({
            email: mockAdmin.college_email,
            password: rawPassword,
        });
        expect(loginRes.status).toBe(200);

        emailSpy.mockRestore();
        idSpy.mockRestore();
    }, 20000);

    afterAll(async () => {
        if (adminAgent) {
            vi.spyOn(adminRepo, 'findActiveAdminById').mockResolvedValue(mockAdmin);
            await adminAgent.post('/api/auth/logout');
            vi.restoreAllMocks();
        }
    }, 20000);

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects unauthenticated requests to admin registration endpoints with 401', async () => {
        const [allRes, regsRes, allRegsRes, eventCsvRes, allCsvRes] = await Promise.all([
            request(app).get('/api/events/admin/all'),
            request(app).get('/api/events/admin/3/registrations'),
            request(app).get('/api/events/admin/registrations/all'),
            request(app).get('/api/events/admin/3/registrations/export'),
            request(app).get('/api/events/admin/registrations/export'),
        ]);

        expect(allRes.status).toBe(401);
        expect(allRes.body.success).toBe(false);
        expect(regsRes.status).toBe(401);
        expect(regsRes.body.success).toBe(false);
        expect(allRegsRes.status).toBe(401);
        expect(eventCsvRes.status).toBe(401);
        expect(allCsvRes.status).toBe(401);
    });

    it('rejects non-admin roles with 403 and prevents candidate admin-login', async () => {
        const rawPassword = 'TestMemberPassword123!';
        const passwordHash = await bcrypt.hash(rawPassword, 8);
        const nonAdmin = {
            id: '9998',
            name: 'Standard Candidate',
            email: 'memberverify.25@bitmesra.ac.in',
            password_hash: passwordHash,
            role: 'candidate',
            is_active: true,
        };

        vi.spyOn(adminRepo, 'findAdminByEmail').mockResolvedValue(nonAdmin);

        const loginRes = await request(app).post('/api/auth/login').send({
            email: nonAdmin.email,
            password: rawPassword,
        });
        expect(loginRes.status).toBe(401);

        const candidateSid = `reg-cand-403-${Date.now()}`;
        const sig = crypto
            .createHmac('sha256', process.env.SESSION_SECRET)
            .update(candidateSid)
            .digest('base64')
            .replace(/=+$/, '');
        const candidateCookie = `iet.sid=${encodeURIComponent(`s:${candidateSid}.${sig}`)}`;

        await pool.query(
            `INSERT INTO public.sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [
                candidateSid,
                JSON.stringify({ cookie: { originalMaxAge: 3600000 }, userId: nonAdmin.id, role: 'candidate' }),
                new Date(Date.now() + 3600000),
            ]
        );

        try {
            vi.spyOn(userRepo, 'findActiveUserById').mockResolvedValue(nonAdmin);

            const res = await request(app)
                .get('/api/events/admin/3/registrations')
                .set('Cookie', candidateCookie);
            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toContain('Admin role required');
        } finally {
            await pool.query('DELETE FROM public.sessions WHERE sid = $1', [candidateSid]);
        }
    }, 20000);

    it('retrieves actual registration counts and existing registrations from Supabase across multiple events', async () => {
        vi.spyOn(adminRepo, 'findActiveAdminById').mockResolvedValue(mockAdmin);

        const dbCountRes = await pool.query(`
            SELECT event_id::text, COUNT(*)::int AS cnt
            FROM public.event_registrations
            WHERE event_id IN (3, 4, 5)
            GROUP BY event_id
        `);
        const dbCounts = new Map(dbCountRes.rows.map((r) => [r.event_id, r.cnt]));

        const allRes = await adminAgent.get('/api/events/admin/all');
        expect(allRes.status).toBe(200);
        expect(allRes.body.success).toBe(true);
        expect(Array.isArray(allRes.body.events)).toBe(true);

        const byId = new Map(allRes.body.events.map((ev) => [String(ev.id), ev]));
        expect(byId.get('3')?.registration_count).toBe(dbCounts.get('3') ?? 0);
        expect(byId.get('4')?.registration_count).toBe(dbCounts.get('4') ?? 0);
        expect(byId.get('5')?.registration_count).toBe(dbCounts.get('5') ?? 0);

        // Event 3: C++ Mastery Bootcamp 2026 (at least 1 existing registration with cf_handle)
        const ev3Res = await adminAgent.get('/api/events/admin/3/registrations');
        expect(ev3Res.status).toBe(200);
        expect(ev3Res.body.success).toBe(true);
        expect(ev3Res.body.count).toBe(dbCounts.get('3') ?? 0);
        expect(ev3Res.body.registrations).toHaveLength(dbCounts.get('3') ?? 0);
        expect(ev3Res.body.event.slug).toBe('cpp-mastery-bootcamp');
        expect(ev3Res.body.fields.map((f) => f.id)).toContain('cf_handle');
        expect(ev3Res.body.registrations[0].event_id).toBe('3');
        expect(ev3Res.body.registrations[0].data).toBeTruthy();

        // Event 4 by slug: hack A bit (existing registrations with custom field)
        const ev4Res = await adminAgent.get('/api/events/admin/hack-a-bit/registrations');
        expect(ev4Res.status).toBe(200);
        expect(ev4Res.body.success).toBe(true);
        expect(ev4Res.body.count).toBe(dbCounts.get('4') ?? 0);
        expect(ev4Res.body.registrations).toHaveLength(dbCounts.get('4') ?? 0);
        expect(ev4Res.body.fields.map((f) => f.id)).toContain('custom');

        // Event 5: SWE QUEST matches exact live registration count
        const ev5Res = await adminAgent.get('/api/events/admin/5/registrations');
        expect(ev5Res.status).toBe(200);
        expect(ev5Res.body.success).toBe(true);
        expect(ev5Res.body.count).toBe(dbCounts.get('5') ?? 0);
        expect(ev5Res.body.registrations).toHaveLength(dbCounts.get('5') ?? 0);

        // Empty registration list handling
        vi.spyOn(eventRepo, 'findEventBySlugOrId').mockResolvedValueOnce({
            id: '554',
            title: 'Empty Registration Event',
            slug: 'empty-reg-event',
            event_type: 'Workshop',
            event_date: '25 DEC 2026',
            venue: 'Hall A',
            status: 'published',
            custom_fields: [],
            google_sheet_url: null,
        });
        vi.spyOn(eventRepo, 'findRegistrationsByEventId').mockResolvedValueOnce([]);
        const emptyRes = await adminAgent.get('/api/events/admin/554/registrations');
        expect(emptyRes.status).toBe(200);
        expect(emptyRes.body.count).toBe(0);
        expect(emptyRes.body.registrations).toEqual([]);

        // Non-existent event
        const missingRes = await adminAgent.get('/api/events/admin/999999/registrations');
        expect(missingRes.status).toBe(404);
        expect(missingRes.body.success).toBe(false);
    }, 20000);

    it('derives dynamic field columns from registration JSONB data even when custom_fields is empty', async () => {
        vi.spyOn(adminRepo, 'findActiveAdminById').mockResolvedValue(mockAdmin);
        vi.spyOn(eventRepo, 'findEventBySlugOrId').mockResolvedValue({
            id: '555',
            title: 'Dynamic Form Event',
            slug: 'dynamic-form-event',
            tagline: 'Custom test',
            event_type: 'Workshop',
            event_date: '20 DEC 2026',
            venue: 'Lab 2',
            status: 'live',
            custom_fields: [],
            google_sheet_url: null,
        });
        vi.spyOn(eventRepo, 'findRegistrationsByEventId').mockResolvedValue([
            {
                id: '701',
                event_id: '555',
                data: { full_name: 'Ada Lovelace', github_handle: 'ada', team_size: 3 },
                user_email: 'ada@bitmesra.ac.in',
                synced_to_sheet: false,
                created_at: '2026-12-01T10:00:00.000Z',
            },
        ]);

        const res = await adminAgent.get('/api/events/admin/555/registrations');
        expect(res.status).toBe(200);
        expect(res.body.count).toBe(1);
        expect(res.body.fields.map((f) => f.id)).toEqual([
            'full_name',
            'github_handle',
            'team_size',
        ]);
        expect(res.body.fields.map((f) => f.label)).toEqual([
            'Full Name',
            'Github Handle',
            'Team Size',
        ]);
    }, 20000);

    it('never leaks private participant data or google_sheet_url on public endpoints', async () => {
        const [liveRes, viewRes] = await Promise.all([
            request(app).get('/api/events'),
            request(app).get('/api/events/view/cpp-mastery-bootcamp'),
        ]);

        expect(liveRes.status).toBe(200);
        for (const ev of liveRes.body.events) {
            expect(ev.google_sheet_url).toBeUndefined();
            expect(ev.registrations).toBeUndefined();
        }

        expect(viewRes.status).toBe(200);
        expect(viewRes.body.event.google_sheet_url).toBeUndefined();
        expect(viewRes.body.event.created_by).toBeUndefined();
        expect(viewRes.body.registrations).toBeUndefined();
    }, 20000);

    it('keeps existing database records intact after read queries', async () => {
        const countsRes = await pool.query(`
            SELECT
                (SELECT COUNT(*)::int FROM public.events WHERE id IN (3, 4, 5)) AS events_count,
                (SELECT COUNT(*)::int FROM public.event_registrations WHERE id IN (3, 4, 5)) AS registrations_count
        `);
        expect(countsRes.rows[0].events_count).toBe(3);
        expect(countsRes.rows[0].registrations_count).toBe(3);
    }, 20000);
});
