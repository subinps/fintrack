import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react';
import { FyndMark } from '@/components/system/FyndLogo';
import { SparkBars } from '@/components/system/FinanceLoader';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '../lib/api';

export function ResetPasswordPage() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token');
    const isSetupMode = searchParams.get('mode') === 'setup';
    const navigate = useNavigate();

    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNew, setShowNew] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (newPassword.length < 8) {
            toast.error('Password must be at least 8 characters');
            return;
        }
        if (newPassword !== confirmPassword) {
            toast.error("Passwords don't match");
            return;
        }

        setLoading(true);
        try {
            await api.post('/auth/reset-password', { token, password: newPassword });
            toast.success(isSetupMode ? 'Password created. You can now sign in with email.' : 'Password reset successfully');
            navigate('/login');
        } catch (error: any) {
            toast.error(error.response?.data?.error || 'Could not update password');
        } finally {
            setLoading(false);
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
                        {isSetupMode ? 'Create password' : 'Reset password'}
                    </span>
                </div>

                {!token ? (
                    <div className="text-center">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/10">
                            <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />
                        </div>
                        <h1 className="mt-5 text-xl font-semibold tracking-[-0.02em]">Invalid or missing link</h1>
                        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                            This password link is missing its token or has expired. Request a new link to continue.
                        </p>
                        <div className="mt-6 space-y-2.5">
                            <Button asChild className="h-11 w-full">
                                <Link to="/forgot-password">Request a new link</Link>
                            </Button>
                            <Button asChild variant="outline" className="h-10 w-full">
                                <Link to="/login">Back to sign in</Link>
                            </Button>
                        </div>
                    </div>
                ) : (
                    <>
                        <h1 className="text-xl font-semibold tracking-[-0.02em]">
                            {isSetupMode ? 'Create your password' : 'Choose a new password'}
                        </h1>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                            {isSetupMode
                                ? 'Set a password (at least 8 characters) so you can sign in with your email alongside Google.'
                                : 'Enter a new password (at least 8 characters) for your fynd.money account.'}
                        </p>

                        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="newPassword" className="text-xs font-medium">
                                    {isSetupMode ? 'Password' : 'New password'}
                                </Label>
                                <div className="relative">
                                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                    <Input
                                        id="newPassword"
                                        type={showNew ? 'text' : 'password'}
                                        hidePasswordToggle
                                        autoComplete="new-password"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="h-11 pl-10 pr-11"
                                        required
                                        minLength={8}
                                        maxLength={72}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowNew(!showNew)}
                                        aria-label={showNew ? 'Hide password' : 'Show password'}
                                        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
                                    >
                                        {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="confirmPassword" className="text-xs font-medium">
                                    Confirm password
                                </Label>
                                <div className="relative">
                                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                    <Input
                                        id="confirmPassword"
                                        type={showConfirm ? 'text' : 'password'}
                                        hidePasswordToggle
                                        autoComplete="new-password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        className="h-11 pl-10 pr-11"
                                        required
                                        minLength={8}
                                        maxLength={72}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowConfirm(!showConfirm)}
                                        aria-label={showConfirm ? 'Hide password' : 'Show password'}
                                        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
                                    >
                                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>

                            <Button type="submit" className="h-11 w-full" disabled={loading}>
                                {loading ? (
                                    <>
                                        <SparkBars size="xs" bars={4} />
                                        Saving…
                                    </>
                                ) : isSetupMode ? (
                                    'Create password'
                                ) : (
                                    'Reset password'
                                )}
                            </Button>

                            <Button asChild variant="ghost" className="h-10 w-full text-xs text-muted-foreground">
                                <Link to="/login">Back to sign in</Link>
                            </Button>
                        </form>
                    </>
                )}
            </div>
        </div>
    );
}
