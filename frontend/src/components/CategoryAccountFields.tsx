import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { accountCategoryKind, computeMonthlyEmi, type AccountCategoryKind } from '@/lib/categories';
import type { Account, AccountInputPayload } from '@/hooks/useQueries';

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
      loanPrincipalRupees: principalStr === '' ? null : principalStr,
      emi: strOrNull(terms.emi),
      emiRupees: strOrNull(terms.emi),
      dueDay: intOrNull(terms.dueDay),
    };
  }
  if (kind === 'credit-card') {
    return {
      creditLimit: strOrNull(terms.creditLimit),
      creditLimitRupees: strOrNull(terms.creditLimit),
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
  idPrefix?: string;
}

export function CategoryAccountFields({
  type,
  subType,
  terms,
  onChange,
  openingBalance = '',
  onOpeningBalanceChange,
  editMode = false,
  idPrefix = 'cat-field',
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
      <div className="space-y-3 rounded-lg border border-border bg-surface/50 p-3">
        <div>
          <p className="eyebrow">Loan terms</p>
          <p className="text-xs text-muted-foreground">
            Used to compute your EMI and next monthly instalment date.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-principal`}>Sanctioned Principal (₹)</Label>
            <Input
              id={`${idPrefix}-principal`}
              type="number"
              step="0.01"
              min="0"
              placeholder={openingBalance || '500000'}
              value={terms.loanPrincipal}
              onChange={(e) => set('loanPrincipal', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-rate`}>Interest Rate (% p.a.)</Label>
            <Input
              id={`${idPrefix}-rate`}
              type="number"
              step="0.01"
              min="0"
              max="100"
              placeholder="8.75"
              value={terms.interestRate}
              onChange={(e) => set('interestRate', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-tenure`}>Tenure (months)</Label>
            <Input
              id={`${idPrefix}-tenure`}
              type="number"
              min="1"
              max="600"
              placeholder="60"
              value={terms.tenureMonths}
              onChange={(e) => set('tenureMonths', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-dueday`}>Due Day (1–31)</Label>
            <Input
              id={`${idPrefix}-dueday`}
              type="number"
              min="1"
              max="31"
              placeholder="5"
              value={terms.dueDay}
              onChange={(e) => set('dueDay', e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-emi`}>Monthly EMI (₹, optional)</Label>
          <Input
            id={`${idPrefix}-emi`}
            type="number"
            step="0.01"
            min="0"
            placeholder={previewEmi ? `Auto: ₹${previewEmi.toLocaleString('en-IN')}` : 'Leave blank to compute from rate & tenure'}
            value={terms.emi}
            onChange={(e) => set('emi', e.target.value)}
          />
          {previewEmi !== null && (
            <p className="text-xs text-primary">
              Estimated EMI: ₹{previewEmi.toLocaleString('en-IN')}/mo
            </p>
          )}
        </div>
      </div>
    );
  }

  if (kind === 'credit-card') {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface/50 p-3">
        <div>
          <p className="eyebrow">Card cycle &amp; limit</p>
          <p className="text-xs text-muted-foreground">
            Tracks credit utilisation and upcoming payment due dates.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-limit`}>Credit Limit (₹)</Label>
            <Input
              id={`${idPrefix}-limit`}
              type="number"
              step="0.01"
              min="0"
              placeholder="150000"
              value={terms.creditLimit}
              onChange={(e) => set('creditLimit', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-apr`}>Interest Rate (% APR)</Label>
            <Input
              id={`${idPrefix}-apr`}
              type="number"
              step="0.01"
              min="0"
              max="100"
              placeholder="36"
              value={terms.interestRate}
              onChange={(e) => set('interestRate', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-stmtday`}>Statement Day (1–31)</Label>
            <Input
              id={`${idPrefix}-stmtday`}
              type="number"
              min="1"
              max="31"
              placeholder="20"
              value={terms.statementDay}
              onChange={(e) => set('statementDay', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-card-dueday`}>Due Day (1–31)</Label>
            <Input
              id={`${idPrefix}-card-dueday`}
              type="number"
              min="1"
              max="31"
              placeholder="5"
              value={terms.dueDay}
              onChange={(e) => set('dueDay', e.target.value)}
            />
          </div>
        </div>
      </div>
    );
  }

  // investment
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
    <div className="space-y-3 rounded-lg border border-border bg-surface/50 p-3">
      <div>
        <p className="eyebrow">Holding details</p>
        <p className="text-xs text-muted-foreground">
          Enter invested amount and quantity; purchase price is computed automatically.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-symbol`}>Ticker / Symbol (Optional)</Label>
        <Input
          id={`${idPrefix}-symbol`}
          placeholder="e.g., RELIANCE.NS, BTC-USD, AAPL"
          value={terms.symbol}
          onChange={(e) => set('symbol', e.target.value.toUpperCase())}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-amount`}>
            {editMode ? 'Cost Basis / Amount (₹)' : 'Invested Amount (₹)'}
          </Label>
          <Input
            id={`${idPrefix}-amount`}
            type="number"
            step="0.01"
            min="0"
            placeholder="24500.00"
            value={effectiveAmountStr}
            readOnly={editMode}
            disabled={editMode}
            onChange={(e) => set('investedAmount', e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-units`}>Quantity (Units)</Label>
          <Input
            id={`${idPrefix}-units`}
            type="number"
            step="any"
            min="0"
            placeholder="10"
            value={terms.units}
            onChange={(e) => set('units', e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-price`}>
          {editMode ? 'Avg Purchase Price / Unit (₹, computed)' : 'Purchase Price / Unit (₹, computed)'}
        </Label>
        <Input
          id={`${idPrefix}-price`}
          type="text"
          readOnly
          disabled
          placeholder="Auto (Amount / Quantity)"
          value={computedPrice ? `₹${computedPrice}` : ''}
          className="bg-muted/60 text-muted-foreground"
        />
        <p className="text-[11px] text-muted-foreground">
          {editMode
            ? 'Weighted average across purchases; adding more units updates this average.'
            : 'Interlinked with opening balance: Purchase price x Quantity = Invested amount.'}
        </p>
      </div>
    </div>
  );
}
