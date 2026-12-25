import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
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
  effectiveFontScale,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useCapitalGains, useTaxSummary } from '../src/hooks/useFinance';
import { decimalToMinor, formatPercent } from '../src/lib/money';

export default function TaxScreen() {
  const router = useRouter();
  const { colors, locale, currency, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const tax = useTaxSummary();
  const gains = useCapitalGains();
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
      info="tax"
      refreshing={tax.isRefetching || gains.isRefetching}
      onRefresh={() => {
        void tax.refetch();
        void gains.refetch();
      }}
    >
      {tax.error ? (
        <ErrorState message="Your tax picture could not be loaded." onRetry={() => void tax.refetch()} />
      ) : tax.isLoading ? (
        <SkeletonList rows={4} />
      ) : !data ? (
        <EmptyState
          icon="document-text-outline"
          title="Nothing to file yet"
          body="Add your income and expenses and fynd.money will estimate your tax picture automatically."
          actionLabel="Add transaction"
          onAction={() => router.push('/add-transaction')}
        />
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
            <View style={[styles.strip, largeFont ? { flexDirection: 'column' } : null]}>
              <View style={{ flex: largeFont ? undefined : 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Income
                </Text>
                <Money value={decimalToMinor(data.totalIncome)} size="title" color={colors.income} />
              </View>
              <View style={{ flex: largeFont ? undefined : 1, gap: 2 }}>
                <Text variant="caption" tone="muted">
                  Paid so far
                </Text>
                <Money value={paid} size="title" />
              </View>
              <View style={{ flex: largeFont ? undefined : 1, gap: 2 }}>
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

          <SectionHeader title="Capital gains (FIFO)" hint="Lot-wise from recorded investment sales" />
          <Card padding={space.lg} style={{ gap: space.md }}>
            {(() => {
              const stcg = decimalToMinor(gains.data?.totals.shortTerm ?? data.capitalGains.shortTerm);
              const ltcg = decimalToMinor(gains.data?.totals.longTerm ?? data.capitalGains.longTerm);
              const totalGain = decimalToMinor(gains.data?.totals.gain ?? data.capitalGains.estimatedGain);
              const proceeds = decimalToMinor(gains.data?.totals.proceeds ?? data.capitalGains.proceeds);
              const cost = decimalToMinor(gains.data?.totals.cost ?? data.capitalGains.estimatedCost);
              const sales = gains.data?.sales ?? [];
              return (
                <>
                  <View style={styles.row}>
                    <Text variant="caption" tone="muted">
                      Proceeds
                    </Text>
                    <Money value={proceeds} size="title" />
                  </View>
                  <View style={styles.row}>
                    <Text variant="caption" tone="muted">
                      FIFO cost basis
                    </Text>
                    <Money value={cost} size="title" />
                  </View>
                  <View style={styles.row}>
                    <Text variant="caption" tone="muted">
                      Net gain
                    </Text>
                    <Money
                      value={totalGain}
                      size="title"
                      color={totalGain >= 0n ? colors.income : colors.expense}
                    />
                  </View>
                  <View style={[styles.strip, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="caption" tone="muted">
                        STCG (&le; 365d)
                      </Text>
                      <Money value={stcg} size="body" color={stcg >= 0n ? colors.income : colors.expense} />
                    </View>
                    <View style={{ flex: 1, gap: 2, alignItems: 'flex-end' }}>
                      <Text variant="caption" tone="muted">
                        LTCG (&gt; 365d)
                      </Text>
                      <Money value={ltcg} size="body" color={ltcg >= 0n ? colors.income : colors.expense} />
                    </View>
                  </View>

                  {sales.length === 0 ? (
                    <Text variant="caption" tone="muted">
                      No investment sales this fiscal year - nothing to tax yet.
                    </Text>
                  ) : (
                    <View style={{ gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm }}>
                      {sales.map((lot) => {
                        const lotGain = decimalToMinor(lot.gain);
                        return (
                          <View
                            key={`${lot.transactionId}-${lot.saleDate}-${lot.buyDate ?? 'open'}`}
                            style={[styles.row, { paddingVertical: 4 }]}
                          >
                            <View style={{ flex: 1, gap: 2 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                                <Text variant="body" numberOfLines={1} style={{ flexShrink: 1 }}>
                                  {lot.accountName}
                                </Text>
                                <View
                                  style={{
                                    paddingHorizontal: 7,
                                    paddingVertical: 2,
                                    borderRadius: 99,
                                    borderWidth: 1,
                                    borderColor: lot.term === 'LTCG' ? colors.income : colors.warning,
                                  }}
                                >
                                  <Text
                                    variant="caption"
                                    color={lot.term === 'LTCG' ? colors.income : colors.warning}
                                  >
                                    {lot.term}
                                  </Text>
                                </View>
                              </View>
                              <Text variant="caption" tone="muted">
                                Sold {lot.saleDate} · Bought {lot.buyDate ?? '-'} · {lot.units.toLocaleString(locale)} units
                              </Text>
                              <Text variant="caption" tone="muted">
                                Proceeds {fmt(decimalToMinor(lot.proceeds))} · Cost {fmt(decimalToMinor(lot.cost))}
                              </Text>
                            </View>
                            <Money
                              value={lotGain}
                              size="title"
                              color={lotGain >= 0n ? colors.income : colors.expense}
                            />
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {gains.data && gains.data.skippedLegs > 0 ? (
                    <Text variant="caption" tone="warning">
                      {gains.data.skippedLegs} leg(s) without units could not be matched to a lot.
                    </Text>
                  ) : null}

                  <Text variant="caption" tone="muted">
                    {gains.data?.note ?? data.capitalGains.note}
                  </Text>
                </>
              );
            })()}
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
