import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';
import { navigateTo } from '../../../lib/navigation';
import AdminEventModal from './AdminEventModal';
import AdminRegistrationsModal from './AdminRegistrationsModal';

export default function AdminDashboard({ admin }) {
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [selectedEventForRegs, setSelectedEventForRegs] = useState(null);
    const [deletingId, setDeletingId] = useState(null);

    const fetchAdminEvents = async () => {
        try {
            setLoading(true);
            const data = await apiRequest('/api/events/admin/all');
            if (data.success) {
                setEvents(data.events || []);
            }
        } catch (err) {
            setError(err.message || 'Failed to load events.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        let isMounted = true;
        async function loadInitial() {
            try {
                const data = await apiRequest('/api/events/admin/all');
                if (isMounted && data.success) {
                    setEvents(data.events || []);
                }
            } catch (err) {
                if (isMounted) setError(err.message || 'Failed to load events.');
            } finally {
                if (isMounted) setLoading(false);
            }
        }
        loadInitial();
        return () => {
            isMounted = false;
        };
    }, []);

    const handleDeleteEvent = async (e, eventId, eventTitle) => {
        e.stopPropagation();
        if (!window.confirm(`Are you sure you want to permanently delete event "${eventTitle}"?`)) {
            return;
        }

        setDeletingId(eventId);
        try {
            await apiRequest(`/api/events/admin/${eventId}`, {
                method: 'DELETE',
            });
            setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
        } catch (err) {
            alert(err.message || 'Failed to delete event.');
        } finally {
            setDeletingId(null);
        }
    };

    const totalRegistrations = events.reduce((sum, e) => sum + (parseInt(e.registration_count, 10) || 0), 0);

    return (
        <div className="admin-portal-dashboard">
            {/* Header section */}
            <div className="admin-portal-header">
                <div className="admin-header-left">
                    <span className="kicker">IET BIT MESRA / ADMIN COMMAND</span>
                    <h1 className="admin-welcome-heading">
                        Welcome, <em>{admin?.name?.split(' ')[0] || 'Admin'}</em>
                    </h1>
                    <p className="admin-subtext">
                        Logged in as <code>{admin?.email}</code>. Manage live events, registration schemas, and linked Google Spreadsheets.
                    </p>
                </div>

                <div className="admin-header-actions">
                    <button
                        type="button"
                        className="btn-create-event"
                        onClick={() => setIsCreateOpen(true)}
                    >
                        <span className="btn-icon">+</span> Create New Event
                    </button>
                    <button
                        type="button"
                        className="btn-view-site"
                        onClick={() => navigateTo('/events')}
                    >
                        View /events Page ↗
                    </button>
                </div>
            </div>

            {/* Metrics cards */}
            <div className="admin-metrics-grid">
                <div className="metric-card">
                    <span className="metric-label">ACTIVE / POSTED EVENTS</span>
                    <strong className="metric-val">{events.length}</strong>
                </div>
                <div className="metric-card">
                    <span className="metric-label">TOTAL PARTICIPANT REGISTRATIONS</span>
                    <strong className="metric-val highlight">{totalRegistrations}</strong>
                </div>
                <div className="metric-card">
                    <span className="metric-label">SPREADSHEET INTEGRATION</span>
                    <span className="metric-val status-active">● Active & Ready</span>
                </div>
            </div>

            {/* Event Management Table / Grid */}
            <div className="admin-events-list-section">
                <div className="admin-section-head">
                    <div>
                        <span className="kicker">EVENT DIRECTORY</span>
                        <h3>Manage Live Events</h3>
                    </div>
                    <button
                        type="button"
                        className="refresh-btn"
                        onClick={fetchAdminEvents}
                        title="Refresh event list"
                    >
                        ↻ Refresh
                    </button>
                </div>

                {loading ? (
                    <div className="admin-events-loading">
                        <div className="btn-spinner" style={{ width: 28, height: 28, borderColor: '#a78bfa', borderTopColor: 'transparent' }} />
                        <p>Loading events from database...</p>
                    </div>
                ) : error ? (
                    <div className="admin-form-alert error">{error}</div>
                ) : events.length === 0 ? (
                    <div className="admin-events-empty-state">
                        <h4>No Events Created Yet</h4>
                        <p>
                            Get started by creating your first event. You can configure custom registration fields,
                            link your Google Sheet, and the event will instantly appear on the <code>/events</code> page!
                        </p>
                        <button
                            type="button"
                            className="btn-create-event"
                            style={{ margin: '1.25rem auto 0' }}
                            onClick={() => setIsCreateOpen(true)}
                        >
                            + Create First Event
                        </button>
                    </div>
                ) : (
                    <div className="admin-events-cards">
                        {events.map((ev) => (
                            <div className="admin-event-row-card" key={ev.id}>
                                <div className="event-info-col">
                                    <div className="event-type-badge-row">
                                        <span className="badge-type">{ev.event_type}</span>
                                        <span className="badge-status-live">
                                            <span className="dot" /> {ev.status?.toUpperCase() || 'LIVE'}
                                        </span>
                                    </div>
                                    <h4 className="event-row-title">{ev.title}</h4>
                                    <div className="event-meta-line">
                                        <span>📅 {ev.event_date}</span>
                                        <span>📍 {ev.venue || 'BIT Mesra'}</span>
                                        <span>🔗 /events/{ev.slug}</span>
                                    </div>
                                    {ev.google_sheet_url && (
                                        <div className="event-sheet-link-preview">
                                            <span>📊 Linked Sheet:</span>
                                            <a href={ev.google_sheet_url} target="_blank" rel="noopener noreferrer">
                                                {ev.google_sheet_url.length > 50 ? `${ev.google_sheet_url.slice(0, 50)}...` : ev.google_sheet_url}
                                            </a>
                                        </div>
                                    )}
                                </div>

                                <div className="event-stats-actions-col">
                                    <button
                                        type="button"
                                        className="attendees-badge-btn"
                                        onClick={() => setSelectedEventForRegs(ev)}
                                        title="View attendees and export CSV"
                                    >
                                        <span className="count">{ev.registration_count || 0}</span>
                                        <span className="label">Registered Attendees ↗</span>
                                    </button>

                                    <div className="event-actions-group">
                                        <button
                                            type="button"
                                            className="action-btn view-btn"
                                            onClick={() => navigateTo(`/events/${ev.slug}`)}
                                        >
                                            View Page ↗
                                        </button>
                                        <button
                                            type="button"
                                            className="action-btn delete-btn"
                                            onClick={(e) => handleDeleteEvent(e, ev.id, ev.title)}
                                            disabled={deletingId === ev.id}
                                        >
                                            {deletingId === ev.id ? 'Deleting...' : 'Delete'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Modals */}
            <AdminEventModal
                isOpen={isCreateOpen}
                onClose={() => setIsCreateOpen(false)}
                onEventCreated={() => {
                    fetchAdminEvents();
                }}
            />

            <AdminRegistrationsModal
                event={selectedEventForRegs}
                isOpen={Boolean(selectedEventForRegs)}
                onClose={() => setSelectedEventForRegs(null)}
            />
        </div>
    );
}
