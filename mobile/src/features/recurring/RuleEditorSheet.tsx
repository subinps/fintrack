import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ListItem,
  SegmentedControl,
  Sheet,
  Text,
  TextField,
  toLocalIsoDate,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import type { Account } from '../../hooks/useQueries';
import {
  type RecurringFormula,
  type RecurringRule,
  type RecurringSuggestion,
  type RulePayload,
  useCreateRecurringRule,
  usePreviewRecurringDates,
  useRecurringEstimate,
  useUpdateRecurringRule,
} from '../../hooks/useRecurring';
import { currencySymbol, formatPaise, majorToMinor, minor, minorToDecimal, sanitizeAmountInput } from '../../lib/money';
import { errorMessage, notifyError } from '../../lib/notify';

type FreqKind =
  | 'DAILY'
  | 'WEEKLY'
  | 'BIWEEKLY'
  | 'MONTHLY_DAY'
  | 'MONTHLY_LAST'
  | 'QUARTERLY'
  | 'YEARLY'
  | 'CUSTOM';

type AmountKind = 'FIXED' | 'ASK' | 'FORMULA';
type FormulaKind = 'PERCENT_OF_BALANCE' | 'INTEREST_ON_BALANCE';

interface SplitDraft {
  key: string;
  accountId: number | null;
  debit: string;
  credit: string;
}

let seq = 0;
const nextRow = (partial?: Partial<SplitDraft>): SplitDraft => ({
  key: `rr-${++seq}`,
  accountId: null,
  debit: '',
  credit: '',
  ...partial,
});

const FREQS: { value: FreqKind; label: string }[] = [
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'BIWEEKLY', label: 'Biweekly' },
  { value: 'MONTHLY_DAY', label: 'Monthly' },
  { value: 'MONTHLY_LAST', label: 'Last day' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'YEARLY', label: 'Yearly' },
  { value: 'CUSTOM', label: 'Custom' },
];

const WEEKDAYS = [
  { value: 'MO', label: 'Mon' },
  { value: 'TU', label: 'Tue' },
  { value: 'WE', label: 'Wed' },
  { value: 'TH', label: 'Thu' },
  { value: 'FR', label: 'Fri' },
  { value: 'SA', label: 'Sat' },
  { value: 'SU', label: 'Sun' },
] as const;

function buildRrule(
  kind: FreqKind,
  opts: { weekday: string; monthDay: number; month: number; custom: string },
): string {
  const day = Math.min(31, Math.max(1, opts.monthDay || 1));
  switch (kind) {
    case 'DAILY':
      return 'FREQ=DAILY;INTERVAL=1';
    case 'WEEKLY':
      return `FREQ=WEEKLY;INTERVAL=1;BYDAY=${opts.weekday}`;
    case 'BIWEEKLY':
      return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${opts.weekday}`;
    case 'MONTHLY_DAY':
      return `FREQ=MONTHLY;BYMONTHDAY=${day}`;
    case 'MONTHLY_LAST':
      return 'FREQ=MONTHLY;BYMONTHDAY=-1';
    case 'QUARTERLY':
      return `FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=${day}`;
    case 'YEARLY':
      return `FREQ=YEARLY;BYMONTH=${opts.month};BYMONTHDAY=${day}`;
    case 'CUSTOM':
    default:
      return (opts.custom || 'FREQ=MONTHLY;BYMONTHDAY=1').replace(/^RRULE:/i, '');
  }
}

function detectFreq(rrule: string): { kind: FreqKind; weekday: string; monthDay: number } {
  const upper = rrule.toUpperCase();
  const weekday = upper.match(/BYDAY=([A-Z]{2})/)?.[1] ?? 'MO';
  const monthDay = Number(upper.match(/BYMONTHDAY=(\d+)/)?.[1] ?? new Date().getDate()) || 1;
  if (upper.includes('FREQ=DAILY')) return { kind: 'DAILY', weekday, monthDay };
  if (upper.includes('FREQ=WEEKLY') && upper.includes('INTERVAL=2')) return { kind: 'BIWEEKLY', weekday, monthDay };
  if (upper.includes('FREQ=WEEKLY')) return { kind: 'WEEKLY', weekday, monthDay };
  if (upper.includes('BYMONTHDAY=-1')) return { kind: 'MONTHLY_LAST', weekday, monthDay };
  if (upper.includes('INTERVAL=3')) return { kind: 'QUARTERLY', weekday, monthDay };
  if (upper.includes('FREQ=YEARLY')) return { kind: 'YEARLY', weekday, monthDay };
  if (upper.includes('FREQ=MONTHLY')) return { kind: 'MONTHLY_DAY', weekday, monthDay };
  return { kind: 'CUSTOM', weekday, monthDay };
}

const cleanAmount = (paiseStr: string, currency: string) => {
  const val = minor(paiseStr);
  const abs = val < 0n ? -val : val;
  if (abs === 0n) return '';
  const text = minorToDecimal(abs, currency);
  return text.endsWith('.00') ? text.slice(0, -3) : text;
};

type PickerTarget =
  | { kind: 'row'; key: string }
  | { kind: 'formulaAccount' }
  | { kind: 'formulaDebit' }
  | { kind: 'formulaCredit' };

export function RuleEditorSheet({
  visible,
  editing,
  seed,
  accounts,
  onClose,
}: {
  visible: boolean;
  editing: RecurringRule | null;
  seed?: RecurringSuggestion | null;
  accounts: Account[];
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);

  const createRule = useCreateRecurringRule();
  const updateRule = useUpdateRecurringRule();
  const previewDates = usePreviewRecurringDates();

  const [step, setStep] = useState<'form' | 'pickAccount'>('form');
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [accountQuery, setAccountQuery] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [freq, setFreq] = useState<FreqKind>('MONTHLY_DAY');
  const [rulePreset, setRulePreset] = useState<'EXPENSE' | 'INCOME' | 'TRANSFER'>('EXPENSE');
  const [weekday, setWeekday] = useState('MO');
  const [monthDay, setMonthDay] = useState(() => String(new Date().getDate()));
  const [customRrule, setCustomRrule] = useState('FREQ=MONTHLY;BYMONTHDAY=1');
  const [startDate, setStartDate] = useState(() => toLocalIsoDate(new Date()));
  const [endDate, setEndDate] = useState('');
  const [mode, setMode] = useState<'AUTO_POST' | 'CONFIRM'>('CONFIRM');
  const [remindDaysBefore, setRemindDaysBefore] = useState<number>(0);
  const [weekendPolicy, setWeekendPolicy] = useState<'SAME' | 'PREV_BUSINESS' | 'NEXT_BUSINESS'>('SAME');
  const [catchUp, setCatchUp] = useState<'ALL' | 'LATEST' | 'SKIP'>('ALL');
  const [amountMode, setAmountMode] = useState<AmountKind>('FIXED');
  const [rows, setRows] = useState<SplitDraft[]>(() => [nextRow(), nextRow()]);

  const [formulaKind, setFormulaKind] = useState<FormulaKind>('PERCENT_OF_BALANCE');
  const [formulaAccountId, setFormulaAccountId] = useState<number | null>(null);
  const [formulaDebitId, setFormulaDebitId] = useState<number | null>(null);
  const [formulaCreditId, setFormulaCreditId] = useState<number | null>(null);
  const [formulaValue, setFormulaValue] = useState('5');
  const [upcomingPreview, setUpcomingPreview] = useState<string[]>([]);

  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  useEffect(() => {
    if (!visible) return;
    setStep('form');
    setPickerTarget(null);
    setAccountQuery('');

    if (editing) {
      const detected = detectFreq(editing.rrule);
      setName(editing.name);
      setDescription(editing.template.description ?? '');
      setFreq(detected.kind);
      setWeekday(detected.weekday);
      setMonthDay(String(detected.monthDay));
      setCustomRrule(editing.rrule);
      setStartDate((editing.startDate || toLocalIsoDate(new Date())).slice(0, 10));
      setEndDate(editing.endDate ? editing.endDate.slice(0, 10) : '');
      setMode(editing.mode);
      setRemindDaysBefore(Math.max(0, Number(editing.remindDaysBefore ?? 0)));
      setWeekendPolicy(editing.weekendPolicy);
      setCatchUp(editing.catchUp);
      setAmountMode(editing.amountMode);

      if (editing.amountMode === 'FORMULA' && editing.formula) {
        const dr = editing.template.lines.find((l) => minor(l.amountPaise) > 0n);
        const cr = editing.template.lines.find((l) => minor(l.amountPaise) < 0n);
        setFormulaDebitId(dr?.accountId ?? null);
        setFormulaCreditId(cr?.accountId ?? null);
        setFormulaAccountId(editing.formula.accountId ?? null);
        if (editing.formula.kind === 'INTEREST_ON_BALANCE') {
          setFormulaKind('INTEREST_ON_BALANCE');
          setFormulaValue(String(editing.formula.annualRatePercent));
        } else {
          setFormulaKind('PERCENT_OF_BALANCE');
          setFormulaValue(editing.formula.kind === 'PERCENT_OF_BALANCE' ? String(editing.formula.percent) : '5');
        }
      } else {
        setRows(
          editing.template.lines.map((line) => {
            const val = minor(line.amountPaise);
            return nextRow({
              accountId: line.accountId,
              debit: val > 0n ? cleanAmount(line.amountPaise, currency) : '',
              credit: val < 0n ? cleanAmount(line.amountPaise, currency) : '',
            });
          }),
        );
      }
      return;
    }

    if (seed) {
      const detected = detectFreq(seed.rrule);
      setName(seed.description);
      setDescription(seed.description);
      setFreq(detected.kind);
      setWeekday(detected.weekday);
      setMonthDay(String(detected.monthDay));
      setCustomRrule(seed.rrule);
      setStartDate(seed.startDate.slice(0, 10));
      setEndDate('');
      setMode('CONFIRM');
      setRemindDaysBefore(detected.kind === 'DAILY' ? 0 : 1);
      setWeekendPolicy('SAME');
      setCatchUp('ALL');
      setAmountMode('FIXED');
      setRows(
        seed.lines.map((line) => {
          const val = minor(line.amountPaise);
          return nextRow({
            accountId: line.accountId,
            debit: val > 0n ? cleanAmount(line.amountPaise, currency) : '',
            credit: val < 0n ? cleanAmount(line.amountPaise, currency) : '',
          });
        }),
      );
      return;
    }

    const firstBank = accounts.find((a) => a.type === 'ASSET');
    const firstExpense = accounts.find((a) => a.type === 'EXPENSE');
    setName('');
    setDescription('');
    setRulePreset('EXPENSE');
    setFreq('MONTHLY_DAY');
    setWeekday('MO');
    setMonthDay(String(new Date().getDate()));
    setCustomRrule('FREQ=MONTHLY;BYMONTHDAY=1');
    setStartDate(toLocalIsoDate(new Date()));
    setEndDate('');
    setMode('CONFIRM');
    setWeekendPolicy('SAME');
    setCatchUp('ALL');
    setAmountMode('FIXED');
    setRows([
      nextRow({ accountId: firstExpense?.id ?? null }),
      nextRow({ accountId: firstBank?.id ?? null }),
    ]);
    setFormulaKind('PERCENT_OF_BALANCE');
    setFormulaAccountId(firstBank?.id ?? null);
    setFormulaDebitId(firstExpense?.id ?? null);
    setFormulaCreditId(firstBank?.id ?? null);
    setFormulaValue('5');
  }, [visible, editing, seed, accounts, currency]);

  const rrule = useMemo(
    () =>
      buildRrule(freq, {
        weekday,
        monthDay: Number(monthDay) || 1,
        month: new Date().getMonth() + 1,
        custom: customRrule,
      }),
    [freq, weekday, monthDay, customRrule],
  );

  useEffect(() => {
    if (!visible) return;
    const handle = setTimeout(() => {
      previewDates.mutate(
        { rrule, startDate, endDate: endDate || null, weekendPolicy },
        { onSuccess: (dates) => setUpcomingPreview(dates.slice(0, 4)) },
      );
    }, 250);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, rrule, startDate, endDate, weekendPolicy]);

  const computedFormula: RecurringFormula | null = useMemo(() => {
    if (amountMode !== 'FORMULA' || !formulaAccountId) return null;
    if (formulaKind === 'INTEREST_ON_BALANCE') {
      return {
        kind: 'INTEREST_ON_BALANCE',
        accountId: formulaAccountId,
        annualRatePercent: Number(formulaValue || '0'),
        dayCountBasis: 365,
      };
    }
    return {
      kind: 'PERCENT_OF_BALANCE',
      accountId: formulaAccountId,
      percent: Number(formulaValue || '0'),
    };
  }, [amountMode, formulaAccountId, formulaKind, formulaValue]);

  const estimateQuery = useRecurringEstimate(
    visible && amountMode === 'FORMULA' && computedFormula && formulaDebitId && formulaCreditId
      ? {
          template: {
            description: description.trim() || name.trim() || 'Formula rule',
            lines: [
              { accountId: formulaDebitId, amountPaise: '100' },
              { accountId: formulaCreditId, amountPaise: '-100' },
            ],
          },
          amountMode: 'FORMULA',
          formula: computedFormula,
          rrule,
          startDate,
          endDate: endDate || null,
        }
      : null,
  );

  const debitTotal = useMemo(
    () => rows.reduce((s, r) => s + (r.debit ? majorToMinor(r.debit, currency) : 0n), 0n),
    [rows, currency],
  );
  const creditTotal = useMemo(
    () => rows.reduce((s, r) => s + (r.credit ? majorToMinor(r.credit, currency) : 0n), 0n),
    [rows, currency],
  );
  const diff = debitTotal - creditTotal;
  const balanced = debitTotal > 0n && diff === 0n;

  const autoBalanceRow = () => {
    if (diff === 0n) return;
    const emptyIdx = rows.findIndex((r) => !r.debit && !r.credit);
    if (emptyIdx === -1) return;
    const absPaise = diff < 0n ? -diff : diff;
    const text = cleanAmount(absPaise.toString(), currency);
    setRows((cur) =>
      cur.map((r, i) =>
        i === emptyIdx
          ? { ...r, debit: diff < 0n ? text : '', credit: diff > 0n ? text : '' }
          : r,
      ),
    );
  };

  const filteredAccounts = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    return q
      ? accounts.filter((a) => a.name.toLowerCase().includes(q) || (a.subType ?? '').toLowerCase().includes(q))
      : accounts;
  }, [accounts, accountQuery]);

  const pickAccount = (acc: Account) => {
    if (!pickerTarget) return;
    if (pickerTarget.kind === 'row') {
      setRows((cur) => cur.map((r) => (r.key === pickerTarget.key ? { ...r, accountId: acc.id } : r)));
    } else if (pickerTarget.kind === 'formulaAccount') {
      setFormulaAccountId(acc.id);
    } else if (pickerTarget.kind === 'formulaDebit') {
      setFormulaDebitId(acc.id);
    } else if (pickerTarget.kind === 'formulaCredit') {
      setFormulaCreditId(acc.id);
    }
    setPickerTarget(null);
    setStep('form');
  };

  const openAccountStep = (target: PickerTarget) => {
    Keyboard.dismiss();
    setAccountQuery('');
    setPickerTarget(target);
    setStep('pickAccount');
  };

  const save = async () => {
    Keyboard.dismiss();
    const trimmedName = name.trim();
    if (!trimmedName) {
      notifyError('Give this recurring rule a name');
      return;
    }

    let payload: RulePayload;
    if (amountMode === 'FORMULA') {
      if (!computedFormula || !formulaDebitId || !formulaCreditId) {
        notifyError('Choose the balance, debit and credit accounts');
        return;
      }
      if (formulaDebitId === formulaCreditId) {
        notifyError('Money in and Money out accounts must be different');
        return;
      }
      if (!(Number(formulaValue) > 0)) {
        notifyError('Enter a rate or percentage above zero');
        return;
      }
      payload = {
        name: trimmedName,
        template: {
          description: description.trim() || trimmedName,
          lines: [
            { accountId: formulaDebitId, amountPaise: '100' },
            { accountId: formulaCreditId, amountPaise: '-100' },
          ],
        },
        rrule,
        startDate,
        endDate: endDate || null,
        mode,
        catchUp,
        weekendPolicy,
        amountMode: 'FORMULA',
        formula: computedFormula,
        remindDaysBefore,
      };
    } else {
      const validLines = rows.filter((r) => r.accountId !== null && (r.debit !== '' || r.credit !== ''));
      if (validLines.length < 2) {
        notifyError('A rule needs at least two balanced lines (Money in and Money out)');
        return;
      }
      if (!balanced) {
        notifyError('Money in and Money out totals must match');
        return;
      }
      payload = {
        name: trimmedName,
        template: {
          description: description.trim() || trimmedName,
          lines: validLines.map((r) => {
            const dr = r.debit ? majorToMinor(r.debit, currency) : 0n;
            const cr = r.credit ? majorToMinor(r.credit, currency) : 0n;
            return { accountId: r.accountId as number, amountPaise: (dr - cr).toString() };
          }),
        },
        rrule,
        startDate,
        endDate: endDate || null,
        mode,
        catchUp,
        weekendPolicy,
        amountMode,
        formula: null,
        remindDaysBefore,
      };
    }

    try {
      if (editing) {
        await updateRule.mutateAsync({ id: editing.id, ...payload });
        snackbar.show({ message: `${trimmedName} updated`, tone: 'income' });
      } else {
        await createRule.mutateAsync(payload);
        snackbar.show({ message: `${trimmedName} scheduled`, tone: 'income' });
      }
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not save that recurring rule'));
    }
  };

  const busy = createRule.isPending || updateRule.isPending;

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        if (step === 'pickAccount') {
          setStep('form');
          return;
        }
        onClose();
      }}
      height="88%"
      scroll={step === 'form'}
      title={step === 'pickAccount' ? 'Pick account' : editing ? `Edit ${editing.name}` : 'New recurring rule'}
      description={
        step === 'pickAccount'
          ? 'Select the ledger account for this leg.'
          : 'Configure frequency, splits or formula, and posting behaviour.'
      }
      footer={
        step === 'form' ? (
          <Button
            label={busy ? 'Saving…' : editing ? 'Save rule changes' : 'Create recurring rule'}
            loading={busy}
            disabled={busy}
            icon="repeat-outline"
            onPress={() => void save()}
            size="lg"
          />
        ) : undefined
      }
    >
      {step === 'pickAccount' ? (
        <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
          <TextField
            placeholder="Search accounts…"
            value={accountQuery}
            onChangeText={setAccountQuery}
            icon="search-outline"
            autoCorrect={false}
          />
          <ScrollView
            style={{ flex: 1, minHeight: 0 }}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
          >
            <Card padding={0}>
              {filteredAccounts.map((acc, idx) => (
                <ListItem
                  key={acc.id}
                  title={acc.name}
                  subtitle={`${acc.type.toLowerCase()}${acc.subType ? ` · ${acc.subType}` : ''}`}
                  icon="wallet-outline"
                  iconTone={colors.primary}
                  divider={idx < filteredAccounts.length - 1}
                  onPress={() => pickAccount(acc)}
                />
              ))}
            </Card>
          </ScrollView>
        </View>
      ) : (
        <View style={styles.formGap}>
          {!editing && !seed ? (
            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                RULE TYPE
              </Text>
              <SegmentedControl<'EXPENSE' | 'INCOME' | 'TRANSFER'>
                dense
                value={rulePreset}
                onChange={(kind) => {
                  setRulePreset(kind);
                  const bank = accounts.find((a) => a.type === 'ASSET') ?? null;
                  const expense = accounts.find((a) => a.type === 'EXPENSE') ?? null;
                  const income = accounts.find((a) => a.type === 'INCOME') ?? null;
                  const otherAsset = accounts.find((a) => a.type === 'ASSET' && a.id !== bank?.id) ?? null;
                  if (kind === 'INCOME') {
                    setRows([
                      nextRow({ accountId: bank?.id ?? null }),
                      nextRow({ accountId: income?.id ?? null }),
                    ]);
                  } else if (kind === 'TRANSFER') {
                    setRows([
                      nextRow({ accountId: otherAsset?.id ?? bank?.id ?? null }),
                      nextRow({ accountId: bank?.id ?? null }),
                    ]);
                  } else {
                    setRows([
                      nextRow({ accountId: expense?.id ?? null }),
                      nextRow({ accountId: bank?.id ?? null }),
                    ]);
                  }
                }}
                options={[
                  { value: 'EXPENSE', label: 'Expense / Bill' },
                  { value: 'INCOME', label: 'Income' },
                  { value: 'TRANSFER', label: 'Transfer / SIP' },
                ]}
              />
            </View>
          ) : null}

          <TextField label="Rule name" placeholder="e.g. House Rent, SIP, Salary" value={name} onChangeText={setName} />
          <TextField
            label="Ledger description (optional)"
            placeholder="Defaults to rule name"
            value={description}
            onChangeText={setDescription}
          />

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              FREQUENCY
            </Text>
            <View style={styles.chipWrap}>
              {FREQS.map((item) => (
                <Chip
                  key={item.value}
                  label={item.label}
                  compact
                  selected={freq === item.value}
                  onPress={() => setFreq(item.value)}
                />
              ))}
            </View>
          </View>

          {freq === 'WEEKLY' || freq === 'BIWEEKLY' ? (
            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                DAY OF WEEK
              </Text>
              <View style={styles.chipWrap}>
                {WEEKDAYS.map((day) => (
                  <Chip
                    key={day.value}
                    label={day.label}
                    compact
                    selected={weekday === day.value}
                    onPress={() => setWeekday(day.value)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {freq === 'MONTHLY_DAY' || freq === 'QUARTERLY' || freq === 'YEARLY' ? (
            <TextField
              label="Day of month (1–31)"
              keyboardType="number-pad"
              value={monthDay}
              onChangeText={(t) => setMonthDay(t.replace(/\D/g, '').slice(0, 2))}
            />
          ) : null}

          {freq === 'CUSTOM' ? (
            <TextField label="RRule" value={customRrule} onChangeText={setCustomRrule} placeholder="FREQ=MONTHLY;BYMONTHDAY=5" />
          ) : null}

          <View style={styles.cellsRow}>
            <View style={styles.flex}>
              <TextField label="Start date" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
            </View>
            <View style={styles.flex}>
              <TextField label="End date (optional)" value={endDate} onChangeText={setEndDate} placeholder="YYYY-MM-DD" />
            </View>
          </View>

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              AMOUNT MODE
            </Text>
            <SegmentedControl<AmountKind>
              dense
              value={amountMode}
              onChange={setAmountMode}
              options={[
                { value: 'FIXED', label: 'Fixed' },
                { value: 'ASK', label: 'Ask' },
                { value: 'FORMULA', label: 'Formula' },
              ]}
            />
          </View>

          {amountMode === 'FORMULA' ? (
            <Card padding={space.md} style={{ gap: space.sm }}>
              <SegmentedControl<FormulaKind>
                dense
                value={formulaKind}
                onChange={setFormulaKind}
                options={[
                  { value: 'PERCENT_OF_BALANCE', label: '% of balance' },
                  { value: 'INTEREST_ON_BALANCE', label: 'Interest p.a.' },
                ]}
              />
              <AccountSelectorBtn
                label="Balance source account"
                account={formulaAccountId ? accountById.get(formulaAccountId) : undefined}
                onPress={() => openAccountStep({ kind: 'formulaAccount' })}
              />
              <TextField
                label={formulaKind === 'INTEREST_ON_BALANCE' ? 'Annual rate (%)' : 'Percent (%)'}
                keyboardType="decimal-pad"
                value={formulaValue}
                onChangeText={(t) => setFormulaValue(sanitizeAmountInput(t))}
                suffix="%"
              />
              <AccountSelectorBtn
                label="Money in account"
                account={formulaDebitId ? accountById.get(formulaDebitId) : undefined}
                onPress={() => openAccountStep({ kind: 'formulaDebit' })}
              />
              <AccountSelectorBtn
                label="Money out account"
                account={formulaCreditId ? accountById.get(formulaCreditId) : undefined}
                onPress={() => openAccountStep({ kind: 'formulaCredit' })}
              />
              {estimateQuery.data ? (
                <Text variant="caption" tone="primary">
                  Estimated next amount:{' '}
                  {formatPaise(minor(estimateQuery.data.totalPaise), { currency, locale })}
                </Text>
              ) : null}
            </Card>
          ) : (
            <View style={styles.fieldGap}>
              <View style={styles.rowBetween}>
                <Text variant="eyebrow" tone="muted">
                  SPLITS · {balanced ? 'Balanced' : diff === 0n ? 'Enter amounts' : `Off by ${formatPaise(diff < 0n ? -diff : diff, { currency, locale })}`}
                </Text>
                {diff !== 0n && rows.some((r) => !r.debit && !r.credit) ? (
                  <Chip label="Balance remainder" compact onPress={autoBalanceRow} />
                ) : null}
              </View>

              {rows.map((row, idx) => {
                const acc = row.accountId ? accountById.get(row.accountId) : undefined;
                return (
                  <Card key={row.key} padding={space.md} style={{ gap: space.sm }}>
                    <View style={styles.rowBetween}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openAccountStep({ kind: 'row', key: row.key })}
                        style={[styles.inlineAccountBtn, { borderColor: colors.border, backgroundColor: colors.surfaceStrong }]}
                      >
                        <Ionicons name="wallet-outline" size={15} color={acc ? colors.primaryStrong : colors.mutedForeground} />
                        <Text variant="label" numberOfLines={1} style={styles.flex}>
                          {acc ? acc.name : `Pick account (${idx + 1})`}
                        </Text>
                        <Ionicons name="chevron-down" size={14} color={colors.mutedForeground} />
                      </Pressable>
                      {rows.length > 2 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove journal line ${idx + 1}`}
                          onPress={() => setRows((cur) => cur.filter((r) => r.key !== row.key))}
                          hitSlop={14}
                          style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Ionicons name="trash-outline" size={17} color={colors.expense} />
                        </Pressable>
                      ) : null}
                    </View>
                    <View style={styles.cellsRow}>
                      <View style={styles.flex}>
                        <TextField
                          label="Money in"
                          prefix={symbol}
                          placeholder="0.00"
                          keyboardType="decimal-pad"
                          value={row.debit}
                          onChangeText={(text) => {
                            const clean = sanitizeAmountInput(text);
                            setRows((cur) =>
                              cur.map((r) => (r.key === row.key ? { ...r, debit: clean, credit: clean ? '' : r.credit } : r)),
                            );
                          }}
                        />
                      </View>
                      <View style={styles.flex}>
                        <TextField
                          label="Money out"
                          prefix={symbol}
                          placeholder="0.00"
                          keyboardType="decimal-pad"
                          value={row.credit}
                          onChangeText={(text) => {
                            const clean = sanitizeAmountInput(text);
                            setRows((cur) =>
                              cur.map((r) => (r.key === row.key ? { ...r, credit: clean, debit: clean ? '' : r.debit } : r)),
                            );
                          }}
                        />
                      </View>
                    </View>
                  </Card>
                );
              })}

              <Button
                label="Add split line"
                variant="outline"
                size="sm"
                icon="add-circle-outline"
                onPress={() => setRows((cur) => [...cur, nextRow()])}
              />
            </View>
          )}

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              POSTING BEHAVIOUR
            </Text>
            <SegmentedControl
              dense
              value={mode}
              onChange={setMode}
              options={[
                { value: 'CONFIRM', label: 'Ask me first' },
                { value: 'AUTO_POST', label: 'Post automatically' },
              ]}
            />
          </View>

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              REMINDER NOTIFICATION
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {[
                { days: 0, label: 'Off' },
                { days: 1, label: '1 day before' },
                { days: 3, label: '3 days before' },
                { days: 7, label: '7 days before' },
              ].map((opt) => (
                <Chip
                  key={opt.days}
                  label={opt.label}
                  compact
                  selected={remindDaysBefore === opt.days}
                  onPress={() => setRemindDaysBefore(opt.days)}
                />
              ))}
            </View>
            <Text variant="caption" tone="muted">
              {remindDaysBefore === 0
                ? 'Muted for this rule. Ideal for daily rules or automatic income.'
                : `Notifies you ${remindDaysBefore} ${remindDaysBefore === 1 ? 'day' : 'days'} before each run.`}
            </Text>
          </View>

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              WEEKEND POLICY
            </Text>
            <SegmentedControl
              dense
              value={weekendPolicy}
              onChange={setWeekendPolicy}
              options={[
                { value: 'SAME', label: 'Same day' },
                { value: 'PREV_BUSINESS', label: 'Previous' },
                { value: 'NEXT_BUSINESS', label: 'Next' },
              ]}
            />
          </View>

          {upcomingPreview.length > 0 ? (
            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                NEXT DATES PREVIEW
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {upcomingPreview.map((iso) => (
                  <Chip key={iso} label={iso} compact />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

function AccountSelectorBtn({
  label,
  account,
  onPress,
}: {
  label: string;
  account?: Account;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.inlineAccountBtn,
        { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={styles.flex}>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <Text variant="label" numberOfLines={1} color={account ? colors.foreground : colors.mutedForeground}>
          {account ? account.name : 'Choose account…'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  formGap: { gap: space.md, paddingBottom: space.xl },
  fieldGap: { gap: space.xs },
  flex: { flex: 1, minWidth: 0 },
  chipRow: { flexDirection: 'row', gap: space.xs, paddingRight: space.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  cellsRow: { flexDirection: 'row', gap: space.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  inlineAccountBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
});
