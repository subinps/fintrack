import React, { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import {
  Button,
  Card,
  Chip,
  DetailRow,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  InlineBanner,
  ListItem,
  MeterRow,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  Skeleton,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  ThemeMode,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { radius, space, typeScale } from '../src/design-system/tokens';
import { formatPaise, formatPercent, splitEvenly } from '../src/lib/money';

/**
 * Living style guide — every token and primitive in one screen, so a design change can be checked
 * on a device in all three themes without hunting through features.
 */
export default function DesignGallery() {
  const { theme, mode, setMode, colors, dark } = useTheme();
  const snackbar = useSnackbar();
  const [segment, setSegment] = useState<'tokens' | 'type' | 'controls' | 'states'>('tokens');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const swatches: { label: string; value: string }[] = [
    { label: 'background', value: colors.background },
    { label: 'surface', value: colors.surface },
    { label: 'card', value: colors.card },
    { label: 'border', value: colors.border },
    { label: 'foreground', value: colors.foreground },
    { label: 'muted', value: colors.mutedForeground },
    { label: 'primary', value: colors.primary },
    { label: 'primarySolid', value: colors.primarySolid },
    { label: 'income', value: colors.income },
    { label: 'expense', value: colors.expense },
    { label: 'assets', value: colors.assets },
    { label: 'liabilities', value: colors.liabilities },
    { label: 'equity', value: colors.equity },
    { label: 'investments', value: colors.investments },
    { label: 'savings', value: colors.savings },
  ];

  return (
    <Screen
      title="Design system"
      eyebrow="FinTrack"
      right={
        <Button
          label={theme.toUpperCase()}
          variant="tonal"
          size="sm"
          onPress={() => {
            const order: ThemeMode[] = ['light', 'dark', 'amoled', 'system'];
            setMode(order[(order.indexOf(mode) + 1) % order.length]);
          }}
        />
      }
      headerExtra={
        <Text variant="body" tone="muted" style={{ marginTop: space.xs }}>
          One token file, three themes, {Object.keys(typeScale).length} type roles. Tap the theme chip
          to cycle light → dark → AMOLED → system.
        </Text>
      }
    >
      <SegmentedControl
        variant="tabs"
        options={[
          { value: 'tokens', label: 'Colour' },
          { value: 'type', label: 'Type' },
          { value: 'controls', label: 'Controls' },
          { value: 'states', label: 'States' },
        ]}
        value={segment}
        onChange={setSegment}
      />

      {segment === 'tokens' ? (
        <>
          <SectionHeader title="Palette" eyebrow="Web parity" hint="OLED Void, mirrored from frontend/src/index.css" />
          <View style={styles.grid}>
            {swatches.map((swatch) => (
              <Card key={swatch.label} variant="outline" padding={space.sm} style={{ width: '48%' }}>
                <View
                  style={{
                    height: 44,
                    borderRadius: radius.sm,
                    backgroundColor: swatch.value,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.borderStrong,
                  }}
                />
                <Text variant="caption" style={{ marginTop: space.xs }} numberOfLines={1}>
                  {swatch.label}
                </Text>
                <Text variant="caption" tone="muted" tabular monoSize="caption">
                  {swatch.value.toUpperCase()}
                </Text>
              </Card>
            ))}
          </View>

          <SectionHeader title="Chart series" eyebrow="Data" />
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            {colors.charts.map((color) => (
              <View key={color} style={{ flex: 1, height: 36, backgroundColor: color, borderRadius: radius.xs }} />
            ))}
          </View>

          <SectionHeader title="Money" eyebrow="BigInt paise" hint="Exact in every currency and locale" />
          <Card>
            <View style={{ gap: space.sm }}>
              <Money value={1234567890n} size="h1" animate />
              <Money value={-456700n} size="h2" signed tone="expense" />
              <Money value={9876500n} size="title" compact />
              <Money value={4200n} size="body" signed />
              <Divider style={{ marginVertical: space.xs }} />
              <DetailRow label="Split ₹1,000 across 3" value={splitEvenly(100000n, 3).map((part) => formatPaise(part)).join(' · ')} />
              <DetailRow label="Percent" value={`${formatPercent(12.53)} · ${formatPercent(null)}`} />
            </View>
          </Card>
        </>
      ) : null}

      {segment === 'type' ? (
        <>
          <SectionHeader title="Type scale" eyebrow="Poppins" />
          <View style={{ gap: space.md }}>
            <Text variant="display">1,24,500</Text>
            <Text variant="h1">Every signal</Text>
            <Text variant="h2">One glance</Text>
            <Text variant="h3">Cash flow this month</Text>
            <Text variant="title">Groceries and household</Text>
            <Text variant="body">
              Body copy runs at 15px with 1.5 line height, so a sentence stays comfortable on a phone
              in the sun.
            </Text>
            <Text variant="label" tone="muted">
              Label · 13px medium
            </Text>
            <Text variant="caption" tone="muted">
              Caption · 11.5px
            </Text>
            <Text variant="eyebrow" tone="primary">
              Eyebrow · 11px tracked
            </Text>
          </View>
          <SectionHeader title="Figures" eyebrow="JetBrains Mono" hint="Tabular, so columns never jitter" />
          <Card>
            {['₹1,24,500.00', '₹98,220.45', '₹7,999.00', '-₹2,340.10'].map((line) => (
              <Text key={line} tabular monoSize="h2" style={{ paddingVertical: 2 }}>
                {line}
              </Text>
            ))}
          </Card>
        </>
      ) : null}

      {segment === 'controls' ? (
        <>
          <SectionHeader title="Buttons" eyebrow="Filled · tonal · outline · ghost · danger" />
          <View style={{ gap: space.sm }}>
            <Button label="Add transaction" icon="add" fullWidth />
            <Button label="Transfer money" variant="tonal" icon="swap-horizontal" fullWidth />
            <Button label="Set a budget" variant="outline" fullWidth />
            <Button label="Cancel" variant="ghost" fullWidth />
            <Button label="Delete everything" variant="danger" icon="trash" fullWidth />
            <Button label="Saving…" loading fullWidth />
            <Button label="Disabled" disabled fullWidth />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Small" size="sm" variant="tonal" />
              <Button label="Medium" size="md" variant="outline" />
            </View>
          </View>

          <SectionHeader title="Chips" eyebrow="Filters and quick picks" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Chip label="All" selected />
            <Chip label="Expense" />
            <Chip label="Income" icon="trending-up" />
            <Chip label="Groceries" selected tone={colors.income} trailing="4" />
            <Chip label="Disabled" disabled />
          </View>

          <SectionHeader title="Fields" eyebrow="Amount-first input" />
          <Card>
            <View style={{ gap: space.lg }}>
              <TextField label="Amount" amount prefix="₹" placeholder="0.00" keyboardType="decimal-pad" />
              <TextField label="Payee" placeholder="Blinkit" icon="storefront-outline" />
              <TextField label="Note" placeholder="Add a note" error="Notes are limited to 140 characters" />
            </View>
          </Card>

          <SectionHeader title="Rows" eyebrow="Swipe to act" />
          <Card padding={0}>
            <SwipeableRow
              actions={[
                { label: 'Edit', icon: 'create-outline', tone: colors.primary, onPress: () => snackbar.show({ message: 'Edit tapped' }) },
                { label: 'Delete', icon: 'trash-outline', tone: colors.expense, onPress: () => snackbar.show({ message: 'Swipe action fired', tone: 'expense' }) },
              ]}
            >
              <View style={{ backgroundColor: colors.card, paddingHorizontal: space.lg }}>
                <ListItem
                  icon="cart-outline"
                  iconTone={colors.income}
                  title="Blinkit"
                  subtitle="Groceries · HDFC Savings"
                  meta="Today, 9:12 am"
                  trailing={<Money value={-84500n} tone="expense" signed />}
                  divider
                />
                <ListItem
                  icon="cash-outline"
                  iconTone={colors.assets}
                  title="Salary"
                  subtitle="Income · ICICI Salary"
                  trailing={<Money value={12500000n} tone="income" signed />}
                />
              </View>
            </SwipeableRow>
          </Card>

          <SectionHeader title="Meters" eyebrow="Budgets and goals" />
          <Card>
            <View style={{ gap: space.lg }}>
              <MeterRow label="Groceries" valueLabel="₹4,200 / ₹6,000" caption="₹1,800 left · 11 days" value={0.7} />
              <MeterRow label="Dining out" valueLabel="₹3,180 / ₹3,000" caption="₹180 over" value={1} tone={colors.expense} />
              <MeterRow label="Emergency fund" valueLabel="₹1,45,000 / ₹5,00,000" caption="29% funded" value={0.29} tone={colors.savings} />
            </View>
          </Card>
        </>
      ) : null}

      {segment === 'states' ? (
        <>
          <SectionHeader title="Overlays" eyebrow="Sheets, dialogs, snackbars" />
          <View style={{ gap: space.sm }}>
            <Button label="Open bottom sheet" variant="tonal" onPress={() => setSheetOpen(true)} fullWidth />
            <Button label="Open dialog" variant="outline" onPress={() => setDialogOpen(true)} fullWidth />
            <Button
              label="Show undo snackbar"
              variant="ghost"
              onPress={() =>
                snackbar.show({
                  message: 'Transaction deleted',
                  actionLabel: 'Undo',
                  onAction: () => snackbar.show({ message: 'Restored', tone: 'income' }),
                })
              }
              fullWidth
            />
          </View>

          <SectionHeader title="Banners" eyebrow="Inline messages" />
          <View style={{ gap: space.sm }}>
            <InlineBanner title="Two accounts need a balance check" body="Last reconciled 34 days ago." tone="warning" />
            <InlineBanner title="Import finished" body="128 transactions added to HDFC Savings." tone="income" />
          </View>

          <SectionHeader title="Loading" eyebrow="Skeletons, not spinners" />
          <SkeletonList rows={3} />
          <Card>
            <View style={{ gap: space.sm }}>
              <Skeleton width="40%" height={11} />
              <Skeleton width="70%" height={28} />
              <Skeleton width="100%" height={8} />
            </View>
          </Card>

          <SectionHeader title="Empty" eyebrow="Always with a next step" />
          <Card>
            <EmptyState
              icon="pie-chart-outline"
              title="No budget yet"
              body="Set one limit and FinTrack will tell you what is safe to spend each day."
              actionLabel="Set a budget"
              onAction={() => snackbar.show({ message: 'Budget editor would open' })}
            />
          </Card>

          <SectionHeader title="Error" eyebrow="Retry, never dead ends" />
          <Card>
            <ErrorState message="The server did not answer. Nothing was changed." onRetry={() => snackbar.show({ message: 'Retrying' })} />
          </Card>
        </>
      ) : null}

      <View style={{ alignItems: 'center', marginTop: space.xl, gap: space.xs }}>
        <Text variant="caption" tone="muted">
          FinTrack {Constants.expoConfig?.version ?? '1.0.0'} · theme {theme} · {dark ? 'dark' : 'light'}
        </Text>
        <Text
          variant="caption"
          tone="primary"
          onPress={() => Linking.openURL('https://github.com/subinps/fintrack')}
        >
          github.com/subinps/fintrack
        </Text>
      </View>

      <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="Quick add" description="Amount first, then the details.">
        <View style={{ gap: space.lg }}>
          <TextField label="Amount" amount prefix="₹" placeholder="0.00" keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Chip label="HDFC Savings" selected />
            <Chip label="Cash" />
            <Chip label="ICICI Card" />
          </View>
          <Button label="Save transaction" fullWidth onPress={() => setSheetOpen(false)} />
        </View>
      </Sheet>

      <Dialog
        visible={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Delete this account?"
        message="Its 214 transactions stay in the ledger but disappear from every balance."
        icon="trash-outline"
        iconColor={colors.expense}
        actions={[
          { label: 'Delete account', variant: 'danger', onPress: () => setDialogOpen(false) },
          { label: 'Keep it', variant: 'tonal', onPress: () => setDialogOpen(false) },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
