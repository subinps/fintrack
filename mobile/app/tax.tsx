import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  MeterRow,
  Money,
  ProgressBar,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useTaxSummary } from '../src/hooks/useFinance';
import { decimalToMinor, formatPercent } from '../src/lib/money';

export default function TaxScreen() {
  const { colors, locale, currency } = useTheme();
  const tax = useTaxSummary();
  const fmt = (paise: bigint) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(
      Number(paise) / 100,
    );

  const data = tax.data;
  const estimated = decimalToMinor(data?.estimatedTax);
  const paid = (data?.advanceTax ?? []).reduce((sum, instalment) => sum + decimalToMinor(instalment.paidSoFar), 0n);
  const shortfall = estimated > paid ? estimated - paid : 0n;

  return (
    <Screen
      title="Tax"
      eyebrow={data ? data.fiscalYear.label : 'Fiscal year'}
      refreshing={tax.isRefetching}
      onRefresh={() => void tax.refetch()}
    >
      {tax.error ? (
        <ErrorState message="Your tax picture could not be loaded." onRetry={() => void tax.refetch()} />
      ) : tax.isLoading ? (
        <SkeletonList rows={4} />
      ) : !data ? (
        <EmptyState icon="document-text-outline" title="Nothing to file yet" body="Record income and expenses first." />
      ) : (
        <>
          <Card padding={space.xl} style={{ gap: space.md }}>
            <View style={styles.head}>
              <Text variant="eyebrow" tone="muted">
                ESTIMATED TAX
              </Text>
              <Chip
                label={data.profile.regime === 'OLD' ? 'Old regime' : 'New regime'}
                icon="shield-checkmark-outline"
                compact
              />
            </View>
            <Money value={estimated} size="display" animate />
            <Text variant="caption" tone="muted">
              {data.effectiveRatePercent !== null
                ? `${formatPercent(data.effectiveRatePercent)} effective rate on ${fmt(decimalToMinor(data.estimatedTaxableIncome))} taxable income`
                : 'Add income to see an effective rate'}
            </Text>
            <View style={styles.strip}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Income
                </Text>
                <Money value={decimalToMinor(data.totalIncome)} size="title" color={colors.income} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Paid so far
                </Text>
                <Money value={paid} size="title" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Still due
                </Text>
                <Money value={shortfall} size="title" color={shortfall > 0n ? colors.warning : colors.income} />
              </View>
            </View>
            <ProgressBar value={estimated === 0n ? 0 : Math.min(1, Number(paid) / Number(estimated))} tone={colors.primary} height={8} />
          </Card>

          <SectionHeader title="Advance tax" hint="Cumulative instalments for this year" />
          <Card padding={space.lg} style={{ gap: space.md }}>
            {data.advanceTax.map((instalment) => {
              const due = decimalToMinor(instalment.amount);
              const covered = decimalToMinor(instalment.paidSoFar);
              const overdue = new Date(instalment.due) < new Date() && covered < due;
              return (
                <View key={instalment.label} style={{ gap: space.xs }}>
                  <View style={styles.row}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="body">{instalment.label}</Text>
                      <Text variant="caption" tone="muted">
                        Due {new Date(instalment.due).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ·{' '}
                        {instalment.cumulativePercent}% cumulative
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Money value={due} size="title" />
                      <Text variant="caption" color={overdue ? colors.warning : colors.mutedForeground}>
                        {covered >= due ? 'Covered' : `${fmt(due - covered)} short`}
                      </Text>
                    </View>
                  </View>
                  <ProgressBar
                    value={due === 0n ? 0 : Math.min(1, Number(covered) / Number(due))}
                    tone={covered >= due ? colors.income : overdue ? colors.warning : colors.primary}
                    height={6}
                  />
                </View>
              );
            })}
          </Card>

          <SectionHeader title="Deductions" hint="Limits come from the profile your accountant set" />
          <Card padding={space.lg} style={{ gap: space.md }}>
            {data.deductions.length === 0 ? (
              <Text variant="caption" tone="muted">
                No deductions tracked for this regime.
              </Text>
            ) : (
              data.deductions.map((deduction) => {
                const limit = decimalToMinor(deduction.limit);
                const used = decimalToMinor(deduction.used);
                return (
                  <MeterRow
                    key={deduction.label}
                    label={deduction.label}
                    valueLabel={`${fmt(used)} of ${fmt(limit)}`}
                    value={limit === 0n ? 0 : Math.min(1, Number(used) / Number(limit))}
                    tone={deduction.over ? colors.expense : colors.primary}
                  />
                );
              })
            )}
            <View style={[styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm }]}>
              <Text variant="label" tone="muted">
                Standard deduction
              </Text>
              <Money value={decimalToMinor(data.standardDeduction)} size="title" />
            </View>
          </Card>

          <SectionHeader title="Capital gains" hint="Estimated from recorded investment sales" />
          <Card padding={space.lg} style={{ gap: space.sm }}>
            <View style={styles.row}>
              <Text variant="caption" tone="muted">
                Proceeds
              </Text>
              <Money value={decimalToMinor(data.capitalGains.proceeds)} size="title" />
            </View>
            <View style={styles.row}>
              <Text variant="caption" tone="muted">
                Estimated cost
              </Text>
              <Money value={decimalToMinor(data.capitalGains.estimatedCost)} size="title" />
            </View>
            <View style={styles.row}>
              <Text variant="caption" tone="muted">
                Estimated gain
              </Text>
              <Money
                value={decimalToMinor(data.capitalGains.estimatedGain)}
                size="title"
                color={decimalToMinor(data.capitalGains.estimatedGain) >= 0n ? colors.income : colors.expense}
              />
            </View>
            <Text variant="caption" tone="muted">
              {data.capitalGains.note}
            </Text>
          </Card>

          <Text variant="caption" tone="muted" style={{ paddingHorizontal: space.xs }}>
            {data.disclaimer}
          </Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  strip: { flexDirection: 'row', gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
});
