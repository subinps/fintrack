import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ArrowRight, ArrowUpRight, Compass, Lightbulb, TriangleAlert, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { useDigest, useInsights } from '../hooks/useFinance';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { ProgressMeterBar, SectionPageHeader } from '@/components/system/SurfacePrimitives';
import { FIELD_HELP } from '@/lib/page-help';

const money = (value: string | number | null | undefined, { signed = false }: { signed?: boolean } = {}) => {
  const n = typeof value === 'string' ? Number(value) : value ?? 0;
  if (!Number.isFinite(n)) return '₹0';
  const sign = signed && n > 0 ? '+' : n < 0 ? '-' : '';
  return `${sign}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};

const compactMoney = (value: string | number | null | undefined, { signed = false }: { signed?: boolean } = {}) => {
  const n = typeof value === 'string' ? Number(value) : value ?? 0;
  if (!Number.isFinite(n)) return '₹0';
  return formatINR(n * 100, { compact: true, signed });
};

const monthName = (value: string) => {
  const date = new Date(`${value}-01T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

export function InsightsTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const insightsQuery = useInsights();
  const digestQuery = useDigest();
  const insights = insightsQuery.data?.insights ?? [];
  const digest = digestQuery.data;
  const warningCount = insights.filter((i) => i.tone === 'warning').length;
  const positiveCount = insights.filter((i) => i.tone === 'positive').length;

  return (
    <div className="space-y-6 pb-12">
      <SectionPageHeader
        eyebrow="Read the signal"
        liveLabel={warningCount > 0 ? `${warningCount} warning${warningCount === 1 ? '' : 's'}` : 'All signals clear'}
        title="Insights"
        info={<PageHelpButton pageKey="insights" label="Insights" />}
        description="A short, honest read of your month - savings rate, spending shifts, runway, and what needs a decision this week."
        stats={[
          {
            label: 'Active insights',
            value: String(insights.length),
            icon: <Lightbulb className="h-4 w-4" />,
            tone: 'primary',
            badge: 'This week',
          },
          {
            label: 'Needs review',
            value: String(warningCount),
            icon: <TriangleAlert className="h-4 w-4" />,
            tone: warningCount > 0 ? 'amber' : 'income',
            badge: warningCount > 0 ? 'Attention' : 'Calm',
          },
          {
            label: 'Positive shifts',
            value: String(positiveCount),
            icon: <ArrowUpRight className="h-4 w-4" />,
            tone: 'income',
          },
          {
            label: 'Digest net',
            value: digest ? compactMoney(digest.net, { signed: true }) : '-',
            icon: <Compass className="h-4 w-4" />,
            tone: digest && Number(digest.net) < 0 ? 'expense' : 'income',
            badge: digest ? monthName(digest.month) : undefined,
            info: <InfoButton label={FIELD_HELP.insightsRunway.label} summary={FIELD_HELP.insightsRunway.summary} example={FIELD_HELP.insightsRunway.example} align="end" />,
          },
        ]}
      />

      {insightsQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="h-36 rounded-panel" />
          ))}
        </div>
      ) : insightsQuery.isError ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-2 py-10">
            <TriangleAlert className="h-5 w-5 text-warning" />
            <p className="text-sm font-medium">Insights could not be built right now.</p>
            <Button variant="outline" size="sm" onClick={() => insightsQuery.refetch()}>Try again</Button>
          </CardContent>
        </Card>
      ) : insights.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-start gap-2 py-12">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
              <Lightbulb className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="text-lg font-semibold text-foreground">Two months of entries unlock insights</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Add this month’s income and a few expenses, and fynd.money starts comparing, spotting drift and estimating runway.
            </p>
            <Button size="sm" onClick={() => onNavigate?.('transactions')}>
              Add an entry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {insights.map((insight) => (
            <article
              key={insight.id}
              className={cn(
                'flex flex-col gap-3 rounded-[20px] border p-5 transition-all duration-150 hover:scale-[1.005]',
                insight.tone === 'warning'
                  ? 'ft-tint-amber'
                  : insight.tone === 'positive'
                    ? 'ft-tint-emerald'
                    : 'ft-tint-primary'
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold leading-snug text-foreground">{insight.title}</p>
                {insight.tone === 'warning' ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : insight.tone === 'positive' ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </div>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{insight.detail}</p>
              {insight.action && (
                <button
                  type="button"
                  onClick={() => onNavigate?.(insight.action!.tab)}
                  className="mt-auto inline-flex w-fit items-center gap-1 rounded-full border border-border/75 bg-card/90 px-3 py-1.5 text-[11px] font-semibold text-primary-strong transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {insight.action.label}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base">Monthly digest</CardTitle>
                <InfoButton label={FIELD_HELP.monthlyDigest.label} summary={FIELD_HELP.monthlyDigest.summary} />
              </div>
              <CardDescription>{digest ? monthName(digest.month) : 'This month'} in five lines.</CardDescription>
            </div>
            {digest?.changePercent !== null && digest?.changePercent !== undefined && (
              <Badge variant="outline" className={cn('gap-1 text-[10px]', digest.changePercent > 0 ? 'text-warning' : 'text-success')}>
                {digest.changePercent > 0 ? <ArrowUpRight className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                spending {digest.changePercent > 0 ? 'up' : 'down'} {Math.abs(digest.changePercent)}%
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {digestQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : digestQuery.isError || !digest ? (
            <p className="text-sm text-muted-foreground">The digest is not available right now.</p>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
              <div className="grid grid-cols-3 gap-2.5">
                <DigestStat label="In" value={money(digest.income)} tone="positive" />
                <DigestStat label="Out" value={money(digest.expense)} />
                <DigestStat label="Net" value={money(digest.net, { signed: true })} tone={Number(digest.net) >= 0 ? 'positive' : 'warning'} />
              </div>
              <div>
                <div className="mb-2.5 flex items-center gap-1.5">
                  <p className="eyebrow">Top categories</p>
                  <InfoButton
                    label="Top categories"
                    summary="Largest expense categories posted this calendar month, scaled against your highest spending category."
                  />
                </div>
                {digest.topCategories.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No expenses posted this month yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {digest.topCategories.map((category) => {
                      const max = Math.max(...digest.topCategories.map((item) => Number(item.amount)), 1);
                      return (
                        <li key={category.name} className="space-y-1">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="truncate text-foreground">{category.name}</span>
                            <span className="font-mono tabular-nums text-muted-foreground">{money(category.amount)}</span>
                          </div>
                          <ProgressMeterBar
                            pct={Math.max(4, (Number(category.amount) / max) * 100)}
                            tone="primary"
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DigestStat({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'neutral' | 'positive' | 'warning' }) {
  return (
    <div className="rounded-[14px] border border-border/80 bg-surface px-3.5 py-3">
      <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-[13px] font-semibold tabular-nums break-words sm:text-sm', tone === 'positive' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-foreground')}>
        {value}
      </p>
    </div>
  );
}
