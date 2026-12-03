import { validateLoginInput } from '../validators/auth.validator.js';
import { clearLegacyAuthCookies } from '../config/security.js';
import {
    ADMIN_SESSION_MAX_AGE_MS,
    destroySessionAndClearCookies,
    establishUserSession,
} from '../config/sessionStores.js';
import { authenticateAdmin, getAuthenticatedAdmin } from '../services/auth.service.js';
import { findMemberById } from '../repositories/member.repository.js';
import { publicMember } from './memberAuth.controllers.js';

export async function login(req, res, next) {
    try {
        const validation = validateLoginInput(req.body);
        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: validation.errors[0],
                errors: validation.errors,
            });
        }

        const { email, password } = req.body;
        const normalizedEmail = email.trim().toLowerCase();

        const admin = await authenticateAdmin(normalizedEmail, password);
        if (!admin || admin.role !== 'admin') {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password',
            });
        }

        await establishUserSession(req, admin.id, 'admin', ADMIN_SESSION_MAX_AGE_MS);
        clearLegacyAuthCookies(res);

        return res.status(200).json({
            success: true,
            message: 'Login successful.',
            admin: {
                id: admin.id,
                name: admin.name,
                email: admin.email || admin.college_email,
                role: 'admin',
                accountType: 'admin',
                adminLevel: admin.adminLevel,
            },
        });
    } catch (error) {
        return next(error);
    }
}

export function logout(req, res, next) {
    return destroySessionAndClearCookies(req, res, next, () =>
        res.status(200).json({
            success: true,
            message: 'Logout successful',
        })
    );
}

export async function getCurrentAdmin(req, res) {
    return res.status(200).json({
        success: true,
        admin: req.admin,
    });
}

function sendGuestSession(res) {
    return res.status(200).json({
        success: true,
        authenticated: false,
        role: 'guest',
        accountType: null,
        admin: null,
        member: null,
    });
}

export async function getSessionStatus(req, res, next) {
    try {
        res.set('Cache-Control', 'no-store');

        const userId = req.session?.userId;
        if (!userId) {
            return sendGuestSession(res);
        }

        const sessionRole = req.session?.role;

        if (!sessionRole || sessionRole === 'admin') {
            const activeAdmin = await getAuthenticatedAdmin(userId);
            if (activeAdmin && activeAdmin.role === 'admin') {
                return res.status(200).json({
                    success: true,
                    authenticated: true,
                    role: 'admin',
                    accountType: 'admin',
                    admin: {
                        ...activeAdmin,
                        accountType: 'admin',
                    },
                    member: null,
                });
            }
        }

        if (!sessionRole || sessionRole === 'candidate') {
            const candidate = await findMemberById(userId);
            if (candidate && candidate.role === 'candidate') {
                return res.status(200).json({
                    success: true,
                    authenticated: true,
                    role: 'candidate',
                    accountType: 'candidate',
                    admin: null,
                    member: publicMember(candidate),
                });
            }
        }

        return destroySessionAndClearCookies(req, res, next, () => sendGuestSession(res));
    } catch (error) {
        return next(error);
    }
}
