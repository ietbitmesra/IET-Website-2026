import {
    createEventRecord,
    findLiveEvents,
    findAllEvents,
    findEventBySlugOrId,
    deleteEventRecord,
    updateEventRecord,
} from '../repositories/event.repository.js';

function slugify(text) {
    return text
        .toString()
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w\-]+/g, '')
        .replace(/\-\-+/g, '-')
        .replace(/^-+/, '')
        .replace(/-+$/, '');
}

export async function listLiveEvents(req, res, next) {
    try {
        const events = await findLiveEvents();
        return res.status(200).json({
            success: true,
            events,
        });
    } catch (err) {
        next(err);
    }
}

export async function listAllEvents(req, res, next) {
    try {
        const events = await findAllEvents();
        return res.status(200).json({
            success: true,
            events,
        });
    } catch (err) {
        next(err);
    }
}

export async function getEvent(req, res, next) {
    try {
        const { slugOrId } = req.params;
        const event = await findEventBySlugOrId(slugOrId);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        return res.status(200).json({
            success: true,
            event,
        });
    } catch (err) {
        next(err);
    }
}

export async function createEvent(req, res, next) {
    try {
        const {
            title,
            slug,
            tagline,
            description,
            event_type = 'Workshop',
            banner_url,
            event_date,
            venue = 'IET / BIT Mesra',
            status = 'live',
        } = req.body;

        if (!title || typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Event title is required.',
            });
        }

        if (!description || typeof description !== 'string' || !description.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Event description is required.',
            });
        }

        if (!event_date || typeof event_date !== 'string' || !event_date.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Event date/time is required.',
            });
        }

        // Generate clean unique slug
        let finalSlug = slug && typeof slug === 'string' && slug.trim()
            ? slugify(slug)
            : slugify(title);

        if (!finalSlug) {
            finalSlug = `event-${Date.now()}`;
        }

        // Check if slug already exists; if so, append random suffix
        const existingWithSlug = await findEventBySlugOrId(finalSlug);
        if (existingWithSlug) {
            finalSlug = `${finalSlug}-${Date.now().toString(36).slice(-4)}`;
        }

        const adminId = req.session?.adminId || null;

        const newEvent = await createEventRecord({
            title: title.trim(),
            slug: finalSlug,
            tagline: tagline ? tagline.trim() : null,
            description: description.trim(),
            event_type: event_type.trim(),
            banner_url: banner_url ? banner_url.trim() : null,
            event_date: event_date.trim(),
            venue: venue ? venue.trim() : 'IET / BIT Mesra',
            status: ['live', 'past', 'upcoming', 'draft'].includes(status) ? status : 'live',
            created_by: adminId,
        });

        return res.status(201).json({
            success: true,
            message: 'Event created successfully!',
            event: newEvent,
        });
    } catch (err) {
        next(err);
    }
}

export async function updateEvent(req, res, next) {
    try {
        const { id } = req.params;
        const event = await findEventBySlugOrId(id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        const updated = await updateEventRecord(event.id, req.body);
        return res.status(200).json({
            success: true,
            message: 'Event updated successfully',
            event: updated,
        });
    } catch (err) {
        next(err);
    }
}

export async function deleteEvent(req, res, next) {
    try {
        const { id } = req.params;
        const deleted = await deleteEventRecord(id);

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Event deleted successfully',
        });
    } catch (err) {
        next(err);
    }
}
