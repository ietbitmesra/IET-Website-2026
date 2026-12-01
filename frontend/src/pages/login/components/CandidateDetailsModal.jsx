import { formatBranchLabel } from '../../../lib/memberProfile';

function formatFieldLabel(key) {
    return String(key)
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDisplayValue(key, rawValue) {
    if (rawValue === null || rawValue === undefined) return '—';
    if (typeof rawValue === 'boolean') return rawValue ? 'Yes' : 'No';
    if (Array.isArray(rawValue)) {
        const items = rawValue.map((item) => String(item).trim()).filter(Boolean);
        return items.length > 0 ? items.join(', ') : '—';
    }
    if (typeof rawValue === 'object') {
        const json = JSON.stringify(rawValue);
        return json === '{}' ? '—' : json;
    }
    const text = String(rawValue).trim();
    if (!text) return '—';
    if (String(key).trim().toLowerCase() === 'branch') {
        return formatBranchLabel(text);
    }
    return text;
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

export default function CandidateDetailsModal({ registration, eventTitle, onClose }) {
    if (!registration) return null;

    const data =
        registration.data && typeof registration.data === 'object' && !Array.isArray(registration.data)
            ? registration.data
            : {};
    const profile = registration.member_profile || null;
    const displayName = data.name || profile?.name || 'Guest Candidate';
    const displayEmail = data.email || registration.user_email || profile?.email || '—';
    const snapshotEntries = Object.entries(data);
    const resolvedEventTitle = eventTitle || registration.event?.title || null;

    return (
        <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="candidate-details-heading"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="admin-modal-card candidate-details-modal">
                <div className="admin-modal-header">
                    <div>
                        <span className="kicker">
                            PASS #REG-{registration.id} · {registration.member_id ? 'LINKED CANDIDATE' : 'GUEST SUBMISSION'}
                        </span>
                        <h3 id="candidate-details-heading" style={{ marginTop: '0.35rem' }}>
                            {displayName}
                        </h3>
                        <p className="candidate-modal-subtitle">
                            {displayEmail}
                            {resolvedEventTitle ? ` · ${resolvedEventTitle}` : ''}
                        </p>
                    </div>
                    <button
                        type="button"
                        className="modal-close-btn"
                        aria-label="Close candidate details"
                        onClick={onClose}
                    >
                        ✕
                    </button>
                </div>

                <div className="candidate-details-body">
                    <section className="candidate-details-section">
                        <div className="candidate-section-head">
                            <h4>Registration Snapshot</h4>
                            <span className="candidate-section-meta">
                                Recorded {formatTimestamp(registration.created_at)}
                            </span>
                        </div>
                        <div className="candidate-kv-grid">
                            <div className="candidate-kv-item">
                                <span className="candidate-kv-label">Full Name</span>
                                <span className="candidate-kv-value">{formatDisplayValue('name', data.name)}</span>
                            </div>
                            <div className="candidate-kv-item">
                                <span className="candidate-kv-label">College Email</span>
                                <span className="candidate-kv-value">{displayEmail}</span>
                            </div>
                            <div className="candidate-kv-item">
                                <span className="candidate-kv-label">Roll Number (At Registration)</span>
                                <span className="candidate-kv-value">{formatDisplayValue('roll_no', data.roll_no)}</span>
                            </div>
                            <div className="candidate-kv-item">
                                <span className="candidate-kv-label">Branch (At Registration)</span>
                                <span className="candidate-kv-value">{formatDisplayValue('branch', data.branch)}</span>
                            </div>
                        </div>

                        <div className="candidate-answers-box">
                            <span className="candidate-answers-title">Submitted Form &amp; Event Answers</span>
                            {snapshotEntries.length === 0 ? (
                                <p className="candidate-empty-note">No form fields were recorded on this registration.</p>
                            ) : (
                                <dl className="candidate-answers-list">
                                    {snapshotEntries.map(([key, value]) => (
                                        <div key={key} className="candidate-answer-row">
                                            <dt>{formatFieldLabel(key)}</dt>
                                            <dd>{formatDisplayValue(key, value)}</dd>
                                        </div>
                                    ))}
                                </dl>
                            )}
                        </div>
                    </section>

                    <section className="candidate-details-section">
                        <div className="candidate-section-head">
                            <h4>Member Profile Record</h4>
                            <span className="candidate-section-meta">
                                {profile ? `Member #${profile.id}` : 'Guest / Unlinked'}
                            </span>
                        </div>
                        {profile ? (
                            <div className="candidate-kv-grid">
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">Account Name</span>
                                    <span className="candidate-kv-value">{profile.name || '—'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">Account Email</span>
                                    <span className="candidate-kv-value">{profile.email || '—'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">Current Roll Number</span>
                                    <span className="candidate-kv-value">{profile.rollNumber || 'Not provided'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">Current Branch</span>
                                    <span className="candidate-kv-value">
                                        {profile.branch ? formatBranchLabel(profile.branch) : 'Not provided'}
                                    </span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">HackerRank ID</span>
                                    <span className="candidate-kv-value">{profile.hackerRankId || '—'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">LeetCode ID</span>
                                    <span className="candidate-kv-value">{profile.leetcodeId || '—'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">Codeforces ID</span>
                                    <span className="candidate-kv-value">{profile.codeforcesId || '—'}</span>
                                </div>
                                <div className="candidate-kv-item">
                                    <span className="candidate-kv-label">GitHub</span>
                                    <span className="candidate-kv-value">{profile.githubProfileId || '—'}</span>
                                </div>
                                <div className="candidate-kv-item candidate-kv-wide">
                                    <span className="candidate-kv-label">Domains of Interest</span>
                                    <span className="candidate-kv-value">
                                        {Array.isArray(profile.domains) && profile.domains.length > 0
                                            ? profile.domains.join(', ')
                                            : '—'}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <p className="candidate-empty-note">
                                This entry came from a guest event submission and is not linked to a website member profile.
                            </p>
                        )}
                    </section>
                </div>

                <div className="admin-modal-footer">
                    <button type="button" className="btn-modal-cancel" onClick={onClose}>
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
