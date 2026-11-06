import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import Arrow from '../../components/Arrow';
import { apiRequest } from '../../lib/api';
import { navigateTo } from '../../lib/navigation';
import './styles/event-detail.css';

export default function EventDetailPage({ slug }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [event, setEvent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Form state: dynamic object keyed by field.id
    const [formData, setFormData] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState('');
    const [registrationSuccess, setRegistrationSuccess] = useState(null);

    useEffect(() => {
        let isMounted = true;
        async function fetchEvent() {
            try {
                setLoading(true);
                const data = await apiRequest(`/api/events/view/${slug}`);
                if (isMounted && data.success && data.event) {
                    setEvent(data.event);
                    // Initialize empty formData based on custom_fields
                    const initial = {};
                    if (Array.isArray(data.event.custom_fields)) {
                        data.event.custom_fields.forEach((f) => {
                            initial[f.id] = '';
                        });
                    }
                    setFormData(initial);
                }
            } catch (err) {
                if (isMounted) setError(err.message || 'Failed to load event details.');
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        fetchEvent();
        return () => {
            isMounted = false;
        };
    }, [slug]);

    const handleInputChange = (fieldId, value) => {
        setFormData((prev) => ({
            ...prev,
            [fieldId]: value,
        }));
    };

    const handleSubmitRegistration = async (e) => {
        e.preventDefault();
        setFormError('');

        // Validate required fields
        if (event?.custom_fields) {
            for (const field of event.custom_fields) {
                const val = formData[field.id];
                if (field.required && (!val || String(val).trim() === '')) {
                    setFormError(`Please provide your ${field.label || field.id}.`);
                    return;
                }
            }
        }

        setSubmitting(true);
        try {
            const res = await apiRequest(`/api/events/register/${event.id}`, {
                method: 'POST',
                body: JSON.stringify({ data: formData }),
            });

            if (res.success) {
                setRegistrationSuccess({
                    id: res.registrationId,
                    message: res.message || 'Registration successfully confirmed!',
                    sheetSync: res.sheetSync,
                });
            } else {
                setFormError(res.message || 'Failed to submit registration. Please try again.');
            }
        } catch (err) {
            setFormError(err.message || 'Something went wrong while submitting. Please check your connection.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="event-detail-page-wrapper">
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/events" />

            <main className="event-detail-main container">
                {/* Back navigation */}
                <div className="event-detail-back-bar">
                    <button
                        type="button"
                        className="event-back-btn"
                        onClick={() => navigateTo('/events')}
                    >
                        <span className="back-arrow">←</span> All Events
                    </button>
                    <span className="event-detail-breadcrumbs">
                        / EVENTS / <em>{slug}</em>
                    </span>
                </div>

                {loading ? (
                    <div className="event-detail-loading-state">
                        <div className="btn-spinner" style={{ width: 36, height: 36, borderColor: '#a78bfa', borderTopColor: 'transparent' }} />
                        <p>Loading event dossier...</p>
                    </div>
                ) : error || !event ? (
                    <div className="event-detail-error-card">
                        <h2>Event Not Found</h2>
                        <p>{error || "The event you are looking for doesn't exist or may have concluded."}</p>
                        <button
                            type="button"
                            className="button primary"
                            style={{ marginTop: '1rem' }}
                            onClick={() => navigateTo('/events')}
                        >
                            Return to Events Directory
                        </button>
                    </div>
                ) : (
                    <div className="event-detail-layout">
                        {/* Event Hero Info */}
                        <section className="event-detail-hero">
                            <div className="event-detail-meta-pill-row">
                                <span className="event-meta-pill type-pill">{event.event_type}</span>
                                {event.status === 'live' && (
                                    <span className="event-meta-pill status-pill">
                                        <span className="status-dot-live" /> REGISTRATIONS OPEN
                                    </span>
                                )}
                            </div>

                            <h1 className="event-detail-title">{event.title}</h1>

                            {event.tagline && (
                                <p className="event-detail-tagline">{event.tagline}</p>
                            )}

                            {/* Key Stats Bar */}
                            <div className="event-detail-stats-bar">
                                <div className="detail-stat-box">
                                    <span className="stat-label">DATE & TIME</span>
                                    <strong className="stat-value">{event.event_date}</strong>
                                </div>
                                <div className="detail-stat-divider" />
                                <div className="detail-stat-box">
                                    <span className="stat-label">VENUE</span>
                                    <strong className="stat-value">{event.venue || 'BIT Mesra'}</strong>
                                </div>
                                <div className="detail-stat-divider" />
                                <div className="detail-stat-box">
                                    <span className="stat-label">CURRENT ATTENDEES</span>
                                    <strong className="stat-value highlight">{event.registration_count || 0} registered</strong>
                                </div>
                            </div>
                        </section>

                        {/* Optional Event Banner */}
                        {event.banner_url && (
                            <div className="event-detail-banner-wrap">
                                <img
                                    src={event.banner_url}
                                    alt={`${event.title} banner poster`}
                                    className="event-detail-banner-img"
                                    onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                    }}
                                />
                            </div>
                        )}

                        <div className="event-detail-columns">
                            {/* Left Column: Full Description */}
                            <div className="event-detail-content-col">
                                <div className="event-desc-card">
                                    <div className="desc-card-header">
                                        <span className="kicker">OVERVIEW & BRIEFING</span>
                                        <h2>About the Event</h2>
                                    </div>
                                    <div className="event-desc-text">
                                        {event.description
                                            .split('\n')
                                            .filter(Boolean)
                                            .map((paragraph, idx) => (
                                                <p key={idx}>{paragraph}</p>
                                            ))}
                                    </div>
                                </div>
                            </div>

                            {/* Right Column: Dynamic Registration Form */}
                            <div className="event-detail-register-col" id="register">
                                <div className="event-register-card">
                                    <div className="register-card-header">
                                        <span className="kicker">SECURE YOUR SEAT</span>
                                        <h3>Event Registration</h3>
                                        <p>Direct entry pass generated upon submission.</p>
                                    </div>

                                    {registrationSuccess ? (
                                        <div className="registration-success-box">
                                            <div className="success-badge-icon">✓</div>
                                            <h4>Registration Confirmed!</h4>
                                            <p>{registrationSuccess.message}</p>
                                            <div className="reg-id-badge">
                                                <span>Pass Reference:</span>
                                                <strong>#REG-{registrationSuccess.id}</strong>
                                            </div>
                                            <p className="success-sub">
                                                Your submission has been safely recorded and synced to the event database.
                                            </p>
                                            <button
                                                type="button"
                                                className="register-reset-btn"
                                                onClick={() => {
                                                    setRegistrationSuccess(null);
                                                    const resetObj = {};
                                                    if (Array.isArray(event.custom_fields)) {
                                                        event.custom_fields.forEach((f) => (resetObj[f.id] = ''));
                                                    }
                                                    setFormData(resetObj);
                                                }}
                                            >
                                                Register Another Attendee
                                            </button>
                                        </div>
                                    ) : (
                                        <form className="event-dynamic-form" onSubmit={handleSubmitRegistration}>
                                            {formError && (
                                                <div className="form-alert-error" role="alert">
                                                    <span>⚠ {formError}</span>
                                                </div>
                                            )}

                                            {Array.isArray(event.custom_fields) && event.custom_fields.length > 0 ? (
                                                event.custom_fields.map((field) => (
                                                    <div className="form-field-group" key={field.id}>
                                                        <label htmlFor={`field-${field.id}`} className="field-label">
                                                            <span>{field.label}</span>
                                                            {field.required ? (
                                                                <span className="field-required">*</span>
                                                            ) : (
                                                                <span className="field-optional">optional</span>
                                                            )}
                                                        </label>

                                                        {field.type === 'textarea' ? (
                                                            <textarea
                                                                id={`field-${field.id}`}
                                                                className="field-textarea"
                                                                rows="3"
                                                                placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
                                                                value={formData[field.id] || ''}
                                                                onChange={(e) => handleInputChange(field.id, e.target.value)}
                                                                required={field.required}
                                                                disabled={submitting}
                                                            />
                                                        ) : field.type === 'select' && Array.isArray(field.options) ? (
                                                            <select
                                                                id={`field-${field.id}`}
                                                                className="field-select"
                                                                value={formData[field.id] || ''}
                                                                onChange={(e) => handleInputChange(field.id, e.target.value)}
                                                                required={field.required}
                                                                disabled={submitting}
                                                            >
                                                                <option value="">Select option...</option>
                                                                {field.options.map((opt) => (
                                                                    <option key={opt} value={opt}>
                                                                        {opt}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <input
                                                                id={`field-${field.id}`}
                                                                type={field.type || 'text'}
                                                                className="field-input"
                                                                placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
                                                                value={formData[field.id] || ''}
                                                                onChange={(e) => handleInputChange(field.id, e.target.value)}
                                                                required={field.required}
                                                                disabled={submitting}
                                                            />
                                                        )}
                                                    </div>
                                                ))
                                            ) : (
                                                <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
                                                    No registration fields required. Click below to submit.
                                                </p>
                                            )}

                                            <button
                                                type="submit"
                                                className="event-register-submit-btn"
                                                disabled={submitting}
                                            >
                                                {submitting ? (
                                                    <>
                                                        <span className="btn-spinner" />
                                                        <span>Confirming Registration...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span>Confirm & Register</span>
                                                        <Arrow />
                                                    </>
                                                )}
                                            </button>

                                            <div className="form-security-note">
                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                </svg>
                                                <span>Verified registration portal for IET BIT Mesra</span>
                                            </div>
                                        </form>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </main>

            <Footer />
        </div>
    );
}
