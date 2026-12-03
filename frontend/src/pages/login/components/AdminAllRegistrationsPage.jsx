import { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar from '../../../components/Navbar';
import Footer from '../../../components/Footer';
import PaginationBar from '../../../components/PaginationBar';
import { apiRequest } from '../../../lib/api';
import { navigateTo } from '../../../lib/navigation';
import { MEMBER_BRANCH_OPTIONS, formatBranchLabel } from '../../../lib/memberProfile';
import { downloadAuthenticatedCsv } from '../../../lib/csvExport';

function formatTimestamp(isoValue) {
    if (!isoValue) return '—';
    const parsed = new Date(isoValue);
    if (Number.isNaN(parsed.getTime())) return '—';
    return parsed.toLocaleString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export default function AdminAllRegistrationsPage() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [admin, setAdmin] = useState(null);
    const [checkingAuth, setCheckingAuth] = useState(true);
    const [authError, setAuthError] = useState('');

    const [events, setEvents] = useState([]);
    const [registrations, setRegistrations] = useState([]);
    const [stats, setStats] = useState({ totalMatching: 0, linkedMembers: 0, representedEvents: 0 });
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(50);
    const [pagination, setPagination] = useState({
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const [eventFilter, setEventFilter] = useState('all');
    const [branchFilter, setBranchFilter] = useState('all');
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [refreshTick, setRefreshTick] = useState(0);
    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState('');

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
            setPage(1);
        }, 250);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const triggerRefresh = useCallback(() => {
        setLoading(true);
        setRefreshTick((prev) => prev + 1);
    }, []);

    useEffect(() => {
        let isMounted = true;

        async function verifyAdminSession() {
            setCheckingAuth(true);
            setAuthError('');
            try {
                const authData = await apiRequest('/api/auth/me');
                if (!isMounted) return;
                if (authData.success && authData.admin) {
                    setAdmin(authData.admin);
                } else {
                    setAdmin(null);
                }
            } catch (err) {
                if (!isMounted) return;
                setAdmin(null);
                if (err.status && err.status !== 401 && err.status !== 403) {
                    setAuthError(err.message || 'Unable to verify admin session.');
                }
            } finally {
                if (isMounted) setCheckingAuth(false);
            }
        }

        verifyAdminSession();

        const handleAuthChange = (e) => {
            if (e?.detail === null) {
                setAdmin(null);
                setRegistrations([]);
                setError('');
            } else if (e?.detail) {
                setAdmin(e.detail);
            } else {
                verifyAdminSession();
            }
        };

        window.addEventListener('iet-auth-change', handleAuthChange);
        return () => {
            isMounted = false;
            window.removeEventListener('iet-auth-change', handleAuthChange);
        };
    }, []);

    useEffect(() => {
        if (!admin) return undefined;
        let cancelled = false;

        async function fetchAllPage() {
            try {
                const params = new URLSearchParams({
                    page: String(page),
                    limit: String(limit),
                });
                if (eventFilter !== 'all') params.set('eventId', eventFilter);
                if (branchFilter !== 'all') params.set('branch', branchFilter);
                if (debouncedSearch) params.set('search', debouncedSearch);

                const [eventsData, regsData] = await Promise.all([
                    apiRequest('/api/events/admin/all?includeArchived=true'),
                    apiRequest(`/api/events/admin/registrations/all?${params.toString()}`),
                ]);
                if (cancelled) return;
                if (eventsData?.success) {
                    setEvents(Array.isArray(eventsData.events) ? eventsData.events : []);
                }
                if (!regsData?.success) {
                    throw new Error(regsData?.message || 'Failed to load all registrations.');
                }
                const rows = Array.isArray(regsData.registrations) ? regsData.registrations : [];
                setError('');
                setRegistrations(rows);
                setStats(
                    regsData.stats || {
                        totalMatching: regsData.totalCount ?? rows.length,
                        linkedMembers: rows.filter((r) => Boolean(r.member_id)).length,
                        representedEvents: new Set(rows.map((r) => String(r.event_id))).size,
                    }
                );
                setPagination(
                    regsData.pagination || {
                        page,
                        limit,
                        total: rows.length,
                        totalPages: 1,
                        hasNext: false,
                        hasPrev: false,
                    }
                );
            } catch (err) {
                if (cancelled) return;
                if (err.status === 401 || err.status === 403) {
                    setAdmin(null);
                    setRegistrations([]);
                    setAuthError(err.message || 'Admin authentication is required.');
                } else {
                    setError(err.message || 'Failed to load registrations.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        fetchAllPage();
        return () => {
            cancelled = true;
        };
    }, [admin, page, limit, eventFilter, branchFilter, debouncedSearch, refreshTick]);

    const branchOptions = useMemo(() => {
        const optionMap = new Map(MEMBER_BRANCH_OPTIONS.map((item) => [item.code.toLowerCase(), { value: item.code, label: item.label }]));
        for (const reg of registrations) {
            const rawBranch = String(reg.data?.branch || '').trim();
            if (!rawBranch) continue;
            const key = rawBranch.toLowerCase();
            if (!optionMap.has(key)) {
                optionMap.set(key, { value: rawBranch, label: formatBranchLabel(rawBranch) });
            }
        }
        return Array.from(optionMap.values());
    }, [registrations]);

    const handleExportCsv = async () => {
        setExportError('');
        setExporting(true);
        try {
            const params = new URLSearchParams();
            if (eventFilter !== 'all') params.set('eventId', eventFilter);
            if (branchFilter !== 'all') params.set('branch', branchFilter);
            if (debouncedSearch) params.set('search', debouncedSearch);
            const query = params.toString() ? `?${params.toString()}` : '';
            await downloadAuthenticatedCsv(
                `/api/events/admin/registrations/export${query}`,
                'all-event-registrations.csv'
            );
        } catch (err) {
            setExportError(err.message || 'Failed to export CSV.');
        } finally {
            setExporting(false);
        }
    };

    return (
        <>
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/login" />

            <main className="login-page-main">
                <div className="login-bg-glow" aria-hidden="true" />

                {checkingAuth ? (
                    <div className="admin-verifying-session">
                        <div
                            className="btn-spinner"
                            style={{ margin: '0 auto 1rem', width: 28, height: 28, borderTopColor: '#a78bfa' }}
                        />
                        <p style={{ color: 'var(--muted)', fontSize: '0.875rem', fontFamily: 'DM Mono, monospace' }}>
                            Verifying admin session...
                        </p>
                    </div>
                ) : !admin ? (
                    <div className="admin-portal-dashboard">
                        <div className="admin-events-list-section admin-auth-gate-card">
                            <span className="kicker">ADMIN ACCESS RESTRICTED</span>
                            <h1 className="admin-welcome-heading" style={{ fontSize: 'clamp(1.75rem, 4vw, 2.5rem)', marginTop: '0.5rem' }}>
                                Authentication <em>Required.</em>
                            </h1>
                            <p className="admin-subtext" style={{ margin: '0.75rem auto 1.5rem' }}>
                                {authError || 'Please sign in with an authorized IET BIT Mesra admin account to inspect all event registrations.'}
                            </p>
                            <button
                                type="button"
                                className="btn-create-event"
                                style={{ margin: '0 auto' }}
                                onClick={() => navigateTo('/login')}
                            >
                                Go to Admin Login →
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="admin-portal-dashboard">
                        <div className="admin-reg-page-nav">
                            <button
                                type="button"
                                className="admin-back-link"
                                onClick={() => navigateTo('/login')}
                            >
                                ← Back to Admin Dashboard
                            </button>
                            <span className="admin-reg-breadcrumb">
                                / ADMIN / <em>ALL REGISTRATIONS</em>
                            </span>
                        </div>

                        <div className="admin-portal-header">
                            <div className="admin-header-left">
                                <span className="kicker">REGISTRATIONS DIRECTORY / CROSS-EVENT</span>
                                <h1 className="admin-welcome-heading" style={{ fontSize: 'clamp(1.85rem, 4.2vw, 3rem)' }}>
                                    All Event <em>Registrations</em>
                                </h1>
                                <p className="admin-subtext">
                                    Review candidate snapshots across club events and filter by event or branch.
                                </p>
                            </div>

                            <div className="admin-header-actions">
                                {admin.adminLevel === 1 && (
                                    <button
                                        type="button"
                                        className="refresh-btn"
                                        style={{ padding: '11px 16px', fontSize: '0.88rem' }}
                                        onClick={handleExportCsv}
                                        disabled={loading || exporting}
                                    >
                                        {exporting ? 'Exporting…' : '↓ Export CSV'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="refresh-btn"
                                    style={{ padding: '11px 16px', fontSize: '0.88rem' }}
                                    onClick={triggerRefresh}
                                    disabled={loading}
                                >
                                    ↻ Refresh
                                </button>
                            </div>
                        </div>

                        {exportError && (
                            <div className="admin-form-alert error" role="alert" style={{ marginBottom: '1.25rem' }}>
                                <span>⚠ {exportError}</span>
                            </div>
                        )}

                        <div className="admin-metrics-grid">
                            <div className="metric-card">
                                <span className="metric-label">MATCHING REGISTRATIONS</span>
                                <strong className="metric-val highlight">{stats.totalMatching}</strong>
                            </div>
                            <div className="metric-card">
                                <span className="metric-label">MEMBER ACCOUNTS</span>
                                <strong className="metric-val">{stats.linkedMembers}</strong>
                            </div>
                            <div className="metric-card">
                                <span className="metric-label">EVENTS REPRESENTED</span>
                                <strong className="metric-val">{stats.representedEvents}</strong>
                            </div>
                        </div>

                        {loading && registrations.length === 0 ? (
                            <div className="admin-events-list-section">
                                <div className="admin-events-loading">
                                    <div
                                        className="btn-spinner"
                                        style={{ width: 28, height: 28, borderColor: '#a78bfa', borderTopColor: 'transparent', margin: '0 auto 1rem' }}
                                    />
                                    <p>Loading all event registrations from database...</p>
                                </div>
                            </div>
                        ) : error ? (
                            <div className="admin-events-list-section admin-reg-error-card">
                                <span className="kicker">RETRIEVAL ERROR</span>
                                <h3>Unable to Load Registrations</h3>
                                <div className="admin-form-alert error" role="alert" style={{ marginTop: '1rem' }}>
                                    <span>⚠ {error}</span>
                                </div>
                            </div>
                        ) : (
                            <div className="admin-events-list-section" style={{ padding: 0, overflow: 'hidden' }}>
                                <div className="admin-reg-toolbar">
                                    <div className="reg-summary-pill">
                                        <strong>{stats.totalMatching}</strong> matching{' '}
                                        {stats.totalMatching === 1 ? 'registration' : 'registrations'}
                                    </div>

                                    <div className="admin-all-reg-filters">
                                        <select
                                            className="admin-input admin-filter-select"
                                            value={eventFilter}
                                            onChange={(e) => {
                                                setEventFilter(e.target.value);
                                                setPage(1);
                                            }}
                                            aria-label="Filter by event"
                                        >
                                            <option value="all">All Events</option>
                                            {events.map((ev) => (
                                                <option key={ev.id} value={ev.id}>
                                                    {ev.title}
                                                </option>
                                            ))}
                                        </select>

                                        <select
                                            className="admin-input admin-filter-select"
                                            value={branchFilter}
                                            onChange={(e) => {
                                                setBranchFilter(e.target.value);
                                                setPage(1);
                                            }}
                                            aria-label="Filter by branch"
                                        >
                                            <option value="all">All Branches</option>
                                            {branchOptions.map((item) => (
                                                <option key={item.value} value={item.value}>
                                                    {item.label}
                                                </option>
                                            ))}
                                        </select>

                                        <input
                                            type="search"
                                            className="admin-input reg-search-input"
                                            placeholder="Search name, email, roll no, event..."
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            aria-label="Search all registrations"
                                        />
                                    </div>
                                </div>

                                <div className="admin-reg-content">
                                    {registrations.length === 0 ? (
                                        <div className="admin-reg-empty">
                                            <p>No registrations match the active filters.</p>
                                            <button
                                                type="button"
                                                className="refresh-btn"
                                                style={{ marginTop: '0.75rem' }}
                                                onClick={() => {
                                                    setEventFilter('all');
                                                    setBranchFilter('all');
                                                    setSearchTerm('');
                                                    setPage(1);
                                                }}
                                            >
                                                Reset Filters
                                            </button>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="admin-table-container">
                                                <table className="admin-reg-table">
                                                    <thead>
                                                        <tr>
                                                            <th>#</th>
                                                            <th>Pass ID</th>
                                                            <th>Event</th>
                                                            <th>Registered At</th>
                                                            <th>Full Name</th>
                                                            <th>College Email</th>
                                                            <th>Roll Number</th>
                                                            <th>Branch</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {registrations.map((reg, idx) => {
                                                            const data = reg.data || {};
                                                            const nameVal = data.name || reg.member_profile?.name || '—';
                                                            const emailVal = data.email || reg.user_email || reg.member_profile?.email || '—';
                                                            const rollVal = data.roll_no || '—';
                                                            const branchVal = data.branch ? formatBranchLabel(data.branch) : '—';
                                                            return (
                                                                <tr key={reg.id}>
                                                                    <td className="cell-num">{(pagination.page - 1) * pagination.limit + idx + 1}</td>
                                                                    <td className="cell-num">#REG-{reg.id}</td>
                                                                    <td>
                                                                        <button
                                                                            type="button"
                                                                            className="reg-event-link-btn"
                                                                            onClick={() => navigateTo(`/admin/events/${reg.event_id}/registrations`)}
                                                                        >
                                                                            {reg.event?.title || `Event #${reg.event_id}`}
                                                                        </button>
                                                                    </td>
                                                                    <td className="cell-time">{formatTimestamp(reg.created_at)}</td>
                                                                    <td>{nameVal}</td>
                                                                    <td>{emailVal}</td>
                                                                    <td>{rollVal}</td>
                                                                    <td>{branchVal}</td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                            <PaginationBar
                                                pagination={pagination}
                                                loading={loading}
                                                onPageChange={(nextPage) => setPage(nextPage)}
                                                onLimitChange={(nextLimit) => {
                                                    setLimit(nextLimit);
                                                    setPage(1);
                                                }}
                                            />
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </main>

            <Footer />
        </>
    );
}
