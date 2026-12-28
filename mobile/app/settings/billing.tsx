import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Screen,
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
  if (!provider) return 'Google Play';
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'RAZORPAY') return 'Razorpay';
  return provider;
}

const VALUE_PILLARS: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}[] = [
  {
    icon: 'git-network-outline',
    title: 'MCP connectivity',
    body: 'Wire Claude, ChatGPT, or 24x7 agents straight to your ledger.',
  },
  {
    icon: 'sparkles-outline',
    title: 'Record with your AI Agent',
    body: 'Log expenses by chat, scan receipts, and auto-draft entries.',
  },
  {
    icon: 'cloud-done-outline',
    title: 'Live cloud sync & automations',
    body: 'Android and web in sync, shared goals, splits, and scheduled rules.',
  },
];

const COMPARE_ROWS: readonly { label: string; local: boolean }[] = [
  { label: 'MCP connectivity', local: false },
  { label: 'AI Agent recording & receipts', local: false },
  { label: 'Cloud sync & shared goals', local: false },
  { label: 'Private ledger & JSON export', local: true },
];

export default function BillingSettingsScreen() {
  const router = useRouter();
  const { colors, dark: isDark } = useTheme();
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
  const trialPct = trialDays > 0 ? Math.max(6, Math.min(100, Math.round(((trialDays - trialDaysLeft) / trialDays) * 100))) : 0;
  const trialEndLabel = formatShortDate(billing?.trialEndsAt);
  const periodEndLabel = formatShortDate(billing?.currentPeriodEnd);

  const isHostedPaidMode = !isLocalMode && Boolean(billing?.billingEnabled);
  const isActive = billing?.status === 'ACTIVE';
  const isTrial = billing?.status === 'TRIAL';
  const isPastDue = billing?.status === 'PAST_DUE';
  const isExpired = billing?.status === 'EXPIRED';
  const isExempt = billing?.status === 'EXEMPT';

  const statusAccent =
    isExpired || isPastDue
      ? colors.expense
      : isTrial
        ? colors.primaryStrong
        : colors.income;

  const statusLabel = isLocalMode
    ? 'Local Mode · Free'
    : !billing || !billing.billingEnabled
      ? 'Self-hosted · Free'
      : isActive
        ? `Active · ${providerLabel(billing.provider)}`
        : isTrial
          ? `${trialDaysLeft}d left in free trial`
          : isExempt
            ? 'Exempt access'
            : isPastDue
              ? 'Payment pending'
              : 'Trial ended · Read-only';

  const handlePlaySubscribe = async () => {
    setBusy('subscribe');
    try {
      const result = await subscribeWithGooglePlay();
      if (!result.cancelled) snackbar.show({ message: result.message });
      if (result.ok) await refetchBilling();
    } finally {
      setBusy(null);
    }
  };

  const handlePlayRestore = async () => {
    setBusy('restore');
    try {
      const result = await restoreGooglePlayPurchases();
      snackbar.show({ message: result.message });
      if (result.ok) await refetchBilling();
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
      'Cancel fynd Plus?',
      'Auto-renewal stops at the end of this billing period. Viewing, export, and Local Mode remain open.',
      [
        { text: 'Keep Plus', style: 'cancel' },
        {
          text: 'Cancel at cycle end',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy('cancel');
              try {
                await cancelWebSub.mutateAsync();
                await refetchBilling();
                snackbar.show({ message: 'Subscription set to cancel at cycle end.' });
              } catch {
                snackbar.show({ message: 'Could not cancel subscription right now.' });
              } finally {
                setBusy(null);
              }
            })();
          },
        },
      ],
    );
  };

  const hairline = alpha(colors.border, isDark ? 0.65 : 0.85);

  return (
    <Screen
      title="fynd Plus"
      subtitle={billingLoading && !isLocalMode ? 'Checking plan...' : statusLabel}
      refreshing={userRefreshing || billingRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void Promise.all([refetchUser(), refetchBilling()]);
      }}
    >
      {/* Borderless Editorial Hero */}
      <View style={styles.hero}>
        <LinearGradient
          colors={[
            alpha(colors.primary, isDark ? 0.22 : 0.14),
            alpha(colors.primary, 0.02),
            'transparent',
          ]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          pointerEvents="none"
          style={styles.heroGlow}
        />

        <View
          style={[
            styles.monogram,
            {
              backgroundColor: alpha(statusAccent, 0.14),
              borderColor: alpha(statusAccent, 0.3),
            },
          ]}
        >
          <Ionicons
            name={isLocalMode ? 'phone-portrait-outline' : isExpired ? 'lock-closed-outline' : 'sparkles'}
            size={24}
            color={statusAccent}
          />
        </View>

        <Text style={[styles.headline, { color: colors.foreground }]}>
          {isLocalMode
            ? 'Private on this phone.'
            : isActive
              ? 'You have fynd Plus.'
              : isExpired
                ? 'Your trial has ended.'
                : 'Your money, on autopilot.'}
        </Text>

        <Text variant="body" tone="muted" style={styles.subhead}>
          {isLocalMode
            ? 'Local Mode is free forever. Upgrade anytime for cloud sync, MCP connectivity, and AI Agent recording.'
            : !isHostedPaidMode
              ? 'Self-hosted servers are completely free with no billing or trial limits.'
              : isActive
                ? `Full cloud, MCP & AI access active${periodEndLabel ? ` through ${periodEndLabel}` : ''}.`
                : isTrial
                  ? `You already have ${trialDaysLeft} ${trialDaysLeft === 1 ? 'day' : 'days'} free (ends ${trialEndLabel ?? 'soon'}). Subscribe only when you are ready.`
                  : isExempt
                    ? 'This account has full exempt access.'
                    : isPastDue
                      ? 'Your latest renewal payment is pending. Update your payment method to continue editing.'
                      : 'Read and export stay open forever. Subscribe to unlock writes, sync, MCP, and AI.'}
        </Text>

        {/* Big Restrained Price Anchor */}
        {isHostedPaidMode && !isExempt ? (
          <View style={styles.priceAnchor}>
            <Text style={[styles.priceNum, { color: colors.foreground }]}>₹{priceInr}</Text>
            <Text variant="body" tone="muted">/ month</Text>
          </View>
        ) : null}

        {/* Minimal Trial Progress Line */}
        {isTrial ? (
          <View style={styles.trialMeter}>
            <View style={[styles.meterTrack, { backgroundColor: alpha(colors.foreground, 0.1) }]}>
              <View style={[styles.meterFill, { width: `${trialPct}%`, backgroundColor: colors.primaryStrong }]} />
            </View>
            <View style={styles.meterLabels}>
              <Text variant="caption" tone="muted">{trialDays - trialDaysLeft}d used</Text>
              <Text variant="caption" color={colors.primaryStrong}>{trialDaysLeft}d left</Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Primary Action Block (single focal CTA, zero visual noise) */}
      {isHostedPaidMode && !isExempt ? (
        <View style={styles.ctaBlock}>
          {!isActive ? (
            <Button
              label={playAvailable ? `Subscribe · ₹${priceInr}/month` : 'Available on Play Store build'}
              size="lg"
              fullWidth
              loading={busy === 'subscribe'}
              disabled={busy !== null || !playAvailable}
              onPress={() => void handlePlaySubscribe()}
            />
          ) : billing?.provider === 'GOOGLE_PLAY' ? (
            <Button
              label="Manage or cancel subscription"
              size="lg"
              variant="tonal"
              fullWidth
              icon="open-outline"
              loading={busy === 'manage'}
              disabled={busy !== null}
              onPress={() => void handleManageInPlayStore()}
            />
          ) : billing?.provider === 'RAZORPAY' ? (
            <Button
              label="Cancel subscription"
              size="lg"
              variant="tonal"
              fullWidth
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onPress={handleCancelWebSubscription}
            />
          ) : null}

          <View style={styles.ctaMeta}>
            <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
              {isActive
                ? `Auto-renews via ${providerLabel(billing?.provider)}. Cancel anytime.`
                : 'Billed monthly via Google Play · No second trial · Cancel in 2 taps'}
            </Text>
            {playAvailable ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy !== null}
                onPress={() => void handlePlayRestore()}
                style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed || busy !== null ? 0.5 : 1 })}
              >
                <Text variant="caption" color={colors.primaryStrong}>
                  {busy === 'restore' ? 'Restoring purchase...' : 'Restore purchase'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Borderless Value Pillars (spacious Apple / Flighty rhythm) */}
      <View style={[styles.dividerSection, { borderTopColor: hairline }]}>
        {VALUE_PILLARS.map((item) => (
          <View key={item.title} style={styles.pillarRow}>
            <View style={[styles.pillarIcon, { backgroundColor: alpha(colors.primary, 0.12) }]}>
              <Ionicons name={item.icon} size={20} color={colors.primaryStrong} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.pillarTitle, { color: colors.foreground }]}>{item.title}</Text>
              <Text variant="caption" tone="muted">{item.body}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* Ultra-Clean 4-Row Local vs Plus Comparison */}
      <View style={[styles.compareWrap, { borderTopColor: hairline }]}>
        <View style={styles.compareHeader}>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground, flex: 1 }]}>PLAN COMPARISON</Text>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground, width: 52, textAlign: 'center' }]}>LOCAL</Text>
          <Text style={[styles.eyebrow, { color: colors.primaryStrong, width: 52, textAlign: 'center' }]}>PLUS</Text>
        </View>
        {COMPARE_ROWS.map((row) => (
          <View key={row.label} style={[styles.compareRow, { borderBottomColor: hairline }]}>
            <Text variant="body" style={{ flex: 1 }}>{row.label}</Text>
            <View style={{ width: 52, alignItems: 'center' }}>
              <Ionicons
                name={row.local ? 'checkmark' : 'remove'}
                size={18}
                color={row.local ? colors.income : alpha(colors.mutedForeground, 0.5)}
              />
            </View>
            <View style={{ width: 52, alignItems: 'center' }}>
              <Ionicons name="checkmark" size={18} color={colors.primaryStrong} />
            </View>
          </View>
        ))}
      </View>

      {/* Minimal Footer Links */}
      <View style={styles.footerLinks}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings/account')}
          style={({ pressed }) => [styles.footerRow, { borderBottomColor: hairline, opacity: pressed ? 0.65 : 1 }]}
        >
          <Text variant="body" style={{ flex: 1 }}>Profile &amp; sign-in</Text>
          <Text variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: 160 }}>
            {user?.name?.trim() || (isLocalMode ? 'Offline vault' : 'Setup')}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings/data-backup')}
          style={({ pressed }) => [styles.footerRow, { borderBottomColor: hairline, opacity: pressed ? 0.65 : 1 }]}
        >
          <Text variant="body" style={{ flex: 1 }}>Backups &amp; export</Text>
          <Text variant="caption" tone="muted">Always free</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>
        <Text variant="caption" tone="muted" style={styles.footnote}>
          Cancel anytime with zero lock-in. Reading and exporting your ledger never stop working. Self-hosted servers and Local Mode remain free forever.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    paddingTop: space.md,
    paddingBottom: space.lg,
    paddingHorizontal: space.sm,
    gap: space.sm,
    position: 'relative',
  },
  heroGlow: {
    position: 'absolute',
    top: -space.lg,
    left: -space.lg,
    right: -space.lg,
    height: 220,
    borderRadius: 999,
  },
  monogram: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  headline: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '700',
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  subhead: {
    textAlign: 'center',
    maxWidth: 320,
    lineHeight: 20,
  },
  priceAnchor: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 6,
  },
  priceNum: {
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '700',
    letterSpacing: -1.2,
  },
  trialMeter: {
    width: '100%',
    maxWidth: 280,
    gap: 6,
    marginTop: 6,
  },
  meterTrack: {
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 999,
  },
  meterLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ctaBlock: {
    gap: space.sm,
    paddingBottom: space.md,
  },
  ctaMeta: {
    alignItems: 'center',
    gap: 2,
  },
  dividerSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.lg,
    paddingBottom: space.sm,
    gap: space.md,
  },
  pillarRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
  },
  pillarIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  pillarTitle: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  compareWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.lg,
  },
  compareHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: space.sm,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  footerLinks: {
    paddingTop: space.md,
    paddingBottom: space.lg,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  footnote: {
    textAlign: 'center',
    paddingTop: space.md,
    lineHeight: 18,
  },
});
