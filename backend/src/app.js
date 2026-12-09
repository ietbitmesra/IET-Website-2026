import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import {
    ADMIN_SESSION_MAX_AGE_MS,
    SESSION_COOKIE_NAME,
    sessionStore,
} from './config/sessionStores.js';
import cors from 'cors';
import helmet from 'helmet';

import pool from './config/db.js';
import {
    getAllowedOrigins,
    getCookieSameSite,
    getSessionCookieOptions,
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

// Number of reverse proxies in front of the app (e.g. 1 for the host's load balancer,
// 2 if a CDN also sits in front). Rate limiting is per IP, so this must match the real setup.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? '', 10);
app.set(
    'trust proxy',
    isProduction ? (Number.isInteger(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1) : false,
);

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

// Unified PostgreSQL-backed session middleware (public.sessions -> iet.sid)
app.use(session({
    name: SESSION_COOKIE_NAME,
    store: sessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        ...getSessionCookieOptions(),
        maxAge: ADMIN_SESSION_MAX_AGE_MS,
    },
}));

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
