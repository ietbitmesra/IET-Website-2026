import { useState, useEffect, useRef } from 'react';
import Logo from './Logo';
import { apiRequest } from '../lib/api';
import { navigateTo } from '../lib/navigation';

function getInitials(name) {
  if (!name) return 'U';
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'U';
}

function NavAccountMenu({
  variant,
  account,
  isOpen,
  onToggle,
  actionHref,
  actionLabel,
  actionIcon,
  onNavigate,
  onLogout,
  brokenAvatarUrl,
  onAvatarError,
}) {
  const displayName = account.name || (variant === 'admin' ? 'Admin' : 'Account');
  const showAvatarImg = Boolean(account.avatar) && brokenAvatarUrl !== account.avatar;

  return (
    <div className="nav-profile-wrapper">
      <button
        type="button"
        className={`nav-cta nav-profile-cta ${variant === 'member' ? 'nav-member-cta' : ''}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
        }}
        aria-expanded={isOpen}
        aria-haspopup="true"
        title={`Logged in as ${displayName}${account.email ? ` (${account.email})` : ''}`}
      >
        {showAvatarImg ? (
          <img
            key={account.avatar}
            src={account.avatar}
            alt=""
            className="nav-profile-avatar-img"
            onError={() => onAvatarError(account.avatar)}
          />
        ) : (
          <span className="nav-profile-avatar">{getInitials(displayName)}</span>
        )}
        <span className="nav-profile-name">{displayName.split(' ')[0]}</span>
        <svg
          className={`nav-profile-chevron ${isOpen ? 'open' : ''}`}
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {isOpen && (
        <div className="nav-profile-dropdown" role="menu">
          <div className="nav-profile-dropdown-user">
            <div className="nav-profile-dropdown-user-row">
              <p className="nav-profile-dropdown-name">{displayName}</p>
            </div>
            {variant === 'member' && account.email && (
              <p className="nav-profile-dropdown-email">{account.email}</p>
            )}
          </div>

          <div className="nav-profile-dropdown-divider" />

          <div className="nav-profile-dropdown-actions">
            <a
              href={actionHref}
              className="nav-profile-dropdown-manage"
              onClick={onNavigate(actionHref)}
            >
              {actionIcon}
              <span>{actionLabel}</span>
            </a>

            <button
              type="button"
              className="nav-profile-dropdown-logout"
              onClick={onLogout}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Log Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const socialIconProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const NAV_SOCIALS = [
  {
    label: 'GitHub',
    href: 'https://github.com/ietbitmesra',
    icon: (
      <svg {...socialIconProps}>
        <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
      </svg>
    ),
  },
  {
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/company/iet-on-campus-bit-mesra/posts/',
    icon: (
      <svg {...socialIconProps}>
        <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z" />
        <rect x="2" y="9" width="4" height="12" />
        <circle cx="4" cy="4" r="2" />
      </svg>
    ),
  },
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/ietbitmesra/',
    icon: (
      <svg {...socialIconProps}>
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.4a4 4 0 1 1-7.9 1.2 4 4 0 0 1 7.9-1.2z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    ),
  },
];

const GUEST_AUTH_STATE = {
  role: 'guest',
  admin: null,
  member: null,
};

function extractAuthStateFromResponse(data) {
  if (data?.success && data.authenticated) {
    if (data.role === 'admin' && data.accountType === 'admin' && data.admin) {
      return { role: 'admin', admin: data.admin, member: null };
    }
    if (data.role === 'candidate' && data.accountType === 'candidate' && data.member) {
      return { role: 'candidate', admin: null, member: data.member };
    }
  }
  return GUEST_AUTH_STATE;
}

function Navbar({ menuOpen, setMenuOpen, currentPath = '' }) {
  const [authState, setAuthState] = useState(GUEST_AUTH_STATE);
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState('');
  const [openDropdown, setOpenDropdown] = useState(null);
  const navRef = useRef(null);
  const authRequestIdRef = useRef(0);

  const { role: authRole, admin, member } = authState;

  useEffect(() => {
    let isMounted = true;

    async function refreshSession() {
      const requestId = ++authRequestIdRef.current;

      try {
        const data = await apiRequest('/api/auth/session');
        if (!isMounted || requestId !== authRequestIdRef.current) return;

        const nextState = extractAuthStateFromResponse(data);
        setAuthState(nextState);
        setBrokenAvatarUrl('');
        if (nextState.role === 'guest') {
          setOpenDropdown(null);
        }
      } catch {
        if (!isMounted || requestId !== authRequestIdRef.current) return;
        setAuthState(GUEST_AUTH_STATE);
        setBrokenAvatarUrl('');
        setOpenDropdown(null);
      }
    }

    refreshSession();

    const handleAdminAuthChange = (e) => {
      const detail = e?.detail;
      if (detail && detail.accountType === 'admin' && detail.role === 'admin') {
        setAuthState({ role: 'admin', admin: detail, member: null });
        setBrokenAvatarUrl('');
        setOpenDropdown(null);
      } else if (detail === null) {
        setAuthState(GUEST_AUTH_STATE);
        setBrokenAvatarUrl('');
        setOpenDropdown(null);
      }
      refreshSession();
    };

    const handleMemberAuthChange = (e) => {
      const detail = e?.detail;
      if (detail && detail.accountType === 'candidate' && detail.role === 'candidate') {
        setAuthState({ role: 'candidate', admin: null, member: detail });
        setBrokenAvatarUrl('');
        setOpenDropdown(null);
      } else if (detail === null) {
        setAuthState(GUEST_AUTH_STATE);
        setBrokenAvatarUrl('');
        setOpenDropdown(null);
      }
      refreshSession();
    };

    const handleWindowFocusOrShow = () => {
      refreshSession();
    };

    const handleClickOutside = (e) => {
      if (navRef.current && !e.target.closest('.nav-profile-wrapper')) {
        setOpenDropdown(null);
      }
    };

    window.addEventListener('iet-auth-change', handleAdminAuthChange);
    window.addEventListener('iet-member-auth-change', handleMemberAuthChange);
    window.addEventListener('focus', handleWindowFocusOrShow);
    window.addEventListener('pageshow', handleWindowFocusOrShow);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      isMounted = false;
      authRequestIdRef.current += 1;
      window.removeEventListener('iet-auth-change', handleAdminAuthChange);
      window.removeEventListener('iet-member-auth-change', handleMemberAuthChange);
      window.removeEventListener('focus', handleWindowFocusOrShow);
      window.removeEventListener('pageshow', handleWindowFocusOrShow);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [currentPath]);

  async function handleAdminLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear anyway
    } finally {
      setAuthState(GUEST_AUTH_STATE);
      setBrokenAvatarUrl('');
      setOpenDropdown(null);
      setMenuOpen(false);
      window.dispatchEvent(new CustomEvent('iet-auth-change', { detail: null }));
    }
  }

  async function handleMemberLogout() {
    try {
      await apiRequest('/api/member/auth/logout', { method: 'POST' });
    } catch {
      // Clear anyway
    } finally {
      setAuthState(GUEST_AUTH_STATE);
      setBrokenAvatarUrl('');
      setOpenDropdown(null);
      setMenuOpen(false);
      window.dispatchEvent(new CustomEvent('iet-member-auth-change', { detail: null }));
      if (window.location.pathname === '/profile') {
        navigateTo('/account');
      }
    }
  }

  const handleNavigate = (targetPath) => (e) => {
    e.preventDefault();
    setOpenDropdown(null);
    setMenuOpen(false);
    navigateTo(targetPath);
  };

  return (
    <header className="nav">
      <div className="nav-inner" ref={navRef}>
        <Logo />
        <nav className={menuOpen ? 'open' : ''}>
          <a
            className={`mobile-only-home ${currentPath === '/' ? 'active' : ''}`}
            href="/"
            onClick={() => setMenuOpen(false)}
          >
            Home
          </a>
          {[
            ['About', '/about'],
            ['Events', '/events'],
            ['Gallery', '/gallery'],
            ['Team', '/team'],
            ['Join IET', '/join'],
          ].map(([x, h]) => (
            <a
              key={x}
              className={currentPath === h ? 'active' : ''}
              href={h}
              onClick={() => setMenuOpen(false)}
            >
              {x}
            </a>
          ))}

          <div className="nav-socials">
            {NAV_SOCIALS.map(({ label, href, icon }) => (
              <a
                key={label}
                className="nav-social"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                title={label}
              >
                {icon}
              </a>
            ))}
          </div>

          {authRole === 'admin' && admin ? (
            <NavAccountMenu
              variant="admin"
              account={admin}
              isOpen={openDropdown === 'admin'}
              onToggle={() => setOpenDropdown((prev) => (prev === 'admin' ? null : 'admin'))}
              actionHref="/login"
              actionLabel="Dashboard"
              actionIcon={(
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
              )}
              onNavigate={handleNavigate}
              onLogout={handleAdminLogout}
              brokenAvatarUrl={brokenAvatarUrl}
              onAvatarError={setBrokenAvatarUrl}
            />
          ) : authRole === 'candidate' && member ? (
            <NavAccountMenu
              variant="member"
              account={member}
              isOpen={openDropdown === 'member'}
              onToggle={() => setOpenDropdown((prev) => (prev === 'member' ? null : 'member'))}
              actionHref="/profile"
              actionLabel="My Profile"
              actionIcon={(
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              )}
              onNavigate={handleNavigate}
              onLogout={handleMemberLogout}
              brokenAvatarUrl={brokenAvatarUrl}
              onAvatarError={setBrokenAvatarUrl}
            />
          ) : (
            <>
              <a
                className={`nav-cta${currentPath === '/account' || currentPath === '/profile' ? ' active' : ''}`}
                href="/account"
                onClick={() => setMenuOpen(false)}
              >
                Register / Sign In
              </a>
              {/* <a className="nav-cta" href="/account?mode=login" onClick={() => setMenuOpen(false)}>
                Sign in
              </a> */}
            </>
          )}
        </nav>
        <button
          className={`menu ${menuOpen ? 'open' : ''}`}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <i></i>
          <i></i>
        </button>
      </div>
    </header>
  );
}

export default Navbar;
