import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Button, Sheet, Text, TextField, useSnackbar, useTheme } from '../../design-system';
import { space } from '../../design-system/tokens';
import { useAlert } from '../../context/AlertContext';
import { useAuth } from '../../context/AuthContext';
import {
  useArchiveAccount,
  useDeleteAccount,
  useHardDeleteAccount,
  useSendHardDeleteOtp,
  type Account,
} from '../../hooks/useQueries';
import { errorCode, errorMessage } from '../../lib/notify';

/**
 * Account deletion with the server's C3 recovery paths: a plain delete only
 * succeeds for accounts with no ledger splits. When the server answers 409
 * ACCOUNT_HAS_TRANSACTIONS, offer Archive (reversible) or Permanent delete
 * (typed name + password/email-OTP step-up; transactions are voided, never
 * erased). Shared by Edit Account and Chart of Accounts.
 */
export function useAccountDeletion(onDone?: () => void) {
  const { showAlert } = useAlert();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { colors } = useTheme();
  const deleteAccount = useDeleteAccount();
  const archiveAccount = useArchiveAccount();
  const hardDeleteAccount = useHardDeleteAccount();
  const sendHardDeleteOtp = useSendHardDeleteOtp();

  const [hardTarget, setHardTarget] = useState<Account | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const finish = useCallback(
    (message: string) => {
      snackbar.show({ message, tone: 'income' });
      onDone?.();
    },
    [onDone, snackbar],
  );

  const runArchive = useCallback(
    async (account: Account) => {
      try {
        await archiveAccount.mutateAsync(account.id);
        finish(`${account.name} archived`);
      } catch (error) {
        snackbar.show({ message: errorMessage(error, 'Could not archive the account'), tone: 'expense' });
      }
    },
    [archiveAccount, finish, snackbar],
  );

  const openHardDelete = useCallback((account: Account) => {
    setConfirmName('');
    setPassword('');
    setOtp('');
    setChallengeToken(null);
    setFormError(null);
    setHardTarget(account);
  }, []);

  const runDelete = useCallback(
    async (account: Account) => {
      try {
        await deleteAccount.mutateAsync(account.id);
        finish('Account deleted');
      } catch (error) {
        if (errorCode(error) === 'ACCOUNT_HAS_TRANSACTIONS') {
          const data = (error as { response?: { data?: { details?: { transactionCount?: number }; transactionCount?: number } } })
            ?.response?.data;
          const count = data?.details?.transactionCount ?? data?.transactionCount;
          showAlert(
            'Account has transactions',
            `${account.name} is used by ${count != null ? `${count} transaction${count === 1 ? '' : 's'}` : 'existing transactions'}, so it cannot simply be deleted. Archive it to hide it while keeping history, or permanently delete it (its transactions are voided).`,
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Archive', onPress: () => void runArchive(account) },
              { text: 'Permanently delete…', style: 'destructive', onPress: () => openHardDelete(account) },
            ],
          );
          return;
        }
        snackbar.show({ message: errorMessage(error, 'Could not delete the account'), tone: 'expense' });
      }
    },
    [deleteAccount, finish, openHardDelete, runArchive, showAlert, snackbar],
  );

  const confirmDelete = useCallback(
    (account: Account) => {
      showAlert(
        'Delete account',
        `Delete ${account.name}? Accounts with transactions can be archived or permanently deleted instead.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => void runDelete(account) },
        ],
      );
    },
    [runDelete, showAlert],
  );

  const sendOtp = useCallback(async () => {
    if (!hardTarget) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await sendHardDeleteOtp.mutateAsync(hardTarget.id);
      setChallengeToken(res.challengeToken);
      snackbar.show({ message: `Verification code sent to ${res.maskedEmail}` });
    } catch (error) {
      setFormError(errorMessage(error, 'Could not email a code. Try your password instead.'));
    } finally {
      setBusy(false);
    }
  }, [hardTarget, sendHardDeleteOtp, snackbar]);

  const submitHardDelete = useCallback(async () => {
    if (!hardTarget) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await hardDeleteAccount.mutateAsync({
        accountId: hardTarget.id,
        confirmName: confirmName.trim(),
        ...(isLocalMode ? {} : challengeToken ? { otp: otp.trim(), challengeToken } : { password }),
      });
      setHardTarget(null);
      const voided = res.voidedTransactions ?? 0;
      finish(
        voided > 0
          ? `${hardTarget.name} permanently deleted · ${voided} transaction${voided === 1 ? '' : 's'} voided`
          : `${hardTarget.name} permanently deleted`,
      );
    } catch (error) {
      if (errorCode(error) === 'NO_PASSWORD_SET') {
        await sendOtp();
      } else {
        setFormError(errorMessage(error, 'Could not permanently delete the account'));
      }
    } finally {
      setBusy(false);
    }
  }, [challengeToken, confirmName, finish, hardDeleteAccount, hardTarget, otp, password, sendOtp]);

  const hardDeleteSheet = (
    <Sheet
      visible={hardTarget !== null}
      onClose={() => setHardTarget(null)}
      title="Permanently delete account"
      description={
        hardTarget
          ? `${hardTarget.name} will be removed for good. Its transactions are voided (kept in history as voided), and attached files are deleted. This cannot be undone.`
          : undefined
      }
      footer={
        <View style={{ gap: space.xs }}>
          <Button
            label="Permanently delete"
            variant="danger"
            fullWidth
            loading={busy}
            disabled={
              !hardTarget ||
              confirmName.trim() !== hardTarget.name ||
              (!isLocalMode && (challengeToken ? otp.trim().length < 6 : password.length === 0))
            }
            onPress={() => void submitHardDelete()}
          />
          <Button
            label="Cancel"
            variant="ghost"
            fullWidth
            disabled={busy}
            onPress={() => setHardTarget(null)}
          />
        </View>
      }
    >
      <View style={{ gap: space.md }}>
        <TextField
          label={`Type "${hardTarget?.name ?? ''}" to confirm`}
          value={confirmName}
          onChangeText={setConfirmName}
          placeholder={hardTarget?.name}
          autoCapitalize="none"
        />
        {isLocalMode ? (
          <Text variant="caption" tone="muted">
            Local mode: typing the account name is the confirmation - there is no server password on this device.
          </Text>
        ) : challengeToken ? (
          <TextField
            label="Emailed code"
            value={otp}
            onChangeText={setOtp}
            placeholder="6-digit code"
            keyboardType="number-pad"
            maxLength={6}
          />
        ) : (
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your fynd.money password"
            secureTextEntry
          />
        )}
        {formError ? (
          <Text variant="caption" color={colors.expense}>
            {formError}
          </Text>
        ) : null}
        {hardTarget && confirmName.trim() !== hardTarget.name ? (
          <Text variant="caption" tone="muted">
            Type the account name exactly as shown to continue.
          </Text>
        ) : !isLocalMode && (challengeToken ? otp.trim().length < 6 : password.length === 0) ? (
          <Text variant="caption" tone="muted">
            {challengeToken ? 'Enter the 6-digit code sent to your email to continue.' : 'Enter your password to continue.'}
          </Text>
        ) : null}
        {isLocalMode ? null : challengeToken ? (
          <Button
            label="Use password instead"
            variant="ghost"
            fullWidth
            disabled={busy}
            onPress={() => {
              setChallengeToken(null);
              setOtp('');
              setFormError(null);
            }}
          />
        ) : (
          <Button label="Email me a code instead" variant="ghost" fullWidth loading={busy} onPress={() => void sendOtp()} />
        )}
      </View>
    </Sheet>
  );

  return { confirmDelete, hardDeleteSheet };
}
