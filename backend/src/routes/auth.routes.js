import { Router } from 'express';
import {
    login,
    logout,
    getCurrentAdmin,
    getSessionStatus,
} from '../controllers/auth.controllers.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { loginLimiter } from '../middleware/loginLimiter.js';
import { rejectUntrustedOrigin } from '../config/security.js';

const router = Router();

router.post('/login', rejectUntrustedOrigin, loginLimiter, login);
router.post('/logout', rejectUntrustedOrigin, requireAdmin, logout);
router.get('/session', getSessionStatus);
router.get('/me', requireAdmin, getCurrentAdmin);

export default router;
