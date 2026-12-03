import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import pool from '../src/config/db.js';

describe('Event Management CRUD, States, Toggles & Capacity Concurrency', () => {
    const uniqueSuffix = Date.now();
    const testAdminEmail = `crudtest.${uniqueSuffix}.25@bitmesra.ac.in`;
    const testAdminPassword = 'CrudTestPassword123!';
    const testSlug = `crud-lifecycle-event-${uniqueSuffix}`;
    const emptySlug = `crud-empty-event-${uniqueSuffix}`;

    let testAdminId = null;
    const createdAdminIds = [];
    let baselineEventId = null;
    let baselineRegId = null;
    let existingEventIds = [];
    let existingRegIds = [];
    let createdEventId = null;
    let emptyEventId = null;
    const adminAgent = request.agent(app);

    beforeAll(async () => {
        const preEventsRes = await pool.query('SELECT id FROM public.events ORDER BY id ASC LIMIT 5');
        const preRegsRes = await pool.query('SELECT id FROM public.event_registrations ORDER BY id ASC LIMIT 5');
        existingEventIds = preEventsRes.rows.map((r) => r.id);
        existingRegIds = preRegsRes.rows.map((r) => r.id);

        const passwordHash = await bcrypt.hash(testAdminPassword, 8);
        const insertedAdmin = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active, admin_level)
             VALUES ($1, $2, $3, 'admin', TRUE, 1)
             RETURNING id`,
            ['CRUD Test Admin', testAdminEmail, passwordHash]
        );
        testAdminId = insertedAdmin.rows[0].id;

        const baseEv = await pool.query(
            `INSERT INTO public.events (title, slug, description, event_type, event_date, status, is_published, registration_enabled, created_by)
             VALUES ('Baseline Untouched Event', $1, 'Baseline control event', 'Workshop', '31 DEC 2026', 'published', TRUE, TRUE, $2)
             RETURNING id`,
            [`baseline-untouched-${uniqueSuffix}`, testAdminId]
        );
        baselineEventId = baseEv.rows[0].id;
        const baseReg = await pool.query(
            `INSERT INTO public.event_registrations (event_id, user_id, member_id, data, user_email)
             VALUES ($1, NULL, NULL, '{"name":"Baseline Guest","email":"baseline@bitmesra.ac.in"}'::jsonb, 'baseline@bitmesra.ac.in')
             RETURNING id`,
            [baselineEventId]
        );
        baselineRegId = baseReg.rows[0].id;

        const loginRes = await adminAgent.post('/api/auth/login').send({
            email: testAdminEmail,
            password: testAdminPassword,
        });
        expect(loginRes.status).toBe(200);
    }, 25000);

    afterAll(async () => {
        await adminAgent.post('/api/auth/logout').catch(() => {});
        if (baselineEventId) {
            await pool.query('DELETE FROM public.events WHERE id = $1', [baselineEventId]);
        }
        if (createdEventId) {
            await pool.query('DELETE FROM public.events WHERE id = $1', [createdEventId]);
        }
        if (emptyEventId) {
            await pool.query('DELETE FROM public.events WHERE id = $1', [emptyEventId]);
        }
        if (createdAdminIds.length) {
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::bigint[])', [createdAdminIds]);
        }
        if (testAdminId) {
            await pool.query('DELETE FROM public.users WHERE id = $1', [testAdminId]);
        }
    }, 25000);

    it('rejects unauthenticated requests to all Event CRUD & toggle endpoints with 401', async () => {
        const checks = await Promise.all([
            request(app).post('/api/events/admin').send({ title: 'No Auth' }),
            request(app).put('/api/events/admin/3').send({ title: 'No Auth' }),
            request(app).patch('/api/events/admin/3/publish').send({ is_published: true }),
            request(app).patch('/api/events/admin/3/registration').send({ registration_enabled: true }),
            request(app).patch('/api/events/admin/3/archive'),
            request(app).patch('/api/events/admin/3/restore'),
            request(app).delete('/api/events/admin/3'),
        ]);
        for (const res of checks) {
            expect(res.status).toBe(401);
            expect(res.body.success).toBe(false);
        }
    }, 20000);

    it('allows L1 to create both admin levels and limits L2 to viewing data', async () => {
        const origin = 'http://localhost:5173';
        const newAdmin = {
            name: 'New Admin',
            email: `new.l2.${uniqueSuffix}.25@bitmesra.ac.in`,
            password: 'NewAdminPassword123!',
            adminLevel: 2,
        };
        const createdL2 = await adminAgent.post('/api/admin/accounts').set('Origin', origin).send(newAdmin);
        expect(createdL2.status).toBe(201);
        createdAdminIds.push(createdL2.body.admin.id);
        expect(createdL2.body.admin).toMatchObject({ email: newAdmin.email, adminLevel: 2 });
        expect(createdL2.body.admin).not.toHaveProperty('password_hash');

        const l2 = request.agent(app);
        try {
            const login = await l2.post('/api/auth/login').send({ email: newAdmin.email, password: newAdmin.password });
            expect(login.body.admin?.adminLevel).toBe(2);
            expect((await l2.get('/api/events/admin/all')).status).toBe(200);
            expect((await l2.get(`/api/events/admin/${baselineEventId}/registrations`)).status).toBe(200);
            const denied = await Promise.all([
                l2.post('/api/admin/accounts').set('Origin', origin).send({ ...newAdmin, adminLevel: 1 }),
                l2.post('/api/events/admin'),
                l2.put(`/api/events/admin/${baselineEventId}`),
                l2.patch(`/api/events/admin/${baselineEventId}/publish`),
                l2.patch(`/api/events/admin/${baselineEventId}/registration`),
                l2.patch(`/api/events/admin/${baselineEventId}/archive`),
                l2.patch(`/api/events/admin/${baselineEventId}/restore`),
                l2.delete(`/api/events/admin/${baselineEventId}`),
                l2.get('/api/events/admin/registrations/export'),
            ]);
            expect(denied.map((response) => response.status)).toEqual(Array(denied.length).fill(403));
        } finally {
            await l2.post('/api/auth/logout');
        }

        const createdL1 = await adminAgent.post('/api/admin/accounts').set('Origin', origin).send({
            ...newAdmin,
            email: `new.l1.${uniqueSuffix}.25@bitmesra.ac.in`,
            adminLevel: 1,
        });
        expect(createdL1.status).toBe(201);
        createdAdminIds.push(createdL1.body.admin.id);
        expect(createdL1.body.admin.adminLevel).toBe(1);

        const duplicate = await adminAgent.post('/api/admin/accounts').set('Origin', origin).send({
            ...newAdmin,
            adminLevel: 1,
        });
        expect(duplicate.status).toBe(409);
    }, 25000);

    it('validates event payloads (required fields, safe URL, dates, capacity)', async () => {
        const missingTitle = await adminAgent.post('/api/events/admin').send({
            description: 'Missing title',
            event_date: '10 DEC 2026',
        });
        expect(missingTitle.status).toBe(400);

        const badUrl = await adminAgent.post('/api/events/admin').send({
            title: 'Bad URL Event',
            description: 'Bad cover url',
            event_date: '10 DEC 2026',
            banner_url: 'javascript:alert(1)',
        });
        expect(badUrl.status).toBe(400);

        const badWindow = await adminAgent.post('/api/events/admin').send({
            title: 'Bad Window Event',
            description: 'End before start',
            event_date: '10 DEC 2026',
            registration_start_at: '2026-12-10T10:00:00.000Z',
            registration_end_at: '2026-12-09T10:00:00.000Z',
        });
        expect(badWindow.status).toBe(400);

        const badCapacity = await adminAgent.post('/api/events/admin').send({
            title: 'Zero Capacity Event',
            description: 'Zero capacity',
            event_date: '10 DEC 2026',
            max_capacity: 0,
        });
        expect(badCapacity.status).toBe(400);
    }, 20000);

    it('creates a Draft event (hidden publicly) and separates Publish from Registration Open', async () => {
        const createRes = await adminAgent.post('/api/events/admin').send({
            title: 'CRUD Lifecycle Workshop',
            slug: testSlug,
            tagline: 'Full lifecycle verification',
            description: 'Initial workshop description.',
            event_type: 'Workshop',
            event_date: '25 DEC 2026',
            event_time: '6:00 PM IST',
            venue: 'CAT Lab 1',
            banner_url: 'https://example.com/poster.png',
            status: 'draft',
            is_published: false,
            registration_enabled: false,
            max_capacity: 2,
            custom_fields: [
                { id: 'name', label: 'Full Name', type: 'text', required: true },
                { id: 'email', label: 'College Email', type: 'email', required: true },
            ],
        });

        expect(createRes.status).toBe(201);
        expect(createRes.body.success).toBe(true);
        createdEventId = createRes.body.event.id;
        expect(createRes.body.event.display_state).toBe('Draft');
        expect(createRes.body.event.is_published).toBe(false);
        expect(createRes.body.event.registration_enabled).toBe(false);

        // Draft event must not appear publicly
        const publicViewDraft = await request(app).get(`/api/events/view/${testSlug}`);
        expect(publicViewDraft.status).toBe(404);

        const registerDraft = await request(app)
            .post(`/api/events/register/${testSlug}`)
            .send({ data: { name: 'Draft Tester', email: 'draft@bitmesra.ac.in' } });
        expect(registerDraft.status).toBe(404);

        // Publish event while keeping registration closed
        const publishRes = await adminAgent
            .patch(`/api/events/admin/${createdEventId}/publish`)
            .send({ is_published: true });
        expect(publishRes.status).toBe(200);
        expect(publishRes.body.event.is_published).toBe(true);
        expect(publishRes.body.event.status).toBe('published');
        expect(publishRes.body.event.display_state).toBe('Registration Closed');
        expect(publishRes.body.event.registration_availability.isOpen).toBe(false);

        // Published event IS visible publicly while registration is closed
        const publicViewClosed = await request(app).get(`/api/events/view/${testSlug}`);
        expect(publicViewClosed.status).toBe(200);
        expect(publicViewClosed.body.event.display_state).toBe('Registration Closed');
        expect(publicViewClosed.body.event.registration_availability.isOpen).toBe(false);

        // Backend blocks submission when registration is disabled
        const registerWhileClosed = await request(app)
            .post(`/api/events/register/${testSlug}`)
            .send({ data: { name: 'Early User', email: 'early@bitmesra.ac.in' } });
        expect(registerWhileClosed.status).toBe(403);
        expect(registerWhileClosed.body.success).toBe(false);
    }, 30000);

    it('updates event details, supports Completed/Cancelled states, and enforces registration windows', async () => {
        const futureStart = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const futureEnd = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

        // Update info + future window + enable registration -> Scheduled (Closed)
        const updateRes = await adminAgent.put(`/api/events/admin/${createdEventId}`).send({
            event_date: '26 DEC 2026',
            event_time: '7:00 PM IST',
            venue: 'Seminar Hall 2',
            description: 'Updated workshop description.',
            banner_url: 'https://example.com/updated-poster.png',
            registration_enabled: true,
            registration_start_at: futureStart,
            registration_end_at: futureEnd,
        });
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.event.venue).toBe('Seminar Hall 2');
        expect(updateRes.body.event.display_state).toBe('Registration Closed');
        expect(updateRes.body.event.registration_availability.state).toBe('scheduled');

        const registerBeforeStart = await request(app)
            .post(`/api/events/register/${testSlug}`)
            .send({ data: { name: 'Too Early', email: 'tooearly@bitmesra.ac.in' } });
        expect(registerBeforeStart.status).toBe(403);

        // Completed state blocks registration
        const completedRes = await adminAgent.put(`/api/events/admin/${createdEventId}`).send({
            status: 'completed',
        });
        expect(completedRes.status).toBe(200);
        expect(completedRes.body.event.display_state).toBe('Completed');

        const regCompleted = await request(app)
            .post(`/api/events/register/${testSlug}`)
            .send({ data: { name: 'Late User', email: 'late@bitmesra.ac.in' } });
        expect(regCompleted.status).toBe(403);

        // Cancelled state blocks registration
        const cancelledRes = await adminAgent.put(`/api/events/admin/${createdEventId}`).send({
            status: 'cancelled',
        });
        expect(cancelledRes.status).toBe(200);
        expect(cancelledRes.body.event.display_state).toBe('Cancelled');

        const regCancelled = await request(app)
            .post(`/api/events/register/${testSlug}`)
            .send({ data: { name: 'Cancelled User', email: 'cancelled@bitmesra.ac.in' } });
        expect(regCancelled.status).toBe(403);

        // Open active registration window
        const pastStart = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const reopenRes = await adminAgent.put(`/api/events/admin/${createdEventId}`).send({
            status: 'published',
            is_published: true,
            registration_enabled: true,
            registration_start_at: pastStart,
            registration_end_at: futureEnd,
        });
        expect(reopenRes.status).toBe(200);
        expect(reopenRes.body.event.display_state).toBe('Registration Open');
        expect(reopenRes.body.event.registration_availability.isOpen).toBe(true);
    }, 30000);

    it('enforces concurrency-safe registration capacity under parallel requests', async () => {
        const attempts = await Promise.all([
            request(app)
                .post(`/api/events/register/${testSlug}`)
                .send({ data: { name: 'User One', email: `u1.${uniqueSuffix}@bitmesra.ac.in` } }),
            request(app)
                .post(`/api/events/register/${testSlug}`)
                .send({ data: { name: 'User Two', email: `u2.${uniqueSuffix}@bitmesra.ac.in` } }),
            request(app)
                .post(`/api/events/register/${testSlug}`)
                .send({ data: { name: 'User Three', email: `u3.${uniqueSuffix}@bitmesra.ac.in` } }),
            request(app)
                .post(`/api/events/register/${testSlug}`)
                .send({ data: { name: 'User Four', email: `u4.${uniqueSuffix}@bitmesra.ac.in` } }),
            request(app)
                .post(`/api/events/register/${testSlug}`)
                .send({ data: { name: 'User Five', email: `u5.${uniqueSuffix}@bitmesra.ac.in` } }),
        ]);

        const created = attempts.filter((r) => r.status === 201);
        const rejected = attempts.filter((r) => r.status === 409);

        expect(created).toHaveLength(2);
        expect(rejected).toHaveLength(3);

        // Verify exact count in DB & admin endpoint
        const regsRes = await adminAgent.get(`/api/events/admin/${createdEventId}/registrations`);
        expect(regsRes.status).toBe(200);
        expect(regsRes.body.count).toBe(2);
        expect(regsRes.body.event.display_state).toBe('Registration Closed');
        expect(regsRes.body.event.registration_availability.state).toBe('full');
    }, 30000);

    it('archives events instead of losing registration history, and supports restore & empty permanent delete', async () => {
        // Permanent deletion must be blocked when registrations exist
        const blockedPermanent = await adminAgent.delete(
            `/api/events/admin/${createdEventId}?permanent=true`
        );
        expect(blockedPermanent.status).toBe(409);

        // Archive event (soft delete)
        const archiveRes = await adminAgent.patch(`/api/events/admin/${createdEventId}/archive`);
        expect(archiveRes.status).toBe(200);
        expect(archiveRes.body.event.is_archived).toBe(true);
        expect(archiveRes.body.event.display_state).toBe('Archived');
        expect(archiveRes.body.event.is_published).toBe(false);
        expect(archiveRes.body.event.registration_enabled).toBe(false);

        // Excluded from default active list and public view, but included when includeArchived=true
        const activeList = await adminAgent.get('/api/events/admin/all');
        expect(activeList.body.events.some((e) => e.id === createdEventId)).toBe(false);

        const archivedList = await adminAgent.get('/api/events/admin/all?includeArchived=true');
        expect(archivedList.body.events.some((e) => e.id === createdEventId)).toBe(true);

        const publicArchived = await request(app).get(`/api/events/view/${testSlug}`);
        expect(publicArchived.status).toBe(404);

        // Registration history remains preserved!
        const preservedRegs = await adminAgent.get(
            `/api/events/admin/${createdEventId}/registrations`
        );
        expect(preservedRegs.status).toBe(200);
        expect(preservedRegs.body.count).toBe(2);

        // Restore as Draft
        const restoreRes = await adminAgent.patch(`/api/events/admin/${createdEventId}/restore`);
        expect(restoreRes.status).toBe(200);
        expect(restoreRes.body.event.is_archived).toBe(false);
        expect(restoreRes.body.event.is_published).toBe(false);

        // Permanent deletion WITH force=true deletes even when registrations exist (cascading cleanly)
        const forcePermDelete = await adminAgent.delete(
            `/api/events/admin/${createdEventId}?permanent=true&force=true`
        );
        expect(forcePermDelete.status).toBe(200);
        expect(forcePermDelete.body.success).toBe(true);
        const goneCheck = await pool.query('SELECT id FROM public.events WHERE id = $1', [createdEventId]);
        expect(goneCheck.rows).toHaveLength(0);
        createdEventId = null;

        // Create and permanently delete a 0-registration event
        const emptyCreate = await adminAgent.post('/api/events/admin').send({
            title: 'Empty Disposable Event',
            slug: emptySlug,
            description: 'Has zero registrations',
            event_date: '29 DEC 2026',
            status: 'draft',
        });
        expect(emptyCreate.status).toBe(201);
        emptyEventId = emptyCreate.body.event.id;

        const permDelete = await adminAgent.delete(
            `/api/events/admin/${emptyEventId}?permanent=true`
        );
        expect(permDelete.status).toBe(200);
        emptyEventId = null;
    }, 60000);

    it('keeps all original existing events and registrations completely intact', async () => {
        const checkEventIds = existingEventIds.length > 0 ? existingEventIds : [baselineEventId];
        const checkRegIds = existingRegIds.length > 0 ? existingRegIds : [baselineRegId];
        const res = await pool.query(
            `SELECT
                (SELECT COUNT(*)::int FROM public.events WHERE id = ANY($1::bigint[])) AS orig_events,
                (SELECT COUNT(*)::int FROM public.event_registrations WHERE id = ANY($2::bigint[])) AS orig_regs`,
            [checkEventIds, checkRegIds]
        );
        expect(res.rows[0].orig_events).toBe(checkEventIds.length);
        expect(res.rows[0].orig_regs).toBe(checkRegIds.length);
    }, 20000);
});
