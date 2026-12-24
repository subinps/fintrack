import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Plus, Repeat, Trash2, Wand2, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatINR } from '@/lib/finance';
import { isLargeAmountPaise, maxAbsPaise } from '@/lib/money';
import { extractServerError, isLargeAmountConfirmation } from '@/lib/server-error';
import { DatePicker } from '@/components/system/DatePicker';
import { toast } from 'sonner';
import {
  useCreateRecurringRule,
  usePreviewRecurringDates,
  useRecurringEstimate,
  useUpdateRecurringRule,
  type RecurringAllocation,
  type RecurringFormula,
  type RecurringRule,
  type RecurringSuggestion,
  type RulePayload,
} from '../../hooks/useRecurring';
import {
  FORMULA_PRESETS,
  NTH,
  WEEKDAYS,
  blankRows,
  buildRRule,
  describeRRule,
  isMonthly,
  ruleAllocationBasis,
  ruleCreditAccount,
  ruleRows,
  parseIssue,
  parseSignedIssue,
  toPaise,
  toSignedPaise,
  toRupeeInput,
  type FrequencyKind,
  type SplitRow,
} from './model';

const todayISO = new Date().toISOString().slice(0, 10);

type AmountMode = 'FIXED' | 'ASK' | 'COMPUTED';
type FormulaKind = 'PERCENT_OF_BALANCE' | 'INTEREST_ON_BALANCE' | 'EXPRESSION';

interface EditorState {
  name: string;
  description: string;
  rows: SplitRow[];
  creditAccount: string;
  legacyAllocation: boolean;
  allocationBasis: 'PERCENT' | 'AMOUNT';
  kind: FrequencyKind;
  interval: number;
  weekday: string;
  monthDay: number;
  nth: string;
  month: number;
  custom: string;
  startDate: string;
  endDate: string;
  maxRuns: string;
  mode: 'AUTO_POST' | 'CONFIRM';
  catchUp: 'ALL' | 'LATEST' | 'SKIP';
  weekendPolicy: 'SAME' | 'PREV_BUSINESS' | 'NEXT_BUSINESS';
  amountMode: AmountMode;
  formulaKind: FormulaKind;
  formulaAccount: string;
  formulaPercent: string;
  formulaRate: string;
  dayCountBasis: number;
  expression: string;
  minAmount: string;
  maxAmount: string;
  total: string;
  remindDaysBefore: number;
}

const emptyEditor = (): EditorState => ({
  name: '',
  description: '',
  rows: blankRows(),
  creditAccount: '',
  legacyAllocation: false,
  allocationBasis: 'PERCENT',
  kind: 'MONTHLY_DAY',
  interval: 1,
  weekday: 'MO',
  monthDay: Number(todayISO.slice(8, 10)),
  nth: '1',
  month: Number(todayISO.slice(5, 7)),
  custom: 'FREQ=MONTHLY;BYMONTHDAY=1',
  startDate: todayISO,
  endDate: '',
  maxRuns: '',
  mode: 'AUTO_POST',
  catchUp: 'ALL',
  weekendPolicy: 'SAME',
  amountMode: 'FIXED',
  formulaKind: 'INTEREST_ON_BALANCE',
  formulaAccount: '',
  formulaPercent: '5',
  formulaRate: '6.5',
  dayCountBasis: 365,
  expression: 'balance * 6.5% / 365 * days',
  minAmount: '',
  maxAmount: '',
  total: '',
  remindDaysBefore: 0,
});

const errorText = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/** Day-count wording for the next-dates list, where the date itself is the left column. */
const relativeDays = (iso: string) => {
  const days = Math.round((new Date(`${iso}T00:00:00.000Z`).getTime() - Date.now()) / 86_400_000);
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
};

/** `balance` only resolves when the rule names an account to read it from. */
const readsBalance = (expression: string) => /\bbalance\b/i.test(expression);

const COMPUTE_LABEL: Record<FormulaKind, string> = {
  PERCENT_OF_BALANCE: 'Percent of an account balance',
  INTEREST_ON_BALANCE: 'Interest on an account balance',
  EXPRESSION: 'Custom formula',
};

export function RuleEditorDialog({
  open,
  onOpenChange,
  accounts,
  editing,
  seed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: { id: number; name: string; type: string }[];
  editing: RecurringRule | null;
  seed?: RecurringSuggestion | null;
}) {
  const [state, setState] = useState<EditorState>(emptyEditor);
  const createRule = useCreateRecurringRule();
  const updateRule = useUpdateRecurringRule();
  const preview = usePreviewRecurringDates();
  const [previewDates, setPreviewDates] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      const formula = editing.formula;
      setState({
        ...emptyEditor(),
        name: editing.name,
        description: editing.template.description,
        rows: ruleRows(editing),
        creditAccount: ruleCreditAccount(editing),
        legacyAllocation: Boolean(editing.allocation && editing.allocation.entries.length > 1),
        allocationBasis: ruleAllocationBasis(editing),
        kind: editing.rrule.includes('FREQ=DAILY')
          ? 'DAILY'
          : editing.rrule.includes('INTERVAL=2')
            ? 'BIWEEKLY'
            : editing.rrule.includes('FREQ=WEEKLY')
              ? 'WEEKLY'
              : editing.rrule.includes('BYMONTHDAY=-1')
                ? 'MONTHLY_LAST'
                : editing.rrule.includes('BYDAY=') && editing.rrule.includes('MO') && /BYDAY=-?\d/.test(editing.rrule)
                  ? 'MONTHLY_NTH'
                  : editing.rrule.includes('INTERVAL=3')
                    ? 'QUARTERLY'
                    : editing.rrule.includes('FREQ=YEARLY')
                      ? 'YEARLY'
                      : 'CUSTOM',
        custom: editing.rrule,
        startDate: editing.startDate,
        endDate: editing.endDate ?? '',
        maxRuns: editing.maxRuns ? String(editing.maxRuns) : '',
        mode: editing.mode,
        catchUp: editing.catchUp,
        weekendPolicy: editing.weekendPolicy,
        amountMode: editing.amountMode === 'FORMULA' ? 'COMPUTED' : editing.amountMode === 'ASK' ? 'ASK' : 'FIXED',
        formulaKind: formula?.kind ?? 'INTEREST_ON_BALANCE',
        formulaAccount: formula?.accountId ? String(formula.accountId) : '',
        formulaPercent: formula?.kind === 'PERCENT_OF_BALANCE' ? String(formula.percent) : '5',
        formulaRate: formula?.kind === 'INTEREST_ON_BALANCE' ? String(formula.annualRatePercent) : '6.5',
        dayCountBasis: (formula?.kind === 'INTEREST_ON_BALANCE' ? formula.dayCountBasis : null) ?? 365,
        expression: formula?.kind === 'EXPRESSION' ? formula.expression : 'balance * 6.5% / 365 * days',
        minAmount: formula?.minPaise ? toRupeeInput(formula.minPaise) : '',
        maxAmount: formula?.maxPaise ? toRupeeInput(formula.maxPaise) : '',
        remindDaysBefore: editing.remindDaysBefore,
      });
    } else if (seed) {
      setState({
        ...emptyEditor(),
        name: seed.description,
        description: seed.description,
        rows: seed.lines.map((line) => ({ accountId: String(line.accountId), mode: 'AMOUNT', amount: toRupeeInput(line.amountPaise), percent: '' })),
        kind: 'CUSTOM',
        custom: seed.rrule,
        startDate: seed.startDate,
      });
    } else {
      setState(emptyEditor());
    }
  }, [open, editing, seed]);

  const rrule = useMemo(
    () =>
      buildRRule(state.kind, {
        interval: state.interval,
        weekday: state.weekday,
        monthDay: state.monthDay,
        nth: state.nth,
        month: state.month,
        custom: state.custom,
      }),
    [state.kind, state.interval, state.weekday, state.monthDay, state.nth, state.month, state.custom]
  );

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      preview.mutate(
        { rrule, startDate: state.startDate, endDate: state.endDate || null, weekendPolicy: state.weekendPolicy },
        { onSuccess: (dates) => setPreviewDates(dates) }
      );
    }, 350);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rrule, state.startDate, state.endDate, state.weekendPolicy]);

  const isComputed = state.amountMode === 'COMPUTED';
  const totalPaise = Number(toPaise(state.total));
  const hasPercentRow = state.rows.some((row) => row.mode === 'PERCENT');
  const rowPaise = state.rows.map((row) =>
    row.mode === 'PERCENT'
      ? Math.round((totalPaise * Number(row.percent || '0')) / 100)
      : row.mode === 'BALANCE'
        ? 0
        : Number(toSignedPaise(row.amount))
  );
  const balanceIndex = state.rows.findIndex((row) => row.mode === 'BALANCE');
  const resolvedPaise = rowPaise.slice();
  if (balanceIndex >= 0 && !isComputed) {
    resolvedPaise[balanceIndex] = -resolvedPaise.reduce((sum, value, index) => (index === balanceIndex ? sum : sum + value), 0);
  }
  const total = resolvedPaise.reduce((sum, value) => sum + value, 0);
  const balanced = total === 0 && resolvedPaise.some((value) => value !== 0);
  const debitAccount = state.rows[0]?.accountId ?? '';

  const buildFormula = (): RecurringFormula | null => {
    if (!isComputed) return null;
    const minPaise = state.minAmount ? toPaise(state.minAmount) : undefined;
    const maxPaise = state.maxAmount ? toPaise(state.maxAmount) : undefined;
    if (state.formulaKind === 'INTEREST_ON_BALANCE') {
      return {
        kind: 'INTEREST_ON_BALANCE',
        accountId: Number(state.formulaAccount),
        annualRatePercent: Number(state.formulaRate || '0'),
        dayCountBasis: state.dayCountBasis,
        minPaise,
        maxPaise,
      };
    }
    if (state.formulaKind === 'PERCENT_OF_BALANCE') {
      return {
        kind: 'PERCENT_OF_BALANCE',
        accountId: Number(state.formulaAccount),
        percent: Number(state.formulaPercent || '0'),
        minPaise,
        maxPaise,
      };
    }
    return {
      kind: 'EXPRESSION',
      expression: state.expression.trim(),
      accountId: state.formulaAccount ? Number(state.formulaAccount) : null,
      minPaise,
      maxPaise,
    };
  };

  /** Only rules saved with a distribution keep one; edits to them stay intact until the user simplifies. */
  const buildAllocation = (): RecurringAllocation | null => {
    if (!isComputed || !state.legacyAllocation || state.rows.length < 2) return null;
    return {
      mode: state.allocationBasis,
      entries: state.rows.map((row) =>
        row.mode === 'BALANCE'
          ? { accountId: Number(row.accountId), rest: true }
          : state.allocationBasis === 'PERCENT'
            ? { accountId: Number(row.accountId), percent: Number(row.percent || '0') }
            : { accountId: Number(row.accountId), amountPaise: toPaise(row.amount) }
      ),
    };
  };

  /** A computed rule's amounts are placeholders: the total is unknown until the rule runs. */
  const formulaTemplate = () => {
    const description = state.description.trim() || state.name.trim() || 'Recurring entry';
    if (!state.legacyAllocation) {
      return {
        description,
        lines: [
          { accountId: Number(debitAccount), amountPaise: '100' },
          { accountId: Number(state.creditAccount || '0'), amountPaise: '-100' },
        ],
      };
    }
    const debits = state.rows.map((row) => ({
      accountId: Number(row.accountId),
      amountPaise:
        row.mode === 'BALANCE'
          ? '100'
          : state.allocationBasis === 'PERCENT'
            ? String(Math.max(1, Math.round(Number(row.percent || '0') * 100)))
            : toPaise(row.amount),
    }));
    const credit = -debits.reduce((sum, line) => sum + Number(line.amountPaise), 0);
    return {
      description,
      lines: [...debits, { accountId: Number(state.creditAccount || '0'), amountPaise: String(credit) }],
    };
  };

  const computedIssue = (): string | null => {
    if (state.formulaKind === 'EXPRESSION') {
      if (!state.expression.trim()) return 'Write the formula this rule posts';
      if (readsBalance(state.expression) && !state.formulaAccount) return 'Choose the account whose balance the formula reads';
    } else {
      if (!state.formulaAccount) return state.formulaKind === 'INTEREST_ON_BALANCE' ? 'Choose the account whose closing balance earns the interest' : 'Choose the account the percentage reads';
      if (state.formulaKind === 'INTEREST_ON_BALANCE' ? !(Number(state.formulaRate) > 0) : !(Number(state.formulaPercent) > 0)) {
        return state.formulaKind === 'INTEREST_ON_BALANCE' ? 'Enter an annual rate above zero' : 'Enter a percentage above zero';
      }
    }
    if (!state.creditAccount) return 'Choose the account that receives the total';
    if (parseIssue(state.minAmount) || parseIssue(state.maxAmount)) return parseIssue(state.minAmount) ?? parseIssue(state.maxAmount);
    if (state.legacyAllocation) {
      if (state.rows.some((row) => !row.accountId)) return 'Every account in the distribution needs an account';
      const badAlloc = state.rows.find((row) => row.mode === 'AMOUNT' && parseIssue(row.amount));
      if (badAlloc) return parseIssue(badAlloc.amount);
      return null;
    }
    if (!debitAccount) return 'Choose the account the amount is debited from';
    if (debitAccount === state.creditAccount) return 'Debit and credit need two different accounts';
    return null;
  };

  const fixedIssue = (): string | null => {
    const badAmount = state.rows.find((row) => row.mode === 'AMOUNT' && parseSignedIssue(row.amount));
    if (badAmount) return parseSignedIssue(badAmount.amount);
    if (hasPercentRow && parseIssue(state.total)) return parseIssue(state.total);
    if (state.rows.some((row) => !row.accountId)) return 'Every account needs to be chosen';
    if (state.rows.some((row) => row.mode === 'PERCENT' && !(Number(row.percent) > 0 && Number(row.percent) <= 100))) {
      return 'Percent shares need a share between 0 and 100';
    }
    if (hasPercentRow && !(totalPaise > 0)) return 'Enter the total that the percentages split';
    if (state.rows.some((row) => row.mode === 'AMOUNT' && (!row.amount || Boolean(parseSignedIssue(row.amount)))) || resolvedPaise.every((value) => value === 0)) {
      const badRow = state.rows.find((row) => row.mode === 'AMOUNT' && parseSignedIssue(row.amount));
      if (badRow) return parseSignedIssue(badRow.amount)!;
      return 'Every account needs an amount';
    }
    if (!balanced) return 'Debits and credits must add up to zero';
    return null;
  };

  const buildPayload = (): RulePayload | null => {
    if (isComputed) {
      if (computedIssue()) return null;
      return {
        name: state.name.trim(),
        template: formulaTemplate(),
        rrule,
        startDate: state.startDate,
        endDate: state.endDate || null,
        maxRuns: state.maxRuns ? Number(state.maxRuns) : null,
        mode: state.mode,
        catchUp: state.catchUp,
        weekendPolicy: state.weekendPolicy,
        amountMode: 'FORMULA',
        formula: buildFormula(),
        allocation: buildAllocation(),
        remindDaysBefore: state.remindDaysBefore,
      };
    }
    if (fixedIssue()) return null;
    return {
      name: state.name.trim(),
      template: {
        description: state.description.trim() || state.name.trim(),
        lines: state.rows.map((row, index) => ({ accountId: Number(row.accountId), amountPaise: String(resolvedPaise[index]) })),
      },
      rrule,
      startDate: state.startDate,
      endDate: state.endDate || null,
      maxRuns: state.maxRuns ? Number(state.maxRuns) : null,
      mode: state.mode,
      catchUp: state.catchUp,
      weekendPolicy: state.weekendPolicy,
      amountMode: state.amountMode === 'ASK' ? 'ASK' : 'FIXED',
      formula: null,
      allocation: null,
      remindDaysBefore: state.remindDaysBefore,
    };
  };

  const draft = useMemo(
    () =>
      open && isComputed && !computedIssue()
        ? {
            template: formulaTemplate(),
            amountMode: 'FORMULA' as const,
            formula: buildFormula(),
            allocation: buildAllocation(),
            rrule,
            startDate: state.startDate,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, isComputed, rrule, state]
  );
  const estimate = useRecurringEstimate(draft);

  const updateRow = (index: number, patch: Partial<SplitRow>) =>
    setState((current) => ({
      ...current,
      rows: current.rows.map((row, i) => {
        if (i === index) return { ...row, ...patch };
        if (patch.mode === 'BALANCE' && row.mode === 'BALANCE') return { ...row, mode: 'AMOUNT' };
        return row;
      }),
    }));

  const addRow = () => setState((current) => ({ ...current, rows: [...current.rows, { accountId: '', mode: 'AMOUNT', amount: '', percent: '' }] }));

  const removeRow = (index: number) =>
    setState((current) => ({ ...current, rows: current.rows.filter((_, i) => i !== index) }));

  const autoBalance = () => {
    setState((current) => {
      if (current.rows.length < 2) return current;
      const lastIndex = current.rows.length - 1;
      return {
        ...current,
        rows: current.rows.map((row, i) =>
          i === lastIndex ? { ...row, mode: 'BALANCE' } : row.mode === 'BALANCE' ? { ...row, mode: 'AMOUNT' } : row
        ),
      };
    });
  };

  /** Exactly one row can take the remainder. */
  const setRowMode = (index: number, mode: SplitRow['mode']) =>
    setState((current) => ({
      ...current,
      rows: current.rows.map((row, i) => {
        if (i === index) return { ...row, mode };
        return mode === 'BALANCE' && row.mode === 'BALANCE' ? { ...row, mode: 'AMOUNT' } : row;
      }),
    }));

  const simplifyAllocation = () =>
    setState((current) => ({
      ...current,
      legacyAllocation: false,
      rows: [{ accountId: current.rows[0]?.accountId ?? '', mode: 'BALANCE', amount: '', percent: '' }],
    }));

  const [largeConfirm, setLargeConfirm] = useState<number | null>(null);
  const largeConfirmedRef = useRef(false);

  const save = async () => {
    if (!state.name.trim()) {
      toast.error('Give the rule a name');
      return;
    }
    const issue = isComputed ? computedIssue() : fixedIssue();
    if (issue) {
      toast.error(issue);
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      toast.error('That rule is not complete yet');
      return;
    }
    // ₹10 lakh+ templates confirm at creation; occurrences inherit it.
    const largest = Number(maxAbsPaise(payload.template.lines.map((line) => line.amountPaise)));
    if (isLargeAmountPaise(largest) && !largeConfirmedRef.current) {
      setLargeConfirm(largest);
      return;
    }
    const withConfirm = largeConfirmedRef.current ? { ...payload, confirmLargeAmount: true } : payload;
    try {
      if (editing) {
        await updateRule.mutateAsync({ id: editing.id, ...withConfirm });
        toast.success('Rule updated');
      } else {
        await createRule.mutateAsync(withConfirm);
        toast.success('Recurring rule created');
      }
      onOpenChange(false);
    } catch (error) {
      const info = extractServerError(error, 'Could not save the rule');
      if (isLargeAmountConfirmation(info)) {
        setLargeConfirm(Number(info.amountPaise ?? largest) || largest);
        return;
      }
      toast.error(info.message);
    }
  };

  const busy = createRule.isPending || updateRule.isPending;
  const accountOptions = accounts.map((account) => (
    <SelectItem key={account.id} value={String(account.id)}>
      {account.name}
    </SelectItem>
  ));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent resizeKey="recurring-rule" className="@container max-h-[92vh] w-[min(940px,95vw)] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8">
            <Repeat className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            {editing ? 'Edit recurring rule' : 'New recurring rule'}
          </DialogTitle>
          <DialogDescription>Money moves on its own schedule. Set how the amount is worked out, then post it or approve each draft.</DialogDescription>
        </DialogHeader>

        <div className="grid min-w-0 gap-6 @[880px]:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="min-w-0 space-y-5">
            <div className="grid gap-4 @[560px]:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="rule-name">Rule name</Label>
                <Input id="rule-name" value={state.name} onChange={(event) => setState({ ...state, name: event.target.value })} placeholder="Flat rent" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-description">Transaction description</Label>
                <Input
                  id="rule-description"
                  value={state.description}
                  onChange={(event) => setState({ ...state, description: event.target.value })}
                  placeholder="Rent for {{date}}"
                />
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-surface/60 p-4">
              <Label>How should it post?</Label>
              <div className="grid gap-2 @[300px]:grid-cols-2">
                {(['AUTO_POST', 'CONFIRM'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setState({ ...state, mode, amountMode: mode === 'AUTO_POST' && state.amountMode === 'ASK' ? 'FIXED' : state.amountMode })}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      state.mode === mode ? 'border-primary/40 bg-primary-soft' : 'border-border hover:border-border-strong'
                    }`}
                    aria-pressed={state.mode === mode}
                  >
                    <span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
                      {mode === 'AUTO_POST' ? <Zap className="h-3.5 w-3.5" aria-hidden="true" /> : <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />}
                      {mode === 'AUTO_POST' ? 'Automatic' : 'Ask me'}
                    </span>
                    <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                      {mode === 'AUTO_POST' ? 'Posts straight to the ledger' : 'Creates a draft to approve'}
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <Label htmlFor="rule-amount-mode" className="text-[11px] text-muted-foreground">
                  Amount
                </Label>
                <Select value={state.amountMode} onValueChange={(value) => setState({ ...state, amountMode: value as AmountMode })}>
                  <SelectTrigger id="rule-amount-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FIXED">Fixed amount</SelectItem>
                    <SelectItem value="COMPUTED">Computed amount</SelectItem>
                    {state.mode === 'CONFIRM' ? <SelectItem value="ASK">Ask me for the amount when it runs</SelectItem> : null}
                  </SelectContent>
                </Select>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {isComputed
                    ? 'The amount is worked out when the rule runs, from a balance or a formula. The ledger only ever sees the result.'
                    : state.amountMode === 'ASK'
                      ? 'The amounts below are the defaults; you can change them when you approve the draft.'
                      : 'The amount is fixed. Amounts in the entry must add up to zero: positive is a debit, negative a credit.'}
                </p>
              </div>
            </div>

            {isComputed ? (
              <div className="space-y-4 rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="rule-compute">How to compute</Label>
                  <Select value={state.formulaKind} onValueChange={(value) => setState({ ...state, formulaKind: value as FormulaKind })}>
                    <SelectTrigger id="rule-compute" className="w-full sm:w-64" aria-label="Computation">
                      <SelectValue>{COMPUTE_LABEL[state.formulaKind]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(COMPUTE_LABEL) as FormulaKind[]).map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {COMPUTE_LABEL[kind]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-3 @[420px]:grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)]">
                  <div className="space-y-1.5">
                    <Label htmlFor="rule-formula-account" className="text-[11px] text-muted-foreground">
                      {state.formulaKind === 'INTEREST_ON_BALANCE' ? 'Closing balance of' : state.formulaKind === 'EXPRESSION' ? 'Balance read by the formula' : 'Balance of'}
                    </Label>
                    <Select value={state.formulaAccount} onValueChange={(value) => setState({ ...state, formulaAccount: value })}>
                      <SelectTrigger id="rule-formula-account">
                        <SelectValue placeholder="Account" />
                      </SelectTrigger>
                      <SelectContent>{accountOptions}</SelectContent>
                    </Select>
                  </div>
                  {state.formulaKind !== 'EXPRESSION' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-formula-rate" className="text-[11px] text-muted-foreground">
                        {state.formulaKind === 'INTEREST_ON_BALANCE' ? 'Annual rate' : 'Percent'}
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          id="rule-formula-rate"
                          className="text-right font-mono"
                          inputMode="decimal"
                          value={state.formulaKind === 'INTEREST_ON_BALANCE' ? state.formulaRate : state.formulaPercent}
                          onChange={(event) =>
                            setState({ ...state, [state.formulaKind === 'INTEREST_ON_BALANCE' ? 'formulaRate' : 'formulaPercent']: event.target.value })
                          }
                          placeholder={state.formulaKind === 'INTEREST_ON_BALANCE' ? '6.5' : '5'}
                        />
                        <span className="shrink-0 text-[12px] text-muted-foreground">{state.formulaKind === 'INTEREST_ON_BALANCE' ? '% p.a.' : '%'}</span>
                      </div>
                    </div>
                  ) : null}
                </div>

                {state.formulaKind === 'INTEREST_ON_BALANCE' ? (
                  <div className="grid gap-3 @[420px]:grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-day-basis" className="text-[11px] text-muted-foreground">
                        Days in a year
                      </Label>
                      <Select value={String(state.dayCountBasis)} onValueChange={(value) => setState({ ...state, dayCountBasis: Number(value) })}>
                        <SelectTrigger id="rule-day-basis">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="365">365</SelectItem>
                          <SelectItem value="360">360</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-interest-min" className="text-[11px] text-muted-foreground">
                        Floor (optional)
                      </Label>
                      <Input
                        id="rule-interest-min"
                        className="text-right font-mono"
                        inputMode="decimal"
                        value={state.minAmount}
                        onChange={(event) => setState({ ...state, minAmount: event.target.value })}
                        placeholder="No floor"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-interest-max" className="text-[11px] text-muted-foreground">
                        Cap (optional)
                      </Label>
                      <Input
                        id="rule-interest-max"
                        className="text-right font-mono"
                        inputMode="decimal"
                        value={state.maxAmount}
                        onChange={(event) => setState({ ...state, maxAmount: event.target.value })}
                        placeholder="No cap"
                      />
                    </div>
                  </div>
                ) : null}

                {state.formulaKind === 'EXPRESSION' ? (
                  <div className="space-y-2">
                    <Label htmlFor="rule-expression" className="text-[11px] text-muted-foreground">
                      Formula
                    </Label>
                    <Input
                      id="rule-expression"
                      className="font-mono text-[12px]"
                      value={state.expression}
                      onChange={(event) => setState({ ...state, expression: event.target.value })}
                      placeholder="balance * 6.5% / 365 * days"
                      spellCheck={false}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {FORMULA_PRESETS.map((preset) => (
                        <Button
                          key={preset.label}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px]"
                          onClick={() => setState({ ...state, expression: preset.expression })}
                        >
                          <Wand2 className="mr-1 h-3 w-3" aria-hidden="true" />
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>Insert:</span>
                      {['balance', 'days', '%', '(', ')', 'round()', 'min()', 'max()'].map((token) => (
                        <button
                          key={token}
                          type="button"
                          className="mono rounded border border-border px-1.5 py-0.5 text-[11px] text-foreground transition-colors hover:border-border-strong"
                          onClick={() => setState({ ...state, expression: `${state.expression}${token === '%' || token === ')' ? '' : ' '}${token}` })}
                        >
                          {token}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      <span className="mono">balance</span> is the closing balance of the account above, in rupees. <span className="mono">days</span> is the
                      number of days this run covers, so a daily rule is 1. Use <span className="mono">%</span> for shares
                      (<span className="mono">6.5%</span> is 0.065) and <span className="mono">round()</span> to round in rupees.
                    </p>
                  </div>
                ) : null}

                {state.formulaKind !== 'INTEREST_ON_BALANCE' ? (
                  <div className="grid gap-3 @[420px]:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-formula-min" className="text-[11px] text-muted-foreground">
                        Floor (optional)
                      </Label>
                      <Input
                        id="rule-formula-min"
                        className="text-right font-mono"
                        inputMode="decimal"
                        value={state.minAmount}
                        onChange={(event) => setState({ ...state, minAmount: event.target.value })}
                        placeholder="No floor"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-formula-max" className="text-[11px] text-muted-foreground">
                        Cap (optional)
                      </Label>
                      <Input
                        id="rule-formula-max"
                        className="text-right font-mono"
                        inputMode="decimal"
                        value={state.maxAmount}
                        onChange={(event) => setState({ ...state, maxAmount: event.target.value })}
                        placeholder="No cap"
                      />
                    </div>
                  </div>
                ) : null}

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {state.formulaKind === 'INTEREST_ON_BALANCE'
                    ? `Interest = closing balance × ${state.formulaRate || '0'}% ÷ ${state.dayCountBasis} × days since the previous run. A daily rule earns one day's interest per run.`
                    : state.formulaKind === 'PERCENT_OF_BALANCE'
                      ? `Each run posts ${state.formulaPercent || '0'}% of the closing balance.`
                      : 'The formula is worked out at run time; the preview on the right shows what the next run would post.'}
                </p>
              </div>
            ) : null}

            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Accounts in this entry</Label>
                {!isComputed ? (
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={autoBalance}>
                      Balance
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={addRow}>
                      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Account
                    </Button>
                  </div>
                ) : null}
              </div>

              {isComputed ? (
                state.legacyAllocation ? (
                  <div className="space-y-2">
                    <ul className="space-y-1.5">
                      {state.rows.map((row, index) => (
                        <li key={index} className="flex items-center justify-between gap-2 mono text-[12px]">
                          <span className="min-w-0 truncate text-foreground">
                            {accounts.find((account) => String(account.id) === row.accountId)?.name ?? 'Account'}
                          </span>
                          <span className="shrink-0 text-muted-foreground">
                            {row.mode === 'BALANCE' ? 'rest' : state.allocationBasis === 'PERCENT' ? `${row.percent || '0'}%` : formatINR(Number(toPaise(row.amount)))}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-muted-foreground">
                      This rule shares its total across {state.rows.length} accounts. Its total is credited to{' '}
                      {accounts.find((account) => String(account.id) === state.creditAccount)?.name ?? 'its credit account'}.
                    </p>
                    <Button type="button" variant="ghost" size="sm" onClick={simplifyAllocation}>
                      Use one debit and one credit account
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Select value={debitAccount} onValueChange={(value) => updateRow(0, { accountId: value })}>
                          <SelectTrigger className="w-full min-w-0 sm:w-auto sm:flex-1" aria-label="Debit account">
                            <SelectValue placeholder="Debit account" />
                          </SelectTrigger>
                          <SelectContent>{accountOptions}</SelectContent>
                        </Select>
                        <Input
                          readOnly
                          disabled
                          value="Variable"
                          aria-label="Debit amount"
                          className="w-28 text-right font-mono text-muted-foreground"
                        />
                        <span className="text-[11px] text-muted-foreground">debit</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select value={state.creditAccount} onValueChange={(value) => setState({ ...state, creditAccount: value })}>
                          <SelectTrigger className="w-full min-w-0 sm:w-auto sm:flex-1" aria-label="Credit account">
                            <SelectValue placeholder="Credit account" />
                          </SelectTrigger>
                          <SelectContent>{accountOptions}</SelectContent>
                        </Select>
                        <Input
                          readOnly
                          disabled
                          value="Variable"
                          aria-label="Credit amount"
                          className="w-28 text-right font-mono text-muted-foreground"
                        />
                        <span className="text-[11px] text-muted-foreground">credit</span>
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      The computed amount is debited from the first account and credited to the second, so both sides always match. A negative result mirrors the
                      entry.
                    </p>
                  </>
                )
              ) : (
                <div className="space-y-2">
                  {state.rows.map((row, index) => (
                    <div key={index} className="flex flex-wrap items-center gap-2">
                      <Select value={row.accountId} onValueChange={(value) => updateRow(index, { accountId: value })}>
                        <SelectTrigger className="w-full min-w-0 sm:w-auto sm:flex-1" aria-label={`Account for line ${index + 1}`}>
                          <SelectValue placeholder="Account" />
                        </SelectTrigger>
                        <SelectContent>{accountOptions}</SelectContent>
                      </Select>
                      <Select value={row.mode} onValueChange={(value) => setRowMode(index, value as SplitRow['mode'])}>
                        <SelectTrigger className="w-28" aria-label={`Basis for line ${index + 1}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="AMOUNT">Amount</SelectItem>
                          <SelectItem value="PERCENT">Percent</SelectItem>
                          <SelectItem value="BALANCE">Rest</SelectItem>
                        </SelectContent>
                      </Select>
                      {row.mode === 'AMOUNT' && (
                        <Input
                          inputMode="decimal"
                          className="w-32 text-right font-mono"
                          value={row.amount}
                          onChange={(event) => updateRow(index, { amount: event.target.value })}
                          placeholder="0.00"
                          aria-label={`Amount for line ${index + 1}`}
                        />
                      )}
                      {row.mode === 'PERCENT' && (
                        <div className="flex w-32 items-center gap-1">
                          <Input
                            inputMode="decimal"
                            className="text-right font-mono"
                            value={row.percent}
                            onChange={(event) => updateRow(index, { percent: event.target.value })}
                            placeholder="0"
                            aria-label={`Percent for line ${index + 1}`}
                          />
                          <span className="text-[12px] text-muted-foreground">%</span>
                        </div>
                      )}
                      {row.mode === 'BALANCE' && (
                        <span className="mono w-32 text-right text-[12px] text-muted-foreground" aria-label={`Rest for line ${index + 1}`}>
                          {formatINR(resolvedPaise[index])}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="ml-auto sm:ml-0"
                        aria-label={`Remove line ${index + 1}`}
                        onClick={() => removeRow(index)}
                        disabled={state.rows.length <= 2}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                  {hasPercentRow && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Label htmlFor="rule-total" className="text-[11px] text-muted-foreground">
                        Total to split
                      </Label>
                      <Input
                        id="rule-total"
                        inputMode="decimal"
                        className="w-32 text-right font-mono"
                        value={state.total}
                        onChange={(event) => setState({ ...state, total: event.target.value })}
                        placeholder="0.00"
                      />
                      <span className="text-[11px] text-muted-foreground">Percent shares come out of this; Rest takes what is left.</span>
                    </div>
                  )}
                  <p className={`mono text-[11px] ${balanced ? 'text-success' : 'text-muted-foreground'}`}>
                    {balanced
                      ? 'Balanced: debits and credits add up to zero'
                      : resolvedPaise.every((value) => value === 0)
                        ? 'Enter signed amounts that add up to zero: +amount is a debit, -amount is a credit (e.g. +100 and -100).'
                        : `Out by ${formatINR(Math.abs(total))} - debits (+) and credits (-) must add up to zero`}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
              <Label>Repeats</Label>
              <div className="grid gap-3 @[360px]:grid-cols-2">
                <Select value={state.kind} onValueChange={(value) => setState({ ...state, kind: value as FrequencyKind })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DAILY">Daily</SelectItem>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                    <SelectItem value="BIWEEKLY">Every 2 weeks</SelectItem>
                    <SelectItem value="MONTHLY_DAY">Monthly on a day</SelectItem>
                    <SelectItem value="MONTHLY_LAST">Monthly on the last day</SelectItem>
                    <SelectItem value="MONTHLY_NTH">Monthly on the Nth weekday</SelectItem>
                    <SelectItem value="QUARTERLY">Quarterly</SelectItem>
                    <SelectItem value="YEARLY">Yearly</SelectItem>
                    <SelectItem value="CUSTOM">Custom (RRULE)</SelectItem>
                  </SelectContent>
                </Select>

                {(state.kind === 'WEEKLY' || state.kind === 'BIWEEKLY') && (
                  <Select value={state.weekday} onValueChange={(value) => setState({ ...state, weekday: value })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((weekday) => (
                        <SelectItem key={weekday.value} value={weekday.value}>
                          {weekday.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {(isMonthly(state.kind) || state.kind === 'YEARLY') && (
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] text-muted-foreground">Day</span>
                    <Input
                      type="number"
                      min={1}
                      max={31}
                      className="font-mono"
                      value={state.monthDay}
                      onChange={(event) => setState({ ...state, monthDay: Number(event.target.value) })}
                    />
                  </div>
                )}

                {state.kind === 'MONTHLY_NTH' && (
                  <div className="flex gap-2">
                    <Select value={state.nth} onValueChange={(value) => setState({ ...state, nth: value })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {NTH.map((entry) => (
                          <SelectItem key={entry.value} value={entry.value}>
                            {entry.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={state.weekday} onValueChange={(value) => setState({ ...state, weekday: value })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {WEEKDAYS.map((weekday) => (
                          <SelectItem key={weekday.value} value={weekday.value}>
                            {weekday.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {state.kind === 'YEARLY' && (
                  <Input
                    type="number"
                    min={1}
                    max={12}
                    aria-label="Month"
                    className="font-mono"
                    value={state.month}
                    onChange={(event) => setState({ ...state, month: Number(event.target.value) })}
                  />
                )}

                {state.kind === 'CUSTOM' && (
                  <Input
                    className="font-mono text-[12px]"
                    value={state.custom}
                    onChange={(event) => setState({ ...state, custom: event.target.value })}
                    aria-label="Custom RRULE"
                  />
                )}
              </div>
              <p className="mono text-[11px] text-muted-foreground">{describeRRule(rrule)}</p>

              <div className="grid gap-3 @[480px]:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rule-start" className="text-[11px] text-muted-foreground">Starts</Label>
                  <DatePicker id="rule-start" label="Rule start date" value={state.startDate} onChange={(next) => setState({ ...state, startDate: next })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rule-end" className="text-[11px] text-muted-foreground">Ends (optional)</Label>
                  <DatePicker
                    id="rule-end"
                    label="Rule end date"
                    placeholder="Optional"
                    value={state.endDate}
                    onChange={(next) => setState({ ...state, endDate: next })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rule-max" className="text-[11px] text-muted-foreground">Max runs</Label>
                  <Input
                    id="rule-max"
                    type="number"
                    min={1}
                    placeholder="No limit"
                    value={state.maxRuns}
                    onChange={(event) => setState({ ...state, maxRuns: event.target.value })}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-5">
            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
              <Label>Posting</Label>
              <div className="grid gap-2">
                <Label className="text-[11px] text-muted-foreground">If a run is missed</Label>
                <Select value={state.catchUp} onValueChange={(value) => setState({ ...state, catchUp: value as EditorState['catchUp'] })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Post every missed run</SelectItem>
                    <SelectItem value="LATEST">Post only the latest</SelectItem>
                    <SelectItem value="SKIP">Skip missed runs</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label className="text-[11px] text-muted-foreground">When it lands on a weekend</Label>
                <Select
                  value={state.weekendPolicy}
                  onValueChange={(value) => setState({ ...state, weekendPolicy: value as EditorState['weekendPolicy'] })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SAME">Keep the same day</SelectItem>
                    <SelectItem value="PREV_BUSINESS">Previous business day</SelectItem>
                    <SelectItem value="NEXT_BUSINESS">Next business day</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="rule-remind" className="text-[11px] text-muted-foreground">
                  Remind me before
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="rule-remind"
                    type="number"
                    min={0}
                    max={60}
                    className="w-20 font-mono"
                    value={state.remindDaysBefore}
                    onChange={(event) => setState({ ...state, remindDaysBefore: Number(event.target.value) })}
                  />
                  <span className="text-[12px] text-muted-foreground">days</span>
                </div>
              </div>
            </div>

            {isComputed ? (
              <div className="rounded-xl border border-border bg-surface/60 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="eyebrow">What the next run posts</p>
                  {estimate.isFetching ? <span className="text-[11px] text-muted-foreground">Updating…</span> : null}
                </div>
                {estimate.error ? (
                  <p className="text-[12px] text-destructive">{errorText(estimate.error, 'Could not work out the amount')}</p>
                ) : computedIssue() ? (
                  <p className="text-[12px] text-muted-foreground">{computedIssue()}</p>
                ) : !estimate.data ? (
                  <div className="space-y-2">
                    <Skeleton className="h-7 w-32" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <p className="mono text-[22px] font-semibold text-foreground">{formatINR(Number(estimate.data.totalPaise), { decimals: 2 })}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(`${estimate.data.dueDate}T00:00:00.000Z`).toLocaleDateString('en-IN', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'UTC',
                        })}
                        {' · '}
                        {estimate.data.days === 1 ? '1 day' : `${estimate.data.days} days`}
                        {estimate.data.balancePaise ? ` · balance ${formatINR(Number(estimate.data.balancePaise))}` : ''}
                      </p>
                    </div>
                    <ul className="space-y-1.5 border-t border-border pt-3">
                      {estimate.data.lines.map((line) => (
                        <li key={`${line.accountId}-${line.side}`} className="flex items-center justify-between gap-2 mono text-[12px]">
                          <span className="min-w-0 truncate text-muted-foreground">
                            {line.side === 'DEBIT' ? '→' : '←'} {line.accountName}
                          </span>
                          <span className="shrink-0 text-foreground">{formatINR(Number(line.amountPaise), { decimals: 2 })}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-muted-foreground">Uses the balances saved right now; the posting recalculates when it runs.</p>
                  </div>
                )}
              </div>
            ) : null}

            <div className="rounded-xl border border-border bg-surface/60 p-4">
              <p className="eyebrow mb-3">Next dates</p>
              {preview.error ? (
                <p className="text-[12px] text-destructive">{errorText(preview.error, 'Could not work out the dates')}</p>
              ) : previewDates.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No dates yet - check the repeat settings.</p>
              ) : (
                <ol className="space-y-1.5">
                  {previewDates.slice(0, 5).map((date) => (
                    <li key={date} className="flex items-center justify-between mono text-[12px]">
                      <span className="text-foreground">
                        {new Date(`${date}T00:00:00.000Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
                      </span>
                      <span className="text-muted-foreground">{relativeDays(date)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>

        {largeConfirm !== null && (
          <div role="alertdialog" aria-label="Confirm large recurring amount" className="mt-3 space-y-2 rounded-control border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
            <p>This rule will post <strong>{formatINR(largeConfirm)}</strong> every run — at or above ₹10,00,000. Save it exactly as shown?</p>
            <span className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                autoFocus
                onClick={() => {
                  largeConfirmedRef.current = true;
                  setLargeConfirm(null);
                  void save();
                }}
              >
                Yes, save {formatINR(largeConfirm)} rule
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setLargeConfirm(null)}>
                Go back and check
              </Button>
            </span>
          </div>
        )}

        <DialogFooter className="mt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save rule' : 'Create rule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
