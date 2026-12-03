import pool from '../config/db.js';
import { normalizeUserEmail } from './user.repository.js';

export async function findAdminByEmail(email) {
    const normalized = normalizeUserEmail(email);
    if (!normalized) return null;

    const result = await pool.query(
        `SELECT id, name, email, email AS college_email, password_hash, role, admin_level, is_active
         FROM public.users
         WHERE LOWER(email) = LOWER($1)
           AND role = 'admin'
         LIMIT 1`,
        [normalized]
    );

    return result.rows[0] ?? null;
}

export async function findActiveAdminById(id) {
    if (!id) return null;

    const result = await pool.query(
        `SELECT id, name, email, email AS college_email, role, admin_level, is_active
         FROM public.users
         WHERE id = $1
           AND role = 'admin'
           AND is_active = TRUE
         LIMIT 1`,
        [id]
    );

    return result.rows[0] ?? null;
}

export async function createAdmin({ name, email, passwordHash, adminLevel }) {
    const { rows } = await pool.query(
        `INSERT INTO public.users (name, email, password_hash, role, admin_level)
         VALUES ($1, $2, $3, 'admin', $4)
         ON CONFLICT (email) DO NOTHING
         RETURNING id, name, email, role, admin_level AS "adminLevel"`,
        [name, normalizeUserEmail(email), passwordHash, adminLevel]
    );
    return rows[0] ?? null;
}
