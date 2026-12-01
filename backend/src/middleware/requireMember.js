import { findMemberById } from '../repositories/member.repository.js';
import { getMemberCookieOptions } from '../config/security.js';

export async function requireMember(req, res, next) {
    try {
        const memberId = req.session?.memberId;
        if (!memberId) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required.',
            });
        }

        const member = await findMemberById(memberId);
        if (!member) {
            return req.session.destroy((error) => {
                if (error) return next(error);
                res.clearCookie('iet.member.sid', getMemberCookieOptions());
                return res.status(401).json({
                    success: false,
                    message: 'Authentication required.',
                });
            });
        }

        req.member = member;
        return next();
    } catch (error) {
        return next(error);
    }
}
