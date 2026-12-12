import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import {
  Button,
  Card,
  Chip,
  InlineBanner,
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
  useChangePassword,
  useDeleteUser,
  useGetSessions,
  useGetUser,
  useResetData,
  useSendDeleteAccountOtp,
  useSendResetDataOtp,
} from '../../src/hooks/useQueries';
import api from '../../src/lib/api';
import { logError } from '../../src/lib/logError';

export default function AccountSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode, signOut } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions, refetch: refetchSessions, isRefetching: sessionsRefreshing } = useGetSessions();
  const hasPassword = user?.hasPassword !== false;
  const googleConnected = Boolean(user?.googleConnected);
  const changePassword = useChangePassword();
  const resetData = useResetData();
  const sendResetOtp = useSendResetDataOtp();
  const sendDeleteOtp = useSendDeleteAccountOtp();
  const deleteUser = useDeleteUser();

  const [showPasswordSheet, setShowPasswordSheet] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [editName, setEditName] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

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

  const [busy, setBusy] = useState<string | null>(null);

  const joinedLabel =
    !isLocalMode && user?.createdAt
      ? new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
      : null;

  const handleUpdateProfile = async () => {
    if (!editName.trim()) {
      setProfileError('Enter a name so we know who the books belong to.');
      return;
    }
    setSavingProfile(true);
    try {
      await api.put('/auth/me', { name: editName.trim() });
      await refetchUser();
      setShowProfileSheet(false);
      snackbar.show({ message: 'Profile updated' });
    } catch (error) {
      logError('settings', error);
      setProfileError('We could not save that. Check your connection and try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError(null);
    if (hasPassword && !currentPassword) {
      setPasswordError('Enter your current password to continue.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    try {
      await changePassword.mutateAsync(hasPassword ? { currentPassword, newPassword } : { newPassword });
      await refetchUser();
      setShowPasswordSheet(false);
      setCurrentPassword('');
      setNewPassword('');
      snackbar.show({ message: hasPassword ? 'Password updated' : 'Password created' });
    } catch {
      setPasswordError('Could not save password. Check your details and try again.');
    }
  };

  const handleLogout = () => {
    showAlert('Log out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log Out', style: 'destructive', onPress: async () => signOut() },
    ]);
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

  const handleExport = async () => {
    setBusy('export');
    try {
      const response = await api.get('/user/export');
      const filename = `fintrack_backup_${new Date().toISOString().split('T')[0]}.json`;
      const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
      if (!directory) throw new Error('No writable directory for the export');
      const fileUri = `${directory}${filename}`;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(response.data, null, 2), {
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
        'Importing creates new accounts and transactions. It does not look for duplicates. Continue?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Import',
            onPress: async () => {
              setBusy('import');
              try {
                const formData = new FormData();
                formData.append('file', {
                  uri: file.uri,
                  name: file.name,
                  type: file.mimeType || 'application/json',
                } as unknown as Blob);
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

  return (
    <Screen
      title="Account & Data"
      subtitle="Identity, backups, devices & account reset"
      refreshing={userRefreshing || sessionsRefreshing}
      onRefresh={() => {
        if (!isLocalMode) {
          void Promise.all([refetchUser(), refetchSessions()]);
        }
      }}
    >
      {isLocalMode ? (
        <InlineBanner
          tone="info"
          icon="cloud-offline-outline"
          title="Stored on this device"
          body="Local mode keeps data only on this phone. Log out and sign in whenever you want cloud sync."
        />
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Identity & sign-in"
          hint={joinedLabel ? `Member since ${joinedLabel}` : undefined}
          icon="person-circle-outline"
          iconTone={colors.primary}
        />
        <Card padding={0}>
          <ListItem
            title="Display name"
            subtitle={user?.name ?? 'Set your display name'}
            icon="person-outline"
            iconTone={colors.primary}
            chevron
            divider
            onPress={() => {
              setEditName(user?.name ?? '');
              setProfileError(null);
              setShowProfileSheet(true);
            }}
          />
          {!isLocalMode ? (
            <>
              <ListItem
                title={hasPassword ? 'Change password' : 'Create password'}
                subtitle={hasPassword ? 'Email & password enabled' : 'Add a password for email sign-in & MCP'}
                icon="key-outline"
                iconTone={hasPassword ? colors.mutedForeground : colors.warning}
                chevron
                divider
                onPress={() => {
                  setPasswordError(null);
                  setCurrentPassword('');
                  setNewPassword('');
                  setShowPasswordSheet(true);
                }}
              />
              <ListItem
                title="Google account"
                subtitle={googleConnected ? 'Connected' : 'Not linked'}
                icon="logo-google"
                iconTone={googleConnected ? colors.income : colors.mutedForeground}
                trailing={
                  <Chip
                    label={googleConnected ? 'Linked' : 'Not linked'}
                    compact
                    tone={googleConnected ? colors.income : undefined}
                  />
                }
                divider
              />
            </>
          ) : null}
          <ListItem
            title="Active devices"
            subtitle={
              isLocalMode
                ? 'This device only'
                : sessions
                  ? `${sessions.length} signed-in ${sessions.length === 1 ? 'device' : 'devices'}`
                  : 'Manage signed-in devices'
            }
            icon="shield-checkmark-outline"
            iconTone={colors.income}
            chevron
            onPress={() => router.push('/settings/sessions')}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Backups"
          hint="Export or restore your ledger in JSON"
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
            subtitle="Restore from a FinTrack backup"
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
          title="Session & danger zone"
          icon="warning-outline"
          iconTone={colors.expense}
          info="accountDeletion"
        />
        <Card padding={0}>
          <ListItem
            title="Log out"
            subtitle={isLocalMode ? 'Leave offline mode' : 'Sign out of this device'}
            icon="log-out-outline"
            iconTone={colors.mutedForeground}
            chevron
            divider
            onPress={handleLogout}
          />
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

      <Sheet visible={showProfileSheet} onClose={() => setShowProfileSheet(false)} title="Edit profile" description="The name shown on your dashboard.">
        <View style={{ gap: space.md }}>
          <TextField
            label="Name"
            value={editName}
            onChangeText={(text) => {
              setEditName(text);
              setProfileError(null);
            }}
            placeholder="e.g. Asha Menon"
            autoCapitalize="words"
            error={profileError ?? undefined}
          />
          <Button label="Save" fullWidth loading={savingProfile} onPress={() => void handleUpdateProfile()} />
        </View>
      </Sheet>

      <Sheet
        visible={showPasswordSheet}
        onClose={() => setShowPasswordSheet(false)}
        title={hasPassword ? 'Change password' : 'Create password'}
        description={
          hasPassword
            ? 'Pick something you do not reuse elsewhere.'
            : 'Add a password (8+ characters) so you can also sign in with email.'
        }
      >
        <View style={{ gap: space.md }}>
          {hasPassword ? (
            <TextField
              label="Current password"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              error={passwordError ?? undefined}
            />
          ) : null}
          <TextField
            label={hasPassword ? 'New password' : 'Password'}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            error={!hasPassword ? (passwordError ?? undefined) : undefined}
          />
          <Button
            label={hasPassword ? 'Change password' : 'Create password'}
            fullWidth
            loading={changePassword.isPending}
            onPress={() => void handleChangePassword()}
          />
        </View>
      </Sheet>

      <Sheet
        visible={showResetSheet}
        onClose={() => setShowResetSheet(false)}
        title="Reset all financial data"
        description={`Deletes every account, transaction, budget, goal, and split group while keeping your login active. Verify with ${hasPassword ? 'your password or an email OTP' : 'an email OTP'}.`}
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <SensitiveActionAuthFields
            hasPassword={hasPassword}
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
            submitLabel={resetData.isPending ? 'Resetting…' : 'Reset all financial data'}
            submitLoading={resetData.isPending}
            submitDisabled={
              resetData.isPending ||
              (resetAuthMethod === 'password' ? !resetPassword.trim() : !resetChallengeToken || resetOtp.length !== 6)
            }
            onSubmit={() => void handleConfirmResetData()}
          />
        </View>
      </Sheet>

      <Sheet
        visible={showDeleteSheet}
        onClose={() => setShowDeleteSheet(false)}
        title="Delete account permanently"
        description={`Verify with ${hasPassword ? 'your password or an email OTP' : `an email OTP sent to ${user?.email ?? 'your email'}`}. Every record and session will be permanently erased.`}
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <SensitiveActionAuthFields
            hasPassword={hasPassword}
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
            submitLabel={deleteUser.isPending ? 'Deleting…' : 'Delete account permanently'}
            submitLoading={deleteUser.isPending}
            submitDisabled={
              deleteUser.isPending ||
              (deleteAuthMethod === 'password' ? !deletePassword.trim() : !deleteChallengeToken || deleteOtp.length !== 6)
            }
            onSubmit={() => void handleConfirmDeleteAccount()}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function SensitiveActionAuthFields({
  hasPassword,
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
  submitLabel,
  submitLoading,
  submitDisabled,
  onSubmit,
}: {
  hasPassword: boolean;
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
  submitLabel: string;
  submitLoading: boolean;
  submitDisabled: boolean;
  onSubmit: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      {hasPassword ? (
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
      ) : (
        <Text variant="caption" tone="muted">
          Signed in via Google with no password set — verify via email OTP, or create a password above.
        </Text>
      )}

      {method === 'password' && hasPassword ? (
        <>
          <TextField
            label="Current password"
            value={password}
            onChangeText={onPasswordChange}
            placeholder="Enter your password"
            secureTextEntry
            error={error ?? undefined}
          />
          <Button
            label={submitLabel}
            variant="danger"
            fullWidth
            loading={submitLoading}
            disabled={submitDisabled}
            onPress={onSubmit}
          />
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
              <Button
                label={submitLabel}
                variant="danger"
                fullWidth
                loading={submitLoading}
                disabled={submitDisabled}
                onPress={onSubmit}
              />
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
