import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';

export default function AdminEventModal({ isOpen, onClose, onEventCreated }) {
    const [title, setTitle] = useState('');
    const [slug, setSlug] = useState('');
    const [tagline, setTagline] = useState('');
    const [eventType, setEventType] = useState('Workshop');
    const [eventDate, setEventDate] = useState('');
    const [venue, setVenue] = useState('R&D Building Room 214');
    const [bannerUrl, setBannerUrl] = useState('');
    const [description, setDescription] = useState('');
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
        // Auto-suggest slug if not manually set
        if (!slug || slug === title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')) {
            setSlug(val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''));
        }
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
                        <h4 className="section-subtitle">Event Information</h4>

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
                                <span>🚀 Publish Event</span>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
