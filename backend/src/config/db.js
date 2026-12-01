import 'dotenv/config';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
    throw new Error(
        'DATABASE_URL environment variable is missing. Please define it in your .env file.'
    );
}

const { Pool } = pg;

function parsePositiveInt(rawValue, fallback) {
    const parsed = Number.parseInt(String(rawValue ?? ''), 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const sslConfig =
    process.env.DB_SSL === 'false'
        ? false
        : {
              rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true',
          };

const pool = new Pool({
    connectionString: databaseUrl,
    ssl: sslConfig,
    max: parsePositiveInt(process.env.DB_POOL_MAX, 10),
    idleTimeoutMillis: parsePositiveInt(process.env.DB_IDLE_TIMEOUT_MS, 30000),
    connectionTimeoutMillis: parsePositiveInt(process.env.DB_CONNECT_TIMEOUT_MS, 10000),
    query_timeout: parsePositiveInt(process.env.DB_QUERY_TIMEOUT_MS, 15000),
});

pool.on('error', (err) => {
    console.error(
        'Unexpected error on idle PostgreSQL client:',
        err.message
    );
});

export default pool;
export { pool };
