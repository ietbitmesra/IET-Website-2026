import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pool from '../src/config/db.js';

if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed dummy admin credentials in NODE_ENV=production.');
}

async function seedDummyAdmin() {
    const dummyUsers = [
        {
            name: 'Dummy Admin',
            email: 'dummy.25@bitmesra.ac.in',
            password: 'DummyPassword123!',
        },
        {
            name: 'Club Lead Admin',
            email: 'admin.25@bitmesra.ac.in',
            password: 'AdminPassword123!',
        },
    ];

    for (const user of dummyUsers) {
        const passwordHash = await bcrypt.hash(user.password, 12);
        const result = await pool.query(
            `INSERT INTO public.admins (name, college_email, password_hash, role, is_active)
             VALUES ($1, $2, $3, 'admin', TRUE)
             ON CONFLICT (college_email) DO UPDATE
             SET password_hash = EXCLUDED.password_hash,
                 is_active = TRUE,
                 name = EXCLUDED.name
             RETURNING id, name, college_email, role, is_active`,
            [user.name, user.email, passwordHash]
        );
        console.log(`Seeded admin [${user.email}] with password: ${user.password}`);
    }
}

try {
    await seedDummyAdmin();
} catch (err) {
    console.error('Failed to seed dummy admin:', err);
    process.exitCode = 1;
} finally {
    await pool.end();
}
