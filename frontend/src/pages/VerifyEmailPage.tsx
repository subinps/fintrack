import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Mail } from 'lucide-react';
import { FyndMark } from '@/components/system/FyndLogo';
import { SparkBars } from '@/components/system/FinanceLoader';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '../lib/api';

export function VerifyEmailPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const initialEmail = ((location.state as { email?: string } | null)?.email || '').trim();
    const [email, setEmail] = useState(initialEmail);
    const [resending, setResending] = useState(false);
    const [resent, setResent] = useState(false);

    const handleResend = async (e?: React.FormEvent) => {
        e?.preventDefault();
        const trimmed = email.trim();
        if (!trimmed) {
            toast.error('Enter your email address first');
            return;
        }
        setResending(true);
        try {
            await api.post('/auth/resend-verification', { email: trimmed });
            setResent(true);
            toast.success('Verification email sent. Check your inbox.');
        } catch (error: any) {
            toast.error(error.response?.data?.error || 'Could not resend verification email');
        } finally {
            setResending(false);
        }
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
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-primary-strong">
                        Verification
                    </span>
                </div>

                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10">
                    {resent ? (
                        <CheckCircle2 className="h-6 w-6 text-primary" aria-hidden="true" />
                    ) : (
                        <Mail className="h-6 w-6 text-primary" aria-hidden="true" />
                    )}
                </div>

                <h1 className="mt-5 text-center text-xl font-semibold tracking-[-0.02em]">
                    {resent ? 'Verification email resent' : 'Check your inbox'}
                </h1>
                <p className="mt-2 text-center text-[13px] leading-relaxed text-muted-foreground">
                    We sent a verification link
                    {initialEmail ? (
                        <>
                            {' '}to <span className="font-medium text-foreground">{initialEmail}</span>
                        </>
                    ) : (
                        ' to your email address'
                    )}
                    . Open the link within 24 hours to activate your account.
                </p>

                <form onSubmit={handleResend} className="mt-6 space-y-3 rounded-control border border-border bg-surface/60 p-4">
                    {!initialEmail && (
                        <div className="space-y-1.5">
                            <Label htmlFor="resend-email" className="text-xs font-medium">
                                Email address
                            </Label>
                            <Input
                                id="resend-email"
                                type="email"
                                autoCorrect="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                placeholder="you@example.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                className="h-10"
                                required
                            />
                        </div>
                    )}
                    <p className="text-xs leading-relaxed text-muted-foreground">
                        Didn&apos;t receive it? Check spam or promotions, or send a fresh link below.
                    </p>
                    <Button type="submit" variant="outline" className="h-10 w-full" disabled={resending}>
                        {resending ? (
                            <>
                                <SparkBars size="xs" bars={4} />
                                Sending…
                            </>
                        ) : (
                            'Resend verification email'
                        )}
                    </Button>
                </form>

                <Button className="mt-5 h-11 w-full" onClick={() => navigate('/login')}>
                    Back to sign in
                </Button>
            </div>
        </div>
    );
}
