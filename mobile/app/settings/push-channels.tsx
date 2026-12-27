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
  useUpdatePushPreferences,
} from '../../src/hooks/useQueries';
import { useRecurringRules } from '../../src/hooks/useRecurring';
import {
  DEFAULT_PUSH_PREFERENCES,
  registerForPushNotificationsDetailed,
  syncLocalBillReminders,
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

  const [pushRegDiagnostic, setPushRegDiagnostic] = useState<PushRegistrationResult | null>(null);

  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const updatePushPrefs = useUpdatePushPreferences();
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
      await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled), Date.now(), {
        billsDue: Boolean(updated.billsDue),
        recurringIncome: Boolean(updated.recurringIncome),
        recurringTransfer: Boolean(updated.recurringTransfer),
      });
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
        await syncLocalBillReminders(recurringData?.data ?? [], Boolean(updated.enabled), Date.now(), {
        billsDue: Boolean(updated.billsDue),
        recurringIncome: Boolean(updated.recurringIncome),
        recurringTransfer: Boolean(updated.recurringTransfer),
      });
      }
    } catch (error) {
      logError('settings', error);
      snackbar.show({ message: 'Could not save alert preference', tone: 'expense' });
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
            : 'Ready';

  return (
    <Screen
      title="Push Channels"
      eyebrow="Notifications"
      subtitle="Choose which financial alerts trigger notifications"
      info="notifications"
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
                accessibilityLabel="Enable push notifications"
                value={pushPrefs.enabled}
                onValueChange={(value) => void togglePushEnabled(value)}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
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
                    accessibilityLabel="Shared splits notifications"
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
                  accessibilityLabel="Recurring payments notifications"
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
              subtitle="Expense & bill reminders before due date"
              icon="alarm-outline"
              iconTone={colors.warning}
              trailing={
                <Switch
                  accessibilityLabel="Bills due notifications"
                  value={pushPrefs.billsDue}
                  onValueChange={(value) => void togglePushCategory('billsDue', value)}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
              divider
            />
            <ListItem
              title="Recurring income"
              subtitle="Reminders for expected salary & interest"
              icon="trending-up-outline"
              iconTone={colors.income}
              trailing={
                <Switch
                  accessibilityLabel="Recurring income notifications"
                  value={Boolean(pushPrefs.recurringIncome)}
                  onValueChange={(value) => void togglePushCategory('recurringIncome', value)}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
              divider
            />
            <ListItem
              title="Scheduled transfers"
              subtitle="Reminders for SIPs & account transfers"
              icon="swap-horizontal-outline"
              iconTone={colors.primary}
              trailing={
                <Switch
                  accessibilityLabel="Scheduled transfer notifications"
                  value={Boolean(pushPrefs.recurringTransfer)}
                  onValueChange={(value) => void togglePushCategory('recurringTransfer', value)}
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
                  accessibilityLabel="Budget limits notifications"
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
                    accessibilityLabel="Automation notifications"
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
