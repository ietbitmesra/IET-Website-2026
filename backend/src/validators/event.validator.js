import { z } from 'zod';

const STATUS_MAP = {
    draft: 'draft',
    published: 'published',
    live: 'published',
    upcoming: 'published',
    completed: 'completed',
    past: 'completed',
    cancelled: 'cancelled',
};

export const DEFAULT_CUSTOM_FIELDS = [
    { id: 'name', label: 'Full Name', type: 'text', required: true, placeholder: 'e.g. Rahul Verma' },
    { id: 'email', label: 'College Email', type: 'email', required: true, placeholder: 'btechxxxxxx.2x@bitmesra.ac.in' },
    { id: 'roll_no', label: 'Roll Number', type: 'text', required: true, placeholder: 'BTECH/10xxx/24' },
    { id: 'branch', label: 'Branch', type: 'text', required: false, placeholder: 'CSE 2028' },
];

export function normalizeEventStatus(value) {
    if (typeof value !== 'string') return null;
    const normalized = value.trim().toLowerCase();
    return STATUS_MAP[normalized] || null;
}

export function slugify(text) {
    return String(text ?? '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w-]+/g, '')
        .replace(/--+/g, '-')
        .replace(/^-+/, '')
        .replace(/-+$/, '');
}

export function isSafeMediaOrWebUrl(value) {
    if (!value) return true;
    const trimmed = String(value).trim();
    if (!trimmed) return true;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
        return true;
    }
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

function optionalNullableTrimmed(maxLength) {
    return z
        .union([z.string().max(maxLength), z.null()])
        .optional()
        .transform((val) => {
            if (val === undefined) return undefined;
            if (val === null) return null;
            const trimmed = val.trim();
            return trimmed.length > 0 ? trimmed : null;
        });
}

function optionalDateTimeSchema() {
    return z
        .union([z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined) return undefined;
            if (val === null) return null;
            const trimmed = val.trim();
            if (!trimmed) return null;
            const parsed = new Date(trimmed);
            if (Number.isNaN(parsed.getTime())) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Invalid date/time format.',
                });
                return z.NEVER;
            }
            return parsed.toISOString();
        });
}

function optionalCapacitySchema() {
    return z
        .union([z.number(), z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined) return undefined;
            if (val === null || val === '') return null;
            const num = typeof val === 'number' ? val : Number(String(val).trim());
            if (!Number.isInteger(num) || num < 1 || num > 100000) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Capacity must be a whole number between 1 and 100,000.',
                });
                return z.NEVER;
            }
            return num;
        });
}

const customFieldSchema = z.object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1, 'Field label is required.').max(120),
    type: z.enum(['text', 'email', 'tel', 'number', 'textarea', 'select']).default('text'),
    required: z.boolean().optional().default(false),
    placeholder: z.string().trim().max(160).optional(),
    options: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

const safeUrlField = optionalNullableTrimmed(2000)
    .refine(
        (val) => val === undefined || val === null || isSafeMediaOrWebUrl(val),
        'URL must start with http://, https://, or /'
    )
    .optional();

const createEventSchema = z.object({
    title: z.string({ error: 'Event title is required.' }).trim().min(1, 'Event title is required.').max(255),
    slug: optionalNullableTrimmed(255),
    tagline: optionalNullableTrimmed(350),
    description: z.string({ error: 'Event description is required.' }).trim().min(1, 'Event description is required.').max(20000),
    event_type: z.string().trim().min(1).max(100).optional().default('Workshop'),
    banner_url: safeUrlField,
    event_date: z.string({ error: 'Event date is required.' }).trim().min(1, 'Event date is required.').max(150),
    event_time: optionalNullableTrimmed(100),
    venue: z.string().trim().max(200).optional().default('IET / BIT Mesra'),
    status: z.string().optional(),
    is_published: z.boolean().optional(),
    registration_enabled: z.boolean().optional(),
    registration_start_at: optionalDateTimeSchema(),
    registration_end_at: optionalDateTimeSchema(),
    event_end_at: optionalDateTimeSchema(),
    max_capacity: optionalCapacitySchema(),
    google_sheet_url: safeUrlField,
    custom_fields: z.array(customFieldSchema).max(40).optional(),
});

const updateEventSchema = z.object({
    title: z.string().trim().min(1, 'Event title cannot be empty.').max(255).optional(),
    slug: optionalNullableTrimmed(255),
    tagline: optionalNullableTrimmed(350),
    description: z.string().trim().min(1, 'Event description cannot be empty.').max(20000).optional(),
    event_type: z.string().trim().min(1, 'Event category cannot be empty.').max(100).optional(),
    banner_url: safeUrlField,
    event_date: z.string().trim().min(1, 'Event date cannot be empty.').max(150).optional(),
    event_time: optionalNullableTrimmed(100),
    venue: z.string().trim().min(1, 'Event location cannot be empty.').max(200).optional(),
    status: z.string().optional(),
    is_published: z.boolean().optional(),
    registration_enabled: z.boolean().optional(),
    registration_start_at: optionalDateTimeSchema(),
    registration_end_at: optionalDateTimeSchema(),
    event_end_at: optionalDateTimeSchema(),
    max_capacity: optionalCapacitySchema(),
    google_sheet_url: safeUrlField,
    custom_fields: z.array(customFieldSchema).max(40).optional(),
});

function formatZodError(parsed) {
    const firstIssue = parsed.error.issues[0];
    return firstIssue?.message || 'Invalid event payload.';
}

export function validateCreateEventInput(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return { valid: false, message: 'A JSON request body is required.' };
    }

    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
        return { valid: false, message: formatZodError(parsed) };
    }

    const data = parsed.data;
    const rawStatus = data.status === undefined ? 'draft' : normalizeEventStatus(data.status);
    if (!rawStatus) {
        return {
            valid: false,
            message: 'Status must be draft, published, completed, or cancelled.',
        };
    }

    let isPublished = data.is_published;
    let status = rawStatus;

    if (status === 'draft') {
        if (isPublished === true) {
            status = 'published';
        } else {
            isPublished = false;
        }
    } else if (isPublished === undefined) {
        isPublished = status === 'published' || status === 'completed';
    }

    if (
        data.registration_start_at &&
        data.registration_end_at &&
        new Date(data.registration_end_at) <= new Date(data.registration_start_at)
    ) {
        return {
            valid: false,
            message: 'Registration end date must be after the start date.',
        };
    }

    return {
        valid: true,
        data: {
            title: data.title,
            slug: data.slug,
            tagline: data.tagline ?? null,
            description: data.description,
            event_type: data.event_type || 'Workshop',
            banner_url: data.banner_url ?? null,
            event_date: data.event_date,
            event_time: data.event_time ?? null,
            venue: data.venue?.trim() || 'IET / BIT Mesra',
            status,
            is_published: Boolean(isPublished),
            registration_enabled: Boolean(data.registration_enabled ?? false),
            registration_start_at: data.registration_start_at ?? null,
            registration_end_at: data.registration_end_at ?? null,
            event_end_at: data.event_end_at ?? null,
            max_capacity: data.max_capacity ?? null,
            google_sheet_url: data.google_sheet_url ?? null,
            custom_fields:
                data.custom_fields !== undefined ? data.custom_fields : DEFAULT_CUSTOM_FIELDS,
        },
    };
}

export function validateUpdateEventInput(body, existingEvent) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return { valid: false, message: 'A JSON request body is required.' };
    }

    const parsed = updateEventSchema.safeParse(body);
    if (!parsed.success) {
        return { valid: false, message: formatZodError(parsed) };
    }

    const patch = {};
    const input = parsed.data;

    for (const key of [
        'title',
        'tagline',
        'description',
        'event_type',
        'banner_url',
        'event_date',
        'event_time',
        'venue',
        'registration_enabled',
        'registration_start_at',
        'registration_end_at',
        'event_end_at',
        'max_capacity',
        'google_sheet_url',
        'custom_fields',
    ]) {
        if (input[key] !== undefined) {
            patch[key] = input[key];
        }
    }

    if (input.slug !== undefined) {
        patch.slug = input.slug ? slugify(input.slug) : null;
    }

    let nextStatus = existingEvent.status;
    if (input.status !== undefined) {
        const normalized = normalizeEventStatus(input.status);
        if (!normalized) {
            return {
                valid: false,
                message: 'Status must be draft, published, completed, or cancelled.',
            };
        }
        nextStatus = normalized;
    }

    let nextPublished =
        input.is_published !== undefined ? input.is_published : existingEvent.is_published;

    if (input.status !== undefined && nextStatus === 'draft' && input.is_published === undefined) {
        nextPublished = false;
    } else if (
        input.status !== undefined &&
        nextStatus === 'published' &&
        input.is_published === undefined
    ) {
        nextPublished = true;
    } else if (input.is_published === true && nextStatus === 'draft') {
        nextStatus = 'published';
    } else if (input.is_published === false && nextStatus === 'published') {
        nextStatus = 'draft';
    }

    if (input.status !== undefined || nextStatus !== existingEvent.status) {
        patch.status = nextStatus;
    }
    if (input.is_published !== undefined || nextPublished !== existingEvent.is_published) {
        patch.is_published = nextPublished;
    }

    const effectiveStart =
        patch.registration_start_at !== undefined
            ? patch.registration_start_at
            : existingEvent.registration_start_at;
    const effectiveEnd =
        patch.registration_end_at !== undefined
            ? patch.registration_end_at
            : existingEvent.registration_end_at;

    if (effectiveStart && effectiveEnd && new Date(effectiveEnd) <= new Date(effectiveStart)) {
        return {
            valid: false,
            message: 'Registration end date must be after the start date.',
        };
    }

    if (Object.keys(patch).length === 0) {
        return { valid: false, message: 'No valid update fields provided.' };
    }

    return { valid: true, data: patch };
}

export function validateBooleanToggle(body, fieldName) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return { valid: false, message: 'A JSON request body is required.' };
    }
    if (typeof body[fieldName] !== 'boolean') {
        return { valid: false, message: `${fieldName} must be a boolean.` };
    }
    return { valid: true, value: body[fieldName] };
}
