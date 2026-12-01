import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DESTRUCTIVE_SQL_PATTERN = /\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE\s+(?:TABLE\s+)?|DROP\s+SCHEMA)\b/i;

function stripSqlComments(sql) {
    return sql
        .replace(/--[^\r\n]*/g, ' ')
        .replace(/\/\*[\s\S]*?\*\//g, ' ');
}

function findDuplicatePrefixes(files) {
    const seen = new Map();
    for (const file of files) {
        const match = file.match(/^(\d+)/);
        if (!match) continue;
        const prefix = match[1];
        if (!seen.has(prefix)) seen.set(prefix, []);
        seen.get(prefix).push(file);
    }
    return [...seen.entries()].filter(([, list]) => list.length > 1);
}

async function runMigrations() {
    const cliArgs = new Set(process.argv.slice(2));
    const dryRun = cliArgs.has('--dry-run');
    const allowDestructive = cliArgs.has('--allow-destructive');

    console.log(`Starting database migrations${dryRun ? ' (DRY RUN)' : ''}...`);

    const candidateDirs = [
        path.join(__dirname, '..', 'migrations'),
        path.join(__dirname, 'migrations'),
        path.join(process.cwd(), 'migrations'),
    ];
    const migrationsDir = candidateDirs.find((dir) => fs.existsSync(dir));
    if (!migrationsDir) {
        throw new Error(
            `Migrations directory not found. Looked in: ${candidateDirs.join(', ')}`
        );
    }
    console.log(`Using migrations directory: ${migrationsDir}`);
    const client = await pool.connect();
    try {
        await client.query(`
            CREATE TABLE IF NOT EXISTS public.schema_migrations (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL UNIQUE,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        const appliedRes = await client.query(
            'SELECT name FROM public.schema_migrations ORDER BY id ASC'
        );
        const appliedSet = new Set(appliedRes.rows.map((row) => row.name));

        const allFiles = fs.readdirSync(migrationsDir);
        const migrationFiles = allFiles
            .filter((file) => /^\d+.*\.sql$/.test(file))
            .sort((a, b) =>
                a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
            );
        if (migrationFiles.length === 0) {
            console.log('No migration SQL files found to process.');
            return;
        }
        const duplicates = findDuplicatePrefixes(migrationFiles);
        for (const [prefix, list] of duplicates) {
            console.warn(
                `[WARN] Historical duplicate migration prefix "${prefix}": [${list.join(', ')}]. New migrations must use unique strictly increasing prefixes.`
            );
        }

        let appliedCount = 0;
        let skippedCount = 0;
        for (const file of migrationFiles) {
            const safePath = path.resolve(migrationsDir, path.basename(file));
            if (!safePath.startsWith(path.resolve(migrationsDir))) {
                throw new Error(`Untrusted migration file path: ${file}`);
            }
            if (appliedSet.has(file)) {
                console.log(`[SKIP] Already applied: ${file}`);
                skippedCount++;
                continue;
            }
            const sqlContent = fs.readFileSync(safePath, 'utf8');
            const cleanSql = stripSqlComments(sqlContent);

            const hasDestructiveSql = DESTRUCTIVE_SQL_PATTERN.test(cleanSql);
            if (!dryRun && !allowDestructive && hasDestructiveSql) {
                throw new Error(
                    `Safety block on unapplied destructive migration "${file}" (contains DROP TABLE / DROP COLUMN / TRUNCATE). Inspect the SQL and pass --allow-destructive only if explicitly intended.`
                );
            }

            const tableMatches = [
                ...cleanSql.matchAll(
                    /CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS\b)(?:public\.)?([a-zA-Z0-9_]+)/gi
                ),
            ];
            const declaredTables = [...new Set(tableMatches.map((m) => m[1]))];
            if (declaredTables.length > 0) {
                const checkRes = await client.query(
                    `
                    SELECT table_name
                    FROM information_schema.tables
                    WHERE table_schema = 'public'
                      AND table_name = ANY($1::text[])
                    `,
                    [declaredTables]
                );
                if (checkRes.rows.length > 0) {
                    const existing = checkRes.rows.map((r) => r.table_name);
                    throw new Error(
                        `Migration state mismatch on "${file}": Table(s) [${existing.join(', ')}] already exist in public schema, but migration is not recorded in schema_migrations. Aborting migration to avoid corrupted state.`
                    );
                }
            }
            if (dryRun) {
                const suffix = hasDestructiveSql
                    ? ' [WARN: contains DROP/TRUNCATE; requires --allow-destructive]'
                    : '';
                console.log(`[DRY-RUN] Pending migration: ${file}${suffix}`);
                appliedCount++;
                continue;
            }

            console.log(`[MIGRATE] Applying migration: ${file}...`);

            try {
                await client.query('BEGIN');
                await client.query(sqlContent);
                await client.query(
                    'INSERT INTO public.schema_migrations (name) VALUES ($1)',
                    [file]
                );
                await client.query('COMMIT');
                console.log(`[SUCCESS] Successfully applied: ${file}`);
                appliedCount++;
            } catch (migrationErr) {
                await client.query('ROLLBACK');
                throw new Error(
                    `Failed to apply migration "${file}": ${migrationErr.message}`
                );
            }
        }
        console.log('----------------------------------------');
        console.log(
            `Migration ${dryRun ? 'dry-run ' : ''}completed: ${appliedCount} ${dryRun ? 'pending' : 'applied'}, ${skippedCount} skipped.`
        );
        console.log('----------------------------------------');
    } finally {
        client.release();
    }
}
runMigrations()
    .catch((err) => {
        console.error('----------------------------------------');
        console.error('Migration execution failed!');
        console.error(`Error: ${err.message}`);
        console.error('----------------------------------------');
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });
