import { useCallback, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { extractServerError } from '@/lib/server-error';
import {
  isStepUpRequiredError,
  requestUserStepUp,
  requestUserStepUpOtp,
  stepUpBindingFromError,
  type StepUpBinding,
  type StepUpGrant,
} from '@/lib/step-up';

/**
 * Step-up challenge for sensitive account actions.
 *
 * `run(binding, attempt)` tries the action; when the server answers 403
 * STEP_UP_REQUIRED it asks for the password (or an emailed code), mints a
 * bound single-use grant, and retries the attempt exactly once with it.
 */
export function useUserStepUp() {
  const [binding, setBinding] = useState<StepUpBinding | null>(null);
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef<{ resolve: (grant: StepUpGrant) => void; reject: (error: Error) => void } | null>(null);

  const close = useCallback((error?: Error) => {
    setBinding(null);
    setBusy(false);
    setMode('password');
    setPassword('');
    setOtp('');
    setChallengeId(null);
    setMaskedEmail('');
    setMessage(null);
    const request = pending.current;
    pending.current = null;
    if (request) request.reject(error ?? new Error('cancelled'));
  }, []);

  const prompt = useCallback((nextBinding: StepUpBinding) => {
    return new Promise<StepUpGrant>((resolve, reject) => {
      pending.current = { resolve, reject };
      setBinding(nextBinding);
      setMode('password');
      setPassword('');
      setOtp('');
      setChallengeId(null);
      setMaskedEmail('');
      setMessage(null);
    });
  }, []);

  const run = useCallback(
    async <T,>(fallbackBinding: StepUpBinding, attempt: (grant?: StepUpGrant) => Promise<T>): Promise<T> => {
      try {
        return await attempt();
      } catch (error) {
        if (!isStepUpRequiredError(error)) throw error;
        const grant = await prompt(stepUpBindingFromError(error, fallbackBinding));
        return attempt(grant);
      }
    },
    [prompt],
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!binding) return;
    setBusy(true);
    setMessage(null);
    try {
      const grant = await requestUserStepUp(
        binding,
        mode === 'password' ? { password } : { otp, challengeId: challengeId ?? undefined },
      );
      const request = pending.current;
      pending.current = null;
      setBinding(null);
      setBusy(false);
      setPassword('');
      setOtp('');
      setChallengeId(null);
      setMaskedEmail('');
      request?.resolve(grant);
    } catch (error) {
      const info = extractServerError(error, 'That did not work. Try again.');
      setBusy(false);
      if (info.code === 'STEP_UP_USE_OTP') {
        setMode('otp');
        setMessage('This account signs in with Google. Use the emailed code instead.');
      } else {
        setMessage(info.message);
      }
    }
  };

  const sendCode = async () => {
    if (!binding) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await requestUserStepUpOtp(binding);
      setChallengeId(result.challengeId);
      setMaskedEmail(result.maskedEmail ?? '');
      setMode('otp');
      const target = result.maskedEmail ? ` to ${result.maskedEmail}` : '';
      setMessage(`Code sent${target}. It expires in ${Math.max(1, Math.round(result.expiresInSeconds / 60))} minutes.`);
    } catch (error) {
      setMessage(extractServerError(error, 'Could not send the code.').message);
    } finally {
      setBusy(false);
    }
  };

  const dialog: ReactNode = (
    <Dialog open={binding !== null} onOpenChange={(next) => (next ? undefined : close(new Error('cancelled')))}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
            Confirm it&apos;s you
          </DialogTitle>
          <DialogDescription>
            This change affects who can reach your ledger. Re-enter your credentials to continue — the confirmation
            works once, for this action only.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {mode === 'password' ? (
            <div className="space-y-1.5">
              <Label htmlFor="user-stepup-password">Your password</Label>
              <Input
                id="user-stepup-password"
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
              <Label htmlFor="user-stepup-otp">
                {maskedEmail ? `6-digit code sent to ${maskedEmail}` : '6-digit code from your email'}
              </Label>
              <Input
                id="user-stepup-otp"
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
                  {challengeId ? 'Send a new code' : 'Email me a code'}
                </button>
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
  );

  return { run, dialog };
}
