import { findActiveAdminById } from '../repositories/admin.repository.js';
import { findActiveUserById } from '../repositories/user.repository.js';
import { destroySessionAndClearCookies } from '../config/sessionStores.js';

function sendUnauthorized(res) {
    return res.status(401).json({
        success: false,
        message: 'Authentication required.',
    });
}

function sendForbidden(res) {
    return res.status(403).json({
        success: false,
        message: 'Access forbidden. Admin role required.',
    });
}

export async function requireAdmin(req, res, next) {
    try {
        const userId = req.session?.userId;
        if (!userId) {
            return sendUnauthorized(res);
        }

        const sessionRole = req.session?.role;
        if (sessionRole && sessionRole !== 'admin') {
            const activeUser = await findActiveUserById(userId);
            if (!activeUser || activeUser.role !== sessionRole) {
                return destroySessionAndClearCookies(req, res, next, () => sendUnauthorized(res));
            }
            return sendForbidden(res);
        }

        const admin = await findActiveAdminById(userId);
        if (!admin) {
            if (!sessionRole) {
                const activeUser = await findActiveUserById(userId);
                if (activeUser && activeUser.role !== 'admin') {
                    return sendForbidden(res);
                }
            }
            return destroySessionAndClearCookies(req, res, next, () => sendUnauthorized(res));
        }

        if (admin.role !== 'admin') {
            return sendForbidden(res);
        }

        req.admin = {
            id: admin.id,
            name: admin.name,
            email: admin.email || admin.college_email,
            role: 'admin',
            accountType: 'admin',
            adminLevel: admin.admin_level,
        };
        return next();
    } catch (error) {
        return next(error);
    }
}

export function requireLevelOneAdmin(req, res, next) {
    if (req.admin?.adminLevel !== 1) {
        return res.status(403).json({
            success: false,
            message: 'Level 1 administrator access is required.',
        });
    }
    return next();
}
