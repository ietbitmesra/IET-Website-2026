export const ROLL_NUMBER_REGEX = /^BTECH\/10\d{3}\/2\d$/;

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

const BRANCH_LABEL_MAP = new Map(MEMBER_BRANCH_OPTIONS.map((item) => [item.code, item.label]));

export function normalizeRollNumber(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toUpperCase();
}

export function isValidRollNumber(value) {
    return ROLL_NUMBER_REGEX.test(normalizeRollNumber(value));
}

export function normalizeBranchCode(value) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/\s+/g, ' ');
}

export function isValidBranchCode(value) {
    const normalized = normalizeBranchCode(value);
    return normalized.length >= 1 && normalized.length <= 100;
}

export function formatBranchLabel(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    return BRANCH_LABEL_MAP.get(trimmed.toUpperCase()) || trimmed;
}

export function getEventReturnPath() {
    const next = new URLSearchParams(window.location.search).get('next')?.trim() || '';
    return /^\/events\/[a-zA-Z0-9_-]+$/.test(next) ? next : '';
}

export function hasRecruitmentProfile(member) {
    return Boolean(member?.hackerRankId?.trim())
        && isValidRollNumber(member.rollNumber)
        && isValidBranchCode(member.branch);
}
