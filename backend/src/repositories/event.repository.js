import pool from '../config/db.js';
import { parsePositiveBigInt } from '../config/security.js';
import { DEFAULT_CUSTOM_FIELDS } from '../validators/event.validator.js';
import {
    formatMemberBranchLabel,
    validateHackerRankId,
    validateMemberBranch,
    validateMemberRollNumber,
} from '../validators/member.validator.js';

const IST_TIME_ZONE = 'Asia/Kolkata';

// Always format in IST so messages do not depend on the server's timezone.
function formatDateTimeIst(value) {
    return new Date(value).toLocaleString('en-IN', {
        timeZone: IST_TIME_ZONE,
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

export function hasEventEnded(row, now = new Date()) {
    if (!row?.event_end_at) return false;
    const endsAt = new Date(row.event_end_at);
    return !Number.isNaN(endsAt.getTime()) && now > endsAt;
}

export function computeRegistrationAvailability(row, now = new Date()) {
    const count = Number(row.registration_count) || 0;
    const maxCap =
        row.max_capacity === null || row.max_capacity === undefined
            ? null
            : Number(row.max_capacity);
    const remainingSeats = maxCap !== null ? Math.max(0, maxCap - count) : null;

    if (row.deleted_at) {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'Event is archived.',
            remainingSeats: null,
        };
    }

    if (row.status === 'cancelled') {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'This event has been cancelled.',
            remainingSeats: null,
        };
    }

    if (row.status === 'completed') {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'This event has been completed.',
            remainingSeats: null,
        };
    }

    if (!row.is_published || row.status === 'draft') {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'Event is currently in draft.',
            remainingSeats: null,
        };
    }

    if (hasEventEnded(row, now)) {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'This event has concluded.',
            remainingSeats: null,
        };
    }

    if (!row.registration_enabled) {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'Registrations are currently closed for this event.',
            remainingSeats,
        };
    }

    if (row.registration_start_at && now < new Date(row.registration_start_at)) {
        return {
            state: 'scheduled',
            isOpen: false,
            reason: `Registrations open on ${formatDateTimeIst(row.registration_start_at)}.`,
            remainingSeats,
        };
    }

    if (row.registration_end_at && now > new Date(row.registration_end_at)) {
        return {
            state: 'closed',
            isOpen: false,
            reason: 'Registration deadline has passed.',
            remainingSeats,
        };
    }

    if (maxCap !== null && count >= maxCap) {
        return {
            state: 'full',
            isOpen: false,
            reason: 'Maximum registration capacity reached.',
            remainingSeats: 0,
        };
    }

    return {
        state: 'open',
        isOpen: true,
        reason: 'Registration is open.',
        remainingSeats,
    };
}

export function computeDisplayState(row, availability) {
    if (row.deleted_at) return 'Archived';
    if (row.status === 'cancelled') return 'Cancelled';
    if (row.status === 'completed') return 'Completed';
    if (!row.is_published || row.status === 'draft') return 'Draft';
    if (hasEventEnded(row)) return 'Completed';
    return availability.isOpen ? 'Registration Open' : 'Registration Closed';
}

export function enrichEvent(row) {
    if (!row) return null;
    const registration_count = Number(row.registration_count) || 0;
    const normalized = { ...row, registration_count };
    const registration_availability = computeRegistrationAvailability(normalized);
    const display_state = computeDisplayState(normalized, registration_availability);

    return {
        ...normalized,
        is_archived: Boolean(row.deleted_at),
        display_state,
        registration_availability,
    };
}

export function toPublicEvent(row) {
    const enriched = enrichEvent(row);
    if (!enriched) return null;
    const {
        google_sheet_url: _sheet,
        created_by: _createdBy,
        updated_by: _updatedBy,
        archived_by: _archivedBy,
        deleted_at: _deletedAt,
        ...publicFields
    } = enriched;
    return publicFields;
}

export async function createEventRecord({
    title,
    slug,
    tagline,
    description,
    event_type = 'Workshop',
    banner_url = null,
    event_date,
    event_time = null,
    venue = 'IET / BIT Mesra',
    status = 'draft',
    is_published = false,
    registration_enabled = false,
    registration_start_at = null,
    registration_end_at = null,
    event_end_at = null,
    max_capacity = null,
    google_sheet_url = null,
    custom_fields = [],
    created_by = null,
}) {
    const query = `
        INSERT INTO public.events (
            title, slug, tagline, description, event_type, banner_url,
            event_date, event_time, venue, status, is_published,
            registration_enabled, registration_start_at, registration_end_at,
            max_capacity, google_sheet_url, custom_fields, created_by, updated_by,
            event_end_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18, $19)
        RETURNING *, 0::int AS registration_count
    `;
    const values = [
        title,
        slug,
        tagline || null,
        description,
        event_type,
        banner_url || null,
        event_date,
        event_time || null,
        venue,
        status,
        Boolean(is_published),
        Boolean(registration_enabled),
        registration_start_at || null,
        registration_end_at || null,
        max_capacity ?? null,
        google_sheet_url || null,
        JSON.stringify(custom_fields || []),
        created_by,
        event_end_at || null,
    ];
    const { rows } = await pool.query(query, values);
    return enrichEvent(rows[0]);
}

export async function findLiveEvents() {
    const query = `
        SELECT e.id, e.title, e.slug, e.tagline, e.description, e.event_type,
               e.banner_url, e.event_date, e.event_time, e.venue, e.status,
               e.is_published, e.registration_enabled, e.registration_start_at,
               e.registration_end_at, e.event_end_at, e.max_capacity, e.custom_fields,
               e.created_at, e.updated_at,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
        FROM public.events e
        WHERE e.deleted_at IS NULL
          AND e.is_published = TRUE
          AND e.status <> 'draft'
        ORDER BY (e.status = 'published') DESC, e.created_at DESC
    `;
    const { rows } = await pool.query(query);
    return rows.map(toPublicEvent);
}

export async function findAllEvents({ includeArchived = false } = {}) {
    const whereClause = includeArchived ? '' : 'WHERE e.deleted_at IS NULL';
    const query = `
        SELECT e.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
        FROM public.events e
        ${whereClause}
        ORDER BY (e.deleted_at IS NOT NULL) ASC, e.created_at DESC
    `;
    const { rows } = await pool.query(query);
    return rows.map(enrichEvent);
}

export async function findEventBySlugOrId(identifier, { includeArchived = true } = {}) {
    const raw = String(identifier ?? '').trim();
    if (!raw) return null;

    const numericId = parsePositiveBigInt(raw);
    const archivedFilter = includeArchived ? '' : 'AND e.deleted_at IS NULL';
    const whereClause = numericId
        ? `(e.id = $1 OR e.slug = $2)`
        : `e.slug = $1`;
    const values = numericId ? [numericId, raw] : [raw];

    const query = `
        SELECT e.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
        FROM public.events e
        WHERE ${whereClause}
          ${archivedFilter}
        LIMIT 1
    `;

    const { rows } = await pool.query(query, values);
    return rows[0] ? enrichEvent(rows[0]) : null;
}

function mapJoinedMemberProfile(row) {
    if (!row.user_id || !row.u_id) return null;
    return {
        id: row.u_id,
        name: row.u_name,
        email: row.u_email,
        hackerRankId: row.cp_hacker_rank_id || null,
        rollNumber: row.cp_roll_number || null,
        branch: row.cp_branch || null,
        branchLabel: row.cp_branch ? formatMemberBranchLabel(row.cp_branch) : null,
        leetcodeId: row.cp_leetcode_id || null,
        codeforcesId: row.cp_codeforces_id || null,
        githubProfileId: row.cp_github_profile_id || null,
        domains: Array.isArray(row.cp_domains) ? row.cp_domains : [],
        createdAt: row.cp_created_at || null,
        updatedAt: row.cp_updated_at || null,
    };
}

function buildRegistrationSearchPredicate(search, params, { includeEventFields = false } = {}) {
    if (typeof search !== 'string' || !search.trim()) return null;
    const escaped = search.trim().replace(/[\\%_]/g, '\\$&');
    params.push(`%${escaped}%`);
    const p = `$${params.length}`;
    const eventClause = includeEventFields
        ? `OR COALESCE(e.title, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(e.slug, '') ILIKE ${p} ESCAPE '\\'`
        : '';
    return `(
        r.id::text ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.user_email, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.data->>'name', '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.data->>'email', '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.data->>'roll_no', '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.data->>'branch', '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(r.data->>'hacker_rank_id', '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(u.name, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(u.email, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(cp.roll_number, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(cp.branch, '') ILIKE ${p} ESCAPE '\\'
        ${eventClause}
    )`;
}

function mapRegistrationRow(row) {
    const linkedUserId = row.user_id ?? null;
    return {
        id: row.id,
        event_id: row.event_id,
        user_id: linkedUserId,
        member_id: linkedUserId,
        data: row.data,
        user_email: row.user_email,
        synced_to_sheet: row.synced_to_sheet,
        created_at: row.created_at,
        member_profile: mapJoinedMemberProfile(row),
    };
}

const JOINED_MEMBER_COLUMNS = `
    r.id,
    r.event_id,
    r.user_id,
    r.member_id,
    r.data,
    r.user_email,
    r.synced_to_sheet,
    r.created_at,
    u.id AS u_id,
    u.name AS u_name,
    u.email AS u_email,
    cp.hacker_rank_id AS cp_hacker_rank_id,
    cp.roll_number AS cp_roll_number,
    cp.branch AS cp_branch,
    cp.leetcode_id AS cp_leetcode_id,
    cp.codeforces_id AS cp_codeforces_id,
    cp.github_profile_id AS cp_github_profile_id,
    COALESCE(cp.domains, ARRAY[]::TEXT[]) AS cp_domains,
    COALESCE(cp.created_at, u.created_at) AS cp_created_at,
    COALESCE(cp.updated_at, u.updated_at) AS cp_updated_at
`;

const JOIN_UNIFIED_CANDIDATE_TABLES = `
    LEFT JOIN public.users u ON u.id = r.user_id AND u.role = 'candidate'
    LEFT JOIN public.candidate_profiles cp ON cp.user_id = u.id
`;

export async function findRegistrationsByEventId(
    eventId,
    { page = null, limit = null, offset = 0, search = '' } = {}
) {
    const params = [eventId];
    const conditions = ['r.event_id = $1'];
    const searchPred = buildRegistrationSearchPredicate(search, params);
    if (searchPred) conditions.push(searchPred);
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    if (page === null || limit === null) {
        const query = `
            SELECT ${JOINED_MEMBER_COLUMNS}
            FROM public.event_registrations r
            ${JOIN_UNIFIED_CANDIDATE_TABLES}
            ${whereClause}
            ORDER BY r.created_at DESC, r.id DESC
        `;
        const { rows } = await pool.query(query, params);
        return rows.map(mapRegistrationRow);
    }

    const pageParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [countRes, pageRes, keysRes] = await Promise.all([
        pool.query(
            `SELECT COUNT(*)::int AS total
             FROM public.event_registrations r
             ${JOIN_UNIFIED_CANDIDATE_TABLES}
             ${whereClause}`,
            params
        ),
        pool.query(
            `SELECT ${JOINED_MEMBER_COLUMNS}
             FROM public.event_registrations r
             ${JOIN_UNIFIED_CANDIDATE_TABLES}
             ${whereClause}
             ORDER BY r.created_at DESC, r.id DESC
             LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            pageParams
        ),
        pool.query(
            `SELECT DISTINCT jsonb_object_keys(data) AS key
             FROM public.event_registrations
             WHERE event_id = $1`,
            [eventId]
        ),
    ]);

    return {
        rows: pageRes.rows.map(mapRegistrationRow),
        total: countRes.rows[0]?.total ?? 0,
        fieldKeys: keysRes.rows.map((r) => r.key).filter(Boolean),
    };
}

export async function findAllEventRegistrations({
    eventId = null,
    branch = null,
    search = '',
    page = null,
    limit = null,
    offset = 0,
} = {}) {
    const conditions = [];
    const params = [];

    const validEventId = parsePositiveBigInt(eventId);
    if (validEventId) {
        params.push(validEventId);
        conditions.push(`r.event_id = $${params.length}`);
    }

    if (branch && typeof branch === 'string' && branch.trim()) {
        params.push(branch.trim().toLowerCase());
        conditions.push(
            `(LOWER(COALESCE(r.data->>'branch', '')) = $${params.length} OR LOWER(COALESCE(cp.branch, '')) = $${params.length})`
        );
    }

    const searchPred = buildRegistrationSearchPredicate(search, params, {
        includeEventFields: true,
    });
    if (searchPred) conditions.push(searchPred);

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const mapAllRow = (row) => ({
        ...mapRegistrationRow(row),
        event: {
            id: row.event_id,
            title: row.event_title,
            slug: row.event_slug,
            event_type: row.event_type,
            event_date: row.event_date,
            status: row.event_status,
            is_archived: Boolean(row.event_deleted_at),
        },
    });

    const selectFromJoin = `
        SELECT
            ${JOINED_MEMBER_COLUMNS},
            e.title AS event_title,
            e.slug AS event_slug,
            e.event_type AS event_type,
            e.event_date AS event_date,
            e.status AS event_status,
            e.deleted_at AS event_deleted_at
        FROM public.event_registrations r
        INNER JOIN public.events e ON e.id = r.event_id
        ${JOIN_UNIFIED_CANDIDATE_TABLES}
        ${whereClause}
        ORDER BY r.created_at DESC, r.id DESC
    `;

    if (page === null || limit === null) {
        const { rows } = await pool.query(selectFromJoin, params);
        return rows.map(mapAllRow);
    }

    const pageParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [statsRes, pageRes] = await Promise.all([
        pool.query(
            `SELECT
                 COUNT(*)::int AS total,
                 COUNT(*) FILTER (WHERE r.user_id IS NOT NULL)::int AS member_count,
                 COUNT(DISTINCT r.event_id)::int AS event_count
             FROM public.event_registrations r
             INNER JOIN public.events e ON e.id = r.event_id
             ${JOIN_UNIFIED_CANDIDATE_TABLES}
             ${whereClause}`,
            params
        ),
        pool.query(`${selectFromJoin} LIMIT $${limitIdx} OFFSET $${offsetIdx}`, pageParams),
    ]);

    const stats = statsRes.rows[0] || { total: 0, member_count: 0, event_count: 0 };
    return {
        rows: pageRes.rows.map(mapAllRow),
        total: stats.total ?? 0,
        memberCount: stats.member_count ?? 0,
        eventCount: stats.event_count ?? 0,
    };
}

export async function findMemberEventRegistration(slugOrId, member) {
    if (!member?.id || (member.role && member.role !== 'candidate')) return null;
    const rawIdentifier = String(slugOrId ?? '').trim();
    if (!rawIdentifier) return null;

    const numericId = parsePositiveBigInt(rawIdentifier);
    const eventQuery = numericId
        ? `SELECT id, slug, title
           FROM public.events
           WHERE (id = $1 OR slug = $2)
             AND deleted_at IS NULL
             AND is_published = TRUE
             AND status <> 'draft'
           LIMIT 1`
        : `SELECT id, slug, title
           FROM public.events
           WHERE slug = $1
             AND deleted_at IS NULL
             AND is_published = TRUE
             AND status <> 'draft'
           LIMIT 1`;
    const eventParams = numericId ? [numericId, rawIdentifier] : [rawIdentifier];
    const eventRes = await pool.query(eventQuery, eventParams);
    const event = eventRes.rows[0];
    if (!event) return null;

    const normalizedEmail = member.email ? String(member.email).trim().toLowerCase() : null;
    const regRes = await pool.query(
        `SELECT id, event_id, user_id, created_at
         FROM public.event_registrations
         WHERE event_id = $1
           AND (
               user_id = $2
               OR ($3::text IS NOT NULL AND LOWER(user_email) = LOWER($3))
           )
         ORDER BY (user_id = $2) DESC, id ASC
         LIMIT 1`,
        [event.id, member.id, normalizedEmail]
    );

    const row = regRes.rows[0];
    if (!row) return null;

    return {
        id: row.id,
        event_id: row.event_id,
        created_at: row.created_at,
        matchedBy: row.user_id !== null ? 'member_id' : 'email',
    };
}

export async function findRegistrationsByMember(
    member,
    { page = null, limit = null, offset = 0 } = {}
) {
    if (!member?.id || (member.role && member.role !== 'candidate')) {
        return page !== null && limit !== null ? { rows: [], total: 0 } : [];
    }
    const normalizedEmail = member.email ? String(member.email).trim().toLowerCase() : null;

    const memberMatchedCte = `
        WITH matched_regs AS (
            SELECT
                r.id AS registration_id,
                r.event_id,
                r.user_id,
                r.data AS registration_data,
                r.created_at AS registered_at
            FROM public.event_registrations r
            WHERE r.user_id = $1

            UNION ALL

            SELECT
                r.id AS registration_id,
                r.event_id,
                r.user_id,
                r.data AS registration_data,
                r.created_at AS registered_at
            FROM public.event_registrations r
            WHERE r.user_id IS NULL
              AND $2::text IS NOT NULL
              AND LOWER(r.user_email) = LOWER($2)
        )
    `;

    const joinSql = `
        SELECT
            mr.registration_id,
            mr.event_id,
            mr.user_id,
            mr.registration_data,
            mr.registered_at,
            e.title,
            e.slug,
            e.tagline,
            e.event_type,
            e.event_date,
            e.event_time,
            e.venue,
            e.status,
            e.is_published,
            e.registration_enabled,
            e.registration_start_at,
            e.registration_end_at,
            e.event_end_at,
            e.max_capacity,
            e.deleted_at,
            (SELECT COUNT(*)::int FROM public.event_registrations rc WHERE rc.event_id = e.id) AS registration_count
        FROM matched_regs mr
        INNER JOIN public.events e ON e.id = mr.event_id
        WHERE e.deleted_at IS NULL
        ORDER BY mr.registered_at DESC, mr.registration_id DESC
    `;

    const mapMemberReg = (row) => {
        const availability = computeRegistrationAvailability(row);
        return {
            registrationId: row.registration_id,
            registeredAt: row.registered_at,
            matchedBy: row.user_id !== null ? 'member_id' : 'email',
            data: row.registration_data || {},
            event: {
                id: row.event_id,
                title: row.title,
                slug: row.slug,
                tagline: row.tagline,
                event_type: row.event_type,
                event_date: row.event_date,
                event_time: row.event_time,
                venue: row.venue,
                status: row.status,
                display_state: computeDisplayState(row, availability),
            },
        };
    };

    if (page === null || limit === null) {
        const { rows } = await pool.query(`${memberMatchedCte} ${joinSql}`, [member.id, normalizedEmail]);
        return rows.map(mapMemberReg);
    }

    const [countRes, pageRes] = await Promise.all([
        pool.query(
            `${memberMatchedCte}
             SELECT COUNT(*)::int AS total
             FROM matched_regs mr
             INNER JOIN public.events e ON e.id = mr.event_id
             WHERE e.deleted_at IS NULL`,
            [member.id, normalizedEmail]
        ),
        pool.query(
            `${memberMatchedCte} ${joinSql} LIMIT $3 OFFSET $4`,
            [member.id, normalizedEmail, limit, offset]
        ),
    ]);

    return {
        rows: pageRes.rows.map(mapMemberReg),
        total: countRes.rows[0]?.total ?? 0,
    };
}

export async function updateEventRecord(id, fields, adminId = null) {
    const validColumns = [
        'title',
        'slug',
        'tagline',
        'description',
        'event_type',
        'banner_url',
        'event_date',
        'event_time',
        'venue',
        'status',
        'is_published',
        'registration_enabled',
        'registration_start_at',
        'registration_end_at',
        'event_end_at',
        'max_capacity',
        'google_sheet_url',
        'custom_fields',
    ];

    const sets = [];
    const values = [];
    let idx = 1;

    for (const [key, val] of Object.entries(fields)) {
        if (validColumns.includes(key)) {
            sets.push(`${key} = $${idx}`);
            values.push(key === 'custom_fields' ? JSON.stringify(val || []) : val);
            idx++;
        }
    }

    if (sets.length === 0) return null;

    if (adminId !== null) {
        sets.push(`updated_by = $${idx}`);
        values.push(adminId);
        idx++;
    }

    sets.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const query = `
        WITH updated AS (
            UPDATE public.events
            SET ${sets.join(', ')}
            WHERE id = $${idx}
            RETURNING *
        )
        SELECT u.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = u.id) AS registration_count
        FROM updated u
    `;

    const { rows } = await pool.query(query, values);
    return rows[0] ? enrichEvent(rows[0]) : null;
}

export async function archiveEventRecord(id, adminId = null) {
    const query = `
        WITH archived AS (
            UPDATE public.events
            SET deleted_at = CURRENT_TIMESTAMP,
                is_published = FALSE,
                registration_enabled = FALSE,
                archived_by = $2,
                updated_by = $2,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND deleted_at IS NULL
            RETURNING *
        )
        SELECT a.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = a.id) AS registration_count
        FROM archived a
    `;
    const { rows } = await pool.query(query, [id, adminId]);
    return rows[0] ? enrichEvent(rows[0]) : null;
}

export async function restoreEventRecord(id, adminId = null) {
    const query = `
        WITH restored AS (
            UPDATE public.events
            SET deleted_at = NULL,
                archived_by = NULL,
                is_published = FALSE,
                registration_enabled = FALSE,
                status = CASE WHEN status = 'published' THEN 'draft' ELSE status END,
                updated_by = $2,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND deleted_at IS NOT NULL
            RETURNING *
        )
        SELECT rs.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = rs.id) AS registration_count
        FROM restored rs
    `;
    const { rows } = await pool.query(query, [id, adminId]);
    return rows[0] ? enrichEvent(rows[0]) : null;
}

export async function deleteEventRecord(id, { force = false } = {}) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const locked = await client.query(
            'SELECT id, title FROM public.events WHERE id = $1 FOR UPDATE',
            [id]
        );
        if (!locked.rows[0]) {
            await client.query('ROLLBACK');
            return null;
        }

        const countRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE event_id = $1',
            [id]
        );
        if (!force && countRes.rows[0].cnt > 0) {
            await client.query('ROLLBACK');
            const err = new Error(
                'This event has existing participant registrations. Pass force=true to permanently delete it and its registrations, or archive it instead.'
            );
            err.status = 409;
            err.code = 'EVENT_HAS_REGISTRATIONS';
            throw err;
        }

        const { rows } = await client.query(
            'DELETE FROM public.events WHERE id = $1 RETURNING id, title',
            [id]
        );
        await client.query('COMMIT');
        return rows[0]
            ? {
                  ...rows[0],
                  deletedRegistrations: countRes.rows[0].cnt,
              }
            : null;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createHttpError(status, message) {
    const error = new Error(message);
    error.status = status;
    error.expose = true;
    return error;
}

async function fetchLockedEligibleEvent(client, slugOrId) {
    const rawIdentifier = String(slugOrId ?? '').trim();
    if (!rawIdentifier) {
        throw createHttpError(404, 'Event not found');
    }

    const numericId = parsePositiveBigInt(rawIdentifier);
    const lockQuery = numericId
        ? `SELECT * FROM public.events WHERE id = $1 OR slug = $2 LIMIT 1 FOR UPDATE`
        : `SELECT * FROM public.events WHERE slug = $1 LIMIT 1 FOR UPDATE`;
    const lockParams = numericId ? [numericId, rawIdentifier] : [rawIdentifier];

    const eventRes = await client.query(lockQuery, lockParams);
    const event = eventRes.rows[0];

    if (!event || event.deleted_at) {
        throw createHttpError(404, 'Event not found');
    }

    if (!event.is_published || event.status === 'draft') {
        throw createHttpError(404, 'Event not found');
    }

    if (event.status === 'cancelled') {
        throw createHttpError(403, 'Registrations are closed because this event has been cancelled.');
    }

    if (event.status === 'completed') {
        throw createHttpError(403, 'Registrations are closed because this event has concluded.');
    }

    if (hasEventEnded(event)) {
        throw createHttpError(403, 'Registrations are closed because this event has concluded.');
    }

    if (!event.registration_enabled) {
        throw createHttpError(403, 'Registrations are currently closed for this event.');
    }

    const now = new Date();
    if (event.registration_start_at && now < new Date(event.registration_start_at)) {
        throw createHttpError(
            403,
            `Registrations open on ${formatDateTimeIst(event.registration_start_at)}.`
        );
    }

    if (event.registration_end_at && now > new Date(event.registration_end_at)) {
        throw createHttpError(403, 'Registration deadline has passed for this event.');
    }

    return event;
}

function buildMemberRegistrationData(member, eventCustomFields = []) {
    const fieldIds = new Set(
        Array.isArray(eventCustomFields)
            ? eventCustomFields.map((field) => field?.id).filter(Boolean)
            : []
    );

    const data = {
        name: String(member.name || '').trim(),
        email: String(member.email || '').trim().toLowerCase(),
    };

    if (member.hacker_rank_id) {
        data.hacker_rank_id = String(member.hacker_rank_id).trim();
    }
    if (member.roll_number) {
        data.roll_no = String(member.roll_number).trim().toUpperCase();
    }
    if (member.branch) {
        data.branch = String(member.branch).trim();
    }
    if (member.leetcode_id) {
        data.leetcode_id = String(member.leetcode_id).trim();
    }
    if (member.codeforces_id) {
        const cfHandle = String(member.codeforces_id).trim();
        if (fieldIds.has('cf_handle')) {
            data.cf_handle = cfHandle;
        } else {
            data.codeforces_id = cfHandle;
        }
    }
    if (member.github_profile_id) {
        data.github_profile_id = String(member.github_profile_id).trim();
    }
    if (Array.isArray(member.domains) && member.domains.length > 0) {
        data.domains = member.domains.join(', ');
    }

    return data;
}

export async function createRegistrationTransactional(slugOrId, rawSubmission) {
    const submission =
        rawSubmission && typeof rawSubmission === 'object' && !Array.isArray(rawSubmission)
            ? rawSubmission
            : {};

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const event = await fetchLockedEligibleEvent(client, slugOrId);
        if (event.event_type?.toLowerCase() === 'recruitment') {
            throw createHttpError(403, 'Sign in and complete your profile to register for recruitment.');
        }

        const activeFields =
            Array.isArray(event.custom_fields) && event.custom_fields.length > 0
                ? event.custom_fields
                : DEFAULT_CUSTOM_FIELDS;

        const cleanedData = {};
        for (const field of activeFields) {
            const rawVal = submission[field.id];
            const strVal =
                rawVal === undefined || rawVal === null ? '' : String(rawVal).trim();

            if (field.required && !strVal) {
                throw createHttpError(400, `Please fill in required field: ${field.label || field.id}`);
            }

            if (strVal && field.type === 'email' && !EMAIL_PATTERN.test(strVal)) {
                throw createHttpError(400, `Please enter a valid email for ${field.label || field.id}`);
            }

            if (strVal.length > 2000) {
                throw createHttpError(400, `${field.label || field.id} is too long.`);
            }

            cleanedData[field.id] = strVal;
        }

        // Preserve any extra scalar fields sent beyond schema up to safe cap
        let extraCount = 0;
        for (const [key, val] of Object.entries(submission)) {
            if (cleanedData[key] !== undefined) continue;
            if (extraCount >= 50) break;
            if (typeof key !== 'string' || !key.trim() || key.length > 64) continue;
            if (val === undefined || val === null) continue;
            const trimmed = String(val).trim();
            if (trimmed.length > 0 && trimmed.length <= 2000) {
                cleanedData[key.trim()] = trimmed;
                extraCount++;
            }
        }

        let userEmail = cleanedData.email || cleanedData.college_email || null;
        if (!userEmail) {
            for (const [key, val] of Object.entries(cleanedData)) {
                if (key.toLowerCase().includes('email') && typeof val === 'string' && val.trim()) {
                    userEmail = val.trim();
                    break;
                }
            }
        }
        if (userEmail) {
            userEmail = userEmail.trim().toLowerCase();
            if (!EMAIL_PATTERN.test(userEmail)) {
                throw createHttpError(400, 'Please enter a valid email address.');
            }
            const existingEmail = await client.query(
                `SELECT id FROM public.event_registrations
                 WHERE event_id = $1 AND LOWER(user_email) = LOWER($2)
                 LIMIT 1`,
                [event.id, userEmail]
            );
            if (existingEmail.rows[0]) {
                throw createHttpError(409, 'This email is already registered for this event.');
            }
        }

        const countRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE event_id = $1',
            [event.id]
        );
        const currentCount = countRes.rows[0].cnt;

        if (event.max_capacity !== null && currentCount >= Number(event.max_capacity)) {
            throw createHttpError(409, 'Event has reached maximum registration capacity.');
        }

        const insertRes = await client.query(
            `INSERT INTO public.event_registrations (event_id, user_id, member_id, data, user_email, synced_to_sheet)
             VALUES ($1, NULL, NULL, $2, $3, FALSE)
             RETURNING id, event_id, user_id, member_id, data, user_email, synced_to_sheet, created_at`,
            [event.id, JSON.stringify(cleanedData), userEmail]
        );

        await client.query('COMMIT');
        return {
            registration: insertRes.rows[0],
            registrationCount: currentCount + 1,
            eventTitle: event.title,
        };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error?.code === '23505') {
            throw createHttpError(409, 'This email is already registered for this event.');
        }
        if (error?.code === 'P0001') {
            throw createHttpError(403, error.message);
        }
        if (error?.code === 'P0002') {
            throw createHttpError(404, error.message);
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function createMemberRegistrationTransactional(slugOrId, member) {
    if (!member?.id || !member?.email) {
        throw createHttpError(401, 'Authentication required.');
    }
    if (member.role && member.role !== 'candidate') {
        throw createHttpError(403, 'Access forbidden. Candidate account required.');
    }

    const normalizedEmail = String(member.email).trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
        throw createHttpError(400, 'Your account email address is invalid.');
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const event = await fetchLockedEligibleEvent(client, slugOrId);
        if (event.event_type?.toLowerCase() === 'recruitment' && (
            !validateHackerRankId(member.hacker_rank_id)
            || !validateMemberRollNumber(member.roll_number, { required: true })
            || !validateMemberBranch(member.branch, { required: true })
        )) {
            throw createHttpError(422, 'Save your HackerRank ID, roll number, and branch before registering for recruitment.');
        }

        const existingRes = await client.query(
            `SELECT id, user_id, user_email, created_at
             FROM public.event_registrations
             WHERE event_id = $1
               AND (
                   user_id = $2
                   OR LOWER(user_email) = LOWER($3)
               )
             ORDER BY (user_id = $2) DESC, id ASC
             LIMIT 1`,
            [event.id, member.id, normalizedEmail]
        );

        const existing = existingRes.rows[0];
        if (existing) {
            if (existing.user_id !== null && String(existing.user_id) === String(member.id)) {
                throw createHttpError(409, 'You are already registered for this event.');
            }
            throw createHttpError(
                409,
                'A registration with your email address already exists for this event.'
            );
        }

        const countRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM public.event_registrations WHERE event_id = $1',
            [event.id]
        );
        const currentCount = countRes.rows[0].cnt;

        if (event.max_capacity !== null && currentCount >= Number(event.max_capacity)) {
            throw createHttpError(409, 'Event has reached maximum registration capacity.');
        }

        const registrationData = buildMemberRegistrationData(member, event.custom_fields);
        const insertRes = await client.query(
            `INSERT INTO public.event_registrations (event_id, user_id, member_id, data, user_email, synced_to_sheet)
             VALUES ($1, $2, NULL, $3, $4, FALSE)
             RETURNING id, event_id, user_id, member_id, data, user_email, synced_to_sheet, created_at`,
            [event.id, member.id, JSON.stringify(registrationData), normalizedEmail]
        );

        await client.query('COMMIT');
        return {
            registration: insertRes.rows[0],
            registrationCount: currentCount + 1,
            eventTitle: event.title,
        };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error?.code === '23505') {
            throw createHttpError(409, 'You are already registered for this event.');
        }
        if (error?.code === 'P0001') {
            throw createHttpError(403, error.message);
        }
        if (error?.code === 'P0002') {
            throw createHttpError(404, error.message);
        }
        throw error;
    } finally {
        client.release();
    }
}
