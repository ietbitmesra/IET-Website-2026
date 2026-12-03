import { useEffect, useState } from 'react';
import Navbar from '../../components/Navbar';
import Footer from '../../components/Footer';
import { apiRequest } from '../../lib/api';
import { navigateTo } from '../../lib/navigation';
import AdminDashboard from './components/AdminDashboard';
import './login.css';

export default function LoginPage() {
    const [menuOpen, setMenuOpen] = useState(false);
    const [admin, setAdmin] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let mounted = true;
        const handleAuthChange = ({ detail }) => {
            if (detail === null) navigateTo('/account?mode=login&admin=1');
            else if (detail?.role === 'admin') setAdmin(detail);
        };

        window.addEventListener('iet-auth-change', handleAuthChange);
        apiRequest('/api/auth/me').then((data) => {
            if (mounted) setAdmin(data.admin);
        }).catch((requestError) => {
            if (!mounted) return;
            if (requestError.status === 401 || requestError.status === 403) {
                window.location.replace('/account?mode=login&admin=1');
                return;
            }
            setError(requestError.message);
        });
        return () => {
            mounted = false;
            window.removeEventListener('iet-auth-change', handleAuthChange);
        };
    }, []);

    return (
        <>
            <Navbar menuOpen={menuOpen} setMenuOpen={setMenuOpen} currentPath="/login" />
            <main className="login-page-main">
                <div className="login-bg-glow" aria-hidden="true" />
                {admin ? <AdminDashboard admin={admin} /> : (
                    <div className="admin-verifying-session" role={error ? 'alert' : 'status'}>
                        {error || 'Checking your administrator session…'}
                    </div>
                )}
            </main>
            <Footer />
        </>
    );
}
