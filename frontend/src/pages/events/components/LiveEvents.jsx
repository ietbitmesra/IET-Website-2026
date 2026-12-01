import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';
import { navigateTo } from '../../../lib/navigation';

function getPublicStatusMeta(event) {
    if (event.status === 'cancelled') {
        return { label: 'CANCELLED', variant: 'cancelled' };
    }
    if (event.status === 'completed') {
        return { label: 'COMPLETED', variant: 'completed' };
    }
    if (event.registration_availability?.isOpen) {
        return { label: 'REGISTRATION OPEN', variant: 'open' };
    }
    if (event.registration_availability?.state === 'full') {
        return { label: 'CAPACITY FULL', variant: 'closed' };
    }
    if (event.registration_availability?.state === 'scheduled') {
        return { label: 'OPENS SOON', variant: 'closed' };
    }
    return { label: 'REGISTRATION CLOSED', variant: 'closed' };
}

export default function LiveEvents({ onOpenCreateModal }) {
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [admin, setAdmin] = useState(null);

    useEffect(() => {
        let isMounted = true;

        async function fetchEvents() {
            try {
                const data = await apiRequest('/api/events');
                if (isMounted && data.success) {
                    setEvents(data.events || []);
                }
            } catch (err) {
                if (isMounted) setError(err.message);
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        async function checkAdmin() {
            try {
                const data = await apiRequest('/api/auth/me');
                if (isMounted && data.success && data.admin) {
                    setAdmin(data.admin);
                }
            } catch {
                if (isMounted) setAdmin(null);
            }
        }

        fetchEvents();
        checkAdmin();

        const handleAuthChange = (e) => {
            if (e?.detail !== undefined) {
                setAdmin(e.detail);
            } else {
                checkAdmin();
            }
        };

        window.addEventListener('iet-auth-change', handleAuthChange);
        return () => {
            isMounted = false;
            window.removeEventListener('iet-auth-change', handleAuthChange);
        };
    }, []);

    const handleCardClick = (slug) => {
        navigateTo(`/events/${slug}`);
    };

    return (
        <section className="live-events-section reveal-on-scroll" id="live-events">
            <div className="live-events-head">
                <div className="live-events-title-wrap">
                    <div className="live-badge-row">
                        <span className="live-indicator-dot" aria-hidden="true" />
                        <span className="kicker">CURRENT & UPCOMING / PUBLISHED EVENTS</span>
                    </div>
                    <h2>
                        Live
                        <br />
                        <em>events.</em>
                    </h2>
                </div>

                {admin && (
                    <div className="live-events-admin-actions">
                        <button
                            type="button"
                            className="live-admin-create-btn"
                            onClick={() => {
                                if (onOpenCreateModal) {
                                    onOpenCreateModal();
                                } else {
                                    navigateTo('/login');
                                }
                            }}
                        >
                            <span className="plus-icon">+</span> Create Event
                        </button>
                    </div>
                )}
            </div>

            {loading ? (
                <div className="live-events-loading">
                    <div className="btn-spinner" style={{ width: 28, height: 28, borderColor: '#a78bfa', borderTopColor: 'transparent' }} />
                    <p>Loading live events...</p>
                </div>
            ) : error ? (
                <div className="live-events-empty">
                    <p className="empty-sub">Failed to load live events. Backend service might be connecting.</p>
                </div>
            ) : events.length === 0 ? (
                <div className="live-events-empty">
                    <div className="empty-radar-icon">
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="12" cy="12" r="10" strokeOpacity="0.3" />
                            <circle cx="12" cy="12" r="6" strokeOpacity="0.6" />
                            <circle cx="12" cy="12" r="2" />
                            <line x1="12" y1="2" x2="12" y2="12" strokeDasharray="2 2" />
                        </svg>
                    </div>
                    <h3>No Published Events Currently Active</h3>
                    <p className="empty-sub">
                        New coding competitions, workshops, and hackathons are being scheduled by the IET team.
                        Check back soon!
                    </p>
                    {admin && (
                        <button
                            type="button"
                            className="button primary"
                            style={{ marginTop: '1rem' }}
                            onClick={() => (onOpenCreateModal ? onOpenCreateModal() : navigateTo('/login'))}
                        >
                            + Post New Event as Admin
                        </button>
                    )}
                </div>
            ) : (
                <div className="live-events-grid">
                    {events.map((event) => {
                        const statusMeta = getPublicStatusMeta(event);
                        const isRegOpen = Boolean(event.registration_availability?.isOpen);

                        return (
                            <article
                                key={event.id}
                                className="live-event-card interactive-card"
                                onClick={() => handleCardClick(event.slug)}
                                role="button"
                                tabIndex={0}
                                aria-label={`View details for ${event.title}`}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleCardClick(event.slug);
                                    }
                                }}
                            >
                                <div className="live-card-glow" aria-hidden="true" />

                                <div className="live-card-meta-top">
                                    <span className="live-type-pill">{event.event_type || 'Event'}</span>
                                    <span className={`live-status-pill is-${statusMeta.variant}`}>
                                        <span className="live-pulse-dot" /> {statusMeta.label}
                                    </span>
                                </div>

                                <div className="live-card-content">
                                    <h3 className="live-card-title">{event.title}</h3>
                                    {event.tagline && <p className="live-card-tagline">{event.tagline}</p>}
                                    <p className="live-card-desc">
                                        {event.description?.length > 140
                                            ? `${event.description.slice(0, 140)}...`
                                            : event.description}
                                    </p>
                                </div>

                                <div className="live-card-details">
                                    <div className="live-detail-item">
                                        <span className="live-detail-label">WHEN</span>
                                        <span className="live-detail-val">
                                            {event.event_date}
                                            {event.event_time ? ` · ${event.event_time}` : ''}
                                        </span>
                                    </div>
                                    <div className="live-detail-item">
                                        <span className="live-detail-label">WHERE</span>
                                        <span className="live-detail-val">{event.venue || 'BIT Mesra'}</span>
                                    </div>
                                </div>

                                <div className="live-card-footer">
                                    <span className="live-attendee-count">
                                        {event.registration_count ?? 0}
                                        {event.max_capacity ? ` / ${event.max_capacity}` : ''} registered
                                    </span>

                                    <span className="live-action-link">
                                        {isRegOpen ? 'View Brief & Register' : 'View Brief'}{' '}
                                        <span className="arrow-icon">↗</span>
                                    </span>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
