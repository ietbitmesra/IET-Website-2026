import pool from '../config/db.js';

export function normalizeUserEmail(email) {
    return String(email ?? '').trim().toLowerCase();
}

const CANDIDATE_SELECT_COLUMNS = `
    u.id,
    u.name,
    u.email,
    u.role,
    u.is_active,
    cp.hacker_rank_id,
    cp.roll_number,
    cp.branch,
    cp.leetcode_id,
    cp.codeforces_id,
    cp.github_profile_id,
    COALESCE(cp.domains, ARRAY[]::TEXT[]) AS domains,
    cp.avatar_url,
    cp.avatar_data,
    cp.avatar_mime_type,
    COALESCE(cp.created_at, u.created_at) AS created_at,
    COALESCE(cp.updated_at, u.updated_at) AS updated_at
`;

export async function findUserByEmail(email, client = pool) {
    const normalized = normalizeUserEmail(email);
    if (!normalized) return null;

    const result = await client.query(
        `SELECT id, name, email, password_hash, role, is_active, created_at, updated_at
         FROM public.users
         WHERE LOWER(email) = LOWER($1)
         LIMIT 1`,
        [normalized]
    );
    return result.rows[0] ?? null;
}

export async function findUserById(id, client = pool) {
    if (!id) return null;

    const result = await client.query(
        `SELECT id, name, email, role, is_active, created_at, updated_at
         FROM public.users
         WHERE id = $1
         LIMIT 1`,
        [id]
    );
    return result.rows[0] ?? null;
}

export async function findActiveUserById(id, client = pool) {
    if (!id) return null;

    const result = await client.query(
        `SELECT id, name, email, role, is_active, created_at, updated_at
         FROM public.users
         WHERE id = $1 AND is_active = TRUE
         LIMIT 1`,
        [id]
    );
    return result.rows[0] ?? null;
}

export async function findCandidateByUserId(userId, client = pool) {
    if (!userId) return null;

    const result = await client.query(
        `SELECT ${CANDIDATE_SELECT_COLUMNS}
         FROM public.users u
         LEFT JOIN public.candidate_profiles cp ON cp.user_id = u.id
         WHERE u.id = $1
           AND u.role = 'candidate'
           AND u.is_active = TRUE
         LIMIT 1`,
        [userId]
    );
    return result.rows[0] ?? null;
}

export async function findCandidateByEmail(email, client = pool) {
    const normalized = normalizeUserEmail(email);
    if (!normalized) return null;

    const result = await client.query(
        `SELECT ${CANDIDATE_SELECT_COLUMNS}
         FROM public.users u
         LEFT JOIN public.candidate_profiles cp ON cp.user_id = u.id
         WHERE LOWER(u.email) = LOWER($1)
           AND u.role = 'candidate'
           AND u.is_active = TRUE
         LIMIT 1`,
        [normalized]
    );
    return result.rows[0] ?? null;
}
