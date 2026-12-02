import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import pg from 'pg';

const dbUrl = process.env.DATABASE_URL || '';
const isIsolatedLocal =
    process.env.RUN_ISOLATED_SCALE_TESTS === 'true' &&
    Boolean(dbUrl) &&
    !/supabase/i.test(dbUrl) &&
    /^postgres(ql)?:\/\/[^@]*@?(127\.0\.0\.1|localhost)(:\d+)?\//i.test(dbUrl);

function signCookie(name, sid, secret) {
    const sig = crypto
        .createHmac('sha256', secret)
        .update(sid)
        .digest('base64')
        .replace(/=+$/, '');
    return `${name}=${encodeURIComponent(`s:${sid}.${sig}`)}`;
}

function extractRawSid(setCookieHeaders, cookieName) {
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
    const line = list.find((item) => item.startsWith(`${cookieName}=`) && !item.includes('Expires=Thu, 01 Jan 1970'));
    if (!line) return null;
    const match = line.match(new RegExp(`${cookieName}=s%3A([^.]+)\\.`));
    return match ? decodeURIComponent(match[1]) : null;
}

function mockGoogleOAuthResponses({ sub, email, name = 'OAuth Test User' }) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (targetUrl) => {
            const url = String(targetUrl);
            if (url.includes('oauth2.googleapis.com/token')) {
                return new Response(JSON.stringify({ access_token: 'mock-access-token' }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            if (url.includes('openidconnect.googleapis.com/v1/userinfo')) {
                return new Response(
                    JSON.stringify({
                        sub,
                        email,
                        email_verified: true,
                        name,
                        picture: null,
                    }),
                    {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    }
                );
            }
            throw new Error(`Unexpected external fetch URL: ${url}`);
        })
    );
}

describe.skipIf(!isIsolatedLocal)('Isolated Unified Users, Sessions, OAuth & Role Security', () => {
    let app;
    let dbPool;
    let adminPool;
    const suffix = Date.now();
    const adminEmail = `iso.admin.${suffix}.25@bitmesra.ac.in`;
    const adminPassword = 'IsolatedAdminPassword123!';
    const memberEmail = `iso.member.${suffix}@bitmesra.ac.in`;

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        if (dbPool) await dbPool.end().catch(() => {});
        if (adminPool) await adminPool.end().catch(() => {});
    });

    it('creates unified candidate via OAuth registration -> callback regeneration in public.sessions (iet.sid) and persists across refresh', async () => {
        process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'isolated-audit-benchmark-secret-min-32-chars!';
        process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
        process.env.BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:4000';
        process.env.DB_SSL = 'false';
        process.env.GOOGLE_CLIENT_ID = 'isolated-test-google-client-id';
        process.env.GOOGLE_CLIENT_SECRET = 'isolated-test-google-client-secret';
        process.env.GITHUB_CLIENT_ID = 'isolated-test-github-client-id';
        process.env.GITHUB_CLIENT_SECRET = 'isolated-test-github-client-secret';

        ({ default: dbPool } = await import('../src/config/db.js'));
        ({ default: app } = await import('../src/app.js'));
        adminPool = new pg.Pool({ connectionString: dbUrl, ssl: false });

        const bcrypt = (await import('bcryptjs')).default;
        const passHash = await bcrypt.hash(adminPassword, 10);
        await adminPool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ('Isolation Admin', $1, $2, 'admin', TRUE)
             ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE`,
            [adminEmail, passHash]
        );

        const legacyMembersBefore = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.members')).rows[0].cnt;
        const legacySessionsBefore = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.member_sessions')).rows[0].cnt;

        // 1. Start Google OAuth registration (attempting role: 'admin' in body must be ignored)
        const regAgent = request.agent(app);
        const startRes = await regAgent
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({
                hackerRankId: 'iso_hr_user',
                rollNumber: 'btech/10555/25',
                branch: 'CSE',
                role: 'admin',
            });

        expect(startRes.status).toBe(200);
        expect(startRes.body.authorizationUrl).toContain('accounts.google.com');

        const preCallbackCookie = startRes.headers['set-cookie'] || [];
        expect(preCallbackCookie.some((c) => c.startsWith('iet.sid=') && c.includes('Path=/'))).toBe(true);

        const preSid = extractRawSid(preCallbackCookie, 'iet.sid');
        expect(preSid).toBeTruthy();

        const preSessRow = await adminPool.query('SELECT sid, sess FROM public.sessions WHERE sid = $1', [preSid]);
        expect(preSessRow.rows).toHaveLength(1);
        expect(preSessRow.rows[0].sess.memberOAuthState?.state).toBeTruthy();

        const authUrl = new URL(startRes.body.authorizationUrl);
        const stateParam = authUrl.searchParams.get('state');

        // 2. Stub Google endpoints with mixed-case email to verify normalization
        const googleSub = `google-iso-${suffix}`;
        mockGoogleOAuthResponses({
            sub: googleSub,
            email: `ISO.MEMBER.${suffix}@BITMesra.ac.in`,
            name: 'OAuth Unified Candidate',
        });

        // 3. Complete OAuth callback and confirm session regeneration & unified DB writes
        const callbackRes = await regAgent.get(`/api/member/auth/oauth/google/callback?code=test-code-1&state=${encodeURIComponent(stateParam)}`);
        expect(callbackRes.status).toBe(302);
        expect(callbackRes.headers.location).toBe('http://localhost:5173/profile');

        const postCallbackCookies = callbackRes.headers['set-cookie'] || [];
        const postSid = extractRawSid(postCallbackCookies, 'iet.sid');
        expect(postSid).toBeTruthy();
        expect(postSid).not.toBe(preSid);

        const oldRowCheck = await adminPool.query('SELECT sid FROM public.sessions WHERE sid = $1', [preSid]);
        const newRowCheck = await adminPool.query('SELECT sid, sess FROM public.sessions WHERE sid = $1', [postSid]);
        expect(oldRowCheck.rows).toHaveLength(0);
        expect(newRowCheck.rows).toHaveLength(1);
        expect(newRowCheck.rows[0].sess.userId).toBeTruthy();
        expect(newRowCheck.rows[0].sess.role).toBe('candidate');

        const dbUser = await adminPool.query(
            `SELECT u.id, u.email, u.password_hash, u.role, cp.roll_number, cp.branch, oa.provider
             FROM public.users u
             JOIN public.candidate_profiles cp ON cp.user_id = u.id
             JOIN public.oauth_accounts oa ON oa.user_id = u.id
             WHERE u.email = $1`,
            [memberEmail]
        );
        expect(dbUser.rows).toHaveLength(1);
        expect(dbUser.rows[0]).toMatchObject({
            email: memberEmail,
            password_hash: null,
            role: 'candidate',
            roll_number: 'BTECH/10555/25',
            branch: 'CSE',
            provider: 'google',
        });

        // Legacy tables must remain untouched
        const legacyMembersAfter = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.members')).rows[0].cnt;
        const legacySessionsAfter = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.member_sessions')).rows[0].cnt;
        expect(legacyMembersAfter).toBe(legacyMembersBefore);
        expect(legacySessionsAfter).toBe(legacySessionsBefore);

        // Replay of same state/code fails cleanly
        const replayRes = await regAgent.get(`/api/member/auth/oauth/google/callback?code=test-code-1&state=${encodeURIComponent(stateParam)}`);
        expect(replayRes.status).toBe(302);
        expect(replayRes.headers.location).toContain('error=oauth_failed');

        // 4. Simulate page refresh carrying regenerated iet.sid cookie
        const refreshCookie = signCookie('iet.sid', postSid, process.env.SESSION_SECRET);
        const meAfterRefresh = await request(app).get('/api/member/auth/me').set('Cookie', refreshCookie);
        expect(meAfterRefresh.status).toBe(200);
        expect(meAfterRefresh.body.member).toMatchObject({
            email: memberEmail,
            rollNumber: 'BTECH/10555/25',
            branch: 'CSE',
            role: 'candidate',
            accountType: 'candidate',
        });

        // Cross-check: admin /api/auth/me returns 403 Forbidden for authenticated candidate without destroying candidate session
        const adminCheckWithCandidateCookie = await request(app).get('/api/auth/me').set('Cookie', refreshCookie);
        expect(adminCheckWithCandidateCookie.status).toBe(403);
        expect(adminCheckWithCandidateCookie.body.message).toBe('Access forbidden. Admin role required.');

        const candidateStillLoggedIn = await request(app).get('/api/member/auth/me').set('Cookie', refreshCookie);
        expect(candidateStillLoggedIn.status).toBe(200);
    });

    it('rejects admin emails during candidate OAuth registration, login, and linking, and blocks candidates from admin login', async () => {
        // 1. Attempt OAuth registration with an admin email (upper-case variant)
        const regAgent = request.agent(app);
        const startRes = await regAgent
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({
                hackerRankId: 'admin_conflict_hr',
                rollNumber: 'BTECH/10555/25',
                branch: 'CSE',
            });
        expect(startRes.status).toBe(200);
        const stateReg = new URL(startRes.body.authorizationUrl).searchParams.get('state');

        mockGoogleOAuthResponses({
            sub: `google-admin-conflict-${suffix}`,
            email: adminEmail.toUpperCase(),
            name: 'Admin Spoof Attempt',
        });

        const blockedRegCallback = await regAgent.get(
            `/api/member/auth/oauth/google/callback?code=adm-code&state=${encodeURIComponent(stateReg)}`
        );
        expect(blockedRegCallback.status).toBe(302);
        expect(blockedRegCallback.headers.location).toContain('error=admin_email_forbidden');

        // 2. Attempt OAuth login with admin email
        const loginAgent = request.agent(app);
        const loginStart = await loginAgent.get('/api/member/auth/oauth/google');
        expect(loginStart.status).toBe(302);
        const stateLogin = new URL(loginStart.headers.location).searchParams.get('state');

        const blockedLoginCallback = await loginAgent.get(
            `/api/member/auth/oauth/google/callback?code=adm-login&state=${encodeURIComponent(stateLogin)}`
        );
        expect(blockedLoginCallback.status).toBe(302);
        expect(blockedLoginCallback.headers.location).toContain('error=admin_email_forbidden');

        // Confirm admin user still has zero candidate_profiles or oauth_accounts rows & remains guest
        const adminRow = (await adminPool.query('SELECT id, role FROM public.users WHERE email = $1', [adminEmail])).rows[0];
        expect(adminRow.role).toBe('admin');

        const [cpCnt, oaCnt, regSessionState, loginSessionState] = await Promise.all([
            adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.candidate_profiles WHERE user_id = $1', [adminRow.id]),
            adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.oauth_accounts WHERE user_id = $1', [adminRow.id]),
            regAgent.get('/api/auth/session'),
            loginAgent.get('/api/auth/session'),
        ]);
        expect(cpCnt.rows[0].cnt).toBe(0);
        expect(oaCnt.rows[0].cnt).toBe(0);
        expect(regSessionState.body.role).toBe('guest');
        expect(loginSessionState.body.role).toBe('guest');

        // 3. Even if a candidate row had a valid bcrypt password_hash, /api/auth/login MUST reject it
        const bcrypt = (await import('bcryptjs')).default;
        const candPassHash = await bcrypt.hash('CandidateSecret123!', 8);
        const candEmailWithPass = `cand.with.pass.${suffix}.25@bitmesra.ac.in`;
        await adminPool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ('Candidate With Hash', $1, $2, 'candidate', TRUE)`,
            [candEmailWithPass, candPassHash]
        );

        const crossAdminLogin = await request(app)
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .send({ email: candEmailWithPass, password: 'CandidateSecret123!' });
        expect(crossAdminLogin.status).toBe(401);
        expect(crossAdminLogin.headers['set-cookie']).toBeUndefined();
    });

    it('rejects invalid, tampered, legacy, role-drifted, and expired session cookies cleanly', async () => {
        const pastExpire = new Date(Date.now() - 60 * 60 * 1000);
        const expSid = `exp-uni-${suffix}`;
        await adminPool.query(
            `INSERT INTO public.sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [expSid, JSON.stringify({ cookie: { originalMaxAge: 1000 }, userId: 1, role: 'admin' }), pastExpire]
        );

        // Forge a session whose role ('admin') contradicts DB user's role ('candidate')
        const driftCand = await adminPool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ('Role Drift Candidate', $1, NULL, 'candidate', TRUE)
             RETURNING id`,
            [`drift.cand.${suffix}@bitmesra.ac.in`]
        );
        const driftSid = `drift-sid-${suffix}`;
        await adminPool.query(
            `INSERT INTO public.sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [
                driftSid,
                JSON.stringify({ cookie: { originalMaxAge: 3600000 }, userId: driftCand.rows[0].id, role: 'admin' }),
                new Date(Date.now() + 3600000),
            ]
        );

        const [tampered, expiredAdm, expiredCand, legacyCookie, driftedRole, driftedSessionStatus] = await Promise.all([
            request(app).get('/api/member/auth/me').set('Cookie', 'iet.sid=s%3Afake.invalidsig'),
            request(app).get('/api/auth/me').set('Cookie', signCookie('iet.sid', expSid, process.env.SESSION_SECRET)),
            request(app).get('/api/member/auth/me').set('Cookie', signCookie('iet.sid', expSid, process.env.SESSION_SECRET)),
            request(app).get('/api/auth/me').set('Cookie', signCookie('connect.sid', expSid, process.env.SESSION_SECRET)),
            request(app).get('/api/auth/me').set('Cookie', signCookie('iet.sid', driftSid, process.env.SESSION_SECRET)),
            request(app).get('/api/auth/session').set('Cookie', signCookie('iet.sid', driftSid, process.env.SESSION_SECRET)),
        ]);

        expect(tampered.status).toBe(401);
        expect(expiredAdm.status).toBe(401);
        expect(expiredCand.status).toBe(401);
        expect(legacyCookie.status).toBe(401);
        expect(driftedRole.status).toBe(401);
        expect(driftedSessionStatus.status).toBe(200);
        expect(driftedSessionStatus.body.role).toBe('guest');
    });

    it('enforces /api/auth/session roles, HTTP 403 boundaries, and unified logout across guest, candidate, and admin', async () => {
        // 1. Guest state
        const guestSession = await request(app).get('/api/auth/session');
        expect(guestSession.status).toBe(200);
        expect(guestSession.body).toEqual({
            success: true,
            authenticated: false,
            role: 'guest',
            accountType: null,
            admin: null,
            member: null,
        });

        // 2. Unified candidate session + admin-only 403 rejections
        const roleCandRes = await adminPool.query(
            `INSERT INTO public.users (name, email, password_hash, role, is_active)
             VALUES ('Role Check Candidate', $1, NULL, 'candidate', TRUE)
             RETURNING id`,
            [`role.member.${suffix}@bitmesra.ac.in`]
        );
        const candidateId = roleCandRes.rows[0].id;
        await adminPool.query(
            `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, roll_number, branch)
             VALUES ($1, 'role_hr', 'BTECH/10888/25', 'IT')`,
            [candidateId]
        );

        const candidateSid = `role-cand-${suffix}-${crypto.randomBytes(6).toString('hex')}`;
        await adminPool.query(
            `INSERT INTO public.sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [
                candidateSid,
                JSON.stringify({ cookie: { originalMaxAge: 3600000 }, userId: candidateId, role: 'candidate' }),
                new Date(Date.now() + 3600000),
            ]
        );
        const candidateCookie = signCookie('iet.sid', candidateSid, process.env.SESSION_SECRET);

        const candidateSession = await request(app).get('/api/auth/session').set('Cookie', candidateCookie);
        expect(candidateSession.status).toBe(200);
        expect(candidateSession.body).toMatchObject({
            success: true,
            authenticated: true,
            role: 'candidate',
            accountType: 'candidate',
            admin: null,
            member: {
                id: candidateId,
                email: `role.member.${suffix}@bitmesra.ac.in`,
                role: 'candidate',
                accountType: 'candidate',
            },
        });

        const candidateForbiddenResponses = await Promise.all([
            request(app).get('/api/auth/me').set('Cookie', candidateCookie),
            request(app).get('/api/admin/dashboard').set('Cookie', candidateCookie),
            request(app).get('/api/events/admin/all').set('Cookie', candidateCookie),
            request(app)
                .post('/api/events/admin')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', candidateCookie)
                .send({ title: 'Should Fail' }),
            request(app)
                .post('/api/auth/logout')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', candidateCookie),
        ]);
        for (const res of candidateForbiddenResponses) {
            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        }

        // Candidate logout transitions session back to guest & deletes session row
        const candLogout = await request(app)
            .post('/api/member/auth/logout')
            .set('Origin', 'http://localhost:5173')
            .set('Cookie', candidateCookie);
        expect(candLogout.status).toBe(200);

        const afterCandLogout = await request(app).get('/api/auth/session').set('Cookie', candidateCookie);
        expect(afterCandLogout.status).toBe(200);
        expect(afterCandLogout.body.role).toBe('guest');
        const candRowRemaining = await adminPool.query('SELECT sid FROM public.sessions WHERE sid = $1', [candidateSid]);
        expect(candRowRemaining.rows).toHaveLength(0);

        // 3. Admin login + legacy cookie eviction + candidate-only 403 rejections + unified logout
        const adminLoginRes = await request(app)
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .send({ email: adminEmail, password: adminPassword });
        expect(adminLoginRes.status).toBe(200);
        expect(adminLoginRes.body.admin).toMatchObject({
            email: adminEmail,
            role: 'admin',
            accountType: 'admin',
        });

        const adminSetCookies = adminLoginRes.headers['set-cookie'] || [];
        const adminSid = extractRawSid(adminSetCookies, 'iet.sid');
        expect(adminSid).toBeTruthy();
        expect(adminSetCookies.some((c) => c.startsWith('connect.sid=') && c.includes('1970'))).toBe(true);
        expect(adminSetCookies.some((c) => c.startsWith('iet.member.sid=') && c.includes('1970'))).toBe(true);

        const adminCookie = signCookie('iet.sid', adminSid, process.env.SESSION_SECRET);

        const adminSession = await request(app).get('/api/auth/session').set('Cookie', adminCookie);
        expect(adminSession.status).toBe(200);
        expect(adminSession.body).toMatchObject({
            success: true,
            authenticated: true,
            role: 'admin',
            accountType: 'admin',
            member: null,
            admin: {
                email: adminEmail,
                role: 'admin',
                accountType: 'admin',
            },
        });

        const adminForbiddenResponses = await Promise.all([
            request(app).get('/api/member/auth/me').set('Cookie', adminCookie),
            request(app)
                .put('/api/member/profile')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', adminCookie)
                .send({ name: 'Should Fail', hackerRankId: 'bad_hr' }),
            request(app).get('/api/member/registrations').set('Cookie', adminCookie),
            request(app).get('/api/member/events/nonexistent-event/registration').set('Cookie', adminCookie),
            request(app)
                .post('/api/member/events/nonexistent-event/register')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', adminCookie),
            request(app)
                .post('/api/member/auth/oauth/google/register')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', adminCookie)
                .send({ hackerRankId: 'adm_hr', rollNumber: 'BTECH/10555/25', branch: 'CSE' }),
            request(app).get('/api/member/auth/oauth/google').set('Cookie', adminCookie),
            request(app)
                .post('/api/member/auth/logout')
                .set('Origin', 'http://localhost:5173')
                .set('Cookie', adminCookie),
        ]);
        for (const res of adminForbiddenResponses) {
            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toBe('Access forbidden. Candidate account required.');
        }

        // Admin stays authenticated across those 403 rejections, then logs out cleanly
        const adminMeStillValid = await request(app).get('/api/auth/me').set('Cookie', adminCookie);
        expect(adminMeStillValid.status).toBe(200);

        const admLogout = await request(app)
            .post('/api/auth/logout')
            .set('Origin', 'http://localhost:5173')
            .set('Cookie', adminCookie);
        expect(admLogout.status).toBe(200);

        const afterAdmLogout = await request(app).get('/api/auth/session').set('Cookie', adminCookie);
        expect(afterAdmLogout.status).toBe(200);
        expect(afterAdmLogout.body.role).toBe('guest');
        const admRowRemaining = await adminPool.query('SELECT sid FROM public.sessions WHERE sid = $1', [adminSid]);
        expect(admRowRemaining.rows).toHaveLength(0);
    });
});
