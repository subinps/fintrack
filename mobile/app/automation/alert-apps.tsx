import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, FlatList, NativeModules, Platform, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, floatingClearance, space } from '../../src/design-system/tokens';
import { NotificationStore, type AppInfo } from '../../src/services/notificationStore';
import {
  getAutoProcessNotificationsEnabled,
  setAutoProcessNotificationsEnabled,
} from '../../src/services/aiParser';
import { useInstalledApps, type InstalledApp } from '../../src/hooks/useInstalledApps';
import { useAlert } from '../../src/context/AlertContext';
import { useSuppressFloatingActions } from '../../src/lib/floatingActions';

type AppFilterTab = 'PAYMENT' | 'SELECTED' | 'ALL';

const PAYMENT_APP_REGEX =
  /gpay|google\.android\.apps\.nbu\.paisa|phonepe|paytm|bhim|cred|upi|amazon\.mShop|hdfc|icici|sbi|axis|kotak|indus|idfc|yesbank|bob|canara|union|federal|jupiter|fi\.|slice|niyo|navi|mobikwik|freecharge|paypal|wallet|bank|pay|sms|messaging|messages/i;

function isPaymentOrBankApp(app: { appName: string; packageName: string }): boolean {
  return PAYMENT_APP_REGEX.test(`${app.appName} ${app.packageName}`);
}

const { RNAndroidNotificationListener } = NativeModules;

export default function AlertAppsSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();

  const [hasPermission, setHasPermission] = useState(false);
  const [autoProcess, setAutoProcess] = useState(true);
  const [whitelisted, setWhitelisted] = useState<AppInfo[]>([]);
  const [showSystemApps, setShowSystemApps] = useState(false);
  const [appFilter, setAppFilter] = useState<AppFilterTab>('PAYMENT');
  const [searchQuery, setSearchQuery] = useState('');
  useSuppressFloatingActions(Boolean(searchQuery.trim()));
  const isListenerSupported = Platform.OS === 'android' && Boolean(RNAndroidNotificationListener);

  const {
    apps: installedApps,
    systemAppCount,
    isLoading: isLoadingApps,
    error: appsError,
    refetch: refetchApps,
  } = useInstalledApps(showSystemApps);

  const checkPermission = useCallback(async () => {
    if (!isListenerSupported) {
      setHasPermission(false);
      return;
    }
    try {
      const status = await RNAndroidNotificationListener.getPermissionStatus();
      setHasPermission(status === 'authorized');
    } catch {
      // Ignore permission query errors in unsupported builds
    }
  }, [isListenerSupported]);

  useEffect(() => {
    void checkPermission();
    void Promise.all([
      NotificationStore.getWhitelistedApps(),
      getAutoProcessNotificationsEnabled(),
    ]).then(([apps, autoEnabled]) => {
      setWhitelisted(apps);
      setAutoProcess(autoEnabled);
    });

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkPermission();
      }
    });
    return () => sub.remove();
  }, [checkPermission]);

  const openSystemNotificationSettings = async () => {
    if (!RNAndroidNotificationListener) return;
    try {
      await RNAndroidNotificationListener.requestPermission();
      await checkPermission();
    } catch {
      snackbar.show({ message: 'Could not open notification settings', tone: 'expense' });
    }
  };

  const requestPermission = () => {
    if (Platform.OS !== 'android') {
      showAlert('Android only', 'Notification listener access is only available on Android.');
      return;
    }
    if (!RNAndroidNotificationListener) {
      showAlert(
        'Native build required',
        'Notification capture requires the Android APK/dev build (or is disabled in this store build).',
      );
      return;
    }
    showAlert(
      'Optional notification access',
      'fynd.money only reads notification titles and messages from the apps you turn on below so it can draft transactions for you.\n\n• Unselected apps are ignored.\n• Sensitive alerts (OTP, PIN, CVV, passcode, 2FA) are ignored by default before queueing, logging, or sending to AI.\n• Data stays under your control, is never sold or used for ads, and is sent only to your configured AI provider or synced fynd.money account.\n• You can skip this and use Share to fynd.money or manual entry instead.',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Agree & Open Settings',
          onPress: () => void openSystemNotificationSettings(),
        },
      ],
    );
  };

  const handleToggleAutoProcess = async (enabled: boolean) => {
    setAutoProcess(enabled);
    await setAutoProcessNotificationsEnabled(enabled);
    snackbar.show({
      message: enabled
        ? 'AI agent will auto-draft captured alerts for your review'
        : 'Alerts will wait in Queue until you process them',
    });
  };

  const toggleWhitelist = async (app: InstalledApp | AppInfo, enable: boolean) => {
    if (enable) {
      await NotificationStore.addWhitelistedApp({
        packageName: app.packageName,
        appName: app.appName,
        lastSeen: new Date().toISOString(),
      });
    } else {
      await NotificationStore.removeWhitelistedApp(app.packageName);
    }
    setWhitelisted(await NotificationStore.getWhitelistedApps());
  };

  const whitelistedSet = useMemo(
    () => new Set(whitelisted.map((entry) => entry.packageName)),
    [whitelisted],
  );
  const detectedPaymentApps = useMemo(
    () => installedApps.filter((app) => isPaymentOrBankApp(app)),
    [installedApps],
  );
  const unselectedPaymentApps = useMemo(
    () => detectedPaymentApps.filter((app) => !whitelistedSet.has(app.packageName)),
    [detectedPaymentApps, whitelistedSet],
  );

  const enableDetectedPaymentApps = async () => {
    if (unselectedPaymentApps.length === 0) return;
    for (const app of unselectedPaymentApps) {
      await NotificationStore.addWhitelistedApp({
        packageName: app.packageName,
        appName: app.appName,
        lastSeen: new Date().toISOString(),
      });
    }
    setWhitelisted(await NotificationStore.getWhitelistedApps());
    snackbar.show({
      message: `Added ${unselectedPaymentApps.length} payment app${unselectedPaymentApps.length > 1 ? 's' : ''}`,
      tone: 'income',
    });
  };

  const visibleApps = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const base =
      appFilter === 'SELECTED'
        ? whitelisted.map((w) => ({
            appName: w.appName,
            packageName: w.packageName,
            isSystem: false,
          }))
        : appFilter === 'PAYMENT'
          ? detectedPaymentApps
          : installedApps;

    const searched = query
      ? base.filter(
          (app) =>
            app.appName.toLowerCase().includes(query) ||
            app.packageName.toLowerCase().includes(query),
        )
      : base;

    return [...searched].sort((a, b) => {
      const aOn = whitelistedSet.has(a.packageName) ? 0 : 1;
      const bOn = whitelistedSet.has(b.packageName) ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return a.appName.localeCompare(b.appName);
    });
  }, [appFilter, detectedPaymentApps, installedApps, searchQuery, whitelisted, whitelistedSet]);

  const listHeader = (
    <View style={{ gap: space.lg, paddingBottom: space.md }}>
      {Platform.OS !== 'android' ? (
        <Card padding={space.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Ionicons name="information-circle-outline" size={20} color={colors.mutedForeground} />
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            Automatic notification capture is Android-only.
          </Text>
        </Card>
      ) : null}

      <Card
        padding={space.md}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          backgroundColor: alpha(whitelisted.length > 0 && hasPermission ? colors.income : colors.primary, 0.08),
        }}
      >
        <Ionicons
          name={whitelisted.length > 0 && hasPermission ? 'shield-checkmark-outline' : 'funnel-outline'}
          size={18}
          color={whitelisted.length > 0 && hasPermission ? colors.income : colors.primary}
        />
        <Text variant="caption" style={{ flex: 1 }}>
          {whitelisted.length === 0
            ? 'Capture paused - select at least 1 app below.'
            : `Capturing alerts from ${whitelisted.length} selected app${whitelisted.length > 1 ? 's' : ''}.`}
        </Text>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Listener & auto-draft" />
        <Card padding={0}>
          <ListItem
            title="Notification access (optional)"
            subtitle={
              !isListenerSupported
                ? 'Disabled in this build'
                : hasPermission
                  ? 'Granted on Android'
                  : 'Off by default · tap Allow to opt in'
            }
            icon="notifications-outline"
            iconTone={hasPermission ? colors.income : colors.warning}
            divider
            trailing={
              hasPermission ? (
                <Chip label="On" compact selected tone={colors.income} toneText={colors.onPrimary} />
              ) : (
                <Button
                  label="Allow"
                  variant="tonal"
                  size="sm"
                  disabled={!isListenerSupported}
                  onPress={requestPermission}
                />
              )
            }
          />
          <ListItem
            title="Auto-draft with AI"
            subtitle="Draft transactions automatically from captured alerts"
            icon="sparkles-outline"
            iconTone={autoProcess ? colors.income : colors.mutedForeground}
            trailing={
              <Switch
                accessibilityLabel="Auto-draft with AI"
                value={autoProcess}
                onValueChange={(val) => void handleToggleAutoProcess(val)}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Select apps"
          action={
            unselectedPaymentApps.length > 0 ? (
              <Button
                label={`+ Add ${unselectedPaymentApps.length} pay apps`}
                variant="tonal"
                size="sm"
                onPress={() => void enableDetectedPaymentApps()}
              />
            ) : undefined
          }
        />

        <TextField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search GPay, HDFC, Paytm, SMS…"
          icon="search"
        />

        <SegmentedControl<AppFilterTab>
          variant="tabs"
          value={appFilter}
          onChange={setAppFilter}
          dense
          options={[
            { value: 'PAYMENT', label: 'Payment', count: detectedPaymentApps.length },
            { value: 'SELECTED', label: 'Selected', count: whitelisted.length },
            { value: 'ALL', label: 'All Apps', count: installedApps.length },
          ]}
        />

        {appFilter !== 'SELECTED' ? (
          <Card padding={0}>
            <ListItem
              title="Include system apps"
              subtitle={
                isLoadingApps && showSystemApps
                  ? 'Loading system & carrier apps…'
                  : showSystemApps
                    ? `${systemAppCount} system ${systemAppCount === 1 ? 'app' : 'apps'} included (${installedApps.length} total)`
                    : 'Show pre-installed SMS & carrier apps'
              }
              icon="layers-outline"
              iconTone={showSystemApps ? colors.primary : colors.mutedForeground}
              trailing={
                <Switch
                  accessibilityLabel="Include system apps"
                  value={showSystemApps}
                  onValueChange={(next) => setShowSystemApps(next)}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
            />
          </Card>
        ) : null}

        {appsError && appFilter !== 'SELECTED' ? (
          <Card
            padding={space.md}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              borderColor: alpha(colors.expense, 0.35),
              backgroundColor: alpha(colors.expense, 0.08),
            }}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.expense} />
            <Text variant="caption" style={{ flex: 1 }}>
              {appsError}
            </Text>
            <Button
              label="Retry"
              variant="tonal"
              size="sm"
              onPress={() => void refetchApps()}
            />
          </Card>
        ) : null}
      </View>
    </View>
  );

  const listEmpty = isLoadingApps && appFilter !== 'SELECTED' ? (
    <SkeletonList rows={5} />
  ) : (
    <EmptyState
      icon="apps-outline"
      title={searchQuery ? 'No matching app' : appFilter === 'SELECTED' ? 'None selected yet' : 'No payment apps detected'}
      body={
        searchQuery
          ? 'Switch to "All Apps" above or try another search term.'
          : 'Switch to "All Apps" to browse every app on this phone.'
      }
    />
  );

  return (
    <Screen
      title="Monitored Apps"
      eyebrow="Alert capture"
      subtitle="Only notifications from chosen apps are captured"
      info="automationParser"
      scroll={false}
    >
      <FlatList
        data={isLoadingApps && appFilter !== 'SELECTED' ? [] : visibleApps}
        extraData={`${showSystemApps}-${installedApps.length}-${systemAppCount}-${whitelisted.length}-${isLoadingApps}-${appFilter}`}
        keyExtractor={(item) => item.packageName}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        refreshing={isLoadingApps && appFilter !== 'SELECTED'}
        onRefresh={() => void refetchApps()}
        initialNumToRender={20}
        maxToRenderPerBatch={20}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: floatingClearance.stack }}
        renderItem={({ item: app, index }) => {
          const enabled = whitelistedSet.has(app.packageName);
          const baseSub = app.packageName === app.appName ? undefined : app.packageName;
          const shortSub = app.isSystem
            ? baseSub
              ? `System · ${baseSub}`
              : 'System app'
            : baseSub;
          const isFirst = index === 0;
          const isLast = index === visibleApps.length - 1;
          return (
            <View
              style={{
                backgroundColor: colors.card,
                borderLeftWidth: 1,
                borderRightWidth: 1,
                borderTopWidth: isFirst ? 1 : 0,
                borderBottomWidth: isLast ? 1 : 0,
                borderColor: colors.border,
                borderTopLeftRadius: isFirst ? 16 : 0,
                borderTopRightRadius: isFirst ? 16 : 0,
                borderBottomLeftRadius: isLast ? 16 : 0,
                borderBottomRightRadius: isLast ? 16 : 0,
                overflow: 'hidden',
              }}
            >
              <ListItem
                title={app.appName}
                subtitle={shortSub}
                icon={enabled ? 'checkmark-circle' : 'apps-outline'}
                iconTone={enabled ? colors.income : colors.mutedForeground}
                divider={!isLast}
                onPress={() => void toggleWhitelist(app, !enabled)}
                trailing={
                  <Switch
                    accessibilityLabel={`Monitor notifications from ${app.appName}`}
                    value={enabled}
                    onValueChange={(value) => void toggleWhitelist(app, value)}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                }
              />
            </View>
          );
        }}
      />
    </Screen>
  );
}
