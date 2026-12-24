import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { adminApi, errorMessage, isStepUpRequired, stepUpBindingHint, type StepUpBinding } from '@/lib/adminApi';

/**
 * Step-up ritual for destructive admin actions.
 *
 * One dialog, one job: prove the person is still the account holder. The token
 * lives in memory for four and a half minutes (the server expires it at five) and
 * is never written to storage, so closing the tab ends it.
 */

type StepUpContextValue = {
    runWithStepUp: <T>(binding: StepUpBinding, action: (stepUpToken: string) => Promise<T>) => Promise<T>;
};

const StepUpContext = createContext<StepUpContextValue | null>(null);

interface PendingRequest {
    resolve: (token: string) => void;
    reject: (error: Error) => void;
}

export function StepUpProvider({ children, canUsePassword }: { children: ReactNode; canUsePassword: boolean }) {
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<'password' | 'otp'>(canUsePassword ? 'password' : 'otp');
    const [password, setPassword] = useState('');
    const [otp, setOtp] = useState('');
    const [challengeId, setChallengeId] = useState<string | null>(null);
    const [maskedEmail, setMaskedEmail] = useState<string>('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const pending = useRef<PendingRequest | null>(null);
    const pendingBinding = useRef<StepUpBinding>({ action: 'admin.step_up' });
    // Grants are bound to one action (+ target), so cache per binding.
    const cached = useRef(new Map<string, { token: string; expiresAt: number }>());
    const bindingKey = useCallback((binding: StepUpBinding) => `${binding.action}:${binding.targetId ?? ''}`, []);

    const validToken = useCallback((binding: StepUpBinding) => {
        const entry = cached.current.get(bindingKey(binding));
        return entry && entry.expiresAt > Date.now() ? entry.token : null;
    }, [bindingKey]);

    const close = (error?: Error) => {
        setOpen(false);
        setBusy(false);
        setPassword('');
        setOtp('');
        setChallengeId(null);
        setMaskedEmail('');
        setMode(canUsePassword ? 'password' : 'otp');
        setMessage(null);
        const request = pending.current;
        pending.current = null;
        if (request) request.reject(error ?? new Error('cancelled'));
    };

    const prompt = useCallback(
        (binding: StepUpBinding) => {
            return new Promise<string>((resolve, reject) => {
                pending.current = { resolve, reject };
                pendingBinding.current = binding;
                setPassword('');
                setOtp('');
                setChallengeId(null);
                setMaskedEmail('');
                setMode(canUsePassword ? 'password' : 'otp');
                setOpen(true);
                setMessage(null);
            });
        },
        [canUsePassword]
    );

    const runWithStepUp = useCallback(
        async <T,>(binding: StepUpBinding, action: (stepUpToken: string) => Promise<T>): Promise<T> => {
            let token = validToken(binding);
            if (!token) token = await prompt(binding);
            try {
                const result = await action(token);
                return result;
            } catch (error) {
                if (!isStepUpRequired(error)) throw error;
                cached.current.delete(bindingKey(binding));
                // The 403 names the binding it wants; re-issue for exactly that.
                const hinted = stepUpBindingHint(error) ?? binding;
                const fresh = await prompt(hinted);
                return action(fresh);
            }
        },
        [prompt, validToken, bindingKey]
    );

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        try {
            const binding = pendingBinding.current;
            const result = mode === 'password'
                ? await adminApi.stepUp({ password, action: binding.action, targetId: binding.targetId })
                : await adminApi.stepUp({ otp, challengeId: challengeId ?? undefined, action: binding.action, targetId: binding.targetId });
            cached.current.set(bindingKey(binding), { token: result.stepUpToken, expiresAt: new Date(result.expiresAt).getTime() });
            const request = pending.current;
            pending.current = null;
            setOpen(false);
            setBusy(false);
            setPassword('');
            setOtp('');
            request?.resolve(result.stepUpToken);
        } catch (error) {
            setBusy(false);
            setMessage(errorMessage(error, 'That did not work. Try again.'));
        }
    };

    const sendCode = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const result = await adminApi.requestOtp(pendingBinding.current);
            setChallengeId(result.challengeId);
            setMaskedEmail(result.maskedEmail);
            setMode('otp');
            setMessage(`Code sent to ${result.maskedEmail}. It expires in ${Math.round(result.expiresInSeconds / 60)} minutes.`);
        } catch (error) {
            setMessage(errorMessage(error, 'Could not send the code.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <StepUpContext.Provider value={{ runWithStepUp }}>
            {children}
            <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close(new Error('cancelled')))}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
                            Confirm it&apos;s you
                        </DialogTitle>
                        <DialogDescription>
                            This confirmation is bound to {pendingBinding.current.action}
                            {pendingBinding.current.targetId ? ` on ${pendingBinding.current.targetId}` : ''}. Re-enter your
                            credentials to continue.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={submit} className="space-y-4">
                        {mode === 'password' ? (
                            <div className="space-y-1.5">
                                <Label htmlFor="admin-stepup-password">Your password</Label>
                                <Input
                                    id="admin-stepup-password"
                                    type="password"
                                    autoComplete="current-password"
                                    autoFocus
                                    value={password}
                                    onChange={(event) => setPassword(event.target.value)}
                                    className="h-11"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => void sendCode()}
                                    className="text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                    disabled={busy}
                                >
                                    Email me a code instead
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <Label htmlFor="admin-stepup-otp">
                                    {maskedEmail ? `6-digit code sent to ${maskedEmail}` : '6-digit code from your email'}
                                </Label>
                                <Input
                                    id="admin-stepup-otp"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    autoFocus
                                    value={otp}
                                    onChange={(event) => setOtp(event.target.value)}
                                    className="h-11 font-mono tracking-[0.3em]"
                                    placeholder="000000"
                                    maxLength={6}
                                />
                                <div className="flex items-center justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() => void sendCode()}
                                        className="text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                        disabled={busy}
                                    >
                                        {challengeId ? 'Send a new code' : 'Email me a code instead'}
                                    </button>
                                    {canUsePassword ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setMode('password');
                                                setMessage(null);
                                            }}
                                            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                                            disabled={busy}
                                        >
                                            Use password instead
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                        )}

                        {message ? (
                            <p className="text-sm text-muted-foreground" role="status">
                                {message}
                            </p>
                        ) : null}

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <Button type="button" variant="ghost" onClick={() => close(new Error('cancelled'))} className="h-11">
                                Cancel
                            </Button>
                            <Button type="submit" variant="cta" className="h-11" disabled={busy || (mode === 'otp' && otp.length < 4)}>
                                {busy ? 'Checking…' : 'Confirm'}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>
        </StepUpContext.Provider>
    );
}

export function useStepUp(): StepUpContextValue {
    const value = useContext(StepUpContext);
    if (!value) throw new Error('useStepUp must be used inside StepUpProvider');
    return value;
}
