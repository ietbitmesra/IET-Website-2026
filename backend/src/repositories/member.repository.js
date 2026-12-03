import pool from '../config/db.js';
import {
    findCandidateByEmail,
    findCandidateByUserId,
    normalizeUserEmail,
} from './user.repository.js';

export async function findMemberById(id, client = pool) {
    return findCandidateByUserId(id, client);
}

export async function findMemberByEmail(email, client = pool) {
    return findCandidateByEmail(email, client);
}

async function lockActiveCandidateUser(client, userId) {
    const result = await client.query(
        `SELECT id, role, is_active
         FROM public.users
         WHERE id = $1
         FOR UPDATE`,
        [userId]
    );
    const user = result.rows[0];
    if (!user || !user.is_active || user.role !== 'candidate') {
        return null;
    }
    return user;
}

async function upsertCandidateProfileFields(client, userId, fields) {
    await client.query(
        `INSERT INTO public.candidate_profiles (
             user_id, hacker_rank_id, roll_number, branch,
             leetcode_id, codeforces_id, github_profile_id, domains
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE
         SET hacker_rank_id = EXCLUDED.hacker_rank_id,
             roll_number = EXCLUDED.roll_number,
             branch = EXCLUDED.branch,
             leetcode_id = EXCLUDED.leetcode_id,
             codeforces_id = EXCLUDED.codeforces_id,
             github_profile_id = EXCLUDED.github_profile_id,
             domains = EXCLUDED.domains,
             updated_at = CURRENT_TIMESTAMP`,
        [
            userId,
            fields.hackerRankId ?? null,
            fields.rollNumber ?? null,
            fields.branch ?? null,
            fields.leetcodeId ?? null,
            fields.codeforcesId ?? null,
            fields.githubProfileId ?? null,
            fields.domains ?? [],
        ]
    );
}

async function backfillMissingRegistrationFields(client, userId, pending) {
    if (!pending || pending.flow !== 'register') {
        return;
    }
    if (!pending.hackerRankId && !pending.rollNumber && !pending.branch) {
        return;
    }

    await client.query(
        `INSERT INTO public.candidate_profiles (user_id, hacker_rank_id, roll_number, branch)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE
         SET hacker_rank_id = COALESCE(public.candidate_profiles.hacker_rank_id, EXCLUDED.hacker_rank_id),
             roll_number = COALESCE(public.candidate_profiles.roll_number, EXCLUDED.roll_number),
             branch = COALESCE(public.candidate_profiles.branch, EXCLUDED.branch),
             updated_at = CURRENT_TIMESTAMP`,
        [
            userId,
            pending.hackerRankId || null,
            pending.rollNumber || null,
            pending.branch || null,
        ]
    );
}

async function updateCandidateAvatarState(userId, { avatarData, avatarMimeType }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const user = await lockActiveCandidateUser(client, userId);
        if (!user) {
            await client.query('ROLLBACK');
            return null;
        }

        await client.query(
            `INSERT INTO public.candidate_profiles (user_id, avatar_data, avatar_mime_type, avatar_url)
             VALUES ($1, $2, $3, NULL)
             ON CONFLICT (user_id) DO UPDATE
             SET avatar_data = EXCLUDED.avatar_data,
                 avatar_mime_type = EXCLUDED.avatar_mime_type,
                 avatar_url = NULL,
                 updated_at = CURRENT_TIMESTAMP`,
            [userId, avatarData, avatarMimeType]
        );

        const updated = await findCandidateByUserId(userId, client);
        await client.query('COMMIT');
        return updated;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

export async function updateMemberCandidateProfile(userId, profile) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const user = await lockActiveCandidateUser(client, userId);
        if (!user) {
            await client.query('ROLLBACK');
            return null;
        }

        await client.query(
            `UPDATE public.users
             SET name = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND role = 'candidate'`,
            [userId, profile.name]
        );

        await upsertCandidateProfileFields(client, userId, profile);
        const updated = await findCandidateByUserId(userId, client);
        await client.query('COMMIT');
        return updated;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

export async function updateMemberAvatar(userId, mimeType, imageData) {
    return updateCandidateAvatarState(userId, {
        avatarData: imageData,
        avatarMimeType: mimeType,
    });
}

export async function removeMemberAvatar(userId) {
    return updateCandidateAvatarState(userId, {
        avatarData: null,
        avatarMimeType: null,
    });
}

function createAuthFlowError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

export async function findOrCreateOAuthCandidate(provider, identity, pending) {
    const normalizedEmail = normalizeUserEmail(identity?.email);
    if (!normalizedEmail) {
        throw createAuthFlowError('INVALID_IDENTITY', 'OAuth provider did not return a valid email address.');
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Always inspect normalized email in public.users first so admin emails can never
        // be registered, signed into, or linked via candidate OAuth flows.
        const emailUserRes = await client.query(
            `SELECT id, role, is_active
             FROM public.users
             WHERE LOWER(email) = LOWER($1)
             FOR UPDATE`,
            [normalizedEmail]
        );
        const emailUser = emailUserRes.rows[0] || null;
        if (emailUser) {
            if (emailUser.role !== 'candidate') {
                throw createAuthFlowError(
                    'ADMIN_EMAIL_FORBIDDEN',
                    'Admin email accounts cannot be used for candidate registration or OAuth sign-in.'
                );
            }
            if (!emailUser.is_active) {
                throw createAuthFlowError('ACCOUNT_INACTIVE', 'This candidate account is inactive.');
            }
        }

        const linkedRes = await client.query(
            `SELECT oa.user_id, u.role, u.is_active
             FROM public.oauth_accounts oa
             JOIN public.users u ON u.id = oa.user_id
             WHERE oa.provider = $1 AND oa.provider_user_id = $2
             FOR UPDATE OF u`,
            [provider, identity.providerId]
        );
        const linkedUser = linkedRes.rows[0] || null;
        if (linkedUser) {
            if (linkedUser.role !== 'candidate') {
                throw createAuthFlowError(
                    'ADMIN_EMAIL_FORBIDDEN',
                    'Admin email accounts cannot be used for candidate registration or OAuth sign-in.'
                );
            }
            if (!linkedUser.is_active) {
                throw createAuthFlowError('ACCOUNT_INACTIVE', 'This candidate account is inactive.');
            }

            await backfillMissingRegistrationFields(client, linkedUser.user_id, pending);
            const candidate = await findCandidateByUserId(linkedUser.user_id, client);
            await client.query('COMMIT');
            return candidate;
        }

        let targetUserId = emailUser?.id || null;
        if (!targetUserId) {
            if (
                pending?.flow !== 'register'
                || !pending.hackerRankId
                || !pending.rollNumber
                || !pending.branch
            ) {
                throw createAuthFlowError('REGISTRATION_REQUIRED', 'Registration is required before signing in.');
            }

            const insertedUser = await client.query(
                `INSERT INTO public.users (name, email, password_hash, role, is_active)
                 VALUES ($1, $2, NULL, 'candidate', TRUE)
                 RETURNING id`,
                [String(identity.name || normalizedEmail.split('@')[0]).slice(0, 150), normalizedEmail]
            );
            targetUserId = insertedUser.rows[0].id;

            await client.query(
                `INSERT INTO public.candidate_profiles (user_id, avatar_url, hacker_rank_id, roll_number, branch)
                 VALUES ($1, $2, $3, $4, $5)`,
                [
                    targetUserId,
                    identity.avatarUrl || null,
                    pending.hackerRankId,
                    pending.rollNumber,
                    pending.branch,
                ]
            );
        } else {
            await backfillMissingRegistrationFields(client, targetUserId, pending);
        }

        await client.query(
            `INSERT INTO public.oauth_accounts (provider, provider_user_id, user_id)
             VALUES ($1, $2, $3)`,
            [provider, identity.providerId, targetUserId]
        );

        const candidate = await findCandidateByUserId(targetUserId, client);
        await client.query('COMMIT');
        return candidate;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}
