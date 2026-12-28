import React, { useState } from 'react';
import { View } from 'react-native';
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
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useGetUser } from '../../src/hooks/useQueries';
import { useBillingStatus, useCancelWebSubscription } from '../../src/hooks/useBilling';
import {
  isPlayBillingAvailable,
  openGooglePlaySubscriptions,
  restoreGooglePlayPurchases,
  subscribeWithGooglePlay,
} from '../../src/services/playBilling';

function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function providerLabel(provider: string | null | undefined): string {
  if (!provider) return 'None';
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'RAZORPAY') return 'Web (Razorpay)';
  return provider;
}

export default function BillingSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const {
    data: billing,
    isLoading: billingLoading,
    refetch: refetchBilling,
    isRefetching: billingRefreshing,
  } = useBillingStatus(!isLocalMode);
  const cancelWebSub = useCancelWebSubscription();

  const [busy, setBusy] = useState<'subscribe' | 'restore' | 'manage' | 'cancel' | null>(null);
  const playAvailable = isPlayBillingAvailable();

  const priceInr = billing?.priceInr ?? 89;
  const trialDays = billing?.trialDays ?? 30;
  const trialEndLabel = formatShortDate(billing?.trialEndsAt);
  const periodEndLabel = formatShortDate(billing?.currentPeriodEnd);

  const hasName = Boolean(user?.name && user.name.trim().length > 0);
  const hasPassword = user?.hasPassword !== false;
  const googleConnected = Boolean(user?.googleConnected);
  const hasTimezone = Boolean(user?.timezone && user.timezone.trim().length > 0);

  const isHostedPaidMode = !isLocalMode && Boolean(billing?.billingEnabled);
  const isActive = billing?.status === 'ACTIVE';
  const isTrial = billing?.status === 'TRIAL';
  const isPastDue = billing?.status === 'PAST_DUE';
  const isExpired = billing?.status === 'EXPIRED';
  const isExempt = billing?.status === 'EXEMPT';

  const statusTitle = isLocalMode
    ? 'Local Mode'
    : !billing || !billing.billingEnabled
      ? 'Self-hosted'
      : isActive
        ? 'fynd Plus Active'
        : isTrial
          ? 'fynd Plus Trial'
          : isExempt
            ? 'fynd Plus (Exempt)'
            : isPastDue
              ? 'Payment Pending'
              : 'Trial Ended';

  const statusChip = isLocalMode || !billing?.billingEnabled
    ? 'Always free'
    : isActive
      ? 'Active'
      : isTrial
        ? `${billing.trialDaysLeft}d left`
        : isExempt
          ? 'Exempt'
          : isPastDue
            ? 'Past due'
            : 'Expired';

  const statusChipBg =
    isExpired || isPastDue
      ? alpha(colors.expense, 0.14)
      : isTrial
        ? alpha(colors.warning, 0.14)
        : alpha(colors.income, 0.14);

  const statusChipText =
    isExpired || isPastDue
      ? colors.expense
      : isTrial
        ? colors.warning
        : colors.income;

  const handlePlaySubscribe = async () => {
    setBusy('subscribe');
    try {
      const result = await subscribeWithGooglePlay();
      if (!result.cancelled) {
        snackbar.show({ message: result.message });
      }
      if (result.ok) {
        await refetchBilling();
      }
    } finally {
      setBusy(null);
    }
  };

  const handlePlayRestore = async () => {
    setBusy('restore');
    try {
      const result = await restoreGooglePlayPurchases();
      snackbar.show({ message: result.message });
      if (result.ok) {
        await refetchBilling();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleManageInPlayStore = async () => {
    setBusy('manage');
    try {
      const opened = await openGooglePlaySubscriptions();
      if (!opened) {
        snackbar.show({ message: 'Open Google Play Store -> Payments & subscriptions -> Subscriptions.' });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleCancelWebSubscription = () => {
    showAlert(
      'Cancel subscription?',
      'Your fynd Plus subscription will stop auto-renewing at the end of the current billing period. Your data stays readable and exportable, and Local Mode is always free.',
      [
        { text: 'Keep plan', style: 'cancel' },
        {
          text: 'Cancel at cycle end',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy('cancel');
              try {
                await cancelWebSub.mutateAsync();
                await refetchBilling();
                snackbar.show({ message: 'Subscription set to cancel at the end of this billing cycle.' });
              } catch {
                snackbar.show({ message: 'Could not cancel subscription right now. Please try again.' });
              } finally {
                setBusy(null);
              }
            })();
          },
        },
      ],
    );
  };

  const handleRefresh = () => {
    if (!isLocalMode) {
      void Promise.all([refetchUser(), refetchBilling()]);
    }
  };

  return (
    <Screen
      title="Plan & Billing"
      subtitle="Subscription status, profile setup & cancellation"
      refreshing={userRefreshing || billingRefreshing}
      onRefresh={handleRefresh}
    >
      {/* Current Plan Hero */}
      <Card padding={space.lg} style={{ gap: space.md, overflow: 'hidden' }}>
        <LinearGradient
          colors={[alpha(colors.primary, 0.14), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="caption" tone="muted">
              CURRENT PLAN
            </Text>
            <Text variant="title" numberOfLines={1}>
              {billingLoading && !isLocalMode ? 'Checking plan...' : statusTitle}
            </Text>
          </View>
          <Chip label={statusChip} compact tone={statusChipBg} toneText={statusChipText} />
        </View>

        <Text variant="body" tone="muted">
          {isLocalMode
            ? 'Your ledger is encrypted and stored on this device. Local Mode is always free with no subscription needed.'
            : !billing || !billing.billingEnabled
              ? 'This self-hosted server has no trial or paywall enabled. All features are free.'
              : isActive
                ? `Your fynd Plus plan is active${periodEndLabel ? ` through ${periodEndLabel}` : ''}. Auto-renews monthly at ₹${priceInr} until you cancel.`
                : isTrial
                  ? `You have ${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? 'day' : 'days'} left in your free ${trialDays}-day trial${trialEndLabel ? ` (ends ${trialEndLabel})` : ''}. After that, fynd Plus is ₹${priceInr}/month.`
                  : isExempt
                    ? 'This account has full exempt access to fynd Plus.'
                    : isPastDue
                      ? 'Your latest renewal payment is pending. Update your payment method in Google Play to keep syncing.'
                      : 'Your free trial has ended. You can still read and export your data, switch to Local Mode (always free), or subscribe to resume syncing.'}
        </Text>

        {isHostedPaidMode && !isExempt ? (
          <View style={{ gap: space.xs, paddingTop: space.xs }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" tone="muted">Price</Text>
              <Text variant="caption">₹{priceInr} / month</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" tone="muted">Billing provider</Text>
              <Text variant="caption">{providerLabel(billing?.provider)}</Text>
            </View>
            {isTrial && trialEndLabel ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="caption" tone="muted">Trial ends</Text>
                <Text variant="caption">{trialEndLabel}</Text>
              </View>
            ) : null}
            {periodEndLabel ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="caption" tone="muted">{isActive ? 'Next renewal / period end' : 'Last period end'}</Text>
                <Text variant="caption">{periodEndLabel}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>

      {/* Subscription Actions (Google Play compliant; no external checkout links inside Android binary) */}
      {isHostedPaidMode && !isExempt ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Subscription actions" icon="card-outline" iconTone={colors.primary} />
          <Card padding={space.lg} style={{ gap: space.sm }}>
            {!isActive ? (
              <>
                <Button
                  label={`Subscribe on Google Play (₹${priceInr}/mo)`}
                  fullWidth
                  icon="card-outline"
                  loading={busy === 'subscribe'}
                  disabled={busy !== null || !playAvailable}
                  onPress={() => void handlePlaySubscribe()}
                />
                {!playAvailable ? (
                  <InlineBanner
                    tone="info"
                    icon="information-circle-outline"
                    title="Available in Play Store build"
                    body="Google Play Billing runs inside the installed Play Store Android release build."
                  />
                ) : null}
              </>
            ) : null}

            {(isActive || isPastDue) && billing?.provider === 'GOOGLE_PLAY' ? (
              <Button
                label="Manage or cancel in Google Play"
                variant="tonal"
                fullWidth
                icon="open-outline"
                loading={busy === 'manage'}
                disabled={busy !== null}
                onPress={() => void handleManageInPlayStore()}
              />
            ) : null}

            {(isActive || isPastDue) && billing?.provider === 'RAZORPAY' ? (
              <Button
                label="Cancel subscription"
                variant="tonal"
                fullWidth
                icon="close-circle-outline"
                loading={busy === 'cancel'}
                disabled={busy !== null}
                onPress={handleCancelWebSubscription}
              />
            ) : null}

            <Button
              label="Restore Google Play purchases"
              variant="ghost"
              fullWidth
              icon="refresh-outline"
              loading={busy === 'restore'}
              disabled={busy !== null || !playAvailable}
              onPress={() => void handlePlayRestore()}
            />

            {!isActive && !isPastDue ? (
              <Text variant="caption" tone="muted">
                Auto-renews monthly through Google Play until you cancel in Play Store Subscriptions.
              </Text>
            ) : null}
          </Card>
        </View>
      ) : null}

      {/* Profile Setup */}
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Profile setup" icon="person-circle-outline" iconTone={colors.info} />
        <Card padding={0}>
          <ListItem
            title="Display name"
            subtitle={hasName ? (user?.name ?? '') : 'Tap to set your name'}
            icon="create-outline"
            iconTone={hasName ? colors.income : colors.warning}
            trailing={<Chip label={hasName ? 'Done' : 'Setup'} compact />}
            chevron
            divider
            onPress={() => router.push('/settings/account')}
          />
          <ListItem
            title="Account email"
            subtitle={isLocalMode ? 'Not linked (offline vault)' : (user?.email ?? 'Verified')}
            icon="mail-outline"
            iconTone={isLocalMode ? colors.mutedForeground : colors.income}
            divider
          />
          {!isLocalMode ? (
            <>
              <ListItem
                title="Timezone"
                subtitle={hasTimezone ? (user?.timezone ?? '') : 'Set your timezone for accurate dates'}
                icon="globe-outline"
                iconTone={hasTimezone ? colors.info : colors.warning}
                chevron
                divider
                onPress={() => router.push('/settings/account')}
              />
              <ListItem
                title="Sign-in & security"
                subtitle={
                  googleConnected && hasPassword
                    ? 'Google + Email password ready'
                    : googleConnected
                      ? 'Google linked (add a password anytime)'
                      : 'Email & password enabled'
                }
                icon="shield-checkmark-outline"
                iconTone={colors.income}
                chevron
                onPress={() => router.push('/settings/account')}
              />
            </>
          ) : (
            <ListItem
              title="Backups & data"
              subtitle="Export JSON backups or switch to a cloud account"
              icon="server-outline"
              iconTone={colors.info}
              chevron
              onPress={() => router.push('/settings/data-backup')}
            />
          )}
        </Card>
      </View>

      {/* Plan Comparison */}
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Compare plans" icon="sparkles-outline" iconTone={colors.primary} />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <View style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="title">Local Mode</Text>
              <Chip label="Free forever" compact tone={alpha(colors.income, 0.14)} toneText={colors.income} />
            </View>
            <Text variant="caption" tone="muted">
              Full double-entry ledger, budgets, goals, reports, and encrypted SQLCipher storage on this phone. No account required.
            </Text>
          </View>
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <View style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="title">fynd Plus</Text>
              <Chip label={`₹${priceInr}/month`} compact tone={alpha(colors.primary, 0.14)} toneText={colors.primary} />
            </View>
            <Text variant="caption" tone="muted">
              Real-time sync across web and Android, cloud receipt storage, shared goals & splits, 24x7 automations, reminders, and MCP access.
            </Text>
          </View>
        </Card>
      </View>

      {/* Cancellation & Billing Policy */}
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Cancellation & data safety" icon="help-circle-outline" iconTone={colors.mutedForeground} />
        <Card padding={space.lg} style={{ gap: space.sm }}>
          <Text variant="caption" tone="muted">
            1. Cancel anytime before your next billing date. Access continues until the end of your current period.
          </Text>
          <Text variant="caption" tone="muted">
            2. If you cancel or your trial ends, your data is never locked. Viewing, JSON/CSV export, and account deletion remain open.
          </Text>
          <Text variant="caption" tone="muted">
            3. Google Play subscriptions are managed and cancelled directly in Play Store Subscriptions. Web subscriptions can be cancelled right here.
          </Text>
          <Text variant="caption" tone="muted">
            4. Self-hosted instances and on-device Local Mode are always free with zero billing.
          </Text>
        </Card>
      </View>
    </Screen>
  );
}
