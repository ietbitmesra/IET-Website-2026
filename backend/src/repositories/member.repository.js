import pool from '../config/db.js';

export async function findMemberById(id, client = pool) {
    const result = await client.query(
        `SELECT id, name, email, hacker_rank_id, leetcode_id, codeforces_id,
                github_profile_id, domains, avatar_url, avatar_data, avatar_mime_type
         FROM public.members
         WHERE id = $1`,
        [id],
    );
    return result.rows[0] || null;
}

export async function findMemberByEmail(email, client = pool) {
    const result = await client.query(
        `SELECT id, name, email, hacker_rank_id, leetcode_id, codeforces_id,
                github_profile_id, domains, avatar_url, avatar_data, avatar_mime_type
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
             leetcode_id = $4,
             codeforces_id = $5,
             github_profile_id = $6,
             domains = $7,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, name, email, hacker_rank_id, leetcode_id, codeforces_id,
                   github_profile_id, domains, avatar_url, avatar_data, avatar_mime_type`,
        [id, profile.name, profile.hackerRankId, profile.leetcodeId,
            profile.codeforcesId, profile.githubProfileId, profile.domains],
    );
    return result.rows[0] || null;
}

export async function updateMemberAvatar(id, mimeType, imageData) {
    const result = await pool.query(
        `UPDATE public.members
         SET avatar_data = $2, avatar_mime_type = $3, avatar_url = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, name, email, hacker_rank_id, leetcode_id, codeforces_id,
                   github_profile_id, domains, avatar_url, avatar_data, avatar_mime_type`,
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
         RETURNING id, name, email, hacker_rank_id, leetcode_id, codeforces_id,
                   github_profile_id, domains, avatar_url, avatar_data, avatar_mime_type`,
        [id],
    );
    return result.rows[0] || null;
}
