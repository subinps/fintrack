import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  InlineBanner,
  Screen,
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
  if (!provider) return 'None';
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'RAZORPAY') return 'Razorpay';
  return provider;
}

const FEATURES: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  local: boolean;
  featured?: boolean;
}[] = [
  {
    icon: 'git-network-outline',
    title: 'MCP connectivity',
    subtitle: 'Connect Claude, ChatGPT & 24x7 agents',
    local: false,
    featured: true,
  },
  {
    icon: 'sparkles-outline',
    title: 'Record with AI Agent',
    subtitle: 'Log via chat, scan receipts & auto-draft',
    local: false,
    featured: true,
  },
  {
    icon: 'cloud-done-outline',
    title: 'Real-time cloud sync',
    subtitle: 'Android & web stay live in sync',
    local: false,
  },
  {
    icon: 'people-outline',
    title: 'Shared goals & splits',
    subtitle: 'Partner targets & group settlements',
    local: false,
  },
  {
    icon: 'flash-outline',
    title: '24x7 automations',
    subtitle: 'Scheduled rules, reminders & digests',
    local: false,
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Private double-entry ledger',
    subtitle: 'Budgets, reports & SQLCipher vault',
    local: true,
  },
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

  const [detailTab, setDetailTab] = useState<'included' | 'compare'>('included');
  const [busy, setBusy] = useState<'subscribe' | 'restore' | 'manage' | 'cancel' | null>(null);
  const playAvailable = isPlayBillingAvailable();

  const priceInr = billing?.priceInr ?? 89;
  const trialDays = billing?.trialDays ?? 30;
  const trialDaysLeft = billing?.trialDaysLeft ?? 0;
  const trialProgress = trialDays > 0 ? Math.max(0.06, Math.min(1, (trialDays - trialDaysLeft) / trialDays)) : 0;
  const trialEndLabel = formatShortDate(billing?.trialEndsAt);
  const periodEndLabel = formatShortDate(billing?.currentPeriodEnd);

  const isHostedPaidMode = !isLocalMode && Boolean(billing?.billingEnabled);
  const isActive = billing?.status === 'ACTIVE';
  const isTrial = billing?.status === 'TRIAL';
  const isPastDue = billing?.status === 'PAST_DUE';
  const isExpired = billing?.status === 'EXPIRED';
  const isExempt = billing?.status === 'EXEMPT';

  const passStatusColor =
    isExpired || isPastDue
      ? colors.expense
      : isTrial
        ? colors.primaryStrong
        : colors.income;

  const passTitle = isLocalMode
    ? 'Local Mode'
    : !billing || !billing.billingEnabled
      ? 'Self-hosted'
      : isActive
        ? 'fynd Plus'
        : isTrial
          ? 'fynd Plus Trial'
          : isExempt
            ? 'fynd Plus'
            : isPastDue
              ? 'Payment Pending'
              : 'Read-only Mode';

  const passPill = isLocalMode || !billing?.billingEnabled
    ? 'Free forever'
    : isActive
      ? 'Active'
      : isTrial
        ? `${trialDaysLeft}d left`
        : isExempt
          ? 'Exempt'
          : isPastDue
            ? 'Action needed'
            : 'Expired';

  const profileRows = isLocalMode
    ? [
        {
          id: 'name',
          label: 'Display name',
          value: user?.name?.trim() || 'Add name',
          done: Boolean(user?.name?.trim()),
          route: '/settings/account' as const,
        },
        {
          id: 'backup',
          label: 'Vault backups',
          value: 'Export JSON',
          done: true,
          route: '/settings/data-backup' as const,
        },
      ]
    : [
        {
          id: 'name',
          label: 'Profile',
          value: user?.name?.trim() || 'Set name',
          done: Boolean(user?.name?.trim()),
          route: '/settings/account' as const,
        },
        {
          id: 'tz',
          label: 'Timezone',
          value: user?.timezone?.trim() || 'Set timezone',
          done: Boolean(user?.timezone?.trim()),
          route: '/settings/account' as const,
        },
        {
          id: 'sec',
          label: 'Sign-in & devices',
          value: user?.googleConnected ? 'Google linked' : 'Password',
          done: true,
          route: '/settings/account' as const,
        },
      ];
  const readyCount = profileRows.filter((r) => r.done).length;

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
      'Cancel subscription?',
      'Auto-renewal stops at the end of this billing period. Viewing, export, and Local Mode remain open.',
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

  return (
    <Screen
      title="Plan & Billing"
      subtitle="Membership, MCP & AI access, cancellation"
      refreshing={userRefreshing || billingRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void Promise.all([refetchUser(), refetchBilling()]);
      }}
    >
      {/* Signature Membership Pass Hero */}
      <View
        style={[
          styles.pass,
          {
            backgroundColor: isDark ? '#101218' : colors.card,
            borderColor: alpha(passStatusColor, isDark ? 0.34 : 0.28),
          },
        ]}
      >
        <LinearGradient
          colors={
            isDark
              ? [alpha(colors.primary, 0.24), alpha(colors.primary, 0.04), 'transparent']
              : [alpha(colors.primary, 0.14), alpha(colors.primary, 0.02), 'transparent']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.passHeader}>
          <View style={styles.brandRow}>
            <View style={[styles.brandDot, { backgroundColor: passStatusColor }]} />
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>
              {billingLoading && !isLocalMode ? 'CHECKING PLAN' : 'FYND MEMBERSHIP'}
            </Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: alpha(passStatusColor, 0.15) }]}>
            <Text style={[styles.statusPillText, { color: passStatusColor }]}>{passPill}</Text>
          </View>
        </View>

        <View style={{ gap: 2 }}>
          <Text style={[styles.passTitle, { color: colors.foreground }]}>{passTitle}</Text>
          <View style={styles.priceLine}>
            <Text style={[styles.bigFigure, { color: colors.foreground }]}>
              {isLocalMode || !isHostedPaidMode || isExempt
                ? '₹0'
                : isTrial
                  ? `${trialDaysLeft} days`
                  : `₹${priceInr}`}
            </Text>
            <Text variant="caption" tone="muted">
              {isLocalMode || !isHostedPaidMode || isExempt
                ? 'free forever'
                : isTrial
                  ? `remaining of ${trialDays}-day trial`
                  : 'per month · cancel anytime'}
            </Text>
          </View>
        </View>

        {isTrial ? (
          <View style={{ gap: 6 }}>
            <View style={[styles.progressTrack, { backgroundColor: alpha(colors.foreground, 0.1) }]}>
              <View
                style={[
                  styles.progressBar,
                  {
                    width: `${Math.round(trialProgress * 100)}%`,
                    backgroundColor: colors.primaryStrong,
                  },
                ]}
              />
            </View>
            <Text variant="caption" tone="muted">
              Trial ends {trialEndLabel ?? `in ${trialDaysLeft} days`}. Continues at ₹{priceInr}/mo if you subscribe.
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="muted">
            {isLocalMode
              ? 'Stored privately on this phone with SQLCipher. Upgrade anytime for cloud sync, MCP & AI Agent recording.'
              : !isHostedPaidMode
                ? 'Self-hosted server with zero paywall, trial, or billing data.'
                : isActive
                  ? `Renews automatically via ${providerLabel(billing?.provider)}${periodEndLabel ? ` on ${periodEndLabel}` : ''}.`
                  : isExempt
                    ? 'Exempt account with full fynd Plus access.'
                    : isPastDue
                      ? 'Latest renewal is pending. Update your payment method to restore write access.'
                      : 'Read & JSON/CSV export remain open. Subscribe to unlock writes, sync, MCP & AI.'}
          </Text>
        )}

        {isHostedPaidMode && !isExempt ? (
          <View style={[styles.metaStrip, { borderTopColor: alpha(colors.border, 0.7) }]}>
            <View style={styles.metaCol}>
              <Text variant="caption" tone="muted">Rate</Text>
              <Text variant="label">₹{priceInr}/mo</Text>
            </View>
            <View style={[styles.metaDivider, { backgroundColor: alpha(colors.border, 0.7) }]} />
            <View style={styles.metaCol}>
              <Text variant="caption" tone="muted">Via</Text>
              <Text variant="label" numberOfLines={1}>{providerLabel(billing?.provider)}</Text>
            </View>
            <View style={[styles.metaDivider, { backgroundColor: alpha(colors.border, 0.7) }]} />
            <View style={styles.metaCol}>
              <Text variant="caption" tone="muted">{isTrial ? 'Trial ends' : 'Renews'}</Text>
              <Text variant="label" numberOfLines={1}>
                {isTrial ? (trialEndLabel ?? `${trialDaysLeft}d`) : (periodEndLabel ?? 'Paused')}
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Focused Action Zone */}
      {isHostedPaidMode && !isExempt ? (
        <View style={{ gap: space.sm }}>
          {!isActive ? (
            <Button
              label={`Subscribe with Google Play · ₹${priceInr}/mo`}
              size="lg"
              fullWidth
              icon="sparkles"
              loading={busy === 'subscribe'}
              disabled={busy !== null || !playAvailable}
              onPress={() => void handlePlaySubscribe()}
            />
          ) : billing?.provider === 'GOOGLE_PLAY' ? (
            <Button
              label="Manage or cancel in Google Play"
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
              icon="close-circle-outline"
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onPress={handleCancelWebSubscription}
            />
          ) : null}

          {!isActive && !playAvailable ? (
            <InlineBanner
              tone="info"
              icon="information-circle-outline"
              title="Play Store build required"
              body="Google Play Billing runs in the installed Play Store Android release."
            />
          ) : null}

          <View style={styles.secondaryActionRow}>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null || !playAvailable}
              onPress={() => void handlePlayRestore()}
              style={({ pressed }) => [styles.textAction, { opacity: busy !== null || !playAvailable ? 0.45 : pressed ? 0.65 : 1 }]}
            >
              <Ionicons name="refresh-outline" size={15} color={colors.mutedForeground} />
              <Text variant="caption" tone="muted">
                {busy === 'restore' ? 'Restoring...' : 'Restore Google Play purchases'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Segmented Feature Explorer */}
      <View style={{ gap: space.sm }}>
        <View style={[styles.segmented, { backgroundColor: alpha(colors.foreground, 0.06), borderColor: colors.border }]}>
          {(['included', 'compare'] as const).map((tab) => {
            const selected = detailTab === tab;
            return (
              <Pressable
                key={tab}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setDetailTab(tab)}
                style={[
                  styles.segmentBtn,
                  selected ? { backgroundColor: colors.card, borderColor: colors.border } : null,
                ]}
              >
                <Text
                  variant="label"
                  color={selected ? colors.foreground : colors.mutedForeground}
                >
                  {tab === 'included' ? "What's in Plus" : 'Local vs Plus'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Card padding={0} style={{ overflow: 'hidden' }}>
          {detailTab === 'included' ? (
            FEATURES.filter((f) => !f.local).map((item, idx, arr) => (
              <View
                key={item.title}
                style={[
                  styles.featureRow,
                  idx < arr.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                ]}
              >
                <View
                  style={[
                    styles.iconTile,
                    { backgroundColor: item.featured ? alpha(colors.primary, 0.16) : alpha(colors.foreground, 0.06) },
                  ]}
                >
                  <Ionicons
                    name={item.icon}
                    size={17}
                    color={item.featured ? colors.primaryStrong : colors.mutedForeground}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text variant="label" numberOfLines={1}>{item.title}</Text>
                    {item.featured ? (
                      <View style={[styles.keyBadge, { backgroundColor: alpha(colors.primary, 0.14) }]}>
                        <Text style={[styles.keyBadgeText, { color: colors.primaryStrong }]}>KEY</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text variant="caption" tone="muted" numberOfLines={1}>{item.subtitle}</Text>
                </View>
              </View>
            ))
          ) : (
            <>
              <View style={[styles.compareHead, { borderBottomColor: colors.border }]}>
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>CAPABILITY</Text>
                <Text variant="caption" tone="muted" style={{ width: 48, textAlign: 'center' }}>LOCAL</Text>
                <Text variant="caption" color={colors.primaryStrong} style={{ width: 48, textAlign: 'center', fontWeight: '700' }}>PLUS</Text>
              </View>
              {FEATURES.map((item, idx) => (
                <View
                  key={item.title}
                  style={[
                    styles.featureRow,
                    idx < FEATURES.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text variant="label" numberOfLines={1}>{item.title}</Text>
                  </View>
                  <View style={{ width: 48, alignItems: 'center' }}>
                    <Ionicons
                      name={item.local ? 'checkmark' : 'remove'}
                      size={17}
                      color={item.local ? colors.income : colors.mutedForeground}
                    />
                  </View>
                  <View style={{ width: 48, alignItems: 'center' }}>
                    <Ionicons name="checkmark" size={17} color={colors.primaryStrong} />
                  </View>
                </View>
              ))}
            </>
          )}
        </Card>
      </View>

      {/* Grouped Account & Profile Rows */}
      <View style={{ gap: space.xs }}>
        <View style={styles.sectionLabelRow}>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>ACCOUNT SETUP</Text>
          <Text variant="caption" tone="muted">{readyCount}/{profileRows.length} ready</Text>
        </View>
        <Card padding={0} style={{ overflow: 'hidden' }}>
          {profileRows.map((row, idx) => (
            <Pressable
              key={row.id}
              accessibilityRole="button"
              onPress={() => router.push(row.route)}
              style={({ pressed }) => [
                styles.groupedRow,
                idx < profileRows.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                { opacity: pressed ? 0.68 : 1 },
              ]}
            >
              <Text variant="body" style={{ flex: 1 }}>{row.label}</Text>
              <Text variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: 150 }}>
                {row.value}
              </Text>
              <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
            </Pressable>
          ))}
        </Card>
      </View>

      {/* Quiet Guarantees Footer */}
      <View style={styles.guarantees}>
        {[
          'Cancel anytime at cycle end with no lock-in.',
          'Reading & JSON/CSV export remain open even after expiry.',
          'Local Mode on Android and self-hosted servers stay free forever.',
        ].map((line) => (
          <View key={line} style={styles.guaranteeLine}>
            <Ionicons name="checkmark-circle-outline" size={14} color={colors.mutedForeground} />
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>{line}</Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pass: {
    borderRadius: 22,
    borderWidth: 1,
    padding: space.lg,
    gap: space.md,
    overflow: 'hidden',
  },
  passHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 1.1,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  passTitle: {
    fontSize: 19,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  priceLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 2,
  },
  bigFigure: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metaCol: {
    flex: 1,
    gap: 2,
  },
  metaDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    marginHorizontal: space.sm,
  },
  secondaryActionRow: {
    alignItems: 'center',
    paddingVertical: 2,
  },
  textAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 12,
  },
  compareHead: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconTile: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  keyBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  groupedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 13,
  },
  guarantees: {
    gap: 7,
    paddingHorizontal: 4,
    paddingBottom: space.sm,
  },
  guaranteeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
});
