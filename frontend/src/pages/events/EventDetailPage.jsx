import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import { apiRequest } from '../../lib/api';
import { navigateTo } from '../../lib/navigation';
import './styles/event-detail.css';

export default function EventDetailPage({ slug }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [event, setEvent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);


    useEffect(() => {
        let isMounted = true;
        async function fetchEvent() {
            try {
                setLoading(true);
                const data = await apiRequest(`/api/events/view/${slug}`);
                if (isMounted && data.success && data.event) {
                    setEvent(data.event);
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
                                        <span className="status-dot-live" /> LIVE EVENT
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

                        </div>
                    </div>
                )}
            </main>

            <Footer />
        </div>
    );
}
