import { useEffect, useState } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import Arrow from '../../components/Arrow';
import { apiRequest, API_BASE_URL } from '../../lib/api';
import {
    isValidBranchCode,
    isValidRollNumber,
    normalizeBranchCode,
    normalizeRollNumber,
} from '../../lib/memberProfile';
import './account.css';

function navigate(path) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
}

function getQueryMessage() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error') === 'registration_required') return 'No account was found. Register first with your HackerRank ID.';
    if (params.get('error') === 'oauth_unavailable') return 'That sign-in provider is not configured yet.';
    if (params.get('error') === 'oauth_failed') return 'Sign-in with that provider failed. Please try again.';
    return '';
}

function getSafeNextPath() {
    const raw = new URLSearchParams(window.location.search).get('next');
    if (!raw) return '';
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
        return '';
    }
    if (trimmed === '/profile' || trimmed === '/events' || /^\/events\/[a-zA-Z0-9_-]+$/.test(trimmed)) {
        return trimmed;
    }
    return '';
}

export default function AccountPage() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [mode, setMode] = useState('register');
    const [hackerRankId, setHackerRankId] = useState('');
    const [rollNumber, setRollNumber] = useState('');
    const [branch, setBranch] = useState('');
    const [loadingProvider, setLoadingProvider] = useState(null);
    const loading = Boolean(loadingProvider);
    const [checking, setChecking] = useState(true);
    const [member, setMember] = useState(null);
    const [error, setError] = useState('');
    const [notice] = useState(getQueryMessage);
    const [nextPath] = useState(getSafeNextPath);

    useEffect(() => {
        let mounted = true;
        apiRequest('/api/member/auth/me')
            .then((data) => {
                if (!mounted || !data.success) return;
                window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
                if (nextPath) {
                    navigate(nextPath);
                    return;
                }
                setMember(data.member);
            })
            .catch(() => { })
            .finally(() => {
                if (mounted) setChecking(false);
            });

        const handleMemberAuthChange = (e) => {
            if (e?.detail === null) {
                setMember(null);
            } else if (e?.detail) {
                setMember(e.detail);
            }
        };

        const handlePageShow = () => {
            setLoadingProvider(null);
        };

        window.addEventListener('iet-member-auth-change', handleMemberAuthChange);
        window.addEventListener('pageshow', handlePageShow);
        return () => {
            mounted = false;
            window.removeEventListener('iet-member-auth-change', handleMemberAuthChange);
            window.removeEventListener('pageshow', handlePageShow);
        };
    }, [nextPath]);

    async function beginOAuth(provider) {
        setError('');
        const normalizedRoll = normalizeRollNumber(rollNumber);
        const normalizedBranch = normalizeBranchCode(branch);
        if (mode === 'register') {
            if (!hackerRankId.trim()) {
                setError('Enter your HackerRank ID before registering.');
                return;
            }
            if (!isValidRollNumber(normalizedRoll)) {
                setError('Enter a valid Roll Number in the format BTECH/10XXX/2X (for example, BTECH/10555/25).');
                return;
            }
            if (!isValidBranchCode(normalizedBranch)) {
                setError('Enter your branch before registering.');
                return;
            }
        }

        setLoadingProvider(provider);
        try {
            if (mode === 'register') {
                const data = await apiRequest(`/api/member/auth/oauth/${provider}/register`, {
                    method: 'POST',
                    body: JSON.stringify({
                        hackerRankId: hackerRankId.trim(),
                        rollNumber: normalizedRoll,
                        branch: normalizedBranch,
                        ...(nextPath ? { next: nextPath } : {}),
                    }),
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
                        <span className="kicker"><span className="kicker-dot" /> IET RECRUITMENT</span>
                        <h1>{mode === 'register' ? <>Recruitment <em>registration.</em></> : <>Welcome <em>back.</em></>}</h1>
                        <p>{mode === 'register'
                            ? 'Enter your HackerRank ID, then register securely with Google or GitHub.'
                            : 'Sign in with the Google or GitHub account linked to your registration.'}</p>
                    </header>

                    {checking ? (
                        <div className="member-auth-card member-auth-status" role="status">Checking your registration…</div>
                    ) : member ? (
                        <div className="member-auth-card member-auth-status">
                            <p>You are signed in as <strong>{member.name}</strong>.</p>
                            <button className="login-submit-btn" type="button" onClick={() => navigate('/profile')}>
                                Complete candidate profile <Arrow />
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

                            {error && <div className="login-alert error" role="alert">{error}</div>}
                            {notice && <div className="login-alert success" role="status">{notice}</div>}

                            {mode === 'register' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label" htmlFor="hacker-rank-id">HackerRank ID <span aria-hidden="true">*</span></label>
                                        <div className="input-wrapper">
                                            <input
                                                id="hacker-rank-id"
                                                className="login-input member-input"
                                                type="text"
                                                autoComplete="username"
                                                maxLength="100"
                                                value={hackerRankId}
                                                onChange={(event) => setHackerRankId(event.target.value)}
                                                required
                                                disabled={loading}
                                            />
                                        </div>
                                        <span className="form-hint">Required to register for recruitment.</span>
                                    </div>

                                    <div className="form-group">
                                        <label className="form-label" htmlFor="register-roll-number">Roll Number <span aria-hidden="true">*</span></label>
                                        <div className="input-wrapper">
                                            <input
                                                id="register-roll-number"
                                                className="login-input member-input"
                                                type="text"
                                                maxLength="20"
                                                placeholder="BTECH/10XXX/2X"
                                                value={rollNumber}
                                                onChange={(event) => setRollNumber(event.target.value)}
                                                required
                                                disabled={loading}
                                            />
                                        </div>
                                        {/* <span className="form-hint">Format: BTECH/10XXX/2X (for example, BTECH/10555/25).</span> */}
                                    </div>

                                    <div className="form-group">
                                        <label className="form-label" htmlFor="register-branch">Branch <span aria-hidden="true">*</span></label>
                                        <div className="input-wrapper">
                                            <input
                                                id="register-branch"
                                                className="login-input member-input"
                                                type="text"
                                                maxLength="100"
                                                placeholder="e.g., CSE, ECE, Chemical Engineering"
                                                value={branch}
                                                onChange={(event) => setBranch(event.target.value)}
                                                required
                                                disabled={loading}
                                            />
                                        </div>
                                    </div>
                                </>
                            )}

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

                            <p className="member-admin-note">
                                Club administrators? <a href="/login">Go to the admin portal</a>.
                            </p>
                        </div>
                    )}
                </section>
            </main>
            <Footer />
        </>
    );
}
