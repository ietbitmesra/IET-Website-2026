import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { requireMember } from '../middleware/requireMember.js';
import {
    deleteMemberAvatar,
    finishMemberOAuth,
    getCurrentMember,
    logoutMember,
    startMemberRegistrationOAuth,
    startMemberOAuth,
    updateMemberProfile,
    uploadMemberAvatar,
} from '../controllers/memberAuth.controllers.js';

const router = Router();
const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many account requests. Try again later.' },
});
const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
            return callback(new Error('Choose a JPEG, PNG, or WebP image.'));
        }
        return callback(null, true);
    },
});

function requireTrustedOrigin(req, res, next) {
    const origin = req.get('origin');
    const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
        .split(',')
        .map((url) => url.trim().replace(/\/+$/, ''))
        .filter(Boolean);

    if (!origin || !allowedOrigins.includes(origin.replace(/\/+$/, ''))) {
        return res.status(403).json({
            success: false,
            message: 'A trusted website origin is required for this request.',
        });
    }
    return next();
}

function handleAvatarUpload(req, res, next) {
    avatarUpload.single('avatar')(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({
                success: false,
                message: 'Profile images must be 2 MB or smaller.',
            });
        }
        if (error instanceof multer.MulterError || error.message === 'Choose a JPEG, PNG, or WebP image.') {
            return res.status(400).json({ success: false, message: error.message });
        }
        return next(error);
    });
}

router.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        return requireTrustedOrigin(req, res, next);
    }
    return next();
});

router.get('/auth/me', requireMember, getCurrentMember);
router.post('/auth/logout', requireMember, logoutMember);
router.get('/auth/oauth/:provider', startMemberOAuth);
router.post('/auth/oauth/:provider/register', registrationLimiter, startMemberRegistrationOAuth);
router.get('/auth/oauth/:provider/callback', finishMemberOAuth);

router.put('/profile', requireMember, updateMemberProfile);
router.put('/profile/avatar', requireMember, handleAvatarUpload, uploadMemberAvatar);
router.delete('/profile/avatar', requireMember, deleteMemberAvatar);

export default router;
