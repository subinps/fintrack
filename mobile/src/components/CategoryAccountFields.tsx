import React from 'react';
import { View } from 'react-native';
import { Card, SectionHeader, Text, TextField, space } from '../design-system';
import type { Account, AccountInputPayload } from '../hooks/useQueries';
import { accountCategoryKind, computeMonthlyEmi, type AccountCategoryKind } from '../lib/categories';

export interface CategoryAccountTerms {
  interestRate: string;
  tenureMonths: string;
  loanPrincipal: string;
  emi: string;
  creditLimit: string;
  statementDay: string;
  dueDay: string;
  symbol: string;
  units: string;
  investedAmount?: string;
  purchasePrice: string;
}

export const EMPTY_CATEGORY_TERMS: CategoryAccountTerms = {
  interestRate: '',
  tenureMonths: '',
  loanPrincipal: '',
  emi: '',
  creditLimit: '',
  statementDay: '',
  dueDay: '',
  symbol: '',
  units: '',
  investedAmount: '',
  purchasePrice: '',
};

const paiseToRupeeString = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return '';
  return String(n / 100);
};

export function termsFromAccount(account: Account): CategoryAccountTerms {
  const units = account.units != null ? Number(account.units) : 0;
  const avgPaise = account.averageBuyPrice != null ? Number(account.averageBuyPrice) : 0;
  const derivedCostRupees =
    units > 0 && avgPaise > 0
      ? ((units * avgPaise) / 100).toFixed(2)
      : account.balance != null && Number(account.balance) !== 0
        ? (Number(account.balance) / 100).toFixed(2)
        : '';
  const avgRupees =
    avgPaise > 0
      ? (avgPaise / 100).toFixed(2)
      : units > 0 && Number(account.balance) > 0
        ? (Number(account.balance) / 100 / units).toFixed(2)
        : '';
  return {
    interestRate: account.interestRate != null ? String(account.interestRate) : '',
    tenureMonths: account.tenureMonths != null ? String(account.tenureMonths) : '',
    loanPrincipal: paiseToRupeeString(account.loanPrincipalPaise),
    emi: paiseToRupeeString(account.emiPaise),
    creditLimit: paiseToRupeeString(account.creditLimitPaise),
    statementDay: account.statementDay != null ? String(account.statementDay) : '',
    dueDay:
      account.dueDay != null
        ? String(account.dueDay)
        : account.dueDate
          ? String(new Date(account.dueDate).getUTCDate())
          : '',
    symbol: account.symbol ?? '',
    units: account.units != null ? String(account.units) : '',
    investedAmount: derivedCostRupees,
    purchasePrice: avgRupees,
  };
}

export function termsToAccountPayload(
  kind: AccountCategoryKind,
  terms: CategoryAccountTerms,
  options: { editMode?: boolean; openingBalance?: string } = {},
): Partial<AccountInputPayload> {
  const numOrNull = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  const intOrNull = (raw: string) => (raw.trim() === '' ? null : Math.trunc(Number(raw)));
  const strOrNull = (raw: string) => (raw.trim() === '' ? null : raw.trim());

  if (kind === 'loan') {
    const principalStr =
      terms.loanPrincipal.trim() !== ''
        ? terms.loanPrincipal.trim()
        : !options.editMode && options.openingBalance?.trim()
          ? options.openingBalance.trim()
          : '';
    return {
      interestRate: numOrNull(terms.interestRate),
      tenureMonths: intOrNull(terms.tenureMonths),
      loanPrincipal: principalStr === '' ? null : principalStr,
      emi: strOrNull(terms.emi),
      dueDay: intOrNull(terms.dueDay),
    };
  }
  if (kind === 'credit-card') {
    return {
      creditLimit: strOrNull(terms.creditLimit),
      interestRate: numOrNull(terms.interestRate),
      statementDay: intOrNull(terms.statementDay),
      dueDay: intOrNull(terms.dueDay),
    };
  }
  if (kind === 'investment') {
    return {
      symbol: terms.symbol.trim() === '' ? null : terms.symbol.trim().toUpperCase(),
      units: numOrNull(terms.units),
    };
  }
  return {};
}

interface Props {
  type: string;
  subType: string;
  terms: CategoryAccountTerms;
  onChange: (next: CategoryAccountTerms) => void;
  openingBalance?: string;
  onOpeningBalanceChange?: (next: string) => void;
  editMode?: boolean;
}

export function CategoryAccountFields({
  type,
  subType,
  terms,
  onChange,
  openingBalance = '',
  onOpeningBalanceChange,
  editMode = false,
}: Props) {
  const kind = accountCategoryKind(type, subType);
  if (!kind) return null;

  const set = <K extends keyof CategoryAccountTerms>(key: K, value: CategoryAccountTerms[K]) => {
    const next = { ...terms, [key]: value };
    onChange(next);
    if (kind === 'investment' && !editMode && onOpeningBalanceChange && key === 'investedAmount') {
      onOpeningBalanceChange(String(value ?? ''));
    }
  };

  if (kind === 'loan') {
    const principalNum = Number(terms.loanPrincipal || openingBalance || 0);
    const rateNum = terms.interestRate === '' ? 0 : Number(terms.interestRate);
    const tenureNum = Number(terms.tenureMonths);
    const previewEmi =
      terms.emi === '' && terms.interestRate !== '' && terms.tenureMonths !== ''
        ? computeMonthlyEmi(principalNum, rateNum, tenureNum)
        : null;

    return (
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Loan terms" hint="Computes EMI and next due date" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <TextField
            label="Sanctioned principal"
            value={terms.loanPrincipal}
            onChangeText={(v) => set('loanPrincipal', v)}
            placeholder={openingBalance || '500000'}
            keyboardType="decimal-pad"
            prefix="₹"
            hint="Original loan amount (defaults to opening balance if blank)"
          />
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <TextField
              label="Interest rate"
              value={terms.interestRate}
              onChangeText={(v) => set('interestRate', v)}
              placeholder="8.75"
              keyboardType="decimal-pad"
              suffix="% p.a."
              containerStyle={{ flex: 1 }}
            />
            <TextField
              label="Tenure"
              value={terms.tenureMonths}
              onChangeText={(v) => set('tenureMonths', v)}
              placeholder="60"
              keyboardType="number-pad"
              suffix="mo"
              containerStyle={{ flex: 1 }}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <TextField
              label="Due day (1–31)"
              value={terms.dueDay}
              onChangeText={(v) => set('dueDay', v)}
              placeholder="5"
              keyboardType="number-pad"
              containerStyle={{ flex: 1 }}
            />
            <TextField
              label="Monthly EMI"
              value={terms.emi}
              onChangeText={(v) => set('emi', v)}
              placeholder={previewEmi ? `₹${previewEmi}` : 'Auto'}
              keyboardType="decimal-pad"
              prefix="₹"
              containerStyle={{ flex: 1 }}
            />
          </View>
          {previewEmi !== null ? (
            <Text variant="caption" tone="primary">
              Estimated EMI: ₹{previewEmi.toLocaleString('en-IN')}/mo
            </Text>
          ) : null}
        </Card>
      </View>
    );
  }

  if (kind === 'credit-card') {
    return (
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Card cycle & limit" hint="Tracks utilisation and bill dates" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <TextField
              label="Credit limit"
              value={terms.creditLimit}
              onChangeText={(v) => set('creditLimit', v)}
              placeholder="150000"
              keyboardType="decimal-pad"
              prefix="₹"
              containerStyle={{ flex: 1 }}
            />
            <TextField
              label="Interest (APR)"
              value={terms.interestRate}
              onChangeText={(v) => set('interestRate', v)}
              placeholder="36"
              keyboardType="decimal-pad"
              suffix="%"
              containerStyle={{ flex: 1 }}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <TextField
              label="Statement day"
              value={terms.statementDay}
              onChangeText={(v) => set('statementDay', v)}
              placeholder="20"
              keyboardType="number-pad"
              containerStyle={{ flex: 1 }}
            />
            <TextField
              label="Due day (1–31)"
              value={terms.dueDay}
              onChangeText={(v) => set('dueDay', v)}
              placeholder="5"
              keyboardType="number-pad"
              containerStyle={{ flex: 1 }}
            />
          </View>
        </Card>
      </View>
    );
  }

  const effectiveAmountStr =
    !editMode && onOpeningBalanceChange
      ? openingBalance
      : terms.investedAmount !== undefined && terms.investedAmount !== ''
        ? terms.investedAmount
        : openingBalance;
  const amountNum = Number(effectiveAmountStr);
  const unitsNum = Number(terms.units);
  const computedPrice =
    Number.isFinite(amountNum) && amountNum > 0 && Number.isFinite(unitsNum) && unitsNum > 0
      ? (amountNum / unitsNum).toFixed(2)
      : editMode
        ? terms.purchasePrice
        : '';

  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader
        title="Holding details"
        hint="Enter invested amount and quantity; purchase price is computed"
      />
      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Ticker / symbol"
          value={terms.symbol}
          onChangeText={(v) => set('symbol', v.toUpperCase())}
          placeholder="e.g. RELIANCE.NS, BTC-USD"
          autoCapitalize="characters"
        />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <TextField
            label={editMode ? 'Cost basis / amount' : 'Invested amount'}
            value={effectiveAmountStr}
            onChangeText={(v) => set('investedAmount', v)}
            placeholder="24500.00"
            keyboardType="decimal-pad"
            prefix="₹"
            editable={!editMode}
            containerStyle={{ flex: 1 }}
          />
          <TextField
            label="Quantity (units)"
            value={terms.units}
            onChangeText={(v) => set('units', v)}
            placeholder="10"
            keyboardType="decimal-pad"
            containerStyle={{ flex: 1 }}
          />
        </View>
        <TextField
          label={editMode ? 'Avg purchase price / unit (computed)' : 'Purchase price / unit (computed)'}
          value={computedPrice}
          placeholder="Auto (Amount / Quantity)"
          prefix="₹"
          editable={false}
          hint={
            editMode
              ? 'Weighted average across purchases; buying more units updates this average.'
              : 'Computed automatically: Purchase price x Quantity = Opening balance.'
          }
        />
      </Card>
    </View>
  );
}
