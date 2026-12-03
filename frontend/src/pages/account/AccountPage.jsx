import { useEffect, useState } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import Arrow from '../../components/Arrow';
import { apiRequest, API_BASE_URL } from '../../lib/api';
import { getEventReturnPath } from '../../lib/memberProfile';
import AdminSignInForm from '../login/components/AdminSignInForm';
import './account.css';

function navigate(path) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
}

function getQueryErrorMessage() {
    const params = new URLSearchParams(window.location.search);
    const errorCode = params.get('error');
    if (errorCode === 'admin_email_forbidden') {
        return 'This email belongs to an administrator account and cannot be used for candidate registration or OAuth sign-in. Use the administrator sign-in option.';
    }
    if (errorCode === 'registration_required') {
        return 'No account was found. Create an account first.';
    }
    if (errorCode === 'oauth_unavailable') {
        return 'That sign-in provider is not configured yet.';
    }
    if (errorCode === 'oauth_failed') {
        return 'Sign-in with that provider failed. Please try again.';
    }
    return '';
}

export default function AccountPage() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [mode, setMode] = useState(() => {
        const query = new URLSearchParams(window.location.search);
        return query.get('mode') === 'login' || query.get('error') === 'admin_email_forbidden' ? 'login' : 'register';
    });
    const [loadingProvider, setLoadingProvider] = useState(null);
    const loading = Boolean(loadingProvider);
    const [checking, setChecking] = useState(true);
    const [member, setMember] = useState(null);
    const [adminUser, setAdminUser] = useState(null);
    const [error, setError] = useState(getQueryErrorMessage);
    const [nextPath] = useState(getEventReturnPath);

    useEffect(() => {
        let mounted = true;
        apiRequest('/api/auth/session')
            .then((data) => {
                if (!mounted) return;
                if (data?.authenticated && data.role === 'candidate' && data.member) {
                    setAdminUser(null);
                    window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
                    if (nextPath) {
                        navigate(nextPath);
                        return;
                    }
                    setMember(data.member);
                    return;
                }
                if (data?.authenticated && data.role === 'admin' && data.admin) {
                    setMember(null);
                    setAdminUser(data.admin);
                    return;
                }
                setMember(null);
                setAdminUser(null);
            })
            .catch(() => { })
            .finally(() => {
                if (mounted) setChecking(false);
            });

        const handleMemberAuthChange = (e) => {
            if (e?.detail === null) {
                setMember(null);
            } else if (e?.detail) {
                setAdminUser(null);
                setMember(e.detail);
            }
        };

        const handleAdminAuthChange = (e) => {
            if (e?.detail === null) {
                setAdminUser(null);
            } else if (e?.detail && e.detail.role === 'admin') {
                setMember(null);
                setAdminUser(e.detail);
            }
        };

        const handlePageShow = () => {
            setLoadingProvider(null);
        };

        window.addEventListener('iet-member-auth-change', handleMemberAuthChange);
        window.addEventListener('iet-auth-change', handleAdminAuthChange);
        window.addEventListener('pageshow', handlePageShow);
        return () => {
            mounted = false;
            window.removeEventListener('iet-member-auth-change', handleMemberAuthChange);
            window.removeEventListener('iet-auth-change', handleAdminAuthChange);
            window.removeEventListener('pageshow', handlePageShow);
        };
    }, [nextPath]);

    async function beginOAuth(provider) {
        setError('');
        setLoadingProvider(provider);
        try {
            if (mode === 'register') {
                const data = await apiRequest(`/api/member/auth/oauth/${provider}/register`, {
                    method: 'POST',
                    body: JSON.stringify({ next: nextPath }),
                });
                window.location.assign(data.authorizationUrl);
                return;
            }
            const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : '';
            window.location.assign(`${API_BASE_URL}/api/member/auth/oauth/${provider}${nextQuery}`);
        } catch (requestError) {
            setError(requestError.message || 'Unable to start registration. Please try again.');
            setLoadingProvider(null);
        }
    }

    return (
        <>
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/account" />
            <main className="member-auth-page">
                <div className="login-bg-glow" aria-hidden="true" />
                <div className="login-bg-grid" aria-hidden="true" />
                <section className="member-auth-container">
                    <header className="login-header">
                        <span className="kicker"><span className="kicker-dot" /> IET BIT MESRA</span>
                        <h1>{mode === 'register' ? <>Create your <em>account.</em></> : <>Welcome <em>back.</em></>}</h1>
                        <p>{mode === 'register'
                            ? 'Create your website account with Google or GitHub, then set up your profile.'
                            : 'Sign in to your IET account.'}</p>
                    </header>

                    {checking ? (
                        <div className="member-auth-card member-auth-status" role="status">Checking your account…</div>
                    ) : adminUser ? (
                        <div className="member-auth-card member-auth-status" role="status">
                            <p>
                                You are signed in as administrator <strong>{adminUser.name || adminUser.email}</strong>.
                            </p>
                            <button className="login-submit-btn" type="button" onClick={() => navigate('/login')}>
                                Go to Admin Dashboard <Arrow />
                            </button>
                        </div>
                    ) : member ? (
                        <div className="member-auth-card member-auth-status">
                            <p>You are signed in as <strong>{member.name}</strong>.</p>
                            <button className="login-submit-btn" type="button" onClick={() => navigate('/profile')}>
                                My Profile <Arrow />
                            </button>
                        </div>
                    ) : (
                        <div className="member-auth-card">
                            <div className="member-auth-tabs" role="tablist" aria-label="Registration or sign in">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={mode === 'register'}
                                    className={mode === 'register' ? 'active' : ''}
                                    onClick={() => { setMode('register'); setError(''); }}
                                >
                                    Register
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={mode === 'login'}
                                    className={mode === 'login' ? 'active' : ''}
                                    onClick={() => { setMode('login'); setError(''); }}
                                >
                                    Sign in
                                </button>
                            </div>

                            {error && <div id="account-form-error" className="login-alert error" role="alert">{error}</div>}

                            <div className="member-oauth-actions">
                                <button type="button" className="member-oauth-button" onClick={() => beginOAuth('google')} disabled={loading}>
                                    <span className="oauth-provider-mark google-mark" aria-hidden="true">G</span>
                                    {loadingProvider === 'google' ? 'Please wait…' : mode === 'register' ? 'Register with Google' : 'Continue with Google'}
                                </button>
                                <button type="button" className="member-oauth-button" onClick={() => beginOAuth('github')} disabled={loading}>
                                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                        <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.67-3.76-1.32-3.76-1.32-.51-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.34 2.98 3.34 2.28.1-.72.39-1.2.7-1.48-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.62 5.23-5.11 5.51.4.35.75 1.02.75 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
                                    </svg>
                                    {loadingProvider === 'github' ? 'Please wait…' : mode === 'register' ? 'Register with GitHub' : 'Continue with GitHub'}
                                </button>
                            </div>

                            {mode === 'login' && (
                                <details className="member-admin-note" open={new URLSearchParams(window.location.search).get('admin') === '1'}>
                                    <summary>Administrator sign-in</summary>
                                    <AdminSignInForm onSignIn={() => navigate('/login')} />
                                </details>
                            )}
                        </div>
                    )}
                </section>
            </main>
            <Footer />
        </>
    );
}
