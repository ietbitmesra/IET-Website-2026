import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import cors from 'cors';
import helmet from 'helmet';

import pool from './config/db.js';
import {
    getAllowedOrigins,
    getAdminCookieOptions,
    getCookieSameSite,
    getMemberCookieOptions,
    isProductionEnv,
    normalizeOrigin,
} from './config/security.js';
import authRoutes from './routes/auth.routes.js';
import adminRoutes from './routes/admin.routes.js';
import eventRoutes from './routes/event.routes.js';
import memberRoutes from './routes/member.routes.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet());

const isProduction = isProductionEnv();

if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be configured');
}

if (isProduction && process.env.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters long in production');
}

if (isProduction && !process.env.FRONTEND_URL) {
    throw new Error('FRONTEND_URL must be configured in production');
}

if (isProduction && !process.env.BACKEND_URL) {
    throw new Error('BACKEND_URL must be configured in production');
}

if (getCookieSameSite() === 'none' && !isProduction) {
    throw new Error('COOKIE_SAME_SITE=none requires production HTTPS (Secure cookies)');
}

app.set('trust proxy', isProduction ? 1 : false);

const allowedOrigins = getAllowedOrigins();

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(normalizeOrigin(origin))) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
}));

app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'IET Coding Club API is running',
    });
});

app.get('/api/health/ready', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        return res.status(200).json({
            success: true,
            status: 'ready',
            database: 'connected',
        });
    } catch {
        return res.status(503).json({
            success: false,
            status: 'unavailable',
            database: 'disconnected',
        });
    }
});

const PgSession = connectPgSimple(session);
const sessionStore = new PgSession({
    pool,
    tableName: 'admin_sessions',
    schemaName: 'public',
    createTableIfMissing: false,
});

const memberSessionStore = new PgSession({
    pool,
    tableName: 'member_sessions',
    schemaName: 'public',
    createTableIfMissing: false,
});

sessionStore.on('error', (err) => {
    console.error('Session store error:', err.message);
});
memberSessionStore.on('error', (err) => {
    console.error('Member session store error:', err.message);
});

const adminSessionMiddleware = session({
    name: 'connect.sid',
    store: sessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        ...getAdminCookieOptions(),
        maxAge: 8 * 60 * 60 * 1000,
    },
});

const memberSessionMiddleware = session({
    name: 'iet.member.sid',
    store: memberSessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        ...getMemberCookieOptions(),
        maxAge: 30 * 24 * 60 * 60 * 1000,
    },
});

// Isolate candidate/member sessions before admin session middleware so connect.sid never shadows iet.member.sid.
app.use('/api/member', memberSessionMiddleware);
app.use((req, res, next) => {
    if (/^\/api\/member(\/|$)/i.test(req.path)) {
        return next();
    }
    return adminSessionMiddleware(req, res, next);
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/member', memberRoutes);

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Resource not found',
    });
});

app.use(errorHandler);

export default app;
