import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  AccordionSection,
  Button,
  Screen,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useGetAccounts, useGetUser } from '../../src/hooks/useQueries';
import { useBillingStatus, useCancelWebSubscription } from '../../src/hooks/useBilling';
import { openLegalPage } from '../../src/lib/docsUrl';
import {
  fetchPlaySubscriptionDisplay,
  isPlayBillingAvailable,
  openGooglePlaySubscriptions,
  restoreGooglePlayPurchases,
  subscribeWithGooglePlay,
  type PlayOfferDisplay,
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
    title: 'Connect your AI tools via MCP',
    body: 'Wire Claude, ChatGPT, or agents directly to your double-entry ledger.',
  },
  {
    icon: 'sparkles-outline',
    title: 'Log expenses & receipts by chat',
    body: 'Record transactions with your AI Agent, scan receipts, and auto-draft entries.',
  },
  {
    icon: 'cloud-done-outline',
    title: 'Sync Android, web & shared goals',
    body: 'Encrypted cloud sync, partner goals, splits, and 24x7 scheduled automations.',
  },
];

const COMPARE_ROWS: readonly { label: string; local: boolean }[] = [
  { label: 'MCP connectivity', local: false },
  { label: 'AI Agent recording & receipts', local: false },
  { label: 'Real-time cloud sync & backups', local: false },
  { label: 'Shared goals & group splits', local: false },
  { label: '24x7 cloud schedules & email alerts', local: false },
  { label: 'Private ledger, JSON export & local rules', local: true },
];

type FaqKey = 'charge' | 'cancel' | 'free';

export default function BillingSettingsScreen() {
  const router = useRouter();
  const { colors, dark: isDark } = useTheme();
  const { isLocalMode } = useAuth();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: accounts } = useGetAccounts();
  const {
    data: billing,
    isLoading: billingLoading,
    refetch: refetchBilling,
    isRefetching: billingRefreshing,
  } = useBillingStatus(!isLocalMode);
  const cancelWebSub = useCancelWebSubscription();

  const [busy, setBusy] = useState<'subscribe' | 'restore' | 'manage' | 'cancel' | null>(null);
  const [playOffer, setPlayOffer] = useState<PlayOfferDisplay | null>(null);
  const [playOfferError, setPlayOfferError] = useState<string | null>(null);
  const [loadingPlayOffer, setLoadingPlayOffer] = useState(false);
  const [openFaq, setOpenFaq] = useState<FaqKey | null>(null);

  const playAvailable = isPlayBillingAvailable();

  const loadPlayOffer = useCallback(async () => {
    if (!playAvailable || isLocalMode) return;
    setLoadingPlayOffer(true);
    setPlayOfferError(null);
    try {
      const res = await fetchPlaySubscriptionDisplay();
      if (res.ok && res.display) {
        setPlayOffer(res.display);
      } else if (res.available && !res.ok) {
        setPlayOfferError(res.error ?? 'Could not load Google Play pricing.');
      }
    } finally {
      setLoadingPlayOffer(false);
    }
  }, [playAvailable, isLocalMode]);

  useEffect(() => {
    void loadPlayOffer();
  }, [loadPlayOffer]);

  const priceInr = billing?.priceInr ?? 89;
  const periodLabel = playOffer?.periodLabel ?? 'month';
  const displayPrice = playOffer?.formattedPrice ?? `₹${priceInr}`;
  const trialDays = billing?.trialDays ?? 30;
  const trialDaysLeft = billing?.trialDaysLeft ?? 0;
  const trialPct =
    trialDays > 0
      ? Math.max(6, Math.min(100, Math.round(((trialDays - trialDaysLeft) / trialDays) * 100)))
      : 0;
  const trialEndLabel = formatShortDate(billing?.trialEndsAt);
  const periodEndLabel = formatShortDate(billing?.currentPeriodEnd);

  const activeAccountCount = Array.isArray(accounts) ? accounts.length : 0;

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
          ? `${trialDaysLeft} ${trialDaysLeft === 1 ? 'day' : 'days'} left in trial`
          : isExempt
            ? 'Exempt access'
            : isPastDue
              ? 'Payment pending'
              : 'Trial ended · Read-only';

  const headline = isLocalMode
    ? 'Keep every ledger in sync'
    : !isHostedPaidMode
      ? 'Everything unlocked, free'
      : isActive
        ? 'Your fynd Plus is active'
        : isExempt
          ? 'Full exempt access'
          : isExpired
            ? 'Unlock writes & cloud sync'
            : isPastDue
              ? 'Keep your sync running'
              : 'Automate money on every device';

  const subhead = isLocalMode
    ? activeAccountCount > 0
      ? `Your ${activeAccountCount} local ${activeAccountCount === 1 ? 'account stays' : 'accounts stay'} free forever. Sign in anytime to start a ${trialDays}-day cloud trial with MCP & AI.`
      : `Local Mode stays free forever. Sign in anytime to start a ${trialDays}-day cloud trial with MCP & AI.`
    : !isHostedPaidMode
      ? 'Self-hosted servers have no billing, trial, or subscription limits.'
      : isActive
        ? `Full cloud sync, MCP, and AI Agent access${periodEndLabel ? ` through ${periodEndLabel}` : ''}.`
        : isExempt
          ? 'This account has full exempt access to all fynd Plus features.'
          : isPastDue
            ? 'Your latest renewal payment is pending. Update your payment method to resume editing.'
            : isExpired
              ? activeAccountCount > 0
                ? `Your ${activeAccountCount} ${activeAccountCount === 1 ? 'account stays' : 'accounts stay'} readable with free exports. Subscribe to resume writes, sync, MCP, and AI.`
                : 'Reading and exports stay open forever. Subscribe to resume writes, sync, MCP, and AI.'
              : activeAccountCount > 0
                ? `Keep your ${activeAccountCount} ${activeAccountCount === 1 ? 'account' : 'accounts'} synced with AI & MCP unlocked.`
                : 'Every cloud sync, AI Agent, and MCP feature is unlocked during your free trial.';

  const ctaLabel = !playAvailable
    ? 'Available on Play Store build'
    : isExpired
      ? `Renew fynd Plus · ${displayPrice}/${periodLabel}`
      : isPastDue
        ? `Update payment · ${displayPrice}/${periodLabel}`
        : `Subscribe · ${displayPrice}/${periodLabel}`;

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
        snackbar.show({ message: 'Open Google Play Store → Payments & subscriptions → Subscriptions.' });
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
  const toggleFaq = (key: FaqKey) => setOpenFaq((prev) => (prev === key ? null : key));

  return (
    <Screen
      title="fynd Plus"
      subtitle={billingLoading && !isLocalMode ? 'Checking plan...' : statusLabel}
      refreshing={userRefreshing || billingRefreshing || loadingPlayOffer}
      onRefresh={() => {
        if (!isLocalMode) {
          void Promise.all([refetchUser(), refetchBilling(), loadPlayOffer()]);
        }
      }}
    >
      {/* 1. Editorial Hero */}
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
          {headline}
        </Text>

        <Text variant="body" tone="muted" style={styles.subhead}>
          {subhead}
        </Text>

        {isTrial ? (
          <View style={styles.trialMeter}>
            <View style={[styles.meterTrack, { backgroundColor: alpha(colors.foreground, 0.1) }]}>
              <View style={[styles.meterFill, { width: `${trialPct}%`, backgroundColor: colors.primaryStrong }]} />
            </View>
            <View style={styles.meterLabels}>
              <Text variant="caption" tone="muted">{trialDays - trialDaysLeft}d used</Text>
              <Text variant="caption" color={colors.primaryStrong}>
                {trialDaysLeft}d left{trialEndLabel ? ` · ends ${trialEndLabel}` : ''}
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* 2. Three Crisp Benefits */}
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

      {/* 3. Single Clear Offer Card + Readable Charge Line + CTA */}
      {isHostedPaidMode && !isExempt ? (
        <View style={styles.offerSection}>
          <View
            style={[
              styles.offerCard,
              {
                backgroundColor: colors.card,
                borderColor: alpha(colors.primary, isActive ? 0.3 : 0.45),
              },
            ]}
          >
            <View style={styles.offerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.eyebrow, { color: colors.primaryStrong }]}>
                  {isActive ? 'CURRENT PLAN' : 'FYND PLUS · MONTHLY'}
                </Text>
                <Text style={[styles.offerTitle, { color: colors.foreground }]}>
                  Cloud, MCP &amp; AI Agent
                </Text>
              </View>
              <View style={styles.priceBlock}>
                <Text style={[styles.priceNum, { color: colors.foreground }]}>{displayPrice}</Text>
                <Text variant="caption" tone="muted">/ {periodLabel}</Text>
              </View>
            </View>

            {playOfferError ? (
              <View
                style={[
                  styles.retryBanner,
                  {
                    backgroundColor: alpha(colors.expense, 0.08),
                    borderColor: alpha(colors.expense, 0.25),
                  },
                ]}
              >
                <Text variant="caption" style={{ color: colors.foreground, flex: 1 }}>
                  {playOfferError} Showing server price ({displayPrice}/{periodLabel}).
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void loadPlayOffer()}
                  disabled={loadingPlayOffer}
                  style={({ pressed }) => ({ opacity: pressed || loadingPlayOffer ? 0.5 : 1, paddingVertical: 4 })}
                >
                  <Text variant="caption" color={colors.primaryStrong} style={{ fontWeight: '600' }}>
                    {loadingPlayOffer ? 'Retrying...' : 'Retry'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* Trial Timeline (truthful — no double Play trial implied) */}
            {isTrial ? (
              <View style={[styles.timeline, { borderTopColor: hairline }]}>
                <View style={styles.timelineRow}>
                  <View style={[styles.timelineDot, { backgroundColor: colors.income }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.timelineTitle, { color: colors.foreground }]}>Today · Free trial active</Text>
                    <Text variant="caption" tone="muted">No card on file. All Plus features unlocked.</Text>
                  </View>
                </View>
                <View style={styles.timelineRow}>
                  <View style={[styles.timelineDot, { backgroundColor: colors.primaryStrong }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.timelineTitle, { color: colors.foreground }]}>
                      {trialEndLabel ?? `In ${trialDaysLeft} days`} · Trial ends
                    </Text>
                    <Text variant="caption" tone="muted">
                      Reading and exports stay free if you do not subscribe.
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            {/* Readable Charge / Auto-Renew Disclosure (never muted tiny text) */}
            <View style={[styles.chargeLineBox, { borderTopColor: hairline }]}>
              <Text style={[styles.chargeLine, { color: colors.foreground }]}>
                {isActive
                  ? `Auto-renews at ${displayPrice}/${periodLabel} via ${providerLabel(billing?.provider)}${periodEndLabel ? ` on ${periodEndLabel}` : ''}. Cancel anytime.`
                  : isTrial
                    ? `Subscribing now charges ${displayPrice} today and renews monthly via Google Play. Wait until ${trialEndLabel ?? 'trial end'} to use your full free trial.`
                    : `Charge today: ${displayPrice}. Auto-renews every ${periodLabel} via Google Play until canceled.`}
              </Text>
            </View>
          </View>

          <View style={styles.ctaBlock}>
            {!isActive ? (
              <Button
                label={ctaLabel}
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

            {/* Restore, Terms & Privacy right beside the sign-up action */}
            <View style={styles.legalLinksRow}>
              {playAvailable ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy !== null}
                    onPress={() => void handlePlayRestore()}
                    style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed || busy !== null ? 0.5 : 1 })}
                  >
                    <Text variant="caption" color={colors.primaryStrong} style={{ fontWeight: '600' }}>
                      {busy === 'restore' ? 'Restoring...' : 'Restore purchase'}
                    </Text>
                  </Pressable>
                  <Text variant="caption" tone="muted">·</Text>
                </>
              ) : null}
              <Pressable
                accessibilityRole="link"
                onPress={() => void openLegalPage('terms')}
                style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed ? 0.55 : 1 })}
              >
                <Text variant="caption" tone="muted">Terms</Text>
              </Pressable>
              <Text variant="caption" tone="muted">·</Text>
              <Pressable
                accessibilityRole="link"
                onPress={() => void openLegalPage('privacy')}
                style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed ? 0.55 : 1 })}
              >
                <Text variant="caption" tone="muted">Privacy</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : isLocalMode ? (
        <View style={styles.ctaBlock}>
          <Button
            label={`Sign in for ${trialDays}-day free trial`}
            size="lg"
            fullWidth
            icon="arrow-forward"
            onPress={() => router.push('/settings/account')}
          />
          <View style={styles.legalLinksRow}>
            <Text variant="caption" tone="muted">No card required</Text>
            <Text variant="caption" tone="muted">·</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => void openLegalPage('terms')}
              style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed ? 0.55 : 1 })}
            >
              <Text variant="caption" tone="muted">Terms</Text>
            </Pressable>
            <Text variant="caption" tone="muted">·</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => void openLegalPage('privacy')}
              style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed ? 0.55 : 1 })}
            >
              <Text variant="caption" tone="muted">Privacy</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* 4. Aligned 6-Row Local vs Plus Comparison */}
      <View style={[styles.compareWrap, { borderTopColor: hairline }]}>
        <View style={styles.compareHeader}>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground, flex: 1 }]}>PLAN COMPARISON</Text>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground, width: 52, textAlign: 'center' }]}>LOCAL</Text>
          <Text style={[styles.eyebrow, { color: colors.primaryStrong, width: 52, textAlign: 'center' }]}>PLUS</Text>
        </View>
        {COMPARE_ROWS.map((row) => (
          <View key={row.label} style={[styles.compareRow, { borderBottomColor: hairline }]}>
            <Text variant="body" style={{ flex: 1, paddingRight: space.sm }}>{row.label}</Text>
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

      {/* 5. Reassurance FAQ */}
      <View style={styles.faqWrap}>
        <Text style={[styles.eyebrow, { color: colors.mutedForeground, marginBottom: space.xs }]}>
          COMMON QUESTIONS
        </Text>
        <AccordionSection
          title="When will I be charged?"
          expanded={openFaq === 'charge'}
          onToggle={() => toggleFaq('charge')}
        >
          <Text variant="caption" tone="muted" style={styles.faqBody}>
            Your initial {trialDays}-day cloud trial requires no card and never auto-charges. If you subscribe via Google Play or Razorpay, billing starts immediately and renews monthly at {displayPrice}/{periodLabel} until canceled.
          </Text>
        </AccordionSection>
        <AccordionSection
          title="What happens if I cancel or my trial ends?"
          expanded={openFaq === 'cancel'}
          onToggle={() => toggleFaq('cancel')}
        >
          <Text variant="caption" tone="muted" style={styles.faqBody}>
            Auto-renewal stops at the end of your current cycle. You never lose access to your data — reading and exporting your ledger stay open even if Plus expires.
          </Text>
        </AccordionSection>
        <AccordionSection
          title="What stays free forever?"
          expanded={openFaq === 'free'}
          onToggle={() => toggleFaq('free')}
        >
          <Text variant="caption" tone="muted" style={styles.faqBody}>
            On-device Local Mode on Android (including private ledger, JSON export, and local FinScript automations) and self-hosted fynd.money servers remain completely free with no subscription required.
          </Text>
        </AccordionSection>
      </View>

      {/* 6. Minimal Footer Links */}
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
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    paddingTop: space.md,
    paddingBottom: space.md,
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
    fontSize: 27,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.6,
    textAlign: 'center',
    maxWidth: 320,
  },
  subhead: {
    textAlign: 'center',
    maxWidth: 330,
    lineHeight: 20,
  },
  trialMeter: {
    width: '100%',
    maxWidth: 300,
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
  dividerSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.lg,
    paddingBottom: space.md,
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
  offerSection: {
    gap: space.md,
    paddingBottom: space.md,
  },
  offerCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.md,
  },
  offerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  offerTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  priceBlock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  priceNum: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  retryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  timeline: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    gap: space.sm,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    marginTop: 6,
  },
  timelineTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  chargeLineBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
  chargeLine: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  ctaBlock: {
    gap: space.xs,
    paddingBottom: space.xs,
  },
  legalLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: space.sm,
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
  faqWrap: {
    paddingTop: space.lg,
    gap: space.xs,
  },
  faqBody: {
    lineHeight: 19,
    paddingBottom: space.xs,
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
});
