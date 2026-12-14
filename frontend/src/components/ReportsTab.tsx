import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowDownRight, ArrowUpRight, Download, FileText, Printer, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import api from '../lib/api';
import { useBalanceSheet, useCashFlow, useProfitAndLoss, useTrialBalance, type PnlLine, type StatementGroup } from '../hooks/useFinance';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { calendarDay } from '@/lib/utils';
import { DatePicker } from '@/components/system/DatePicker';

const money = (value: string | number | null | undefined) => {
  const n = typeof value === 'string' ? Number(value) : value ?? 0;
  if (!Number.isFinite(n)) return '₹0';
  return `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};

const signed = (value: string | number | null | undefined) => {
  const n = typeof value === 'string' ? Number(value) : value ?? 0;
  if (!Number.isFinite(n) || n === 0) return money(0);
  return `${n < 0 ? '−' : ''}${money(n)}`;
};

const iso = (date: Date) => date.toISOString().slice(0, 10);

const presets = () => {
  const now = new Date();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const startOfQuarter = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  return [
    { id: 'month', label: 'This month', from: iso(startOfMonth), to: iso(now) },
    { id: 'quarter', label: 'This quarter', from: iso(startOfQuarter), to: iso(now) },
    { id: 'year', label: 'This year', from: iso(startOfYear), to: iso(now) },
  ];
};

const saveBlob = (data: BlobPart, filename: string, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const prettyDate = (iso: string) => {
  const date = calendarDay(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

export function ReportsTab({ initialReport }: { initialReport?: { id: string; at: number } | null } = {}) {
  const rangePresets = useMemo(presets, []);
  const [preset, setPreset] = useState('month');
  const [from, setFrom] = useState(rangePresets[0].from);
  const [to, setTo] = useState(rangePresets[0].to);
  const [compare, setCompare] = useState(true);
  const [tab, setTab] = useState(initialReport?.id ?? 'pnl');

  useEffect(() => {
    if (initialReport?.id) setTab(initialReport.id);
  }, [initialReport]);

  const choose = (id: string) => {
    const chosen = rangePresets.find((item) => item.id === id);
    if (!chosen) return;
    setPreset(id);
    setFrom(chosen.from);
    setTo(chosen.to);
  };

  const exportRows = async (rows: (string | number)[][], name: string, format: 'csv' | 'xlsx' = 'csv') => {
    try {
      if (format === 'xlsx') {
        const response = await api.post('/reports/export-xlsx', { rows }, { responseType: 'blob' });
        saveBlob(response.data, `${name}-${to}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        toast.success('Excel workbook downloaded.');
        return;
      }
      const response = await api.post('/reports/export-csv', { rows }, { responseType: 'blob' });
      saveBlob(response.data, `${name}-${to}.csv`, 'text/csv');
      toast.success('CSV downloaded.');
    } catch {
      toast.error('Could not export that report.');
    }
  };

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="eyebrow">Statements</p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Reports</h1>
              <PageHelpButton pageKey="reports" label="Reports" className="mt-1" />
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Four statements built from your ledger the moment you load them. Pick a period, compare it with the one before, and export anything as Excel or CSV.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-border bg-card p-0.5">
              {rangePresets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => choose(item.id)}
                  aria-pressed={preset === item.id}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    preset === item.id ? 'bg-primary-soft text-primary-strong' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <DatePicker
                label="Period start"
                value={from}
                onChange={(next) => { setFrom(next); setPreset('custom'); }}
                className="h-9 w-[7.5rem] px-2.5 text-[11px]"
              />
              →
              <DatePicker
                label="Period end"
                value={to}
                onChange={(next) => { setTo(next); setPreset('custom'); }}
                className="h-9 w-[7.5rem] px-2.5 text-[11px]"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => window.print()} className="hidden sm:inline-flex">
              <Printer className="mr-1.5 h-3.5 w-3.5" /> Print
            </Button>
          </div>
        </div>
      </header>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-auto sm:overflow-visible">
          <TabsTrigger value="pnl">Profit and loss</TabsTrigger>
          <TabsTrigger value="balance">Balance sheet</TabsTrigger>
          <TabsTrigger value="cash">Cash flow</TabsTrigger>
          <TabsTrigger value="trial">Trial balance</TabsTrigger>
        </TabsList>

        <TabsContent value="pnl" className="mt-4">
          <PnlPanel from={from} to={to} compare={compare} setCompare={setCompare} onExport={exportRows} />
        </TabsContent>
        <TabsContent value="balance" className="mt-4">
          <BalancePanel asOf={to} onExport={exportRows} />
        </TabsContent>
        <TabsContent value="cash" className="mt-4">
          <CashPanel from={from} to={to} onExport={exportRows} />
        </TabsContent>
        <TabsContent value="trial" className="mt-4">
          <TrialPanel asOf={to} onExport={exportRows} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SectionHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function LineTable({ title, lines, groups, total, totalLabel, tone }: { title: string; lines: PnlLine[]; groups?: StatementGroup[]; total: string; totalLabel: string; tone: 'income' | 'expense' | 'neutral' }) {
  const blocks = groups && groups.length > 1 ? groups : null;
  return (
    <div>
      <p className="eyebrow mb-2">{title}</p>
      {lines.length === 0 ? (
        <p className="rounded-control border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          Nothing posted in this period.
        </p>
      ) : (
        <div className="overflow-hidden rounded-control border border-border">
          {blocks
            ? blocks.map((group) => (
                <div key={group.key} className="border-b border-border last:border-b-0">
                  <div className="flex items-center justify-between gap-3 bg-muted/40 px-3 py-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{group.label}</span>
                    <span className={cn('shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground', tone === 'income' && 'text-success/80')}>{signed(group.total)}</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {group.lines.map((line) => (
                      <li key={line.accountId} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="min-w-0 truncate text-sm text-foreground">{line.name}</span>
                        <span className={cn('shrink-0 whitespace-nowrap font-mono text-sm tabular-nums', tone === 'income' ? 'text-success' : 'text-foreground')}>
                          {signed(line.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            : (
                <ul className="divide-y divide-border">
                  {lines.map((line) => (
                    <li key={line.accountId} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="min-w-0 truncate text-sm text-foreground">{line.name}</span>
                      <span className={cn('shrink-0 whitespace-nowrap font-mono text-sm tabular-nums', tone === 'income' ? 'text-success' : 'text-foreground')}>
                        {signed(line.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
        </div>
      )}
      <div className="mt-2 flex items-center justify-between rounded-control border border-border-strong bg-muted/40 px-3 py-2 text-sm font-semibold">
        <span className="text-muted-foreground">{totalLabel}</span>
        <span className={cn('font-mono tabular-nums', tone === 'income' ? 'text-success' : 'text-foreground')}>{signed(total)}</span>
      </div>
    </div>
  );
}

function PnlPanel({ from, to, compare, setCompare, onExport }: { from: string; to: string; compare: boolean; setCompare: (value: boolean) => void; onExport: (rows: (string | number)[][], name: string, format?: 'csv' | 'xlsx') => void }) {
  const { data, isLoading, isError, refetch } = useProfitAndLoss(from, to, compare);

  if (isLoading) return <Skeleton className="h-96 w-full rounded-panel" />;
  if (isError || !data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-2 py-10">
          <FileText className="h-5 w-5 text-danger" />
          <p className="text-sm font-medium">The statement could not be built.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </CardContent>
      </Card>
    );
  }

  const net = Number(data.netProfit);
  const rows: (string | number)[][] = [
    ['Profit and loss', `${data.from} to ${data.to}`],
    ['Account', 'Amount (INR)'],
    ...data.income.map((line) => [line.name, Number(line.amount)]),
    ['Total income', Number(data.totalIncome)],
    ...data.expenses.map((line) => [line.name, Number(line.amount)]),
    ['Total expenses', Number(data.totalExpenses)],
    ['Net profit', net],
  ];

  return (
    <div className="space-y-4" data-report-root="">
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryTile label="Income" value={money(data.totalIncome)} tone="positive" delta={data.prior ? Number(data.totalIncome) - Number(data.prior.totalIncome) : null} />
        <SummaryTile label="Expenses" value={money(data.totalExpenses)} delta={data.prior ? Number(data.totalExpenses) - Number(data.prior.totalExpenses) : null} invert />
        <SummaryTile label="Net profit" value={signed(data.netProfit)} tone={net >= 0 ? 'positive' : 'warning'} hint={data.marginPercent === null ? undefined : `${data.marginPercent}% margin`} />
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="eyebrow">Profit and loss</p>
                <InfoButton
                  label="Profit and loss statement"
                  summary="Sums posted Income vs Expense account splits over the chosen date window. Toggle Compare to see changes against the immediately preceding period."
                />
              </div>
              <h2 className="mt-1 flex flex-wrap items-baseline gap-x-2 font-mono text-base font-semibold tabular-nums text-foreground">
                <span>{prettyDate(data.from)}</span>
                <span className="text-muted-foreground">→</span>
                <span>{prettyDate(data.to)}</span>
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.prior ? 'Compared with the previous period of equal length.' : 'Income less expenses, straight from your ledger.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print-hide">
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} className="h-3.5 w-3.5 rounded border-border accent-[hsl(var(--primary))]" />
                Compare
              </label>
              <Button variant="outline" size="sm" onClick={() => onExport(rows, 'profit-and-loss', 'xlsx')} title="Formatted .xlsx workbook">
                <Download className="mr-1.5 h-3.5 w-3.5" /> Excel
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onExport(rows, 'profit-and-loss')}>
                CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <LineTable title="Income by account" lines={data.income} groups={data.incomeGroups} total={data.totalIncome} totalLabel="Total income" tone="income" />
          <LineTable title="Expenses by account" lines={data.expenses} groups={data.expenseGroups} total={data.totalExpenses} totalLabel="Total expenses" tone="expense" />
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryTile({ label, value, tone = 'neutral', delta, hint, invert }: { label: string; value: string; tone?: 'neutral' | 'positive' | 'warning'; delta?: number | null; hint?: string; invert?: boolean }) {
  const good = delta === null || delta === undefined ? null : invert ? delta < 0 : delta > 0;
  return (
    <div className="rounded-panel border border-border bg-card p-4">
      <p className="eyebrow">{label}</p>
      <p className={cn('mt-1 font-mono text-xl font-semibold tabular-nums', tone === 'positive' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-foreground')}>
        {value}
      </p>
      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {delta !== null && delta !== undefined && Number.isFinite(delta) ? (
          <span className={cn('inline-flex items-center gap-0.5', good ? 'text-success' : 'text-warning')}>
            {delta >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {money(Math.abs(delta))} vs previous
          </span>
        ) : (
          <span>{hint ?? 'no comparison'}</span>
        )}
      </div>
    </div>
  );
}

function BalancePanel({ asOf, onExport }: { asOf: string; onExport: (rows: (string | number)[][], name: string, format?: 'csv' | 'xlsx') => void }) {
  const { data, isLoading, isError, refetch } = useBalanceSheet(asOf);
  if (isLoading) return <Skeleton className="h-96 w-full rounded-panel" />;
  if (isError || !data) {
    return (
      <Card><CardContent className="py-10"><p className="text-sm">The balance sheet could not be built.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Try again</Button></CardContent></Card>
    );
  }
  const rows: (string | number)[][] = [
    ['Balance sheet', `as of ${data.asOf}`],
    ['Assets', ...data.assets.map((line) => `${line.name}: ${line.amount}`)],
    ['Liabilities', ...data.liabilities.map((line) => `${line.name}: ${line.amount}`)],
    ['Equity', ...data.equity.map((line) => `${line.name}: ${line.amount}`)],
    ['Retained earnings', data.retainedEarnings],
    ['Total assets', data.totalAssets],
    ['Total liabilities and equity', data.totalLiabilitiesAndEquity],
  ];
  if (!data) {
    return null;
  }

  return (
    <div className="space-y-4" data-report-root="">
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="eyebrow">Balance sheet</p>
              <h2 className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">As at {prettyDate(data.asOf)}</h2>
              <p className="mt-1 text-xs text-muted-foreground">What you own, what you owe, and what is left for you.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print-hide">
              <Badge variant={data.balanced ? 'secondary' : 'destructive'} className="text-[10px]">
                {data.balanced ? 'balanced' : 'out of balance'}
              </Badge>
              <Button variant="outline" size="sm" onClick={() => onExport(rows, 'balance-sheet', 'xlsx')} title="Formatted .xlsx workbook">
                <Download className="mr-1.5 h-3.5 w-3.5" /> Excel
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onExport(rows, 'balance-sheet')}>
                CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <LineList title="Assets" lines={data.assets} groups={data.assetGroups} total={data.totalAssets} totalLabel="Total assets" />
          </div>
          <div className="space-y-4">
            <LineList title="Liabilities" lines={data.liabilities} groups={data.liabilityGroups} total={data.totalLiabilities} totalLabel="Total liabilities" />
            <LineList title="Equity" lines={data.equity} groups={data.equityGroups} total={data.totalEquity} extra={{ label: 'Retained earnings', value: data.retainedEarnings }} total2={data.totalLiabilitiesAndEquity} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function LineList({ title, lines, groups, total, totalLabel, extra, total2 }: { title: string; lines: PnlLine[]; groups?: StatementGroup[]; total: string; totalLabel?: string; extra?: { label: string; value: string }; total2?: string }) {
  const blocks = groups && groups.length > 1 ? groups : null;
  return (
    <div>
      <p className="eyebrow mb-2">{title}</p>
      <div className="overflow-hidden rounded-control border border-border">
        {lines.length === 0 && <p className="px-3 py-4 text-xs text-muted-foreground">Nothing here yet.</p>}
        {blocks
          ? blocks.map((group) => (
              <div key={group.key} className="border-b border-border last:border-b-0">
                <div className="flex items-center justify-between gap-3 bg-muted/40 px-3 py-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{group.label}</span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground">{signed(group.total)}</span>
                </div>
                <ul className="divide-y divide-border">
                  {group.lines.map((line) => (
                    <li key={line.accountId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 truncate text-foreground">{line.name}</span>
                      <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-foreground">{signed(line.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          : (
              <ul className="divide-y divide-border">
                {lines.map((line) => (
                  <li key={line.accountId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-foreground">{line.name}</span>
                    <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-foreground">{signed(line.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
        {extra && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-muted-foreground">{extra.label}</span>
            <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-foreground">{signed(extra.value)}</span>
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between rounded-control border border-border-strong bg-muted/40 gap-3 px-3 py-2 text-sm font-semibold">
        <span className="min-w-0 truncate text-muted-foreground">{total2 ? 'Total liabilities & equity' : totalLabel ?? 'Total'}</span>
        <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-foreground">{money(total2 ?? total)}</span>
      </div>
    </div>
  );
}

function CashPanel({ from, to, onExport }: { from: string; to: string; onExport: (rows: (string | number)[][], name: string, format?: 'csv' | 'xlsx') => void }) {
  const { data, isLoading, isError, refetch } = useCashFlow(from, to);
  if (isLoading) return <Skeleton className="h-96 w-full rounded-panel" />;
  if (isError || !data) {
    return <Card><CardContent className="py-10"><p className="text-sm">The cash flow statement could not be built.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Try again</Button></CardContent></Card>;
  }
  const rows: (string | number)[][] = [
    ['Cash flow', `${data.from} to ${data.to}`],
    ['Opening balance', data.opening],
    ['Operating', data.operating.net],
    ['Investing', data.investing.net],
    ['Financing', data.financing.net],
    ['Net change', data.net],
    ['Closing balance', data.closing],
  ];
  return (
    <div className="space-y-4" data-report-root="">
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryTile label="Opening cash" value={money(data.opening)} />
        <SummaryTile label="Net change" value={signed(data.net)} tone={Number(data.net) >= 0 ? 'positive' : 'warning'} />
        <SummaryTile label="Closing cash" value={money(data.closing)} />
      </div>
      <Card>
        <CardHeader className="pb-2">
          <SectionHeader
            title={`Cash flow · ${data.from} → ${data.to}`}
            description="Only accounts holding liquid cash. Investments count as investing, borrowings as financing."
            action={
              <div className="flex items-center gap-2 print-hide">
                <Button variant="outline" size="sm" onClick={() => onExport(rows, 'cash-flow', 'xlsx')} title="Formatted .xlsx workbook"><Download className="mr-1.5 h-3.5 w-3.5" /> Excel</Button>
                <Button variant="ghost" size="sm" onClick={() => onExport(rows, 'cash-flow')}>CSV</Button>
              </div>
            }
          />
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-3">
          <CashSection title="Operating" section={data.operating} />
          <CashSection title="Investing" section={data.investing} />
          <CashSection title="Financing" section={data.financing} />
        </CardContent>
      </Card>
    </div>
  );
}

function CashSection({ title, section }: { title: string; section: { inflow: string; outflow: string; net: string; items: { name: string; amount: string }[] } }) {
  return (
    <div>
      <p className="eyebrow mb-2">{title}</p>
      <ul className="divide-y divide-border rounded-control border border-border">
        {section.items.length === 0 && <li className="px-3 py-4 text-xs text-muted-foreground">No movement.</li>}
        {section.items.map((item) => (
          <li key={item.name} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="truncate text-foreground">{item.name}</span>
            <span className={cn('font-mono tabular-nums', Number(item.amount) < 0 ? 'text-foreground' : 'text-success')}>{signed(item.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t border-border-strong pt-2 text-sm font-semibold">
        <span className="text-muted-foreground">Net</span>
        <span className={cn('font-mono tabular-nums', Number(section.net) < 0 ? 'text-warning' : 'text-success')}>{signed(section.net)}</span>
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">
        in {money(section.inflow)} · out {money(section.outflow)}
      </p>
    </div>
  );
}

function TrialPanel({ asOf, onExport }: { asOf: string; onExport: (rows: (string | number)[][], name: string, format?: 'csv' | 'xlsx') => void }) {
  const { data, isLoading, isError, refetch } = useTrialBalance(asOf);
  if (isLoading) return <Skeleton className="h-96 w-full rounded-panel" />;
  if (isError || !data) {
    return <Card><CardContent className="py-10"><p className="text-sm">The trial balance could not be built.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Try again</Button></CardContent></Card>;
  }
  const rows: (string | number)[][] = [['Account', 'Type', 'Debit', 'Credit'], ...data.rows.map((row) => [row.name, row.type, Number(row.debit), Number(row.credit)]), ['Total', '', Number(data.totalDebit), Number(data.totalCredit)]];
  return (
    <Card data-report-root="">
      <CardHeader className="pb-2">
        <SectionHeader
          title={`Trial balance · ${data.asOf}`}
          description="Every account at a glance. Debits and credits must agree."
          action={
            <div className="flex items-center gap-2">
              <Badge variant={data.balanced ? 'secondary' : 'destructive'} className="gap-1 text-[10px]">
                <Scale className="h-3 w-3" /> {data.balanced ? 'in balance' : 'does not balance'}
              </Badge>
              <Button variant="outline" size="sm" onClick={() => onExport(rows, 'trial-balance', 'xlsx')} title="Formatted .xlsx workbook"><Download className="mr-1.5 h-3.5 w-3.5" /> Excel</Button>
              <Button variant="ghost" size="sm" onClick={() => onExport(rows, 'trial-balance')}>CSV</Button>
            </div>
          }
        />
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-control border border-border sm:hidden">
          <ul className="divide-y divide-border">
            {data.rows.map((row) => {
              const debit = Number(row.debit);
              return (
                <li key={row.accountId} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-foreground">{row.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{row.type}</p>
                  </div>
                  <p className="shrink-0 whitespace-nowrap text-right font-mono text-sm tabular-nums text-foreground">
                    {debit ? money(row.debit) : money(row.credit)}
                    <span className="ml-1 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{debit ? 'Dr' : 'Cr'}</span>
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-border-strong bg-surface/60 px-3 py-2 font-semibold">
            <span className="text-xs text-muted-foreground">Total Dr / Cr</span>
            <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums">{money(data.totalDebit)} / {money(data.totalCredit)}</span>
          </div>
        </div>
        <div className="hidden overflow-x-auto rounded-control border border-border sm:block">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="bg-surface text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Account</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 text-right font-medium">Debit</th>
                <th className="px-3 py-2 text-right font-medium">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((row) => (
                <tr key={row.accountId}>
                  <td className="px-3 py-2 text-foreground">{row.name}</td>
                  <td className="px-3 py-2 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{row.type}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{Number(row.debit) ? money(row.debit) : '-'}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{Number(row.credit) ? money(row.credit) : '-'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border-strong bg-surface/60 font-semibold">
              <tr>
                <td className="px-3 py-2" colSpan={2}>Total</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(data.totalDebit)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(data.totalCredit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
