import { useEffect, useRef, useState } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import { apiRequest } from '../../lib/api';
import './account.css';

const DOMAINS = ['CP/DSA', 'Development', 'Design'];

function navigate(path) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
}

function candidateFields(member) {
    return {
        name: member.name || '',
        hackerRankId: member.hackerRankId || '',
        leetcodeId: member.leetcodeId || '',
        codeforcesId: member.codeforcesId || '',
        githubProfileId: member.githubProfileId || '',
        domains: member.domains || [],
    };
}

export default function ProfilePage() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [member, setMember] = useState(null);
    const [candidate, setCandidate] = useState(candidateFields({}));
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const fileInput = useRef(null);

    useEffect(() => {
        let mounted = true;
        apiRequest('/api/member/auth/me')
            .then((data) => {
                if (!mounted) return;
                setMember(data.member);
                setCandidate(candidateFields(data.member));
            })
            .catch(() => {
                if (mounted) navigate('/account');
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => { mounted = false; };
    }, []);

    function updateCandidate(field, value) {
        setCandidate((current) => ({ ...current, [field]: value }));
    }

    function toggleDomain(domain) {
        setCandidate((current) => ({
            ...current,
            domains: current.domains.includes(domain)
                ? current.domains.filter((item) => item !== domain)
                : [...current.domains, domain],
        }));
    }

    async function saveCandidateProfile(event) {
        event.preventDefault();
        setError('');
        setNotice('');
        setSaving(true);
        try {
            const data = await apiRequest('/api/member/profile', {
                method: 'PUT',
                body: JSON.stringify(candidate),
            });
            setMember(data.member);
            setCandidate(candidateFields(data.member));
            setNotice('Your candidate profile has been saved.');
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setSaving(false);
        }
    }

    async function uploadAvatar(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        setError('');
        setNotice('');
        const formData = new FormData();
        formData.append('avatar', file);
        setSaving(true);
        try {
            const data = await apiRequest('/api/member/profile/avatar', {
                method: 'PUT',
                body: formData,
            });
            setMember(data.member);
            setNotice('Profile photo updated.');
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setSaving(false);
            event.target.value = '';
        }
    }

    async function removeAvatar() {
        setError('');
        setNotice('');
        setSaving(true);
        try {
            const data = await apiRequest('/api/member/profile/avatar', { method: 'DELETE' });
            setMember(data.member);
            setNotice('Profile photo removed.');
        } catch (requestError) {
            setError(requestError.message);
        } finally {
            setSaving(false);
        }
    }

    async function signOut() {
        try {
            await apiRequest('/api/member/auth/logout', { method: 'POST' });
            navigate('/account');
        } catch (requestError) {
            setError(requestError.message);
        }
    }

    return (
        <>
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/profile" />
            <main className="member-auth-page member-profile-page">
                <div className="login-bg-glow" aria-hidden="true" />
                <section className="member-profile-container">
                    <header className="member-profile-heading">
                        <div>
                            <span className="kicker"><span className="kicker-dot" /> CANDIDATE PROFILE</span>
                            <h1>Your <em>profile.</em></h1>
                        </div>
                        {member && (
                            <button type="button" className="member-secondary-button" onClick={signOut}>
                                Sign out
                            </button>
                        )}
                    </header>

                    {loading ? (
                        <div className="member-auth-card member-auth-status" role="status">Loading your profile…</div>
                    ) : member ? (
                        <>
                            {error && <div className="login-alert error" role="alert">{error}</div>}
                            {notice && <div className="login-alert success" role="status">{notice}</div>}

                            <section className="member-profile-card">
                                <div className="member-avatar-section">
                                    <img
                                        className="member-avatar"
                                        src={member.avatar || '/assets/shared/iet-bit-mesra.svg'}
                                        alt={`${member.name}'s profile`}
                                    />
                                    <div>
                                        <h2>{member.name}</h2>
                                        <p>{member.email}</p>
                                        <div className="member-avatar-actions">
                                            <button type="button" className="member-secondary-button" onClick={() => fileInput.current?.click()} disabled={saving}>
                                                Upload photo
                                            </button>
                                            {member.avatar && (
                                                <button type="button" className="member-text-button" onClick={removeAvatar} disabled={saving}>
                                                    Remove
                                                </button>
                                            )}
                                            <input
                                                ref={fileInput}
                                                className="member-file-input"
                                                type="file"
                                                accept="image/jpeg,image/png,image/webp"
                                                onChange={uploadAvatar}
                                                aria-label="Choose a profile photo"
                                            />
                                        </div>
                                        <small>JPEG, PNG or WebP, up to 2 MB.</small>
                                    </div>
                                </div>

                                <form className="member-profile-form" onSubmit={saveCandidateProfile}>
                                    <h2>Candidate details</h2>
                                    <label className="form-label" htmlFor="profile-name">Full name</label>
                                    <input id="profile-name" className="member-profile-input" value={candidate.name} onChange={(event) => updateCandidate('name', event.target.value)} maxLength="150" required />

                                    <label className="form-label" htmlFor="profile-hacker-rank">HackerRank ID <span aria-hidden="true">*</span></label>
                                    <input id="profile-hacker-rank" className="member-profile-input" value={candidate.hackerRankId} onChange={(event) => updateCandidate('hackerRankId', event.target.value)} maxLength="100" required />
                                    <small>Required for recruitment registration.</small>

                                    <label className="form-label" htmlFor="profile-leetcode">LeetCode ID</label>
                                    <input id="profile-leetcode" className="member-profile-input" value={candidate.leetcodeId} onChange={(event) => updateCandidate('leetcodeId', event.target.value)} maxLength="255" />

                                    <label className="form-label" htmlFor="profile-codeforces">Codeforces ID</label>
                                    <input id="profile-codeforces" className="member-profile-input" value={candidate.codeforcesId} onChange={(event) => updateCandidate('codeforcesId', event.target.value)} maxLength="255" />

                                    <label className="form-label" htmlFor="profile-github">GitHub username or profile URL</label>
                                    <input id="profile-github" className="member-profile-input" value={candidate.githubProfileId} onChange={(event) => updateCandidate('githubProfileId', event.target.value)} maxLength="255" />

                                    <fieldset className="member-domain-fieldset">
                                        <legend className="form-label">Domains of interest</legend>
                                        <div className="member-domain-options">
                                            {DOMAINS.map((domain) => (
                                                <label className="member-domain-option" key={domain}>
                                                    <input
                                                        type="checkbox"
                                                        checked={candidate.domains.includes(domain)}
                                                        onChange={() => toggleDomain(domain)}
                                                    />
                                                    <span>{domain}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </fieldset>

                                    <button className="member-secondary-button" type="submit" disabled={saving}>
                                        {saving ? 'Saving…' : 'Save candidate profile'}
                                    </button>
                                </form>
                            </section>
                        </>
                    ) : null}
                </section>
            </main>
            <Footer />
        </>
    );
}
