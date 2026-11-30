import { Router } from 'express';
import {
    listLiveEvents,
    listAllEvents,
    getEvent,
    createEvent,
    updateEvent,
    deleteEvent,
} from '../controllers/event.controllers.js';
import { requireAdmin } from '../middleware/requireAdmin.js';

const router = Router();

// Public routes
router.get('/', listLiveEvents);
router.get('/view/:slugOrId', getEvent);

// Admin-only routes
router.get('/admin/all', requireAdmin, listAllEvents);
router.post('/admin', requireAdmin, createEvent);
router.put('/admin/:id', requireAdmin, updateEvent);
router.delete('/admin/:id', requireAdmin, deleteEvent);

export default router;
