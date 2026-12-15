import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  Card,
  ListItem,
  Screen,
  SectionHeader,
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
  registerForPushNotificationsDetailed,
  syncLocalBillReminders,
  triggerLocalTestNotification,
  unregisterPushTokenAsync,
  type PushPreferences,
  type PushRegistrationResult,
} from '../../src/services/pushNotifications';
import { selectionHaptic } from '../../src/lib/haptics';
import { logError } from '../../src/lib/logError';

export default function PushChannelsSettingsScreen() {
  const { colors } = useTheme();
  const { isLocalMode } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [pushRegDiagnostic, setPushRegDiagnostic] = useState<PushRegistrationResult | null>(null);

  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const updatePushPrefs = useUpdatePushPreferences();
  const sendTestPush = useSendTestPush();
  const { data: pushStatus, refetch: refetchPushStatus, isRefetching: pushRefreshing } = usePushStatus(!isLocalMode && pushPrefs.enabled);
  const { data: recurringData } = useRecurringRules();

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
          message: 'Local preview shown - Android remote push needs google-services.json + Expo FCM credentials',
          tone: 'expense',
        });
      } else if (result.errors && result.errors.length > 0) {
        snackbar.show({
          message: `Local preview shown - remote push failed: ${result.errors[0]}`,
          tone: 'expense',
        });
      } else if (reg.errorMessage) {
        snackbar.show({
          message: `Local preview shown - push registration failed: ${reg.errorMessage}`,
          tone: 'expense',
        });
      } else {
        snackbar.show({
          message: 'Local preview shown - no active push token registered for remote push',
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

  const statusText = !pushPrefs.enabled
    ? 'Paused'
    : isLocalMode
      ? 'Local bill reminders active'
      : pushRegDiagnostic?.status === 'missing_firebase'
        ? 'Remote push unavailable on this build'
        : pushStatus?.latestError
          ? 'Push delivery needs attention'
          : pushStatus && pushStatus.activeTokenCount > 0
            ? `Active on ${pushStatus.activeTokenCount} ${pushStatus.activeTokenCount === 1 ? 'device' : 'devices'}`
            : 'Ready - send a test alert below';

  return (
    <Screen
      title="Push Channels"
      eyebrow="Notifications"
      subtitle="Choose which financial alerts trigger notifications"
      refreshing={pushRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchPushStatus();
      }}
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Push delivery" />
        <Card padding={0}>
          <ListItem
            title="Push notifications"
            subtitle={statusText}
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
          ) : null}
        </Card>
      </View>

      {pushPrefs.enabled ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Alert categories" hint="Pick which updates reach your lock screen" />
          <Card padding={0}>
            {!isLocalMode ? (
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
            ) : null}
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
              divider={!isLocalMode}
            />
            {!isLocalMode ? (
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
              />
            ) : null}
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}
