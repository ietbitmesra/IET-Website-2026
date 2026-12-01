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
    const line = list.find((item) => item.startsWith(`${cookieName}=`));
    if (!line) return null;
    const match = line.match(new RegExp(`${cookieName}=s%3A([^.]+)\\.`));
    return match ? decodeURIComponent(match[1]) : null;
}

describe.skipIf(!isIsolatedLocal)('Isolated Admin & Member Session Isolation, OAuth & Expiry', () => {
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

    it('isolates member OAuth registration -> callback regeneration in member_sessions and persists across refresh', async () => {
        process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'isolated-audit-benchmark-secret-min-32-chars!';
        process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
        process.env.BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:4000';
        process.env.DB_SSL = 'false';
        process.env.GOOGLE_CLIENT_ID = 'isolated-test-google-client-id';
        process.env.GOOGLE_CLIENT_SECRET = 'isolated-test-google-client-secret';

        ({ default: dbPool } = await import('../src/config/db.js'));
        ({ default: app } = await import('../src/app.js'));
        adminPool = new pg.Pool({ connectionString: dbUrl, ssl: false });

        const bcrypt = (await import('bcryptjs')).default;
        const passHash = await bcrypt.hash(adminPassword, 10);
        await adminPool.query(
            `INSERT INTO public.admins (name, college_email, password_hash, role, is_active)
             VALUES ('Isolation Admin', $1, $2, 'admin', TRUE)
             ON CONFLICT (college_email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE`,
            [adminEmail, passHash]
        );

        const adminCntBefore = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.admin_sessions')).rows[0].cnt;

        // 1. Start Google OAuth registration
        const regAgent = request.agent(app);
        const startRes = await regAgent
            .post('/api/member/auth/oauth/google/register')
            .set('Origin', 'http://localhost:5173')
            .send({
                hackerRankId: 'iso_hr_user',
                rollNumber: 'btech/10555/25',
                branch: 'CSE',
            });

        expect(startRes.status).toBe(200);
        expect(startRes.body.authorizationUrl).toContain('accounts.google.com');

        const preCallbackCookie = startRes.headers['set-cookie'] || [];
        expect(preCallbackCookie.some((c) => c.startsWith('iet.member.sid='))).toBe(true);
        expect(preCallbackCookie.some((c) => c.startsWith('connect.sid='))).toBe(false);

        const preSid = extractRawSid(preCallbackCookie, 'iet.member.sid');
        expect(preSid).toBeTruthy();

        const preMemberRow = await adminPool.query('SELECT sid, sess FROM public.member_sessions WHERE sid = $1', [preSid]);
        expect(preMemberRow.rows).toHaveLength(1);
        expect(preMemberRow.rows[0].sess.memberOAuthState?.state).toBeTruthy();

        // Confirm admin_sessions untouched by member OAuth initiation
        const adminCntDuringOAuth = (await adminPool.query('SELECT COUNT(*)::int AS cnt FROM public.admin_sessions')).rows[0].cnt;
        expect(adminCntDuringOAuth).toBe(adminCntBefore);

        const authUrl = new URL(startRes.body.authorizationUrl);
        const stateParam = authUrl.searchParams.get('state');

        // 2. Stub external Google token & userinfo endpoints
        const googleSub = `google-iso-${suffix}`;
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
                            sub: googleSub,
                            email: memberEmail,
                            email_verified: true,
                            name: 'OAuth Isolated Member',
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

        // 3. Complete OAuth callback and confirm session regeneration & DB persistence
        const callbackRes = await regAgent.get(`/api/member/auth/oauth/google/callback?code=test-code-1&state=${encodeURIComponent(stateParam)}`);
        expect(callbackRes.status).toBe(302);
        expect(callbackRes.headers.location).toBe('http://localhost:5173/profile');

        const postCallbackCookies = callbackRes.headers['set-cookie'] || [];
        const postSid = extractRawSid(postCallbackCookies, 'iet.member.sid');
        expect(postSid).toBeTruthy();
        expect(postSid).not.toBe(preSid);

        // Old OAuth pre-session destroyed; new regenerated session saved in member_sessions
        const oldRowCheck = await adminPool.query('SELECT sid FROM public.member_sessions WHERE sid = $1', [preSid]);
        const newRowCheck = await adminPool.query('SELECT sid, sess FROM public.member_sessions WHERE sid = $1', [postSid]);
        expect(oldRowCheck.rows).toHaveLength(0);
        expect(newRowCheck.rows).toHaveLength(1);
        expect(newRowCheck.rows[0].sess.memberId).toBeTruthy();

        // Replay of same state/code fails cleanly
        const replayRes = await regAgent.get(`/api/member/auth/oauth/google/callback?code=test-code-1&state=${encodeURIComponent(stateParam)}`);
        expect(replayRes.status).toBe(302);
        expect(replayRes.headers.location).toContain('error=oauth_failed');

        // 4. Simulate page refresh (fresh request carrying regenerated iet.member.sid cookie)
        const refreshCookie = signCookie('iet.member.sid', postSid, process.env.SESSION_SECRET);
        const meAfterRefresh = await request(app).get('/api/member/auth/me').set('Cookie', refreshCookie);
        expect(meAfterRefresh.status).toBe(200);
        expect(meAfterRefresh.body.member).toMatchObject({
            email: memberEmail,
            rollNumber: 'BTECH/10555/25',
            branch: 'CSE',
        });

        // Cross-check: admin /api/auth/me rejects member cookie
        const adminCheckWithMemberCookie = await request(app).get('/api/auth/me').set('Cookie', refreshCookie);
        expect(adminCheckWithMemberCookie.status).toBe(401);
    });

    it('supports simultaneous admin + member logins in one browser and strictly isolates both logouts', async () => {
        // Insert an isolated member + active session directly to build a deterministic coexisting browser
        const mRes = await adminPool.query(
            `INSERT INTO public.members (name, email, hacker_rank_id, roll_number, branch)
             VALUES ('Coexist Member', $1, 'coexist_hr', 'BTECH/10777/25', 'ECE')
             ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
             RETURNING id`,
            [`coexist.${suffix}@bitmesra.ac.in`]
        );
        const memberId = mRes.rows[0].id;
        const memberSid = `coexist-mem-${suffix}-${crypto.randomBytes(6).toString('hex')}`;
        const expireAt = new Date(Date.now() + 3600_000);
        await adminPool.query(
            `INSERT INTO public.member_sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [memberSid, JSON.stringify({ cookie: { originalMaxAge: 3600000, path: '/api/member' }, memberId }), expireAt]
        );
        const memberCookie = signCookie('iet.member.sid', memberSid, process.env.SESSION_SECRET);

        // Log admin in via HTTP in the same shared browser agent
        const sharedBrowser = request.agent(app);
        const adminLogin = await sharedBrowser
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .send({ email: adminEmail, password: adminPassword });
        expect(adminLogin.status).toBe(200);

        const adminCookieHeader = (adminLogin.headers['set-cookie'] || []).find((c) => c.startsWith('connect.sid='));
        expect(adminCookieHeader).toBeTruthy();
        expect(adminCookieHeader).toContain('Path=/');
        const adminSid = extractRawSid(adminCookieHeader, 'connect.sid');

        // Send BOTH browser cookies simultaneously (matching a logged-in admin + member browser tab)
        const combinedCookies = `${adminCookieHeader.split(';')[0]}; ${memberCookie}`;

        const [adminMe1, memberMe1] = await Promise.all([
            request(app).get('/api/auth/me').set('Cookie', combinedCookies),
            request(app).get('/api/member/auth/me').set('Cookie', combinedCookies),
        ]);
        expect(adminMe1.status).toBe(200);
        expect(adminMe1.body.admin.email).toBe(adminEmail);
        expect(memberMe1.status).toBe(200);
        expect(memberMe1.body.member.email).toBe(`coexist.${suffix}@bitmesra.ac.in`);

        // 1. Member logs out while admin remains logged in
        const memberLogout = await request(app)
            .post('/api/member/auth/logout')
            .set('Origin', 'http://localhost:5173')
            .set('Cookie', combinedCookies);
        expect(memberLogout.status).toBe(200);
        const clearedMemberHeaders = memberLogout.headers['set-cookie'] || [];
        expect(clearedMemberHeaders.some((c) => c.startsWith('iet.member.sid='))).toBe(true);
        expect(clearedMemberHeaders.some((c) => c.startsWith('connect.sid='))).toBe(false);

        const memDbAfterLogout = await adminPool.query('SELECT sid FROM public.member_sessions WHERE sid = $1', [memberSid]);
        const admDbAfterMemLogout = await adminPool.query('SELECT sid FROM public.admin_sessions WHERE sid = $1', [adminSid]);
        expect(memDbAfterLogout.rows).toHaveLength(0);
        expect(admDbAfterMemLogout.rows).toHaveLength(1);

        const [adminStillIn, memberSignedOut] = await Promise.all([
            request(app).get('/api/auth/me').set('Cookie', combinedCookies),
            request(app).get('/api/member/auth/me').set('Cookie', combinedCookies),
        ]);
        expect(adminStillIn.status).toBe(200);
        expect(memberSignedOut.status).toBe(401);

        // 2. Re-establish member session, then log ADMIN out while MEMBER remains logged in
        const memberSid2 = `coexist-mem2-${suffix}-${crypto.randomBytes(6).toString('hex')}`;
        await adminPool.query(
            `INSERT INTO public.member_sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [memberSid2, JSON.stringify({ cookie: { originalMaxAge: 3600000, path: '/api/member' }, memberId }), expireAt]
        );
        const memberCookie2 = signCookie('iet.member.sid', memberSid2, process.env.SESSION_SECRET);
        const combinedCookies2 = `${adminCookieHeader.split(';')[0]}; ${memberCookie2}`;

        const adminLogout = await request(app)
            .post('/api/auth/logout')
            .set('Origin', 'http://localhost:5173')
            .set('Cookie', combinedCookies2);
        expect(adminLogout.status).toBe(200);
        const clearedAdminHeaders = adminLogout.headers['set-cookie'] || [];
        expect(clearedAdminHeaders.some((c) => c.startsWith('connect.sid='))).toBe(true);
        expect(clearedAdminHeaders.some((c) => c.startsWith('iet.member.sid='))).toBe(false);

        const admDbAfterAdmLogout = await adminPool.query('SELECT sid FROM public.admin_sessions WHERE sid = $1', [adminSid]);
        const memDbAfterAdmLogout = await adminPool.query('SELECT sid FROM public.member_sessions WHERE sid = $1', [memberSid2]);
        expect(admDbAfterAdmLogout.rows).toHaveLength(0);
        expect(memDbAfterAdmLogout.rows).toHaveLength(1);

        const [adminSignedOut, memberStillIn] = await Promise.all([
            request(app).get('/api/auth/me').set('Cookie', combinedCookies2),
            request(app).get('/api/member/auth/me').set('Cookie', combinedCookies2),
        ]);
        expect(adminSignedOut.status).toBe(401);
        expect(memberStillIn.status).toBe(200);
        expect(memberStillIn.body.member.email).toBe(`coexist.${suffix}@bitmesra.ac.in`);
    });

    it('rejects invalid, tampered, cross-store, and expired session cookies cleanly', async () => {
        const pastExpire = new Date(Date.now() - 60 * 60 * 1000);
        const expAdminSid = `exp-adm-${suffix}`;
        const expMemberSid = `exp-mem-${suffix}`;
        await adminPool.query(
            `INSERT INTO public.admin_sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [expAdminSid, JSON.stringify({ cookie: { originalMaxAge: 1000 }, adminId: 1 }), pastExpire]
        );
        await adminPool.query(
            `INSERT INTO public.member_sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
            [expMemberSid, JSON.stringify({ cookie: { originalMaxAge: 1000 }, memberId: 1 }), pastExpire]
        );

        const [tamperedMem, tamperedAdm, expiredMem, expiredAdm, forgedCrossAdmin] = await Promise.all([
            request(app).get('/api/member/auth/me').set('Cookie', 'iet.member.sid=s%3Afake.invalidsig'),
            request(app).get('/api/auth/me').set('Cookie', 'connect.sid=s%3Afake.invalidsig'),
            request(app).get('/api/member/auth/me').set('Cookie', signCookie('iet.member.sid', expMemberSid, process.env.SESSION_SECRET)),
            request(app).get('/api/auth/me').set('Cookie', signCookie('connect.sid', expAdminSid, process.env.SESSION_SECRET)),
            // Even if admin_sessions carried a bogus memberId payload, /api/member must ignore connect.sid completely!
            (async () => {
                const crossSid = `cross-adm-sid-${suffix}`;
                await adminPool.query(
                    `INSERT INTO public.admin_sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
                    [crossSid, JSON.stringify({ cookie: { originalMaxAge: 3600000 }, memberId: 1 }), new Date(Date.now() + 3600000)]
                );
                return request(app)
                    .get('/api/member/auth/me')
                    .set('Cookie', signCookie('connect.sid', crossSid, process.env.SESSION_SECRET));
            })(),
        ]);

        expect(tamperedMem.status).toBe(401);
        expect(tamperedAdm.status).toBe(401);
        expect(expiredMem.status).toBe(401);
        expect(expiredAdm.status).toBe(401);
        expect(forgedCrossAdmin.status).toBe(401);
    });
});
