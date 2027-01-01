import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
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
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useGetAccounts, useTransactionFeed } from '../src/hooks/useQueries';
import { useSafeToSpend } from '../src/hooks/useBudgets';
import { useSplitGroups } from '../src/hooks/useSplits';
import {
  buildWidgetSnapshot,
  getHomeWidgetStatus,
  hasNativeWidgetSupport,
  pinHomeWidget,
  syncHomeWidgets,
  type NativeWidgetStatus,
  type WidgetKind,
} from '../src/services/widgets';

const QUICK_ACTIONS: readonly {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  primary?: boolean;
}[] = [
  { label: 'Add Tx', icon: 'add', primary: true },
  { label: 'Split', icon: 'receipt-outline' },
  { label: 'Groups', icon: 'people-outline' },
  { label: 'Activity', icon: 'list-outline' },
];

export default function HomeWidgetsScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const { colors, dark, screenWidth, privacy, currency, locale } = useTheme();
  const compact = screenWidth < 360;

  const accounts = useGetAccounts();
  const transactions = useTransactionFeed({ limit: 200 });
  const safeToSpend = useSafeToSpend();
  const splitGroups = useSplitGroups();

  const [status, setStatus] = useState<NativeWidgetStatus>({
    balanceCount: 0,
    quickActionsCount: 0,
    pulseCount: 0,
    pinSupported: false,
  });

  const snapshot = useMemo(
    () =>
      buildWidgetSnapshot({
        accounts: accounts.data ?? [],
        transactions: transactions.data ?? [],
        safeToSpend: safeToSpend.data ?? null,
        splitGroups: splitGroups.data ?? [],
        privacy,
        currency,
        locale,
      }),
    [accounts.data, transactions.data, safeToSpend.data, splitGroups.data, privacy, currency, locale],
  );

  const refreshWidgets = useCallback(async () => {
    await syncHomeWidgets(snapshot);
    const nextStatus = await getHomeWidgetStatus();
    setStatus(nextStatus);
  }, [snapshot]);

  useEffect(() => {
    void refreshWidgets();
  }, [refreshWidgets]);

  const handlePin = async (kind: WidgetKind, label: string) => {
    await syncHomeWidgets(snapshot);
    const result = await pinHomeWidget(kind);
    if (result === 'pinned') {
      snackbar.show({ message: `Requested launcher pin for ${label}`, tone: 'income' });
      const next = await getHomeWidgetStatus();
      setStatus(next);
    } else if (result === 'unsupported') {
      snackbar.show({
        message: 'Long-press your Android home screen → Widgets → fynd.money to place this widget',
      });
    } else {
      snackbar.show({ message: 'Could not open launcher pin prompt', tone: 'expense' });
    }
  };

  const nativeReady = hasNativeWidgetSupport();
  const cardBorder = alpha(colors.foreground, dark ? 0.09 : 0.07);
  const hairline = alpha(colors.foreground, dark ? 0.08 : 0.06);
  const tileBg = colors.surfaceStrong;
  const safeTone =
    snapshot.safeToSpend.startsWith('-') || snapshot.safeSubtitle.toLowerCase().startsWith('over budget')
      ? colors.expense
      : colors.income;
  const splitsTone =
    snapshot.splitsStatus === 'Owed to you'
      ? colors.income
      : snapshot.splitsStatus === 'You owe'
        ? colors.expense
        : colors.assets;

  return (
    <Screen
      title="Home widgets"
      eyebrow="Home screen"
      info="widgets"
      right={
        <Button
          label="Sync"
          variant="ghost"
          size="sm"
          icon="refresh"
          onPress={() => {
            void refreshWidgets();
            snackbar.show({ message: 'Widget data refreshed', tone: 'income' });
          }}
        />
      }
    >
      {Platform.OS !== 'android' ? (
        <InlineBanner
          tone="info"
          title="Android home screen widgets"
          body="Native Android AppWidgets run in Android APK / EAS builds. Preview live fynd.money widget cards below."
        />
      ) : !nativeReady ? (
        <InlineBanner
          tone="warning"
          title="Rebuild native Android app to activate"
          body="Home screen widgets require the native FyndWidgetPackage (included automatically in your next EAS APK or Android prebuild)."
        />
      ) : (
        <InlineBanner
          tone="income"
          title="Live Android widgets ready"
          body="Pin any widget below or long-press your home screen → Widgets → fynd.money. Tapping actions opens the right fynd.money screen directly."
        />
      )}

      {/* 1. Net worth & cashflow (4×2) */}
      <View style={styles.section}>
        <SectionHeader
          title="Net worth & cashflow (4×2)"
          hint={status.balanceCount > 0 ? `${status.balanceCount} active on home screen` : 'Live balances + Add & Groups shortcuts'}
        />
        <View
          style={[
            styles.widgetFrame,
            {
              backgroundColor: colors.card,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.widgetHeaderRow}>
            <View style={styles.brandRow}>
              <View style={[styles.brandDot, { backgroundColor: colors.primarySolid }]} />
              <Text variant="eyebrow" tone="muted" numberOfLines={1} style={styles.widgetEyebrow}>
                FYND.MONEY · NET WORTH
              </Text>
            </View>
            <View style={styles.pillRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open shared groups"
                onPress={() => router.push('/splits')}
                style={({ pressed }) => [
                  styles.widgetPill,
                  {
                    backgroundColor: tileBg,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons name="people-outline" size={12} color={colors.foreground} />
                <Text variant="caption" weight="600" color={colors.foreground}>
                  Groups
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add transaction"
                onPress={() => router.push('/add-transaction')}
                style={({ pressed }) => [
                  styles.widgetPill,
                  {
                    backgroundColor: colors.primarySolid,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Ionicons name="add" size={13} color={colors.onPrimary} />
                <Text variant="caption" weight="600" color={colors.onPrimary}>
                  Add
                </Text>
              </Pressable>
            </View>
          </View>

          <Text
            variant="h1"
            tabular
            numberOfLines={1}
            adjustsFontSizeToFit
            style={styles.netWorthValue}
          >
            {snapshot.netWorth}
          </Text>

          <View style={[styles.metricsStrip, { backgroundColor: colors.surface, borderColor: hairline }]}>
            <View style={styles.metricCell}>
              <Text variant="caption" tone="muted" style={styles.metricLabel}>
                Cash
              </Text>
              <Text variant="label" tabular numberOfLines={1} adjustsFontSizeToFit color={colors.assets} weight="600">
                {snapshot.liquid}
              </Text>
            </View>
            <View style={[styles.metricDivider, { backgroundColor: hairline }]} />
            <View style={styles.metricCell}>
              <Text variant="caption" tone="muted" style={styles.metricLabel}>
                Month In
              </Text>
              <Text variant="label" tabular numberOfLines={1} adjustsFontSizeToFit color={colors.income} weight="600">
                {snapshot.monthIn}
              </Text>
            </View>
            <View style={[styles.metricDivider, { backgroundColor: hairline }]} />
            <View style={styles.metricCell}>
              <Text variant="caption" tone="muted" style={styles.metricLabel}>
                Month Out
              </Text>
              <Text variant="label" tabular numberOfLines={1} adjustsFontSizeToFit color={colors.expense} weight="600">
                {snapshot.monthOut}
              </Text>
            </View>
          </View>

          <Text variant="caption" tone="muted" style={styles.updatedLabel}>
            {snapshot.updatedLabel}
          </Text>
        </View>
        <Button
          label={status.pinSupported ? 'Add balance widget to home screen' : 'How to add balance widget'}
          variant="outline"
          icon="add-circle-outline"
          onPress={() => void handlePin('balance', 'Net worth & cashflow')}
        />
      </View>

      {/* 2. Quick actions bar (4×1) */}
      <View style={styles.section}>
        <SectionHeader
          title="Quick actions bar (4×1)"
          hint={status.quickActionsCount > 0 ? `${status.quickActionsCount} active` : '1-tap Add Tx, Split bill, Groups & Activity'}
        />
        <View
          style={[
            styles.widgetFrame,
            styles.qaFrame,
            {
              backgroundColor: colors.card,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.qaRow}>
            {QUICK_ACTIONS.map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                onPress={() => {
                  if (action.label === 'Add Tx') router.push('/add-transaction');
                  else if (action.label === 'Split') router.push('/splits?quickAdd=1');
                  else if (action.label === 'Groups') router.push('/splits');
                  else router.push('/transactions');
                }}
                style={({ pressed }) => [
                  styles.qaTile,
                  {
                    backgroundColor: action.primary ? colors.primarySolid : tileBg,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={action.icon}
                  size={16}
                  color={action.primary ? colors.onPrimary : colors.foreground}
                />
                <Text
                  variant="caption"
                  weight="600"
                  numberOfLines={1}
                  color={action.primary ? colors.onPrimary : colors.foreground}
                  style={styles.qaLabel}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Button
          label={status.pinSupported ? 'Add quick actions widget' : 'How to add quick actions widget'}
          variant="outline"
          icon="flash-outline"
          onPress={() => void handlePin('quickActions', 'Quick actions')}
        />
      </View>

      {/* 3. Safe to spend & shared groups (2×2) */}
      <View style={styles.section}>
        <SectionHeader
          title="Safe to spend & shared groups (2×2)"
          hint={status.pulseCount > 0 ? `${status.pulseCount} active` : 'Daily budget pulse and split balance'}
        />
        <View
          style={[
            styles.pulseStage,
            compact ? styles.pulseStageCompact : null,
            {
              backgroundColor: colors.surface,
              borderColor: hairline,
            },
          ]}
        >
          <View
            style={[
              styles.pulseWidget,
              compact ? { width: '100%' } : null,
              {
                backgroundColor: colors.card,
                borderColor: cardBorder,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Plan and safe to spend"
              onPress={() => router.push('/(tabs)/plan')}
              style={({ pressed }) => [
                styles.pulseTile,
                {
                  backgroundColor: colors.surface,
                  borderColor: hairline,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <View style={styles.pulseLabelRow}>
                <View style={[styles.statusDot, { backgroundColor: safeTone }]} />
                <Text variant="eyebrow" tone="muted" numberOfLines={1} style={styles.pulseEyebrow}>
                  SAFE TO SPEND
                </Text>
              </View>
              <Text variant="h2" tabular numberOfLines={1} adjustsFontSizeToFit color={safeTone}>
                {snapshot.safeToSpend}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {snapshot.safeSubtitle}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open shared groups"
              onPress={() => router.push('/splits')}
              style={({ pressed }) => [
                styles.pulseTile,
                {
                  backgroundColor: colors.surface,
                  borderColor: hairline,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <View style={styles.pulseLabelRow}>
                <View style={[styles.statusDot, { backgroundColor: splitsTone }]} />
                <Text variant="eyebrow" tone="muted" numberOfLines={1} style={styles.pulseEyebrow}>
                  SHARED GROUPS
                </Text>
              </View>
              <Text variant="h2" tabular numberOfLines={1} adjustsFontSizeToFit color={splitsTone}>
                {snapshot.splitsNet}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {snapshot.splitsStatus}
              </Text>
            </Pressable>
          </View>

          {!compact ? (
            <View style={styles.pulseMeta}>
              <Text variant="title">Compact 2×2 glance</Text>
              <Text variant="caption" tone="muted" style={{ lineHeight: 18 }}>
                Top tile opens your budget pulse in Plan. Bottom tile opens Shared Groups to settle up fast.
              </Text>
              <View style={styles.metaChips}>
                <Chip label="Auto-synced" compact icon="sync-outline" />
                <Chip label="Theme matched" compact icon="contrast-outline" />
              </View>
            </View>
          ) : null}
        </View>
        <Button
          label={status.pinSupported ? 'Add pulse & splits widget' : 'How to add pulse widget'}
          variant="outline"
          icon="people-outline"
          onPress={() => void handlePin('pulse', 'Safe to spend & groups')}
        />
      </View>

      <Card padding={space.md} style={{ gap: space.xs }}>
        <Text variant="label">Adding widgets manually on Android</Text>
        <Text variant="caption" tone="muted" style={{ lineHeight: 19 }}>
          1. Touch and hold any empty spot on your home screen.{'\n'}
          2. Tap Widgets and scroll to fynd.money.{'\n'}
          3. Drag Net Worth (4×2), Quick Actions (4×1), or Safe to Spend &amp; Groups (2×2) onto your home screen.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs }}>
          <Chip label="Privacy mode aware" compact icon="eye-off-outline" />
          <Chip label="Deep-links enabled" compact icon="open-outline" />
          <Chip label="Light & dark native" compact icon="contrast-outline" />
        </View>
      </Card>

      <Button
        label="Customize app tabs & screens"
        variant="ghost"
        icon="options-outline"
        onPress={() => router.push('/customize-navigation')}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: space.sm,
  },
  widgetFrame: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg,
    gap: space.md,
  },
  widgetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  brandDot: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
  },
  widgetEyebrow: {
    fontSize: 10.5,
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  widgetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  netWorthValue: {
    marginTop: -2,
  },
  metricsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: space.sm,
  },
  metricCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 6,
    gap: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginVertical: 2,
  },
  metricLabel: {
    fontSize: 11,
  },
  updatedLabel: {
    fontSize: 11,
    opacity: 0.85,
  },
  qaFrame: {
    padding: space.md,
  },
  qaRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  qaTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qaLabel: {
    fontSize: 11,
  },
  pulseStage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
  },
  pulseStageCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  pulseWidget: {
    width: 196,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  pulseTile: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 2,
  },
  pulseLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: radius.pill,
  },
  pulseEyebrow: {
    fontSize: 9.5,
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  pulseMeta: {
    flex: 1,
    minWidth: 0,
    gap: space.xs,
  },
  metaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: space.xs,
  },
});
