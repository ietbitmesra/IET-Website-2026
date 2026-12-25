import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import * as adminRepo from '../src/repositories/admin.repository.js';

const ORIGIN = 'http://localhost:5173';

async function loginAsMockAdmin(agent, mockAdmin, password) {
    vi.spyOn(adminRepo, 'findAdminByEmail').mockResolvedValue(mockAdmin);
    vi.spyOn(adminRepo, 'findActiveAdminById').mockResolvedValue(mockAdmin);
    const res = await agent
        .post('/api/auth/login')
        .send({ email: mockAdmin.email, password });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'];
}

describe('Admin Password Change & L2 Account Management Pipeline', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('PUT /api/auth/password', () => {
        it('rejects missing/untrusted Origin with 403', async () => {
            const noOrigin = await request(app)
                .put('/api/auth/password')
                .send({
                    currentPassword: 'OldPassword123!',
                    newPassword: 'NewPassword1234!',
                    confirmPassword: 'NewPassword1234!',
                });
            expect(noOrigin.status).toBe(403);

            const badOrigin = await request(app)
                .put('/api/auth/password')
                .set('Origin', 'https://evil.example.com')
                .send({
                    currentPassword: 'OldPassword123!',
                    newPassword: 'NewPassword1234!',
                    confirmPassword: 'NewPassword1234!',
                });
            expect(badOrigin.status).toBe(403);
        });

        it('rejects unauthenticated requests with 401', async () => {
            const res = await request(app)
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: 'OldPassword123!',
                    newPassword: 'NewPassword1234!',
                    confirmPassword: 'NewPassword1234!',
                });
            expect(res.status).toBe(401);
        });

        it('validates password policy and rejects weak/mismatched/reused passwords', async () => {
            const rawPassword = 'CurrentPassword123!';
            const mockAdmin = {
                id: '501',
                name: 'L2 Admin',
                email: 'l2.policy.25@bitmesra.ac.in',
                password_hash: await bcrypt.hash(rawPassword, 10),
                role: 'admin',
                admin_level: 2,
                is_active: true,
            };
            const agent = request.agent(app);
            await loginAsMockAdmin(agent, mockAdmin, rawPassword);

            const shortPw = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: rawPassword,
                    newPassword: 'short',
                    confirmPassword: 'short',
                });
            expect(shortPw.status).toBe(400);

            const tooLongBytes = 'é'.repeat(37); // 74 UTF-8 bytes
            const byteLimit = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: rawPassword,
                    newPassword: tooLongBytes,
                    confirmPassword: tooLongBytes,
                });
            expect(byteLimit.status).toBe(400);

            const mismatch = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: rawPassword,
                    newPassword: 'NewStrongPassword123!',
                    confirmPassword: 'DifferentPassword123!',
                });
            expect(mismatch.status).toBe(400);

            const reused = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: rawPassword,
                    newPassword: rawPassword,
                    confirmPassword: rawPassword,
                });
            expect(reused.status).toBe(400);

            await agent.post('/api/auth/logout');
        }, 25000);

        it('rejects wrong current password with 401 and does not update hash', async () => {
            const rawPassword = 'CurrentPassword123!';
            const mockAdmin = {
                id: '502',
                name: 'L1 Admin',
                email: 'l1.wrong.25@bitmesra.ac.in',
                password_hash: await bcrypt.hash(rawPassword, 10),
                role: 'admin',
                admin_level: 1,
                is_active: true,
            };
            vi.spyOn(adminRepo, 'findAdminAuthById').mockResolvedValue(mockAdmin);
            const updateSpy = vi.spyOn(adminRepo, 'updateAdminPasswordHash');

            const agent = request.agent(app);
            await loginAsMockAdmin(agent, mockAdmin, rawPassword);

            const res = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: 'WrongCurrentPassword!',
                    newPassword: 'BrandNewPassword123!',
                    confirmPassword: 'BrandNewPassword123!',
                });
            expect(res.status).toBe(401);
            expect(res.body.message).toMatch(/incorrect/i);
            expect(updateSpy).not.toHaveBeenCalled();

            await agent.post('/api/auth/logout');
        }, 25000);

        it('updates password for L2 admin, rotates session, and revokes other sessions', async () => {
            const rawPassword = 'OldL2Password123!';
            const newPassword = 'NewL2Password456!';
            const mockAdmin = {
                id: '503',
                name: 'L2 Changer',
                email: 'l2.change.25@bitmesra.ac.in',
                password_hash: await bcrypt.hash(rawPassword, 10),
                role: 'admin',
                admin_level: 2,
                is_active: true,
            };

            vi.spyOn(adminRepo, 'findAdminAuthById').mockResolvedValue(mockAdmin);
            const updateSpy = vi.spyOn(adminRepo, 'updateAdminPasswordHash').mockImplementation(
                async (id, hash) => {
                    expect(await bcrypt.compare(newPassword, hash)).toBe(true);
                    return { id, name: mockAdmin.name, email: mockAdmin.email, role: 'admin', adminLevel: 2 };
                }
            );
            const revokeSpy = vi.spyOn(adminRepo, 'revokeOtherAdminSessions').mockResolvedValue(1);

            const agent = request.agent(app);
            const oldCookies = await loginAsMockAdmin(agent, mockAdmin, rawPassword);

            const res = await agent
                .put('/api/auth/password')
                .set('Origin', ORIGIN)
                .send({
                    currentPassword: rawPassword,
                    newPassword,
                    confirmPassword: newPassword,
                });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(updateSpy).toHaveBeenCalledTimes(1);
            expect(revokeSpy).toHaveBeenCalledTimes(1);
            expect(revokeSpy.mock.calls[0][0]).toBe('503');
            expect(res.headers['set-cookie']).toBeDefined();
            expect(res.headers['set-cookie']).not.toEqual(oldCookies);

            // New session works
            expect((await agent.get('/api/auth/me')).status).toBe(200);
            // Old rotated cookie is invalid
            expect((await request(app).get('/api/auth/me').set('Cookie', oldCookies)).status).toBe(401);

            await agent.post('/api/auth/logout');
        }, 25000);
    });

    describe('GET & POST /api/admin/accounts', () => {
        it('restricts GET /api/admin/accounts to L1 admins only', async () => {
            expect((await request(app).get('/api/admin/accounts')).status).toBe(401);

            const l2Password = 'L2SecretPassword123!';
            const l2Admin = {
                id: '601',
                name: 'L2 Viewer',
                email: 'l2.viewer.25@bitmesra.ac.in',
                password_hash: await bcrypt.hash(l2Password, 10),
                role: 'admin',
                admin_level: 2,
                is_active: true,
            };
            const l2Agent = request.agent(app);
            await loginAsMockAdmin(l2Agent, l2Admin, l2Password);
            expect((await l2Agent.get('/api/admin/accounts')).status).toBe(403);
            expect(
                (await l2Agent.post('/api/admin/accounts').set('Origin', ORIGIN).send({
                    name: 'Attempt L2',
                    email: 'attempt.l2.25@bitmesra.ac.in',
                    password: 'StrongPassword123!',
                    adminLevel: 2,
                })).status
            ).toBe(403);
            expect(
                (await l2Agent.post('/api/admin/accounts').set('Origin', ORIGIN).send({
                    name: 'Attempt L1',
                    email: 'attempt.l1.25@bitmesra.ac.in',
                    password: 'StrongPassword123!',
                    adminLevel: 1,
                })).status
            ).toBe(403);
            await l2Agent.post('/api/auth/logout');
        }, 25000);

        it('allows L1 admin to list admins without password_hash and create L2 by default', async () => {
            const l1Password = 'L1SecretPassword123!';
            const l1Admin = {
                id: '602',
                name: 'L1 Owner',
                email: 'l1.owner.24@bitmesra.ac.in',
                password_hash: await bcrypt.hash(l1Password, 10),
                role: 'admin',
                admin_level: 1,
                is_active: true,
            };
            const listSpy = vi.spyOn(adminRepo, 'listAdmins').mockResolvedValue([
                {
                    id: '602',
                    name: 'L1 Owner',
                    email: 'l1.owner.24@bitmesra.ac.in',
                    role: 'admin',
                    adminLevel: 1,
                    isActive: true,
                    createdAt: new Date().toISOString(),
                },
            ]);
            const createSpy = vi.spyOn(adminRepo, 'createAdmin').mockImplementation(
                async ({ name, email, passwordHash, adminLevel }) => {
                    expect(await bcrypt.compare('NewL2Password123!', passwordHash)).toBe(true);
                    return {
                        id: '603',
                        name,
                        email,
                        role: 'admin',
                        adminLevel,
                        isActive: true,
                    };
                }
            );

            const l1Agent = request.agent(app);
            await loginAsMockAdmin(l1Agent, l1Admin, l1Password);

            const listRes = await l1Agent.get('/api/admin/accounts');
            expect(listRes.status).toBe(200);
            expect(listSpy).toHaveBeenCalledTimes(1);
            expect(listRes.body.admins[0]).not.toHaveProperty('password_hash');

            // Defaults adminLevel to 2
            const createRes = await l1Agent
                .post('/api/admin/accounts')
                .set('Origin', ORIGIN)
                .send({
                    name: 'New L2 Member',
                    email: 'new.l2.25@bitmesra.ac.in',
                    password: 'NewL2Password123!',
                    confirmPassword: 'NewL2Password123!',
                });
            expect(createRes.status).toBe(201);
            expect(createSpy).toHaveBeenCalledTimes(1);
            expect(createRes.body.admin.adminLevel).toBe(2);
            expect(createRes.body.admin).not.toHaveProperty('password_hash');

            // L1 can also explicitly create another L1 admin
            const createL1Res = await l1Agent
                .post('/api/admin/accounts')
                .set('Origin', ORIGIN)
                .send({
                    name: 'New L1 Member',
                    email: 'new.l1.24@bitmesra.ac.in',
                    password: 'NewL2Password123!',
                    confirmPassword: 'NewL2Password123!',
                    adminLevel: 1,
                });
            expect(createL1Res.status).toBe(201);
            expect(createL1Res.body.admin.adminLevel).toBe(1);
            expect(createL1Res.body.admin).not.toHaveProperty('password_hash');

            // Confirm mismatch rejected
            const badConfirm = await l1Agent
                .post('/api/admin/accounts')
                .set('Origin', ORIGIN)
                .send({
                    name: 'Bad Confirm',
                    email: 'bad.confirm.25@bitmesra.ac.in',
                    password: 'NewL2Password123!',
                    confirmPassword: 'WrongConfirm123!',
                    adminLevel: 2,
                });
            expect(badConfirm.status).toBe(400);

            // Duplicate email returns 409
            createSpy.mockResolvedValueOnce(null);
            const dupRes = await l1Agent
                .post('/api/admin/accounts')
                .set('Origin', ORIGIN)
                .send({
                    name: 'Dup L2',
                    email: 'new.l2.25@bitmesra.ac.in',
                    password: 'NewL2Password123!',
                    adminLevel: 2,
                });
            expect(dupRes.status).toBe(409);

            await l1Agent.post('/api/auth/logout');
        }, 25000);
    });
});
