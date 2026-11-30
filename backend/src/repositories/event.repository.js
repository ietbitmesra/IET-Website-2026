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
    created_by = null,
}) {
    const query = `
        INSERT INTO public.events
        (title, slug, tagline, description, event_type, banner_url, event_date, venue, status, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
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
        created_by,
    ];
    const { rows } = await pool.query(query, values);
    return rows[0];
}

export async function findLiveEvents() {
    const query = `
        SELECT e.*
        FROM public.events e
        WHERE e.status = 'live'
        ORDER BY e.created_at DESC
    `;
    const { rows } = await pool.query(query);
    return rows;
}

export async function findAllEvents() {
    const query = `
        SELECT e.*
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
            SELECT e.*
            FROM public.events e
            WHERE e.id = $1 OR e.slug = $2
            LIMIT 1
        `;
        values = [Number(identifier), identifier];
    } else {
        query = `
            SELECT e.*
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
    ];

    const sets = [];
    const values = [];
    let idx = 1;

    for (const [key, val] of Object.entries(fields)) {
        if (validColumns.includes(key)) {
            sets.push(`${key} = $${idx}`);
            values.push(val);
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
