import { useState } from 'react';
import { apiRequest } from '../../../lib/api';

export default function AdminAccountForm() {
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    async function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        setSaving(true);
        setNotice('');
        setError('');

        try {
            const { admin } = await apiRequest('/api/admin/accounts', {
                method: 'POST',
                body: JSON.stringify({
                    name: fields.get('name'),
                    email: fields.get('email'),
                    password: fields.get('password'),
                    adminLevel: Number(fields.get('adminLevel')),
                }),
            });
            form.reset();
            setNotice(`Created an L${admin.adminLevel} administrator account for ${admin.email}.`);
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <details className="admin-events-list-section">
            <summary>Create administrator account</summary>
            <form className="login-form" onSubmit={submit}>
                <div className="form-grid-2">
                    <div className="form-field">
                        <label htmlFor="new-admin-name">Full name</label>
                        <input className="admin-input" id="new-admin-name" name="name" maxLength={150} required />
                    </div>
                    <div className="form-field">
                        <label htmlFor="new-admin-email">College email</label>
                        <input className="admin-input" id="new-admin-email" name="email" type="email" maxLength={254} required />
                    </div>
                    <div className="form-field">
                        <label htmlFor="new-admin-password">Initial password</label>
                        <input className="admin-input" id="new-admin-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required />
                    </div>
                    <div className="form-field">
                        <label htmlFor="new-admin-level">Access level</label>
                        <select className="admin-input" id="new-admin-level" name="adminLevel" defaultValue="2">
                            <option value="2">L2 · View events and registrations</option>
                            <option value="1">L1 · Manage events and create administrators</option>
                        </select>
                    </div>
                </div>
                {notice && <p role="status">{notice}</p>}
                {error && <p className="admin-form-alert error" role="alert">{error}</p>}
                <div>
                    <button className="btn-create-event" type="submit" disabled={saving}>
                        {saving ? 'Creating account…' : 'Create administrator'}
                    </button>
                </div>
            </form>
        </details>
    );
}
