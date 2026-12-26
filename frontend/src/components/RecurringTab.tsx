import { useMemo, useState } from 'react';
import {
  CalendarClock,
  ChevronRight,
  CirclePause,
  CirclePlay,
  History,
  Pencil,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { InteractiveAreaChart } from '@/components/charts/InteractiveAreaChart';
import { SectionHeading } from '@/components/overview/primitives';
import { formatINR } from '@/lib/finance';
import { useGetAccounts } from '../hooks/useQueries';
import {
  useDeleteRecurringRule,
  useRecurringAction,
  useRecurringForecast,
  useRecurringOccurrences,
  useRecurringRules,
  useRecurringSuggestions,
  type RecurringRule,
  type RecurringSuggestion,
} from '../hooks/useRecurring';
import { toast } from 'sonner';
import { PageHelpButton } from '@/components/system/PageGuide';
import { RuleEditorDialog } from './recurring/RuleEditorDialog';
import { describeRRule, formulaSummary, nextDateLabel } from './recurring/model';

function StatusPill({ active }: { active: boolean }) {
  return (
    <Badge variant={active ? 'default' : 'secondary'} className="gap-1 font-mono text-[10px] uppercase tracking-[0.08em]">
      <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-success' : 'bg-muted-foreground'}`} aria-hidden="true" />
      {active ? 'Active' : 'Paused'}
    </Badge>
  );
}

function OccurrenceHistoryDialog({ ruleId, onClose }: { ruleId: string | null; onClose: () => void }) {
  const { data, isLoading } = useRecurringOccurrences(ruleId);
  return (
    <Dialog open={Boolean(ruleId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] w-[min(720px,95vw)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Run history</DialogTitle>
          <DialogDescription>Every occurrence this rule generated, newest first.</DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : (data?.length ?? 0) === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing has run yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {data!.map((occurrence) => (
              <div key={occurrence.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="mono text-[12px] text-foreground">{occurrence.dueDate}</p>
                  {occurrence.error ? <p className="truncate text-[11px] text-destructive">{occurrence.error}</p> : null}
                  {occurrence.note ? <p className="truncate text-[11px] text-muted-foreground">{occurrence.note}</p> : null}
                </div>
                <div className="flex items-center gap-3">
                  {occurrence.amountPaise ? <span className="mono text-[12px] text-foreground">{formatINR(Number(occurrence.amountPaise))}</span> : null}
                  <Badge
                    variant={
                      occurrence.status === 'POSTED'
                        ? 'default'
                        : occurrence.status === 'FAILED'
                          ? 'destructive'
                          : 'secondary'
                    }
                    className="font-mono text-[10px] uppercase"
                  >
                    {occurrence.status}
                  </Badge>
                  {occurrence.transactionId ? (
                    <a
                      href={`/?tab=transactions&tx=${occurrence.transactionId}`}
                      className="mono text-[11px] text-primary underline-offset-2 hover:underline"
                    >
                      #{occurrence.transactionId}
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ruleAmountPaise(rule: RecurringRule) {
  return rule.template.lines.filter((line) => Number(line.amountPaise) > 0).reduce((sum, line) => sum + Number(line.amountPaise), 0);
}

/** One honest monthly figure, so a weekly transfer and a yearly bill compare. */
function monthlyPaise(rule: RecurringRule) {
  const total = ruleAmountPaise(rule);
  if (rule.rrule.includes('FREQ=DAILY')) return total * 30;
  if (rule.rrule.includes('FREQ=WEEKLY')) return total * (rule.rrule.includes('INTERVAL=2') ? 2 : 4);
  if (rule.rrule.includes('INTERVAL=3')) return total / 3;
  if (rule.rrule.includes('FREQ=YEARLY')) return total / 12;
  return total;
}

function StatCard({ label, value, hint, onClick }: { label: string; value: string | number; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group rounded-panel text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <Card className="h-full transition-colors group-hover:border-primary/40 group-focus-visible:border-primary/40">
        <CardContent className="p-5">
          <p className="eyebrow">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-foreground">{value}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="text-[12px] text-muted-foreground">{hint}</p>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-primary" aria-hidden="true" />
          </div>
        </CardContent>
      </Card>
    </button>
  );
}

export function RecurringTab() {
  const { data, isLoading } = useRecurringRules();
  const { data: accounts } = useGetAccounts();
  const { data: suggestions } = useRecurringSuggestions();
  const [days, setDays] = useState(30);
  const { data: forecast, isLoading: forecastLoading } = useRecurringForecast(days);
  const action = useRecurringAction();
  const deleteRule = useDeleteRecurringRule();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRule | null>(null);
  const [seed, setSeed] = useState<RecurringSuggestion | null>(null);
  const [historyRuleId, setHistoryRuleId] = useState<string | null>(null);
  const [statView, setStatView] = useState<'active' | 'commitment' | 'next' | 'balance' | null>(null);
  const [dayKey, setDayKey] = useState<string | null>(null);

  const rules = useMemo(() => data?.data ?? [], [data?.data]);
  const upcoming = useMemo(() => data?.upcoming ?? {}, [data?.upcoming]);

  const monthlyCommitment = useMemo(
    () => rules.filter((rule) => rule.isActive).reduce((sum, rule) => sum + monthlyPaise(rule), 0),
    [rules]
  );

  const nextRule = useMemo(
    () =>
      rules
        .filter((rule) => rule.isActive)
        .slice()
        .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt))[0] ?? null,
    [rules]
  );

  const activeRules = useMemo(() => rules.filter((rule) => rule.isActive), [rules]);

  const commitmentRows = useMemo(
    () =>
      activeRules
        .map((rule) => ({ rule, monthlyPaise: monthlyPaise(rule) }))
        .sort((a, b) => b.monthlyPaise - a.monthlyPaise),
    [activeRules]
  );

  const nextOccurrences = useMemo(() => {
    const fromUpcoming = rules
      .flatMap((rule) => (upcoming[rule.id] ?? []).filter((entry) => entry.status === 'PENDING').map((entry) => ({ rule, dueDate: entry.dueDate })))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 6);
    if (fromUpcoming.length > 0) return fromUpcoming;
    return activeRules
      .filter((rule) => Boolean(rule.nextRunAt))
      .slice()
      .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt))
      .slice(0, 6)
      .map((rule) => ({ rule, dueDate: rule.nextRunAt }));
  }, [rules, upcoming, activeRules]);

  const upcomingDays = useMemo(() => {
    const map = new Map<string, RecurringRule[]>();
    for (const rule of rules) {
      for (const entry of upcoming[rule.id] ?? []) {
        map.set(entry.dueDate, [...(map.get(entry.dueDate) ?? []), rule]);
      }
    }
    const start = new Date();
    return Array.from({ length: 35 }, (_, index) => {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + index));
      const key = date.toISOString().slice(0, 10);
      return { key, date, rules: map.get(key) ?? [] };
    });
  }, [rules, upcoming]);

  const endBalance = forecast && forecast.length > 0 ? forecast[forecast.length - 1].balance : null;
  const chartData = (forecast ?? []).map((point) => ({ ...point }));

  const runAction = async (id: string, kind: 'pause' | 'resume' | 'skip-next' | 'run-now') => {
    try {
      const response = await action.mutateAsync({ id, action: kind });
      if (kind === 'run-now') {
        const result = response.data;
        const rule = rules.find((item) => item.id === id);
        if (result?.locked) {
          toast.info('Another run is already in progress for this rule.');
        } else if (result && result.failed > 0) {
          toast.error(`${result.failed} occurrence${result.failed === 1 ? '' : 's'} could not be processed. Check the rule and try again.`);
        } else if (result && result.posted > 0) {
          toast.success(`Posted ${result.posted} occurrence${result.posted === 1 ? '' : 's'} to your ledger.`);
        } else if (result && result.pending > 0) {
          toast.success(`Created ${result.pending} draft${result.pending === 1 ? '' : 's'} for you to review.`);
        } else if (result && result.skipped > 0) {
          toast.info(`Skipped ${result.skipped} missed occurrence${result.skipped === 1 ? '' : 's'} (catch-up policy).`);
        } else if (rule && !rule.isActive) {
          toast.info('This rule is paused. Resume it before running.');
        } else {
          const next = result?.nextRunAt ? ` Next run ${String(result.nextRunAt).slice(0, 10)}.` : '';
          toast.info(`Nothing is due yet.${next}`);
        }
        return;
      }
      toast.success(
        kind === 'skip-next'
          ? `Next occurrence skipped${response.nextRunAt ? ` · next ${String(response.nextRunAt).slice(0, 10)}` : ''}`
          : kind === 'pause'
            ? 'Rule paused'
            : 'Rule resumed'
      );
    } catch {
      toast.error('That did not work. Try again.');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading
          eyebrow="Planning"
          title="Recurring money"
          description="Rent, salary, subscriptions and savings transfers on a schedule you set once."
        />
        <div className="flex items-center gap-2">
          <PageHelpButton pageKey="recurring" label="Recurring money" />
          <Button
            onClick={() => {
              setEditing(null);
              setSeed(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New rule
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active rules" value={activeRules.length} hint={`${rules.length} total`} onClick={() => setStatView('active')} />
        <StatCard
          label="Monthly commitment"
          value={formatINR(monthlyCommitment, { compact: true })}
          hint="Normalised per month"
          onClick={() => setStatView('commitment')}
        />
        <StatCard
          label="Next run"
          value={nextRule ? nextRule.name : 'Nothing scheduled'}
          hint={nextRule ? nextDateLabel(nextRule.nextRunAt) : 'Create a rule to get started'}
          onClick={() => setStatView('next')}
        />
        <StatCard
          label={`Balance in ${days} days`}
          value={endBalance === null ? '-' : formatINR(Math.round(endBalance * 100), { compact: true })}
          hint="After scheduled money"
          onClick={() => setStatView('balance')}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-[15px]">
                <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
                Cash-flow forecast
              </CardTitle>
              <p className="mt-1 text-[12px] text-muted-foreground">Liquid balances plus every scheduled entry.</p>
            </div>
            <div className="flex rounded-full border border-border p-0.5">
              {[30, 60, 90].map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setDays(option)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    days === option ? 'bg-primary-solid text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {option}d
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {forecastLoading || chartData.length === 0 ? (
              <Skeleton className="h-[260px] w-full" />
            ) : (
              <InteractiveAreaChart
                data={chartData}
                dataKey="balance"
                color="hsl(var(--chart-1))"
                height={260}
                name="Balance"
                formatter={(value) => formatINR(Math.round(value * 100), { compact: true })}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-[15px]">Up next</CardTitle>
            <p className="mt-1 text-[12px] text-muted-foreground">The next five weeks.</p>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="grid grid-cols-7 gap-1" aria-label="Upcoming recurring days">
              {upcomingDays.map((day) => {
                const label = day.rules.length
                  ? `${new Date(`${day.key}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${day.rules
                      .map((rule) => rule.name)
                      .join(', ')}`
                  : `${day.key}: nothing scheduled`;
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => setDayKey(day.key)}
                    aria-label={label}
                    title={label}
                    className={`flex h-9 flex-col items-center justify-center rounded-md border text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      day.rules.length
                        ? 'border-primary/35 bg-primary-soft text-primary-strong hover:border-primary/70'
                        : 'border-border/60 bg-surface/40 text-muted-foreground hover:border-border hover:text-foreground'
                    }`}
                  >
                    <span className="mono leading-none">{day.date.getUTCDate()}</span>
                    <span className="mt-1 leading-none" aria-hidden="true">
                      {day.rules.length ? '•'.repeat(Math.min(day.rules.length, 3)) : ''}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 space-y-2">
              {upcomingDays
                .filter((day) => day.rules.length > 0)
                .slice(0, 4)
                .map((day) => (
                  <div key={`list-${day.key}`} className="flex items-start justify-between gap-2 border-t border-border/70 pt-2">
                    <span className="mono shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">{nextDateLabel(day.key)}</span>
                    <span className="min-w-0 truncate text-right text-[12px] text-foreground">{day.rules.map((rule) => rule.name).join(', ')}</span>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-[15px]">Recurring rules</CardTitle>
            <p className="mt-1 text-[12px] text-muted-foreground">Pause, skip or run any rule immediately.</p>
          </div>
          <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </CardHeader>
        <CardContent className="p-0">
          {rules.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-primary/25 bg-primary-soft">
                <Repeat className="h-5 w-5 text-primary" aria-hidden="true" />
              </div>
              <p className="text-[14px] font-medium text-foreground">No recurring rules yet</p>
              <p className="max-w-sm text-[12px] text-muted-foreground">
                Set up rent, salary or SIPs once. Or tick anything in Transactions and choose “Make recurring”.
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setSeed(null);
                  setEditorOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                New rule
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {rules.map((rule) => {
                const amount = rule.template.lines
                  .filter((line) => Number(line.amountPaise) > 0)
                  .reduce((sum, line) => sum + Number(line.amountPaise), 0);
                return (
                  <li key={rule.id} className="flex flex-wrap items-center gap-3 px-5 py-4 transition-colors hover:bg-surface/40">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-[13px] font-medium text-foreground">{rule.name}</p>
                        <StatusPill active={rule.isActive} />
                        {rule.mode === 'CONFIRM' ? (
                          <Badge variant="outline" className="font-mono text-[10px] uppercase">Needs approval</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[12px] text-muted-foreground">
                        {describeRRule(rule.rrule)} · {nextDateLabel(rule.nextRunAt)}
                        {rule.runCount > 0 ? ` · ${rule.runCount} runs` : ''}
                      </p>
                      {formulaSummary(rule, accounts ?? []) ? (
                        <p className="mt-1 text-[11px] text-muted-foreground">{formulaSummary(rule, accounts ?? [])}</p>
                      ) : null}
                    </div>
                    <span className="mono text-[13px] font-medium text-foreground">
                      {rule.amountMode === 'FORMULA' ? 'At run time' : formatINR(amount)}
                    </span>
                    <div className="flex flex-wrap items-center gap-0.5 sm:flex-nowrap sm:gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={rule.isActive ? 'Pause this rule - nothing more is posted until you resume' : 'Resume this rule - it picks up the next scheduled date'}
                        aria-label={rule.isActive ? `Pause ${rule.name}` : `Resume ${rule.name}`}
                        onClick={() => runAction(rule.id, rule.isActive ? 'pause' : 'resume')}
                      >
                        {rule.isActive ? <CirclePause className="h-4 w-4" aria-hidden="true" /> : <CirclePlay className="h-4 w-4" aria-hidden="true" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Skip the next date only - the rule stays active from the one after"
                        aria-label={`Skip next ${rule.name}`}
                        onClick={() => runAction(rule.id, 'skip-next')}
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Post the next occurrence now, before its due date"
                        aria-label={`Run ${rule.name} now`}
                        onClick={() => runAction(rule.id, 'run-now')}
                      >
                        <Zap className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="See every date this rule has posted, skipped or failed"
                        aria-label={`History for ${rule.name}`}
                        onClick={() => setHistoryRuleId(rule.id)}
                      >
                        <History className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Edit the amount, dates and accounts of this rule"
                        aria-label={`Edit ${rule.name}`}
                        onClick={() => {
                          setEditing(rule);
                          setSeed(null);
                          setEditorOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" title="Delete this rule; past postings stay in the ledger" aria-label={`Delete ${rule.name}`}>
                            <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete “{rule.name}”?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Past transactions stay in your ledger. Future occurrences stop immediately.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep rule</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={async () => {
                                try {
                                  await deleteRule.mutateAsync(rule.id);
                                  toast.success('Rule deleted');
                                } catch {
                                  toast.error('Could not delete the rule');
                                }
                              }}
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {suggestions && suggestions.length > 0 ? (
        <div className="space-y-3">
          <SectionHeading eyebrow="Detected" title="Looks recurring to us" description="Repeated entries from your history. One click turns them into a rule." />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {suggestions.map((suggestion) => (
              <Card key={suggestion.id} className="border-dashed">
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate text-[13px] font-medium text-foreground">{suggestion.description}</p>
                    <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
                      {Math.round(suggestion.confidence * 100)}%
                    </Badge>
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    {suggestion.occurrences} times · {describeRRule(suggestion.rrule)} · {formatINR(Number(suggestion.lines.filter((line) => Number(line.amountPaise) > 0).reduce((sum, line) => sum + Number(line.amountPaise), 0)))}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setEditing(null);
                      setSeed(suggestion);
                      setEditorOpen(true);
                    }}
                  >
                    <Wand2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Create rule
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      <Dialog open={statView !== null} onOpenChange={(open) => !open && setStatView(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {statView === 'active'
                ? 'Active rules'
                : statView === 'commitment'
                  ? 'What a month costs you'
                  : statView === 'next'
                    ? 'Next scheduled entries'
                    : `Balance in ${days} days`}
            </DialogTitle>
            <DialogDescription>
              {statView === 'active'
                ? 'Every rule that will post without you doing anything.'
                : statView === 'commitment'
                  ? 'Each rule normalised to a month, so a yearly bill and a weekly transfer compare honestly.'
                  : statView === 'next'
                    ? 'The earliest dates across all rules, in order.'
                    : 'Liquid balance today, plus everything scheduled in and out over the window.'}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[55vh] space-y-1 overflow-y-auto pr-1">
            {statView === 'active' &&
              (activeRules.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">No active rules. Create one below.</p>
              ) : (
                activeRules.map((rule) => (
                  <div key={rule.id} className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5 last:border-0">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-foreground">{rule.name}</p>
                      <p className="text-[11px] text-muted-foreground">{nextDateLabel(rule.nextRunAt)}</p>
                    </div>
                    <span className="mono shrink-0 text-[12px] text-foreground">{rule.amountMode === 'FORMULA' ? 'At run time' : formatINR(ruleAmountPaise(rule))}</span>
                  </div>
                ))
              ))}

            {statView === 'commitment' &&
              (commitmentRows.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing is committed yet.</p>
              ) : (
                <>
                  {commitmentRows.map((row) => (
                    <div key={row.rule.id} className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5 last:border-0">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] text-foreground">{row.rule.name}</p>
                        <p className="text-[11px] text-muted-foreground">{describeRRule(row.rule.rrule)}</p>
                      </div>
                      <span className="mono shrink-0 text-[12px] text-foreground">{formatINR(Math.round(row.monthlyPaise))}</span>
                    </div>
                  ))}
                  <div className="flex items-baseline justify-between gap-3 pt-3">
                    <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Per month</span>
                    <span className="mono text-[13px] font-semibold text-foreground">{formatINR(Math.round(monthlyCommitment))}</span>
                  </div>
                </>
              ))}

            {statView === 'next' &&
              (nextOccurrences.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing scheduled in the next five weeks.</p>
              ) : (
                nextOccurrences.map((entry) => (
                  <button
                    key={`${entry.rule.id}-${entry.dueDate}`}
                    type="button"
                    onClick={() => {
                      setStatView(null);
                      setEditing(entry.rule);
                      setSeed(null);
                      setEditorOpen(true);
                    }}
                    className="flex w-full items-baseline justify-between gap-3 border-b border-border/70 py-2.5 text-left transition-colors last:border-0 hover:bg-surface/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-foreground">{entry.rule.name}</p>
                      <p className="text-[11px] text-muted-foreground">{nextDateLabel(entry.dueDate)}</p>
                    </div>
                    <span className="mono shrink-0 text-[12px] text-foreground">{entry.rule.amountMode === 'FORMULA' ? 'At run time' : formatINR(ruleAmountPaise(entry.rule))}</span>
                  </button>
                ))
              ))}

            {statView === 'balance' && forecast && forecast.length > 0 ? (
              <>
                <div className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5">
                  <span className="text-[13px] text-muted-foreground">Liquid today</span>
                  <span className="mono text-[13px] text-foreground">{formatINR(Math.round(forecast[0].balance * 100))}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5">
                  <span className="text-[13px] text-muted-foreground">Scheduled in</span>
                  <span className="mono text-[13px] text-income">
                    {formatINR(Math.round(forecast.reduce((sum, point) => sum + Math.max(0, point.inflow), 0) * 100))}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5">
                  <span className="text-[13px] text-muted-foreground">Scheduled out</span>
                  <span className="mono text-[13px] text-expense">
                    {formatINR(Math.round(forecast.reduce((sum, point) => sum + Math.max(0, point.outflow), 0) * 100))}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 pt-3">
                  <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">In {days} days</span>
                  <span className={`mono text-[13px] font-semibold ${(endBalance ?? 0) < 0 ? 'text-destructive' : 'text-foreground'}`}>
                    {endBalance === null ? '-' : formatINR(Math.round(endBalance * 100))}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dayKey !== null} onOpenChange={(open) => !open && setDayKey(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {dayKey ? new Date(`${dayKey}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''}
            </DialogTitle>
            <DialogDescription>What the rules will post on this day, before it happens.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(() => {
              const day = upcomingDays.find((entry) => entry.key === dayKey);
              if (!day || day.rules.length === 0) {
                return <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing scheduled this day.</p>;
              }
              return day.rules.map((rule) => (
                <div key={rule.id} className="rounded-panel border border-border bg-surface/40 p-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-[13px] font-medium text-foreground">{rule.name}</p>
                    <span className="mono shrink-0 text-[12px] text-foreground">{rule.amountMode === 'FORMULA' ? 'At run time' : formatINR(ruleAmountPaise(rule))}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {rule.mode === 'AUTO_POST' ? 'Posts automatically' : 'Waits for your approval'} · {rule.template.description || 'No description'}
                  </p>
                </div>
              ));
            })()}
          </div>
        </DialogContent>
      </Dialog>

      <RuleEditorDialog
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) {
            setEditing(null);
            setSeed(null);
          }
        }}
        accounts={accounts ?? []}
        editing={editing}
        seed={seed}
      />
      <OccurrenceHistoryDialog ruleId={historyRuleId} onClose={() => setHistoryRuleId(null)} />
    </div>
  );
}
