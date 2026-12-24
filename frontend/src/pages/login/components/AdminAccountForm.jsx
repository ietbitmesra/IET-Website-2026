import { useCallback, useState } from 'react';
import { apiRequest } from '../../../lib/api';

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72;

function utf8ByteLength(value) {
    return new TextEncoder().encode(String(value ?? '')).length;
}

export default function AdminAccountForm({ currentAdminId }) {
    const [expanded, setExpanded] = useState(false);
    const [saving, setSaving] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    const [admins, setAdmins] = useState([]);
    const [selectedLevel, setSelectedLevel] = useState(2);
    const [listLoading, setListLoading] = useState(false);
    const [listError, setListError] = useState('');

    const loadAdmins = useCallback(async () => {
        setListLoading(true);
        setListError('');
        try {
            const data = await apiRequest('/api/admin/accounts');
            if (data?.success && Array.isArray(data.admins)) {
                setAdmins(data.admins);
            }
        } catch (requestError) {
            setListError(requestError.message || 'Failed to load administrators.');
        } finally {
            setListLoading(false);
        }
    }, []);

    function togglePanel() {
        const next = !expanded;
        setExpanded(next);
        if (next) {
            loadAdmins();
        }
    }

    async function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const name = String(fields.get('name') ?? '').trim();
        const email = String(fields.get('email') ?? '').trim();
        const password = String(fields.get('password') ?? '');
        const confirmPassword = String(fields.get('confirmPassword') ?? '');
        const adminLevel = Number(selectedLevel);

        setNotice('');
        setError('');

        if (password.length < MIN_PASSWORD_LENGTH || utf8ByteLength(password) > MAX_PASSWORD_BYTES) {
            setError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters and at most ${MAX_PASSWORD_BYTES} bytes.`);
            return;
        }
        if (password !== confirmPassword) {
            setError('Password and confirmation do not match.');
            return;
        }

        setSaving(true);
        try {
            const { admin } = await apiRequest('/api/admin/accounts', {
                method: 'POST',
                body: JSON.stringify({
                    name,
                    email,
                    password,
                    confirmPassword,
                    adminLevel,
                }),
            });
            form.reset();
            setSelectedLevel(2);
            setNotice(`Created an L${admin.adminLevel} administrator account for ${admin.email}.`);
            loadAdmins();
        } catch (requestError) {
            setError(requestError.message || 'Failed to create administrator.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="admin-events-list-section admin-access-section" aria-label="Administrator access management">
            <div className="admin-access-header">
                <div>
                    <span className="kicker">ACCESS MANAGEMENT · L1 ONLY</span>
                    <h3>Administrators</h3>
                </div>
                <button
                    type="button"
                    className="btn-view-site"
                    aria-expanded={expanded}
                    onClick={togglePanel}
                >
                    {expanded ? 'Hide Panel' : 'Manage Admins'}
                </button>
            </div>

            {expanded && (
                <div className="admin-access-body">
                    <form className="admin-access-form" onSubmit={submit}>
                        <div className={`admin-level-fixed ${selectedLevel === 1 ? 'is-l1' : ''}`}>
                            <span className={`admin-role-badge admin-role-badge-l${selectedLevel}`}>
                                L{selectedLevel}
                            </span>
                            <span>
                                {selectedLevel === 1
                                    ? 'Full administrator access: manage events, registrations, and create L1 or L2 administrators.'
                                    : 'Read-only access to view events and registrations.'}
                            </span>
                        </div>

                        <div className="form-grid-2">
                            <div className="form-field">
                                <label htmlFor="new-admin-name">Full name</label>
                                <input
                                    className="admin-input"
                                    id="new-admin-name"
                                    name="name"
                                    maxLength={150}
                                    placeholder="e.g. Ananya Sharma"
                                    disabled={saving}
                                    required
                                />
                            </div>
                            <div className="form-field">
                                <label htmlFor="new-admin-email">College email</label>
                                <input
                                    className="admin-input"
                                    id="new-admin-email"
                                    name="email"
                                    type="email"
                                    maxLength={254}
                                    placeholder="btech10xxx.25@bitmesra.ac.in"
                                    disabled={saving}
                                    required
                                />
                            </div>
                            <div className="form-field admin-field-span-2">
                                <label htmlFor="new-admin-level">Access level</label>
                                <select
                                    className="admin-input admin-select"
                                    id="new-admin-level"
                                    name="adminLevel"
                                    value={selectedLevel}
                                    onChange={(e) => setSelectedLevel(Number(e.target.value))}
                                    disabled={saving}
                                >
                                    <option value={2}>L2 · Read-only (view events and registrations)</option>
                                    <option value={1}>L1 · Full access (manage events and create L1/L2 admins)</option>
                                </select>
                            </div>
                            <div className="form-field">
                                <label htmlFor="new-admin-password">Initial password</label>
                                <div className="admin-password-field">
                                    <input
                                        className="admin-input"
                                        id="new-admin-password"
                                        name="password"
                                        type={showPassword ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        minLength={MIN_PASSWORD_LENGTH}
                                        disabled={saving}
                                        required
                                    />
                                    <button
                                        type="button"
                                        className="admin-password-toggle"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        aria-label={showPassword ? 'Hide initial password' : 'Show initial password'}
                                    >
                                        {showPassword ? 'Hide' : 'Show'}
                                    </button>
                                </div>
                                <span className="admin-field-hint">
                                    Min {MIN_PASSWORD_LENGTH} chars, max {MAX_PASSWORD_BYTES} bytes. They can change it in their dashboard.
                                </span>
                            </div>
                            <div className="form-field">
                                <label htmlFor="new-admin-confirm-password">Confirm password</label>
                                <input
                                    className="admin-input"
                                    id="new-admin-confirm-password"
                                    name="confirmPassword"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    minLength={MIN_PASSWORD_LENGTH}
                                    disabled={saving}
                                    required
                                />
                            </div>
                        </div>

                        {notice && (
                            <div className="admin-form-alert success" role="status">
                                ✓ {notice}
                            </div>
                        )}
                        {error && (
                            <div className="admin-form-alert error" role="alert">
                                ⚠ {error}
                            </div>
                        )}

                        <div className="admin-access-actions">
                            <button className="btn-create-event" type="submit" disabled={saving}>
                                {saving ? 'Creating account…' : `+ Add L${selectedLevel} Administrator`}
                            </button>
                        </div>
                    </form>

                    <div className="admin-directory">
                        <div className="admin-directory-head">
                            <h4>Current Administrators ({admins.length})</h4>
                            <button
                                type="button"
                                className="refresh-btn"
                                onClick={loadAdmins}
                                disabled={listLoading}
                            >
                                ↻ Refresh
                            </button>
                        </div>

                        {listLoading ? (
                            <p className="admin-field-hint">Loading administrators…</p>
                        ) : listError ? (
                            <div className="admin-form-alert error" role="alert">⚠ {listError}</div>
                        ) : admins.length === 0 ? (
                            <p className="admin-field-hint">No administrator accounts found.</p>
                        ) : (
                            <div className="admin-directory-list">
                                {admins.map((item) => (
                                    <div className="admin-directory-row" key={item.id}>
                                        <div className="admin-directory-identity">
                                            <strong>
                                                {item.name}
                                                {String(item.id) === String(currentAdminId) && (
                                                    <span className="admin-self-tag">You</span>
                                                )}
                                            </strong>
                                            <span className="admin-directory-email">{item.email}</span>
                                        </div>
                                        <div className="admin-directory-meta">
                                            <span className={`admin-role-badge admin-role-badge-l${item.adminLevel}`}>
                                                L{item.adminLevel}
                                            </span>
                                            <span className={`admin-active-pill ${item.isActive ? 'is-active' : 'is-inactive'}`}>
                                                {item.isActive ? 'Active' : 'Inactive'}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
