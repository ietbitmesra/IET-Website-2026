export const MAX_PG_BIGINT = 9223372036854775807n;

export function isProductionEnv() {
    return process.env.NODE_ENV === 'production';
}

export function getAllowedOrigins() {
    return (process.env.FRONTEND_URL || 'http://localhost:5173')
        .split(',')
        .map((url) => url.trim().replace(/\/+$/, ''))
        .filter(Boolean);
}

export function normalizeOrigin(value) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/\/+$/, '');
}

export function extractOriginFromHeader(req) {
    const origin = normalizeOrigin(req.get('origin'));
    if (origin) return origin;
    const referer = req.get('referer');
    if (typeof referer === 'string' && referer.trim()) {
        try {
            return normalizeOrigin(new URL(referer).origin);
        } catch {
            return '';
        }
    }
    return '';
}

export function getCookieSameSite() {
    const value = String(process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
    if (['lax', 'strict', 'none'].includes(value)) {
        return value;
    }
    return 'lax';
}

export function getSessionCookieOptions() {
    return {
        httpOnly: true,
        secure: isProductionEnv(),
        sameSite: getCookieSameSite(),
        path: '/',
    };
}

export function getAdminCookieOptions() {
    return getSessionCookieOptions();
}

export function getMemberCookieOptions() {
    return {
        httpOnly: true,
        secure: isProductionEnv(),
        sameSite: getCookieSameSite(),
        path: '/api',
    };
}

export function clearLegacyAuthCookies(res) {
    const base = {
        httpOnly: true,
        secure: isProductionEnv(),
        sameSite: getCookieSameSite(),
    };
    res.clearCookie('connect.sid', { ...base, path: '/' });
    res.clearCookie('iet.member.sid', { ...base, path: '/api' });
    res.clearCookie('iet.member.sid', { ...base, path: '/api/member' });
}

export function requireTrustedOrigin(req, res, next) {
    const origin = normalizeOrigin(req.get('origin'));
    const allowedOrigins = getAllowedOrigins();

    if (!origin || !allowedOrigins.includes(origin)) {
        return res.status(403).json({
            success: false,
            message: 'A trusted website origin is required for this request.',
        });
    }
    return next();
}

export function rejectUntrustedOrigin(req, res, next) {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        return next();
    }
    const headerOrigin = extractOriginFromHeader(req);
    if (!headerOrigin) {
        return next();
    }
    const allowedOrigins = getAllowedOrigins();
    if (!allowedOrigins.includes(headerOrigin)) {
        return res.status(403).json({
            success: false,
            message: 'Cross-site request origin is not permitted.',
        });
    }
    return next();
}

export function parsePositiveBigInt(value) {
    if (typeof value === 'bigint') {
        return value > 0n && value <= MAX_PG_BIGINT ? value.toString() : null;
    }
    const raw = String(value ?? '').trim();
    if (!/^[1-9]\d{0,18}$/.test(raw)) {
        return null;
    }
    try {
        const parsed = BigInt(raw);
        if (parsed <= 0n || parsed > MAX_PG_BIGINT) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

export function parsePaginationParams(query = {}, { defaultLimit = 50, maxLimit = 100 } = {}) {
    const rawPage = Number.parseInt(String(query.page ?? '1'), 10);
    const rawLimit = Number.parseInt(String(query.limit ?? String(defaultLimit)), 10);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1
        ? Math.min(rawLimit, maxLimit)
        : defaultLimit;
    const offset = (page - 1) * limit;
    return { page, limit, offset };
}

export function formatPaginationMeta({ page, limit, total }) {
    const safeTotal = Number.isFinite(total) && total >= 0 ? total : 0;
    const totalPages = Math.max(1, Math.ceil(safeTotal / limit));
    return {
        page,
        limit,
        total: safeTotal,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
    };
}

export function formatFieldLabel(key) {
    return String(key)
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (char) => char.toUpperCase());
}
