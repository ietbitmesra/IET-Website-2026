import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';

const DEFAULT_FIELDS = [
    { id: 'name', label: 'Full Name', type: 'text', required: true, placeholder: 'e.g. Rahul Verma' },
    { id: 'email', label: 'College Email', type: 'email', required: true, placeholder: 'btechxxxxxx.2x@bitmesra.ac.in' },
    { id: 'roll_no', label: 'Roll Number', type: 'text', required: true, placeholder: 'BTECH/10xxx/24' },
    { id: 'phone', label: 'Phone Number', type: 'tel', required: true, placeholder: '+91 9876543210' },
    { id: 'branch', label: 'Branch / Batch', type: 'text', required: false, placeholder: 'CSE 2028' },
];

export default function AdminEventModal({ isOpen, onClose, onEventCreated }) {
    const [title, setTitle] = useState('');
    const [slug, setSlug] = useState('');
    const [tagline, setTagline] = useState('');
    const [eventType, setEventType] = useState('Workshop');
    const [eventDate, setEventDate] = useState('');
    const [venue, setVenue] = useState('R&D Building Room 214');
    const [bannerUrl, setBannerUrl] = useState('');
    const [description, setDescription] = useState('');
    const [googleSheetUrl, setGoogleSheetUrl] = useState('');
    const [customFields, setCustomFields] = useState(DEFAULT_FIELDS);

    // Helpers
    const [showAppsScriptHelp, setShowAppsScriptHelp] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!isOpen) return undefined;

        const previousOverflow = document.body.style.overflow;
        const previousPaddingRight = document.body.style.paddingRight;
        const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
        if (scrollbarWidth > 0) {
            document.body.style.paddingRight = `${scrollbarWidth}px`;
        }
        document.body.style.overflow = 'hidden';

        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow;
            document.body.style.paddingRight = previousPaddingRight;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const handleTitleChange = (val) => {
        setTitle(val);
        // Auto-suggest slug if not manually set
        if (!slug || slug === title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')) {
            setSlug(val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''));
        }
    };

    const handleAddField = () => {
        const id = `field_${Date.now()}`;
        setCustomFields([
            ...customFields,
            { id, label: 'Custom Question', type: 'text', required: false, placeholder: 'Enter answer' },
        ]);
    };

    const handleRemoveField = (idx) => {
        setCustomFields(customFields.filter((_, i) => i !== idx));
    };

    const handleFieldChange = (idx, key, val) => {
        const updated = [...customFields];
        updated[idx][key] = val;
        if (key === 'label' && (!updated[idx].id || updated[idx].id.startsWith('field_'))) {
            updated[idx].id = val.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '') || updated[idx].id;
        }
        setCustomFields(updated);
    };

    const handleCopyScript = () => {
        const scriptCode = `function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    var data = JSON.parse(e.postData.contents);
    if (sheet.getLastRow() === 0) {
      var headers = Object.keys(data);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    }
    var row = [];
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    for (var i = 0; i < headers.length; i++) {
      row.push(data[headers[i]] !== undefined ? data[headers[i]] : "");
    }
    sheet.appendRow(row);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.message })).setMimeType(ContentService.MimeType.JSON);
  }
}`;
        navigator.clipboard.writeText(scriptCode);
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2500);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (!title.trim()) {
            setError('Please enter an event title.');
            return;
        }

        if (!eventDate.trim()) {
            setError('Please specify the event date & time.');
            return;
        }

        if (!description.trim()) {
            setError('Please provide the event description briefing.');
            return;
        }

        setSubmitting(true);
        try {
            const payload = {
                title: title.trim(),
                slug: slug.trim(),
                tagline: tagline.trim(),
                event_type: eventType.trim(),
                event_date: eventDate.trim(),
                venue: venue.trim(),
                banner_url: bannerUrl.trim() || null,
                description: description.trim(),
                google_sheet_url: googleSheetUrl.trim() || null,
                custom_fields: customFields,
                status: 'live',
            };

            const data = await apiRequest('/api/events/admin', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            if (data.success) {
                if (onEventCreated) onEventCreated(data.event);
                onClose();
            } else {
                setError(data.message || 'Failed to create event.');
            }
        } catch (err) {
            setError(err.message || 'Failed to create event. Make sure you are logged in as admin.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            data-lenis-prevent="true"
            onWheel={(e) => e.stopPropagation()}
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
                        <span className="kicker">ADMIN CONTROLS / EVENT CREATOR</span>
                        <h2>Publish New Live Event</h2>
                    </div>
                    <button type="button" className="admin-modal-close" onClick={onClose} aria-label="Close modal">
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

                    {/* Basic Info */}
                    <div className="admin-form-section">
                        <h4 className="section-subtitle">1. Basic Information</h4>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label>Event Title *</label>
                                <input
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. SWE Quest: Mock Technical Rounds"
                                    value={title}
                                    onChange={(e) => handleTitleChange(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-field">
                                <label>URL Slug (e.g. /events/slug)</label>
                                <input
                                    type="text"
                                    className="admin-input"
                                    placeholder="swe-quest-2026"
                                    value={slug}
                                    onChange={(e) => setSlug(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label>Event Category</label>
                                <select
                                    className="admin-input"
                                    value={eventType}
                                    onChange={(e) => setEventType(e.target.value)}
                                >
                                    <option value="Workshop">Workshop</option>
                                    <option value="Coding Challenge">Coding Challenge</option>
                                    <option value="Hackathon">Hackathon</option>
                                    <option value="Interview Preparation">Interview Preparation</option>
                                    <option value="Tech Talk">Tech Talk</option>
                                    <option value="Informal Event">Informal Event</option>
                                </select>
                            </div>

                            <div className="form-field">
                                <label>Tagline / Punchline</label>
                                <input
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
                                <label>Date & Time *</label>
                                <input
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. 28 NOV 2026 · 5:00 PM"
                                    value={eventDate}
                                    onChange={(e) => setEventDate(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-field">
                                <label>Venue / Location *</label>
                                <input
                                    type="text"
                                    className="admin-input"
                                    placeholder="e.g. Room 214, BIT Mesra or CAT Lab"
                                    value={venue}
                                    onChange={(e) => setVenue(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-field">
                            <label>Banner Image URL (optional)</label>
                            <input
                                type="url"
                                className="admin-input"
                                placeholder="https://... poster image link"
                                value={bannerUrl}
                                onChange={(e) => setBannerUrl(e.target.value)}
                            />
                        </div>

                        <div className="form-field">
                            <label>Full Event Description * (This creates the dedicated Event Description Page)</label>
                            <textarea
                                className="admin-textarea"
                                rows="5"
                                placeholder="Write the complete briefing, rules, prerequisites, schedule, and perks for this event..."
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    {/* Google Spreadsheet Integration */}
                    <div className="admin-form-section">
                        <div className="section-title-with-badge">
                            <h4 className="section-subtitle">2. Google Spreadsheet Link</h4>
                            <span className="badge-tag">AUTO-SYNC & EXPORT</span>
                        </div>
                        <p className="section-desc">
                            Link your Google Sheet to receive live event registrations. You can provide your Google Sheet URL
                            or a deployed Google Apps Script Web App URL for real-time automatic row appending.
                        </p>

                        <div className="form-field">
                            <label>Google Sheet URL / Apps Script Web App</label>
                            <input
                                type="text"
                                className="admin-input"
                                placeholder="https://docs.google.com/spreadsheets/d/... or Apps Script URL"
                                value={googleSheetUrl}
                                onChange={(e) => setGoogleSheetUrl(e.target.value)}
                            />
                        </div>

                        <div className="sheet-help-toggle">
                            <button
                                type="button"
                                className="sheet-help-btn"
                                onClick={() => setShowAppsScriptHelp(!showAppsScriptHelp)}
                            >
                                {showAppsScriptHelp ? '▼ Hide Apps Script Quick Setup' : '▶ How to enable real-time Google Sheet sync in 30 seconds?'}
                            </button>

                            {showAppsScriptHelp && (
                                <div className="sheet-help-box">
                                    <p>
                                        <strong>1.</strong> Open your Google Sheet → Click <code>Extensions → Apps Script</code>.<br />
                                        <strong>2.</strong> Paste the snippet below and click Save.<br />
                                        <strong>3.</strong> Click <code>Deploy → New deployment → Web app</code>.<br />
                                        <strong>4.</strong> Set <em>&quot;Execute as: Me&quot;</em> and <em>&quot;Who has access: Anyone&quot;</em>.<br />
                                        <strong>5.</strong> Paste the generated Web App URL into the field above!
                                    </p>
                                    <div className="code-copy-row">
                                        <button
                                            type="button"
                                            className="copy-code-btn"
                                            onClick={handleCopyScript}
                                        >
                                            {copySuccess ? '✓ Copied to Clipboard!' : '📋 Copy Apps Script Code'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Dynamic Registration Fields */}
                    <div className="admin-form-section">
                        <div className="section-title-with-badge">
                            <h4 className="section-subtitle">3. Registration Form Fields</h4>
                            <span className="badge-tag">{customFields.length} FIELDS</span>
                        </div>
                        <p className="section-desc">
                            Customize exactly what data you want to collect from participants during registration.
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
                                            value={field.label}
                                            onChange={(e) => handleFieldChange(idx, 'label', e.target.value)}
                                            required
                                        />
                                        <select
                                            className="admin-input field-type-select"
                                            value={field.type}
                                            onChange={(e) => handleFieldChange(idx, 'type', e.target.value)}
                                        >
                                            <option value="text">Text</option>
                                            <option value="email">Email</option>
                                            <option value="tel">Phone / WhatsApp</option>
                                            <option value="number">Number</option>
                                            <option value="textarea">Long Answer</option>
                                        </select>
                                        <label className="field-required-checkbox">
                                            <input
                                                type="checkbox"
                                                checked={field.required}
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
                            + Add Registration Question / Field
                        </button>
                    </div>

                    {/* Footer Actions */}
                    <div className="admin-modal-footer">
                        <button type="button" className="btn-cancel" onClick={onClose} disabled={submitting}>
                            Cancel
                        </button>
                        <button type="submit" className="btn-publish" disabled={submitting}>
                            {submitting ? (
                                <>
                                    <span className="btn-spinner" />
                                    <span>Publishing Event...</span>
                                </>
                            ) : (
                                <span>🚀 Publish Event & Open Registrations</span>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
