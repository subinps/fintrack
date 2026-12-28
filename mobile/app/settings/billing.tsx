import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  InlineBanner,
  Screen,
  SectionHeader,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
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
  if (!provider) return 'Not set';
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'RAZORPAY') return 'Razorpay (Web)';
  return provider;
}

const COMPARE_FEATURES: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  local: boolean;
  plus: boolean;
  highlight?: boolean;
}[] = [
  {
    icon: 'git-network-outline',
    title: 'MCP connectivity',
    subtitle: 'Connect Claude, ChatGPT & 24x7 agents',
    local: false,
    plus: true,
    highlight: true,
  },
  {
    icon: 'sparkles-outline',
    title: 'AI Agent recording',
    subtitle: 'Log by chat, scan receipts & auto-draft',
    local: false,
    plus: true,
    highlight: true,
  },
  {
    icon: 'cloud-done-outline',
    title: 'Cloud sync & backups',
    subtitle: 'Real-time across Android and web',
    local: false,
    plus: true,
  },
  {
    icon: 'people-outline',
    title: 'Shared goals & splits',
    subtitle: 'Partner goals and group settlements',
    local: false,
    plus: true,
  },
  {
    icon: 'flash-outline',
    title: '24x7 automations & alerts',
    subtitle: 'Scheduled FinScript rules & reminders',
    local: false,
    plus: true,
  },
  {
    icon: 'lock-closed-outline',
    title: 'Double-entry ledger & SQLCipher',
    subtitle: 'Budgets, goals, reports & JSON export',
    local: true,
    plus: true,
  },
];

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
  const trialDaysLeft = billing?.trialDaysLeft ?? 0;
  const trialProgress = trialDays > 0 ? Math.max(0, Math.min(1, (trialDays - trialDaysLeft) / trialDays)) : 0;
  const trialEndLabel = formatShortDate(billing?.trialEndsAt);
  const periodEndLabel = formatShortDate(billing?.currentPeriodEnd);

  const hasName = Boolean(user?.name && user.name.trim().length > 0);
  const hasEmail = !isLocalMode && Boolean(user?.email);
  const hasPassword = user?.hasPassword !== false;
  const googleConnected = Boolean(user?.googleConnected);
  const hasTimezone = Boolean(user?.timezone && user.timezone.trim().length > 0);

  const profileChecks = isLocalMode
    ? [
        {
          id: 'name',
          label: 'Display name',
          detail: hasName ? (user?.name ?? 'Set') : 'Tap to personalize your books',
          done: hasName,
          onPress: () => router.push('/settings/account'),
        },
        {
          id: 'vault',
          label: 'Offline vault',
          detail: 'Encrypted SQLCipher storage on-device',
          done: true,
          onPress: () => router.push('/settings/data-backup'),
        },
      ]
    : [
        {
          id: 'name',
          label: 'Display name',
          detail: hasName ? (user?.name ?? 'Set') : 'Add your name',
          done: hasName,
          onPress: () => router.push('/settings/account'),
        },
        {
          id: 'email',
          label: 'Verified email',
          detail: user?.email ?? 'Connect email',
          done: hasEmail,
          onPress: () => router.push('/settings/account'),
        },
        {
          id: 'timezone',
          label: 'Account timezone',
          detail: hasTimezone ? (user?.timezone ?? 'Set') : 'Set timezone for accurate dates',
          done: hasTimezone,
          onPress: () => router.push('/settings/account'),
        },
        {
          id: 'security',
          label: 'Sign-in method',
          detail:
            googleConnected && hasPassword
              ? 'Google + Password'
              : googleConnected
                ? 'Google linked'
                : 'Email & password',
          done: googleConnected || hasPassword,
          onPress: () => router.push('/settings/account'),
        },
      ];
  const completedChecks = profileChecks.filter((c) => c.done).length;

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
            ? 'fynd Plus Exempt'
            : isPastDue
              ? 'Payment Pending'
              : 'Read-only Mode';

  const badgeLabel = isLocalMode || !billing?.billingEnabled
    ? 'FREE FOREVER'
    : isActive
      ? 'ACTIVE'
      : isTrial
        ? `${trialDaysLeft}D LEFT`
        : isExempt
          ? 'EXEMPT'
          : isPastDue
            ? 'PAST DUE'
            : 'EXPIRED';

  const accentColor =
    isExpired || isPastDue
      ? colors.expense
      : isTrial
        ? colors.primaryStrong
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
      'Your fynd Plus subscription will stop auto-renewing at the end of the current billing period. Viewing, export, and Local Mode remain open.',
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

  return (
    <Screen
      title="Plan & Billing"
      subtitle="Subscription, MCP & AI perks, profile readiness"
      refreshing={userRefreshing || billingRefreshing}
      onRefresh={() => {
        if (!isLocalMode) {
          void Promise.all([refetchUser(), refetchBilling()]);
        }
      }}
    >
      {/* Hero Plan Card (OpenUI-inspired layered surface + metric + progress bar) */}
      <View
        style={[
          styles.heroCard,
          {
            borderColor: alpha(accentColor, 0.38),
            backgroundColor: colors.card,
          },
        ]}
      >
        <LinearGradient
          colors={[alpha(accentColor, 0.22), alpha(colors.primary, 0.06), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.heroTopRow}>
          <View style={[styles.heroIconWrap, { backgroundColor: alpha(accentColor, 0.16) }]}>
            <Ionicons
              name={isLocalMode ? 'phone-portrait-outline' : isExpired ? 'lock-closed-outline' : 'sparkles'}
              size={22}
              color={accentColor}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="caption" tone="muted" style={{ letterSpacing: 1 }}>
              CURRENT PLAN
            </Text>
            <Text variant="title" numberOfLines={1}>
              {billingLoading && !isLocalMode ? 'Loading plan...' : statusTitle}
            </Text>
          </View>
          <Chip
            label={badgeLabel}
            compact
            tone={alpha(accentColor, 0.16)}
            toneText={accentColor}
          />
        </View>

        {/* Big Metric Strip */}
        <View style={styles.metricRow}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
            <Text style={{ fontSize: 34, lineHeight: 38, fontWeight: '700', color: colors.foreground }}>
              {isLocalMode || !isHostedPaidMode || isExempt ? '₹0' : isTrial ? `${trialDaysLeft}d` : `₹${priceInr}`}
            </Text>
            <Text variant="caption" tone="muted">
              {isLocalMode || !isHostedPaidMode || isExempt
                ? 'always free'
                : isTrial
                  ? `left of ${trialDays}-day free trial`
                  : '/ month'}
            </Text>
          </View>
        </View>

        {isTrial ? (
          <View style={{ gap: 6 }}>
            <View style={[styles.progressTrack, { backgroundColor: alpha(colors.foreground, 0.08) }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(8, Math.round(trialProgress * 100))}%`,
                    backgroundColor: colors.primaryStrong,
                  },
                ]}
              />
            </View>
            <Text variant="caption" tone="muted">
              Trial ends {trialEndLabel ?? `in ${trialDaysLeft} days`}. Then ₹{priceInr}/month, cancel anytime.
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="muted">
            {isLocalMode
              ? 'Encrypted offline SQLCipher vault on this phone. Upgrade anytime for cloud sync, MCP & AI Agent recording.'
              : !isHostedPaidMode
                ? 'Self-hosted instance with no trial, paywall, or billing data collected.'
                : isActive
                  ? `Auto-renews via ${providerLabel(billing?.provider)}${periodEndLabel ? ` on ${periodEndLabel}` : ''}.`
                  : isExempt
                    ? 'Full exempt access to all fynd Plus features.'
                    : isPastDue
                      ? 'Your last renewal payment failed. Update billing to restore write access.'
                      : 'Trial ended. Viewing and exports stay open, while creating/editing is paused until you subscribe.'}
          </Text>
        )}

        {/* Pill Metadata Row */}
        {isHostedPaidMode && !isExempt ? (
          <View style={styles.metaGrid}>
            <View style={[styles.metaTile, { backgroundColor: alpha(colors.background, 0.65), borderColor: colors.border }]}>
              <Text variant="caption" tone="muted">Price</Text>
              <Text variant="label">₹{priceInr}/mo</Text>
            </View>
            <View style={[styles.metaTile, { backgroundColor: alpha(colors.background, 0.65), borderColor: colors.border }]}>
              <Text variant="caption" tone="muted">Provider</Text>
              <Text variant="label" numberOfLines={1}>{providerLabel(billing?.provider)}</Text>
            </View>
            <View style={[styles.metaTile, { backgroundColor: alpha(colors.background, 0.65), borderColor: colors.border }]}>
              <Text variant="caption" tone="muted">{isTrial ? 'Ends' : 'Cycle'}</Text>
              <Text variant="label" numberOfLines={1}>
                {isTrial ? (trialEndLabel ?? `${trialDaysLeft}d`) : (periodEndLabel ?? 'Inactive')}
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Action Cluster */}
      {isHostedPaidMode && !isExempt ? (
        <Card padding={space.md} style={{ gap: space.sm }}>
          {!isActive ? (
            <>
              <Button
                label={`Subscribe on Google Play (₹${priceInr}/mo)`}
                size="lg"
                fullWidth
                icon="sparkles"
                loading={busy === 'subscribe'}
                disabled={busy !== null || !playAvailable}
                onPress={() => void handlePlaySubscribe()}
              />
              {!playAvailable ? (
                <InlineBanner
                  tone="info"
                  icon="information-circle-outline"
                  title="Install from Google Play"
                  body="Google Play Billing runs inside the Play Store Android release build."
                />
              ) : null}
            </>
          ) : null}

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {(isActive || isPastDue) && billing?.provider === 'GOOGLE_PLAY' ? (
              <View style={{ flex: 1 }}>
                <Button
                  label="Manage / Cancel"
                  variant="tonal"
                  fullWidth
                  icon="open-outline"
                  loading={busy === 'manage'}
                  disabled={busy !== null}
                  onPress={() => void handleManageInPlayStore()}
                />
              </View>
            ) : null}

            {(isActive || isPastDue) && billing?.provider === 'RAZORPAY' ? (
              <View style={{ flex: 1 }}>
                <Button
                  label="Cancel plan"
                  variant="tonal"
                  fullWidth
                  icon="close-circle-outline"
                  loading={busy === 'cancel'}
                  disabled={busy !== null}
                  onPress={handleCancelWebSubscription}
                />
              </View>
            ) : null}

            <View style={{ flex: 1 }}>
              <Button
                label="Restore"
                variant="outline"
                fullWidth
                icon="refresh-outline"
                loading={busy === 'restore'}
                disabled={busy !== null || !playAvailable}
                onPress={() => void handlePlayRestore()}
              />
            </View>
          </View>
        </Card>
      ) : null}

      {/* Visual Feature Comparison: Local Mode vs fynd Plus */}
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Local Mode vs fynd Plus" icon="layers-outline" iconTone={colors.primary} />
        <Card padding={0} style={{ overflow: 'hidden' }}>
          <View style={[styles.tableHeader, { borderBottomColor: colors.border, backgroundColor: alpha(colors.primary, 0.05) }]}>
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>FEATURE</Text>
            <Text variant="caption" tone="muted" style={{ width: 52, textAlign: 'center' }}>LOCAL</Text>
            <Text variant="caption" color={colors.primaryStrong} style={{ width: 52, textAlign: 'center', fontWeight: '700' }}>PLUS</Text>
          </View>
          {COMPARE_FEATURES.map((row, idx) => (
            <View
              key={row.title}
              style={[
                styles.tableRow,
                idx < COMPARE_FEATURES.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                row.highlight ? { backgroundColor: alpha(colors.primary, 0.04) } : null,
              ]}
            >
              <View
                style={[
                  styles.featureIcon,
                  { backgroundColor: row.highlight ? alpha(colors.primary, 0.16) : alpha(colors.foreground, 0.06) },
                ]}
              >
                <Ionicons
                  name={row.icon}
                  size={16}
                  color={row.highlight ? colors.primaryStrong : colors.mutedForeground}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text variant="label" numberOfLines={1}>{row.title}</Text>
                <Text variant="caption" tone="muted" numberOfLines={2}>{row.subtitle}</Text>
              </View>
              <View style={{ width: 52, alignItems: 'center' }}>
                <Ionicons
                  name={row.local ? 'checkmark-circle' : 'remove-outline'}
                  size={18}
                  color={row.local ? colors.income : colors.mutedForeground}
                />
              </View>
              <View style={{ width: 52, alignItems: 'center' }}>
                <Ionicons name="checkmark-circle" size={18} color={colors.primaryStrong} />
              </View>
            </View>
          ))}
        </Card>
      </View>

      {/* Profile Readiness Checklist */}
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SectionHeader title="Profile readiness" icon="person-circle-outline" iconTone={colors.info} />
          <Chip
            label={`${completedChecks}/${profileChecks.length} ready`}
            compact
            tone={alpha(completedChecks === profileChecks.length ? colors.income : colors.warning, 0.14)}
            toneText={completedChecks === profileChecks.length ? colors.income : colors.warning}
          />
        </View>
        <Card padding={0} style={{ overflow: 'hidden' }}>
          {profileChecks.map((item, idx) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={item.onPress}
              style={({ pressed }) => [
                styles.checkRow,
                idx < profileChecks.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons
                name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                size={20}
                color={item.done ? colors.income : colors.warning}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="label">{item.label}</Text>
                <Text variant="caption" tone="muted" numberOfLines={1}>{item.detail}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>
          ))}
        </Card>
      </View>

      {/* Guarantees */}
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Cancellation & data safety" icon="shield-checkmark-outline" iconTone={colors.income} />
        <View style={styles.guaranteeGrid}>
          {[
            { icon: 'calendar-outline' as const, title: 'Cancel anytime', body: 'Stops auto-renew at cycle end.' },
            { icon: 'download-outline' as const, title: 'Always exportable', body: 'Read & JSON/CSV export never lock.' },
            { icon: 'lock-closed-outline' as const, title: 'Zero card storage', body: 'Handled by Google Play / Razorpay.' },
            { icon: 'server-outline' as const, title: 'Self-host free', body: 'No paywall on self-hosted servers.' },
          ].map((g) => (
            <View
              key={g.title}
              style={[styles.guaranteeTile, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Ionicons name={g.icon} size={18} color={colors.primaryStrong} />
              <Text variant="label">{g.title}</Text>
              <Text variant="caption" tone="muted">{g.body}</Text>
            </View>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: space.lg,
    gap: space.md,
    overflow: 'hidden',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  heroIconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  metaGrid: {
    flexDirection: 'row',
    gap: space.xs,
  },
  metaTile: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
    gap: 2,
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  featureIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  guaranteeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  guaranteeTile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    gap: 4,
  },
});
