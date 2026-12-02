import {
    createEventRecord,
    findLiveEvents,
    findAllEvents,
    findEventBySlugOrId,
    findRegistrationsByEventId,
    findAllEventRegistrations,
    updateEventRecord,
    archiveEventRecord,
    restoreEventRecord,
    deleteEventRecord,
    createRegistrationTransactional,
    toPublicEvent,
} from '../repositories/event.repository.js';
import {
    slugify,
    validateCreateEventInput,
    validateUpdateEventInput,
    validateBooleanToggle,
} from '../validators/event.validator.js';
import { formatMemberBranchLabel } from '../validators/member.validator.js';
import {
    formatFieldLabel,
    parsePositiveBigInt,
    parsePaginationParams,
    formatPaginationMeta,
} from '../config/security.js';

const STANDARD_SNAPSHOT_KEYS = new Set([
    'name',
    'email',
    'college_email',
    'roll_no',
    'branch',
    'hacker_rank_id',
    'leetcode_id',
    'codeforces_id',
    'github_profile_id',
    'domains',
    'phone',
    'phone_number',
    'whatsapp',
    'whatsapp_number',
    'custom',
    'registration_source',
]);

function escapeCsvCell(value) {
    if (value === null || value === undefined) return '';
    let str = Array.isArray(value) ? value.join(', ') : String(value);
    str = str.replace(/\r?\n/g, ' ').trim();
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    if (/[",]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

export function buildRegistrationsCsv(registrations, { includeEventColumns = false } = {}) {
    const extraFieldIds = [];
    const seenExtra = new Set();

    for (const reg of registrations) {
        if (!reg?.data || typeof reg.data !== 'object' || Array.isArray(reg.data)) continue;
        for (const key of Object.keys(reg.data)) {
            const normalized = String(key || '').trim();
            if (!normalized || STANDARD_SNAPSHOT_KEYS.has(normalized.toLowerCase()) || seenExtra.has(normalized)) {
                continue;
            }
            seenExtra.add(normalized);
            extraFieldIds.push(normalized);
        }
    }

    const headers = [
        'Pass ID',
        ...(includeEventColumns ? ['Event Title', 'Event Slug'] : []),
        'Registered At',
        'Full Name',
        'College Email',
        'Roll Number',
        'Branch Code',
        'Branch Name',
        'Registration Type',
        'HackerRank ID',
        'LeetCode ID',
        'Codeforces ID',
        'GitHub',
        'Domains',
        ...extraFieldIds.map(formatFieldLabel),
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const reg of registrations) {
        const data = reg?.data && typeof reg.data === 'object' ? reg.data : {};
        const profile = reg?.member_profile || null;
        const snapshotBranch = data.branch || '';

        const rowCells = [
            `#REG-${reg.id}`,
            ...(includeEventColumns ? [reg.event?.title || '', reg.event?.slug || ''] : []),
            reg.created_at ? new Date(reg.created_at).toISOString() : '',
            data.name || profile?.name || '',
            data.email || reg.user_email || profile?.email || '',
            data.roll_no || '',
            snapshotBranch,
            snapshotBranch ? formatMemberBranchLabel(snapshotBranch) : '',
            (reg.user_id || reg.member_id) ? 'Member Account' : 'Guest',
            data.hacker_rank_id || profile?.hackerRankId || '',
            data.leetcode_id || profile?.leetcodeId || '',
            data.codeforces_id || data.cf_handle || profile?.codeforcesId || '',
            data.github_profile_id || profile?.githubProfileId || '',
            data.domains || (Array.isArray(profile?.domains) ? profile.domains.join(', ') : ''),
            ...extraFieldIds.map((key) => data[key] ?? ''),
        ];
        lines.push(rowCells.map(escapeCsvCell).join(','));
    }

    return `${lines.join('\r\n')}\r\n`;
}

function buildDynamicFields(event, registrations, extraKeys = []) {
    const declared = Array.isArray(event?.custom_fields) ? event.custom_fields : [];
    const fields = [];
    const seen = new Set();

    const addField = (key, labelOverride = null, type = 'text', required = false, dynamic = false) => {
        const fieldId = typeof key === 'string' ? key.trim() : '';
        if (!fieldId || seen.has(fieldId)) return;
        seen.add(fieldId);
        fields.push({
            id: fieldId,
            label:
                typeof labelOverride === 'string' && labelOverride.trim()
                    ? labelOverride.trim()
                    : formatFieldLabel(fieldId),
            type: typeof type === 'string' && type.trim() ? type.trim() : (fieldId.toLowerCase().includes('email') ? 'email' : 'text'),
            required: Boolean(required),
            ...(dynamic ? { dynamic: true } : {}),
        });
    };

    for (const rawField of declared) {
        if (!rawField || typeof rawField !== 'object') continue;
        addField(rawField.id, rawField.label, rawField.type, rawField.required, false);
    }

    for (const reg of registrations) {
        if (!reg?.data || typeof reg.data !== 'object' || Array.isArray(reg.data)) continue;
        for (const key of Object.keys(reg.data)) {
            addField(key, null, key.toLowerCase().includes('email') ? 'email' : 'text', false, true);
        }
    }

    for (const key of extraKeys) {
        addField(key, null, String(key).toLowerCase().includes('email') ? 'email' : 'text', false, true);
    }

    return fields;
}

async function resolveUniqueSlug(candidateSlug, excludeEventId = null) {
    let finalSlug = slugify(candidateSlug) || `event-${Date.now()}`;
    const existing = await findEventBySlugOrId(finalSlug, { includeArchived: true });
    if (existing && String(existing.id) !== String(excludeEventId ?? '')) {
        finalSlug = `${finalSlug}-${Date.now().toString(36).slice(-4)}`;
    }
    return finalSlug;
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
        const includeArchived = req.query.includeArchived === 'true';
        const events = await findAllEvents({ includeArchived });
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
        const event = await findEventBySlugOrId(slugOrId, { includeArchived: false });

        if (!event || !event.is_published || event.status === 'draft') {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        return res.status(200).json({
            success: true,
            event: toPublicEvent(event),
        });
    } catch (err) {
        next(err);
    }
}

export async function getEventRegistrations(req, res, next) {
    try {
        const { id } = req.params;
        const event = await findEventBySlugOrId(id, { includeArchived: true });

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        const { page, limit, offset } = parsePaginationParams(req.query, {
            defaultLimit: 50,
            maxLimit: 200,
        });
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';

        const repoResult = await findRegistrationsByEventId(event.id, {
            page,
            limit,
            offset,
            search,
        });

        let registrations;
        let total;
        let fieldKeys = [];

        if (Array.isArray(repoResult)) {
            const needle = search.toLowerCase();
            const filtered = needle
                ? repoResult.filter((reg) =>
                      JSON.stringify({
                          id: reg.id,
                          user_email: reg.user_email,
                          data: reg.data,
                      })
                          .toLowerCase()
                          .includes(needle)
                  )
                : repoResult;
            total = filtered.length;
            registrations = filtered.slice(offset, offset + limit);
        } else {
            registrations = repoResult.rows;
            total = repoResult.total;
            fieldKeys = repoResult.fieldKeys || [];
        }

        const fields = buildDynamicFields(event, registrations, fieldKeys);

        return res.status(200).json({
            success: true,
            event: {
                id: event.id,
                title: event.title,
                slug: event.slug,
                tagline: event.tagline,
                event_type: event.event_type,
                event_date: event.event_date,
                event_time: event.event_time,
                venue: event.venue,
                status: event.status,
                is_published: event.is_published,
                registration_enabled: event.registration_enabled,
                registration_start_at: event.registration_start_at,
                registration_end_at: event.registration_end_at,
                max_capacity: event.max_capacity,
                is_archived: event.is_archived,
                display_state: event.display_state,
                registration_availability: event.registration_availability,
                custom_fields: Array.isArray(event.custom_fields) ? event.custom_fields : [],
                google_sheet_url: event.google_sheet_url || null,
            },
            count: registrations.length,
            totalCount: total,
            pagination: formatPaginationMeta({ page, limit, total }),
            fields,
            registrations,
        });
    } catch (err) {
        next(err);
    }
}

export async function getAllEventRegistrations(req, res, next) {
    try {
        const { eventId, branch } = req.query || {};
        const { page, limit, offset } = parsePaginationParams(req.query, {
            defaultLimit: 50,
            maxLimit: 200,
        });
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';

        const repoResult = await findAllEventRegistrations({
            eventId: eventId || null,
            branch: branch || null,
            search,
            page,
            limit,
            offset,
        });

        const rows = Array.isArray(repoResult) ? repoResult.slice(offset, offset + limit) : repoResult.rows;
        const total = Array.isArray(repoResult) ? repoResult.length : repoResult.total;
        const memberCount = Array.isArray(repoResult)
            ? repoResult.filter((r) => Boolean(r.user_id || r.member_id)).length
            : repoResult.memberCount;
        const eventCount = Array.isArray(repoResult)
            ? new Set(repoResult.map((r) => String(r.event_id))).size
            : repoResult.eventCount;

        return res.status(200).json({
            success: true,
            count: rows.length,
            totalCount: total,
            stats: {
                totalMatching: total,
                linkedMembers: memberCount,
                representedEvents: eventCount,
            },
            pagination: formatPaginationMeta({ page, limit, total }),
            registrations: rows,
        });
    } catch (err) {
        next(err);
    }
}

export async function exportEventRegistrationsCsv(req, res, next) {
    try {
        const { id } = req.params;
        const event = await findEventBySlugOrId(id, { includeArchived: true });
        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
        const registrations = await findRegistrationsByEventId(event.id, { search });
        const csv = buildRegistrationsCsv(registrations, { includeEventColumns: false });
        const safeSlug = String(event.slug || `event-${event.id}`).replace(/[^a-zA-Z0-9_-]+/g, '-');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-registrations.csv"`);
        return res.status(200).send(csv);
    } catch (err) {
        next(err);
    }
}

export async function exportAllRegistrationsCsv(req, res, next) {
    try {
        const { eventId, branch } = req.query || {};
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
        const registrations = await findAllEventRegistrations({
            eventId: eventId || null,
            branch: branch || null,
            search,
        });
        const csv = buildRegistrationsCsv(registrations, { includeEventColumns: true });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="all-event-registrations.csv"');
        return res.status(200).send(csv);
    } catch (err) {
        next(err);
    }
}

function resolveAdminActorId(req) {
    if (req.admin?.id) return req.admin.id;
    if (req.session?.role === 'admin' && req.session?.userId) return req.session.userId;
    return null;
}

export async function createEvent(req, res, next) {
    try {
        const validation = validateCreateEventInput(req.body);
        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: validation.message,
            });
        }

        const payload = validation.data;
        const finalSlug = await resolveUniqueSlug(payload.slug || payload.title);
        const adminId = resolveAdminActorId(req);

        let newEvent;
        try {
            newEvent = await createEventRecord({
                ...payload,
                slug: finalSlug,
                created_by: adminId,
            });
        } catch (insertErr) {
            if (insertErr?.code === '23505') {
                const retrySlug = `${finalSlug}-${Date.now().toString(36).slice(-4)}`;
                newEvent = await createEventRecord({
                    ...payload,
                    slug: retrySlug,
                    created_by: adminId,
                });
            } else {
                throw insertErr;
            }
        }

        return res.status(201).json({
            success: true,
            message: 'Event created successfully!',
            event: newEvent,
        });
    } catch (err) {
        if (err?.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'An event with this slug already exists.',
            });
        }
        next(err);
    }
}

export async function updateEvent(req, res, next) {
    try {
        const { id } = req.params;
        const event = await findEventBySlugOrId(id, { includeArchived: true });

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        const validation = validateUpdateEventInput(req.body, event);
        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: validation.message,
            });
        }

        const patch = { ...validation.data };
        if (patch.slug !== undefined) {
            patch.slug = await resolveUniqueSlug(patch.slug || patch.title || event.title, event.id);
        }

        const adminId = resolveAdminActorId(req);
        const updated = await updateEventRecord(event.id, patch, adminId);

        return res.status(200).json({
            success: true,
            message: 'Event updated successfully',
            event: updated,
        });
    } catch (err) {
        if (err?.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'An event with this slug already exists.',
            });
        }
        next(err);
    }
}

export async function toggleEventPublish(req, res, next) {
    try {
        const { id } = req.params;
        const toggle = validateBooleanToggle(req.body, 'is_published');
        if (!toggle.valid) {
            return res.status(400).json({
                success: false,
                message: toggle.message,
            });
        }

        const event = await findEventBySlugOrId(id, { includeArchived: true });
        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        if (event.deleted_at) {
            return res.status(409).json({
                success: false,
                message: 'Restore this archived event before publishing it.',
            });
        }

        let nextStatus = event.status;
        if (toggle.value && event.status === 'draft') {
            nextStatus = 'published';
        } else if (!toggle.value && event.status === 'published') {
            nextStatus = 'draft';
        }

        const adminId = resolveAdminActorId(req);
        const updated = await updateEventRecord(
            event.id,
            { is_published: toggle.value, status: nextStatus },
            adminId
        );

        return res.status(200).json({
            success: true,
            message: toggle.value ? 'Event published successfully.' : 'Event unpublished.',
            event: updated,
        });
    } catch (err) {
        next(err);
    }
}

export async function toggleEventRegistration(req, res, next) {
    try {
        const { id } = req.params;
        const toggle = validateBooleanToggle(req.body, 'registration_enabled');
        if (!toggle.valid) {
            return res.status(400).json({
                success: false,
                message: toggle.message,
            });
        }

        const event = await findEventBySlugOrId(id, { includeArchived: true });
        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        if (event.deleted_at) {
            return res.status(409).json({
                success: false,
                message: 'Cannot toggle registration on an archived event.',
            });
        }

        const adminId = resolveAdminActorId(req);
        const updated = await updateEventRecord(
            event.id,
            { registration_enabled: toggle.value },
            adminId
        );

        return res.status(200).json({
            success: true,
            message: toggle.value
                ? 'Event registration enabled.'
                : 'Event registration disabled.',
            event: updated,
        });
    } catch (err) {
        next(err);
    }
}

export async function archiveEvent(req, res, next) {
    try {
        const numericId = parsePositiveBigInt(req.params.id);
        if (!numericId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid event ID.',
            });
        }

        const adminId = resolveAdminActorId(req);
        const archived = await archiveEventRecord(numericId, adminId);

        if (!archived) {
            return res.status(404).json({
                success: false,
                message: 'Active event not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Event archived successfully. Registration history has been preserved.',
            event: archived,
        });
    } catch (err) {
        next(err);
    }
}

export async function restoreEvent(req, res, next) {
    try {
        const numericId = parsePositiveBigInt(req.params.id);
        if (!numericId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid event ID.',
            });
        }

        const adminId = resolveAdminActorId(req);
        const restored = await restoreEventRecord(numericId, adminId);

        if (!restored) {
            return res.status(404).json({
                success: false,
                message: 'Archived event not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Event restored as draft.',
            event: restored,
        });
    } catch (err) {
        next(err);
    }
}

export async function deleteEvent(req, res, next) {
    try {
        const numericId = parsePositiveBigInt(req.params.id);
        if (!numericId) {
            return res.status(400).json({
                success: false,
                message: 'Invalid event ID.',
            });
        }

        const permanent = req.query.permanent === 'true';
        const force = req.query.force === 'true';
        if (!permanent) {
            const adminId = resolveAdminActorId(req);
            const archived = await archiveEventRecord(numericId, adminId);
            if (!archived) {
                return res.status(404).json({
                    success: false,
                    message: 'Event not found',
                });
            }
            return res.status(200).json({
                success: true,
                archived: true,
                message: 'Event archived successfully. Registration history preserved.',
                event: archived,
            });
        }

        const deleted = await deleteEventRecord(numericId, { force });
        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Event not found',
            });
        }

        return res.status(200).json({
            success: true,
            archived: false,
            deletedId: deleted.id,
            message: 'Event permanently deleted.',
        });
    } catch (err) {
        next(err);
    }
}

export async function registerForEvent(req, res, next) {
    try {
        const { slugOrId } = req.params;
        const submissionData = req.body?.data ?? req.body ?? {};
        const result = await createRegistrationTransactional(slugOrId, submissionData);

        return res.status(201).json({
            success: true,
            message: 'Registration successful! See you at the event.',
            registrationId: result.registration.id,
            registrationCount: result.registrationCount,
        });
    } catch (err) {
        next(err);
    }
}
