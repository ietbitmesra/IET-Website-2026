import pool from '../config/db.js';

const MEMBER_SELECT_COLUMNS = `
    id, name, email, hacker_rank_id, roll_number, branch,
    leetcode_id, codeforces_id, github_profile_id, domains,
    avatar_url, avatar_data, avatar_mime_type, created_at, updated_at
`;

export async function findMemberById(id, client = pool) {
    const result = await client.query(
        `SELECT ${MEMBER_SELECT_COLUMNS}
         FROM public.members
         WHERE id = $1`,
        [id],
    );
    return result.rows[0] || null;
}

export async function findMemberByEmail(email, client = pool) {
    const result = await client.query(
        `SELECT ${MEMBER_SELECT_COLUMNS}
         FROM public.members
         WHERE email = $1`,
        [email],
    );
    return result.rows[0] || null;
}

export async function updateMemberCandidateProfile(id, profile) {
    const result = await pool.query(
        `UPDATE public.members
         SET name = $2,
             hacker_rank_id = $3,
             roll_number = $4,
             branch = $5,
             leetcode_id = $6,
             codeforces_id = $7,
             github_profile_id = $8,
             domains = $9,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${MEMBER_SELECT_COLUMNS}`,
        [
            id,
            profile.name,
            profile.hackerRankId,
            profile.rollNumber,
            profile.branch,
            profile.leetcodeId,
            profile.codeforcesId,
            profile.githubProfileId,
            profile.domains,
        ],
    );
    return result.rows[0] || null;
}

export async function updateMemberAvatar(id, mimeType, imageData) {
    const result = await pool.query(
        `UPDATE public.members
         SET avatar_data = $2, avatar_mime_type = $3, avatar_url = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${MEMBER_SELECT_COLUMNS}`,
        [id, imageData, mimeType],
    );
    return result.rows[0] || null;
}

export async function removeMemberAvatar(id) {
    const result = await pool.query(
        `UPDATE public.members
         SET avatar_data = NULL, avatar_mime_type = NULL, avatar_url = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${MEMBER_SELECT_COLUMNS}`,
        [id],
    );
    return result.rows[0] || null;
}
