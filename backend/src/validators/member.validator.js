const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ROLL_NUMBER_REGEX = /^BTECH\/10\d{3}\/2\d$/;
const ALLOWED_MEMBER_DOMAINS = ['CP/DSA', 'Development', 'Design'];

export const MEMBER_BRANCH_OPTIONS = [
    { code: 'CSE', label: 'Computer Science and Engineering' },
    { code: 'AIML', label: 'Artificial Intelligence & Machine Learning' },
    { code: 'ECE', label: 'Electronics and Communication Engineering' },
    { code: 'EEE', label: 'Electrical and Electronics Engineering' },
    { code: 'MECH', label: 'Mechanical Engineering' },
    { code: 'CIVIL', label: 'Civil Engineering' },
    { code: 'CHEM', label: 'Chemical Engineering' },
    { code: 'BIOTECH', label: 'Biotechnology' },
    { code: 'PIE', label: 'Production and Industrial Engineering' },
    { code: 'QEDS', label: 'Quantitative Economics & Data Science' },
    { code: 'IT', label: 'Information Technology' },
];

export const ALLOWED_MEMBER_BRANCH_CODES = MEMBER_BRANCH_OPTIONS.map((item) => item.code);

const BRANCH_LABEL_MAP = new Map(MEMBER_BRANCH_OPTIONS.map((item) => [item.code, item.label]));

export function formatMemberBranchLabel(code) {
    if (typeof code !== 'string') return '';
    const trimmed = code.trim();
    if (!trimmed) return '';
    return BRANCH_LABEL_MAP.get(trimmed.toUpperCase()) || trimmed;
}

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

export function normalizeMemberRollNumber(value) {
    if (typeof value !== 'string') return null;
    const normalized = value.trim().toUpperCase();
    return normalized || null;
}

export function validateMemberRollNumber(value, { required = false } = {}) {
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
        return !required;
    }
    if (typeof value !== 'string') return false;
    return ROLL_NUMBER_REGEX.test(value.trim().toUpperCase());
}

export function normalizeMemberBranch(value) {
    if (typeof value !== 'string') return null;
    const normalized = value.trim().replace(/\s+/g, ' ');
    return normalized || null;
}

export function validateMemberBranch(value, { required = false } = {}) {
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
        return !required;
    }
    if (typeof value !== 'string') return false;
    const normalized = value.trim().replace(/\s+/g, ' ');
    return normalized.length >= 1 && normalized.length <= 100;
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
