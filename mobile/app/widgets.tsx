import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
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
import { radius, space } from '../src/design-system/tokens';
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

export default function HomeWidgetsScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const { colors, privacy, currency, locale } = useTheme();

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

      {/* 1. Balance & Cashflow Widget */}
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Net worth & cashflow (4×2)"
          hint={status.balanceCount > 0 ? `${status.balanceCount} active on home screen` : 'Live balances + Add & Groups shortcuts'}
        />
        <View style={[styles.widgetFrame, { backgroundColor: '#111622', borderColor: '#242E42' }]}>
          <View style={styles.widgetHeaderRow}>
            <Text style={styles.widgetEyebrow}>fynd.money · NET WORTH</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={[styles.widgetPill, { backgroundColor: '#1A2233', borderColor: '#2B3750', borderWidth: 1 }]}>
                <Text style={styles.widgetPillText}>Groups</Text>
              </View>
              <View style={[styles.widgetPill, { backgroundColor: '#B04A1C' }]}>
                <Text style={[styles.widgetPillText, { color: '#FFFFFF' }]}>+ Add</Text>
              </View>
            </View>
          </View>
          <Text style={styles.widgetBigValue}>{snapshot.netWorth}</Text>
          <View style={[styles.widgetMetricsBox, { backgroundColor: '#1A2233', borderColor: '#2B3750' }]}>
            <View style={styles.widgetMetric}>
              <Text style={styles.widgetMetricLabel}>Cash</Text>
              <Text style={[styles.widgetMetricValue, { color: '#34D399' }]}>{snapshot.liquid}</Text>
            </View>
            <View style={styles.widgetMetric}>
              <Text style={styles.widgetMetricLabel}>Month In</Text>
              <Text style={[styles.widgetMetricValue, { color: '#60A5FA' }]}>{snapshot.monthIn}</Text>
            </View>
            <View style={styles.widgetMetric}>
              <Text style={styles.widgetMetricLabel}>Month Out</Text>
              <Text style={[styles.widgetMetricValue, { color: '#F87171' }]}>{snapshot.monthOut}</Text>
            </View>
          </View>
          <Text style={styles.widgetFooter}>{snapshot.updatedLabel}</Text>
        </View>
        <Button
          label={status.pinSupported ? 'Add balance widget to home screen' : 'How to add balance widget'}
          variant="outline"
          icon="add-circle-outline"
          onPress={() => void handlePin('balance', 'Net worth & cashflow')}
        />
      </View>

      {/* 2. Quick Actions Widget */}
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Quick actions bar (4×1)"
          hint={status.quickActionsCount > 0 ? `${status.quickActionsCount} active` : '1-tap Add Tx, Split bill, Groups & Activity'}
        />
        <View style={[styles.widgetFrame, { backgroundColor: '#111622', borderColor: '#242E42', paddingVertical: 12 }]}>
          <View style={styles.qaRow}>
            <View style={[styles.qaBtn, { backgroundColor: '#B04A1C' }]}>
              <Text style={[styles.qaText, { color: '#FFFFFF' }]}>+ Add Tx</Text>
            </View>
            <View style={[styles.qaBtn, { backgroundColor: '#1A2233', borderColor: '#2B3750', borderWidth: 1 }]}>
              <Text style={styles.qaText}>+ Split</Text>
            </View>
            <View style={[styles.qaBtn, { backgroundColor: '#1A2233', borderColor: '#2B3750', borderWidth: 1 }]}>
              <Text style={styles.qaText}>Groups</Text>
            </View>
            <View style={[styles.qaBtn, { backgroundColor: '#1A2233', borderColor: '#2B3750', borderWidth: 1 }]}>
              <Text style={styles.qaText}>Activity</Text>
            </View>
          </View>
        </View>
        <Button
          label={status.pinSupported ? 'Add quick actions widget' : 'How to add quick actions widget'}
          variant="outline"
          icon="flash-outline"
          onPress={() => void handlePin('quickActions', 'Quick actions')}
        />
      </View>

      {/* 3. Safe to Spend & Shared Splits Widget */}
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Safe to spend & shared groups (2×2)"
          hint={status.pulseCount > 0 ? `${status.pulseCount} active` : 'Daily budget pulse and split balance'}
        />
        <View style={[styles.widgetFrame, { backgroundColor: '#111622', borderColor: '#242E42', maxWidth: 240, gap: 8 }]}>
          <View style={[styles.pulseTile, { backgroundColor: '#1A2233', borderColor: '#2B3750' }]}>
            <Text style={styles.widgetEyebrow}>SAFE TO SPEND</Text>
            <Text style={[styles.pulseValue, { color: '#34D399' }]}>{snapshot.safeToSpend}</Text>
            <Text style={styles.widgetFooter}>{snapshot.safeSubtitle}</Text>
          </View>
          <View style={[styles.pulseTile, { backgroundColor: '#1A2233', borderColor: '#2B3750' }]}>
            <Text style={styles.widgetEyebrow}>SHARED GROUPS</Text>
            <Text style={[styles.pulseValue, { color: '#60A5FA' }]}>{snapshot.splitsNet}</Text>
            <Text style={styles.widgetFooter}>{snapshot.splitsStatus}</Text>
          </View>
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
        <Text variant="caption" tone="muted">
          1. Touch and hold any empty spot on your home screen.{'\n'}
          2. Tap Widgets and scroll to fynd.money.{'\n'}
          3. Drag Net Worth (4×2), Quick Actions (4×1), or Safe to Spend & Groups (2×2) onto your home screen.
        </Text>
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.xs }}>
          <Chip label="Privacy mode aware" compact icon="eye-off-outline" />
          <Chip label="Deep-links enabled" compact icon="open-outline" />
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
  widgetFrame: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
  },
  widgetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  widgetEyebrow: {
    color: '#93A3BC',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  widgetPill: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  widgetPillText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  widgetBigValue: {
    color: '#F8FAFC',
    fontSize: 24,
    fontWeight: '700',
    marginTop: 4,
  },
  widgetMetricsBox: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    marginTop: 10,
  },
  widgetMetric: {
    flex: 1,
    gap: 2,
  },
  widgetMetricLabel: {
    color: '#93A3BC',
    fontSize: 10,
  },
  widgetMetricValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  widgetFooter: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 6,
  },
  qaRow: {
    flexDirection: 'row',
    gap: 6,
  },
  qaBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qaText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  pulseTile: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 2,
  },
  pulseValue: {
    fontSize: 16,
    fontWeight: '700',
  },
});
