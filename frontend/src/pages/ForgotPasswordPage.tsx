import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { FyndMark } from '@/components/system/FyndLogo';
import { SparkBars } from '@/components/system/FinanceLoader';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '../lib/api';

export function ForgotPasswordPage() {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [smtpConfigured, setSmtpConfigured] = useState<boolean>(true);

    useEffect(() => {
        let cancelled = false;
        api.get('/auth/capabilities')
            .then((res) => {
                if (!cancelled && typeof res.data?.smtpConfigured === 'boolean') {
                    setSmtpConfigured(res.data.smtpConfigured);
                }
            })
            .catch(() => {
                // Keep default UI when capabilities cannot be fetched.
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const sendReset = async () => {
        setLoading(true);
        try {
            await api.post('/auth/forgot-password', { email: email.trim() });
            setSubmitted(true);
            toast.success('If an account exists, a reset link is on its way.');
        } catch (error: any) {
            toast.error(error.response?.data?.error || 'Could not send reset link');
        } finally {
            setLoading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email.trim()) return;
        await sendReset();
    };

    return (
        <div className="relative flex min-h-screen items-center justify-center bg-background px-5 py-10">
            <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
            <div className="relative w-full max-w-md rounded-panel border border-border bg-card p-7 shadow-xl sm:p-8">
                <div className="mb-6 flex items-center justify-between">
                    <Link to="/" className="inline-flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-control border border-primary/30 bg-primary-soft">
                            <FyndMark className="h-4 w-4 text-primary" />
                        </span>
                        <span className="text-sm font-semibold tracking-[-0.02em]">fynd.money</span>
                    </Link>
                    <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                        Recovery
                    </span>
                </div>

                {!smtpConfigured ? (
                    <div className="space-y-4">
                        <h1 className="text-xl font-semibold tracking-[-0.02em]">Email reset unavailable</h1>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            This server does not have email (SMTP) configured, so password reset links cannot be sent. Ask the server admin to reset your password, or run{' '}
                            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12px] text-foreground">
                                node scripts/reset-password.mjs &lt;email&gt; &lt;new-password&gt;
                            </code>{' '}
                            inside the backend container.
                        </p>
                        <Button asChild className="h-11 w-full">
                            <Link to="/login">Back to sign in</Link>
                        </Button>
                    </div>
                ) : submitted ? (
                    <div className="text-center">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10">
                            <CheckCircle2 className="h-6 w-6 text-primary" aria-hidden="true" />
                        </div>
                        <h1 className="mt-5 text-xl font-semibold tracking-[-0.02em]">Check your inbox</h1>
                        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                            If an account exists for <span className="font-medium text-foreground">{email.trim()}</span>, we sent a one-time link to set or reset your password.
                        </p>
                        <div className="mt-6 space-y-2.5">
                            <Button asChild className="h-11 w-full">
                                <Link to="/login">Back to sign in</Link>
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-10 w-full"
                                disabled={loading}
                                onClick={sendReset}
                            >
                                {loading ? 'Sending…' : 'Resend email'}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <>
                        <h1 className="text-xl font-semibold tracking-[-0.02em]">Reset or create password</h1>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                            Enter your account email and we&apos;ll send a link to reset your password - or create one if you signed up with Google.
                        </p>

                        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="email" className="text-xs font-medium">
                                    Email
                                </Label>
                                <div className="relative">
                                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                    <Input
                                        id="email"
                                        type="email"
                                        autoCorrect="off"
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        autoComplete="email"
                                        placeholder="you@example.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="h-11 pl-10"
                                        required
                                    />
                                </div>
                            </div>

                            <Button type="submit" className="h-11 w-full" disabled={loading}>
                                {loading ? (
                                    <>
                                        <SparkBars size="xs" bars={4} />
                                        Sending…
                                    </>
                                ) : (
                                    'Send password link'
                                )}
                            </Button>

                            <Button asChild variant="ghost" className="h-10 w-full text-xs text-muted-foreground">
                                <Link to="/login">
                                    <ArrowLeft className="h-3.5 w-3.5" />
                                    Back to sign in
                                </Link>
                            </Button>
                        </form>
                    </>
                )}
            </div>
        </div>
    );
}
