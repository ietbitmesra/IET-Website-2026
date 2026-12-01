import 'dotenv/config';
import app from './app.js';
import pool from './config/db.js';

const PORT = process.env.PORT || 4000;
const server = app.listen(PORT, (err) => {
    if (err) {
        console.error(`Failed to start server on port ${PORT}:`, err.message);
        process.exit(1);
    }
    console.log(`IET Coding Club API running on port ${PORT}`);
});

let shuttingDown = false;

function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}. Closing HTTP server and database pool...`);

    const forceTimer = setTimeout(() => {
        console.error('Forced shutdown after 10s timeout.');
        process.exit(1);
    }, 10000);
    forceTimer.unref();

    server.close(async () => {
        try {
            await pool.end();
        } catch (err) {
            console.error('Error closing database pool:', err.message);
        } finally {
            clearTimeout(forceTimer);
            process.exit(0);
        }
    });

    if (typeof server.closeIdleConnections === 'function') {
        server.closeIdleConnections();
    }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
