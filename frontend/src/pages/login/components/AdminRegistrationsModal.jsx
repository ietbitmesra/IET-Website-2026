import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';

export default function AdminRegistrationsModal({ event, isOpen, onClose }) {
    const [registrations, setRegistrations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        if (!isOpen || !event) return;

        let isMounted = true;
        async function fetchRegistrations() {
            try {
                setLoading(true);
                const data = await apiRequest(`/api/events/admin/${event.id}/registrations`);
                if (isMounted && data.success) {
                    setRegistrations(data.registrations || []);
                }
            } catch (err) {
                if (isMounted) setError(err.message || 'Failed to load registrations.');
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        fetchRegistrations();
        return () => {
            isMounted = false;
        };
    }, [isOpen, event]);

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

    if (!isOpen || !event) return null;

    const fields = Array.isArray(event.custom_fields) ? event.custom_fields : [];

    const filtered = registrations.filter((reg) => {
        if (!searchTerm.trim()) return true;
        const term = searchTerm.toLowerCase();
        const strValues = Object.values(reg.data || {}).join(' ').toLowerCase();
        return strValues.includes(term) || (reg.user_email || '').toLowerCase().includes(term);
    });

    const handleDownloadCSV = () => {
        const headers = ['Pass ID', 'Submission Timestamp', ...fields.map((f) => f.label || f.id)];
        const rows = registrations.map((r) => {
            const row = [r.id, new Date(r.created_at).toLocaleString()];
            fields.forEach((f) => {
                const val = r.data?.[f.id] ?? '';
                row.push(`"${String(val).replace(/"/g, '""')}"`);
            });
            return row.join(',');
        });

        const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent([headers.join(','), ...rows].join('\n'));
        const link = document.createElement('a');
        link.setAttribute('href', csvContent);
        link.setAttribute('download', `${event.slug}-registrations.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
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
                className="admin-modal-card wide"
                data-lenis-prevent="true"
                onWheel={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="admin-modal-header">
                    <div>
                        <span className="kicker">EVENT ATTENDEES / {event.event_type}</span>
                        <h2>Registrations for: <em>{event.title}</em></h2>
                    </div>
                    <button type="button" className="admin-modal-close" onClick={onClose} aria-label="Close modal">
                        ✕
                    </button>
                </div>

                <div className="admin-reg-toolbar">
                    <div className="reg-summary-pill">
                        <strong>{registrations.length}</strong> Total Registrations
                    </div>

                    <div className="reg-toolbar-right">
                        <input
                            type="search"
                            className="admin-input reg-search-input"
                            placeholder="Search by name, email, roll no..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />

                        {event.google_sheet_url && (
                            <a
                                href={event.google_sheet_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="toolbar-sheet-btn"
                            >
                                Open Google Sheet ↗
                            </a>
                        )}

                        <button
                            type="button"
                            className="toolbar-csv-btn"
                            onClick={handleDownloadCSV}
                            disabled={registrations.length === 0}
                        >
                            📥 Export CSV
                        </button>
                    </div>
                </div>

                <div
                    className="admin-reg-content"
                    data-lenis-prevent="true"
                    onWheel={(e) => e.stopPropagation()}
                >
                    {loading ? (
                        <div className="admin-reg-loading">
                            <div className="btn-spinner" style={{ width: 32, height: 32, borderColor: '#a78bfa', borderTopColor: 'transparent' }} />
                            <p>Loading attendees list...</p>
                        </div>
                    ) : error ? (
                        <div className="admin-form-alert error">{error}</div>
                    ) : filtered.length === 0 ? (
                        <div className="admin-reg-empty">
                            <p>No registrations found{searchTerm ? ' matching your search' : ' yet'}.</p>
                        </div>
                    ) : (
                        <div className="admin-table-container">
                            <table className="admin-reg-table">
                                <thead>
                                    <tr>
                                        <th>#</th>
                                        <th>Time</th>
                                        {fields.map((f) => (
                                            <th key={f.id}>{f.label}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map((r, index) => (
                                        <tr key={r.id}>
                                            <td className="cell-num">{index + 1}</td>
                                            <td className="cell-time">
                                                {new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </td>
                                            {fields.map((f) => (
                                                <td key={f.id}>
                                                    {r.data?.[f.id] || <span style={{ color: '#64748b' }}>—</span>}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                <div className="admin-modal-footer">
                    <button type="button" className="btn-cancel" onClick={onClose}>
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
