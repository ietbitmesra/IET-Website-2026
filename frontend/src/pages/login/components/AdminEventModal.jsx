import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';

const DEFAULT_FIELDS = [
    { id: 'name', label: 'Full Name', type: 'text', required: true, placeholder: 'e.g. Rahul Verma' },
    { id: 'email', label: 'College Email', type: 'email', required: true, placeholder: 'btechxxxxxx.2x@bitmesra.ac.in' },
    { id: 'roll_no', label: 'Roll Number', type: 'text', required: true, placeholder: 'BTECH/10xxx/24' },
    { id: 'branch', label: 'Branch', type: 'text', required: false, placeholder: 'CSE 2028' },
];

function toDatetimeLocalValue(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    const offsetMs = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function toIsoOrNull(localValue) {
    if (!localValue || !String(localValue).trim()) return null;
    const parsed = new Date(localValue);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toSlugPreview(val) {
    return String(val ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
}

function isValidUrlInput(url) {
    const trimmed = String(url ?? '').trim();
    if (!trimmed) return true;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

export default function AdminEventModal({
    isOpen,
    onClose,
    onEventCreated,
    onEventSaved,
    initialEvent = null,
}) {
    const isEditMode = Boolean(initialEvent?.id);

    const [title, setTitle] = useState(() => initialEvent?.title || '');
    const [slug, setSlug] = useState(() => initialEvent?.slug || '');
    const [slugEdited, setSlugEdited] = useState(() => Boolean(initialEvent?.slug));
    const [tagline, setTagline] = useState(() => initialEvent?.tagline || '');
    const [eventType, setEventType] = useState(() => initialEvent?.event_type || 'Workshop');
    const [eventDate, setEventDate] = useState(() => initialEvent?.event_date || '');
    const [eventTime, setEventTime] = useState(() => initialEvent?.event_time || '');
    const [venue, setVenue] = useState(() => initialEvent?.venue || 'R&D Building Room 214');
    const [bannerUrl, setBannerUrl] = useState(() => initialEvent?.banner_url || '');
    const [description, setDescription] = useState(() => initialEvent?.description || '');
    const [status, setStatus] = useState(() => initialEvent?.status || 'draft');
    const [isPublished, setIsPublished] = useState(() => Boolean(initialEvent?.is_published));
    const [registrationEnabled, setRegistrationEnabled] = useState(
        () => Boolean(initialEvent?.registration_enabled)
    );
    const [regStartAt, setRegStartAt] = useState(() =>
        toDatetimeLocalValue(initialEvent?.registration_start_at)
    );
    const [regEndAt, setRegEndAt] = useState(() =>
        toDatetimeLocalValue(initialEvent?.registration_end_at)
    );
    const [maxCapacity, setMaxCapacity] = useState(() =>
        initialEvent?.max_capacity !== null && initialEvent?.max_capacity !== undefined
            ? String(initialEvent.max_capacity)
            : ''
    );
    const [googleSheetUrl, setGoogleSheetUrl] = useState(
        () => initialEvent?.google_sheet_url || ''
    );
    const [customFields, setCustomFields] = useState(() => {
        if (Array.isArray(initialEvent?.custom_fields) && initialEvent.custom_fields.length > 0) {
            return initialEvent.custom_fields.map((field) => ({ ...field }));
        }
        return initialEvent ? [] : DEFAULT_FIELDS.map((field) => ({ ...field }));
    });
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!isOpen) return undefined;

        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const handleTitleChange = (val) => {
        setTitle(val);
        if (!isEditMode && !slugEdited) {
            setSlug(toSlugPreview(val));
        }
    };

    const handleStatusChange = (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus === 'draft') {
            setIsPublished(false);
        } else if (nextStatus === 'published') {
            setIsPublished(true);
        }
    };

    const handlePublishedToggle = (checked) => {
        setIsPublished(checked);
        if (checked && status === 'draft') {
            setStatus('published');
        } else if (!checked && status === 'published') {
            setStatus('draft');
        }
    };

    const handleAddField = () => {
        const id = `field_${Date.now()}`;
        setCustomFields((prev) => [
            ...prev,
            {
                id,
                label: 'Custom Question',
                type: 'text',
                required: false,
                placeholder: 'Enter answer',
            },
        ]);
    };

    const handleRemoveField = (idx) => {
        setCustomFields((prev) => prev.filter((_, i) => i !== idx));
    };

    const handleFieldChange = (idx, key, val) => {
        setCustomFields((prev) =>
            prev.map((item, i) => {
                if (i !== idx) return item;
                const updated = { ...item, [key]: val };
                if (
                    key === 'label' &&
                    (!updated.id || updated.id.startsWith('field_'))
                ) {
                    const slugId = String(val)
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '_')
                        .replace(/(^_|_$)/g, '');
                    if (slugId) updated.id = slugId;
                }
                return updated;
            })
        );
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (!title.trim()) {
            setError('Please enter an event title.');
            return;
        }
        if (!eventDate.trim()) {
            setError('Please specify the event date.');
            return;
        }
        if (!venue.trim()) {
            setError('Please specify the event location.');
            return;
        }
        if (!description.trim()) {
            setError('Please provide the event description briefing.');
            return;
        }
        if (!isValidUrlInput(bannerUrl)) {
            setError('Cover image URL must start with http://, https://, or /');
            return;
        }
        if (!isValidUrlInput(googleSheetUrl)) {
            setError('Google Sheet URL must start with http:// or https://');
            return;
        }

        const startIso = toIsoOrNull(regStartAt);
        const endIso = toIsoOrNull(regEndAt);
        if (regStartAt && !startIso) {
            setError('Invalid registration start date/time.');
            return;
        }
        if (regEndAt && !endIso) {
            setError('Invalid registration end date/time.');
            return;
        }
        if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
            setError('Registration end date must be after the registration start date.');
            return;
        }

        let parsedCapacity = null;
        if (maxCapacity.trim() !== '') {
            const num = Number(maxCapacity.trim());
            if (!Number.isInteger(num) || num < 1 || num > 100000) {
                setError('Capacity must be a whole number between 1 and 100,000.');
                return;
            }
            parsedCapacity = num;
        }

        for (const field of customFields) {
            if (!field.label || !field.label.trim()) {
                setError('Every registration form field must have a label.');
                return;
            }
        }

        const sanitizedFields = customFields.map((field) => ({
            id: String(field.id || '').trim() || `field_${Date.now()}`,
            label: field.label.trim(),
            type: field.type || 'text',
            required: Boolean(field.required),
            ...(field.placeholder ? { placeholder: String(field.placeholder).trim() } : {}),
            ...(Array.isArray(field.options) && field.options.length > 0
                ? { options: field.options }
                : {}),
        }));

        setSubmitting(true);
        try {
            const payload = {
                title: title.trim(),
                slug: slug.trim() || null,
                tagline: tagline.trim() || null,
                event_type: eventType.trim(),
                event_date: eventDate.trim(),
                event_time: eventTime.trim() || null,
                venue: venue.trim(),
                banner_url: bannerUrl.trim() || null,
                description: description.trim(),
                status,
                is_published: isPublished,
                registration_enabled: registrationEnabled,
                registration_start_at: startIso,
                registration_end_at: endIso,
                max_capacity: parsedCapacity,
                google_sheet_url: googleSheetUrl.trim() || null,
                custom_fields: sanitizedFields,
            };

            const endpoint = isEditMode
                ? `/api/events/admin/${initialEvent.id}`
                : '/api/events/admin';
            const method = isEditMode ? 'PUT' : 'POST';

            const data = await apiRequest(endpoint, {
                method,
                body: JSON.stringify(payload),
            });

            if (data.success) {
                if (onEventSaved) onEventSaved(data.event);
                if (!isEditMode && onEventCreated) onEventCreated(data.event);
                onClose();
            } else {
                setError(data.message || 'Failed to save event.');
            }
        } catch (err) {
            setError(err.message || 'Failed to save event. Make sure you are logged in as admin.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                className="admin-modal-card"
                data-lenis-prevent="true"
                onWheel={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="admin-modal-header">
                    <div>
                        <span className="kicker">
                            ADMIN CONTROLS / {isEditMode ? 'EDIT EVENT' : 'EVENT CREATOR'}
                        </span>
                        <h2>{isEditMode ? `Edit: ${initialEvent.title}` : 'Create Event'}</h2>
                    </div>
                    <button
                        type="button"
                        className="admin-modal-close"
                        onClick={onClose}
                        aria-label="Close modal"
                    >
                        ✕
                    </button>
                </div>

                <form
                    className="admin-modal-form"
                    onSubmit={handleSubmit}
                    data-lenis-prevent="true"
                    onWheel={(e) => e.stopPropagation()}
                >
                    {error && (
                        <div className="admin-form-alert error" role="alert">
                            <span>⚠ {error}</span>
                        </div>
                    )}

                    {/* 1. Basic Information */}
                    <div className="admin-form-section">
                        <h4 className="section-subtitle">1. Event Information</h4>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-title-input">Event Title *</label>
                                <input
                                    id="event-title-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. SWE Quest: Mock Technical Rounds"
                                    value={title}
                                    onChange={(e) => handleTitleChange(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-slug-input">URL Slug (e.g. /events/slug)</label>
                                <input
                                    id="event-slug-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="swe-quest-2026"
                                    value={slug}
                                    onChange={(e) => {
                                        setSlugEdited(true);
                                        setSlug(e.target.value);
                                    }}
                                />
                            </div>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-category-select">Category</label>
                                <select
                                    id="event-category-select"
                                    className="admin-input"
                                    value={eventType}
                                    onChange={(e) => setEventType(e.target.value)}
                                >
                                    <option value="Workshop">Workshop</option>
                                    <option value="Recruitment">Recruitment</option>
                                    <option value="Coding Challenge">Coding Challenge</option>
                                    <option value="Hackathon">Hackathon</option>
                                    <option value="Interview Preparation">Interview Preparation</option>
                                    <option value="Tech Talk">Tech Talk</option>
                                    <option value="Informal Event">Informal Event</option>
                                </select>
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-tagline-input">Tagline / Punchline</label>
                                <input
                                    id="event-tagline-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. Battle-test your algorithmic skills"
                                    value={tagline}
                                    onChange={(e) => setTagline(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-date-input">Event Date *</label>
                                <input
                                    id="event-date-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. 28 NOV 2026"
                                    value={eventDate}
                                    onChange={(e) => setEventDate(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-time-input">Event Time</label>
                                <input
                                    id="event-time-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. 5:00 PM – 8:00 PM IST"
                                    value={eventTime}
                                    onChange={(e) => setEventTime(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-venue-input">Location / Venue *</label>
                                <input
                                    id="event-venue-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. Room 214, BIT Mesra or CAT Lab"
                                    value={venue}
                                    onChange={(e) => setVenue(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-banner-input">Cover Image URL (optional)</label>
                                <input
                                    id="event-banner-input"
                                    type="text"
                                    className="admin-input"
                                    placeholder="https://... or /assets/..."
                                    value={bannerUrl}
                                    onChange={(e) => setBannerUrl(e.target.value)}
                                />
                            </div>
                        </div>

                        {bannerUrl.trim() && isValidUrlInput(bannerUrl) && (
                            <div className="admin-cover-preview">
                                <img
                                    src={bannerUrl.trim()}
                                    alt="Cover preview"
                                    onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                    }}
                                />
                            </div>
                        )}

                        <div className="form-field">
                            <label htmlFor="event-desc-input">
                                Full Event Description * (Displayed on the public Event Briefing Page)
                            </label>
                            <textarea
                                id="event-desc-input"
                                className="admin-textarea"
                                rows="5"
                                placeholder="Write the complete briefing, rules, prerequisites, schedule, and perks for this event..."
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    {/* 2. Visibility & Registration Window Controls */}
                    <div className="admin-form-section">
                        <div className="section-title-with-badge">
                            <h4 className="section-subtitle">2. Publishing & Registration Controls</h4>
                            <span className="badge-tag">INDEPENDENT CONTROLS</span>
                        </div>
                        <p className="section-desc">
                            Publishing visibility and participant registration are controlled separately. You can keep an event publicly visible while registration is closed.
                        </p>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-status-select">Lifecycle Status</label>
                                <select
                                    id="event-status-select"
                                    className="admin-input"
                                    value={status}
                                    onChange={(e) => handleStatusChange(e.target.value)}
                                >
                                    <option value="draft">Draft</option>
                                    <option value="published">Published</option>
                                    <option value="completed">Completed</option>
                                    <option value="cancelled">Cancelled</option>
                                </select>
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-capacity-input">
                                    Optional Registration Capacity
                                </label>
                                <input
                                    id="event-capacity-input"
                                    type="number"
                                    min="1"
                                    max="100000"
                                    className="admin-input"
                                    placeholder="Leave blank for unlimited"
                                    value={maxCapacity}
                                    onChange={(e) => setMaxCapacity(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="admin-toggle-grid">
                            <label className="admin-switch-card">
                                <input
                                    type="checkbox"
                                    checked={isPublished}
                                    onChange={(e) => handlePublishedToggle(e.target.checked)}
                                />
                                <div>
                                    <strong>Publish Event Publicly</strong>
                                    <span>Visible on /events and /events/slug</span>
                                </div>
                            </label>

                            <label className="admin-switch-card">
                                <input
                                    type="checkbox"
                                    checked={registrationEnabled}
                                    onChange={(e) => setRegistrationEnabled(e.target.checked)}
                                />
                                <div>
                                    <strong>Open Registrations</strong>
                                    <span>Accept submissions when Published</span>
                                </div>
                            </label>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="event-reg-start">
                                    Registration Start Date (optional)
                                </label>
                                <input
                                    id="event-reg-start"
                                    type="datetime-local"
                                    className="admin-input"
                                    value={regStartAt}
                                    onChange={(e) => setRegStartAt(e.target.value)}
                                />
                            </div>

                            <div className="form-field">
                                <label htmlFor="event-reg-end">
                                    Registration End Date (optional)
                                </label>
                                <input
                                    id="event-reg-end"
                                    type="datetime-local"
                                    className="admin-input"
                                    value={regEndAt}
                                    onChange={(e) => setRegEndAt(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="form-field">
                            <label htmlFor="event-sheet-input">Google Sheet Reference URL (optional)</label>
                            <input
                                id="event-sheet-input"
                                type="url"
                                className="admin-input"
                                placeholder="https://docs.google.com/spreadsheets/d/..."
                                value={googleSheetUrl}
                                onChange={(e) => setGoogleSheetUrl(e.target.value)}
                            />
                        </div>
                    </div>

                    {/* 3. Dynamic Registration Form Schema */}
                    <div className="admin-form-section">
                        <div className="section-title-with-badge">
                            <h4 className="section-subtitle">3. Registration Form Fields</h4>
                            <span className="badge-tag">{customFields.length} FIELDS</span>
                        </div>
                        <p className="section-desc">
                            Customize the registration fields collected for this event when registration is open.
                        </p>

                        <div className="custom-fields-list">
                            {customFields.map((field, idx) => (
                                <div className="custom-field-row" key={field.id || idx}>
                                    <div className="field-drag-num">0{idx + 1}</div>
                                    <div className="field-inputs-row">
                                        <input
                                            type="text"
                                            className="admin-input field-label-input"
                                            placeholder="Field Label (e.g. Codeforces Handle)"
                                            value={field.label || ''}
                                            onChange={(e) => handleFieldChange(idx, 'label', e.target.value)}
                                            required
                                        />
                                        <select
                                            className="admin-input field-type-select"
                                            value={field.type || 'text'}
                                            onChange={(e) => handleFieldChange(idx, 'type', e.target.value)}
                                        >
                                            <option value="text">Text</option>
                                            <option value="email">Email</option>
                                            <option value="tel">Phone</option>
                                            <option value="number">Number</option>
                                            <option value="textarea">Long Answer</option>
                                        </select>
                                        <label className="field-required-checkbox">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(field.required)}
                                                onChange={(e) => handleFieldChange(idx, 'required', e.target.checked)}
                                            />
                                            <span>Required</span>
                                        </label>
                                    </div>
                                    <button
                                        type="button"
                                        className="field-remove-btn"
                                        onClick={() => handleRemoveField(idx)}
                                        title="Remove field"
                                    >
                                        ✕
                                    </button>
                                </div>
                            ))}
                        </div>

                        <button
                            type="button"
                            className="add-custom-field-btn"
                            onClick={handleAddField}
                        >
                            + Add Registration Field
                        </button>
                    </div>

                    {/* Footer Actions */}
                    <div className="admin-modal-footer">
                        <button
                            type="button"
                            className="btn-cancel"
                            onClick={onClose}
                            disabled={submitting}
                        >
                            Cancel
                        </button>
                        <button type="submit" className="btn-publish" disabled={submitting}>
                            {submitting ? (
                                <>
                                    <span className="btn-spinner" />
                                    <span>{isEditMode ? 'Saving Changes...' : 'Creating Event...'}</span>
                                </>
                            ) : (
                                <span>{isEditMode ? 'Save Event Changes' : 'Create Event'}</span>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
