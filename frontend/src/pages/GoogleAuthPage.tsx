import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';

/** Google sends the browser back here with a one-time exchange code, or an error. */
const ERROR_COPY: Record<string, string> = {
    access_denied: 'You cancelled the Google sign-in.',
    missing_code: 'Google did not return a sign-in code.',
    token_exchange_failed: 'Google rejected the sign-in. Try again.',
    missing_access_token: 'Google did not return an access token.',
    profile_fetch_failed: 'Could not read your Google profile.',
    email_not_verified: 'That Google account has no verified email address.',
    signup_disabled: 'New registrations are disabled on this deployment.',
    server_error: 'Something went wrong on the server. Try again.',
};

export function GoogleAuthPage() {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const { login } = useAuth();
    const [error, setError] = useState<string | null>(() => {
        const code = params.get('error');
        return code ? ERROR_COPY[code] ?? 'Google sign-in failed.' : null;
    });
    const started = useRef(false);

    useEffect(() => {
        const exchange = params.get('exchange');
        if (!exchange || started.current) return;
        started.current = true;

        (async () => {
            try {
                const verifier = sessionStorage.getItem('fynd_google_pkce_verifier') || undefined;
                if (verifier) sessionStorage.removeItem('fynd_google_pkce_verifier');
                const res = await api.post('/auth/google/exchange', verifier ? { exchange, code_verifier: verifier } : { exchange });
                login(res.data.accessToken, res.data.refreshToken, res.data.user);
                navigate('/', { replace: true });
            } catch (err: any) {
                setError(err.response?.data?.error || 'Google sign-in could not be completed.');
            }
        })();
    }, [params, login, navigate]);

    return (
        <div className="flex min-h-screen items-center justify-center bg-background px-5 py-10">
            <div className="w-full max-w-sm rounded-panel border border-border bg-card p-7 text-center">
                {error ? (
                    <>
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/10">
                            <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" />
                        </div>
                        <h1 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.02em]">Google sign-in did not finish</h1>
                        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{error}</p>
                        <Button asChild className="mt-6 h-11 w-full">
                            <Link to="/login">Back to sign in</Link>
                        </Button>
                    </>
                ) : (
                    <>
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" aria-hidden="true" />
                        <p className="mt-4 text-[13px] text-muted-foreground" role="status">
                            Signing you in with Google…
                        </p>
                    </>
                )}
            </div>
        </div>
    );
}
