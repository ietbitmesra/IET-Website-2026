const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_MEMBER_DOMAINS = ['CP/DSA', 'Development', 'Design'];

export function normalizeMemberEmail(email) {
    return email.trim().toLowerCase();
}

export function validateMemberEmail(email) {
    return (
        typeof email === 'string' &&
        email.length <= 254 &&
        EMAIL_REGEX.test(normalizeMemberEmail(email))
    );
}

export function validateMemberName(name) {
    return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 150;
}

export function normalizeProfileHandle(value) {
    if (typeof value !== 'string') return null;
    const normalized = value.trim();
    return normalized || null;
}

export function validateHackerRankId(value) {
    return typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 100;
}

export function validateOptionalProfileHandle(value) {
    return value === undefined || value === null || value === '' ||
        (typeof value === 'string' && value.trim().length <= 255);
}

export function validateMemberDomains(domains) {
    return Array.isArray(domains) &&
        domains.length <= ALLOWED_MEMBER_DOMAINS.length &&
        new Set(domains).size === domains.length &&
        domains.every((domain) => ALLOWED_MEMBER_DOMAINS.includes(domain));
}
