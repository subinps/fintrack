import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  useArchiveAccount,
  useDeleteAccount,
  useHardDeleteAccount,
  useSendHardDeleteOtp,
  type Account,
} from '../hooks/useQueries';

const errorBody = (error: unknown): { code?: string; error?: string; details?: { transactionCount?: number } } | undefined =>
  (error as { response?: { data?: { code?: string; error?: string; details?: { transactionCount?: number } } } })?.response
    ?.data;

/**
 * Account deletion with the server's C3 recovery paths: a plain delete only
 * succeeds for accounts with no ledger splits. On 409
 * ACCOUNT_HAS_TRANSACTIONS, offer Archive (reversible) or Permanent delete
 * (typed name + password/email-OTP step-up; transactions are voided, never
 * erased). Shared by Chart of Accounts and Bank Accounts.
 */
export function useAccountDeletion() {
  const deleteAccount = useDeleteAccount();
  const archiveAccount = useArchiveAccount();
  const hardDeleteAccount = useHardDeleteAccount();
  const sendHardDeleteOtp = useSendHardDeleteOtp();

  const [target, setTarget] = useState<Account | null>(null);
  const [transactionCount, setTransactionCount] = useState<number | null>(null);
  const [step, setStep] = useState<'choose' | 'hard'>('choose');
  const [confirmName, setConfirmName] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const close = useCallback(() => {
    setTarget(null);
    setStep('choose');
    setConfirmName('');
    setPassword('');
    setOtp('');
    setChallengeToken(null);
    setFormError(null);
  }, []);

  const requestDelete = useCallback(
    async (account: Account) => {
      try {
        await deleteAccount.mutateAsync(account.id);
        toast.success('Account deleted');
      } catch (error) {
        const body = errorBody(error);
        if (body?.code === 'ACCOUNT_HAS_TRANSACTIONS') {
          setTransactionCount(body.details?.transactionCount ?? null);
          setStep('choose');
          setTarget(account);
          return;
        }
        toast.error(body?.error ?? 'Failed to delete account');
      }
    },
    [deleteAccount],
  );

  const runArchive = useCallback(async () => {
    if (!target) return;
    setBusy(true);
    try {
      await archiveAccount.mutateAsync(target.id);
      toast.success(`${target.name} archived`);
      close();
    } catch (error) {
      toast.error(errorBody(error)?.error ?? 'Could not archive the account');
    } finally {
      setBusy(false);
    }
  }, [archiveAccount, close, target]);

  const sendOtp = useCallback(async () => {
    if (!target) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await sendHardDeleteOtp.mutateAsync(target.id);
      setChallengeToken(res.challengeToken);
      toast.success(`Verification code sent to ${res.maskedEmail}`);
    } catch (error) {
      setFormError(errorBody(error)?.error ?? 'Could not email a code. Try your password instead.');
    } finally {
      setBusy(false);
    }
  }, [sendHardDeleteOtp, target]);

  const submitHardDelete = useCallback(async () => {
    if (!target) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await hardDeleteAccount.mutateAsync({
        accountId: target.id,
        confirmName: confirmName.trim(),
        ...(challengeToken ? { otp: otp.trim(), challengeToken } : { password }),
      });
      const voided = res.voidedTransactions ?? 0;
      toast.success(
        voided > 0
          ? `${target.name} permanently deleted · ${voided} transaction${voided === 1 ? '' : 's'} voided`
          : `${target.name} permanently deleted`,
      );
      close();
    } catch (error) {
      const body = errorBody(error);
      if (body?.code === 'NO_PASSWORD_SET') {
        await sendOtp();
      } else {
        setFormError(body?.error ?? 'Could not permanently delete the account');
      }
    } finally {
      setBusy(false);
    }
  }, [challengeToken, close, confirmName, hardDeleteAccount, otp, password, sendOtp, target]);

  const dialog = (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{step === 'choose' ? 'Account has transactions' : 'Permanently delete account'}</DialogTitle>
          <DialogDescription>
            {step === 'choose'
              ? `${target?.name} is used by ${transactionCount != null ? `${transactionCount} transaction${transactionCount === 1 ? '' : 's'}` : 'existing transactions'}, so it cannot simply be deleted. Archive it to hide it while keeping history, or permanently delete it (its transactions are voided).`
              : `${target?.name} will be removed for good. Its transactions are voided (kept in history as voided), and attached files are deleted. This cannot be undone.`}
          </DialogDescription>
        </DialogHeader>

        {step === 'hard' ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="hard-delete-name">Type &quot;{target?.name}&quot; to confirm</Label>
              <Input
                id="hard-delete-name"
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={target?.name}
                autoComplete="off"
              />
            </div>
            {challengeToken ? (
              <div className="space-y-2">
                <Label htmlFor="hard-delete-otp">Emailed code</Label>
                <Input
                  id="hard-delete-otp"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="6-digit code"
                  inputMode="numeric"
                  maxLength={6}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="hard-delete-password">Password</Label>
                <Input
                  id="hard-delete-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your fynd.money password"
                />
              </div>
            )}
            {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
            {challengeToken ? (
              <Button
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  setChallengeToken(null);
                  setOtp('');
                  setFormError(null);
                }}
              >
                Use password instead
              </Button>
            ) : (
              <Button variant="ghost" className="w-full" disabled={busy} onClick={() => void sendOtp()}>
                Email me a code instead
              </Button>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          {step === 'choose' ? (
            <>
              <Button variant="secondary" onClick={() => void runArchive()} disabled={busy}>
                Archive
              </Button>
              <Button variant="destructive" onClick={() => setStep('hard')} disabled={busy}>
                Permanently delete…
              </Button>
            </>
          ) : (
            <Button
              variant="destructive"
              onClick={() => void submitHardDelete()}
              disabled={
                busy ||
                !target ||
                confirmName.trim() !== target.name ||
                (challengeToken ? otp.trim().length < 6 : password.length === 0)
              }
            >
              Permanently delete
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { requestDelete, dialog };
}
