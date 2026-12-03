import { useCallback, useEffect, useRef, useState } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import PaginationBar from '../../components/PaginationBar';
import { apiRequest } from '../../lib/api';
import {
    getEventReturnPath,
    hasRecruitmentProfile,
    isValidBranchCode,
    isValidRollNumber,
    normalizeBranchCode,
    normalizeRollNumber,
} from '../../lib/memberProfile';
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
        rollNumber: member.rollNumber || '',
        branch: member.branch || '',
        leetcodeId: member.leetcodeId || '',
        codeforcesId: member.codeforcesId || '',
        githubProfileId: member.githubProfileId || '',
        domains: member.domains || [],
    };
}

export default function ProfilePage() {
    const [nextPath] = useState(getEventReturnPath);
    const [menuOpen, setMenuOpen] = useState(false);
    const [member, setMember] = useState(null);
    const [candidate, setCandidate] = useState(candidateFields({}));
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [myRegistrations, setMyRegistrations] = useState([]);
    const [regPage, setRegPage] = useState(1);
    const [regPagination, setRegPagination] = useState({
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
    });
    const [regLoading, setRegLoading] = useState(false);
    const [regError, setRegError] = useState('');
    const fileInput = useRef(null);

    const loadMyRegistrations = useCallback(async (targetPage = regPage) => {
        setRegLoading(true);
        setRegError('');
        try {
            const regRes = await apiRequest(`/api/member/registrations?page=${targetPage}&limit=10`);
            if (regRes?.success) {
                const rows = Array.isArray(regRes.registrations) ? regRes.registrations : [];
                setMyRegistrations(rows);
                setRegPagination(
                    regRes.pagination || {
                        page: targetPage,
                        limit: 10,
                        total: rows.length,
                        totalPages: 1,
                        hasNext: false,
                        hasPrev: false,
                    }
                );
            }
        } catch (requestError) {
            setRegError(requestError.message || 'Failed to load your event registrations.');
        } finally {
            setRegLoading(false);
        }
    }, [regPage]);

    useEffect(() => {
        let mounted = true;
        apiRequest('/api/member/auth/me')
            .then((data) => {
                if (!mounted) return;
                setMember(data.member);
                setCandidate(candidateFields(data.member));
                window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
                loadMyRegistrations();
            })
            .catch(() => {
                if (mounted) navigate(nextPath ? `/account?next=${encodeURIComponent(nextPath)}` : '/account');
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => { mounted = false; };
    }, [loadMyRegistrations, nextPath]);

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

        const normalizedRoll = normalizeRollNumber(candidate.rollNumber);
        const normalizedBranch = normalizeBranchCode(candidate.branch);

        if (!normalizedRoll && member?.rollNumber) {
            setError('Roll Number cannot be cleared once set. Enter a valid Roll Number in the format BTECH/10XXX/2X.');
            return;
        }
        if (normalizedRoll && !isValidRollNumber(normalizedRoll)) {
            setError('Enter a valid Roll Number in the format BTECH/10XXX/2X (for example, BTECH/10555/25).');
            return;
        }
        if (!normalizedBranch && member?.branch) {
            setError('Branch cannot be cleared once set. Please select your branch.');
            return;
        }
        if (normalizedBranch && !isValidBranchCode(normalizedBranch)) {
            setError('Please select a valid branch.');
            return;
        }

        const payload = {
            ...candidate,
            rollNumber: normalizedRoll,
            branch: normalizedBranch,
        };

        setSaving(true);
        try {
            const data = await apiRequest('/api/member/profile', {
                method: 'PUT',
                body: JSON.stringify(payload),
            });
            setMember(data.member);
            setCandidate(candidateFields(data.member));
            window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
            if (nextPath && hasRecruitmentProfile(data.member)) {
                navigate(nextPath);
                return;
            }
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
            window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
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
            window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: data.member }));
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
            window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: null }));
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
                                    {nextPath && <p>Save your profile to continue to the event.</p>}
                                    <label className="form-label" htmlFor="profile-name">Full name</label>
                                    <input id="profile-name" className="member-profile-input" value={candidate.name} onChange={(event) => updateCandidate('name', event.target.value)} maxLength="150" required />

                                    <label className="form-label" htmlFor="profile-hacker-rank">HackerRank ID <span aria-hidden="true">*</span></label>
                                    <input id="profile-hacker-rank" className="member-profile-input" value={candidate.hackerRankId} onChange={(event) => updateCandidate('hackerRankId', event.target.value)} maxLength="100" required />
                                    <small>Required for recruitment registration.</small>

                                    <label className="form-label" htmlFor="profile-roll-number">Roll Number {(nextPath || member?.rollNumber) ? <span aria-hidden="true">*</span> : null}</label>
                                    <input
                                        id="profile-roll-number"
                                        className="member-profile-input"
                                        value={candidate.rollNumber}
                                        onChange={(event) => updateCandidate('rollNumber', event.target.value)}
                                        placeholder="BTECH/10555/25"
                                        maxLength="20"
                                        required={Boolean(nextPath || member?.rollNumber)}
                                    />
                                    <small>Format: BTECH/10XXX/2X (for example, BTECH/10555/25).</small>

                                    <label className="form-label" htmlFor="profile-branch">Branch {(nextPath || member?.branch) ? <span aria-hidden="true">*</span> : null}</label>
                                    <input
                                        id="profile-branch"
                                        className="member-profile-input"
                                        type="text"
                                        maxLength="100"
                                        placeholder="e.g., CSE, ECE, Chemical Engineering"
                                        value={candidate.branch}
                                        onChange={(event) => updateCandidate('branch', event.target.value)}
                                        required={Boolean(nextPath || member?.branch)}
                                    />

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
                                        {saving ? 'Saving…' : nextPath ? 'Save and continue' : 'Save profile'}
                                    </button>
                                </form>
                            </section>

                            <section className="member-profile-card member-registrations-card" aria-labelledby="my-registrations-heading">
                                <div className="member-registrations-head">
                                    <div>
                                        <span className="kicker"><span className="kicker-dot" /> EVENT PASSES</span>
                                        <h2 id="my-registrations-heading">My Registrations</h2>
                                    </div>
                                    <button
                                        type="button"
                                        className="member-secondary-button"
                                        onClick={() => navigate('/events')}
                                    >
                                        Browse Events ↗
                                    </button>
                                </div>

                                {regLoading ? (
                                    <p className="member-form-description">Loading your event registrations…</p>
                                ) : regError ? (
                                    <div className="login-alert error" role="alert">
                                        <p style={{ margin: '0 0 0.65rem' }}>{regError}</p>
                                        <button
                                            type="button"
                                            className="member-secondary-button"
                                            onClick={loadMyRegistrations}
                                        >
                                            Retry
                                        </button>
                                    </div>
                                ) : myRegistrations.length === 0 ? (
                                    <div className="member-registrations-empty">
                                        <p className="member-form-description" style={{ margin: 0 }}>
                                            You have not registered for any club events yet. Visit an active event page to register with one click.
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="member-registrations-list">
                                            {myRegistrations.map((item) => (
                                                <article key={item.registrationId} className="member-registration-item">
                                                    <div className="member-registration-top">
                                                        <span className="member-reg-type-pill">
                                                            {item.event?.event_type || 'Event'}
                                                        </span>
                                                        <span className="member-reg-pass-pill">
                                                            #REG-{item.registrationId}
                                                        </span>
                                                    </div>
                                                    <h3>
                                                        <a
                                                            href={`/events/${item.event?.slug}`}
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                navigate(`/events/${item.event?.slug}`);
                                                            }}
                                                        >
                                                            {item.event?.title}
                                                        </a>
                                                    </h3>
                                                    <p className="member-reg-meta">
                                                        {item.event?.event_date}
                                                        {item.event?.event_time ? ` · ${item.event.event_time}` : ''}
                                                        {item.event?.venue ? ` · ${item.event.venue}` : ''}
                                                    </p>
                                                    <div className="member-reg-footer">
                                                        <span className="member-reg-status">
                                                            {item.event?.display_state || 'Registered'}
                                                        </span>
                                                        <span className="member-reg-date">
                                                            Registered {new Date(item.registeredAt).toLocaleDateString()}
                                                        </span>
                                                    </div>
                                                </article>
                                            ))}
                                        </div>
                                        {regPagination.totalPages > 1 && (
                                            <PaginationBar
                                                pagination={regPagination}
                                                loading={regLoading}
                                                showLimitSelector={false}
                                                onPageChange={(nextPage) => {
                                                    setRegPage(nextPage);
                                                    loadMyRegistrations(nextPage);
                                                }}
                                            />
                                        )}
                                    </>
                                )}
                            </section>
                        </>
                    ) : null}
                </section>
            </main>
            <Footer />
        </>
    );
}
