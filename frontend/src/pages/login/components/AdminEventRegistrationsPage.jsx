import { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar from '../../../components/Navbar';
import Footer from '../../../components/Footer';
import { apiRequest } from '../../../lib/api';
import { navigateTo } from '../../../lib/navigation';
import { formatBranchLabel } from '../../../lib/memberProfile';
import { downloadAuthenticatedCsv } from '../../../lib/csvExport';
import PaginationBar from '../../../components/PaginationBar';

function formatFieldLabel(key) {
    return String(key)
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatCellValue(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) {
        const filtered = value.filter((item) => item !== null && item !== undefined && String(item).trim() !== '');
        return filtered.length > 0 ? filtered.join(', ') : null;
    }
    if (typeof value === 'object') {
        const serialized = JSON.stringify(value);
        return serialized === '{}' ? null : serialized;
    }
    const text = String(value).trim();
    return text.length > 0 ? text : null;
}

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

const HIDDEN_COLUMN_IDS = new Set([
    'phone',
    'phone_number',
    'whatsapp',
    'whatsapp_number',
    'custom',
    'registration_source',
]);

const CORE_COLUMNS = [
    { id: 'name', label: 'Full Name', type: 'text' },
    { id: 'email', label: 'College Email', type: 'email' },
    { id: 'roll_no', label: 'Roll Number', type: 'text' },
    { id: 'branch', label: 'Branch', type: 'text' },
];

const CORE_COLUMN_MAP = new Map(CORE_COLUMNS.map((col) => [col.id, col]));

function isHiddenColumn(id, label = '') {
    const normalizedId = String(id || '').trim().toLowerCase();
    const normalizedLabel = String(label || '').trim().toLowerCase();
    return HIDDEN_COLUMN_IDS.has(normalizedId) || normalizedLabel === 'bool';
}

function buildColumns(fieldsFromApi, event, registrations) {
    const extraColumns = [];
    const seen = new Set(CORE_COLUMNS.map((col) => col.id));

    const baseFields = Array.isArray(fieldsFromApi) && fieldsFromApi.length > 0
        ? fieldsFromApi
        : Array.isArray(event?.custom_fields)
            ? event.custom_fields
            : [];

    for (const field of baseFields) {
        if (!field || typeof field !== 'object') continue;
        const id = typeof field.id === 'string' ? field.id.trim() : '';
        if (!id || seen.has(id) || isHiddenColumn(id, field.label)) continue;
        seen.add(id);
        extraColumns.push({
            id,
            label: typeof field.label === 'string' && field.label.trim() ? field.label.trim() : formatFieldLabel(id),
            type: field.type || 'text',
        });
    }

    for (const reg of registrations) {
        if (!reg?.data || typeof reg.data !== 'object' || Array.isArray(reg.data)) continue;
        for (const key of Object.keys(reg.data)) {
            if (!key || seen.has(key) || isHiddenColumn(key)) continue;
            seen.add(key);
            extraColumns.push({
                id: key,
                label: CORE_COLUMN_MAP.get(key)?.label || formatFieldLabel(key),
                type: key.toLowerCase().includes('email') ? 'email' : 'text',
            });
        }
    }

    return [...CORE_COLUMNS, ...extraColumns];
}

export default function AdminEventRegistrationsPage({ eventId }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [admin, setAdmin] = useState(null);
    const [checkingAuth, setCheckingAuth] = useState(true);
    const [authError, setAuthError] = useState('');

    const [event, setEvent] = useState(null);
    const [fields, setFields] = useState([]);
    const [registrations, setRegistrations] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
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
                setEvent(null);
                setRegistrations([]);
                setTotalCount(0);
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

        async function fetchRegistrationsPage() {
            if (!eventId) {
                if (!cancelled) {
                    setError('Missing event identifier.');
                    setLoading(false);
                }
                return;
            }

            try {
                const params = new URLSearchParams({
                    page: String(page),
                    limit: String(limit),
                });
                if (debouncedSearch) {
                    params.set('search', debouncedSearch);
                }
                const data = await apiRequest(
                    `/api/events/admin/${encodeURIComponent(eventId)}/registrations?${params.toString()}`
                );
                if (cancelled) return;
                if (!data.success) {
                    throw new Error(data.message || 'Failed to load event registrations.');
                }
                const rows = Array.isArray(data.registrations) ? data.registrations : [];
                setError('');
                setEvent(data.event || null);
                setFields(Array.isArray(data.fields) ? data.fields : []);
                setRegistrations(rows);
                setTotalCount(
                    typeof data.totalCount === 'number'
                        ? data.totalCount
                        : (typeof data.count === 'number' ? data.count : rows.length)
                );
                setPagination(
                    data.pagination || {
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
                    setEvent(null);
                    setRegistrations([]);
                    setTotalCount(0);
                    setAuthError(err.message || 'Admin authentication is required.');
                } else {
                    setError(err.message || 'Failed to load event registrations.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        fetchRegistrationsPage();
        return () => {
            cancelled = true;
        };
    }, [admin, eventId, page, limit, debouncedSearch, refreshTick]);

    const columns = useMemo(
        () => buildColumns(fields, event, registrations),
        [fields, event, registrations]
    );

    const filteredRegistrations = useMemo(() => {
        const needle = searchTerm.trim().toLowerCase();
        if (!needle || debouncedSearch === searchTerm.trim()) return registrations;

        return registrations.filter((reg) => {
            const values = Object.values(reg.data || {})
                .map((val) => formatCellValue(val))
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            const branchFull = reg.data?.branch ? formatBranchLabel(reg.data.branch).toLowerCase() : '';
            const email = (reg.user_email || '').toLowerCase();
            const regId = String(reg.id || '').toLowerCase();
            return (
                values.includes(needle) ||
                branchFull.includes(needle) ||
                email.includes(needle) ||
                regId.includes(needle)
            );
        });
    }, [registrations, searchTerm, debouncedSearch]);

    const getCellDisplay = (reg, col) => {
        if (col.id === '__user_email') {
            return formatCellValue(reg.user_email);
        }
        const fromData = formatCellValue(reg.data?.[col.id]);
        if (fromData !== null) {
            return col.id === 'branch' ? formatBranchLabel(fromData) : fromData;
        }
        if (['email', 'college_email', 'user_email'].includes(col.id.toLowerCase())) {
            return formatCellValue(reg.user_email);
        }
        return null;
    };

    const handleExportCsv = async () => {
        setExportError('');
        setExporting(true);
        try {
            const safeSlug = String(event?.slug || `event-${eventId}`).replace(/[^a-zA-Z0-9_-]+/g, '-');
            const params = new URLSearchParams();
            if (debouncedSearch) params.set('search', debouncedSearch);
            const query = params.toString() ? `?${params.toString()}` : '';
            await downloadAuthenticatedCsv(
                `/api/events/admin/${encodeURIComponent(eventId)}/registrations/export${query}`,
                `${safeSlug}-registrations.csv`
            );
        } catch (err) {
            setExportError(err.message || 'Failed to export CSV.');
        } finally {
            setExporting(false);
        }
    };

    const registrationState = String(
        event?.registration_availability?.state || (event?.registration_enabled ? 'open' : 'closed')
    ).toUpperCase();
    const isRegistrationOpen = registrationState === 'OPEN';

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
                            <p className="admin-subtext" style={{ maxWidth: 520, margin: '0.85rem auto 1.5rem' }}>
                                {authError || 'Sign in with an authorized IET administrator account to view event participant registrations.'}
                            </p>
                            <button
                                type="button"
                                className="btn-create-event"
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
                                / ADMIN / EVENTS / <em>{event?.slug || eventId}</em> / REGISTRATIONS
                            </span>
                        </div>

                        {loading ? (
                            <div className="admin-events-list-section">
                                <div className="admin-events-loading">
                                    <div
                                        className="btn-spinner"
                                        style={{ width: 28, height: 28, borderColor: '#a78bfa', borderTopColor: 'transparent', margin: '0 auto 1rem' }}
                                    />
                                    <p>Loading event registrations from database...</p>
                                </div>
                            </div>
                        ) : error ? (
                            <div className="admin-events-list-section admin-reg-error-card">
                                <span className="kicker">RETRIEVAL ERROR</span>
                                <h3>Unable to Load Registrations</h3>
                                <div className="admin-form-alert error" role="alert" style={{ marginTop: '1rem' }}>
                                    <span>⚠ {error}</span>
                                </div>
                                <div className="admin-reg-error-actions">
                                    <button
                                        type="button"
                                        className="btn-create-event"
                                        onClick={triggerRefresh}
                                    >
                                        ↻ Retry
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-view-site"
                                        onClick={() => navigateTo('/login')}
                                    >
                                        ← Back to Dashboard
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="admin-portal-header">
                                    <div className="admin-header-left">
                                        <span className="kicker">
                                            EVENT REGISTRATIONS / {event?.event_type?.toUpperCase() || 'EVENT'}
                                        </span>
                                        <h1 className="admin-welcome-heading" style={{ fontSize: 'clamp(1.85rem, 4.2vw, 3rem)' }}>
                                            Registrations for <em>{event?.title || `Event #${eventId}`}</em>
                                        </h1>
                                        <div className="event-meta-line" style={{ marginTop: '0.85rem', marginBottom: 0 }}>
                                            {event?.event_date && <span>📅 {event.event_date}</span>}
                                            {event?.venue && <span>📍 {event.venue}</span>}
                                            {event?.slug && <span>🔗 /events/{event.slug}</span>}
                                        </div>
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
                                        {event?.slug && (
                                            <button
                                                type="button"
                                                className="btn-view-site"
                                                onClick={() => navigateTo(`/events/${event.slug}`)}
                                            >
                                                View Event Page ↗
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {exportError && (
                                    <div className="admin-form-alert error" role="alert" style={{ marginBottom: '1.25rem' }}>
                                        <span>⚠ {exportError}</span>
                                    </div>
                                )}

                                <div className="admin-metrics-grid">
                                    <div className="metric-card">
                                        <span className="metric-label">TOTAL REGISTRATIONS</span>
                                        <strong className="metric-val highlight">{event?.registration_count ?? totalCount}</strong>
                                    </div>
                                    <div className="metric-card">
                                        <span className="metric-label">REGISTRATION STATUS</span>
                                        <span className={`metric-val ${isRegistrationOpen ? 'status-active' : 'status-closed'}`}>
                                            ● {registrationState}
                                        </span>
                                    </div>
                                    <div className="metric-card">
                                        <span className="metric-label">EVENT STATUS</span>
                                        <span className="metric-val status-active">
                                            ● {event?.status?.toUpperCase() || 'LIVE'}
                                        </span>
                                    </div>
                                </div>

                                <div className="admin-events-list-section" style={{ padding: 0, overflow: 'hidden' }}>
                                    <div className="admin-reg-toolbar">
                                        <div className="reg-summary-pill">
                                            {debouncedSearch ? (
                                                <>
                                                    <strong>{totalCount}</strong> matching registrations
                                                </>
                                            ) : (
                                                <>
                                                    <strong>{totalCount}</strong>{' '}
                                                    {totalCount === 1 ? 'Registration' : 'Registrations'} Recorded
                                                </>
                                            )}
                                        </div>

                                        {(totalCount > 0 || searchTerm) && (
                                            <div className="reg-toolbar-right">
                                                <input
                                                    type="search"
                                                    className="admin-input reg-search-input"
                                                    placeholder="Search name, email, roll no..."
                                                    value={searchTerm}
                                                    onChange={(e) => setSearchTerm(e.target.value)}
                                                    aria-label="Search event registrations"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    <div className="admin-reg-content">
                                        {totalCount === 0 && !debouncedSearch ? (
                                            <div className="admin-events-empty-state">
                                                <h4>No Registrations Yet</h4>
                                                <p>
                                                    No participant registrations have been recorded for{' '}
                                                    <strong>{event?.title || 'this event'}</strong> yet.
                                                </p>
                                                <div className="admin-reg-error-actions" style={{ justifyContent: 'center' }}>
                                                    <button
                                                        type="button"
                                                        className="refresh-btn"
                                                        onClick={triggerRefresh}
                                                    >
                                                        ↻ Check Again
                                                    </button>
                                                    {event?.slug && (
                                                        <button
                                                            type="button"
                                                            className="btn-view-site"
                                                            onClick={() => navigateTo(`/events/${event.slug}`)}
                                                        >
                                                            View Public Page ↗
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        ) : filteredRegistrations.length === 0 ? (
                                            <div className="admin-reg-empty">
                                                <p>No registrations match &ldquo;{searchTerm}&rdquo;.</p>
                                                <button
                                                    type="button"
                                                    className="refresh-btn"
                                                    style={{ marginTop: '0.75rem' }}
                                                    onClick={() => setSearchTerm('')}
                                                >
                                                    Clear Search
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
                                                                <th>Registered At</th>
                                                                {columns.map((col) => (
                                                                    <th key={col.id}>{col.label}</th>
                                                                ))}
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {filteredRegistrations.map((reg, idx) => (
                                                                <tr key={reg.id}>
                                                                    <td className="cell-num">{(pagination.page - 1) * pagination.limit + idx + 1}</td>
                                                                    <td className="cell-num">#REG-{reg.id}</td>
                                                                    <td className="cell-time">
                                                                        {formatTimestamp(reg.created_at)}
                                                                    </td>
                                                                    {columns.map((col) => {
                                                                        const cellValue = getCellDisplay(reg, col);
                                                                        return (
                                                                            <td key={col.id}>
                                                                                {cellValue !== null ? (
                                                                                    cellValue
                                                                                ) : (
                                                                                    <span style={{ color: '#64748b' }}>—</span>
                                                                                )}
                                                                            </td>
                                                                        );
                                                                    })}
                                                                </tr>
                                                            ))}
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
                            </>
                        )}
                    </div>
                )}
            </main>

            <Footer />
        </>
    );
}
