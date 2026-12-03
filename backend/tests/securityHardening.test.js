import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { mockPoolQuery, mockPoolConnect } = vi.hoisted(() => {
    process.env.SESSION_SECRET = 'test-session-secret-minimum-32-characters-long';
    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.BACKEND_URL = 'http://localhost:5000';
    process.env.DATABASE_URL = 'postgresql://postgres:test@127.0.0.1:59999/mock_db';
    process.env.DB_SSL = 'false';
    process.env.GOOGLE_CLIENT_ID = 'mock-google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'mock-google-client-secret';

    return {
        mockPoolQuery: vi.fn(),
        mockPoolConnect: vi.fn(),
    };
});

vi.mock('../src/config/db.js', () => {
    const fakePool = {
        query: (...args) => {
            const maybeCb = args[args.length - 1];
            const promise = Promise.resolve(mockPoolQuery(...args));
            if (typeof maybeCb === 'function') {
                promise.then((res) => maybeCb(null, res)).catch((err) => maybeCb(err));
                return undefined;
            }
            return promise;
        },
        connect: (...args) => mockPoolConnect(...args),
        on: vi.fn(),
        end: vi.fn().mockResolvedValue(undefined),
    };
    return {
        default: fakePool,
        pool: fakePool,
    };
});

vi.mock('../src/middleware/requireAdmin.js', async (importOriginal) => ({
    ...await importOriginal(),
    requireAdmin: (req, res, next) => {
        if (req.headers['x-test-unauth'] === '1') {
            return res.status(401).json({ success: false, message: 'Authentication required.' });
        }
        req.admin = {
            id: 1,
            name: 'Audit Admin',
            email: 'admin@bitmesra.ac.in',
            role: 'admin',
            adminLevel: 1,
        };
        return next();
    },
}));

import app from '../src/app.js';
import {
    MAX_PG_BIGINT,
    parsePositiveBigInt,
    parsePaginationParams,
    formatPaginationMeta,
    extractOriginFromHeader,
} from '../src/config/security.js';

describe('Security hardening, validation bounds & pagination guards', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPoolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    });

    describe('parsePositiveBigInt & pagination utilities', () => {
        it('accepts valid positive 64-bit integer identifiers and rejects overflow/malformed IDs', () => {
            expect(parsePositiveBigInt('1')).toBe('1');
            expect(parsePositiveBigInt('9223372036854775807')).toBe(MAX_PG_BIGINT.toString());
            expect(parsePositiveBigInt('9223372036854775808')).toBeNull();
            expect(parsePositiveBigInt('99999999999999999999999')).toBeNull();
            expect(parsePositiveBigInt('0')).toBeNull();
            expect(parsePositiveBigInt('-5')).toBeNull();
            expect(parsePositiveBigInt('abc')).toBeNull();
            expect(parsePositiveBigInt('12; DROP TABLE events')).toBeNull();
        });

        it('clamps pagination parameters and computes accurate metadata', () => {
            expect(parsePaginationParams({ page: '-3', limit: '9999' }, { defaultLimit: 50, maxLimit: 200 }))
                .toEqual({ page: 1, limit: 200, offset: 0 });

            expect(parsePaginationParams({ page: '3', limit: '25' }, { defaultLimit: 50, maxLimit: 200 }))
                .toEqual({ page: 3, limit: 25, offset: 50 });

            expect(formatPaginationMeta({ page: 2, limit: 50, total: 120 })).toEqual({
                page: 2,
                limit: 50,
                total: 120,
                totalPages: 3,
                hasNext: true,
                hasPrev: true,
            });
        });

        it('extracts normalized origin from Origin or Referer headers', () => {
            const withOrigin = {
                get: (h) => (h.toLowerCase() === 'origin' ? 'https://iet.example.com/' : undefined),
            };
            expect(extractOriginFromHeader(withOrigin)).toBe('https://iet.example.com');

            const withReferer = {
                get: (h) => (h.toLowerCase() === 'referer' ? 'https://evil.example/phish?x=1' : undefined),
            };
            expect(extractOriginFromHeader(withReferer)).toBe('https://evil.example');
        });
    });

    describe('Health readiness probe (/api/health & /api/health/ready)', () => {
        it('returns 200 ready when database responds', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
            const res = await request(app).get('/api/health/ready');
            expect(res.status).toBe(200);
            expect(res.body).toEqual({
                success: true,
                status: 'ready',
                database: 'connected',
            });
        });

        it('returns 503 unavailable when database fails', async () => {
            mockPoolQuery.mockRejectedValueOnce(new Error('ECONNREFUSED'));
            const res = await request(app).get('/api/health/ready');
            expect(res.status).toBe(503);
            expect(res.body).toEqual({
                success: false,
                status: 'unavailable',
                database: 'disconnected',
            });
        });
    });

    describe('Bigint overflow & malformed route ID protections', () => {
        it('treats oversized numeric-like /view/:slugOrId as slug string (404, not 500)', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [] });
            const res = await request(app).get('/api/events/view/99999999999999999999999');

            expect(res.status).toBe(404);
            expect(res.body.success).toBe(false);
            expect(mockPoolQuery).toHaveBeenCalledTimes(1);
            const [sql, params] = mockPoolQuery.mock.calls[0];
            expect(sql).toContain('e.slug = $1');
            expect(sql).not.toContain('e.id = $1');
            expect(params).toEqual(['99999999999999999999999']);
        });

        it('rejects oversized event ID on archive, restore, and delete endpoints with 400', async () => {
            const archiveRes = await request(app)
                .patch('/api/events/admin/99999999999999999999999/archive')
                .set('Origin', 'http://localhost:5173');
            expect(archiveRes.status).toBe(400);

            const restoreRes = await request(app)
                .patch('/api/events/admin/abc-not-id/restore')
                .set('Origin', 'http://localhost:5173');
            expect(restoreRes.status).toBe(400);

            const deleteRes = await request(app)
                .delete('/api/events/admin/99999999999999999999999')
                .set('Origin', 'http://localhost:5173');
            expect(deleteRes.status).toBe(400);

            expect(mockPoolQuery).not.toHaveBeenCalled();
        });
    });

    describe('CSRF cross-site Origin / Referer rejection', () => {
        it('blocks untrusted Origin on /api/auth/logout with 403', async () => {
            const res = await request(app)
                .post('/api/auth/logout')
                .set('Origin', 'https://attacker.example');

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        });

        it('blocks untrusted Referer on /api/events/admin mutations with 403', async () => {
            const res = await request(app)
                .post('/api/events/admin')
                .set('Referer', 'https://evil-csrf.example/form.html')
                .send({ title: 'Evil' });

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        });

        it('blocks untrusted Origin on public /api/events/register/:slugOrId with 403', async () => {
            const res = await request(app)
                .post('/api/events/register/coding-night')
                .set('Origin', 'https://evil.example')
                .send({ name: 'Test' });

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        });
    });

    describe('Pagination bounds & LIKE wildcard escaping in SQL repository', () => {
        it('clamps limit<=200, page>=1 and escapes %, _, \\ wildcards in search query', async () => {
            mockPoolQuery
                // findEventBySlugOrId
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 1,
                            title: 'Scale Event',
                            slug: 'scale-event',
                            tagline: 'Tag',
                            description: 'Desc',
                            event_type: 'Workshop',
                            event_date: '2026-12-20',
                            event_time: '17:00',
                            venue: 'RnD 214',
                            status: 'published',
                            is_published: true,
                            registration_enabled: true,
                            custom_fields: [],
                            deleted_at: null,
                            registration_count: 5,
                        },
                    ],
                })
                // count query
                .mockResolvedValueOnce({ rows: [{ total: 1 }] })
                // paged rows query
                .mockResolvedValueOnce({ rows: [] })
                // fieldKeys query
                .mockResolvedValueOnce({ rows: [{ key: 'name' }] });

            const res = await request(app)
                .get('/api/events/admin/1/registrations?page=-2&limit=9999&search=100%25_test\\slash');

            expect(res.status).toBe(200);
            expect(res.body.pagination).toEqual({
                page: 1,
                limit: 200,
                total: 1,
                totalPages: 1,
                hasNext: false,
                hasPrev: false,
            });

            const countCall = mockPoolQuery.mock.calls[1];
            const pageCall = mockPoolQuery.mock.calls[2];
            expect(countCall[0]).toContain("ESCAPE '\\'");
            expect(countCall[1]).toEqual([1, '%100\\%\\_test\\\\slash%']);
            expect(pageCall[1]).toEqual([1, '%100\\%\\_test\\\\slash%', 200, 0]);
        });
    });

    describe('Slug collision (23505) retry & 409 handling', () => {
        const validEventPayload = {
            title: 'Collision Workshop',
            description: 'Handling concurrent duplicate event slugs cleanly.',
            event_type: 'Workshop',
            event_date: '2026-12-28',
            venue: 'Lecture Hall 1',
        };

        it('retries slug once on PostgreSQL 23505 conflict and returns 201', async () => {
            const dupErr = Object.assign(new Error('duplicate key value violates unique constraint'), {
                code: '23505',
            });

            mockPoolQuery
                // resolveUniqueSlug -> findEventBySlugOrId
                .mockResolvedValueOnce({ rows: [] })
                // first INSERT fails with 23505
                .mockRejectedValueOnce(dupErr)
                // retry INSERT succeeds
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 42,
                            title: validEventPayload.title,
                            slug: 'collision-workshop-abcd',
                            description: validEventPayload.description,
                            event_type: 'Workshop',
                            event_date: '2026-12-28',
                            venue: 'Lecture Hall 1',
                            status: 'draft',
                            is_published: false,
                            registration_enabled: false,
                            custom_fields: [],
                            deleted_at: null,
                            registration_count: 0,
                        },
                    ],
                });

            const res = await request(app)
                .post('/api/events/admin')
                .set('Origin', 'http://localhost:5173')
                .send(validEventPayload);

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(mockPoolQuery).toHaveBeenCalledTimes(3);
        });

        it('returns 409 (never 500) if retry slug insert also hits 23505', async () => {
            const dupErr = Object.assign(new Error('duplicate key value violates unique constraint'), {
                code: '23505',
            });

            mockPoolQuery
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(dupErr)
                .mockRejectedValueOnce(dupErr);

            const res = await request(app)
                .post('/api/events/admin')
                .set('Origin', 'http://localhost:5173')
                .send(validEventPayload);

            expect(res.status).toBe(409);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toMatch(/slug already exists/i);
        });
    });

    describe('CSV export formula injection protection', () => {
        it('neutralizes leading =, +, -, @ characters in CSV cells', async () => {
            const { buildRegistrationsCsv } = await import('../src/controllers/event.controllers.js');
            const csv = buildRegistrationsCsv([
                {
                    id: 77,
                    member_id: null,
                    created_at: '2026-12-01T10:00:00.000Z',
                    user_email: 'guest@bitmesra.ac.in',
                    data: {
                        name: '=HYPERLINK("http://evil.example","Click")',
                        email: 'guest@bitmesra.ac.in',
                        roll_no: '+12345',
                        branch: 'CSE',
                        team: '-cmd|calc',
                        handle: '@evil',
                    },
                },
            ]);

            expect(csv).toContain("\"'=HYPERLINK");
            expect(csv).toContain("'+12345");
            expect(csv).toContain("'-cmd|calc");
            expect(csv).toContain("'@evil");
        });
    });

    describe('Unified PostgreSQL session store & role enforcement', () => {
        it('stores OAuth session state in unified public.sessions and issues iet.sid cookie', async () => {
            const res = await request(app)
                .post('/api/member/auth/oauth/google/register')
                .set('Origin', 'http://localhost:5173')
                .send({
                    hackerRankId: 'unit_hr',
                    rollNumber: 'BTECH/10555/25',
                    branch: 'CSE',
                });

            expect(res.status).toBe(200);
            const setCookies = res.headers['set-cookie'] || [];
            expect(setCookies.some((c) => c.startsWith('iet.sid=') && c.includes('Path=/'))).toBe(true);
            expect(setCookies.some((c) => c.startsWith('connect.sid='))).toBe(false);
            expect(setCookies.some((c) => c.startsWith('iet.member.sid='))).toBe(false);

            const executedSql = mockPoolQuery.mock.calls.map(([sql]) => String(sql)).join('\n');
            expect(executedSql).toContain('sessions');
            expect(executedSql).not.toContain('admin_sessions');
            expect(executedSql).not.toContain('member_sessions');
        });

        it('ignores legacy or invalid cookies without querying public.sessions', async () => {
            const [memberMeRes, sessionRes] = await Promise.all([
                request(app)
                    .get('/api/member/auth/me')
                    .set('Cookie', 'connect.sid=s%3Asomeadminsid.invalidsig; iet.member.sid=s%3Afake.bad'),
                request(app)
                    .get('/api/auth/session')
                    .set('Cookie', 'connect.sid=s%3Afake.bad; iet.member.sid=s%3Afake2.bad2; iet.sid=s%3Atampered.sig'),
            ]);

            expect(memberMeRes.status).toBe(401);
            expect(sessionRes.status).toBe(200);
            expect(sessionRes.headers['cache-control']).toBe('no-store');
            expect(sessionRes.body).toEqual({
                success: true,
                authenticated: false,
                role: 'guest',
                accountType: null,
                admin: null,
                member: null,
            });
            expect(mockPoolQuery).not.toHaveBeenCalled();
        });

        it('returns 403 when an authenticated admin accesses candidate-only endpoints', async () => {
            const adminSid = 'unit-admin-sid';
            const sig = crypto
                .createHmac('sha256', process.env.SESSION_SECRET)
                .update(adminSid)
                .digest('base64')
                .replace(/=+$/, '');
            const adminCookie = `iet.sid=${encodeURIComponent(`s:${adminSid}.${sig}`)}`;

            mockPoolQuery.mockImplementation(async (sql) => {
                const text = String(sql);
                if (text.includes('sessions')) {
                    return { rows: [{ sess: { cookie: { originalMaxAge: 3600000 }, userId: 99, role: 'admin' } }] };
                }
                if (text.includes('FROM public.users')) {
                    return {
                        rows: [{
                            id: 99,
                            name: 'Unit Admin',
                            email: 'unit.admin.25@bitmesra.ac.in',
                            role: 'admin',
                            is_active: true,
                        }],
                    };
                }
                return { rows: [] };
            });

            const res = await request(app)
                .get('/api/member/auth/me')
                .set('Cookie', adminCookie);

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toBe('Access forbidden. Candidate account required.');
        });

        it('exposes candidate role on /api/auth/session and returns 403 in real requireAdmin for candidate sessions', async () => {
            const candidateSid = 'unit-candidate-sid';
            const sig = crypto
                .createHmac('sha256', process.env.SESSION_SECRET)
                .update(candidateSid)
                .digest('base64')
                .replace(/=+$/, '');
            const candidateCookie = `iet.sid=${encodeURIComponent(`s:${candidateSid}.${sig}`)}`;

            mockPoolQuery.mockImplementation(async (sql) => {
                const text = String(sql);
                if (text.includes('sessions')) {
                    return { rows: [{ sess: { cookie: { originalMaxAge: 3600000 }, userId: 100, role: 'candidate' } }] };
                }
                if (text.includes('FROM public.users')) {
                    return {
                        rows: [{
                            id: 100,
                            name: 'Unit Candidate',
                            email: 'unit.candidate@bitmesra.ac.in',
                            role: 'candidate',
                            is_active: true,
                        }],
                    };
                }
                return { rows: [] };
            });

            const sessionRes = await request(app)
                .get('/api/auth/session')
                .set('Cookie', candidateCookie);
            expect(sessionRes.status).toBe(200);
            expect(sessionRes.body.role).toBe('candidate');
            expect(sessionRes.body.admin).toBeNull();

            const { requireAdmin: realRequireAdmin } = await vi.importActual('../src/middleware/requireAdmin.js');
            const fakeRes = {
                statusCode: 200,
                body: null,
                status(code) {
                    this.statusCode = code;
                    return this;
                },
                json(payload) {
                    this.body = payload;
                    return this;
                },
            };
            const nextFn = vi.fn();
            await realRequireAdmin({ session: { userId: 100, role: 'candidate' } }, fakeRes, nextFn);

            expect(nextFn).not.toHaveBeenCalled();
            expect(fakeRes.statusCode).toBe(403);
            expect(fakeRes.body).toEqual({
                success: false,
                message: 'Access forbidden. Admin role required.',
            });
        });
    });
});
