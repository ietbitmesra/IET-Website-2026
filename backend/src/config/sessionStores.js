import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pool from './db.js';
import { clearLegacyAuthCookies, getSessionCookieOptions } from './security.js';

export const SESSION_COOKIE_NAME = 'iet.sid';
export const ADMIN_SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const CANDIDATE_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const PgSession = connectPgSimple(session);

export const sessionStore = new PgSession({
    pool,
    tableName: 'sessions',
    schemaName: 'public',
    createTableIfMissing: false,
});

sessionStore.on('error', (error) => {
    console.error('Session store error:', error?.message || error);
});

export function clearUnifiedSessionCookies(res) {
    res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
    clearLegacyAuthCookies(res);
}

export function destroySessionAndClearCookies(req, res, next, onComplete) {
    if (!req.session || typeof req.session.destroy !== 'function') {
        clearUnifiedSessionCookies(res);
        return onComplete();
    }

    return req.session.destroy((error) => {
        if (error) return next(error);
        clearUnifiedSessionCookies(res);
        return onComplete();
    });
}

export function establishUserSession(req, userId, role, maxAge = ADMIN_SESSION_MAX_AGE_MS) {
    return new Promise((resolve, reject) => {
        if (!req.session || typeof req.session.regenerate !== 'function') {
            return reject(new Error('Session middleware is not initialized.'));
        }
        req.session.regenerate((regenError) => {
            if (regenError) return reject(regenError);
            req.session.userId = userId;
            req.session.role = role;
            if (req.session.cookie) {
                req.session.cookie.maxAge = maxAge;
            }
            req.session.save((saveError) => {
                if (saveError) return reject(saveError);
                return resolve();
            });
        });
    });
}
