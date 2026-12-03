import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
    listLiveEvents,
    listAllEvents,
    getEvent,
    getEventRegistrations,
    getAllEventRegistrations,
    exportEventRegistrationsCsv,
    exportAllRegistrationsCsv,
    createEvent,
    updateEvent,
    toggleEventPublish,
    toggleEventRegistration,
    archiveEvent,
    restoreEvent,
    deleteEvent,
    registerForEvent,
} from '../controllers/event.controllers.js';
import { requireAdmin, requireLevelOneAdmin } from '../middleware/requireAdmin.js';
import { rejectUntrustedOrigin } from '../config/security.js';

const router = Router();

const registrationSubmitLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many registration requests. Please wait a moment and try again.',
    },
});

// Public routes
router.get('/', listLiveEvents);
router.get('/view/:slugOrId', getEvent);
router.post('/register/:slugOrId', rejectUntrustedOrigin, registrationSubmitLimiter, registerForEvent);

// Admin-only routes (CSRF origin validation on mutating methods)
router.use('/admin', rejectUntrustedOrigin);
router.get('/admin/all', requireAdmin, listAllEvents);
router.get('/admin/registrations/all', requireAdmin, getAllEventRegistrations);
router.get('/admin/registrations/export', requireAdmin, requireLevelOneAdmin, exportAllRegistrationsCsv);
router.get('/admin/:id/registrations', requireAdmin, getEventRegistrations);
router.get('/admin/:id/registrations/export', requireAdmin, requireLevelOneAdmin, exportEventRegistrationsCsv);
router.post('/admin', requireAdmin, requireLevelOneAdmin, createEvent);
router.put('/admin/:id', requireAdmin, requireLevelOneAdmin, updateEvent);
router.patch('/admin/:id/publish', requireAdmin, requireLevelOneAdmin, toggleEventPublish);
router.patch('/admin/:id/registration', requireAdmin, requireLevelOneAdmin, toggleEventRegistration);
router.patch('/admin/:id/archive', requireAdmin, requireLevelOneAdmin, archiveEvent);
router.patch('/admin/:id/restore', requireAdmin, requireLevelOneAdmin, restoreEvent);
router.delete('/admin/:id', requireAdmin, requireLevelOneAdmin, deleteEvent);

export default router;
