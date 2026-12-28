import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Button,
  Card,
  Chip,
  InlineBanner,
  ListItem,
  Screen,
  SectionHeader,
  SelectField,
  Sheet,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useChangePassword, useGetSessions, useGetUser } from '../../src/hooks/useQueries';
import { useBillingStatus } from '../../src/hooks/useBilling';
import {
  isPlayBillingAvailable,
  restoreGooglePlayPurchases,
  subscribeWithGooglePlay,
} from '../../src/services/playBilling';
import api from '../../src/lib/api';
import * as SecureStore from '../../src/lib/secureStore';
import { logError } from '../../src/lib/logError';
import { detectDeviceTimeZone, getSuggestedTimeZones, isValidTimeZone } from '../../src/lib/timezone';
import {
  ProfileAvatar,
  ProfileAvatarPickerSheet,
  useProfileAvatar,
} from '../../src/components/ProfileAvatar';

export default function AccountSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode, signOut } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions, refetch: refetchSessions, isRefetching: sessionsRefreshing } = useGetSessions();
  const { data: billing, refetch: refetchBilling } = useBillingStatus(!isLocalMode);
  const [billingBusy, setBillingBusy] = useState<'subscribe' | 'restore' | null>(null);
  const playAvailable = isPlayBillingAvailable();
  const hasPassword = user?.hasPassword !== false;
  const googleConnected = Boolean(user?.googleConnected);
  const changePassword = useChangePassword();

  const [showPasswordSheet, setShowPasswordSheet] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const { avatarId, setAvatarId } = useProfileAvatar();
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
  const initials = (user?.name ?? 'F')
    .split(' ')
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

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

  const handlePlaySubscribe = async () => {
    setBillingBusy('subscribe');
    try {
      const result = await subscribeWithGooglePlay();
      snackbar.show({ message: result.message });
      if (result.ok) {
        await refetchBilling();
      }
    } finally {
      setBillingBusy(null);
    }
  };

  const handlePlayRestore = async () => {
    setBillingBusy('restore');
    try {
      const result = await restoreGooglePlayPurchases();
      snackbar.show({ message: result.message });
      if (result.ok) {
        await refetchBilling();
      }
    } finally {
      setBillingBusy(null);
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
      info="security"
      refreshing={userRefreshing || sessionsRefreshing}
      onRefresh={() => {
        if (!isLocalMode) {
          void Promise.all([refetchUser(), refetchSessions()]);
        }
      }}
    >
      <Card padding={space.lg} style={{ gap: space.md, overflow: 'hidden' }}>
        <LinearGradient
          colors={[alpha(colors.primary, 0.14), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change profile icon"
            hitSlop={6}
            onPress={() => setAvatarPickerOpen(true)}
            style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1 })}
          >
            <ProfileAvatar
              avatarId={avatarId}
              initials={initials}
              size={54}
              showEditBadge
              borderColor={colors.card}
            />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {user?.name ?? 'Your account'}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1} selectable>
              {user?.email ?? 'Stored on this device'}
            </Text>
          </View>
          <Button
            label="Edit"
            variant="tonal"
            size="sm"
            icon="create-outline"
            onPress={() => {
              setEditName(user?.name ?? '');
              setProfileError(null);
              setShowProfileSheet(true);
            }}
          />
        </View>
        {joinedLabel ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Chip label={`Member since ${joinedLabel}`} compact icon="calendar-outline" />
          </View>
        ) : null}
      </Card>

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
          icon="person-circle-outline"
          iconTone={colors.primary}
        />
        <Card padding={0}>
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
              <ListItem
                title="Active devices"
                subtitle={
                  sessions
                    ? `${sessions.length} signed-in ${sessions.length === 1 ? 'device' : 'devices'}`
                    : 'Manage signed-in devices'
                }
                icon="shield-checkmark-outline"
                iconTone={colors.income}
                chevron
                onPress={() => router.push('/settings/sessions')}
              />
            </>
          ) : null}
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Plan & billing" icon="sparkles-outline" iconTone={colors.primary} />
        <Card padding={space.lg} style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Text variant="title">
              {isLocalMode
                ? 'Local Mode'
                : !billing || !billing.billingEnabled
                  ? 'Self-hosted'
                  : billing.status === 'ACTIVE'
                    ? 'fynd Plus Active'
                    : billing.status === 'TRIAL'
                      ? 'fynd Plus Trial'
                      : billing.status === 'EXEMPT'
                        ? 'fynd Plus (Exempt)'
                        : billing.status === 'PAST_DUE'
                          ? 'Payment Pending'
                          : 'Trial Ended'}
            </Text>
            <Chip
              label={
                isLocalMode || !billing?.billingEnabled
                  ? 'Always free'
                  : billing.status === 'ACTIVE'
                    ? 'Active'
                    : billing.status === 'TRIAL'
                      ? `${billing.trialDaysLeft}d left`
                      : billing.status === 'EXEMPT'
                        ? 'Exempt'
                        : 'Action needed'
              }
              compact
              tone={
                billing?.status === 'EXPIRED'
                  ? alpha(colors.expense, 0.14)
                  : billing?.status === 'TRIAL'
                    ? alpha(colors.warning, 0.14)
                    : alpha(colors.income, 0.14)
              }
              toneText={
                billing?.status === 'EXPIRED'
                  ? colors.expense
                  : billing?.status === 'TRIAL'
                    ? colors.warning
                    : colors.income
              }
            />
          </View>
          <Text variant="caption" tone="muted">
            {isLocalMode
              ? 'Your ledger stays offline on this phone and is always free.'
              : !billing || !billing.billingEnabled
                ? 'This server has no trial or paywall enabled.'
                : billing.status === 'ACTIVE'
                  ? `fynd Plus is active.${billing.currentPeriodEnd ? ` Current period ends ${new Date(billing.currentPeriodEnd).toLocaleDateString()}.` : ''}`
                  : billing.status === 'TRIAL'
                    ? `Free trial ends in ${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? 'day' : 'days'}. After that, fynd Plus is ₹${billing.priceInr}/month. Local Mode stays free forever.`
                    : billing.status === 'EXEMPT'
                      ? 'This account has full fynd Plus access.'
                      : 'Your trial has ended. You can still view and export your data, or switch to Local Mode (always free).'}
          </Text>
          {!isLocalMode && billing?.billingEnabled && billing.status !== 'EXEMPT' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.sm }}>
              {billing.status !== 'ACTIVE' ? (
                <Button
                  label={`Subscribe on Google Play (₹${billing.priceInr}/mo)`}
                  size="sm"
                  icon="card-outline"
                  loading={billingBusy === 'subscribe'}
                  disabled={billingBusy !== null || !playAvailable}
                  onPress={() => void handlePlaySubscribe()}
                />
              ) : null}
              <Button
                label="Restore purchases"
                variant="tonal"
                size="sm"
                icon="refresh-outline"
                loading={billingBusy === 'restore'}
                disabled={billingBusy !== null || !playAvailable}
                onPress={() => void handlePlayRestore()}
              />
              {!playAvailable ? (
                <Text variant="caption" tone="muted">
                  Google Play Billing activates in the Play Store Android release build.
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={{ paddingTop: space.xs }}>
            <Button
              label="Manage plan, billing & cancellation"
              variant="ghost"
              size="sm"
              icon="chevron-forward-outline"
              onPress={() => router.push('/settings/billing')}
            />
          </View>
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

      <Sheet
        visible={showProfileSheet}
        onClose={() => setShowProfileSheet(false)}
        title="Edit profile"
        description="The name shown on your dashboard."
        footer={<Button label="Save" fullWidth loading={savingProfile} onPress={() => void handleUpdateProfile()} />}
      >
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
        </View>
      </Sheet>

      <Sheet
        visible={showTimezoneSheet}
        onClose={() => setShowTimezoneSheet(false)}
        title="Account timezone"
        description="Controls today's date and chronological sort across mobile, web, and MCP."
        footer={<Button label="Save timezone" fullWidth loading={savingTimezone} onPress={() => void handleUpdateTimezone()} />}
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
          <SelectField
            label="Quick presets"
            value={suggestedTimezones.includes(editTimezone.trim()) ? editTimezone.trim() : ''}
            options={suggestedTimezones.map((tz) => ({ value: tz, label: tz, icon: 'globe-outline' as const }))}
            onChange={(tz) => {
              setEditTimezone(tz);
              setTimezoneError(null);
            }}
            placeholder="Pick a common timezone…"
            icon="globe-outline"
            searchable
            sheetTitle="Select timezone"
          />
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
        footer={
          <Button
            label={hasPassword ? 'Change password' : 'Create password'}
            fullWidth
            loading={changePassword.isPending}
            onPress={() => void handleChangePassword()}
          />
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
        </View>
      </Sheet>
      <ProfileAvatarPickerSheet
        visible={avatarPickerOpen}
        selectedId={avatarId}
        initials={initials}
        onSelect={setAvatarId}
        onClose={() => setAvatarPickerOpen(false)}
      />
    </Screen>
  );
}
