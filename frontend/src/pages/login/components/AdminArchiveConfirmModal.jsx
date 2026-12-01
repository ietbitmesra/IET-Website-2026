import { useState, useEffect } from 'react';
import { apiRequest } from '../../../lib/api';

export default function AdminArchiveConfirmModal({
    event,
    mode = 'archive',
    isOpen,
    onClose,
    onCompleted,
}) {
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen || !event) return null;

    const regCount = Number(event.registration_count) || 0;
    const isArchived = Boolean(event.is_archived || event.deleted_at);
    const deleteMode = mode === 'delete' || isArchived;

    const handleArchive = async () => {
        setError('');
        setSubmitting(true);
        try {
            const data = await apiRequest(`/api/events/admin/${event.id}/archive`, {
                method: 'PATCH',
            });
            if (onCompleted) onCompleted(data, event.id);
            onClose();
        } catch (err) {
            setError(err.message || 'Failed to archive event.');
        } finally {
            setSubmitting(false);
        }
    };

    const handlePermanentDelete = async () => {
        setError('');
        setSubmitting(true);
        try {
            const data = await apiRequest(`/api/events/admin/${event.id}?permanent=true&force=true`, {
                method: 'DELETE',
            });
            if (onCompleted) onCompleted(data, event.id);
            onClose();
        } catch (err) {
            setError(err.message || 'Failed to permanently delete event.');
        } finally {
            setSubmitting(false);
        }
    };

    const archiveBox = !isArchived && (
        <div className="admin-confirm-box recommended">
            <h4>Archive Event (Preserves History)</h4>
            <p>
                Hides the event from public listings, disables new registrations, and{' '}
                <strong>keeps all {regCount} participant registration records</strong> in the database.
                You can restore archived events later.
            </p>
            <button
                type="button"
                className="btn-create-event"
                onClick={handleArchive}
                disabled={submitting}
            >
                {submitting ? 'Archiving...' : 'Archive Event & Preserve History'}
            </button>
        </div>
    );

    const permanentDeleteBox = (
        <div className="admin-confirm-box danger">
            <h4>Permanent Database Deletion</h4>
            <p>
                {regCount > 0 ? (
                    <>
                        This will permanently delete <strong>{event.title}</strong> and its{' '}
                        <strong>{regCount} registration record(s)</strong> from the database. This action cannot be undone.
                    </>
                ) : (
                    <>
                        This will permanently remove <strong>{event.title}</strong> from the database. This action cannot be undone.
                    </>
                )}
            </p>
            <button
                type="button"
                className="action-btn delete-btn"
                style={{ padding: '10px 16px' }}
                onClick={handlePermanentDelete}
                disabled={submitting}
            >
                {submitting ? 'Deleting from DB...' : 'Delete Permanently from Database'}
            </button>
        </div>
    );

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
                className="admin-modal-card admin-confirm-modal"
                data-lenis-prevent="true"
                onWheel={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="admin-modal-header">
                    <div>
                        <span className="kicker">
                            {deleteMode ? 'PERMANENT DATABASE REMOVAL' : 'SAFE EVENT REMOVAL / HISTORY PROTECTION'}
                        </span>
                        <h2>{deleteMode ? 'Delete Event from Database' : 'Archive or Delete Event'}</h2>
                    </div>
                    <button
                        type="button"
                        className="admin-modal-close"
                        onClick={onClose}
                        aria-label="Close confirmation modal"
                    >
                        ✕
                    </button>
                </div>

                <div className="admin-confirm-body">
                    {error && (
                        <div className="admin-form-alert error" role="alert">
                            <span>⚠ {error}</span>
                        </div>
                    )}

                    <p className="admin-confirm-lead">
                        Target event: <strong>{event.title}</strong> ({regCount}{' '}
                        {regCount === 1 ? 'registration' : 'registrations'})
                    </p>

                    {deleteMode ? (
                        <>
                            {permanentDeleteBox}
                            {archiveBox}
                        </>
                    ) : (
                        <>
                            {archiveBox}
                            {permanentDeleteBox}
                        </>
                    )}
                </div>

                <div className="admin-modal-footer" style={{ margin: 0, position: 'static' }}>
                    <button
                        type="button"
                        className="btn-cancel"
                        onClick={onClose}
                        disabled={submitting}
                    >
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    );
}
