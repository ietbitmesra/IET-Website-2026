import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import pool from '../src/config/db.js';
import { sanitizeMemberReturnPath } from '../src/controllers/memberAuth.controllers.js';

function createSignedSessionCookie(sid) {
    const signature = crypto
        .createHmac('sha256', process.env.SESSION_SECRET)
        .update(sid)
        .digest('base64')
        .replace(/=+$/, '');
    return `iet.sid=${encodeURIComponent(`s:${sid}.${signature}`)}`;
}

describe('One-Click Event Registration for Authenticated Candidates (Unified Users)', () => {
    const suffix = Date.now();
    const origin = 'http://localhost:5173';
    const adminEmail = `oneclick.admin.${suffix}.25@bitmesra.ac.in`;
    const adminPassword = 'OneClickAdmin123!';

    const adminAgent = request.agent(app);

    let testAdminId = null;
    let memberOne = null;
    let memberTwo = null;
    let memberOneCookie = null;
    let memberTwoCookie = null;
    const createdSessionIds = [];

    let eventOpenA = null;
    let eventOpenB = null;
    let eventClosed = null;
    let recruitment = null;

    beforeAll(async () => {
        const passwordHash = await bcrypt.hash(adminPassword, 8);
        const adminRes = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active, admin_level)
             VALUES ($1, $2, $3, 'admin', TRUE, 1)
             RETURNING id`,
            ['OneClick Test Admin', adminEmail, passwordHash]
        );
        testAdminId = adminRes.rows[0].id;

        const loginRes = await adminAgent.post('/api/auth/login').send({
            email: adminEmail,
            password: adminPassword,
        });
        expect(loginRes.status).toBe(200);

        const u1Res = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ($1, $2, NULL, 'candidate', TRUE)
             RETURNING id, name, email`,
            ['Alice OneClick', `alice.oneclick.${suffix}@gmail.com`]
        );
        const cp1Res = await pool.query(
            `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, roll_number, branch, codeforces_id, domains)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING roll_number, branch`,
            [u1Res.rows[0].id, 'alice_hr', 'BTECH/10555/25', 'CHEM', 'alice_cf', ['CP/DSA', 'Development']]
        );
        memberOne = { ...u1Res.rows[0], ...cp1Res.rows[0] };

        const u2Res = await pool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ($1, $2, NULL, 'candidate', TRUE)
             RETURNING id, name, email`,
            ['Bob Historical', `bob.oneclick.${suffix}@gmail.com`]
        );
        await pool.query(
            `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, domains)
             VALUES ($1, $2, $3)`,
            [u2Res.rows[0].id, 'bob_hr', ['Design']]
        );
        memberTwo = u2Res.rows[0];

        const sidOne = `test-oneclick-m1-${suffix}-${crypto.randomBytes(8).toString('hex')}`;
        const sidTwo = `test-oneclick-m2-${suffix}-${crypto.randomBytes(8).toString('hex')}`;
        createdSessionIds.push(sidOne, sidTwo);

        const expireAt = new Date(Date.now() + 60 * 60 * 1000);
        await pool.query(
            `INSERT INTO public.sessions (sid, sess, expire)
             VALUES ($1, $2::json, $3), ($4, $5::json, $3)`,
            [
                sidOne,
                JSON.stringify({ cookie: { originalMaxAge: 3600000 }, userId: memberOne.id, role: 'candidate' }),
                expireAt,
                sidTwo,
                JSON.stringify({ cookie: { originalMaxAge: 3600000 }, userId: memberTwo.id, role: 'candidate' }),
            ]
        );

        memberOneCookie = createSignedSessionCookie(sidOne);
        memberTwoCookie = createSignedSessionCookie(sidTwo);

        const createA = await adminAgent.post('/api/events/admin').send({
            title: 'One-Click Custom Fields Event',
            slug: `oneclick-event-a-${suffix}`,
            tagline: 'Tests profile-backed registration',
            description: 'Event requiring guest roll_no/cf_handle without blocking one-click accounts.',
            event_type: 'Workshop',
            event_date: '28 DEC 2026',
            event_time: '6:00 PM IST',
            venue: 'Seminar Hall 1',
            status: 'published',
            is_published: true,
            registration_enabled: true,
            max_capacity: 20,
            custom_fields: [
                { id: 'name', label: 'Full Name', type: 'text', required: true },
                { id: 'email', label: 'College Email', type: 'email', required: true },
                { id: 'roll_no', label: 'Roll Number', type: 'text', required: true },
                { id: 'cf_handle', label: 'Codeforces Handle', type: 'text', required: false },
            ],
        });
        expect(createA.status).toBe(201);
        eventOpenA = createA.body.event;

        const createB = await adminAgent.post('/api/events/admin').send({
            title: 'One-Click Multi Event',
            slug: `oneclick-event-b-${suffix}`,
            tagline: 'Second event for multi-event and historical guest tests',
            description: 'Supports registering for multiple events cleanly.',
            event_type: 'Hackathon',
            event_date: '29 DEC 2026',
            event_time: '10:00 AM IST',
            venue: 'Main Auditorium',
            status: 'published',
            is_published: true,
            registration_enabled: true,
            max_capacity: 20,
            custom_fields: [
                { id: 'name', label: 'Full Name', type: 'text', required: true },
                { id: 'email', label: 'Email', type: 'email', required: true },
            ],
        });
        expect(createB.status).toBe(201);
        eventOpenB = createB.body.event;

        const createClosed = await adminAgent.post('/api/events/admin').send({
            title: 'Closed Registration Event',
            slug: `oneclick-closed-${suffix}`,
            description: 'Registration disabled event.',
            event_type: 'Workshop',
            event_date: '30 DEC 2026',
            venue: 'Lab 2',
            status: 'published',
            is_published: true,
            registration_enabled: false,
        });
        expect(createClosed.status).toBe(201);
        eventClosed = createClosed.body.event;

        // Seed an earlier historical guest registration for memberTwo's email on eventOpenB
        const guestRes = await request(app)
            .post(`/api/events/register/${eventOpenB.slug}`)
            .send({
                data: {
                    name: 'Bob Guest',
                    email: memberTwo.email,
                },
            });
        expect(guestRes.status).toBe(201);
    }, 30000);

    afterAll(async () => {
        await adminAgent.post('/api/auth/logout').catch(() => {});

        if (createdSessionIds.length > 0) {
            await pool
                .query('DELETE FROM public.sessions WHERE sid = ANY($1::varchar[])', [createdSessionIds])
                .catch(() => {});
        }
        const eventIds = [eventOpenA?.id, eventOpenB?.id, eventClosed?.id, recruitment?.id].filter(Boolean);
        if (eventIds.length > 0) {
            await pool
                .query('DELETE FROM public.events WHERE id = ANY($1::bigint[])', [eventIds])
                .catch(() => {});
        }
        const userIds = [memberOne?.id, memberTwo?.id, testAdminId].filter(Boolean);
        if (userIds.length > 0) {
            await pool
                .query('DELETE FROM public.users WHERE id = ANY($1::bigint[])', [userIds])
                .catch(() => {});
        }
    }, 30000);

    it('validates authentication, trusted origin, and safe post-login redirect paths', async () => {
        const [unauthReg, unauthStatus, unauthList, badOrigin] = await Promise.all([
            request(app).post(`/api/member/events/${eventOpenA.slug}/register`).set('Origin', origin),
            request(app).get(`/api/member/events/${eventOpenA.slug}/registration`),
            request(app).get('/api/member/registrations'),
            request(app)
                .post(`/api/member/events/${eventOpenA.slug}/register`)
                .set('Cookie', memberOneCookie)
                .set('Origin', 'https://evil.example'),
        ]);

        expect(unauthReg.status).toBe(401);
        expect(unauthStatus.status).toBe(401);
        expect(unauthList.status).toBe(401);
        expect(badOrigin.status).toBe(403);

        // Verify safe redirect sanitizer blocks open redirects while permitting valid event paths
        expect(sanitizeMemberReturnPath(`/events/${eventOpenA.slug}`)).toBe(`/events/${eventOpenA.slug}`);
        expect(sanitizeMemberReturnPath('/events')).toBe('/events');
        expect(sanitizeMemberReturnPath('https://evil.com')).toBe('/profile');
        expect(sanitizeMemberReturnPath('//evil.com')).toBe('/profile');
        expect(sanitizeMemberReturnPath('/events/foo?redirect=evil')).toBe('/profile');
    }, 20000);

    it('registers an authenticated member with one click, ignores forged user_id, and prevents duplicates', async () => {
        const meRes = await request(app)
            .get('/api/member/auth/me')
            .set('Cookie', memberOneCookie);
        expect(meRes.status).toBe(200);
        expect(meRes.body.member.email).toBe(memberOne.email);

        const statusBefore = await request(app)
            .get(`/api/member/events/${eventOpenA.slug}/registration`)
            .set('Cookie', memberOneCookie);
        expect(statusBefore.status).toBe(200);
        expect(statusBefore.body.registered).toBe(false);

        // Forged user_id/member_id/email must be ignored; session req.member takes precedence
        const regRes = await request(app)
            .post(`/api/member/events/${eventOpenA.slug}/register`)
            .set('Cookie', memberOneCookie)
            .set('Origin', origin)
            .send({ user_id: memberTwo.id, member_id: memberTwo.id, email: 'attacker@evil.com' });

        expect(regRes.status).toBe(201);
        expect(regRes.body.success).toBe(true);
        expect(regRes.body.registrationId).toBeTruthy();

        const statusAfter = await request(app)
            .get(`/api/member/events/${eventOpenA.slug}/registration`)
            .set('Cookie', memberOneCookie);
        expect(statusAfter.status).toBe(200);
        expect(statusAfter.body.registered).toBe(true);
        expect(String(statusAfter.body.registration.id)).toBe(String(regRes.body.registrationId));

        // Duplicate registration attempt must be rejected with 409
        const dupRes = await request(app)
            .post(`/api/member/events/${eventOpenA.slug}/register`)
            .set('Cookie', memberOneCookie)
            .set('Origin', origin);
        expect(dupRes.status).toBe(409);
        expect(dupRes.body.success).toBe(false);
    }, 25000);

    it('allows registering across multiple events, blocks closed events, and exposes entries in My Registrations and Admin list', async () => {
        const secondEventRes = await request(app)
            .post(`/api/member/events/${eventOpenB.slug}/register`)
            .set('Cookie', memberOneCookie)
            .set('Origin', origin);
        expect(secondEventRes.status).toBe(201);

        const closedRes = await request(app)
            .post(`/api/member/events/${eventClosed.slug}/register`)
            .set('Cookie', memberOneCookie)
            .set('Origin', origin);
        expect(closedRes.status).toBe(403);

        // Appears in user's profile My Registrations endpoint
        const myRegsRes = await request(app)
            .get('/api/member/registrations')
            .set('Cookie', memberOneCookie);
        expect(myRegsRes.status).toBe(200);
        expect(myRegsRes.body.count).toBe(2);
        const slugs = myRegsRes.body.registrations.map((item) => item.event.slug);
        expect(slugs).toContain(eventOpenA.slug);
        expect(slugs).toContain(eventOpenB.slug);

        // Appears in existing admin event registrations list with mapped profile attributes
        const adminRegsRes = await adminAgent.get(`/api/events/admin/${eventOpenA.id}/registrations`);
        expect(adminRegsRes.status).toBe(200);
        expect(adminRegsRes.body.count).toBe(1);
        const recorded = adminRegsRes.body.registrations[0];
        expect(recorded.user_email).toBe(memberOne.email);
        expect(String(recorded.member_id)).toBe(String(memberOne.id));
        expect(recorded.data).toMatchObject({
            name: memberOne.name,
            email: memberOne.email,
            hacker_rank_id: 'alice_hr',
            roll_no: 'BTECH/10555/25',
            branch: 'CHEM',
            cf_handle: 'alice_cf',
        });
        expect(recorded.member_profile).toMatchObject({
            rollNumber: 'BTECH/10555/25',
            branch: 'CHEM',
            branchLabel: 'Chemical Engineering',
        });
        expect(recorded.data.registration_source).toBeUndefined();
    }, 25000);

    it('requires a saved profile for recruitment and rejects the guest registration route', async () => {
        const created = await adminAgent.post('/api/events/admin').send({
            title: 'Test Recruitment Drive',
            slug: `recruitment-${suffix}`,
            description: 'Profile-backed recruitment registration.',
            event_type: 'Recruitment',
            event_date: '30 DEC 2026',
            status: 'published',
            is_published: true,
            registration_enabled: true,
        });
        expect(created.status).toBe(201);
        recruitment = created.body.event;

        const guest = await request(app).post(`/api/events/register/${recruitment.slug}`).send({
            data: { name: 'Bob Historical', email: memberTwo.email, roll_no: 'BTECH/10421/24' },
        });
        expect(guest.status).toBe(403);

        const memberRoute = `/api/member/events/${recruitment.slug}/register`;
        const incomplete = await request(app).post(memberRoute)
            .set('Cookie', memberTwoCookie).set('Origin', origin)
            .send({ roll_no: 'BTECH/10421/24', branch: 'IT' });
        expect(incomplete.status).toBe(422);

        const saved = await request(app).put('/api/member/profile')
            .set('Cookie', memberTwoCookie).set('Origin', origin)
            .send({
                name: 'Bob Historical',
                hackerRankId: 'bob_hr',
                rollNumber: 'BTECH/10421/24',
                branch: 'IT',
                domains: ['Design'],
            });
        expect(saved.status).toBe(200);
        const registered = await request(app).post(memberRoute)
            .set('Cookie', memberTwoCookie).set('Origin', origin);
        expect(registered.status).toBe(201);
        expect(registered.body.registration.user_id).toBe(memberTwo.id);
    }, 25000);

    it('updates candidate profile Roll Number & Branch in Supabase without mutating prior registration snapshots, and supports All Registrations & CSV export', async () => {
        // Existing memberTwo (initially null roll_number & branch) rejects invalid roll number / branch
        const badRollUpdate = await request(app)
            .put('/api/member/profile')
            .set('Cookie', memberTwoCookie)
            .set('Origin', origin)
            .send({
                name: 'Bob Historical',
                hackerRankId: 'bob_hr',
                rollNumber: 'INVALID',
                branch: 'CSE',
                domains: ['Design'],
            });
        expect(badRollUpdate.status).toBe(400);

        const validUpdate = await request(app)
            .put('/api/member/profile')
            .set('Cookie', memberTwoCookie)
            .set('Origin', origin)
            .send({
                name: 'Bob Historical',
                hackerRankId: 'bob_hr',
                rollNumber: ' btech/10421/24 ',
                branch: 'IT',
                domains: ['Design'],
            });
        expect(validUpdate.status).toBe(200);
        expect(validUpdate.body.member).toMatchObject({
            rollNumber: 'BTECH/10421/24',
            branch: 'IT',
            branchLabel: 'Information Technology',
        });

        // Prevent accidental clearing once set
        const clearAttempt = await request(app)
            .put('/api/member/profile')
            .set('Cookie', memberTwoCookie)
            .set('Origin', origin)
            .send({
                name: 'Bob Historical',
                hackerRankId: 'bob_hr',
                rollNumber: '',
                branch: 'IT',
                domains: ['Design'],
            });
        expect(clearAttempt.status).toBe(400);

        // Editing memberOne profile updates public.candidate_profiles while preserving historical event_registrations snapshot
        const profileEdit = await request(app)
            .put('/api/member/profile')
            .set('Cookie', memberOneCookie)
            .set('Origin', origin)
            .send({
                name: 'Alice Updated',
                hackerRankId: 'alice_hr',
                rollNumber: 'btech/10999/25',
                branch: 'CSE',
                domains: ['CP/DSA', 'Development'],
            });
        expect(profileEdit.status).toBe(200);

        const [memberDb, regAfterProfileEdit, allRegsRes, eventCsvRes, allCsvRes] = await Promise.all([
            pool.query('SELECT roll_number, branch FROM public.candidate_profiles WHERE user_id = $1', [memberOne.id]),
            adminAgent.get(`/api/events/admin/${eventOpenA.id}/registrations`),
            adminAgent.get(`/api/events/admin/registrations/all?eventId=${eventOpenA.id}&branch=CHEM`),
            adminAgent.get(`/api/events/admin/${eventOpenA.id}/registrations/export`),
            adminAgent.get(`/api/events/admin/registrations/export?eventId=${eventOpenA.id}&branch=CHEM`),
        ]);

        expect(memberDb.rows[0]).toEqual({ roll_number: 'BTECH/10999/25', branch: 'CSE' });

        expect(regAfterProfileEdit.status).toBe(200);
        const snapRow = regAfterProfileEdit.body.registrations[0];
        expect(snapRow.data.roll_no).toBe('BTECH/10555/25');
        expect(snapRow.data.branch).toBe('CHEM');
        expect(snapRow.member_profile.rollNumber).toBe('BTECH/10999/25');
        expect(snapRow.member_profile.branchLabel).toBe('Computer Science and Engineering');

        expect(allRegsRes.status).toBe(200);
        expect(allRegsRes.body.count).toBe(1);
        expect(allRegsRes.body.registrations[0].event.slug).toBe(eventOpenA.slug);

        expect(eventCsvRes.status).toBe(200);
        expect(eventCsvRes.headers['content-type']).toMatch(/text\/csv/);
        expect(eventCsvRes.text).toContain('Pass ID,Registered At,Full Name,College Email,Roll Number,Branch Code,Branch Name');
        expect(eventCsvRes.text).toContain('BTECH/10555/25,CHEM,Chemical Engineering');

        expect(allCsvRes.status).toBe(200);
        expect(allCsvRes.text).toContain('Event Title,Event Slug');
        expect(allCsvRes.text).toContain(eventOpenA.slug);
    }, 30000);

    it('preserves historical guest registrations without silently linking or duplicating on same-email member registration', async () => {
        const statusRes = await request(app)
            .get(`/api/member/events/${eventOpenB.slug}/registration`)
            .set('Cookie', memberTwoCookie);
        expect(statusRes.status).toBe(200);
        expect(statusRes.body.registered).toBe(true);
        expect(statusRes.body.registration.matchedBy).toBe('email');

        const attemptRes = await request(app)
            .post(`/api/member/events/${eventOpenB.slug}/register`)
            .set('Cookie', memberTwoCookie)
            .set('Origin', origin);
        expect(attemptRes.status).toBe(409);
        expect(attemptRes.body.message).toMatch(/already exists/i);

        // Verify the historical guest row remains unlinked (user_id IS NULL AND member_id IS NULL) and not duplicated
        const dbCheck = await pool.query(
            `SELECT id, user_id, member_id, user_email
             FROM public.event_registrations
             WHERE event_id = $1 AND LOWER(user_email) = LOWER($2)`,
            [eventOpenB.id, memberTwo.email]
        );
        expect(dbCheck.rows.length).toBe(1);
        expect(dbCheck.rows[0].user_id).toBeNull();
        expect(dbCheck.rows[0].member_id).toBeNull();
    }, 20000);
});
