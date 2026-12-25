import { secureMcpEndpoint } from '@/lib/oauth-url';
import { useUserStepUp } from '@/components/system/UserStepUp';
import { extractServerError } from '@/lib/server-error';
import { useEffect, useMemo, useState } from 'react';
import { SparkBars } from '@/components/system/FinanceLoader';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock3,
  KeyRound,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { formatINR } from '../lib/finance';
import { useGetAccounts, type Transaction } from '../hooks/useQueries';
import { TransactionDialog } from './TransactionDialog';
import {
  useBulkTransactionAction,
  useClearMcpAudit,
  useCreateMcpOAuthClient,
  useCreateMcpToken,
  useDeleteMcpToken,
  useDraftTransactions,
  useMcpAudit,
  useMcpSettings,
  useMcpSetup,
  useMcpTokens,
  useRevokeMcpToken,
  useUpdateMcpSettings,
  useUpdateMcpToken,
  type McpOAuthClientCreated,
  type McpToolMode,
  type McpWriteMode,
  type McpToken,
  type McpTokenCreated,
} from '../hooks/useMcp';
import { ErrorState, SectionHeading, SkeletonBlock } from './overview/primitives';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { FIELD_HELP } from '@/lib/page-help';
import { calendarDay } from '@/lib/utils';

type Panel = 'keys' | 'drafts' | 'activity';

const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '-';

const relative = (iso: string | null) => {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};

const statusStyles: Record<string, string> = {
  OK: 'text-success border-success/30 bg-success/10',
  DENIED: 'text-warning border-warning/30 bg-warning/10',
  ERROR: 'text-destructive border-destructive/30 bg-destructive/10',
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-9 gap-2"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error('Could not copy - select the text instead');
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}

function KeyReadyCard({ created, onDismiss }: { created: McpTokenCreated; onDismiss: () => void }) {
  const snippet = useMemo(() => {
    const config = created.setup.claudeDesktop;
    return typeof config === 'string' ? config : JSON.stringify(config, null, 2);
  }, [created]);

  return (
    <section className="panel space-y-4 border-primary/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.01em]">
            <ShieldCheck className="h-4 w-4 text-primary" /> Key ready
          </h2>
          <p className="mt-1 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
            Your MCP server is ready to use. This is the only time the secret is shown, so paste it into your AI client now.
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Hide the new key" onClick={onDismiss} className="shrink-0">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="rounded-xl border border-border bg-muted/40 p-3">
        <p className="eyebrow">Secret</p>
        <code className="mono mt-1 block break-all text-[12px] leading-relaxed text-foreground">{created.token}</code>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">Claude Desktop / Cursor config</p>
          <CopyButton value={snippet} label="Copy JSON" />
        </div>
        <pre className="mono max-h-52 overflow-y-auto whitespace-pre-wrap break-all rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed">
          {snippet}
        </pre>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">Claude Code</p>
          <CopyButton value={created.setup.claudeCode} label="Copy command" />
        </div>
        <pre className="mono overflow-y-auto whitespace-pre-wrap break-all rounded-xl border border-border bg-muted/40 p-3 text-[11px]">
          {created.setup.claudeCode}
        </pre>
      </div>
      <Button onClick={onDismiss}>Done</Button>
    </section>
  );
}

function KeyEditorDialog({
  open,
  editing,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  editing: McpToken | null;
  onOpenChange: (open: boolean) => void;
  onCreated: (created: McpTokenCreated) => void;
}) {
  const { data: accounts } = useGetAccounts();
  const { data: setup } = useMcpSetup();
  const create = useCreateMcpToken();
  const update = useUpdateMcpToken();
  const stepUp = useUserStepUp();
  const isEditing = Boolean(editing);

  const [name, setName] = useState('');
  const [expiry, setExpiry] = useState('90');
  const [writeMode, setWriteMode] = useState<McpWriteMode>('DRAFT');
  const [toolMode, setToolMode] = useState<McpToolMode>('COMPACT');
  const [toolPacks, setToolPacks] = useState<string[]>([]);
  const [canWrite, setCanWrite] = useState(true);
  const [allowList, setAllowList] = useState<number[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setExpiry('keep');
      setWriteMode(editing.writeMode);
      setToolMode(editing.toolMode === 'FULL' ? 'FULL' : 'COMPACT');
      setToolPacks(editing.toolPacks ?? []);
      setCanWrite(editing.scopes.includes('write:transactions'));
      setAllowList(editing.accountAllowList ?? []);
    } else {
      setName('');
      setExpiry('90');
      setWriteMode('DRAFT');
      setToolMode('COMPACT');
      setToolPacks([]);
      setCanWrite(true);
      setAllowList([]);
    }
  }, [open, editing]);

  const pending = create.isPending || update.isPending;

  const submit = async () => {
    if (!name.trim()) {
      toast.error('Give the key a name so you can recognise it later');
      return;
    }

    const scopes = canWrite ? (['read', 'write:transactions'] as const) : (['read'] as const);
    try {
      if (editing) {
        await stepUp.run({ action: 'mcp.token_escalate', targetId: editing.id }, (grant) =>
          update.mutateAsync({
            id: editing.id,
            name: name.trim(),
            scopes: [...scopes],
            writeMode,
            toolMode,
            toolPacks,
            accountAllowList: allowList,
            ...(expiry === 'keep' ? {} : { expiresInDays: expiry === 'never' ? null : Number(expiry) }),
            ...(grant ? { stepUp: grant } : {}),
          }),
        );
        onOpenChange(false);
        toast.success('Key permissions updated');
        return;
      }

      const data = await stepUp.run({ action: 'mcp.token_create' }, (grant) =>
        create.mutateAsync({
          name: name.trim(),
          scopes: [...scopes],
          writeMode,
          toolMode,
          toolPacks,
          expiresInDays: expiry === 'never' ? null : Number(expiry),
          accountAllowList: allowList,
          ...(grant ? { stepUp: grant } : {}),
        }),
      );
      onCreated(data);
      onOpenChange(false);
      toast.success('Key created - copy it now, it is shown once');
    } catch (error) {
      if (error instanceof Error && error.message === 'cancelled') return;
      toast.error(extractServerError(error, editing ? 'Could not update that key' : 'Could not create the key').message);
    }
  };

  return (
    <>
    {stepUp.dialog}
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" /> {isEditing ? 'Edit key permissions' : 'New access key'}
            </DialogTitle>
            <DialogDescription>
              {isEditing
                ? 'Changes take effect on the next MCP request without regenerating the secret.'
                : 'Keys let Claude, Cursor or any MCP client read your ledger and post entries on your behalf.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="key-name">Name</Label>
              <Input
                id="key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Claude Desktop"
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Expires</Label>
                <Select value={expiry} onValueChange={setExpiry}>
                  <SelectTrigger aria-label="Expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {isEditing ? (
                      <SelectItem value="keep">
                        {editing?.expiresAt ? `Keep (${dateTime(editing.expiresAt)})` : 'Keep (never expires)'}
                      </SelectItem>
                    ) : null}
                    <SelectItem value="30">In 30 days</SelectItem>
                    <SelectItem value="90">In 90 days</SelectItem>
                    <SelectItem value="180">In 6 months</SelectItem>
                    <SelectItem value="365">In a year</SelectItem>
                    <SelectItem value="never">Never expires</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>When AI posts a transaction</Label>
                <Select value={writeMode} onValueChange={(value) => setWriteMode(value as McpWriteMode)}>
                  <SelectTrigger aria-label="Write mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DRAFT">Save as draft for me to approve</SelectItem>
                    <SelectItem value="DIRECT">Post straight to the ledger</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCanWrite((value) => !value)}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-muted/30 p-3 text-left transition-colors hover:border-primary/40"
              aria-pressed={canWrite}
            >
              <span
                className={cn(
                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                  canWrite ? 'border-primary-solid bg-primary-solid text-primary-foreground' : 'border-border'
                )}
              >
                {canWrite ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
              <span>
                <span className="block text-sm font-medium">Allow writing</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  Without this the key is read-only: balances, reports and budgets only.
                </span>
              </span>
            </button>
            <div className="space-y-1.5">
              <Label>Tool mode</Label>
              <Select value={toolMode} onValueChange={(value) => setToolMode(value as McpToolMode)}>
                <SelectTrigger aria-label="Tool mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="COMPACT">Compact (recommended — ~2.5K tokens via find_tools + call_tool)</SelectItem>
                  <SelectItem value="FULL">Full (all 165 tools upfront — higher token use)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Compact mode keeps every feature reachable while saving ~90% of input tokens on Claude, Cursor, ChatGPT &amp; Muse.
              </p>
            </div>
            {setup?.toolPacks?.length ? (
              <div className="space-y-2">
                <Label>Limit to feature packs (optional)</Label>
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-border p-2">
                  {setup.toolPacks.map((pack) => {
                    const on = toolPacks.includes(pack.id);
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        aria-pressed={on}
                        title={pack.description}
                        onClick={() =>
                          setToolPacks((prev) =>
                            prev.includes(pack.id) ? prev.filter((id) => id !== pack.id) : [...prev, pack.id]
                          )
                        }
                        className={cn(
                          'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                          on
                            ? 'border-primary/50 bg-primary/15 text-foreground'
                            : 'border-border text-muted-foreground hover:border-primary/30'
                        )}
                      >
                        {pack.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">Leave empty to allow every feature pack.</p>
              </div>
            ) : null}
            {accounts?.length ? (
              <div className="space-y-2">
                <Label>Limit to accounts (optional)</Label>
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-border p-2">
                  {accounts.map((account) => {
                    const on = allowList.includes(account.id);
                    return (
                      <button
                        key={account.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setAllowList((prev) =>
                            prev.includes(account.id) ? prev.filter((id) => id !== account.id) : [...prev, account.id]
                          )
                        }
                        className={cn(
                          'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                          on
                            ? 'border-primary/50 bg-primary/15 text-foreground'
                            : 'border-border text-muted-foreground hover:border-primary/30'
                        )}
                      >
                        {account.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">Leave empty to allow every account.</p>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={pending} className="gap-2">
              {pending ? (
                <SparkBars size="xs" bars={3} />
              ) : isEditing ? (
                <Save className="h-4 w-4" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {isEditing ? 'Save changes' : 'Create key'}
            </Button>
          </DialogFooter>
        </>
      </DialogContent>
    </Dialog>
    </>
  );
}

function KeyCard({
  token,
  onEdit,
  onRevoke,
  onDelete,
}: {
  token: McpToken;
  onEdit: () => void;
  onRevoke: () => void;
  onDelete: () => void;
}) {
  const revoked = Boolean(token.revokedAt);
  const expired = token.expiresAt ? new Date(token.expiresAt).getTime() < Date.now() : false;
  const dead = revoked || expired;
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center sm:justify-between',
        dead ? 'border-border/60 bg-muted/20' : 'border-border bg-card/40 hover:border-primary/30'
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{token.name}</p>
          <span className="mono rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
            {token.prefix}…
          </span>
          {revoked ? (
            <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-destructive">
              Revoked
            </span>
          ) : expired ? (
            <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-warning">
              Expired
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span>
            {token.scopes.includes('write:transactions')
              ? token.writeMode === 'DRAFT'
                ? 'Read + write as drafts'
                : 'Read + write direct'
              : 'Read only'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Used {relative(token.lastUsedAt)}</span>
          <span aria-hidden="true">·</span>
          <span>{token.expiresAt ? `Expires ${dateTime(token.expiresAt)}` : 'No expiry'}</span>
          <span aria-hidden="true">·</span>
          <span>{token.toolMode === 'FULL' ? 'Full tools' : 'Compact tools'}</span>
          {token.toolPacks?.length ? (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {token.toolPacks.length} pack{token.toolPacks.length === 1 ? '' : 's'}
              </span>
            </>
          ) : null}
          {token.accountAllowList.length ? (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {token.accountAllowList.length} account{token.accountAllowList.length === 1 ? '' : 's'} allowed
              </span>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {!revoked ? (
          <>
            <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 text-muted-foreground hover:text-warning"
              onClick={onRevoke}
            >
              <Ban className="h-3.5 w-3.5" /> Revoke
            </Button>
          </>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-1.5 text-muted-foreground hover:text-destructive"
          onClick={onDelete}
          aria-label={`Delete ${token.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </Button>
      </div>
    </div>
  );
}

export function ConnectAiTab() {
  const [panel, setPanel] = useState<Panel>('keys');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<McpToken | null>(null);
  const [createdKey, setCreatedKey] = useState<McpTokenCreated | null>(null);
  const [oauthClient, setOauthClient] = useState<McpOAuthClientCreated | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<McpToken | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<Transaction | null>(null);

  const tokens = useMcpTokens();
  const setup = useMcpSetup();
  const audit = useMcpAudit();
  const settings = useMcpSettings();
  const drafts = useDraftTransactions();
  const revoke = useRevokeMcpToken();
  const deleteToken = useDeleteMcpToken();
  const stepUp = useUserStepUp();
  const updateSettings = useUpdateMcpSettings();
  const clearAudit = useClearMcpAudit();
  const bulk = useBulkTransactionAction();
  const createOAuthClient = useCreateMcpOAuthClient();

  const active = tokens.data?.filter((token) => !token.revokedAt) ?? [];
  const readTools = setup.data?.tools.filter((tool) => tool.access === 'read').length ?? 0;
  const writeTools = setup.data?.tools.filter((tool) => tool.access === 'write:transactions').length ?? 0;
  const auditEnabled = settings.data?.auditEnabled ?? true;
  const auditCount = settings.data?.auditCount ?? audit.data?.length ?? 0;

  const openCreate = () => {
    setEditingKey(null);
    setEditorOpen(true);
  };

  const openEdit = (token: McpToken) => {
    setEditingKey(token);
    setEditorOpen(true);
  };

  const total = (splits: { amount: string; account?: { type: string } }[]) =>
    splits
      .filter((split) => split.account?.type === 'EXPENSE')
      .reduce((sum, split) => sum + Number(split.amount), 0);

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="AI access"
        title="Connect AI"
        description="Connect Claude, Cursor or any MCP client using OAuth 2.1 (Password or Google Sign-In) or a Personal Access Token."
        action={
          <div className="flex items-center gap-2">
            <PageHelpButton pageKey="connect-ai" label="Connect AI (MCP)" />
            <Button onClick={openCreate} className="gap-2">
              <Plus className="h-4 w-4" /> New key
            </Button>
          </div>
        }
      />

      <div className="panel flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-xs text-muted-foreground">
          Supports MCP OAuth 2.1 (Password or Google) &amp; PATs with Draft/Direct safety modes.
        </span>
        <InfoButton
          label={FIELD_HELP.mcpAuth.label}
          summary={FIELD_HELP.mcpAuth.summary}
          guideHref={FIELD_HELP.mcpAuth.guideHref}
        />
      </div>

      {createdKey && <KeyReadyCard created={createdKey} onDismiss={() => setCreatedKey(null)} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="panel min-w-0 space-y-4 p-5">
          <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
            {(
              [
                ['keys', 'Keys', active.length],
                ['drafts', 'Drafts', drafts.data?.length ?? 0],
                ['activity', 'Activity', auditCount || null],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPanel(id)}
                aria-pressed={panel === id}
                className={cn(
                  'flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm transition-colors',
                  panel === id
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {label}
                {count ? (
                  <span className="mono rounded-full bg-primary/15 px-1.5 text-[10px] text-primary">{count}</span>
                ) : null}
              </button>
            ))}
          </div>

          {panel === 'keys' ? (
            tokens.isLoading ? (
              <div className="space-y-2">
                <SkeletonBlock className="h-20" />
                <SkeletonBlock className="h-20" />
              </div>
            ) : tokens.isError ? (
              <ErrorState title="Could not load keys" onRetry={() => tokens.refetch()} />
            ) : tokens.data?.length ? (
              <div className="space-y-2">
                {tokens.data.map((token) => (
                  <KeyCard
                    key={token.id}
                    token={token}
                    onEdit={() => openEdit(token)}
                    onRevoke={() =>
                      revoke.mutate(token.id, {
                        onSuccess: () => toast.success(`${token.name} revoked`),
                        onError: () => toast.error('Could not revoke that key'),
                      })
                    }
                    onDelete={() => setDeleteTarget(token)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <KeyRound className="mx-auto h-6 w-6 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">No keys yet</p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                  Create a key and ask Claude “how much did I spend on food this month?” - it reads straight from your ledger.
                </p>
                <Button onClick={openCreate} variant="outline" className="mt-4 gap-2">
                  <Plus className="h-4 w-4" /> Create the first key
                </Button>
              </div>
            )
          ) : null}

          {panel === 'drafts' ? (
            drafts.isLoading ? (
              <div className="space-y-2">
                <SkeletonBlock className="h-16" />
                <SkeletonBlock className="h-16" />
              </div>
            ) : drafts.isError ? (
              <ErrorState title="Could not load drafts" onRetry={() => drafts.refetch()} />
            ) : drafts.data?.length ? (
              <ul className="space-y-2">
                {drafts.data.map((draft) => (
                  <li
                    key={draft.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-card/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setEditingDraft(draft)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEditingDraft(draft);
                        }
                      }}
                      className="min-w-0 flex-1 cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <p className="truncate text-sm font-medium hover:text-primary">{draft.description}</p>
                      <p className="mono mt-1 text-[11px] text-muted-foreground">
                        {calendarDay(draft.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        {' · '}
                        {draft.splits.length} splits · {formatINR(total(draft.splits))}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 gap-1.5"
                        onClick={() => setEditingDraft(draft)}
                      >
                        <Pencil className="h-3.5 w-3.5" /> View / Edit
                      </Button>
                      <Button
                        size="sm"
                        className="h-9 gap-1.5"
                        disabled={bulk.isPending}
                        onClick={() =>
                          bulk.mutate(
                            { ids: [draft.id], action: 'approve' },
                            {
                              onSuccess: () => toast.success('Draft approved and posted'),
                              onError: () => toast.error('Could not approve that draft'),
                            }
                          )
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 gap-1.5 text-muted-foreground hover:text-destructive"
                        disabled={bulk.isPending}
                        onClick={() =>
                          bulk.mutate(
                            { ids: [draft.id], action: 'void' },
                            {
                              onSuccess: () => toast.success('Draft rejected'),
                              onError: () => toast.error('Could not reject that draft'),
                            }
                          )
                        }
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-border p-8 text-center">
                <CheckCircle2 className="mx-auto h-6 w-6 text-success" />
                <p className="mt-3 text-sm font-medium">Inbox zero</p>
                <p className="mt-1 text-xs text-muted-foreground">Drafts posted by AI keys land here for your approval.</p>
              </div>
            )
          ) : null}

          {panel === 'activity' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                <div className="flex items-center gap-3">
                  <Switch
                    id="mcp-audit-toggle"
                    checked={auditEnabled}
                    disabled={settings.isLoading || updateSettings.isPending}
                    onCheckedChange={(checked) =>
                      updateSettings.mutate(
                        { auditEnabled: checked },
                        {
                          onSuccess: () =>
                            toast.success(
                              checked ? 'MCP call logging enabled' : 'MCP call logging disabled to save DB space'
                            ),
                          onError: () => toast.error('Could not update logging setting'),
                        }
                      )
                    }
                  />
                  <div>
                    <Label htmlFor="mcp-audit-toggle" className="cursor-pointer text-sm font-medium">
                      Log MCP tool calls
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      {auditEnabled
                        ? `Recording tool calls & args (${auditCount} stored in DB)`
                        : `Logging paused (${auditCount} existing row${auditCount === 1 ? '' : 's'} in DB)`}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5 text-muted-foreground hover:text-destructive"
                  disabled={auditCount === 0 || clearAudit.isPending}
                  onClick={() => setClearConfirmOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear logs
                </Button>
              </div>

              {audit.isLoading ? (
                <SkeletonBlock className="h-48" />
              ) : audit.isError ? (
                <ErrorState title="Could not load activity" onRetry={() => audit.refetch()} />
              ) : audit.data?.length ? (
                <>
                  {/* Mobile stacked audit cards */}
                  <ul className="space-y-2 sm:hidden">
                    {audit.data.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-xl border border-border bg-card/40 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="mono min-w-0 truncate text-[12px] font-medium text-foreground">
                            {entry.tool}
                          </p>
                          <span
                            className={cn(
                              'shrink-0 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.1em]',
                              statusStyles[entry.status] ?? 'border-border text-muted-foreground'
                            )}
                          >
                            {entry.status}
                          </span>
                        </div>
                        {entry.summary ? (
                          <p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">{entry.summary}</p>
                        ) : null}
                        {entry.error ? (
                          <p className="mt-1 line-clamp-2 text-[11.5px] text-destructive">{entry.error}</p>
                        ) : null}
                        <p className="mono mt-2 text-[11px] text-muted-foreground">
                          {entry.tokenName ?? '-'} · {relative(entry.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <div className="-mx-2 hidden overflow-x-auto sm:block">
                    <table className="w-full min-w-[520px] border-collapse text-sm">
                      <thead>
                        <tr className="text-left">
                          <th className="eyebrow px-2 pb-2">Tool</th>
                          <th className="eyebrow px-2 pb-2">Key</th>
                          <th className="eyebrow px-2 pb-2">Status</th>
                          <th className="eyebrow px-2 pb-2 text-right">When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.data.map((entry) => (
                          <tr key={entry.id} className="border-t border-border/70">
                            <td className="px-2 py-2.5">
                              <p className="mono text-[12px]">{entry.tool}</p>
                              {entry.summary ? (
                                <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{entry.summary}</p>
                              ) : null}
                              {entry.error ? (
                                <p className="mt-0.5 line-clamp-1 text-[11px] text-destructive">{entry.error}</p>
                              ) : null}
                            </td>
                            <td className="px-2 py-2.5 text-xs text-muted-foreground">{entry.tokenName ?? '-'}</td>
                            <td className="px-2 py-2.5">
                              <span
                                className={cn(
                                  'rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.1em]',
                                  statusStyles[entry.status] ?? 'border-border text-muted-foreground'
                                )}
                              >
                                {entry.status}
                              </span>
                            </td>
                            <td className="mono px-2 py-2.5 text-right text-[11px] text-muted-foreground">
                              {relative(entry.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-border p-8 text-center">
                  <Clock3 className="mx-auto h-6 w-6 text-muted-foreground" />
                  <p className="mt-3 text-sm font-medium">{auditEnabled ? 'No calls yet' : 'Logging is disabled'}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {auditEnabled
                      ? 'Every tool call from your AI client shows up here.'
                      : 'Turn logging back on above whenever you want to inspect tool calls.'}
                  </p>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <aside className="min-w-0 space-y-4">
          <div className="panel space-y-3 p-5">
            <p className="eyebrow">Endpoint</p>
            {setup.isLoading ? (
              <SkeletonBlock className="h-9" />
            ) : setup.isError ? (
              <ErrorState title="Could not load setup" onRetry={() => setup.refetch()} />
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <code className="mono min-w-0 flex-1 truncate rounded-lg border border-border bg-muted/40 px-2.5 py-2 text-[11px]">
                    {secureMcpEndpoint(setup.data?.url)}
                  </code>
                  <CopyButton value={secureMcpEndpoint(setup.data?.url)} label="Copy" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-lg border border-border bg-muted/30 px-2 py-2.5">
                    <p className="mono text-lg tabular-nums">{readTools}</p>
                    <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Read tools</p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 px-2 py-2.5">
                    <p className="mono text-lg tabular-nums">{writeTools}</p>
                    <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Write tools</p>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="panel space-y-3 p-5">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <p className="eyebrow">Three steps</p>
            </div>
            <ol className="space-y-3">
              {[
                ['Create a key', 'Pick read-only or let it post drafts you approve.'],
                ['Paste the config', 'Drop the JSON into Claude Desktop or run the Claude Code command.'],
                ['Ask in plain words', '“Move ₹2,000 from savings to rent” arrives as a draft.'],
              ].map(([title, body], index) => (
                <li key={title} className="flex gap-3">
                  <span className="mono mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-[10px] text-primary-strong">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-xs font-medium">{title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="panel space-y-3 p-5">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <p className="eyebrow">ChatGPT (OAuth)</p>
            </div>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              ChatGPT connectors require OAuth instead of an API key. Use your public HTTPS URL:
            </p>
            <ol className="space-y-2 text-[11px] leading-relaxed text-muted-foreground">
              <li>1. In ChatGPT → Apps &amp; Connectors (Developer Mode) → Create connector.</li>
              <li>2. Paste the <span className="font-medium text-foreground">Endpoint</span> URL above and pick <span className="font-medium text-foreground">OAuth</span>.</li>
              <li>3. If registration fails behind a proxy, generate client credentials below for <span className="font-medium text-foreground">Advanced OAuth settings</span>:</li>
            </ol>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-full gap-1.5"
              disabled={createOAuthClient.isPending}
              onClick={async () => {
                try {
                  const client = await stepUp.run({ action: 'mcp.oauth_client_create' }, (grant) =>
                    createOAuthClient.mutateAsync(grant ? { stepUp: grant } : undefined),
                  );
                  setOauthClient(client);
                  toast.success('OAuth client credentials generated');
                } catch {
                  toast.error('Could not generate OAuth credentials');
                }
              }}
            >
              {createOAuthClient.isPending ? <SparkBars size="xs" bars={3} /> : <KeyRound className="h-3.5 w-3.5" />}
              Generate ChatGPT OAuth Client
            </Button>
            {oauthClient ? (
              <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/[0.04] p-3 text-[11px]">
                <div className="space-y-1">
                  <p className="eyebrow">Client ID</p>
                  <div className="flex items-center gap-1.5">
                    <code className="mono min-w-0 flex-1 truncate rounded border border-border bg-background/70 px-2 py-1">{oauthClient.clientId}</code>
                    <CopyButton value={oauthClient.clientId} label="Copy" />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="eyebrow">Client Secret</p>
                  <div className="flex items-center gap-1.5">
                    <code className="mono min-w-0 flex-1 truncate rounded border border-border bg-background/70 px-2 py-1">{oauthClient.clientSecret}</code>
                    <CopyButton value={oauthClient.clientSecret} label="Copy" />
                  </div>
                </div>
                <div className="space-y-1 text-[10.5px] text-muted-foreground">
                  <p>Auth URL: <code className="mono text-foreground">{oauthClient.authorizationUrl}</code></p>
                  <p>Token URL: <code className="mono text-foreground">{oauthClient.tokenUrl}</code></p>
                  <p>Scopes: <code className="mono text-foreground">{oauthClient.scope}</code></p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="panel space-y-2 p-5">
            <p className="eyebrow">What you can ask</p>
            <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
              <li>“How much did I spend on food this month?”</li>
              <li>“What is my net worth today?”</li>
              <li>“Show my last five rent payments.”</li>
              <li>“Log ₹450 for petrol yesterday.”</li>
            </ul>
            <p className="text-[11px] text-muted-foreground">
              Questions are answered from your ledger straight away. Anything that writes lands as a draft you approve here first.
            </p>
          </div>

          <div className="rounded-xl border border-warning/25 bg-warning/[0.06] p-4">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-warning" />
              <p className="text-xs font-medium">Keys are passwords</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
              Revoke a key the moment you stop using a client. Revoked keys fail on the next call.
            </p>
          </div>
        </aside>
      </div>

      <KeyEditorDialog
        open={editorOpen}
        editing={editingKey}
        onOpenChange={(next) => {
          setEditorOpen(next);
          if (!next) setEditingKey(null);
        }}
        onCreated={setCreatedKey}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => (!open ? setDeleteTarget(null) : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.name}” permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the key row from your database and immediately blocks any client using it. Past audit log
              entries are kept unless you clear logs.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteToken.isPending}
              onClick={() => {
                if (!deleteTarget) return;
                const target = deleteTarget;
                setDeleteTarget(null);
                void stepUp
                  .run({ action: 'mcp.token_delete', targetId: target.id }, (grant) =>
                    deleteToken.mutateAsync(grant ? { id: target.id, stepUp: grant } : target.id),
                  )
                  .then(() => toast.success(`${target.name} deleted`))
                  .catch((error: unknown) => {
                    if (error instanceof Error && error.message === 'cancelled') return;
                    toast.error(extractServerError(error, 'Could not delete that key').message);
                  });
              }}
            >
              Delete key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all MCP activity logs?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes {auditCount} stored MCP audit log{auditCount === 1 ? '' : 's'} to free space. One tombstone
              entry stays behind recording that the log was cleared, so the history never silently disappears.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={clearAudit.isPending}
              onClick={() => {
                clearAudit.mutate(undefined, {
                  onSuccess: (res) => {
                    toast.success(`Cleared ${res.deletedCount} MCP log${res.deletedCount === 1 ? '' : 's'} — a tombstone entry records the clear`);
                    setClearConfirmOpen(false);
                  },
                  onError: () => toast.error('Could not clear MCP logs'),
                });
              }}
            >
              Clear logs
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <TransactionDialog
        open={Boolean(editingDraft)}
        onOpenChange={(open) => {
          if (!open) setEditingDraft(null);
        }}
        transaction={editingDraft}
        onSuccess={() => {
          setEditingDraft(null);
          void drafts.refetch();
        }}
      />
      {stepUp.dialog}
    </div>
  );
}
