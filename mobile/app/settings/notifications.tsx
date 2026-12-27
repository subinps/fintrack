import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from '../../src/lib/secureStore';
import {
  Card,
  Chip,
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
import { usePushPreferences, useUpdatePushPreferences } from '../../src/hooks/useQueries';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import {
  DEFAULT_PUSH_PREFERENCES,
  ensureNotificationChannelsAsync,
  registerForPushNotificationsDetailed,
  syncLocalBillReminders,
  unregisterPushTokenAsync,
} from '../../src/services/pushNotifications';
import {
  getShareLiveStatusNotificationsEnabled,
  setShareLiveStatusNotificationsEnabled,
} from '../../src/services/shareStatusNotifications';
import { selectionHaptic } from '../../src/lib/haptics';
import { logError } from '../../src/lib/logError';

const REMINDER_TITLE = 'Time to track your finances!';
const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function NotificationsSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [shareLiveStatusEnabled, setShareLiveStatusEnabled] = useState(true);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [biometricsOnly, setBiometricsOnly] = useState(false);
  const [graceSeconds, setGraceSeconds] = useState(30);
  const [reminderTime, setReminderTime] = useState(new Date());
  const [showTimePicker, setShowTimePicker] = useState(false);

  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const updatePushPrefs = useUpdatePushPreferences();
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
        setShareLiveStatusEnabled(await getShareLiveStatusNotificationsEnabled());
        const compatible = await LocalAuthentication.hasHardwareAsync();
        setIsBiometricSupported(compatible);
        if (compatible) {
          const enabled = await SecureStore.getItemAsync('biometric_enabled');
          setBiometricsEnabled(enabled === 'true');
          const only = await SecureStore.getItemAsync('biometric_only');
          setBiometricsOnly(only === 'true');
          const grace = await SecureStore.getItemAsync('biometric_grace_seconds');
          setGraceSeconds(grace === null ? 30 : Number(grace));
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
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: date.getHours(),
        minute: date.getMinutes(),
        ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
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
      if (next) {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') {
          showAlert('Permission denied', 'Allow notifications in system settings to receive split and bill alerts.');
          return;
        }
        if (!isLocalMode) {
          const reg = await registerForPushNotificationsDetailed({ promptPermission: true, isLocalMode: false });
          if (reg.status !== 'registered' && reg.errorMessage) {
            snackbar.show({ message: reg.errorMessage, tone: 'expense' });
          }
        }
      } else if (!isLocalMode) {
        await unregisterPushTokenAsync();
      }
      const updated = await updatePushPrefs.mutateAsync({ enabled: next });
      await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled), Date.now(), {
        billsDue: Boolean(updated.billsDue),
        recurringIncome: Boolean(updated.recurringIncome),
        recurringTransfer: Boolean(updated.recurringTransfer),
      });
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not update push notification settings', tone: 'expense' });
    }
  };

  const onTimeChange = async (_event: unknown, selectedDate?: Date) => {
    setShowTimePicker(false);
    if (selectedDate) {
      setReminderTime(selectedDate);
      if (notificationsEnabled) await scheduleDailyNotification(selectedDate);
    }
  };

  const toggleShareLiveStatus = async (value: boolean) => {
    void selectionHaptic();
    if (value) {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        showAlert('Permission denied', 'Allow notifications in system settings to see live receipt processing status.');
        setShareLiveStatusEnabled(false);
        return;
      }
    }
    setShareLiveStatusEnabled(value);
    await setShareLiveStatusNotificationsEnabled(value);
    snackbar.show({
      message: value ? 'Live receipt status enabled' : 'Live receipt status turned off',
    });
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

  const enabledCategoryCount = [
    pushPrefs.splits,
    pushPrefs.recurring,
    pushPrefs.billsDue,
    pushPrefs.budgets,
    pushPrefs.automation,
  ].filter(Boolean).length;

  return (
    <Screen
      title="Alerts & Lock"
      subtitle="Biometric lock, daily nudges & push alerts"
      info="notifications"
      refreshing={false}
      onRefresh={() => {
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
                accessibilityLabel="Daily reminder notification"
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
              divider={biometricsEnabled}
              trailing={
                <Switch
                  accessibilityLabel="Biometric lock"
                  value={biometricsEnabled}
                  onValueChange={(value) => void toggleBiometrics(value)}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
            />
          ) : null}
          {isBiometricSupported && biometricsEnabled ? (
            <>
              <ListItem
                title="Relock after"
                subtitle={
                  graceSeconds === 0
                    ? 'Immediately when you leave the app'
                    : `Brief switches under ${graceSeconds === 300 ? '5 minutes' : `${graceSeconds} seconds`} stay unlocked`
                }
                icon="timer-outline"
                iconTone={colors.mutedForeground}
                divider
                trailing={
                  <View style={{ flexDirection: 'row', gap: space.xs }}>
                    {[0, 30, 300].map((option) => (
                      <Chip
                        key={option}
                        label={option === 0 ? 'Now' : option === 30 ? '30s' : '5m'}
                        compact
                        selected={graceSeconds === option}
                        onPress={() => {
                          setGraceSeconds(option);
                          void SecureStore.setItemAsync('biometric_grace_seconds', String(option));
                        }}
                      />
                    ))}
                  </View>
                }
              />
              <ListItem
                title="Biometrics only"
                subtitle="No device-passcode fallback when unlocking"
                icon="shield-checkmark-outline"
                iconTone={colors.mutedForeground}
                trailing={
                  <Switch
                    accessibilityLabel="Biometrics only without device passcode"
                    value={biometricsOnly}
                    onValueChange={(value) => {
                      setBiometricsOnly(value);
                      void (value
                        ? SecureStore.setItemAsync('biometric_only', 'true')
                        : SecureStore.deleteItemAsync('biometric_only'));
                    }}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
              />
            </>
          ) : null}
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Push notifications" icon="notifications-circle-outline" iconTone={colors.warning} />
        <Card padding={0}>
          <ListItem
            title="Push alerts"
            subtitle={pushPrefs.enabled ? 'Enabled for bills, splits & budgets' : 'Paused'}
            icon="notifications-circle-outline"
            iconTone={colors.primary}
            trailing={
              <Switch
                accessibilityLabel="Push alerts"
                value={pushPrefs.enabled}
                onValueChange={(value) => void togglePushEnabled(value)}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
            divider
          />
          <ListItem
            title="Push channels"
            subtitle={`${enabledCategoryCount} of 5 categories enabled`}
            icon="options-outline"
            iconTone={colors.warning}
            chevron
            divider
            onPress={() => router.push('/settings/push-channels')}
          />
          <ListItem
            title="Live receipt status"
            subtitle={
              shareLiveStatusEnabled
                ? 'Shows ongoing progress while shared receipts are processed'
                : 'Off: only shows the final result notification'
            }
            icon="share-social-outline"
            iconTone={colors.primary}
            trailing={
              <Switch
                accessibilityLabel="Live receipt processing status"
                value={shareLiveStatusEnabled}
                onValueChange={(value) => void toggleShareLiveStatus(value)}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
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
