import {
    createEventRecord,
    findLiveEvents,
    findAllEvents,
    findEventBySlugOrId,
    deleteEventRecord,
    updateEventRecord,
    createRegistrationRecord,
    markRegistrationSynced,
    findRegistrationsByEventId,
} from '../repositories/event.repository.js';
import {
    forwardRegistrationToGoogleSheet,
    generateGoogleAppsScriptSnippet,
} from '../services/googleSheet.service.js';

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

const DEFAULT_CUSTOM_FIELDS = [
    { id: 'name', label: 'Full Name', type: 'text', required: true, placeholder: 'e.g. Raghav Sharma' },
    { id: 'email', label: 'College Email', type: 'email', required: true, placeholder: 'btechxxxxxx.2x@bitmesra.ac.in' },
    { id: 'roll_no', label: 'Roll Number', type: 'text', required: true, placeholder: 'BTECH/10xxx/24' },
    { id: 'phone', label: 'Phone Number', type: 'tel', required: true, placeholder: '+91 9876543210' },
    { id: 'branch', label: 'Branch / Batch', type: 'text', required: false, placeholder: 'CSE 2028' },
];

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
            google_sheet_url,
            custom_fields,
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

        const fieldsToSave = Array.isArray(custom_fields) && custom_fields.length > 0
            ? custom_fields
            : DEFAULT_CUSTOM_FIELDS;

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
            google_sheet_url: google_sheet_url ? google_sheet_url.trim() : null,
            custom_fields: fieldsToSave,
            created_by: adminId,
        });

        return res.status(201).json({
            success: true,
            message: 'Event created successfully!',
            event: newEvent,
            appsScriptTemplate: generateGoogleAppsScriptSnippet(google_sheet_url),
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

export async function registerForEvent(req, res, next) {
    try {
        const { slugOrId } = req.params;
        const event = await findEventBySlugOrId(slugOrId);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        if (event.status !== 'live') {
            return res.status(400).json({
                success: false,
                message: 'Registrations are currently closed for this event.',
            });
        }

        const submissionData = req.body?.data || req.body || {};

        // Validate custom fields
        const customFields = Array.isArray(event.custom_fields) ? event.custom_fields : [];
        for (const field of customFields) {
            const val = submissionData[field.id];
            if (field.required && (val === undefined || val === null || String(val).trim() === '')) {
                return res.status(400).json({
                    success: false,
                    message: `Please fill in required field: ${field.label || field.id}`,
                });
            }
        }

        // Find user email from fields
        let userEmail = submissionData.email || submissionData.college_email || null;
        if (!userEmail) {
            for (const [key, val] of Object.entries(submissionData)) {
                if (key.toLowerCase().includes('email') && typeof val === 'string') {
                    userEmail = val.trim();
                    break;
                }
            }
        }

        // Store registration in DB
        const registration = await createRegistrationRecord({
            event_id: event.id,
            data: submissionData,
            user_email: userEmail,
            synced_to_sheet: false,
        });

        // Attempt Google Sheet forward
        let sheetSyncResult = null;
        if (event.google_sheet_url) {
            try {
                sheetSyncResult = await forwardRegistrationToGoogleSheet(
                    event.google_sheet_url,
                    event,
                    submissionData
                );
                if (sheetSyncResult?.success) {
                    await markRegistrationSynced(registration.id);
                }
            } catch (syncErr) {
                console.warn('Google Sheet sync caught error:', syncErr.message);
            }
        }

        return res.status(201).json({
            success: true,
            message: 'Registration successful! See you at the event.',
            registrationId: registration.id,
            sheetSync: sheetSyncResult,
        });
    } catch (err) {
        next(err);
    }
}

export async function getEventRegistrations(req, res, next) {
    try {
        const { id } = req.params;
        const event = await findEventBySlugOrId(id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        const registrations = await findRegistrationsByEventId(event.id);

        // If CSV export requested
        if (req.query.format === 'csv') {
            const fields = Array.isArray(event.custom_fields) ? event.custom_fields : [];
            const headers = ['Registration ID', 'Registered At', ...fields.map((f) => f.label || f.id)];

            const rows = registrations.map((r) => {
                const row = [r.id, new Date(r.created_at).toISOString()];
                fields.forEach((f) => {
                    const val = r.data?.[f.id] ?? '';
                    // Escape CSV quotes
                    row.push(`"${String(val).replace(/"/g, '""')}"`);
                });
                return row.join(',');
            });

            const csvContent = [headers.join(','), ...rows].join('\n');
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="${event.slug}-registrations.csv"`);
            return res.status(200).send(csvContent);
        }

        return res.status(200).json({
            success: true,
            eventTitle: event.title,
            count: registrations.length,
            registrations,
        });
    } catch (err) {
        next(err);
    }
}
