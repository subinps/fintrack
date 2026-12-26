import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import {
  useDeleteUser,
  useGetUser,
  useResetData,
  useSendDeleteAccountOtp,
  useSendResetDataOtp,
} from '../../src/hooks/useQueries';
import api from '../../src/lib/api';
import { logError } from '../../src/lib/logError';

export default function DataBackupSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode, signOut } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const { data: user, refetch: refetchUser } = useGetUser();
  const hasPassword = user?.hasPassword !== false;
  const [emailOtpAvailable, setEmailOtpAvailable] = useState(true);

  useEffect(() => {
    if (isLocalMode) {
      setEmailOtpAvailable(false);
      return;
    }
    let cancelled = false;
    api
      .get('/auth/capabilities', { timeout: 5000 })
      .then((res) => {
        if (cancelled) return;
        const avail = res.data?.emailOtpAvailable ?? res.data?.smtpConfigured;
        if (typeof avail === 'boolean') setEmailOtpAvailable(avail);
      })
      .catch(() => {
        // Keep existing default when unreachable.
      });
    return () => {
      cancelled = true;
    };
  }, [isLocalMode]);
  const resetData = useResetData();
  const sendResetOtp = useSendResetDataOtp();
  const sendDeleteOtp = useSendDeleteAccountOtp();
  const deleteUser = useDeleteUser();

  const [busy, setBusy] = useState<'export' | 'import' | null>(null);

  const [showResetSheet, setShowResetSheet] = useState(false);
  const [resetAuthMethod, setResetAuthMethod] = useState<'password' | 'otp'>('password');
  const [resetPassword, setResetPassword] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetChallengeToken, setResetChallengeToken] = useState<string | null>(null);
  const [resetMaskedEmail, setResetMaskedEmail] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const [showDeleteSheet, setShowDeleteSheet] = useState(false);
  const [deleteAuthMethod, setDeleteAuthMethod] = useState<'password' | 'otp'>('password');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteOtp, setDeleteOtp] = useState('');
  const [deleteChallengeToken, setDeleteChallengeToken] = useState<string | null>(null);
  const [deleteMaskedEmail, setDeleteMaskedEmail] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleExport = async () => {
    setBusy('export');
    try {
      const response = await api.get('/user/export');
      const filename = `fynd_money_backup_${new Date().toISOString().split('T')[0]}.json`;
      const jsonText = JSON.stringify(response.data, null, 2);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        snackbar.show({ message: `Downloaded ${filename}` });
        return;
      }
      const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
      if (!directory) throw new Error('No writable directory for the export');
      const fileUri = `${directory}${filename}`;
      await FileSystem.writeAsStringAsync(fileUri, jsonText, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      try {
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri);
        } else {
          snackbar.show({ message: 'Sharing is not available on this device', tone: 'expense' });
        }
      } finally {
        await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Export failed', tone: 'expense' });
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      showAlert(
        'Import backup',
        isLocalMode
          ? 'Importing replaces your offline ledger on this device with the accounts and transactions from this backup. Continue?'
          : 'Importing creates new accounts and transactions. It does not look for duplicates. Continue?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Import',
            onPress: async () => {
              setBusy('import');
              try {
                const formData = new FormData();
                if (Platform.OS === 'web' && (file as { file?: File }).file) {
                  formData.append('file', (file as { file: File }).file);
                } else {
                  formData.append('file', {
                    uri: file.uri,
                    name: file.name,
                    type: file.mimeType || 'application/json',
                  } as unknown as Blob);
                }
                await api.post('/user/import', formData, {
                  headers: { 'Content-Type': 'multipart/form-data' },
                });
                await refetchUser();
                snackbar.show({ message: 'Backup imported' });
              } catch (error) {
                logError('settings', error);
                snackbar.show({ message: 'Import failed', tone: 'expense' });
              } finally {
                setBusy(null);
              }
            },
          },
        ],
      );
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not open the file picker', tone: 'expense' });
    }
  };

  const handleResetData = () => {
    if (isLocalMode) {
      showAlert('Reset data', 'This deletes every transaction and account. It cannot be undone.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              await resetData.mutateAsync(undefined);
              snackbar.show({ message: 'All data reset' });
            } catch {
              snackbar.show({ message: 'Reset failed', tone: 'expense' });
            }
          },
        },
      ]);
      return;
    }
    setResetAuthMethod(hasPassword ? 'password' : 'otp');
    setResetPassword('');
    setResetOtp('');
    setResetChallengeToken(null);
    setResetMaskedEmail(null);
    setResetError(null);
    setShowResetSheet(true);
  };

  const handleSendResetOtp = async () => {
    setResetError(null);
    try {
      const res = await sendResetOtp.mutateAsync();
      setResetChallengeToken(res.challengeToken);
      setResetMaskedEmail(res.maskedEmail || user?.email || 'your email');
      setResetOtp('');
      snackbar.show({ message: res.message || 'Verification code sent to your email' });
    } catch (error: any) {
      setResetError(error?.response?.data?.error || 'Could not send verification code');
    }
  };

  const handleConfirmResetData = async () => {
    setResetError(null);
    if (resetAuthMethod === 'password') {
      if (!resetPassword.trim()) {
        setResetError('Enter your password to reset all data.');
        return;
      }
      try {
        await resetData.mutateAsync({ password: resetPassword });
        setShowResetSheet(false);
        setResetPassword('');
        snackbar.show({ message: 'All data reset' });
      } catch (error: any) {
        setResetError(error?.response?.data?.error || 'Reset failed');
      }
      return;
    }

    const cleanOtp = resetOtp.replace(/\s+/g, '');
    if (!resetChallengeToken) {
      setResetError('Tap "Send verification code" first.');
      return;
    }
    if (cleanOtp.length !== 6) {
      setResetError('Enter the 6-digit code from your email.');
      return;
    }
    try {
      await resetData.mutateAsync({ otp: cleanOtp, challengeToken: resetChallengeToken });
      setShowResetSheet(false);
      setResetOtp('');
      setResetChallengeToken(null);
      snackbar.show({ message: 'All data reset' });
    } catch (error: any) {
      setResetError(error?.response?.data?.error || 'Reset failed');
    }
  };

  const handleDeleteAccount = () => {
    setDeleteAuthMethod(hasPassword ? 'password' : 'otp');
    setDeletePassword('');
    setDeleteOtp('');
    setDeleteChallengeToken(null);
    setDeleteMaskedEmail(null);
    setDeleteError(null);
    setShowDeleteSheet(true);
  };

  const handleSendDeleteOtp = async () => {
    setDeleteError(null);
    try {
      const res = await sendDeleteOtp.mutateAsync();
      setDeleteChallengeToken(res.challengeToken);
      setDeleteMaskedEmail(res.maskedEmail || user?.email || 'your email');
      setDeleteOtp('');
      snackbar.show({ message: res.message || 'Verification code sent to your email' });
    } catch (error: any) {
      setDeleteError(error?.response?.data?.error || 'Could not send verification code');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setDeleteError(null);
    let payload: { password?: string; otp?: string; challengeToken?: string };
    if (deleteAuthMethod === 'password') {
      if (!deletePassword.trim()) {
        setDeleteError('Enter your password to delete your account.');
        return;
      }
      payload = { password: deletePassword };
    } else {
      const cleanOtp = deleteOtp.replace(/\s+/g, '');
      if (!deleteChallengeToken) {
        setDeleteError('Tap "Send verification code" first.');
        return;
      }
      if (cleanOtp.length !== 6) {
        setDeleteError('Enter the 6-digit code from your email.');
        return;
      }
      payload = { otp: cleanOtp, challengeToken: deleteChallengeToken };
    }

    try {
      await deleteUser.mutateAsync(payload);
      setShowDeleteSheet(false);
      await signOut({ clearCache: true, skipServerLogout: true });
      router.replace('/auth/welcome');
    } catch (error: any) {
      setDeleteError(error?.response?.data?.error || 'Could not delete the account');
    }
  };

  const handleEraseDevice = () => {
    showAlert(
      'Erase this device?',
      'Every account, transaction, budget and goal stored on this phone is deleted. There is no copy on a server. Export a backup first if you may want the data.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Erase',
          style: 'destructive',
          onPress: async () => {
            try {
              await resetData.mutateAsync(undefined);
              await signOut({ clearCache: true, skipServerLogout: true });
              router.replace('/auth/welcome');
              snackbar.show({ message: 'Device data and cache cleared' });
            } catch (error) {
              logError('settings', error);
              snackbar.show({ message: 'Could not erase the data', tone: 'expense' });
            }
          },
        },
      ],
    );
  };

  return (
    <Screen title="Backups & Reset" eyebrow="Data control" subtitle="Export, restore or erase ledger records" info="backup">
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="JSON backups"
          hint="Save or restore your full fynd.money ledger"
          icon="archive-outline"
          iconTone={colors.info}
        />
        <Card padding={0}>
          <ListItem
            title="Export JSON backup"
            subtitle="Save all accounts and transactions"
            icon="download-outline"
            iconTone={colors.income}
            chevron
            divider
            onPress={() => void handleExport()}
            trailing={busy === 'export' ? <Chip label="Working" /> : undefined}
          />
          <ListItem
            title="Import JSON backup"
            subtitle="Restore from a fynd.money backup"
            icon="cloud-upload-outline"
            iconTone={colors.info}
            chevron
            onPress={() => void handleImport()}
            trailing={busy === 'import' ? <Chip label="Working" /> : undefined}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Danger zone"
          hint="Irreversible ledger resets & deletion"
          icon="warning-outline"
          iconTone={colors.expense}
          info="accountDeletion"
        />
        <Card padding={0}>
          <ListItem
            title="Reset financial data"
            subtitle="Clear ledger & keep your account"
            icon="refresh-outline"
            iconTone={colors.warning}
            chevron
            divider
            onPress={handleResetData}
          />
          {isLocalMode ? (
            <ListItem
              title="Erase this device"
              subtitle="Remove all local ledger data & cache"
              icon="trash-outline"
              iconTone={colors.expense}
              chevron
              onPress={handleEraseDevice}
            />
          ) : (
            <ListItem
              title="Delete account permanently"
              subtitle="Erase your personal data; shared groups stay for others"
              icon="trash-outline"
              iconTone={colors.expense}
              chevron
              onPress={handleDeleteAccount}
            />
          )}
        </Card>
      </View>

      <Sheet
        visible={showResetSheet}
        onClose={() => setShowResetSheet(false)}
        title="Reset all financial data"
        description={`Deletes every account, transaction, budget, goal, and split group while keeping your login active. Verify with ${hasPassword ? (emailOtpAvailable ? 'your password or an email OTP' : 'your password') : 'an email OTP'}.`}
        footer={
          <View style={{ gap: space.xs }}>
            {(resetAuthMethod === 'password' && hasPassword) || resetChallengeToken ? (
              <Button
                label={resetData.isPending ? 'Resetting…' : 'Reset all financial data'}
                variant="danger"
                fullWidth
                loading={resetData.isPending}
                disabled={
                  resetData.isPending ||
                  (resetAuthMethod === 'password' ? !resetPassword.trim() : !resetChallengeToken || resetOtp.length !== 6)
                }
                onPress={() => void handleConfirmResetData()}
              />
            ) : null}
            <Button
              label="Cancel"
              variant="ghost"
              fullWidth
              disabled={resetData.isPending}
              onPress={() => setShowResetSheet(false)}
            />
          </View>
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <SensitiveActionAuthFields
            hasPassword={hasPassword}
            emailOtpAvailable={emailOtpAvailable}
            email={user?.email}
            method={resetAuthMethod}
            onMethodChange={(next) => {
              setResetAuthMethod(next);
              setResetError(null);
            }}
            password={resetPassword}
            onPasswordChange={(text) => {
              setResetPassword(text);
              setResetError(null);
            }}
            otp={resetOtp}
            onOtpChange={(text) => {
              setResetOtp(text);
              setResetError(null);
            }}
            challengeToken={resetChallengeToken}
            maskedEmail={resetMaskedEmail}
            error={resetError}
            sendingOtp={sendResetOtp.isPending}
            onSendOtp={() => void handleSendResetOtp()}
            submitDisabled={
              resetData.isPending ||
              (resetAuthMethod === 'password' ? !resetPassword.trim() : !resetChallengeToken || resetOtp.length !== 6)
            }
            submitLoading={resetData.isPending}
          />
        </View>
      </Sheet>

      <Sheet
        visible={showDeleteSheet}
        onClose={() => setShowDeleteSheet(false)}
        title="Delete account permanently"
        description={`Permanently deletes your login, sessions, accounts, and every transaction. This cannot be undone. Export a backup first if you want to keep a copy. Verify with ${hasPassword ? (emailOtpAvailable ? 'your password or an email OTP' : 'your password') : `an email OTP sent to ${user?.email ?? 'your email'}`}.`}
        footer={
          <View style={{ gap: space.xs }}>
            {(deleteAuthMethod === 'password' && hasPassword) || deleteChallengeToken ? (
              <Button
                label={deleteUser.isPending ? 'Deleting…' : 'Delete account permanently'}
                variant="danger"
                fullWidth
                loading={deleteUser.isPending}
                disabled={
                  deleteUser.isPending ||
                  (deleteAuthMethod === 'password' ? !deletePassword.trim() : !deleteChallengeToken || deleteOtp.length !== 6)
                }
                onPress={() => void handleConfirmDeleteAccount()}
              />
            ) : null}
            <Button
              label="Cancel"
              variant="ghost"
              fullWidth
              disabled={deleteUser.isPending}
              onPress={() => setShowDeleteSheet(false)}
            />
          </View>
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <SensitiveActionAuthFields
            hasPassword={hasPassword}
            emailOtpAvailable={emailOtpAvailable}
            email={user?.email}
            method={deleteAuthMethod}
            onMethodChange={(next) => {
              setDeleteAuthMethod(next);
              setDeleteError(null);
            }}
            password={deletePassword}
            onPasswordChange={(text) => {
              setDeletePassword(text);
              setDeleteError(null);
            }}
            otp={deleteOtp}
            onOtpChange={(text) => {
              setDeleteOtp(text);
              setDeleteError(null);
            }}
            challengeToken={deleteChallengeToken}
            maskedEmail={deleteMaskedEmail}
            error={deleteError}
            sendingOtp={sendDeleteOtp.isPending}
            onSendOtp={() => void handleSendDeleteOtp()}
            submitDisabled={
              deleteUser.isPending ||
              (deleteAuthMethod === 'password' ? !deletePassword.trim() : !deleteChallengeToken || deleteOtp.length !== 6)
            }
            submitLoading={deleteUser.isPending}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function SensitiveActionAuthFields({
  hasPassword,
  emailOtpAvailable = true,
  email,
  method,
  onMethodChange,
  password,
  onPasswordChange,
  otp,
  onOtpChange,
  challengeToken,
  maskedEmail,
  error,
  sendingOtp,
  onSendOtp,
  submitLoading,
  submitDisabled,
}: {
  hasPassword: boolean;
  emailOtpAvailable?: boolean;
  email?: string;
  method: 'password' | 'otp';
  onMethodChange: (next: 'password' | 'otp') => void;
  password: string;
  onPasswordChange: (value: string) => void;
  otp: string;
  onOtpChange: (value: string) => void;
  challengeToken: string | null;
  maskedEmail: string | null;
  error: string | null;
  sendingOtp: boolean;
  onSendOtp: () => void;
  submitLoading: boolean;
  submitDisabled: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      {hasPassword && emailOtpAvailable ? (
        <SegmentedControl
          dense
          accessibilityLabel="Verification method"
          options={[
            { value: 'password', label: 'Password' },
            { value: 'otp', label: 'Email OTP' },
          ]}
          value={method}
          onChange={onMethodChange}
        />
      ) : !hasPassword ? (
        <Text variant="caption" tone="muted">
          {emailOtpAvailable
            ? 'Signed in via Google with no password set. Verify via email OTP, or create a password in Account Settings.'
            : 'Email (SMTP) is not configured on this server. Create a password in Account Settings first to confirm this action.'}
        </Text>
      ) : null}

      {(method === 'password' || !emailOtpAvailable) && hasPassword ? (
        <>
          <TextField
            label="Current password"
            value={password}
            onChangeText={onPasswordChange}
            placeholder="Enter your password"
            secureTextEntry
            error={error ?? undefined}
          />
          {submitDisabled && !submitLoading ? (
            <Text variant="caption" tone="muted">
              Enter your password to continue.
            </Text>
          ) : null}
        </>
      ) : (
        <>
          {challengeToken ? (
            <Text variant="caption" tone="muted">
              Code sent to {maskedEmail || email || 'your email'}. Valid for 10 minutes.
            </Text>
          ) : null}
          <Button
            label={
              sendingOtp
                ? 'Sending code…'
                : challengeToken
                  ? 'Resend verification code'
                  : 'Send verification code to email'
            }
            variant="outline"
            fullWidth
            loading={sendingOtp}
            onPress={onSendOtp}
          />
          {challengeToken ? (
            <>
              <TextField
                label="6-digit verification code"
                value={otp}
                onChangeText={(text) => onOtpChange(text.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                keyboardType="number-pad"
                maxLength={6}
                error={error ?? undefined}
              />
              {submitDisabled && !submitLoading ? (
                <Text variant="caption" tone="muted">
                  Enter the 6-digit code sent to your email to continue.
                </Text>
              ) : null}
            </>
          ) : error ? (
            <Text variant="caption" color={colors.expense}>
              {error}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}
