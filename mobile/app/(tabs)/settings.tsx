import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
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
import { useGetUser, useGetSessions, useChangePassword, useResetData, useSendResetDataOtp, useSendDeleteAccountOtp, useDeleteUser, usePushPreferences, useUpdatePushPreferences, useSendTestPush, usePushStatus } from '../../src/hooks/useQueries';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import {
  DEFAULT_PUSH_PREFERENCES,
  ensureNotificationChannelsAsync,
  registerForPushNotificationsDetailed,
  syncLocalBillReminders,
  triggerLocalTestNotification,
  unregisterPushTokenAsync,
  type PushPreferences,
  type PushRegistrationResult,
} from '../../src/services/pushNotifications';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import api, { clearTokens } from '../../src/lib/api';
import { formatPaise, type NumberSystem } from '../../src/lib/money';
import { CURRENCIES, type ThemeMode } from '../../src/design-system/ThemeProvider';
import { selectionHaptic } from '../../src/lib/haptics';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import { HUB_GROUP_META, HUB_SCREENS } from '../../src/lib/navigationLayout';

type SettingsTab = 'STYLE' | 'TOOLS' | 'SECURITY' | 'ACCOUNT';
const SETTINGS_TABS: readonly SettingsTab[] = ['TOOLS', 'STYLE', 'SECURITY', 'ACCOUNT'];

const REMINDER_TITLE = 'Time to track your finances! 💰';

const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function SettingsScreenContent() {
  const router = useRouter();
  const { isLocalMode, signOut } = useAuth();
  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions, refetch: refetchSessions, isRefetching: sessionsRefreshing } = useGetSessions();
  const hasPassword = user?.hasPassword !== false;
  const googleConnected = Boolean(user?.googleConnected);
  const changePassword = useChangePassword();
  const resetData = useResetData();
  const sendResetOtp = useSendResetDataOtp();
  const sendDeleteOtp = useSendDeleteAccountOtp();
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
    hubLayout,
    enabledModules,
    privacy,
    togglePrivacy,
    reduceMotion,
    colors,
    numberSystem,
    setNumberSystem,
    currency,
    setCurrency,
    locale,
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

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [reminderTime, setReminderTime] = useState(new Date());
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [pushRegDiagnostic, setPushRegDiagnostic] = useState<PushRegistrationResult | null>(null);

  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const updatePushPrefs = useUpdatePushPreferences();
  const sendTestPush = useSendTestPush();
  const { data: pushStatus, refetch: refetchPushStatus, isRefetching: pushRefreshing } = usePushStatus(!isLocalMode && pushPrefs.enabled);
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
    await ensureNotificationChannelsAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: REMINDER_TITLE,
        body: "Don't forget to log your transactions for today.",
        sound: 'default',
        data: { type: 'DAILY_REMINDER', route: '/(tabs)/transactions' },
        ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: date.getHours(),
        minute: date.getMinutes(),
      },
    });
  };

  const toggleNotifications = async (value: boolean) => {
    try {
      if (value) {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') {
          showAlert('Permission denied', 'Enable notifications in your system settings to get the daily nudge.');
          setNotificationsEnabled(false);
          return;
        }
        await scheduleDailyNotification(reminderTime);
        setNotificationsEnabled(true);
        snackbar.show({ message: `Daily reminder set for ${formatTime(reminderTime)}` });
      } else {
        await cancelDailyRemindersOnly();
        setNotificationsEnabled(false);
      }
    } catch (error) {
      logError('settings', error);
      setNotificationsEnabled(false);
      snackbar.show({ message: 'Could not schedule daily reminder', tone: 'expense' });
    }
  };

  const togglePushEnabled = async (next: boolean) => {
    void selectionHaptic();
    try {
      let regResult: PushRegistrationResult | null = null;
      if (next) {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') {
          showAlert('Permission denied', 'Allow notifications in system settings to receive split and bill alerts.');
          return;
        }
        if (!isLocalMode) {
          regResult = await registerForPushNotificationsDetailed({ promptPermission: true, isLocalMode: false });
          setPushRegDiagnostic(regResult);
        }
      } else if (!isLocalMode) {
        await unregisterPushTokenAsync();
        setPushRegDiagnostic(null);
      }
      const updated = await updatePushPrefs.mutateAsync({ enabled: next });
      await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled && updated.billsDue));
      if (!isLocalMode) {
        void refetchPushStatus();
      }
      if (next && regResult && regResult.status !== 'registered' && regResult.errorMessage) {
        snackbar.show({ message: regResult.errorMessage, tone: 'expense' });
      }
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

      const reg = await registerForPushNotificationsDetailed({ promptPermission: true, isLocalMode: false });
      setPushRegDiagnostic(reg);
      if (reg.status === 'permission_denied') {
        showAlert('Permission denied', reg.errorMessage ?? 'Allow notifications in system settings first.');
        return;
      }

      const result = await sendTestPush.mutateAsync();
      void refetchPushStatus();

      if (result.sent > 0) {
        snackbar.show({
          message: `Test push sent to ${result.sent} registered device${result.sent === 1 ? '' : 's'}`,
        });
        return;
      }

      await triggerLocalTestNotification();

      if (reg.status === 'missing_firebase') {
        snackbar.show({
          message: 'Local preview shown — Android remote push needs google-services.json + Expo FCM credentials',
          tone: 'expense',
        });
      } else if (result.errors && result.errors.length > 0) {
        snackbar.show({
          message: `Local preview shown — remote push failed: ${result.errors[0]}`,
          tone: 'expense',
        });
      } else if (reg.errorMessage) {
        snackbar.show({
          message: `Local preview shown — push registration failed: ${reg.errorMessage}`,
          tone: 'expense',
        });
      } else {
        snackbar.show({
          message: 'Local preview shown — no active push token registered for remote push',
          tone: 'expense',
        });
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
    } catch (error) {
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
            } catch (error) {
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
    if (deleteAuthMethod === 'password') {
      if (!deletePassword.trim()) {
        setDeleteError('Enter your password to delete your account.');
        return;
      }
      try {
        await deleteUser.mutateAsync({ password: deletePassword });
        await clearTokens();
        await SecureStore.deleteItemAsync('user');
        await SecureStore.deleteItemAsync('biometric_enabled');
        setShowDeleteSheet(false);
        router.replace('/auth/login');
      } catch (error: any) {
        setDeleteError(error?.response?.data?.error || 'Could not delete the account');
      }
      return;
    }

    const cleanOtp = deleteOtp.replace(/\s+/g, '');
    if (!deleteChallengeToken) {
      setDeleteError('Tap "Send verification code" first.');
      return;
    }
    if (cleanOtp.length !== 6) {
      setDeleteError('Enter the 6-digit code from your email.');
      return;
    }
    try {
      await deleteUser.mutateAsync({ otp: cleanOtp, challengeToken: deleteChallengeToken });
      await clearTokens();
      await SecureStore.deleteItemAsync('user');
      await SecureStore.deleteItemAsync('biometric_enabled');
      setShowDeleteSheet(false);
      router.replace('/auth/login');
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

  const joinedLabel =
    !isLocalMode && user?.createdAt
      ? new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
      : null;

  return (
    <Screen
      title="Hub & Profile"
      eyebrow="Your FinTrack"
      refreshing={userRefreshing || sessionsRefreshing || pushRefreshing}
      onRefresh={() => {
        if (!isLocalMode) {
          void Promise.all([refetchUser(), refetchSessions(), refetchPushStatus()]);
        }
      }}
      right={
        <Button
          label="Customize"
          variant="ghost"
          size="sm"
          icon="options-outline"
          onPress={() => router.push('/customize-navigation')}
        />
      }
      onSwipeLeft={swipeNextTab}
      onSwipeRight={swipePrevTab}
    >
      <Card padding={space.lg} style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: colors.primarySoft,
              borderWidth: 1.5,
              borderColor: alpha(colors.primary, 0.38),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text variant="title" tone="primary">
              {initials}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Text variant="title" numberOfLines={2} style={{ flexShrink: 1, minWidth: 0 }}>
                {user?.name ?? 'Your account'}
              </Text>
              <Pressable
                onPress={() => {
                  setEditName(user?.name ?? '');
                  setProfileError(null);
                  setShowProfileSheet(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit display name"
                hitSlop={8}
                style={{
                  padding: 4,
                  borderRadius: radius.pill,
                  backgroundColor: colors.surface,
                }}
              >
                <Ionicons name="pencil-outline" size={14} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {user?.email ?? 'Signed in on this device'}
            </Text>
            {joinedLabel ? (
              <Text variant="caption" tone="muted">
                Member since {joinedLabel}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          <Chip
            label={isLocalMode ? 'Local mode' : 'Synced'}
            compact
            tone={isLocalMode ? colors.warning : colors.income}
          />
          {!isLocalMode ? (
            <>
              {googleConnected ? <Chip label="Google linked" compact tone={colors.primary} /> : null}
              <Chip
                label={hasPassword ? 'Password set' : 'No password set'}
                compact
                tone={hasPassword ? colors.income : colors.warning}
              />
              {sessions ? (
                <Chip
                  label={`${sessions.length} active ${sessions.length === 1 ? 'session' : 'sessions'}`}
                  compact
                  onPress={() => router.push('/settings/sessions')}
                />
              ) : null}
            </>
          ) : null}
        </View>
      </Card>

      <SegmentedControl<SettingsTab>
        value={activeTab}
        onChange={selectTab}
        accessibilityLabel="Settings sections"
        options={[
          { value: 'TOOLS', label: 'Tools' },
          { value: 'STYLE', label: 'Customize' },
          { value: 'SECURITY', label: 'Security' },
          { value: 'ACCOUNT', label: 'Profile' },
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
                title="Feature modules"
                subtitle={`${countEnabledModules(enabledModules)} of ${MODULES_META.length} active — disable unwanted tools`}
                icon="apps-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/setup-modules?fromSettings=1')}
              />
              <ListItem
                title="Rearrange tabs & screens"
                subtitle="Reorder bottom bar, promote Invest/Debts, or reorder Hub groups"
                icon="layers-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/customize-navigation')}
              />
              <ListItem
                title="Customise overview cards"
                subtitle="Reorder or hide cards on the home screen"
                icon="grid-outline"
                iconTone={colors.investments}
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
                    { value: 'indian', label: 'Indian (Lakhs)' },
                    { value: 'millions', label: 'Western (Millions)' },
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
          <Card padding={space.md}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm }}>
              <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
                <Text variant="label">Feature modules ({countEnabledModules(enabledModules)}/{MODULES_META.length})</Text>
                <Text variant="caption" tone="muted">
                  Enable or disable modules to keep FinTrack clean and focused.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Button
                  label="Modules"
                  variant="tonal"
                  size="sm"
                  icon="apps-outline"
                  onPress={() => router.push('/setup-modules?fromSettings=1')}
                />
                <Button
                  label="Arrange"
                  variant="outline"
                  size="sm"
                  icon="options-outline"
                  onPress={() => router.push('/customize-navigation')}
                />
              </View>
            </View>
          </Card>

          {hubLayout.groupOrder
            .filter((groupId) => !hubLayout.hiddenGroups.includes(groupId))
            .map((groupId) => {
              const meta = HUB_GROUP_META[groupId];
              const items = HUB_SCREENS.filter(
                (item) => item.groupId === groupId && !hubLayout.hiddenScreens.includes(item.id),
              );
              if (items.length === 0) return null;
              return (
                <View key={groupId} style={{ gap: space.sm }}>
                  <SectionHeader title={meta.title} hint={meta.hint} />
                  <Card padding={0}>
                    {items.map((item, idx) => (
                      <ListItem
                        key={item.id}
                        title={item.title}
                        subtitle={isLocalMode && item.serverOnlyNote ? item.serverOnlyNote : item.subtitle}
                        icon={item.icon}
                        iconTone={colors[item.toneKey]}
                        chevron
                        divider={idx < items.length - 1}
                        onPress={() => {
                          if (item.isTabRoute) router.navigate(item.route as never);
                          else router.push(item.route as never);
                        }}
                      />
                    ))}
                  </Card>
                </View>
              );
            })}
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
                subtitle={
                  !pushPrefs.enabled
                    ? 'Paused'
                    : isLocalMode
                      ? 'Local bill & daily reminders active'
                      : pushRegDiagnostic?.status === 'missing_firebase'
                        ? 'Needs Firebase google-services.json in Android build'
                        : pushStatus?.latestError
                          ? `Last error: ${pushStatus.latestError}`
                          : pushStatus && pushStatus.activeTokenCount > 0
                            ? `Active on ${pushStatus.activeTokenCount} device${pushStatus.activeTokenCount === 1 ? '' : 's'}`
                            : 'Local alerts ready; tap Test notification below to check remote push'
                }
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

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Profile & sign-in" hint="Identity and authentication methods" />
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
                  title={hasPassword ? 'Change password' : 'Create password'}
                  subtitle={
                    hasPassword
                      ? 'Email & password sign-in enabled'
                      : 'Google-only login — add a password for email sign-in'
                  }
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
              )}
              {!isLocalMode ? (
                <ListItem
                  title="Google Sign-In"
                  subtitle={
                    googleConnected
                      ? 'Connected to this FinTrack account'
                      : 'Sign in with Google using the same email to link'
                  }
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
              ) : null}
              <ListItem
                title="Active devices & sessions"
                subtitle={
                  isLocalMode
                    ? 'This device only'
                    : sessions
                      ? `${sessions.length} signed-in ${sessions.length === 1 ? 'device' : 'devices'}`
                      : 'Review and revoke signed-in devices'
                }
                icon="shield-checkmark-outline"
                iconTone={colors.income}
                chevron
                onPress={() => router.push('/settings/sessions')}
              />
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Backups" hint="Portable JSON archive of your ledger" />
            <Card padding={0}>
              <ListItem
                title="Export JSON backup"
                subtitle="Share or save all accounts and transactions"
                icon="download-outline"
                iconTone={colors.income}
                chevron
                divider
                onPress={() => void handleExport()}
                trailing={busy === 'export' ? <Chip label="Working" /> : undefined}
              />
              <ListItem
                title="Import JSON backup"
                subtitle="Restore from a FinTrack backup file"
                icon="cloud-upload-outline"
                iconTone={colors.info}
                chevron
                onPress={() => void handleImport()}
                trailing={busy === 'import' ? <Chip label="Working" /> : undefined}
              />
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Session & danger zone" />
            <Card padding={0}>
              <ListItem
                title="Log out"
                subtitle={isLocalMode ? 'Leave offline mode and return to sign-in' : 'Sign out of this device'}
                icon="log-out-outline"
                iconTone={colors.mutedForeground}
                chevron
                divider
                onPress={handleLogout}
              />
              <ListItem
                title="Reset all financial data"
                subtitle="Delete accounts, transactions, budgets & splits; keep login"
                icon="refresh-outline"
                iconTone={colors.warning}
                chevron
                divider
                onPress={handleResetData}
              />
              {isLocalMode ? (
                <ListItem
                  title="Erase this device's data"
                  subtitle="Permanently remove all local ledger data from this phone"
                  icon="trash-outline"
                  iconTone={colors.expense}
                  chevron
                  onPress={handleEraseDevice}
                />
              ) : (
                <ListItem
                  title="Delete account permanently"
                  subtitle="Remove your profile, sessions, and all cloud records"
                  icon="trash-outline"
                  iconTone={colors.expense}
                  chevron
                  onPress={handleDeleteAccount}
                />
              )}
            </Card>
          </View>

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
          Signed in via Google with no password set — verify via email OTP, or create a password in Account & Security.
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
