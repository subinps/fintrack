import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { FyndMark } from '@/components/system/FyndLogo';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';

export function EmailVerifiedPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    // Only a status the server put on the redirect may claim verification;
    // a bare visit to this page proves nothing (P3).
    const status = params.get('status') || 'pending';

    const view = {
        pending: {
            badge: 'Check your email',
            title: 'Verification pending',
            description: 'Open the verification link we emailed you to activate your account. This page on its own does not verify anything.',
            tone: 'warning' as const,
            Icon: Clock,
        },
        verified: {
            badge: 'Email verified',
            title: 'Your email is verified',
            description: 'Your fynd.money account is active and ready. Sign in to start tracking across web and mobile.',
            tone: 'primary' as const,
            Icon: CheckCircle2,
        },
        already_verified: {
            badge: 'Already active',
            title: 'Email already verified',
            description: 'This email address has already been verified. You can sign in right away.',
            tone: 'primary' as const,
            Icon: CheckCircle2,
        },
        expired: {
            badge: 'Link expired',
            title: 'Verification link expired',
            description: 'That link is older than 24 hours. Request a fresh verification link and try again.',
            tone: 'warning' as const,
            Icon: Clock,
        },
        invalid: {
            badge: 'Invalid link',
            title: 'Verification link invalid',
            description: 'This verification link could not be matched. Try signing in or request a new email.',
            tone: 'destructive' as const,
            Icon: AlertTriangle,
        },
    }[status] ?? {
        badge: 'Invalid link',
        title: 'Verification link invalid',
        description: 'This verification link could not be matched. Try signing in or request a new email.',
        tone: 'destructive' as const,
        Icon: AlertTriangle,
    };

    const Icon = view.Icon;
    const toneBox =
        view.tone === 'destructive'
            ? 'border-destructive/30 bg-destructive/10 text-destructive'
            : view.tone === 'warning'
                ? 'border-warning/35 bg-warning/10 text-warning'
                : 'border-primary/30 bg-primary/10 text-primary-strong';

    return (
        <div className="relative flex min-h-screen items-center justify-center bg-background px-5 py-10">
            <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
            <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="relative w-full max-w-md rounded-panel border border-border bg-card p-7 text-center shadow-xl sm:p-8"
            >
                <div className="mb-6 flex items-center justify-between">
                    <Link to="/" className="inline-flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-control border border-primary/30 bg-primary-soft">
                            <FyndMark className="h-4 w-4 text-primary" />
                        </span>
                        <span className="text-sm font-semibold tracking-[-0.02em]">fynd.money</span>
                    </Link>
                    <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${toneBox}`}>
                        {view.badge}
                    </span>
                </div>

                <motion.div
                    initial={{ scale: 0.85 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.1 }}
                    className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border ${toneBox}`}
                >
                    <Icon className="h-7 w-7" aria-hidden="true" />
                </motion.div>

                <h1 className="mt-5 text-xl font-semibold tracking-[-0.02em]">{view.title}</h1>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{view.description}</p>

                <div className="mt-6 space-y-2.5">
                    <Button className="h-11 w-full" onClick={() => navigate('/login')}>
                        Continue to sign in
                        <ArrowRight className="h-4 w-4" />
                    </Button>
                    {(status === 'expired' || status === 'invalid' || status === 'pending' || !(status in { verified: 1, already_verified: 1 })) && (
                        <Button asChild variant="outline" className="h-10 w-full">
                            <Link to="/verify-email">Request a new verification link</Link>
                        </Button>
                    )}
                </div>
            </motion.div>
        </div>
    );
}
