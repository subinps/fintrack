import type { RecurringRule } from '../../hooks/useRecurring';
import { parseRupeesToPaiseDetailed, parseRupeesToPaiseString, PARSE_RUPEES_MESSAGES } from '@/lib/money';

export const WEEKDAYS = [
  { value: 'MO', label: 'Monday' },
  { value: 'TU', label: 'Tuesday' },
  { value: 'WE', label: 'Wednesday' },
  { value: 'TH', label: 'Thursday' },
  { value: 'FR', label: 'Friday' },
  { value: 'SA', label: 'Saturday' },
  { value: 'SU', label: 'Sunday' },
];

export const NTH = [
  { value: '1', label: '1st' },
  { value: '2', label: '2nd' },
  { value: '3', label: '3rd' },
  { value: '4', label: '4th' },
  { value: '-1', label: 'Last' },
];

export type FrequencyKind =
  | 'DAILY'
  | 'WEEKLY'
  | 'BIWEEKLY'
  | 'MONTHLY_DAY'
  | 'MONTHLY_LAST'
  | 'MONTHLY_NTH'
  | 'QUARTERLY'
  | 'YEARLY'
  | 'CUSTOM';

export const isMonthly = (kind: FrequencyKind) => ['MONTHLY_DAY', 'MONTHLY_LAST', 'MONTHLY_NTH', 'QUARTERLY'].includes(kind);

export function buildRRule(kind: FrequencyKind, options: {
  interval: number;
  weekday: string;
  monthDay: number;
  nth: string;
  month: number;
  custom: string;
}): string {
  switch (kind) {
    case 'DAILY':
      return `FREQ=DAILY;INTERVAL=${Math.max(1, options.interval)}`;
    case 'WEEKLY':
      return `FREQ=WEEKLY;INTERVAL=${Math.max(1, options.interval)};BYDAY=${options.weekday}`;
    case 'BIWEEKLY':
      return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${options.weekday}`;
    case 'MONTHLY_DAY':
      return `FREQ=MONTHLY;BYMONTHDAY=${Math.min(31, Math.max(1, options.monthDay))}`;
    case 'MONTHLY_LAST':
      return 'FREQ=MONTHLY;BYMONTHDAY=-1';
    case 'MONTHLY_NTH':
      return `FREQ=MONTHLY;BYDAY=${options.nth}${options.weekday}`;
    case 'QUARTERLY':
      return `FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=${Math.min(31, Math.max(1, options.monthDay))}`;
    case 'YEARLY':
      return `FREQ=YEARLY;BYMONTH=${options.month};BYMONTHDAY=${Math.min(31, Math.max(1, options.monthDay))}`;
    case 'CUSTOM':
    default:
      return options.custom.replace(/^RRULE:/i, '');
  }
}

export function describeRRule(rrule: string): string {
  const upper = rrule.toUpperCase();
  if (upper.includes('FREQ=DAILY')) return upper.includes('INTERVAL=1') || !upper.includes('INTERVAL') ? 'Every day' : `Every ${upper.match(/INTERVAL=(\d+)/)?.[1]} days`;
  if (upper.includes('FREQ=WEEKLY')) {
    const day = upper.match(/BYDAY=([A-Z]{2})/)?.[1];
    const label = WEEKDAYS.find((weekday) => weekday.value === day)?.label ?? '';
    if (upper.includes('INTERVAL=2')) return `Every other ${label || 'week'}`;
    return label ? `Every ${label}` : 'Every week';
  }
  if (upper.includes('FREQ=MONTHLY')) {
    if (upper.includes('BYMONTHDAY=-1')) return upper.includes('INTERVAL=3') ? 'Quarterly, last day' : 'Monthly, last day';
    const nth = upper.match(/BYDAY=(-?\d)([A-Z]{2})/);
    if (nth) return `Monthly, ${NTH.find((entry) => entry.value === nth[1])?.label} ${WEEKDAYS.find((entry) => entry.value === nth[2])?.label}`;
    const day = upper.match(/BYMONTHDAY=(\d+)/)?.[1];
    if (upper.includes('INTERVAL=3')) return `Quarterly on day ${day ?? ''}`.trim();
    return day ? `Monthly on day ${day}` : 'Every month';
  }
  if (upper.includes('FREQ=YEARLY')) return 'Every year';
  return rrule;
}

export const toRupeeInput = (paise: string) => {
  const value = Number(paise) / 100;
  return Number.isFinite(value) ? String(value) : '0';
};

/**
 * Rupee field → paise string via the shared strict parser.
 * Unparseable input yields '0' for display math only; save-time validation
 * (parseIssue) blocks it from ever being sent.
 */
export const toPaise = (rupees: string) => parseRupeesToPaiseString(rupees) ?? '0';

/**
 * Signed rupee field → paise string for balanced journal lines where positive
 * is a debit and negative (`-` or Unicode `−`) is a credit.
 */
export const toSignedPaise = (rupees: string): string => {
  const cleaned = rupees.trim().replace(/^([₹\s]*)/, '');
  if (!cleaned) return '0';
  const signChar = cleaned[0];
  if (signChar === '-' || signChar === '\u2212') {
    const abs = parseRupeesToPaiseString(cleaned.slice(1));
    return abs && abs !== '0' ? `-${abs}` : '0';
  }
  const unsigned = signChar === '+' ? cleaned.slice(1) : cleaned;
  return parseRupeesToPaiseString(unsigned) ?? '0';
};

export const parseSignedIssue = (rupees: string): string | null => {
  const cleaned = rupees.trim().replace(/^([₹\s]*)/, '');
  if (!cleaned) return null;
  const unsigned =
    cleaned[0] === '-' || cleaned[0] === '\u2212' || cleaned[0] === '+'
      ? cleaned.slice(1)
      : cleaned;
  if (!unsigned.trim()) return 'Enter a valid amount';
  const parsed = parseRupeesToPaiseDetailed(unsigned);
  return parsed.ok ? null : PARSE_RUPEES_MESSAGES[parsed.reason];
};

export const parseIssue = (rupees: string): string | null => {
  if (!rupees.trim()) return null;
  const parsed = parseRupeesToPaiseDetailed(rupees);
  return parsed.ok ? null : PARSE_RUPEES_MESSAGES[parsed.reason];
};

export const nextDateLabel = (iso: string) => {
  const date = new Date(`${iso}T00:00:00.000Z`);
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const days = Math.round((date.getTime() - start.getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 0 && days < 31) return `In ${days} days`;
  if (days < 0) return `${Math.abs(days)} days ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export interface SplitRow {
  accountId: string;
  mode: 'AMOUNT' | 'PERCENT' | 'BALANCE';
  amount: string;
  percent: string;
}

export const blankRows = (): SplitRow[] => [
  { accountId: '', mode: 'AMOUNT', amount: '', percent: '' },
  { accountId: '', mode: 'AMOUNT', amount: '', percent: '' },
];

export const isDebit = (paise: string) => Number(paise) > 0;

/** Turns a saved rule back into editor rows: distribution entries when it has one, template lines otherwise. */
export function ruleRows(rule: RecurringRule): SplitRow[] {
  if (rule.amountMode === 'FORMULA') {
    if (rule.allocation) {
      return rule.allocation.entries.map((entry) => ({
        accountId: String(entry.accountId),
        mode: entry.rest ? 'BALANCE' : rule.allocation!.mode,
        amount: entry.amountPaise ? toRupeeInput(entry.amountPaise) : '',
        percent: entry.percent !== undefined && entry.percent !== null ? String(entry.percent) : '',
      }));
    }
    const debits = rule.template.lines.filter((line) => isDebit(line.amountPaise));
    if (debits.length >= 1) {
      return debits.map((line) => ({ accountId: String(line.accountId), mode: 'BALANCE', amount: '', percent: '' }));
    }
  }
  return rule.template.lines.map((line) => ({
    accountId: String(line.accountId),
    mode: 'AMOUNT',
    amount: toRupeeInput(line.amountPaise),
    percent: '',
  }));
}

/** The single crediting line of a formula rule: where the computed total lands. */
export const ruleCreditAccount = (rule: RecurringRule) =>
  String(rule.template.lines.find((line) => !isDebit(line.amountPaise))?.accountId ?? '');

export const ruleAllocationBasis = (rule: RecurringRule): 'PERCENT' | 'AMOUNT' => rule.allocation?.mode ?? 'PERCENT';

/** A formula rule saved before distributions existed shares its total in proportion to the template amounts. */
export const isProportional = (rule: RecurringRule) =>
  rule.amountMode === 'FORMULA' && !rule.allocation && rule.template.lines.filter((line) => isDebit(line.amountPaise)).length > 1;

type NamedAccount = { id: number; name: string };

/** The computation of a rule in words: what it works out, and who it touches. */
export function formulaSummary(rule: RecurringRule, accounts: NamedAccount[]): string | null {
  if (rule.amountMode !== 'FORMULA' || !rule.formula) return null;
  const name = (id: number) => accounts.find((account) => account.id === id)?.name ?? 'account';
  const base =
    rule.formula.kind === 'INTEREST_ON_BALANCE'
      ? `${rule.formula.annualRatePercent}% p.a. on ${name(rule.formula.accountId)}`
      : rule.formula.kind === 'PERCENT_OF_BALANCE'
        ? `${rule.formula.percent}% of ${name(rule.formula.accountId)}`
        : `${rule.formula.expression}${rule.formula.accountId ? ` on ${name(rule.formula.accountId)}` : ''}`;
  if (rule.allocation) {
    const parts = rule.allocation.entries.map((entry) => {
      const share = entry.rest
        ? 'rest'
        : rule.allocation!.mode === 'PERCENT'
          ? `${entry.percent}%`
          : `${(Number(entry.amountPaise ?? 0) / 100).toFixed(2)}`;
      return `${share} ${name(entry.accountId)}`;
    });
    return `${base} → ${parts.join(' · ')}`;
  }
  const debit = rule.template.lines.find((line) => isDebit(line.amountPaise));
  const credit = rule.template.lines.find((line) => !isDebit(line.amountPaise));
  if (debit && credit) return `${base} · debit ${name(debit.accountId)} · credit ${name(credit.accountId)}`;
  return base;
}

/** Formulations offered in the editor, filled into the expression box with one click. */
export const FORMULA_PRESETS = [
  { label: 'Interest at 6.5% p.a.', expression: 'balance * 6.5% / 365 * days' },
  { label: '1% of the balance', expression: 'balance * 1%' },
  { label: 'Interest, rounded to the rupee', expression: 'round(balance * 6.5% / 365 * days)' },
];
