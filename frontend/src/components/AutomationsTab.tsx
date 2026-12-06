import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Code2,
  Copy,
  Database,
  FlaskConical,
  History,
  KeyRound,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
  Webhook,
  Zap,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ErrorState, SectionHeading, SkeletonBlock } from './overview/primitives';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { useGetAccounts, useGetTransactions } from '@/hooks/useQueries';
import { useGoals } from '@/hooks/useBudgets';
import { useBudgetPlans } from '@/hooks/useBudgetPlans';
import {
  describeTrigger,
  useArchiveAutomation,
  useAutomationDetail,
  useAutomationTemplates,
  useAutomations,
  useCreateAutomation,
  useFinScriptEval,
  useKillSwitch,
  useRestoreVersion,
  useRunAutomation,
  useUpdateAutomation,
  type Automation,
  type AutomationInput,
  type AutomationTemplate,
  type FinScriptEvalResult,
  type PlannedPost,
  type RunStatus,
  type TriggerType,
} from '../hooks/useAutomations';
import { FinScriptEditor, type FinScriptEditorHandle } from './automations/FinScriptEditor';
import { ScriptExplorerPanel } from './automations/ScriptExplorerPanel';
import type { DiagnosticMarker, FinScriptRuntimeContext } from './automations/FinScriptLanguage';

const EVENT_OPTIONS = [
  { id: 'transaction.created', label: 'Transaction created' },
  { id: 'transaction.updated', label: 'Transaction edited' },
  { id: 'transaction.voided', label: 'Transaction voided' },
  { id: 'transaction.restored', label: 'Transaction restored' },
  { id: 'transaction.completed', label: 'Transaction completed' },
  { id: 'account.changed', label: 'Account changed' },
  { id: 'budget.changed', label: 'Budget changed' },
];

const CRON_PRESETS = [
  { label: 'Daily · 9am', value: '0 9 * * *' },
  { label: 'Mondays · 9am', value: '0 9 * * 1' },
  { label: '1st monthly · 9am', value: '0 9 1 * *' },
  { label: 'Fridays · 6pm', value: '0 18 * * 5' },
];

const QUICK_SNIPPETS = [
  { label: 'Loop accounts', code: 'for a in accounts\n  log(a.name + ": " + formatINR(a.balancePaise))\nend\n' },
  { label: 'Triggered tx', code: 'let tx = event.transaction\nif tx != null\n  log(tx.description + ": " + text(len(tx.lines)) + " lines")\nend\n' },
  { label: 'Transfer', code: 'transfer("From Account", "To Account", paise(1000), "Automated transfer")\n' },
  { label: 'To Goal', code: 'goalContribute("Emergency Fund", paise(500), "Slice Savings Bank")\n' },
];

const STARTER_SCRIPT = `#finScript
// Type accounts., event.transaction., or for a in accounts -> a. for live attribute hints.
// Press Ctrl+Enter anytime to rehearse without modifying your ledger.

for a in accounts
  if a.type == "ASSET"
    log(a.name + ": " + formatINR(a.balancePaise))
  end
end`;

const STUDIO_STARTER = `#finScript
// Script Studio — rehearse against live balances or simulate an event transaction.

for a in accounts
  log(a.name + " (" + a.type + "): " + formatINR(a.balancePaise))
end`;

const TRIGGER_LABELS: Record<TriggerType, string> = {
  MANUAL: 'Manual',
  SCHEDULE: 'Schedule',
  EVENT: 'Event',
  WEBHOOK: 'Webhook',
};

const STATUS_STYLE: Record<RunStatus, { label: string; className: string }> = {
  OK: { label: 'Posted', className: 'text-success border-success/30 bg-success/10' },
  DRY_RUN: { label: 'Rehearsed', className: 'text-primary border-primary/30 bg-primary/10' },
  FAILED: { label: 'Failed', className: 'text-destructive border-destructive/30 bg-destructive/10' },
  SKIPPED: { label: 'Skipped', className: 'text-warning border-warning/30 bg-warning/10' },
};

const rowKey = () => Math.random().toString(36).slice(2, 10);

interface Row {
  key: string;
  name: string;
  value: string;
}

const toRows = (record: Record<string, string | number> | undefined): Row[] =>
  Object.entries(record ?? {}).map(([name, value]) => ({ key: rowKey(), name, value: String(value) }));

const rowsToRecord = (rows: Row[]): Record<string, string> => {
  const record: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim();
    if (name) record[name] = row.value;
  }
  return record;
};

const numericVariables = (rows: Row[]): Record<string, string | number> => {
  const record: Record<string, string | number> = {};
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    const raw = row.value.trim();
    record[name] = raw !== '' && Number.isFinite(Number(raw)) && String(Number(raw)) === raw ? Number(raw) : row.value;
  }
  return record;
};

function timeAgo(iso: string | null): string {
  if (!iso) return 'Never run';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function useFinScriptLedgerContext(extra?: { variableNames?: string[]; secretNames?: string[] }): FinScriptRuntimeContext {
  const accountsQuery = useGetAccounts();
  const plansQuery = useBudgetPlans();
  const goalsQuery = useGoals();

  return useMemo(() => {
    const accounts = accountsQuery.data ?? [];
    return {
      accountNames: accounts.map((a) => a.name),
      expenseAccountNames: accounts.filter((a) => a.type === 'EXPENSE').map((a) => a.name),
      loanNames: accounts
        .filter((a) => a.type === 'LIABILITY' && (a.subType === 'Loan' || Number(a.loanPrincipalPaise ?? 0) > 0))
        .map((a) => a.name),
      investmentNames: accounts
        .filter((a) => a.type === 'ASSET' && a.subType === 'Investments')
        .map((a) => a.name),
      budgetNames: (plansQuery.data ?? []).map((b) => b.name),
      goalNames: (goalsQuery.data ?? []).map((g) => g.name),
      variableNames: extra?.variableNames ?? [],
      secretNames: extra?.secretNames ?? [],
    };
  }, [accountsQuery.data, plansQuery.data, goalsQuery.data, extra?.variableNames, extra?.secretNames]);
}

function StatusPill({ status }: { status: RunStatus | null }) {
  if (!status) return <span className="text-[11px] text-muted-foreground">Not run yet</span>;
  const style = STATUS_STYLE[status];
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em]', style.className)}>
      {style.label}
    </span>
  );
}

function RowsEditor({
  rows,
  onChange,
  placeholder,
  valuePlaceholder,
  masked,
  addLabel,
  onInsertRef,
}: {
  rows: Row[];
  onChange: (rows: Row[]) => void;
  placeholder: string;
  valuePlaceholder: string;
  masked?: boolean;
  addLabel: string;
  onInsertRef?: (name: string) => void;
}) {
  return (
    <div className="space-y-2">
      {rows.map((row, index) => (
        <div key={row.key} className="flex items-center gap-2">
          <Input
            aria-label={`${addLabel} name ${index + 1}`}
            value={row.name}
            placeholder={placeholder}
            onChange={(event) => onChange(rows.map((item) => (item.key === row.key ? { ...item, name: event.target.value } : item)))}
            className="h-9 min-w-0 flex-1 font-mono text-[12px]"
          />
          <Input
            aria-label={`${addLabel} value ${index + 1}`}
            value={row.value}
            type={masked ? 'password' : 'text'}
            placeholder={valuePlaceholder}
            onChange={(event) => onChange(rows.map((item) => (item.key === row.key ? { ...item, value: event.target.value } : item)))}
            className="h-9 min-w-0 flex-1 font-mono text-[12px]"
          />
          {onInsertRef && row.name.trim() ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 px-2 font-mono text-[10.5px] text-primary"
              title="Insert reference at cursor"
              onClick={() => onInsertRef(row.name.trim())}
            >
              Insert
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${row.name || addLabel}`}
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => onChange(rows.filter((item) => item.key !== row.key))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 text-[11.5px]"
        onClick={() => onChange([...rows, { key: rowKey(), name: '', value: '' }])}
      >
        <Plus className="h-3.5 w-3.5" /> Add {addLabel}
      </Button>
    </div>
  );
}

type EditorState =
  | { mode: 'create'; seed?: AutomationTemplate; initialScript?: string; initialVariables?: Row[] }
  | { mode: 'edit'; id: string };

type AutomationFilter = 'all' | 'live' | 'draft' | 'attention';

const FILTER_LABELS: Record<AutomationFilter, string> = {
  all: 'All',
  live: 'Live',
  draft: 'Drafts',
  attention: 'Needs attention',
};

export function AutomationsTab() {
  const list = useAutomations();
  const templates = useAutomationTemplates();
  const kill = useKillSwitch();
  const runNow = useRunAutomation();
  const archive = useArchiveAutomation();

  const [mode, setMode] = useState<'list' | 'studio'>('list');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Automation | null>(null);
  const [filter, setFilter] = useState<AutomationFilter>('all');
  const [query, setQuery] = useState('');
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);

  const paused = list.data?.paused ?? false;
  const automations = useMemo(() => list.data?.automations ?? [], [list.data?.automations]);
  const activeCount = automations.filter((automation) => automation.isActive).length;
  const attentionCount = automations.filter((automation) => automation.failCount > 0).length;
  const runningId = runNow.isPending ? runNow.variables?.id : undefined;

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return automations.filter((automation) => {
      if (filter === 'live' && !automation.isActive) return false;
      if (filter === 'draft' && automation.isActive) return false;
      if (filter === 'attention' && automation.failCount === 0) return false;
      if (!needle) return true;
      return (
        automation.name.toLowerCase().includes(needle) ||
        (automation.description ?? '').toLowerCase().includes(needle) ||
        automation.script.toLowerCase().includes(needle) ||
        describeTrigger(automation.triggerType, automation.triggerConfig).toLowerCase().includes(needle)
      );
    });
  }, [automations, filter, query]);

  const toggleKillSwitch = (nextPaused: boolean) => {
    kill.mutate(nextPaused, {
      onSuccess: () => toast(nextPaused ? 'All automations paused' : 'Automations resumed'),
      onError: () => toast.error('Could not update automation state'),
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    archive.mutate(target.id, {
      onSuccess: () => {
        toast.success(`Deleted "${target.name}"`);
        setDeleteTarget(null);
      },
      onError: () => toast.error('Could not delete automation'),
    });
  };

  if (editor) {
    return (
      <AutomationEditor
        state={editor}
        templates={templates.data ?? []}
        onClose={() => setEditor(null)}
        onCreated={(id) => setEditor({ mode: 'edit', id })}
      />
    );
  }

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="Autopilot"
        title="Automations"
        description="Write scripts that react to transactions or schedules, rehearse safely, and automate your ledger."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
              <button
                type="button"
                onClick={() => setMode('list')}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-colors',
                  mode === 'list' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Zap className="h-3.5 w-3.5" /> Rules
              </button>
              <button
                type="button"
                onClick={() => setMode('studio')}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-colors',
                  mode === 'studio' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Code2 className="h-3.5 w-3.5" /> Script Studio
              </button>
            </div>
            <Button className="h-10 gap-1.5" onClick={() => setEditor({ mode: 'create' })}>
              <Plus className="h-4 w-4" /> New automation
            </Button>
          </div>
        }
      />

      {mode === 'studio' ? (
        <TabScriptStudio
          templates={templates.data ?? []}
          onPromote={(scriptText, varRows) =>
            setEditor({ mode: 'create', initialScript: scriptText, initialVariables: varRows })
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Status bar with intuitive Active/Paused switch */}
          <div
            className={cn(
              'panel flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors',
              paused && 'border-warning/40 bg-warning/5'
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                  paused ? 'border-warning/40 bg-warning/10 text-warning' : 'border-success/30 bg-success/10 text-success'
                )}
              >
                {paused ? <Pause className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px]">
                <span className="font-medium text-foreground">
                  {paused ? 'Automations paused' : `${activeCount} live · ${automations.length - activeCount} draft`}
                </span>
                <span className="text-muted-foreground">
                  {paused
                    ? 'Triggers are held until switched on.'
                    : 'Scheduled, event, and webhook triggers are active.'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-4">
              {templates.data && templates.data.length > 0 && automations.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowTemplatesDrawer((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:text-primary/80"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {showTemplatesDrawer ? 'Hide templates' : 'Templates'}
                </button>
              ) : null}
              <Link
                to="/finscript"
                className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground"
              >
                <BookOpen className="h-3.5 w-3.5" /> Docs
              </Link>
              <label className="flex cursor-pointer items-center gap-2 border-l border-border pl-4">
                <span className={cn('text-[12px] font-medium', paused ? 'text-warning' : 'text-foreground')}>
                  {paused ? 'Paused' : 'Active'}
                </span>
                <Switch
                  checked={!paused}
                  disabled={kill.isPending || list.isLoading}
                  onCheckedChange={(active) => toggleKillSwitch(!active)}
                  aria-label="Enable automations"
                />
              </label>
            </div>
          </div>

          {showTemplatesDrawer && templates.data && templates.data.length > 0 ? (
            <div className="panel space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[12.5px] font-medium text-foreground">Start from a template</p>
                <button
                  type="button"
                  onClick={() => setShowTemplatesDrawer(false)}
                  className="text-[11.5px] text-muted-foreground hover:text-foreground"
                >
                  Close
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {templates.data.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setShowTemplatesDrawer(false);
                      setEditor({ mode: 'create', seed: template });
                    }}
                    className="group rounded-panel border border-border bg-background/50 p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-medium text-foreground">{template.name}</span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{template.description}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {list.isLoading ? (
            <div className="space-y-3">
              <SkeletonBlock className="h-20 w-full" />
              <SkeletonBlock className="h-20 w-full" />
              <SkeletonBlock className="h-20 w-full" />
            </div>
          ) : list.isError ? (
            <div className="panel">
              <ErrorState title="Could not load automations" onRetry={() => void list.refetch()} />
            </div>
          ) : automations.length === 0 ? (
            <EmptyAutomations
              templates={templates.data ?? []}
              loading={templates.isLoading}
              onPick={(template) => setEditor({ mode: 'create', seed: template })}
              onScratch={() => setEditor({ mode: 'create' })}
              onOpenStudio={() => setMode('studio')}
            />
          ) : (
            <div className="space-y-3">
              <AutomationFilters
                filter={filter}
                onFilter={setFilter}
                query={query}
                onQuery={setQuery}
                counts={{
                  all: automations.length,
                  live: activeCount,
                  draft: automations.length - activeCount,
                  attention: attentionCount,
                }}
              />
              {matches.length === 0 ? (
                <div className="panel p-8 text-center">
                  <p className="text-[13px] font-medium text-foreground">No automations match that filter</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 h-9"
                    onClick={() => {
                      setFilter('all');
                      setQuery('');
                    }}
                  >
                    Reset filters
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {matches.map((automation) => (
                    <AutomationCard
                      key={automation.id}
                      automation={automation}
                      paused={paused}
                      running={runningId === automation.id}
                      onEdit={() => setEditor({ mode: 'edit', id: automation.id })}
                      onHistory={() => setHistoryId(automation.id)}
                      onDelete={() => setDeleteTarget(automation)}
                      onRehearse={() =>
                        runNow.mutate(
                          { id: automation.id, dryRun: true },
                          {
                            onSuccess: (run) =>
                              toast.success(
                                run.status === 'SKIPPED'
                                  ? run.error ?? 'Nothing to rehearse'
                                  : (() => {
                                      const count = run.planned?.length ?? 0;
                                      return `${count} ${count === 1 ? 'entry' : 'entries'} rehearsed — nothing was posted`;
                                    })()
                              ),
                            onError: () => toast.error('Rehearsal failed to start'),
                          }
                        )
                      }
                      onRun={() =>
                        runNow.mutate(
                          { id: automation.id, dryRun: false },
                          {
                            onSuccess: (run) =>
                              run.status === 'OK'
                                ? toast.success(`Posted ${run.transactionIds.length} entr${run.transactionIds.length === 1 ? 'y' : 'ies'}`)
                                : toast.message(run.status === 'SKIPPED' ? run.error ?? 'Skipped' : run.error ?? 'Run failed'),
                            onError: () => toast.error('Run failed to start'),
                          }
                        )
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <HistorySheet
        id={historyId}
        onClose={() => setHistoryId(null)}
        onEdit={(id) => {
          setHistoryId(null);
          setEditor({ mode: 'edit', id });
        }}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete automation?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes &ldquo;{deleteTarget?.name}&rdquo; and stops its triggers permanently. Existing ledger transactions will remain untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {archive.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Interactive finScript Studio inside the Automations tab itself.
 */
function TabScriptStudio({
  templates,
  onPromote,
}: {
  templates: AutomationTemplate[];
  onPromote: (script: string, variables: Row[]) => void;
}) {
  const editorRef = useRef<FinScriptEditorHandle | null>(null);
  const evaluate = useFinScriptEval();
  const recentTxQuery = useGetTransactions({ limit: 15 });
  const recentTxs = recentTxQuery.data ?? [];

  const [script, setScript] = useState(STUDIO_STARTER);
  const [variables, setVariables] = useState<Row[]>([]);
  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [showVars, setShowVars] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticMarker[]>([]);
  const [evalResult, setEvalResult] = useState<FinScriptEvalResult | null>(null);
  const [rightTab, setRightTab] = useState<'explore' | 'output'>('explore');

  const varNames = useMemo(() => variables.map((v) => v.name.trim()).filter(Boolean), [variables]);
  const ledgerContext = useFinScriptLedgerContext({ variableNames: varNames });

  const runDry = () => {
    if (!script.trim()) {
      toast.error('Write a script first');
      return;
    }
    setRightTab('output');
    const txIdNum = selectedTxId ? Number(selectedTxId) : undefined;
    evaluate.mutate(
      {
        script,
        variables: numericVariables(variables),
        event: txIdNum ? { type: 'transaction.created', transactionId: txIdNum } : undefined,
      },
      {
        onSuccess: (res) => setEvalResult(res),
        onError: (err: unknown) => {
          const message =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
            'Could not evaluate script';
          setEvalResult({ logs: [], error: message, dryRun: true });
        },
      }
    );
  };

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Code2 className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-[14px] font-semibold text-foreground">Script Studio</h2>
            <p className="text-[11px] text-muted-foreground">
              Sandbox with live attribute typehinting — simulate runs before saving.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {recentTxs.length > 0 ? (
            <select
              aria-label="Simulate triggering transaction"
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(e.target.value)}
              className="h-9 max-w-[230px] rounded-control border border-border bg-background px-2.5 text-[11.5px] text-foreground outline-none focus:border-primary/50"
            >
              <option value="">Trigger: Manual rehearsal</option>
              {recentTxs.map((tx) => (
                <option key={tx.id} value={String(tx.id)}>
                  Event tx #{tx.id}: {tx.description.slice(0, 28)} ({tx.date})
                </option>
              ))}
            </select>
          ) : null}
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={runDry} disabled={evaluate.isPending}>
            {evaluate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Rehearse
          </Button>
          <Button size="sm" className="h-9 gap-1.5" onClick={() => onPromote(script, variables)}>
            <Save className="h-3.5 w-3.5" /> Save as automation
          </Button>
        </div>
      </div>

      {templates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-background/30 px-4 py-2">
          <span className="mr-1 text-[11px] text-muted-foreground">Presets:</span>
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setScript(t.script);
                setVariables(toRows(t.variables));
                setShowVars(Object.keys(t.variables ?? {}).length > 0);
                setEvalResult(null);
              }}
              className="rounded-full border border-border bg-background/70 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        <div className="space-y-3 border-b border-border p-4 lg:border-b-0 lg:border-r">
          <EditorToolbar
            diagnostics={diagnostics}
            onFormat={() => editorRef.current?.format()}
            onInsert={(code) => editorRef.current?.insertSnippet(code)}
            onRevealLine={(line) => editorRef.current?.revealLine(line)}
          />
          <FinScriptEditor
            ref={editorRef}
            value={script}
            onChange={setScript}
            context={ledgerContext}
            height={420}
            ariaLabel="Script Studio editor"
            onDiagnosticsChange={setDiagnostics}
            onRunRehearsal={runDry}
          />
          <DiagnosticsStrip diagnostics={diagnostics} onJump={(line) => editorRef.current?.revealLine(line)} />

          <div className="border-t border-border/60 pt-2">
            <button
              type="button"
              onClick={() => setShowVars((v) => !v)}
              className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              {showVars ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Test variables {variables.length > 0 ? `(${variables.length})` : ''}
            </button>
            {showVars ? (
              <div className="mt-2.5">
                <RowsEditor
                  rows={variables}
                  onChange={setVariables}
                  placeholder="amountPaise"
                  valuePlaceholder="500000"
                  addLabel="variable"
                  onInsertRef={(vName) => editorRef.current?.insertSnippet(`vars.${vName}`)}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
            <button
              type="button"
              onClick={() => setRightTab('explore')}
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
                rightTab === 'explore' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Database className="h-3.5 w-3.5" /> Attributes &amp; Data
            </button>
            <button
              type="button"
              onClick={() => setRightTab('output')}
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
                rightTab === 'output' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Terminal className="h-3.5 w-3.5" /> Output
              {evalResult ? (
                <span className={cn('h-1.5 w-1.5 rounded-full', evalResult.error ? 'bg-destructive' : 'bg-success')} />
              ) : null}
            </button>
          </div>

          {rightTab === 'explore' ? (
            <ScriptExplorerPanel context={ledgerContext} onInsert={(code) => editorRef.current?.insertSnippet(code)} />
          ) : (
            <EvalOutputPanel result={evalResult} pending={evaluate.isPending} onRun={runDry} />
          )}
        </div>
      </div>
    </div>
  );
}

function EditorToolbar({
  diagnostics,
  onFormat,
  onInsert,
  onRevealLine,
  expanded,
  onToggleExpand,
}: {
  diagnostics: DiagnosticMarker[];
  onFormat: () => void;
  onInsert: (code: string) => void;
  onRevealLine: (line: number) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}) {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.length - errorCount;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 font-mono text-[10.5px] text-foreground">
          <Braces className="h-3 w-3 text-primary" /> finScript
        </span>
        {errorCount > 0 ? (
          <button
            type="button"
            onClick={() => onRevealLine(diagnostics.find((d) => d.severity === 'error')?.startLineNumber ?? 1)}
            className="inline-flex items-center gap-1 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 font-mono text-[10.5px] text-destructive"
          >
            <AlertTriangle className="h-3 w-3" /> {errorCount} {errorCount === 1 ? 'error' : 'errors'}
          </button>
        ) : warnCount > 0 ? (
          <button
            type="button"
            onClick={() => onRevealLine(diagnostics[0]?.startLineNumber ?? 1)}
            className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2 py-1 font-mono text-[10.5px] text-warning"
          >
            <AlertTriangle className="h-3 w-3" /> {warnCount} hint{warnCount === 1 ? '' : 's'}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-md border border-success/30 bg-success/10 px-2 py-1 font-mono text-[10px] text-success">
            <CheckCircle2 className="h-3 w-3" /> Ready
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {QUICK_SNIPPETS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onInsert(item.code)}
            className="rounded-md border border-border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            title={`Insert ${item.label}`}
          >
            + {item.label}
          </button>
        ))}
        <button
          type="button"
          onClick={onFormat}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          title="Format blocks"
        >
          <Wand2 className="h-3 w-3" /> Format
        </button>
        {onToggleExpand ? (
          <button
            type="button"
            onClick={onToggleExpand}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            title={expanded ? 'Split view' : 'Expand editor'}
          >
            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function DiagnosticsStrip({
  diagnostics,
  onJump,
}: {
  diagnostics: DiagnosticMarker[];
  onJump: (line: number) => void;
}) {
  if (diagnostics.length === 0) return null;
  return (
    <div className="max-h-24 space-y-1 overflow-y-auto rounded-control border border-border bg-background/60 p-2">
      {diagnostics.map((d, idx) => (
        <button
          key={`${d.startLineNumber}-${idx}`}
          type="button"
          onClick={() => onJump(d.startLineNumber)}
          className="flex w-full items-start gap-2 rounded px-1.5 py-0.5 text-left text-[11px] transition-colors hover:bg-muted/40"
        >
          <span
            className={cn(
              'mt-0.5 shrink-0 font-mono text-[10px] font-semibold',
              d.severity === 'error' ? 'text-destructive' : 'text-warning'
            )}
          >
            L{d.startLineNumber}
          </span>
          <span className="text-foreground/90">{d.message}</span>
        </button>
      ))}
    </div>
  );
}

function AutomationFilters({
  filter,
  onFilter,
  query,
  onQuery,
  counts,
}: {
  filter: AutomationFilter;
  onFilter: (filter: AutomationFilter) => void;
  query: string;
  onQuery: (value: string) => void;
  counts: Record<AutomationFilter, number>;
}) {
  const order: AutomationFilter[] = ['all', 'live', 'draft', 'attention'];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Filter automations" className="flex flex-wrap gap-1">
        {order.map((value) => {
          const selected = filter === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              onClick={() => onFilter(value)}
              className={cn(
                'inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[11.5px] transition-colors',
                selected
                  ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                  : 'border-border bg-background/40 text-muted-foreground hover:text-foreground',
                value === 'attention' && counts.attention > 0 && !selected && 'text-destructive'
              )}
            >
              {FILTER_LABELS[value]}
              <span className="font-mono text-[10px] opacity-70">{counts[value]}</span>
            </button>
          );
        })}
      </div>
      <div className="relative ml-auto w-full sm:w-60">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Search automations…"
          aria-label="Find an automation"
          className="h-9 pl-8 text-[12px]"
        />
      </div>
    </div>
  );
}

function EmptyAutomations({
  templates,
  loading,
  onPick,
  onScratch,
  onOpenStudio,
}: {
  templates: AutomationTemplate[];
  loading: boolean;
  onPick: (template: AutomationTemplate) => void;
  onScratch: () => void;
  onOpenStudio: () => void;
}) {
  return (
    <div className="panel space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-1.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-panel border border-primary/25 bg-primary/10 text-primary">
            <Zap className="h-5 w-5" />
          </span>
          <h3 className="pt-1 text-[16px] font-semibold tracking-[-0.02em] text-foreground">Create your first automation</h3>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            Pick a starter template below or open Script Studio to test scripts against your accounts before saving.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-10 gap-1.5" onClick={onOpenStudio}>
            <Terminal className="h-4 w-4" /> Script Studio
          </Button>
          <Button className="h-10 gap-1.5" onClick={onScratch}>
            <Code2 className="h-4 w-4" /> Blank script
          </Button>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {loading
          ? [0, 1, 2].map((index) => <SkeletonBlock key={index} className="h-[88px] w-full" />)
          : templates.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => onPick(template)}
                className="group min-h-[88px] rounded-panel border border-border bg-background/40 p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-foreground">{template.name}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">{template.description}</p>
                <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground/80">
                  {describeTrigger(template.triggerType, template.triggerConfig)}
                </p>
              </button>
            ))}
      </div>
    </div>
  );
}

function AutomationCard({
  automation,
  paused,
  running,
  onEdit,
  onHistory,
  onDelete,
  onRehearse,
  onRun,
}: {
  automation: Automation;
  paused: boolean;
  running: boolean;
  onEdit: () => void;
  onHistory: () => void;
  onDelete: () => void;
  onRehearse: () => void;
  onRun: () => void;
}) {
  const live = automation.isActive && !paused;

  return (
    <article className="panel group relative overflow-hidden pl-4 transition-colors hover:border-border/80">
      <span
        className={cn(
          'absolute inset-y-0 left-0 w-[3px]',
          live ? 'bg-primary' : automation.isActive ? 'bg-warning' : 'bg-muted-foreground/30'
        )}
        aria-hidden="true"
      />
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onEdit}
          className="min-w-0 flex-1 space-y-1 text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[14px] font-semibold tracking-[-0.015em] text-foreground transition-colors group-hover:text-primary">
              {automation.name}
            </h3>
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em]',
                automation.isActive
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border bg-muted/40 text-muted-foreground'
              )}
            >
              {automation.isActive ? 'Live' : 'Draft'}
            </span>
            {automation.failCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                <AlertTriangle className="h-2.5 w-2.5" /> {automation.failCount} failed
              </span>
            ) : null}
          </div>
          {automation.description ? (
            <p className="line-clamp-1 max-w-prose text-[12px] text-muted-foreground">{automation.description}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
            <span className="font-mono text-[10.5px]">{describeTrigger(automation.triggerType, automation.triggerConfig)}</span>
            <span>·</span>
            <span>{timeAgo(automation.lastRunAt)}</span>
            <span>·</span>
            <StatusPill status={automation.lastRunStatus} />
          </div>
        </button>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 px-2.5 text-[12px]"
            onClick={onRehearse}
            disabled={running}
            title="Dry-run without posting"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            Rehearse
          </Button>
          {automation.isActive ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 px-2.5 text-[12px]"
              onClick={onRun}
              disabled={running}
            >
              <Play className="h-3.5 w-3.5" /> Run
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={`History for ${automation.name}`}
            title="Run logs & version history"
            onClick={onHistory}
          >
            <History className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 px-3 text-[12px]"
            aria-label={`Edit ${automation.name}`}
            onClick={onEdit}
          >
            <Code2 className="h-3.5 w-3.5" /> Edit
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-muted-foreground hover:text-destructive"
            aria-label={`Delete ${automation.name}`}
            title="Delete automation"
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </article>
  );
}

function AutomationEditor({
  state,
  templates,
  onClose,
  onCreated,
}: {
  state: EditorState;
  templates: AutomationTemplate[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const seed = state.mode === 'create' ? state.seed : undefined;
  const detail = useAutomationDetail(state.mode === 'edit' ? state.id : null);
  const create = useCreateAutomation();
  const update = useUpdateAutomation();
  const archive = useArchiveAutomation();
  const evalScript = useFinScriptEval();
  const recentTxQuery = useGetTransactions({ limit: 15 });
  const recentTxs = recentTxQuery.data ?? [];

  const editorRef = useRef<FinScriptEditorHandle | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [savedId, setSavedId] = useState<string | null>(state.mode === 'edit' ? state.id : null);
  const [loaded, setLoaded] = useState(state.mode === 'create');

  const [name, setName] = useState(seed?.name ?? '');
  const [description, setDescription] = useState(seed?.description ?? '');
  const [triggerType, setTriggerType] = useState<TriggerType>(seed?.triggerType ?? 'MANUAL');
  const [cron, setCron] = useState(seed?.triggerConfig?.cron ?? '0 9 1 * *');
  const [events, setEvents] = useState<string[]>(seed?.triggerConfig?.events ?? ['transaction.created']);
  const [script, setScript] = useState(
    seed?.script ?? (state.mode === 'create' ? state.initialScript : undefined) ?? STARTER_SCRIPT
  );
  const [variables, setVariables] = useState<Row[]>(
    seed?.variables ? toRows(seed.variables) : state.mode === 'create' ? (state.initialVariables ?? []) : []
  );
  const [secretRows, setSecretRows] = useState<Row[]>([]);
  const [secretKeys, setSecretKeys] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(false);

  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [evalResult, setEvalResult] = useState<FinScriptEvalResult | null>(null);
  const [webhookSecret, setWebhookSecret] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticMarker[]>([]);
  const [expandedEditor, setExpandedEditor] = useState(false);
  const [rightTab, setRightTab] = useState<'explore' | 'output'>('explore');
  const [showTemplates, setShowTemplates] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showVarsAndSecrets, setShowVarsAndSecrets] = useState(
    () => (seed?.variables && Object.keys(seed.variables).length > 0) || Boolean(state.mode === 'create' && state.initialVariables?.length)
  );
  const [showTriggerSettings, setShowTriggerSettings] = useState(true);

  const automation = detail.data?.automation;

  useEffect(() => {
    if (!automation || loaded) return;
    setName(automation.name);
    setDescription(automation.description ?? '');
    setTriggerType(automation.triggerType);
    setCron(automation.triggerConfig.cron ?? '0 9 1 * *');
    setEvents(automation.triggerConfig.events ?? []);
    setScript(automation.script);
    setVariables(toRows(automation.variables));
    setSecretKeys(automation.secretKeys);
    setIsActive(automation.isActive);
    if (Object.keys(automation.variables ?? {}).length > 0 || automation.secretKeys.length > 0) {
      setShowVarsAndSecrets(true);
    }
    setLoaded(true);
  }, [automation, loaded]);

  const varNames = useMemo(() => variables.map((v) => v.name.trim()).filter(Boolean), [variables]);
  const allSecretNames = useMemo(() => {
    const s = new Set(secretKeys);
    secretRows.forEach((r) => {
      if (r.name.trim()) s.add(r.name.trim());
    });
    return Array.from(s);
  }, [secretKeys, secretRows]);

  const ledgerContext = useFinScriptLedgerContext({
    variableNames: varNames,
    secretNames: allSecretNames,
  });

  const applyTemplate = (templateId: string) => {
    const template = templates.find((item) => item.id === templateId);
    if (!template) return;
    setName(template.name);
    setDescription(template.description);
    setTriggerType(template.triggerType);
    if (template.triggerConfig.cron) setCron(template.triggerConfig.cron);
    if (template.triggerConfig.events) setEvents(template.triggerConfig.events);
    setScript(template.script);
    setVariables(toRows(template.variables));
    if (Object.keys(template.variables ?? {}).length > 0) setShowVarsAndSecrets(true);
    setEvalResult(null);
    setShowTemplates(false);
    toast.success(`Loaded "${template.name}"`);
  };

  const problems: string[] = [];
  if (!name.trim()) problems.push('Enter an automation name');
  if (triggerType === 'SCHEDULE' && cron.trim().split(/\s+/).length !== 5) {
    problems.push('Schedule requires a 5-field cron expression');
  }
  if (triggerType === 'EVENT' && events.length === 0) {
    problems.push('Select at least one ledger event');
  }
  if (!script.trim()) problems.push('Script cannot be empty');

  const syntaxErrors = diagnostics.filter((d) => d.severity === 'error');
  const busy = create.isPending || update.isPending;

  const buildInput = (): AutomationInput => ({
    name: name.trim(),
    description: description.trim() || null,
    triggerType,
    triggerConfig: triggerType === 'SCHEDULE' ? { cron: cron.trim() } : triggerType === 'EVENT' ? { events } : {},
    script,
    variables: numericVariables(variables),
    secrets: rowsToRecord(secretRows),
    isActive,
  });

  const runDryPreview = () => {
    if (!script.trim()) {
      toast.error('Script is empty');
      return;
    }
    setRightTab('output');
    const txIdNum = selectedTxId
      ? Number(selectedTxId)
      : triggerType === 'EVENT' && recentTxs[0]
        ? recentTxs[0].id
        : undefined;
    evalScript.mutate(
      {
        script,
        variables: numericVariables(variables),
        event: triggerType === 'EVENT' || txIdNum ? { type: events[0] ?? 'transaction.created', transactionId: txIdNum } : undefined,
      },
      {
        onSuccess: (res) => setEvalResult(res),
        onError: (err: unknown) => {
          const message =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
            'Rehearsal failed';
          setEvalResult({ logs: [], error: message, dryRun: true });
        },
      }
    );
  };

  const save = () => {
    if (!name.trim()) {
      toast.error('Enter an automation name before saving');
      nameInputRef.current?.focus();
      return;
    }
    if (problems.length > 0) {
      setShowTriggerSettings(true);
      toast.error(problems[0]);
      return;
    }
    if (syntaxErrors.length > 0) {
      toast.error(`Line ${syntaxErrors[0].startLineNumber}: ${syntaxErrors[0].message}`);
      editorRef.current?.revealLine(syntaxErrors[0].startLineNumber);
      return;
    }
    const input = buildInput();
    if (savedId) {
      update.mutate(
        { id: savedId, ...input },
        {
          onSuccess: (updated) => {
            toast.success(`Saved "${updated.name}"`);
            setSecretRows([]);
            setSecretKeys(updated.secretKeys);
          },
          onError: () => toast.error('Could not save automation'),
        }
      );
      return;
    }
    create.mutate(input, {
      onSuccess: (created) => {
        setSavedId(created.id);
        onCreated(created.id);
        setSecretRows([]);
        setSecretKeys(created.secretKeys);
        if (created.webhookSecret) setWebhookSecret(created.webhookSecret);
        toast.success(`Saved "${created.name}"`);
      },
      onError: () => toast.error('Could not create automation'),
    });
  };

  const handleDelete = () => {
    if (!savedId) return;
    archive.mutate(savedId, {
      onSuccess: () => {
        toast.success(`Deleted "${name.trim() || 'automation'}"`);
        setShowDeleteConfirm(false);
        onClose();
      },
      onError: () => toast.error('Could not delete automation'),
    });
  };

  const toggleEvent = (eventId: string) =>
    setEvents((current) => (current.includes(eventId) ? current.filter((item) => item !== eventId) : [...current, eventId]));

  return (
    <div className="panel overflow-hidden">
      {/* Top IDE Header with inline editable Name + Save + Delete */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Button variant="ghost" size="sm" className="-ml-1 h-9 shrink-0 gap-1 px-2 text-[12px]" onClick={onClose}>
            <ChevronRight className="h-4 w-4 rotate-180" /> Back
          </Button>
          <div className="h-5 w-px shrink-0 bg-border" />
          <Input
            ref={nameInputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name your automation (e.g. Slice ₹50 Round-Up)"
            aria-label="Automation name"
            maxLength={80}
            className="h-9 max-w-sm border-border/70 bg-background/60 font-medium text-foreground"
          />
          <label className="hidden cursor-pointer items-center gap-2 sm:flex">
            <Switch checked={isActive} onCheckedChange={setIsActive} aria-label="Automation active" />
            <span className={cn('text-[11.5px] font-medium', isActive ? 'text-primary' : 'text-muted-foreground')}>
              {isActive ? 'Live' : 'Draft'}
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {templates.length > 0 ? (
            <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-[12px]" onClick={() => setShowTemplates((v) => !v)}>
              <Sparkles className="h-3.5 w-3.5" /> Templates
            </Button>
          ) : null}
          <Button asChild variant="ghost" size="sm" className="h-9 gap-1.5 text-[12px]">
            <Link to="/finscript" target="_blank" rel="noreferrer">
              <BookOpen className="h-3.5 w-3.5" /> Docs
            </Link>
          </Button>
          {savedId ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 text-[12px] text-muted-foreground hover:text-destructive"
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 text-[12px]"
            onClick={runDryPreview}
            disabled={evalScript.isPending || !script.trim()}
            title="Test script against real data without saving (Ctrl+Enter)"
          >
            {evalScript.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            Rehearse
          </Button>
          <Button
            size="sm"
            className="h-9 gap-1.5 px-4 text-[12px]"
            onClick={save}
            disabled={busy}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {savedId ? 'Save' : 'Create'}
          </Button>
        </div>
      </div>

      {showTemplates && templates.length > 0 ? (
        <div className="border-b border-border bg-primary/[0.03] px-4 py-3 sm:px-5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[12px] font-medium text-foreground">Load a template</p>
            <button type="button" onClick={() => setShowTemplates(false)} className="text-[11px] text-muted-foreground hover:text-foreground">
              Close
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => applyTemplate(template.id)}
                className="rounded-control border border-border bg-background/70 p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <p className="truncate text-[12px] font-medium text-foreground">{template.name}</p>
                <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted-foreground">{template.description}</p>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Trigger & Description Bar */}
      <div className="border-b border-border bg-background/30 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowTriggerSettings((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-foreground hover:text-primary"
          >
            <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
            Trigger: <span className="text-primary">{describeTrigger(triggerType, triggerType === 'SCHEDULE' ? { cron } : { events })}</span>
            {showTriggerSettings ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
          </button>
          <label className="flex cursor-pointer items-center gap-2 sm:hidden">
            <span className="text-[11.5px] text-muted-foreground">{isActive ? 'Live' : 'Draft'}</span>
            <Switch checked={isActive} onCheckedChange={setIsActive} aria-label="Automation active mobile" />
          </label>
        </div>

        {showTriggerSettings ? (
          <div className="mt-3 space-y-2.5">
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional description (e.g. Rounds Slice Savings payments up to ₹50 into Emergency Goal)"
              aria-label="Description"
              className="h-9"
              maxLength={500}
            />

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
                {(['MANUAL', 'SCHEDULE', 'EVENT', 'WEBHOOK'] as TriggerType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setTriggerType(type)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                      triggerType === type ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {type === 'WEBHOOK' ? (
                      <Webhook className="h-3 w-3" />
                    ) : type === 'SCHEDULE' ? (
                      <Clock3 className="h-3 w-3" />
                    ) : type === 'EVENT' ? (
                      <Zap className="h-3 w-3" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    {TRIGGER_LABELS[type]}
                  </button>
                ))}
              </div>

              {triggerType === 'SCHEDULE' ? (
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  <Input
                    value={cron}
                    onChange={(event) => setCron(event.target.value)}
                    className="h-8 w-36 font-mono text-[12px]"
                    placeholder="0 9 1 * *"
                    aria-label="Cron expression"
                  />
                  {CRON_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setCron(preset.value)}
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10.5px] transition-colors',
                        cron === preset.value
                          ? 'border-primary/40 bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {triggerType === 'EVENT' ? (
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {EVENT_OPTIONS.map((option) => {
                    const selected = events.includes(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleEvent(option.id)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] transition-colors',
                          selected
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {selected ? <Check className="h-2.5 w-2.5" /> : null}
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {triggerType === 'WEBHOOK' ? (
                <div className="flex flex-1 flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <code className="rounded border border-border bg-background/60 px-2 py-1 font-mono text-[10.5px] text-foreground">
                    POST /api/automations/hooks/{savedId ?? '<id>'}
                  </code>
                  {webhookSecret ? (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(webhookSecret);
                        toast.success('Webhook key copied');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-success/30 bg-success/10 px-2 py-1 font-mono text-[10.5px] text-success"
                    >
                      <Copy className="h-3 w-3" /> Copy secret (shown once)
                    </button>
                  ) : (
                    <span>Save once to generate secret header key.</span>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Main Split IDE Workbench */}
      <div className={cn('grid', expandedEditor ? 'grid-cols-1' : 'lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]')}>
        <div className="space-y-3 border-b border-border p-4 sm:p-5 lg:border-b-0 lg:border-r">
          <EditorToolbar
            diagnostics={diagnostics}
            onFormat={() => editorRef.current?.format()}
            onInsert={(code) => editorRef.current?.insertSnippet(code)}
            onRevealLine={(line) => editorRef.current?.revealLine(line)}
            expanded={expandedEditor}
            onToggleExpand={() => setExpandedEditor((v) => !v)}
          />

          <FinScriptEditor
            ref={editorRef}
            value={script}
            onChange={setScript}
            context={ledgerContext}
            height={expandedEditor ? 540 : 400}
            ariaLabel="Automation script"
            onDiagnosticsChange={setDiagnostics}
            onRunRehearsal={runDryPreview}
          />

          <DiagnosticsStrip diagnostics={diagnostics} onJump={(line) => editorRef.current?.revealLine(line)} />

          {/* Collapsible Variables & Secrets */}
          <div className="border-t border-border/60 pt-2.5">
            <button
              type="button"
              onClick={() => setShowVarsAndSecrets((v) => !v)}
              className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              {showVarsAndSecrets ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Variables &amp; Secrets
              {variables.length + secretKeys.length + secretRows.length > 0 ? (
                <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                  {variables.length + secretKeys.length + secretRows.length}
                </span>
              ) : null}
            </button>

            {showVarsAndSecrets ? (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="eyebrow">Variables (vars.&lt;name&gt;)</p>
                  <RowsEditor
                    rows={variables}
                    onChange={setVariables}
                    placeholder="roundToRupees"
                    valuePlaceholder="50"
                    addLabel="variable"
                    onInsertRef={(vName) => editorRef.current?.insertSnippet(`vars.${vName}`)}
                  />
                </div>
                <div className="space-y-2">
                  <p className="eyebrow">Secrets (secrets.&lt;name&gt;)</p>
                  {secretKeys.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {secretKeys.map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => editorRef.current?.insertSnippet(`secrets.${key}`)}
                          title={`Insert secrets.${key}`}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10.5px] text-foreground hover:border-primary/40"
                        >
                          <KeyRound className="h-2.5 w-2.5 text-muted-foreground" /> {key}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <RowsEditor
                    rows={secretRows}
                    onChange={setSecretRows}
                    placeholder="apiKey"
                    valuePlaceholder="value (encrypted)"
                    masked
                    addLabel="secret"
                    onInsertRef={(sName) => editorRef.current?.insertSnippet(`secrets.${sName}`)}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Clean 2-tab Right Panel */}
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
            <button
              type="button"
              onClick={() => setRightTab('explore')}
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
                rightTab === 'explore' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Database className="h-3.5 w-3.5" /> Attributes &amp; Data
            </button>
            <button
              type="button"
              onClick={() => setRightTab('output')}
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
                rightTab === 'output' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Terminal className="h-3.5 w-3.5" /> Rehearsal Output
              {evalResult ? (
                <span className={cn('h-1.5 w-1.5 rounded-full', evalResult.error ? 'bg-destructive' : 'bg-success')} />
              ) : null}
            </button>
          </div>

          {rightTab === 'output' && (triggerType === 'EVENT' || recentTxs.length > 0) ? (
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[11px] text-muted-foreground">Event tx:</span>
              <select
                aria-label="Test event transaction"
                value={selectedTxId}
                onChange={(e) => setSelectedTxId(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-control border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-primary/50"
              >
                <option value="">
                  {triggerType === 'EVENT' && recentTxs[0]
                    ? `Latest: #${recentTxs[0].id} ${recentTxs[0].description.slice(0, 24)}`
                    : 'None (Manual run)'}
                </option>
                {recentTxs.map((tx) => (
                  <option key={tx.id} value={String(tx.id)}>
                    #{tx.id} · {tx.description.slice(0, 26)} ({tx.date})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {rightTab === 'explore' ? (
            <ScriptExplorerPanel
              context={ledgerContext}
              onInsert={(code) => editorRef.current?.insertSnippet(code)}
            />
          ) : (
            <EvalOutputPanel result={evalResult} pending={evalScript.isPending} onRun={runDryPreview} />
          )}

          <p className="mt-auto border-t border-border/60 pt-2.5 text-[10.5px] text-muted-foreground">
            Sandbox caps: 100k steps · 100 posts · 20 notifications · Balanced entries only.
          </p>
        </div>
      </div>

      {/* Prominent Bottom Save / Delete Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          {savedId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 className="h-4 w-4" /> Delete automation
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="sm" className="h-9" onClick={onClose}>
              Cancel
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={runDryPreview}
            disabled={evalScript.isPending || !script.trim()}
          >
            {evalScript.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            Rehearse
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-9 gap-1.5 px-5"
            onClick={save}
            disabled={busy}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {savedId ? 'Save changes' : 'Create automation'}
          </Button>
        </div>
      </div>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete automation?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes &ldquo;{name.trim() || 'this automation'}&rdquo; permanently. Existing ledger transactions will remain untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {archive.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EvalOutputPanel({
  result,
  pending,
  onRun,
}: {
  result: FinScriptEvalResult | null;
  pending: boolean;
  onRun: () => void;
}) {
  if (pending) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-panel border border-border bg-background/40 py-12 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <p className="text-[12px]">Running rehearsal…</p>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="space-y-3 rounded-panel border border-dashed border-border bg-background/40 p-6 text-center">
        <FlaskConical className="mx-auto h-6 w-6 text-primary/70" />
        <div className="space-y-1">
          <p className="text-[12.5px] font-medium text-foreground">Test your script here</p>
          <p className="text-[11.5px] text-muted-foreground">
            Click Rehearse or press Ctrl+Enter to inspect console logs and planned ledger entries without saving.
          </p>
        </div>
        <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={onRun}>
          <Play className="h-3.5 w-3.5" /> Run rehearsal
        </Button>
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-panel border border-primary/25 bg-primary/[0.04] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[12px] font-medium text-foreground">
          <FlaskConical className="h-3.5 w-3.5 text-primary" /> Rehearsal result
        </p>
        <span
          className={cn(
            'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em]',
            result.error
              ? 'border-destructive/30 bg-destructive/10 text-destructive'
              : 'border-primary/30 bg-primary/10 text-primary'
          )}
        >
          {result.error ? 'Failed' : 'Dry run'}
        </span>
      </div>

      {result.error ? (
        <p className="rounded-control border border-destructive/30 bg-destructive/10 px-2.5 py-2 font-mono text-[11.5px] text-destructive">
          {result.error}
        </p>
      ) : null}

      {result.planned && result.planned.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[11px] text-muted-foreground">
            Would post {result.planned.length} entr{result.planned.length === 1 ? 'y' : 'ies'} (nothing written):
          </p>
          {result.planned.map((post, index) => (
            <LedgerPreview key={`${post.description}-${index}`} post={post} />
          ))}
        </div>
      ) : !result.error ? (
        <p className="text-[11.5px] text-muted-foreground">Completed cleanly with 0 ledger entries queued.</p>
      ) : null}

      {result.notifications && result.notifications.length > 0 ? (
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
            Would notify ({result.notifications.length})
          </p>
          {result.notifications.map((n, idx) => (
            <div key={`${n.title}-${idx}`} className="rounded-control border border-border bg-background/70 px-2.5 py-1.5 text-[11.5px]">
              <p className="font-medium text-foreground">{n.title}</p>
              <p className="text-muted-foreground">{n.message}</p>
            </div>
          ))}
        </div>
      ) : null}

      {result.logs.length > 0 ? (
        <div className="space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Logs</p>
          <pre className="max-h-56 overflow-auto rounded-control border border-border bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
            {result.logs.join('\n')}
          </pre>
        </div>
      ) : null}
    </section>
  );
}

function LedgerPreview({ post }: { post: PlannedPost }) {
  const total = post.lines.reduce((sum, line) => sum + line.amountPaise, 0);
  return (
    <div className="rounded-control border border-border/70 bg-background/60">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 px-3 py-2">
        <span className="text-[12px] font-medium text-foreground">{post.description}</span>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">{post.date}</span>
      </div>
      <ul className="divide-y divide-border/50">
        {post.lines.map((line, index) => (
          <li key={`${line.account}-${index}`} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="w-6 shrink-0 font-mono text-[10px] uppercase text-muted-foreground">{line.amountPaise >= 0 ? 'Dr' : 'Cr'}</span>
              <span className="truncate text-[12px] text-foreground">{line.account}</span>
            </span>
            <span className="shrink-0 font-mono text-[12px] tabular-nums text-foreground">{formatINR(Math.abs(line.amountPaise))}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between border-t border-border/60 px-3 py-1.5">
        <span className="text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Balances to</span>
        <span className={cn('font-mono text-[11px] tabular-nums', total === 0 ? 'text-success' : 'text-destructive')}>{formatINR(total)}</span>
      </div>
    </div>
  );
}

function HistorySheet({ id, onClose, onEdit }: { id: string | null; onClose: () => void; onEdit: (id: string) => void }) {
  const detail = useAutomationDetail(id);
  const restore = useRestoreVersion();
  const archive = useArchiveAutomation();
  const [openVersion, setOpenVersion] = useState<string | null>(null);

  const automation = detail.data?.automation;
  const runs = detail.data?.runs ?? [];
  const versions = detail.data?.versions ?? [];

  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <div className="border-b border-border px-5 py-4">
          <SheetHeader className="space-y-1 text-left">
            <SheetTitle className="text-[15px] tracking-[-0.02em]">{automation?.name ?? 'Automation'}</SheetTitle>
            <SheetDescription className="text-[12px] text-muted-foreground">
              {automation ? describeTrigger(automation.triggerType, automation.triggerConfig) : 'Loading history'}
            </SheetDescription>
          </SheetHeader>
          {automation ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => onEdit(automation.id)}>
                <Code2 className="h-3.5 w-3.5" /> Edit script
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-9 gap-1.5 text-muted-foreground hover:text-destructive"
                disabled={archive.isPending}
                onClick={() =>
                  archive.mutate(automation.id, {
                    onSuccess: () => { toast.success('Automation deleted'); onClose(); },
                    onError: () => toast.error('Could not delete'),
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </div>
          ) : null}
        </div>

        <div className="space-y-6 px-5 py-4">
          {detail.isLoading ? (
            <div className="space-y-2">
              <SkeletonBlock className="h-16 w-full" />
              <SkeletonBlock className="h-16 w-full" />
            </div>
          ) : detail.isError ? (
            <ErrorState title="Could not load history" onRetry={() => void detail.refetch()} />
          ) : (
            <>
              <section className="space-y-2">
                <p className="eyebrow">Runs</p>
                {runs.length === 0 ? (
                  <p className="rounded-control border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                    No runs yet.
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {runs.map((entry) => (
                      <li key={entry.id} className="rounded-panel border border-border bg-background/40 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusPill status={entry.status} />
                          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
                            {entry.trigger.toLowerCase()} · {timeAgo(entry.createdAt)} · {entry.durationMs} ms
                          </span>
                        </div>
                        {entry.error ? <p className="mt-1.5 font-mono text-[11px] text-destructive">{entry.error}</p> : null}
                        {entry.transactionIds.length > 0 ? (
                          <p className="mt-1.5 text-[11px] text-muted-foreground">
                            Posted {entry.transactionIds.length} entr{entry.transactionIds.length === 1 ? 'y' : 'ies'} · #{entry.transactionIds.join(', #')}
                          </p>
                        ) : null}
                        {entry.planned && entry.planned.length > 0 ? (
                          <div className="mt-2 space-y-1.5">
                            {entry.planned.map((post, index) => (
                              <LedgerPreview key={`${entry.id}-${index}`} post={post} />
                            ))}
                          </div>
                        ) : null}
                        {entry.logs.length > 0 ? (
                          <pre className="mt-2 max-h-32 overflow-auto rounded-control border border-border bg-black/40 p-2 font-mono text-[10.5px] leading-relaxed text-muted-foreground">
                            {entry.logs.join('\n')}
                          </pre>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="space-y-2">
                <p className="eyebrow">Versions</p>
                {versions.length === 0 ? (
                  <p className="text-[11.5px] text-muted-foreground">No saved versions yet.</p>
                ) : (
                  <ol className="space-y-1.5">
                    {versions.map((version) => (
                      <li key={version.id} className="rounded-panel border border-border bg-background/40">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <button
                            type="button"
                            className="flex min-h-[36px] items-center gap-2 text-left text-[12px] text-foreground"
                            onClick={() => setOpenVersion((current) => (current === version.id ? null : version.id))}
                          >
                            <ChevronRight className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', openVersion === version.id && 'rotate-90')} />
                            v{version.version}
                            <span className="text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
                              {version.createdBy === 'RESTORE' ? 'restored' : 'saved'} {timeAgo(version.createdAt)}
                            </span>
                          </button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-9 gap-1.5 text-[11.5px]"
                            disabled={restore.isPending}
                            onClick={() =>
                              restore.mutate(
                                { id: String(id), versionId: version.id },
                                { onSuccess: () => toast.success(`Restored v${version.version}`), onError: () => toast.error('Could not restore') }
                              )
                            }
                          >
                            <RotateCcw className="h-3 w-3" /> Restore
                          </Button>
                        </div>
                        {openVersion === version.id ? (
                          <pre className="max-h-52 overflow-auto border-t border-border/60 bg-black/30 p-3 font-mono text-[10.5px] leading-relaxed text-muted-foreground">
                            {version.script}
                          </pre>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
