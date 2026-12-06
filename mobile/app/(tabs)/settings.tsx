import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from '../../src/lib/secureStore';
import * as Notifications from 'expo-notifications';
import * as LocalAuthentication from 'expo-local-authentication';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { logError } from '../../src/lib/logError';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  Divider,
  FONT_PRESETS,
  InlineBanner,
  ListItem,
  START_TABS,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SubTabScene,
  TEXT_SIZE_OPTIONS,
  useSnackbar,
  Text,
  TextField,
  TimePickerSheet,
  useTheme,
  type AccentId,
  type DensityMode,
  type FontPreset,
  type MotionPreference,
  type StartTab,
  type TextSizePreset,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useGetUser, useChangePassword, useResetData, useDeleteUser, usePushPreferences, useUpdatePushPreferences, useSendTestPush } from '../../src/hooks/useQueries';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import {
  DEFAULT_PUSH_PREFERENCES,
  registerForPushNotificationsAsync,
  syncLocalBillReminders,
  triggerLocalTestNotification,
  unregisterPushTokenAsync,
  type PushPreferences,
} from '../../src/services/pushNotifications';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import api, { clearTokens } from '../../src/lib/api';
import { formatPaise, type NumberSystem } from '../../src/lib/money';
import { CURRENCIES, type ThemeMode } from '../../src/design-system/ThemeProvider';
import { selectionHaptic } from '../../src/lib/haptics';

type SettingsTab = 'STYLE' | 'TOOLS' | 'SECURITY' | 'ACCOUNT';
const SETTINGS_TABS: readonly SettingsTab[] = ['TOOLS', 'STYLE', 'SECURITY', 'ACCOUNT'];

const REMINDER_TITLE = 'Time to track your finances! 💰';

const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function SettingsScreenContent() {
  const router = useRouter();
  const { isLocalMode, signOut } = useAuth();
  const { data: user, refetch: refetchUser } = useGetUser();
  const changePassword = useChangePassword();
  const resetData = useResetData();
  const deleteUser = useDeleteUser();
  const { showAlert } = useAlert();
  const {
    mode,
    setMode,
    accent,
    setAccent,
    fontPreset,
    setFontPreset,
    textSize,
    setTextSize,
    density,
    setDensity,
    hapticsEnabled,
    setHapticsEnabled,
    startTab,
    setStartTab,
    motionPreference,
    setMotionPreference,
    resetOverviewLayout,
    setOverviewCustomiseOpen,
    privacy,
    togglePrivacy,
    reduceMotion,
    colors,
    numberSystem,
    setNumberSystem,
    currency,
    setCurrency,
    locale,
    wide,
  } = useTheme();
  const snackbar = useSnackbar();
  const [activeTab, setActiveTab] = useState<SettingsTab>('TOOLS');
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');

  const selectTab = (next: SettingsTab) => {
    if (next === activeTab) return;
    setTabDir(SETTINGS_TABS.indexOf(next) > SETTINGS_TABS.indexOf(activeTab) ? 'next' : 'prev');
    setActiveTab(next);
  };

  const swipeNextTab = () => {
    const idx = SETTINGS_TABS.indexOf(activeTab);
    if (idx < SETTINGS_TABS.length - 1) selectTab(SETTINGS_TABS[idx + 1]);
  };

  const swipePrevTab = () => {
    const idx = SETTINGS_TABS.indexOf(activeTab);
    if (idx > 0) selectTab(SETTINGS_TABS[idx - 1]);
    else router.navigate('/(tabs)/accounts');
  };

  const [showPasswordSheet, setShowPasswordSheet] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [editName, setEditName] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [reminderTime, setReminderTime] = useState(new Date());
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sendingTestPush, setSendingTestPush] = useState(false);

  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const updatePushPrefs = useUpdatePushPreferences();
  const sendTestPush = useSendTestPush();
  const { data: recurringData } = useRecurringRules();

  const checkNotificationStatus = useCallback(async () => {
    const settings = await Notifications.getPermissionsAsync();
    const granted =
      settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!granted) {
      setNotificationsEnabled(false);
      return;
    }
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const daily = scheduled.find((entry) => entry.content.title === REMINDER_TITLE);
    setNotificationsEnabled(!!daily);
    if (daily?.trigger && 'hour' in daily.trigger) {
      const trigger = daily.trigger as { hour: number; minute: number };
      const date = new Date();
      date.setHours(trigger.hour);
      date.setMinutes(trigger.minute);
      setReminderTime(date);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        await checkNotificationStatus();
        const compatible = await LocalAuthentication.hasHardwareAsync();
        setIsBiometricSupported(compatible);
        if (compatible) {
          const enabled = await SecureStore.getItemAsync('biometric_enabled');
          setBiometricsEnabled(enabled === 'true');
        }
      } catch (error) {
        console.warn('Settings init failed:', error);
      }
    };
    void init();
  }, [checkNotificationStatus]);

  const cancelDailyRemindersOnly = async () => {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((entry) => entry.content.title === REMINDER_TITLE)
        .map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier).catch(() => undefined))
    );
  };

  const scheduleDailyNotification = async (date: Date) => {
    await cancelDailyRemindersOnly();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: REMINDER_TITLE,
        body: "Don't forget to log your transactions for today.",
        sound: true,
        data: { type: 'DAILY_REMINDER', route: '/(tabs)/transactions' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: date.getHours(),
        minute: date.getMinutes(),
      },
    });
  };

  const toggleNotifications = async (value: boolean) => {
    if (value) {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        showAlert('Permission denied', 'Enable notifications in your system settings to get the daily nudge.');
        setNotificationsEnabled(false);
        return;
      }
      setNotificationsEnabled(true);
      await scheduleDailyNotification(reminderTime);
      snackbar.show({ message: `Daily reminder set for ${formatTime(reminderTime)}` });
    } else {
      await cancelDailyRemindersOnly();
      setNotificationsEnabled(false);
    }
  };

  const togglePushEnabled = async (next: boolean) => {
    void selectionHaptic();
    try {
      if (next) {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') {
          showAlert('Permission denied', 'Allow notifications in system settings to receive split and bill alerts.');
          return;
        }
        if (!isLocalMode) {
          await registerForPushNotificationsAsync({ promptPermission: true, isLocalMode: false }).catch(() => undefined);
        }
      } else if (!isLocalMode) {
        await unregisterPushTokenAsync();
      }
      const updated = await updatePushPrefs.mutateAsync({ enabled: next });
      await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled && updated.billsDue));
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not update push notification settings', tone: 'expense' });
    }
  };

  const togglePushCategory = async (
    key: keyof Omit<PushPreferences, 'enabled'>,
    next: boolean
  ) => {
    void selectionHaptic();
    try {
      const updated = await updatePushPrefs.mutateAsync({ [key]: next });
      if (key === 'billsDue') {
        await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled && updated.billsDue));
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not save alert preference', tone: 'expense' });
    }
  };

  const handleTestPush = async () => {
    void selectionHaptic();
    setSendingTestPush(true);
    try {
      if (isLocalMode) {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') {
          showAlert('Permission denied', 'Allow notifications in system settings first.');
          return;
        }
        await triggerLocalTestNotification();
        snackbar.show({ message: 'Test notification sent on this device' });
        return;
      }
      await registerForPushNotificationsAsync({ promptPermission: true, isLocalMode: false }).catch(() => undefined);
      const result = await sendTestPush.mutateAsync();
      if (result.sent > 0) {
        snackbar.show({ message: 'Test push notification sent' });
      } else {
        await triggerLocalTestNotification();
        snackbar.show({ message: 'Sent local preview (remote push requires a physical dev build)' });
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not send test notification', tone: 'expense' });
    } finally {
      setSendingTestPush(false);
    }
  };

  const onTimeChange = async (_event: unknown, selectedDate?: Date) => {
    setShowTimePicker(false);
    if (selectedDate) {
      setReminderTime(selectedDate);
      if (notificationsEnabled) await scheduleDailyNotification(selectedDate);
    }
  };

  const toggleBiometrics = async (value: boolean) => {
    try {
      if (!value) {
        await SecureStore.deleteItemAsync('biometric_enabled');
        setBiometricsEnabled(false);
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Authenticate to enable biometric lock',
      });
      if (result.success) {
        await SecureStore.setItemAsync('biometric_enabled', 'true');
        setBiometricsEnabled(true);
        snackbar.show({ message: 'Biometric lock enabled' });
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not update the biometric lock', tone: 'expense' });
    }
  };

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
    if (!currentPassword || !newPassword) {
      setPasswordError('Both fields are needed to change the password.');
      return;
    }
    try {
      await changePassword.mutateAsync({ currentPassword, newPassword });
      setShowPasswordSheet(false);
      setCurrentPassword('');
      setNewPassword('');
      snackbar.show({ message: 'Password changed' });
    } catch (error) {
      setPasswordError('That did not go through. Check the current password and try again.');
    }
  };

  const handleLogout = () => {
    showAlert('Log out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log Out', style: 'destructive', onPress: async () => signOut() },
    ]);
  };

  const handleResetData = () => {
    showAlert('Reset data', 'This deletes every transaction and account. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          try {
            await resetData.mutateAsync();
            snackbar.show({ message: 'All data reset' });
          } catch (error) {
            snackbar.show({ message: 'Reset failed', tone: 'expense' });
          }
        },
      },
    ]);
  };

  const handleDeleteAccount = () => {
    showAlert('Delete account', 'Deleting your account is permanent. Export a backup first if you may want the data.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteUser.mutateAsync();
            // Wipe everything the session left behind, not just one key: the
            // refresh token, the cached profile and the biometric preference.
            await clearTokens();
            await SecureStore.deleteItemAsync('user');
            await SecureStore.deleteItemAsync('biometric_enabled');
            router.replace('/auth/login');
          } catch (error) {
            snackbar.show({ message: 'Could not delete the account', tone: 'expense' });
          }
        },
      },
    ]);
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
              await resetData.mutateAsync();
              await SecureStore.deleteItemAsync('user');
              await SecureStore.deleteItemAsync('biometric_enabled');
              await signOut();
              snackbar.show({ message: 'This device is empty again' });
            } catch (error) {
              logError('settings', error);
              snackbar.show({ message: 'Could not erase the data', tone: 'expense' });
            }
          },
        },
      ]
    );
  };

  const handleExport = async () => {
    setBusy('export');
    try {
      const response = await api.get('/user/export');
      const filename = `fintrack_backup_${new Date().toISOString().split('T')[0]}.json`;
      // The backup holds every transaction: keep it in the cache directory and
      // remove it once the share sheet closes instead of leaving it on disk.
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

  const initials = (user?.name ?? 'F')
    .split(' ')
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Screen
      title="Settings"
      eyebrow="Your FinTrack"
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
    >
      <Card padding={space.lg} style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: colors.primarySoft,
              borderWidth: 1,
              borderColor: alpha(colors.primary, 0.3),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text variant="title" tone="primary">
              {initials}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {user?.name ?? 'Your account'}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {user?.email ?? 'Signed in'}
            </Text>
          </View>
          <Chip label={isLocalMode ? 'Local mode' : 'Synced'} tone={isLocalMode ? colors.warning : colors.income} />
        </View>
      </Card>

      <SegmentedControl<SettingsTab>
        value={activeTab}
        onChange={selectTab}
        accessibilityLabel="Settings sections"
        options={[
          { value: 'TOOLS', label: 'Tools' },
          { value: 'STYLE', label: 'Customize' },
          { value: 'SECURITY', label: 'Data' },
          { value: 'ACCOUNT', label: 'Account' },
        ]}
      />

      {activeTab === 'STYLE' ? (
        <SubTabScene tabKey="STYLE" direction={tabDir} style={{ gap: space.md }}>
          <View style={{ gap: space.sm }}>
            <SectionHeader title="Theme & palette" hint="OLED-black by default; tailor the mood and accent colour" />
            <Card padding={space.lg} style={{ gap: space.md }}>
              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  SURFACE
                </Text>
                <SegmentedControl<ThemeMode>
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'system', label: 'System' },
                    { value: 'dark', label: 'Dark' },
                    { value: 'light', label: 'Light' },
                    { value: 'amoled', label: 'AMOLED' },
                  ]}
                />
              </View>

              <Divider />

              <View style={{ gap: space.sm }}>
                <Text variant="eyebrow" tone="muted">
                  ACCENT COLOUR
                </Text>
                <View style={styles.swatchGrid}>
                  {ACCENT_PRESETS.map((preset) => {
                    const selected = accent === preset.id;
                    return (
                      <Pressable
                        key={preset.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${preset.label} accent colour`}
                        onPress={() => {
                          void selectionHaptic();
                          setAccent(preset.id as AccentId);
                        }}
                        style={[
                          styles.swatchChip,
                          {
                            backgroundColor: selected ? colors.primarySoft : colors.surface,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <View style={[styles.swatchDot, { backgroundColor: preset.swatch }]}>
                          {selected ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
                        </View>
                        <Text variant="caption" color={selected ? colors.primaryStrong : colors.foreground}>
                          {preset.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Divider />

              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  TYPOGRAPHY
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {FONT_PRESETS.map((entry) => (
                    <Chip
                      key={entry.id}
                      label={entry.label}
                      compact
                      selected={fontPreset === entry.id}
                      onPress={() => setFontPreset(entry.id)}
                    />
                  ))}
                </View>
                <Text variant="caption" tone="muted">
                  {FONT_PRESETS.find((entry) => entry.id === fontPreset)?.tagline} · scales dynamically across screen sizes
                </Text>
              </View>

              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  TEXT SIZE
                </Text>
                <SegmentedControl<TextSizePreset>
                  value={textSize}
                  onChange={setTextSize}
                  dense
                  options={TEXT_SIZE_OPTIONS.map((entry) => ({ value: entry.id, label: entry.label }))}
                />
              </View>

              <Divider />

              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  LAYOUT DENSITY
                </Text>
                <SegmentedControl<DensityMode>
                  value={density}
                  onChange={setDensity}
                  dense
                  options={[
                    { value: 'comfortable', label: 'Comfortable' },
                    { value: 'compact', label: 'Compact' },
                  ]}
                />
              </View>

              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  START SCREEN
                </Text>
                <SegmentedControl<StartTab>
                  value={startTab}
                  onChange={setStartTab}
                  dense
                  options={START_TABS.map((entry) => ({ value: entry.id, label: entry.label }))}
                />
              </View>
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Interaction & motion" />
            <Card padding={0}>
              <ListItem
                title="Haptic feedback"
                subtitle="Subtle taps on switches, tabs and saves"
                icon="radio-button-on-outline"
                iconTone={colors.primary}
                trailing={
                  <Switch
                    value={hapticsEnabled}
                    onValueChange={(next) => {
                      setHapticsEnabled(next);
                      if (next) void selectionHaptic();
                    }}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
                divider
              />
              <ListItem
                title="Hide balances by default"
                subtitle="Mask rupee figures with dots"
                icon="eye-off-outline"
                iconTone={colors.warning}
                trailing={
                  <Switch
                    value={privacy}
                    onValueChange={() => {
                      void selectionHaptic();
                      togglePrivacy();
                    }}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
                divider
              />
              <ListItem
                title="Reduce animations"
                subtitle="Disable transition & card motion"
                icon="speedometer-outline"
                iconTone={colors.mutedForeground}
                trailing={
                  <Switch
                    value={motionPreference === 'reduce'}
                    onValueChange={(next) => {
                      void selectionHaptic();
                      setMotionPreference(next ? 'reduce' : 'system' as MotionPreference);
                    }}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
                divider
              />
              <ListItem
                title="Customise overview cards"
                subtitle="Reorder or hide cards on the home screen"
                icon="grid-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => {
                  setOverviewCustomiseOpen(true);
                  router.navigate('/(tabs)');
                }}
              />
              <ListItem
                title="Reset overview layout"
                subtitle="Restore default card order and visibility"
                icon="refresh-outline"
                iconTone={colors.mutedForeground}
                onPress={() => {
                  resetOverviewLayout();
                  snackbar.show({ message: 'Overview layout reset' });
                }}
              />
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Currency & numbers" />
            <Card padding={space.lg} style={{ gap: space.md }}>
              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  NUMBER FORMATTING
                </Text>
                <SegmentedControl<NumberSystem>
                  value={numberSystem}
                  onChange={setNumberSystem}
                  options={[
                    { value: 'indian', label: 'Indian (12,34,567)' },
                    { value: 'millions', label: 'Millions (1,234,567)' },
                  ]}
                />
                <Text variant="caption" tone="muted">
                  Preview: {formatPaise(123456789n, { currency, locale, numberSystem })} ·{' '}
                  {formatPaise(125000000n, { currency, locale, numberSystem, compact: true })}
                </Text>
              </View>
              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  CURRENCY
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {CURRENCIES.map((entry) => (
                    <Chip
                      key={entry.code}
                      label={entry.code}
                      compact
                      selected={currency === entry.code}
                      onPress={() => setCurrency(entry.code)}
                    />
                  ))}
                </View>
              </View>
            </Card>
          </View>
        </SubTabScene>
      ) : activeTab === 'TOOLS' ? (
        <SubTabScene tabKey="TOOLS" direction={tabDir} style={{ gap: space.md }}>
          <View style={wide ? styles.wideGrid : { gap: space.md }}>
            <View style={[{ gap: space.sm }, wide ? styles.wideCol : null]}>
              <SectionHeader title="Analysis & tax" hint="Insights, statements & filings" />
              <Card padding={0}>
                <ListItem
                  title="Insights"
                  subtitle="Spending pattern and digest"
                  icon="sparkles-outline"
                  iconTone={colors.primary}
                  chevron
                  divider
                  onPress={() => router.push('/insights')}
                />
                <ListItem
                  title="Analytics"
                  subtitle="6-month trend and top categories"
                  icon="bar-chart-outline"
                  iconTone={colors.investments}
                  chevron
                  divider
                  onPress={() => router.push('/analytics')}
                />
                <ListItem
                  title="Reports"
                  subtitle="P&L, balance sheet, cash flow"
                  icon="document-text-outline"
                  iconTone={colors.info}
                  chevron
                  divider
                  onPress={() => router.push('/reports')}
                />
                <ListItem
                  title="Tax"
                  subtitle="Deductions and regime comparison"
                  icon="calculator-outline"
                  iconTone={colors.income}
                  chevron
                  onPress={() => router.push('/tax')}
                />
              </Card>
            </View>

            <View style={[{ gap: space.sm }, wide ? styles.wideCol : null]}>
              <SectionHeader title="Wealth & ledgers" hint="Holdings, debts & shared trips" />
              <Card padding={0}>
                <ListItem
                  title="Investments"
                  subtitle="Holdings, cost basis and live prices"
                  icon="trending-up-outline"
                  iconTone={colors.investments}
                  chevron
                  divider
                  onPress={() => router.navigate('/(tabs)/investments')}
                />
                <ListItem
                  title="Debts & receivables"
                  subtitle="Loans, credit cards and money owed"
                  icon="card-outline"
                  iconTone={colors.liabilities}
                  chevron
                  divider
                  onPress={() => router.navigate('/(tabs)/debts')}
                />
                <ListItem
                  title="Splits"
                  subtitle="Shared expenses and who owes what"
                  icon="people-outline"
                  iconTone={colors.primary}
                  chevron
                  divider
                  onPress={() => router.push('/splits')}
                />
                <ListItem
                  title="Chart of accounts"
                  subtitle="Every ledger in one tree"
                  icon="git-branch-outline"
                  iconTone={colors.mutedForeground}
                  chevron
                  onPress={() => router.push('/chart-of-accounts')}
                />
              </Card>
            </View>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Automation & ledger utilities" />
            <Card padding={0}>
              <ListItem
                title="FinScript Automations"
                subtitle={isLocalMode ? 'Server scripts need a FinTrack server' : 'Schedules, webhooks & event triggers'}
                icon="code-slash-outline"
                iconTone={colors.investments}
                chevron
                divider
                onPress={() => router.push('/automations')}
              />
              <ListItem
                title="AI & Notification Automation"
                subtitle="Auto-parse bank notifications & local LLM"
                icon="flash-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/automation/settings')}
              />
              <ListItem
                title="Bills & recurring"
                subtitle="Upcoming charges and 30-day forecast"
                icon="repeat-outline"
                iconTone={colors.warning}
                chevron
                divider
                onPress={() => router.push('/recurring')}
              />
              <ListItem
                title="Statement import"
                subtitle="CSV or OFX from your bank"
                icon="cloud-upload-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/import')}
              />
              <ListItem
                title="Categories"
                subtitle="Rename, recolour, reorder"
                icon="pricetags-outline"
                iconTone={colors.warning}
                chevron
                divider
                onPress={() => router.push('/settings/categories')}
              />
              <ListItem
                title="Connect AI"
                subtitle={isLocalMode ? 'MCP clients need a server — tap to see why' : 'Tokens for MCP clients'}
                icon="hardware-chip-outline"
                iconTone={colors.info}
                chevron
                divider
                onPress={() => router.push('/connect-ai')}
              />
              <ListItem
                title="Trash"
                subtitle="Restore voided transactions"
                icon="trash-outline"
                iconTone={colors.expense}
                chevron
                onPress={() => router.push('/trash')}
              />
            </Card>
          </View>
        </SubTabScene>
      ) : activeTab === 'SECURITY' ? (
        <SubTabScene tabKey="SECURITY" direction={tabDir} style={{ gap: space.md }}>
          <View style={{ gap: space.sm }}>
            <SectionHeader title="Reminders & app lock" hint="Protect access and stay consistent" />
            <Card padding={0}>
              <ListItem
                title="Daily reminder"
                subtitle={notificationsEnabled ? `Every day at ${formatTime(reminderTime)}` : 'Off'}
                icon="notifications-outline"
                iconTone={colors.primary}
                trailing={
                  <Switch
                    value={notificationsEnabled}
                    onValueChange={(value) => void toggleNotifications(value)}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
                divider={notificationsEnabled || isBiometricSupported}
              />
              {notificationsEnabled ? (
                <ListItem
                  title="Reminder time"
                  icon="time-outline"
                  iconTone={colors.mutedForeground}
                  trailing={<Text variant="body" tabular>{formatTime(reminderTime)}</Text>}
                  chevron
                  divider={isBiometricSupported}
                  onPress={() => setShowTimePicker(true)}
                />
              ) : null}
              {isBiometricSupported ? (
                <ListItem
                  title="Biometric lock"
                  subtitle="Ask for Face ID or fingerprint on launch"
                  icon="finger-print-outline"
                  iconTone={colors.income}
                  trailing={
                    <Switch
                      value={biometricsEnabled}
                      onValueChange={(value) => void toggleBiometrics(value)}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
              ) : null}
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Push & bill alerts" hint="Get notified for splits, recurring bills & budgets" />
            <Card padding={0}>
              <ListItem
                title="Push notifications"
                subtitle={pushPrefs.enabled ? 'Alerts active on this device' : 'Paused'}
                icon="notifications-circle-outline"
                iconTone={colors.primary}
                trailing={
                  <Switch
                    value={pushPrefs.enabled}
                    onValueChange={(value) => void togglePushEnabled(value)}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
                divider={pushPrefs.enabled}
              />
              {pushPrefs.enabled ? (
                <>
                  <ListItem
                    title="Shared splits"
                    subtitle="New expenses, approvals and settlements"
                    icon="people-outline"
                    iconTone={colors.investments}
                    trailing={
                      <Switch
                        value={pushPrefs.splits}
                        onValueChange={(value) => void togglePushCategory('splits', value)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                    divider
                  />
                  <ListItem
                    title="Recurring payments"
                    subtitle="Auto-posted runs and draft approvals"
                    icon="repeat"
                    iconTone={colors.info}
                    trailing={
                      <Switch
                        value={pushPrefs.recurring}
                        onValueChange={(value) => void togglePushCategory('recurring', value)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                    divider
                  />
                  <ListItem
                    title="Bills due reminders"
                    subtitle="Upcoming due-date alerts before charge day"
                    icon="alarm-outline"
                    iconTone={colors.warning}
                    trailing={
                      <Switch
                        value={pushPrefs.billsDue}
                        onValueChange={(value) => void togglePushCategory('billsDue', value)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                    divider
                  />
                  <ListItem
                    title="Budget alerts"
                    subtitle="Near-limit and over-budget thresholds"
                    icon="pie-chart-outline"
                    iconTone={colors.expense}
                    trailing={
                      <Switch
                        value={pushPrefs.budgets}
                        onValueChange={(value) => void togglePushCategory('budgets', value)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                    divider
                  />
                  <ListItem
                    title="Automation & sync"
                    subtitle="Parsed bank notifications & job warnings"
                    icon="flash-outline"
                    iconTone={colors.income}
                    trailing={
                      <Switch
                        value={pushPrefs.automation}
                        onValueChange={(value) => void togglePushCategory('automation', value)}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    }
                    divider
                  />
                  <ListItem
                    title={sendingTestPush ? 'Sending test push...' : 'Send test notification'}
                    subtitle="Verify alert delivery on this device"
                    icon="paper-plane-outline"
                    iconTone={colors.primary}
                    chevron
                    onPress={() => {
                      if (!sendingTestPush) void handleTestPush();
                    }}
                  />
                </>
              ) : null}
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Backups & data" hint="Backups are plain JSON you can read" />
            <Card padding={0}>
              <ListItem
                title="Export backup"
                subtitle="Download every account and transaction"
                icon="download-outline"
                iconTone={colors.income}
                chevron
                divider
                onPress={() => void handleExport()}
                trailing={busy === 'export' ? <Chip label="Working" /> : undefined}
              />
              <ListItem
                title="Import backup"
                subtitle="Restore from a FinTrack JSON file"
                icon="cloud-upload-outline"
                iconTone={colors.info}
                chevron
                divider
                onPress={() => void handleImport()}
                trailing={busy === 'import' ? <Chip label="Working" /> : undefined}
              />
              <ListItem
                title="Reset all data"
                subtitle="Delete transactions and accounts, keep the login"
                icon="refresh-outline"
                iconTone={colors.warning}
                chevron
                onPress={handleResetData}
              />
            </Card>
          </View>
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="ACCOUNT" direction={tabDir} style={{ gap: space.md }}>
          {isLocalMode ? (
            <InlineBanner
              tone="info"
              icon="cloud-offline-outline"
              title="Stored only on this device"
              body="Local mode keeps your ledger in this phone's storage, so there is no password to manage. Log out and sign in with Google or email whenever you want cloud sync."
            />
          ) : null}

          <Card padding={0}>
            <ListItem
              title="Edit profile"
              subtitle={user?.name ?? 'Update display name'}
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
            {isLocalMode ? (
              <ListItem
                title="Password"
                subtitle="Server accounts only — this device has no password"
                icon="key-outline"
                iconTone={colors.mutedForeground}
                divider
              />
            ) : (
              <ListItem
                title="Change password"
                icon="key-outline"
                iconTone={colors.mutedForeground}
                chevron
                divider
                onPress={() => {
                  setPasswordError(null);
                  setShowPasswordSheet(true);
                }}
              />
            )}
            <ListItem
              title="Active sessions"
              subtitle={isLocalMode ? 'This device only' : 'Devices signed in to this account'}
              icon="shield-checkmark-outline"
              iconTone={colors.income}
              chevron
              divider
              onPress={() => router.push('/settings/sessions')}
            />
            <ListItem
              title="Log out"
              icon="log-out-outline"
              iconTone={colors.mutedForeground}
              chevron
              onPress={handleLogout}
            />
          </Card>

          {isLocalMode ? (
            <Button
              label="Erase this device's data"
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              onPress={handleEraseDevice}
            />
          ) : (
            <Button
              label="Delete account"
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              onPress={handleDeleteAccount}
            />
          )}

          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            FinTrack mobile · every amount stored in paise, never rounded twice
          </Text>
        </SubTabScene>
      )}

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

      <Sheet visible={showPasswordSheet} onClose={() => setShowPasswordSheet(false)} title="Change password" description="Pick something you do not reuse elsewhere.">
        <View style={{ gap: space.md }}>
          <TextField
            label="Current password"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            error={passwordError ?? undefined}
          />
          <TextField label="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
          <Button
            label="Change password"
            fullWidth
            loading={changePassword.isPending}
            onPress={() => void handleChangePassword()}
          />
        </View>
      </Sheet>

      <TimePickerSheet
        visible={showTimePicker}
        value={reminderTime}
        onSelect={(date) => void onTimeChange(null, date)}
        onClose={() => setShowTimePicker(false)}
      />
    </Screen>
  );
}

export default function SettingsScreen() {
  return (
    <TabScene>
      <SettingsScreenContent />
    </TabScene>
  );
}

const styles = StyleSheet.create({
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  swatchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 38,
  },
  swatchDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wideGrid: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'flex-start',
  },
  wideCol: {
    flex: 1,
  },
});
