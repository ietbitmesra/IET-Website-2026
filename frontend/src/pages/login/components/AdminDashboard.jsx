import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiRequest } from '../../../lib/api';
import { navigateTo } from '../../../lib/navigation';
import AdminAccountForm from './AdminAccountForm';
import AdminEventModal from './AdminEventModal';
import AdminArchiveConfirmModal from './AdminArchiveConfirmModal';

const STATE_FILTERS = [
    'All Active',
    'Draft',
    'Published',
    'Registration Open',
    'Registration Closed',
    'Completed',
    'Cancelled',
];

function stateBadgeClass(displayState) {
    switch (displayState) {
        case 'Registration Open':
            return 'state-open';
        case 'Registration Closed':
            return 'state-reg-closed';
        case 'Published':
            return 'state-published';
        case 'Completed':
            return 'state-completed';
        case 'Cancelled':
            return 'state-cancelled';
        case 'Archived':
            return 'state-archived';
        default:
            return 'state-draft';
    }
}

export default function AdminDashboard({ admin }) {
    const canManage = admin.adminLevel === 1;
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [actionError, setActionError] = useState('');
    const [includeArchived, setIncludeArchived] = useState(false);
    const [stateFilter, setStateFilter] = useState('All Active');

    const [modalState, setModalState] = useState({ open: false, event: null });
    const [archiveTarget, setArchiveTarget] = useState(null);
    const [busyEventId, setBusyEventId] = useState(null);

    const fetchAdminEvents = useCallback(async (showArchived = includeArchived) => {
        try {
            setLoading(true);
            setError('');
            const query = showArchived ? '?includeArchived=true' : '';
            const data = await apiRequest(`/api/events/admin/all${query}`);
            if (data.success) {
                setEvents(data.events || []);
            }
        } catch (err) {
            setError(err.message || 'Failed to load events.');
        } finally {
            setLoading(false);
        }
    }, [includeArchived]);

    useEffect(() => {
        let isMounted = true;
        async function loadEvents() {
            try {
                const query = includeArchived ? '?includeArchived=true' : '';
                const data = await apiRequest(`/api/events/admin/all${query}`);
                if (isMounted && data.success) {
                    setEvents(data.events || []);
                    setError('');
                }
            } catch (err) {
                if (isMounted) setError(err.message || 'Failed to load events.');
            } finally {
                if (isMounted) setLoading(false);
            }
        }
        loadEvents();
        return () => {
            isMounted = false;
        };
    }, [includeArchived]);

    const replaceEventInList = (updatedEvent) => {
        if (!updatedEvent) return;
        setEvents((prev) => prev.map((ev) => (ev.id === updatedEvent.id ? updatedEvent : ev)));
    };

    const handleTogglePublish = async (ev) => {
        setActionError('');
        setBusyEventId(ev.id);
        try {
            const data = await apiRequest(`/api/events/admin/${ev.id}/publish`, {
                method: 'PATCH',
                body: JSON.stringify({ is_published: !ev.is_published }),
            });
            if (data.success && data.event) {
                replaceEventInList(data.event);
            }
        } catch (err) {
            setActionError(err.message || 'Failed to update publish status.');
        } finally {
            setBusyEventId(null);
        }
    };

    const handleToggleRegistration = async (ev) => {
        setActionError('');
        setBusyEventId(ev.id);
        try {
            const data = await apiRequest(`/api/events/admin/${ev.id}/registration`, {
                method: 'PATCH',
                body: JSON.stringify({ registration_enabled: !ev.registration_enabled }),
            });
            if (data.success && data.event) {
                replaceEventInList(data.event);
            }
        } catch (err) {
            setActionError(err.message || 'Failed to update registration status.');
        } finally {
            setBusyEventId(null);
        }
    };

    const handleRestoreEvent = async (ev) => {
        setActionError('');
        setBusyEventId(ev.id);
        try {
            const data = await apiRequest(`/api/events/admin/${ev.id}/restore`, {
                method: 'PATCH',
            });
            if (data.success && data.event) {
                replaceEventInList(data.event);
            }
        } catch (err) {
            setActionError(err.message || 'Failed to restore event.');
        } finally {
            setBusyEventId(null);
        }
    };

    const activeEvents = useMemo(
        () => events.filter((ev) => !ev.is_archived && !ev.deleted_at),
        [events]
    );
    const publishedCount = useMemo(
        () => activeEvents.filter((ev) => ev.is_published).length,
        [activeEvents]
    );
    const regOpenCount = useMemo(
        () => activeEvents.filter((ev) => ev.registration_availability?.isOpen).length,
        [activeEvents]
    );
    const totalRegistrations = useMemo(
        () =>
            events.reduce(
                (sum, ev) => sum + (Number.parseInt(ev.registration_count, 10) || 0),
                0
            ),
        [events]
    );

    const visibleEvents = useMemo(() => {
        return events.filter((ev) => {
            const isArchived = Boolean(ev.is_archived || ev.deleted_at);
            if (!includeArchived && isArchived) return false;
            if (stateFilter === 'All Active') return includeArchived ? true : !isArchived;
            if (stateFilter === 'Published') return !isArchived && Boolean(ev.is_published);
            return ev.display_state === stateFilter;
        });
    }, [events, includeArchived, stateFilter]);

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
                        Logged in as <code>{admin.email}</code> · L{admin.adminLevel}{canManage ? '' : ' · Read-only'}
                    </p>
                </div>

                <div className="admin-header-actions">
                    {canManage && (
                        <button
                            type="button"
                            className="btn-create-event"
                            onClick={() => setModalState({ open: true, event: null })}
                        >
                            <span className="btn-icon">+</span> Add Event
                        </button>
                    )}
                    <button
                        type="button"
                        className="btn-view-site"
                        onClick={() => navigateTo('/admin/registrations')}
                    >
                        All Registrations ↗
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

            {canManage && <AdminAccountForm />}

            {/* Metrics cards */}
            <div className="admin-metrics-grid">
                <div className="metric-card">
                    <span className="metric-label">ACTIVE / POSTED EVENTS</span>
                    <strong className="metric-val">{activeEvents.length}</strong>
                </div>
                <div className="metric-card">
                    <span className="metric-label">PUBLISHED PUBLICLY</span>
                    <strong className="metric-val">{publishedCount}</strong>
                </div>
                <div className="metric-card">
                    <span className="metric-label">REGISTRATION OPEN</span>
                    <strong className="metric-val">{regOpenCount}</strong>
                </div>
                <div className="metric-card">
                    <span className="metric-label">TOTAL REGISTRATIONS</span>
                    <strong className="metric-val highlight">{totalRegistrations}</strong>
                </div>
            </div>

            {/* Event Management Table / Grid */}
            <div className="admin-events-list-section">
                <div className="admin-section-head">
                    <div>
                        <span className="kicker">EVENT DIRECTORY</span>
                        <h3>Manage Live Events</h3>
                    </div>
                    <div className="admin-head-controls">
                        <label className="admin-archived-toggle">
                            <input
                                type="checkbox"
                                checked={includeArchived}
                                onChange={(e) => {
                                    setLoading(true);
                                    setIncludeArchived(e.target.checked);
                                }}
                            />
                            <span>Show Archived</span>
                        </label>
                        <button
                            type="button"
                            className="refresh-btn"
                            onClick={() => fetchAdminEvents(includeArchived)}
                            title="Refresh event list"
                        >
                            ↻ Refresh
                        </button>
                    </div>
                </div>

                <div className="admin-filter-pills" role="tablist" aria-label="Filter events by state">
                    {STATE_FILTERS.map((filter) => (
                        <button
                            key={filter}
                            type="button"
                            role="tab"
                            aria-selected={stateFilter === filter}
                            className={`admin-filter-pill ${stateFilter === filter ? 'active' : ''}`}
                            onClick={() => setStateFilter(filter)}
                        >
                            {filter}
                        </button>
                    ))}
                </div>

                {actionError && (
                    <div className="admin-form-alert error" role="alert" style={{ marginBottom: '1rem' }}>
                        <span>⚠ {actionError}</span>
                    </div>
                )}

                {loading ? (
                    <div className="admin-events-loading">
                        <div className="btn-spinner" style={{ width: 28, height: 28, borderColor: '#a78bfa', borderTopColor: 'transparent', margin: '0 auto 1rem' }} />
                        <p>Loading events from database...</p>
                    </div>
                ) : error ? (
                    <div className="admin-form-alert error">{error}</div>
                ) : visibleEvents.length === 0 ? (
                    <div className="admin-events-empty-state">
                        <h4>
                            {events.length === 0
                                ? 'No Events Created Yet'
                                : `No Events in "${stateFilter}"`}
                        </h4>
                        <p>
                            {events.length === 0
                                ? (canManage ? 'Create your first event to manage publishing and registrations.' : 'Events will appear here when an administrator adds them.')
                                : 'Try switching state filters or toggling Show Archived.'}
                        </p>
                        {canManage && events.length === 0 && (
                            <button
                                type="button"
                                className="btn-create-event"
                                style={{ margin: '1.25rem auto 0' }}
                                onClick={() => setModalState({ open: true, event: null })}
                            >
                                + Create First Event
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="admin-events-cards">
                        {visibleEvents.map((ev) => {
                            const isArchived = Boolean(ev.is_archived || ev.deleted_at);
                            const isBusy = busyEventId === ev.id;
                            const regAvailability = ev.registration_availability || {};
                            const hasCapacity = ev.max_capacity !== null && ev.max_capacity !== undefined;

                            return (
                                <div
                                    className={`admin-event-row-card ${isArchived ? 'is-archived' : ''}`}
                                    key={ev.id}
                                >
                                    <div className="admin-event-header-row">
                                        <div className="event-info-col">
                                            <div className="event-type-badge-row">
                                                <span className="badge-type">{ev.event_type}</span>
                                                <span className={`badge-lifecycle ${stateBadgeClass(ev.display_state)}`}>
                                                    <span className="dot" /> {ev.display_state || ev.status?.toUpperCase()}
                                                </span>
                                                {!ev.is_published && ev.display_state !== 'Draft' && (
                                                    <span className="badge-visibility unpublished">Hidden from Public</span>
                                                )}
                                                {hasCapacity && (
                                                    <span
                                                        className={`badge-reg-state ${regAvailability.state === 'full' ? 'closed' : 'open'
                                                            }`}
                                                    >
                                                        {regAvailability.state === 'full'
                                                            ? `Capacity Full (${ev.registration_count ?? 0}/${ev.max_capacity})`
                                                            : `${ev.registration_count ?? 0}/${ev.max_capacity} seats`}
                                                    </span>
                                                )}
                                                {regAvailability.state === 'scheduled' && (
                                                    <span className="badge-reg-state closed">Scheduled Window</span>
                                                )}
                                            </div>

                                            <h4 className="event-row-title">{ev.title}</h4>

                                            <div className="event-meta-line">
                                                <span className="event-meta-item">
                                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                        <rect x="3" y="4" width="18" height="18" rx="2" />
                                                        <line x1="16" y1="2" x2="16" y2="6" />
                                                        <line x1="8" y1="2" x2="8" y2="6" />
                                                        <line x1="3" y1="10" x2="21" y2="10" />
                                                    </svg>
                                                    <span>
                                                        {ev.event_date}
                                                        {ev.event_time ? ` · ${ev.event_time}` : ''}
                                                    </span>
                                                </span>
                                                <span className="event-meta-item">
                                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                                                        <circle cx="12" cy="10" r="3" />
                                                    </svg>
                                                    <span>{ev.venue || 'BIT Mesra'}</span>
                                                </span>
                                                <span className="event-meta-item event-meta-slug">
                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                                                    </svg>
                                                    <span>/events/{ev.slug}</span>
                                                </span>
                                            </div>

                                            {(ev.registration_start_at || ev.registration_end_at) && (
                                                <div className="event-window-meta">
                                                    {ev.registration_start_at && (
                                                        <span>
                                                            Opens: {new Date(ev.registration_start_at).toLocaleString()}
                                                        </span>
                                                    )}
                                                    {ev.registration_end_at && (
                                                        <span>
                                                            Closes: {new Date(ev.registration_end_at).toLocaleString()}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <div className="event-attendees-col">
                                            <button
                                                type="button"
                                                className="attendees-badge-btn"
                                                onClick={() => navigateTo(`/admin/events/${ev.id}/registrations`)}
                                                title="View event registrations"
                                            >
                                                <span className="count">{ev.registration_count ?? 0}</span>
                                                <span className="label">Registered Attendees ↗</span>
                                            </button>
                                        </div>
                                    </div>

                                    {canManage && (
                                        <div className="admin-event-footer">
                                            {!isArchived ? (
                                                <>
                                                    <div className="event-controls-group">
                                                        <button
                                                            type="button"
                                                            className={`action-btn toggle-btn ${ev.is_published ? 'is-on' : ''}`}
                                                            onClick={() => handleTogglePublish(ev)}
                                                            disabled={isBusy}
                                                            title={ev.is_published ? 'Unpublish from public site' : 'Publish to public site'}
                                                        >
                                                            {ev.is_published ? 'Unpublish' : 'Publish'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`action-btn toggle-btn ${ev.registration_enabled ? 'is-reg-on' : ''}`}
                                                            onClick={() => handleToggleRegistration(ev)}
                                                            disabled={isBusy}
                                                            title={ev.registration_enabled ? 'Close event registration' : 'Open event registration'}
                                                        >
                                                            {ev.registration_enabled ? 'Disable Reg' : 'Enable Reg'}
                                                        </button>
                                                    </div>

                                                    <div className="event-actions-group">
                                                        <button
                                                            type="button"
                                                            className="action-btn view-btn"
                                                            onClick={() => setModalState({ open: true, event: ev })}
                                                            disabled={isBusy}
                                                        >
                                                            Edit
                                                        </button>
                                                        {ev.is_published && ev.status !== 'draft' && (
                                                            <button
                                                                type="button"
                                                                className="action-btn view-btn"
                                                                onClick={() => navigateTo(`/events/${ev.slug}`)}
                                                            >
                                                                View Page ↗
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            className="action-btn archive-btn"
                                                            onClick={() => setArchiveTarget({ event: ev, mode: 'archive' })}
                                                            disabled={isBusy}
                                                        >
                                                            Archive
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="action-btn delete-btn"
                                                            onClick={() => setArchiveTarget({ event: ev, mode: 'delete' })}
                                                            disabled={isBusy}
                                                        >
                                                            Delete
                                                        </button>
                                                    </div>
                                                </>
                                            ) : (
                                                <div className="event-actions-group" style={{ marginLeft: 'auto' }}>
                                                    <button
                                                        type="button"
                                                        className="action-btn view-btn"
                                                        onClick={() => handleRestoreEvent(ev)}
                                                        disabled={isBusy}
                                                    >
                                                        {isBusy ? 'Restoring...' : 'Restore as Draft'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="action-btn delete-btn"
                                                        onClick={() => setArchiveTarget({ event: ev, mode: 'delete' })}
                                                        disabled={isBusy}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Modals */}
            <AdminEventModal
                key={`${modalState.open ? 'open' : 'closed'}-${modalState.event?.id || 'new'}`}
                isOpen={modalState.open}
                initialEvent={modalState.event}
                onClose={() => setModalState({ open: false, event: null })}
                onEventSaved={() => fetchAdminEvents(includeArchived)}
            />

            <AdminArchiveConfirmModal
                key={`${archiveTarget?.event?.id || 'none'}-${archiveTarget?.mode || 'archive'}`}
                event={archiveTarget?.event || null}
                mode={archiveTarget?.mode || 'archive'}
                isOpen={Boolean(archiveTarget?.event)}
                onClose={() => setArchiveTarget(null)}
                onCompleted={(result, targetId) => {
                    if (result && result.archived === false && targetId) {
                        setEvents((prev) => prev.filter((item) => String(item.id) !== String(targetId)));
                    }
                    fetchAdminEvents(includeArchived);
                }}
            />
        </div>
    );
}
