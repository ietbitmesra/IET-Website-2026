import { useState } from 'react';
import Arrow from '../../../components/Arrow';
import { apiRequest } from '../../../lib/api';

export default function AdminSignInForm({ onSignIn }) {
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    async function signIn(event) {
        event.preventDefault();
        setError('');
        setLoading(true);
        const fields = new FormData(event.currentTarget);
        try {
            const data = await apiRequest('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({
                    email: fields.get('email'),
                    password: fields.get('password'),
                }),
            });
            window.dispatchEvent(new CustomEvent('iet-auth-change', { detail: data.admin }));
            onSignIn(data.admin);
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <form className="login-form" onSubmit={signIn}>
            {error && <div className="login-alert error" role="alert">{error}</div>}
            <div className="form-group">
                <label className="form-label" htmlFor="admin-email">College email</label>
                <input className="member-profile-input" id="admin-email" name="email" type="email" autoComplete="username" required />
            </div>
            <div className="form-group">
                <label className="form-label" htmlFor="admin-password">Password</label>
                <input className="member-profile-input" id="admin-password" name="password" type="password" autoComplete="current-password" required />
            </div>
            <button className="login-submit-btn" type="submit" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in as administrator'} <Arrow />
            </button>
        </form>
    );
}
