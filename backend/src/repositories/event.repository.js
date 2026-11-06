import pool from '../config/db.js';

export async function createEventRecord({
    title,
    slug,
    tagline,
    description,
    event_type = 'Workshop',
    banner_url = null,
    event_date,
    venue = 'IET / BIT Mesra',
    status = 'live',
    google_sheet_url = null,
    custom_fields = [],
    created_by = null,
}) {
    const query = `
        INSERT INTO public.events
        (title, slug, tagline, description, event_type, banner_url, event_date, venue, status, google_sheet_url, custom_fields, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *
    `;
    const values = [
        title,
        slug,
        tagline || null,
        description,
        event_type,
        banner_url || null,
        event_date,
        venue,
        status,
        google_sheet_url || null,
        JSON.stringify(custom_fields || []),
        created_by,
    ];
    const { rows } = await pool.query(query, values);
    return rows[0];
}

export async function findLiveEvents() {
    const query = `
        SELECT e.*, 
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
        FROM public.events e
        WHERE e.status = 'live'
        ORDER BY e.created_at DESC
    `;
    const { rows } = await pool.query(query);
    return rows;
}

export async function findAllEvents() {
    const query = `
        SELECT e.*,
               (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
        FROM public.events e
        ORDER BY e.created_at DESC
    `;
    const { rows } = await pool.query(query);
    return rows;
}

export async function findEventBySlugOrId(identifier) {
    const isNumericId = /^\d+$/.test(identifier);
    let query;
    let values;

    if (isNumericId) {
        query = `
            SELECT e.*,
                   (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
            FROM public.events e
            WHERE e.id = $1 OR e.slug = $2
            LIMIT 1
        `;
        values = [Number(identifier), identifier];
    } else {
        query = `
            SELECT e.*,
                   (SELECT COUNT(*)::int FROM public.event_registrations r WHERE r.event_id = e.id) AS registration_count
            FROM public.events e
            WHERE e.slug = $1
            LIMIT 1
        `;
        values = [identifier];
    }

    const { rows } = await pool.query(query, values);
    return rows[0] || null;
}

export async function deleteEventRecord(id) {
    const query = `
        DELETE FROM public.events
        WHERE id = $1
        RETURNING id, title
    `;
    const { rows } = await pool.query(query, [id]);
    return rows[0] || null;
}

export async function updateEventRecord(id, fields) {
    const validColumns = [
        'title',
        'slug',
        'tagline',
        'description',
        'event_type',
        'banner_url',
        'event_date',
        'venue',
        'status',
        'google_sheet_url',
        'custom_fields',
    ];

    const sets = [];
    const values = [];
    let idx = 1;

    for (const [key, val] of Object.entries(fields)) {
        if (validColumns.includes(key)) {
            sets.push(`${key} = $${idx}`);
            values.push(key === 'custom_fields' && typeof val !== 'string' ? JSON.stringify(val) : val);
            idx++;
        }
    }

    if (sets.length === 0) return null;

    sets.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const query = `
        UPDATE public.events
        SET ${sets.join(', ')}
        WHERE id = $${idx}
        RETURNING *
    `;

    const { rows } = await pool.query(query, values);
    return rows[0] || null;
}

export async function createRegistrationRecord({ event_id, data, user_email, synced_to_sheet = false }) {
    const query = `
        INSERT INTO public.event_registrations
        (event_id, data, user_email, synced_to_sheet)
        VALUES ($1, $2, $3, $4)
        RETURNING *
    `;
    const values = [event_id, JSON.stringify(data), user_email || null, synced_to_sheet];
    const { rows } = await pool.query(query, values);
    return rows[0];
}

export async function markRegistrationSynced(registrationId) {
    const query = `
        UPDATE public.event_registrations
        SET synced_to_sheet = TRUE
        WHERE id = $1
        RETURNING id
    `;
    const { rows } = await pool.query(query, [registrationId]);
    return rows[0] || null;
}

export async function findRegistrationsByEventId(eventId) {
    const query = `
        SELECT *
        FROM public.event_registrations
        WHERE event_id = $1
        ORDER BY created_at DESC
    `;
    const { rows } = await pool.query(query, [eventId]);
    return rows;
}
