import { randomBytes } from 'node:crypto';
import pool from '../config/db.js';
import {
    findMemberByEmail,
    findMemberById,
    updateMemberAvatar,
    updateMemberCandidateProfile,
    removeMemberAvatar,
} from '../repositories/member.repository.js';
import {
    normalizeMemberEmail,
    validateMemberName,
    validateHackerRankId,
    validateOptionalProfileHandle,
    validateMemberDomains,
    normalizeProfileHandle,
} from '../validators/member.validator.js';

function publicMember(member) {
    const avatarData = member.avatar_data
        ? `data:${member.avatar_mime_type};base64,${member.avatar_data.toString('base64')}`
        : null;

    return {
        id: member.id,
        name: member.name,
        email: member.email,
        hackerRankId: member.hacker_rank_id,
        leetcodeId: member.leetcode_id,
        codeforcesId: member.codeforces_id,
        githubProfileId: member.github_profile_id,
        domains: member.domains || [],
        avatar: avatarData || member.avatar_url || null,
    };
}

function establishMemberSession(req, memberId) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((error) => {
            if (error) return reject(error);
            req.session.memberId = memberId;
            return resolve();
        });
    });
}

function frontendUrl(path) {
    const origin = (process.env.FRONTEND_URL || 'http://localhost:5173')
        .split(',')[0]
        .trim()
        .replace(/\/+$/, '');
    return `${origin}${path}`;
}

function apiUrl(path) {
    const origin = (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 4000}`)
        .replace(/\/+$/, '');
    return `${origin}${path}`;
}

function sendValidationError(res, message) {
    return res.status(400).json({ success: false, message });
}

export function getCurrentMember(req, res) {
    return res.json({ success: true, member: publicMember(req.member) });
}

export function logoutMember(req, res, next) {
    req.session.destroy((error) => {
        if (error) return next(error);
        res.clearCookie('iet.member.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: process.env.COOKIE_SAME_SITE || 'lax',
            path: '/api/member',
        });
        return res.json({ success: true, message: 'Signed out.' });
    });
}

export async function updateMemberProfile(req, res, next) {
    try {
        const {
            name,
            hackerRankId,
            leetcodeId,
            codeforcesId,
            githubProfileId,
            domains,
        } = req.body || {};
        if (!validateMemberName(name)) {
            return sendValidationError(res, 'Name must be between 1 and 150 characters.');
        }
        if (!validateHackerRankId(hackerRankId)) {
            return sendValidationError(res, 'A valid HackerRank ID is required.');
        }
        if (
            !validateOptionalProfileHandle(leetcodeId) ||
            !validateOptionalProfileHandle(codeforcesId) ||
            !validateOptionalProfileHandle(githubProfileId)
        ) {
            return sendValidationError(res, 'Profile IDs must be 255 characters or fewer.');
        }
        if (!validateMemberDomains(domains)) {
            return sendValidationError(res, 'Choose only CP/DSA, Development, or Design as domains.');
        }

        const member = await updateMemberCandidateProfile(req.member.id, {
            name: name.trim(),
            hackerRankId: normalizeProfileHandle(hackerRankId),
            leetcodeId: normalizeProfileHandle(leetcodeId),
            codeforcesId: normalizeProfileHandle(codeforcesId),
            githubProfileId: normalizeProfileHandle(githubProfileId),
            domains,
        });
        return res.json({ success: true, member: publicMember(member) });
    } catch (error) {
        return next(error);
    }
}

function detectImageMimeType(buffer) {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }
    if (
        buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
        return 'image/png';
    }
    if (
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
        return 'image/webp';
    }
    return null;
}

export async function uploadMemberAvatar(req, res, next) {
    try {
        if (!req.file) {
            return sendValidationError(res, 'Choose a JPEG, PNG, or WebP image to upload.');
        }
        const mimeType = detectImageMimeType(req.file.buffer);
        if (!mimeType) {
            return sendValidationError(res, 'The uploaded file is not a supported image.');
        }
        const member = await updateMemberAvatar(req.member.id, mimeType, req.file.buffer);
        return res.json({ success: true, member: publicMember(member) });
    } catch (error) {
        return next(error);
    }
}

export async function deleteMemberAvatar(req, res, next) {
    try {
        const member = await removeMemberAvatar(req.member.id);
        return res.json({ success: true, member: publicMember(member) });
    } catch (error) {
        return next(error);
    }
}

function providerConfig(provider) {
    if (provider === 'google') {
        return {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            redirectUri: apiUrl('/api/member/auth/oauth/google/callback'),
        };
    }
    if (provider === 'github') {
        return {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
            redirectUri: apiUrl('/api/member/auth/oauth/github/callback'),
        };
    }
    return null;
}

function buildMemberOAuthUrl(provider, config, state) {
    const authorizationUrl = new URL(
        provider === 'google'
            ? 'https://accounts.google.com/o/oauth2/v2/auth'
            : 'https://github.com/login/oauth/authorize',
    );
    authorizationUrl.searchParams.set('client_id', config.clientId);
    authorizationUrl.searchParams.set('redirect_uri', config.redirectUri);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('state', state);
    if (provider === 'google') {
        authorizationUrl.searchParams.set('scope', 'openid email profile');
        authorizationUrl.searchParams.set('prompt', 'select_account');
    } else {
        authorizationUrl.searchParams.set('scope', 'read:user user:email');
    }
    return authorizationUrl.toString();
}

function setMemberOAuthState(req, provider, flow, hackerRankId = null) {
    const state = randomBytes(32).toString('hex');
    req.session.memberOAuthState = {
        provider,
        flow,
        hackerRankId,
        state,
        expiresAt: Date.now() + 10 * 60 * 1000,
    };
    return state;
}

export function startMemberOAuth(req, res) {
    const provider = req.params.provider;
    const config = providerConfig(provider);
    if (!config || !config.clientId || !config.clientSecret) {
        return res.redirect(frontendUrl('/account?error=oauth_unavailable'));
    }

    const state = setMemberOAuthState(req, provider, 'login');
    return res.redirect(buildMemberOAuthUrl(provider, config, state));
}

export function startMemberRegistrationOAuth(req, res) {
    const provider = req.params.provider;
    const config = providerConfig(provider);
    const { hackerRankId } = req.body || {};
    if (!validateHackerRankId(hackerRankId)) {
        return sendValidationError(res, 'Enter your HackerRank ID before registering.');
    }
    if (!config || !config.clientId || !config.clientSecret) {
        return res.status(503).json({
            success: false,
            message: 'That sign-in provider is not configured yet.',
        });
    }

    const state = setMemberOAuthState(req, provider, 'register', hackerRankId.trim());
    return res.json({
        success: true,
        authorizationUrl: buildMemberOAuthUrl(provider, config, state),
    });
}

async function fetchOAuthIdentity(provider, code, config) {
    const tokenEndpoint = provider === 'google'
        ? 'https://oauth2.googleapis.com/token'
        : 'https://github.com/login/oauth/access_token';
    const tokenResponse = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code,
            redirect_uri: config.redirectUri,
            grant_type: 'authorization_code',
        }),
    });
    if (!tokenResponse.ok) {
        throw new Error(`OAuth token exchange failed with status ${tokenResponse.status}.`);
    }
    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token) {
        throw new Error('OAuth provider did not return an access token.');
    }

    const headers = {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
        'User-Agent': 'IET-Club-Website',
    };
    if (provider === 'google') {
        const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers });
        if (!response.ok) throw new Error(`Google profile request failed with status ${response.status}.`);
        const profile = await response.json();
        if (!profile.email_verified || !profile.email) {
            throw new Error('Google did not provide a verified email address.');
        }
        return {
            providerId: profile.sub,
            email: normalizeMemberEmail(profile.email),
            name: profile.name || profile.email.split('@')[0],
            avatarUrl: profile.picture || null,
        };
    }

    const [userResponse, emailsResponse] = await Promise.all([
        fetch('https://api.github.com/user', { headers }),
        fetch('https://api.github.com/user/emails', { headers }),
    ]);
    if (!userResponse.ok || !emailsResponse.ok) {
        throw new Error('GitHub profile request failed.');
    }
    const [profile, emails] = await Promise.all([userResponse.json(), emailsResponse.json()]);
    const verifiedEmail = emails.find((item) => item.primary && item.verified);
    if (!verifiedEmail) {
        throw new Error('GitHub did not provide a verified email address.');
    }
    return {
        providerId: String(profile.id),
        email: normalizeMemberEmail(verifiedEmail.email),
        name: profile.name || profile.login,
        avatarUrl: profile.avatar_url || null,
    };
}

async function findOrCreateOAuthMember(provider, identity, pending) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const linked = await client.query(
            `SELECT m.*
             FROM public.member_oauth_accounts a
             JOIN public.members m ON m.id = a.member_id
             WHERE a.provider = $1 AND a.provider_user_id = $2
             FOR UPDATE OF m`,
            [provider, identity.providerId],
        );
        if (linked.rows[0]) {
            if (pending.flow === 'register' && !linked.rows[0].hacker_rank_id) {
                await client.query(
                    `UPDATE public.members SET hacker_rank_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                    [linked.rows[0].id, pending.hackerRankId],
                );
                linked.rows[0].hacker_rank_id = pending.hackerRankId;
            }
            await client.query('COMMIT');
            return linked.rows[0];
        }

        let member = await findMemberByEmail(identity.email, client);
        if (!member) {
            if (pending.flow !== 'register' || !pending.hackerRankId) {
                const error = new Error('Registration is required before signing in.');
                error.code = 'REGISTRATION_REQUIRED';
                throw error;
            }
            const inserted = await client.query(
                `INSERT INTO public.members (name, email, avatar_url, hacker_rank_id)
                 VALUES ($1, $2, $3, $4)
                 RETURNING *`,
                [identity.name.slice(0, 150), identity.email, identity.avatarUrl, pending.hackerRankId],
            );
            member = inserted.rows[0];
        } else if (pending.flow === 'register' && !member.hacker_rank_id) {
            const updated = await client.query(
                `UPDATE public.members SET hacker_rank_id = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1 RETURNING *`,
                [member.id, pending.hackerRankId],
            );
            member = updated.rows[0];
        }

        await client.query(
            `INSERT INTO public.member_oauth_accounts (provider, provider_user_id, member_id)
             VALUES ($1, $2, $3)`,
            [provider, identity.providerId, member.id],
        );
        await client.query('COMMIT');
        return member;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

export async function finishMemberOAuth(req, res) {
    const provider = req.params.provider;
    const config = providerConfig(provider);
    const pending = req.session.memberOAuthState;
    delete req.session.memberOAuthState;
    if (
        !config ||
        !config.clientId ||
        !config.clientSecret ||
        typeof req.query.state !== 'string' ||
        !pending ||
        pending.provider !== provider ||
        pending.state !== req.query.state ||
        pending.expiresAt < Date.now() ||
        typeof req.query.code !== 'string'
    ) {
        return res.redirect(frontendUrl('/account?error=oauth_failed'));
    }

    try {
        const identity = await fetchOAuthIdentity(provider, req.query.code, config);
        const member = await findOrCreateOAuthMember(provider, identity, pending);
        await establishMemberSession(req, member.id);
        return res.redirect(frontendUrl('/profile'));
    } catch (error) {
        if (error.code === 'REGISTRATION_REQUIRED') {
            return res.redirect(frontendUrl('/account?error=registration_required'));
        }
        console.error('Member OAuth sign-in failed:', error.message);
        return res.redirect(frontendUrl('/account?error=oauth_failed'));
    }
}
