import { findMemberById } from '../repositories/member.repository.js';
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
        message: 'Access forbidden. Candidate account required.',
    });
}

export async function requireMember(req, res, next) {
    try {
        const userId = req.session?.userId;
        if (!userId) {
            return sendUnauthorized(res);
        }

        const sessionRole = req.session?.role;
        if (sessionRole && sessionRole !== 'candidate') {
            const activeUser = await findActiveUserById(userId);
            if (!activeUser || activeUser.role !== sessionRole) {
                return destroySessionAndClearCookies(req, res, next, () => sendUnauthorized(res));
            }
            return sendForbidden(res);
        }

        const candidate = await findMemberById(userId);
        if (!candidate) {
            if (!sessionRole) {
                const activeUser = await findActiveUserById(userId);
                if (activeUser && activeUser.role !== 'candidate') {
                    return sendForbidden(res);
                }
            }
            return destroySessionAndClearCookies(req, res, next, () => sendUnauthorized(res));
        }

        req.member = candidate;
        return next();
    } catch (error) {
        return next(error);
    }
}
