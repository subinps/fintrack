import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  InlineBanner,
  ListItem,
  Screen,
  SectionHeader,
  Sheet,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useChangePassword, useGetSessions, useGetUser } from '../../src/hooks/useQueries';
import api from '../../src/lib/api';
import * as SecureStore from '../../src/lib/secureStore';
import { logError } from '../../src/lib/logError';
import { detectDeviceTimeZone, getSuggestedTimeZones, isValidTimeZone } from '../../src/lib/timezone';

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

  const [showPasswordSheet, setShowPasswordSheet] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [editName, setEditName] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [showTimezoneSheet, setShowTimezoneSheet] = useState(false);
  const [editTimezone, setEditTimezone] = useState('');
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const [savingTimezone, setSavingTimezone] = useState(false);

  const deviceTimezone = detectDeviceTimeZone();
  const currentTimezone = isLocalMode ? deviceTimezone : (user?.timezone ?? deviceTimezone);
  const suggestedTimezones = getSuggestedTimeZones([currentTimezone, deviceTimezone]);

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

  const handleUpdateTimezone = async (nextTimezone?: string) => {
    const candidate = (nextTimezone ?? editTimezone).trim();
    if (!isValidTimeZone(candidate)) {
      setTimezoneError('Enter a valid IANA timezone (for example Asia/Kolkata or America/New_York).');
      return;
    }
    setSavingTimezone(true);
    setTimezoneError(null);
    try {
      const res = await api.put('/auth/me', { timezone: candidate });
      await refetchUser();
      try {
        const prevRaw = await SecureStore.getItemAsync('user');
        const prev = prevRaw ? (JSON.parse(prevRaw) as Record<string, unknown>) : {};
        await SecureStore.setItemAsync('user', JSON.stringify({ ...prev, timezone: res.data?.timezone ?? candidate }));
      } catch {
        // Ignore SecureStore mirror failure
      }
      setShowTimezoneSheet(false);
      snackbar.show({ message: `Timezone updated to ${candidate}` });
    } catch (error) {
      logError('settings', error);
      setTimezoneError('Could not update timezone. Check your connection and try again.');
    } finally {
      setSavingTimezone(false);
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

  return (
    <Screen
      title="Account & Security"
      subtitle="Profile, sign-in methods, devices & backups"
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
            <ListItem
              title="Timezone"
              subtitle={currentTimezone}
              icon="globe-outline"
              iconTone={colors.info}
              chevron
              divider
              onPress={() => {
                setEditTimezone(currentTimezone);
                setTimezoneError(null);
                setShowTimezoneSheet(true);
              }}
            />
          ) : (
            <ListItem
              title="Device timezone"
              subtitle={deviceTimezone}
              icon="globe-outline"
              iconTone={colors.info}
              divider
            />
          )}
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
        <SectionHeader title="Backups & data" icon="archive-outline" iconTone={colors.info} />
        <Card padding={0}>
          <ListItem
            title="Backups, reset & account deletion"
            subtitle="Export or restore JSON backups, reset data, or erase account"
            icon="server-outline"
            iconTone={colors.info}
            chevron
            onPress={() => router.push('/settings/data-backup')}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Session" icon="log-out-outline" iconTone={colors.mutedForeground} />
        <Card padding={0}>
          <ListItem
            title="Log out"
            subtitle={isLocalMode ? 'Leave offline mode' : 'Sign out of this device'}
            icon="log-out-outline"
            iconTone={colors.expense}
            chevron
            onPress={handleLogout}
          />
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
        visible={showTimezoneSheet}
        onClose={() => setShowTimezoneSheet(false)}
        title="Account timezone"
        description="Controls today's date and chronological sort across mobile, web, and MCP."
      >
        <View style={{ gap: space.md }}>
          {deviceTimezone !== editTimezone ? (
            <Button
              label={`Use device timezone (${deviceTimezone})`}
              variant="tonal"
              fullWidth
              loading={savingTimezone}
              onPress={() => void handleUpdateTimezone(deviceTimezone)}
            />
          ) : null}
          <TextField
            label="IANA timezone"
            value={editTimezone}
            onChangeText={(text) => {
              setEditTimezone(text);
              setTimezoneError(null);
            }}
            placeholder="e.g. Asia/Kolkata or America/New_York"
            autoCapitalize="none"
            autoCorrect={false}
            error={timezoneError ?? undefined}
          />
          <View style={{ gap: space.xs }}>
            <Text variant="caption" color={colors.mutedForeground}>
              Quick presets
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {suggestedTimezones.map((tz) => (
                <Chip
                  key={tz}
                  label={tz}
                  compact
                  selected={editTimezone.trim() === tz}
                  onPress={() => {
                    setEditTimezone(tz);
                    setTimezoneError(null);
                  }}
                />
              ))}
            </View>
          </View>
          <Button label="Save timezone" fullWidth loading={savingTimezone} onPress={() => void handleUpdateTimezone()} />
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
    </Screen>
  );
}
