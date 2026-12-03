import { useState, useEffect, useCallback } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import Arrow from '../../components/Arrow';
import { apiRequest } from '../../lib/api';
import { navigateTo } from '../../lib/navigation';
import { formatBranchLabel, hasRecruitmentProfile } from '../../lib/memberProfile';
import './styles/event-detail.css';

export default function EventDetailPage({ slug }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [event, setEvent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const [member, setMember] = useState(null);
    const [memberLoading, setMemberLoading] = useState(true);
    const [existingRegistration, setExistingRegistration] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState('');
    const [registrationSuccess, setRegistrationSuccess] = useState(null);

    const refreshMemberRegistrationStatus = useCallback(async (targetSlug) => {
        try {
            const statusRes = await apiRequest(
                `/api/member/events/${encodeURIComponent(targetSlug)}/registration`
            );
            if (statusRes?.success && statusRes.registered) {
                setExistingRegistration(statusRes.registration);
            } else {
                setExistingRegistration(null);
            }
        } catch {
            // Do not wipe UI if status probe encounters transient error
        }
    }, []);

    useEffect(() => {
        let isMounted = true;

        async function fetchEventAndMember() {
            try {
                setLoading(true);
                setError(null);
                setRegistrationSuccess(null);
                setFormError('');
                setExistingRegistration(null);

                const [eventResult, memberResult] = await Promise.allSettled([
                    apiRequest(`/api/events/view/${encodeURIComponent(slug)}`),
                    apiRequest('/api/member/auth/me'),
                ]);

                if (!isMounted) return;

                if (eventResult.status === 'fulfilled' && eventResult.value.success && eventResult.value.event) {
                    setEvent(eventResult.value.event);
                } else {
                    const reason = eventResult.status === 'rejected' ? eventResult.reason : null;
                    setError(reason?.message || 'Failed to load event details.');
                }

                if (memberResult.status === 'fulfilled' && memberResult.value?.success && memberResult.value.member) {
                    setMember(memberResult.value.member);
                    await refreshMemberRegistrationStatus(slug);
                } else {
                    setMember(null);
                }
            } finally {
                if (isMounted) {
                    setLoading(false);
                    setMemberLoading(false);
                }
            }
        }

        fetchEventAndMember();

        const handleMemberAuthChange = (e) => {
            if (e?.detail === null) {
                setMember(null);
                setExistingRegistration(null);
                setRegistrationSuccess(null);
                setFormError('');
            } else if (e?.detail) {
                setMember(e.detail);
                refreshMemberRegistrationStatus(slug);
            }
        };

        window.addEventListener('iet-member-auth-change', handleMemberAuthChange);
        return () => {
            isMounted = false;
            window.removeEventListener('iet-member-auth-change', handleMemberAuthChange);
        };
    }, [slug, refreshMemberRegistrationStatus]);

    const isRecruitment = event?.event_type?.toLowerCase() === 'recruitment';
    const needsProfile = isRecruitment && member && !hasRecruitmentProfile(member);
    const registrationLabel = isRecruitment ? 'Register for Recruitment' : 'Register for Event';
    const returnQuery = `next=${encodeURIComponent(`/events/${event?.slug || slug}`)}`;

    const handleOneClickRegister = async () => {
        if (!member) {
            navigateTo(`/account?${returnQuery}`);
            return;
        }

        if (existingRegistration || registrationSuccess) {
            return;
        }

        if (needsProfile) {
            navigateTo(`/profile?${returnQuery}`);
            return;
        }

        setFormError('');
        setSubmitting(true);
        try {
            const res = await apiRequest(
                `/api/member/events/${encodeURIComponent(event?.slug || event?.id || slug)}/register`,
                { method: 'POST' }
            );

            if (res.success) {
                const confirmed = {
                    id: res.registrationId,
                    message: res.message || 'Registration confirmed!',
                    matchedBy: 'member_id',
                };
                setRegistrationSuccess(confirmed);
                setExistingRegistration({
                    id: res.registrationId,
                    created_at: res.registration?.created_at || new Date().toISOString(),
                    matchedBy: 'member_id',
                });
                if (typeof res.registrationCount === 'number') {
                    setEvent((prev) =>
                        prev ? { ...prev, registration_count: res.registrationCount } : prev
                    );
                }
            } else {
                setFormError(res.message || 'Failed to register for this event.');
            }
        } catch (err) {
            setFormError(err.message || 'Something went wrong while registering.');
            if (err.status === 401) {
                setMember(null);
                navigateTo(`/account?${returnQuery}`);
                return;
            }
            if (err.status === 422 && isRecruitment) {
                navigateTo(`/profile?${returnQuery}`);
                return;
            }
            if (err.status === 409) {
                await refreshMemberRegistrationStatus(event?.slug || slug);
            }
        } finally {
            setSubmitting(false);
        }
    };

    const availability = event?.registration_availability || {
        isOpen: false,
        state: 'closed',
        reason: 'Registration is currently closed.',
    };

    return (
        <div className="event-detail-page-wrapper">
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/events" />

            <main className="event-detail-main container">
                {/* Back navigation */}
                <div className="event-detail-back-bar">
                    <button
                        type="button"
                        className="event-back-btn"
                        onClick={() => navigateTo('/events')}
                    >
                        <span className="back-arrow">←</span> All Events
                    </button>
                    <span className="event-detail-breadcrumbs">
                        / EVENTS / <em>{slug}</em>
                    </span>
                </div>

                {loading ? (
                    <div className="event-detail-loading-state">
                        <div className="btn-spinner" style={{ width: 36, height: 36, borderColor: '#a78bfa', borderTopColor: 'transparent' }} />
                        <p>Loading event dossier...</p>
                    </div>
                ) : error || !event ? (
                    <div className="event-detail-error-card">
                        <h2>Event Not Found</h2>
                        <p>{error || "The event you are looking for doesn't exist or is not currently published."}</p>
                        <button
                            type="button"
                            className="button primary"
                            style={{ marginTop: '1rem' }}
                            onClick={() => navigateTo('/events')}
                        >
                            Return to Events Directory
                        </button>
                    </div>
                ) : (
                    <div className="event-detail-layout">
                        {/* Event Hero Info */}
                        <section className="event-detail-hero">
                            <div className="event-detail-meta-pill-row">
                                <span className="event-meta-pill type-pill">{event.event_type}</span>
                                <span
                                    className={`event-meta-pill status-pill ${
                                        availability.isOpen ? 'is-open' : 'is-closed'
                                    }`}
                                >
                                    <span className="status-dot-live" />{' '}
                                    {(event.display_state || event.status || 'PUBLISHED').toUpperCase()}
                                </span>
                            </div>

                            <h1 className="event-detail-title">{event.title}</h1>

                            {event.tagline && (
                                <p className="event-detail-tagline">{event.tagline}</p>
                            )}

                            {/* Key Stats Bar */}
                            <div className="event-detail-stats-bar">
                                <div className="detail-stat-box">
                                    <span className="stat-label">DATE & TIME</span>
                                    <strong className="stat-value">
                                        {event.event_date}
                                        {event.event_time ? ` · ${event.event_time}` : ''}
                                    </strong>
                                </div>
                                <div className="detail-stat-divider" />
                                <div className="detail-stat-box">
                                    <span className="stat-label">VENUE</span>
                                    <strong className="stat-value">{event.venue || 'BIT Mesra'}</strong>
                                </div>
                                <div className="detail-stat-divider" />
                                <div className="detail-stat-box">
                                    <span className="stat-label">REGISTERED</span>
                                    <strong className="stat-value highlight">
                                        {event.registration_count ?? 0}
                                        {event.max_capacity ? ` / ${event.max_capacity}` : ''} participants
                                    </strong>
                                </div>
                            </div>
                        </section>

                        {/* Optional Event Banner */}
                        {event.banner_url && (
                            <div className="event-detail-banner-wrap">
                                <img
                                    src={event.banner_url}
                                    alt={`${event.title} banner poster`}
                                    className="event-detail-banner-img"
                                    onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                    }}
                                />
                            </div>
                        )}

                        <div className="event-detail-columns">
                            {/* Left Column: Full Description */}
                            <div className="event-detail-content-col">
                                <div className="event-desc-card">
                                    <div className="desc-card-header">
                                        <span className="kicker">OVERVIEW & BRIEFING</span>
                                        <h2>About the Event</h2>
                                    </div>
                                    <div className="event-desc-text">
                                        {event.description
                                            .split('\n')
                                            .filter(Boolean)
                                            .map((paragraph, idx) => (
                                                <p key={idx}>{paragraph}</p>
                                            ))}
                                    </div>
                                </div>
                            </div>

                            {/* Right Column: Registration Form or Closed Notice */}
                            <div className="event-detail-register-col" id="register">
                                <div className="event-register-card">
                                    <div className="register-card-header">
                                        <span className="kicker">
                                            {availability.isOpen ? 'SECURE YOUR SEAT' : 'REGISTRATION STATUS'}
                                        </span>
                                        <h3>{isRecruitment ? 'Recruitment Registration' : 'Event Registration'}</h3>
                                        <p>
                                            {availability.isOpen
                                                ? 'Direct entry pass generated upon submission.'
                                                : availability.reason}
                                        </p>
                                    </div>

                                    {!availability.isOpen ? (
                                        <div className="registration-closed-box">
                                            <div className="closed-badge-pill">
                                                {event.display_state || 'Registration Closed'}
                                            </div>
                                            <p className="closed-reason">{availability.reason}</p>
                                            {existingRegistration && (
                                                <div className="reg-id-badge" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                                                    <span>Already Registered:</span>
                                                    <strong>#REG-{existingRegistration.id}</strong>
                                                </div>
                                            )}
                                            {event.registration_start_at && (
                                                <p className="closed-window-meta">
                                                    Window opens: {new Date(event.registration_start_at).toLocaleString()}
                                                </p>
                                            )}
                                            {event.registration_end_at && (
                                                <p className="closed-window-meta">
                                                    Window closes: {new Date(event.registration_end_at).toLocaleString()}
                                                </p>
                                            )}
                                        </div>
                                    ) : memberLoading ? (
                                        <div className="one-click-reg-box">
                                            <p className="one-click-note">Checking your account session...</p>
                                        </div>
                                    ) : existingRegistration || registrationSuccess ? (
                                        <div className="registration-success-box">
                                            <div className="success-badge-icon">✓</div>
                                            <h4>Registration Confirmed!</h4>
                                            <p>
                                                {registrationSuccess?.message ||
                                                    (existingRegistration?.matchedBy === 'email'
                                                        ? `A registration matching ${member?.email} is already recorded for this event.`
                                                        : 'Your account is already registered for this event.')}
                                            </p>
                                            <div className="reg-id-badge">
                                                <span>Pass Reference:</span>
                                                <strong>#REG-{registrationSuccess?.id || existingRegistration?.id}</strong>
                                            </div>
                                            <button
                                                type="button"
                                                className="already-registered-btn"
                                                disabled
                                            >
                                                ✓ Already Registered
                                            </button>
                                            <button
                                                type="button"
                                                className="register-reset-btn"
                                                style={{ marginTop: '0.75rem', width: '100%' }}
                                                onClick={() => navigateTo('/profile')}
                                            >
                                                View My Registrations ↗
                                            </button>
                                        </div>
                                    ) : member ? (
                                        <div className="one-click-reg-box">
                                            {formError && (
                                                <div className="form-alert-error" role="alert" style={{ marginBottom: '0.9rem' }}>
                                                    <span>⚠ {formError}</span>
                                                </div>
                                            )}
                                            <div className="one-click-identity">
                                                <span className="one-click-identity-label">SIGNED IN ACCOUNT</span>
                                                <strong>{member.name}</strong>
                                                <span>{member.email}</span>
                                                {(member.rollNumber || member.branch) && (
                                                    <span>
                                                        {[member.rollNumber, member.branch ? formatBranchLabel(member.branch) : '']
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="one-click-note">
                                                {needsProfile
                                                    ? 'Save your HackerRank ID, roll number, and branch before registering.'
                                                    : 'Your saved profile details will be attached to your registration.'}
                                            </p>
                                            <button
                                                type="button"
                                                className="event-register-submit-btn"
                                                onClick={handleOneClickRegister}
                                                disabled={submitting}
                                            >
                                                {submitting ? (
                                                    <>
                                                        <span className="btn-spinner" />
                                                        <span>Registering...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span>{needsProfile ? 'Complete Profile' : registrationLabel}</span>
                                                        <Arrow />
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="one-click-reg-box">
                                            <p className="one-click-note">
                                                Sign in or register your website account to claim your seat in one click without re-entering details.
                                            </p>
                                            <button
                                                type="button"
                                                className="event-register-submit-btn"
                                                onClick={handleOneClickRegister}
                                            >
                                                <span>{registrationLabel}</span>
                                                <Arrow />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </main>

            <Footer />
        </div>
    );
}
