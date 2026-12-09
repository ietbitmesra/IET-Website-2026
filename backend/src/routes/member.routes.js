import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { requireMember } from '../middleware/requireMember.js';
import { requireTrustedOrigin } from '../config/security.js';
import {
    deleteMemberAvatar,
    finishMemberOAuth,
    getCurrentMember,
    getMemberEventRegistrationStatus,
    listMyEventRegistrations,
    logoutMember,
    registerMemberForEvent,
    startMemberRegistrationOAuth,
    startMemberOAuth,
    updateMemberProfile,
    uploadMemberAvatar,
} from '../controllers/memberAuth.controllers.js';

const router = Router();
// Limits are per IP. Campus and hostel networks share one public IP across many students,
// so these are deliberately generous; they only stop scripted abuse.
const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 100,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many account requests. Try again later.' },
});
const eventRegistrationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many event registration requests. Please wait a moment and try again.' },
});
const profileUpdateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 150,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many profile updates. Please wait a moment and try again.' },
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

router.put('/profile', profileUpdateLimiter, requireMember, updateMemberProfile);
router.put('/profile/avatar', profileUpdateLimiter, requireMember, handleAvatarUpload, uploadMemberAvatar);
router.delete('/profile/avatar', profileUpdateLimiter, requireMember, deleteMemberAvatar);

router.get('/registrations', requireMember, listMyEventRegistrations);
router.get('/events/:slugOrId/registration', requireMember, getMemberEventRegistrationStatus);
router.post('/events/:slugOrId/register', eventRegistrationLimiter, requireMember, registerMemberForEvent);

export default router;
