import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Switch, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from '../../src/lib/secureStore';
import {
  Card,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  TimePickerSheet,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import {
  usePushPreferences,
  usePushStatus,
  useSendTestPush,
  useUpdatePushPreferences,
} from '../../src/hooks/useQueries';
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
import { selectionHaptic } from '../../src/lib/haptics';
import { logError } from '../../src/lib/logError';

const REMINDER_TITLE = 'Time to track your finances! 💰';
const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function NotificationsSettingsScreen() {
  const { colors } = useTheme();
  const { isLocalMode } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [reminderTime, setReminderTime] = useState(new Date());
  const [showTimePicker, setShowTimePicker] = useState(false);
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
        .map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier).catch(() => undefined)),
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
      if (!isLocalMode) void refetchPushStatus();
      if (next && regResult && regResult.status !== 'registered' && regResult.errorMessage) {
        snackbar.show({ message: regResult.errorMessage, tone: 'expense' });
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not update push notification settings', tone: 'expense' });
    }
  };

  const togglePushCategory = async (key: keyof Omit<PushPreferences, 'enabled'>, next: boolean) => {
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

  return (
    <Screen
      title="Alerts & Lock"
      subtitle="Biometric lock, daily nudges & bill reminders"
      refreshing={pushRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchPushStatus();
        void checkNotificationStatus();
      }}
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader title="App lock & daily nudge" icon="lock-closed-outline" iconTone={colors.income} />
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
              subtitle="Require fingerprint or face unlock on open"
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
        <SectionHeader title="Push & bill alerts" icon="notifications-circle-outline" iconTone={colors.warning} />
        <Card padding={0}>
          <ListItem
            title="Push notifications"
            subtitle={
              !pushPrefs.enabled
                ? 'Paused'
                : isLocalMode
                  ? 'Local bill reminders active'
                  : pushRegDiagnostic?.status === 'missing_firebase'
                    ? 'Remote push unavailable on this build'
                    : pushStatus?.latestError
                      ? 'Push delivery needs attention'
                      : pushStatus && pushStatus.activeTokenCount > 0
                        ? `Active on ${pushStatus.activeTokenCount} ${pushStatus.activeTokenCount === 1 ? 'device' : 'devices'}`
                        : 'Ready — send a test alert below'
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
                subtitle="New expenses, approvals & settlements"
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
                subtitle="Scheduled bills & drafts"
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
                title="Bills due"
                subtitle="Reminders before due date"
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
                title="Budget limits"
                subtitle="Near-limit & over-budget alerts"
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
                title="Automation"
                subtitle="Parsed transactions & rule alerts"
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
                title={sendingTestPush ? 'Sending test alert…' : 'Send test notification'}
                subtitle="Verify notifications on this device"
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

      <TimePickerSheet
        visible={showTimePicker}
        value={reminderTime}
        onSelect={(date) => void onTimeChange(null, date)}
        onClose={() => setShowTimePicker(false)}
      />
    </Screen>
  );
}
