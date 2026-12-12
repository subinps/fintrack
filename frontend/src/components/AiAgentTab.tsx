import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Bot,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { PageHelpButton } from '@/components/system/PageGuide';
import { useGetAccounts } from '../hooks/useQueries';
import {
  applyMemoryMutations,
  INITIAL_AI_MESSAGES,
  loadAiThread,
  loadStoredAiConfig,
  loadStoredMemories,
  saveAiThread,
  saveStoredAiConfig,
  saveStoredMemories,
  useAiProviders,
  useAiTools,
  useExecuteAiTool,
  useRunAiAgent,
  useTestAiProvider,
  type AiChatItem,
  type AiWriteMode,
  type AiWritePolicy,
  type PendingWriteAction,
  type StoredAiAgentConfig,
  type WebLlmProviderId,
} from '../hooks/useAiAgent';

const QUICK_PROMPTS = [
  'Record ₹240 coffee expense',
  'What is my net worth breakdown?',
  'How much is safe to spend?',
  'Show my last 5 transactions',
] as const;

type WorkspaceView = 'chat' | 'setup' | 'memories';

function matchAccountByName<T extends { name: string }>(accounts: T[], query: string): string {
  const clean = query.trim().toLowerCase();
  if (!clean) return '';
  return (
    accounts.find((a) => a.name.toLowerCase() === clean)?.name ??
    accounts.find((a) => a.name.toLowerCase().includes(clean) || clean.includes(a.name.toLowerCase()))?.name ??
    ''
  );
}

function ActionApprovalCard({
  action,
  writeMode,
  paymentAccounts,
  expenseAccounts,
  resolved,
  skipped,
  busy,
  onApprove,
  onSkip,
}: {
  action: PendingWriteAction;
  writeMode: AiWriteMode;
  paymentAccounts: Array<{ id: number; name: string; type: string }>;
  expenseAccounts: Array<{ id: number; name: string }>;
  resolved?: boolean;
  skipped?: boolean;
  busy: boolean;
  onApprove: (editedArgs: Record<string, unknown>, rememberDefaultAccount?: string) => void;
  onSkip: () => void;
}) {
  const isQuickExpense = action.tool === 'quick_add_expense';
  const initialPaid = String(action.arguments?.paid_from ?? action.arguments?.paidFrom ?? '').trim();
  const initialCategory = String(action.arguments?.category ?? '').trim();

  const matchedPaid = useMemo(
    () => matchAccountByName(paymentAccounts, initialPaid),
    [paymentAccounts, initialPaid],
  );
  const matchedCat = useMemo(
    () => matchAccountByName(expenseAccounts, initialCategory),
    [expenseAccounts, initialCategory],
  );

  const [selectedAccount, setSelectedAccount] = useState(() => matchedPaid || initialPaid);
  const [selectedCategory, setSelectedCategory] = useState(() => matchedCat || initialCategory);
  const [editingAccount, setEditingAccount] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(false);

  useEffect(() => {
    if (matchedPaid && (!selectedAccount || selectedAccount === initialPaid)) {
      setSelectedAccount(matchedPaid);
    }
  }, [matchedPaid, selectedAccount, initialPaid]);

  useEffect(() => {
    if (matchedCat && (!selectedCategory || selectedCategory === initialCategory)) {
      setSelectedCategory(matchedCat);
    }
  }, [matchedCat, selectedCategory, initialCategory]);

  const amount = action.arguments?.amount;
  const description = String(action.arguments?.description ?? action.label ?? action.tool);
  const missingAccount = isQuickExpense && !selectedAccount.trim();
  const missingCategory = isQuickExpense && expenseAccounts.length > 0 && !selectedCategory.trim();
  const missingAny = missingAccount || missingCategory;

  return (
    <div className="space-y-2.5 rounded-xl border border-primary/30 bg-primary-soft/25 p-3 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">
          {isQuickExpense ? `${description} · ₹${amount ?? ''}` : action.label || action.tool}
        </span>
        {isQuickExpense && !resolved && !skipped ? (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-medium',
              missingAny
                ? 'bg-warning-soft/50 text-warning'
                : 'bg-success-soft/50 text-success',
            )}
          >
            {missingAny ? 'Needs account' : 'Draft ready'}
          </span>
        ) : null}
      </div>

      {isQuickExpense && !resolved && !skipped ? (
        <div className="space-y-2">
          {/* Paid from: ask dropdown ONLY if missing or user clicked Change */}
          {missingAccount || editingAccount ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-background/80 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-medium text-foreground">
                  {missingAccount ? 'Which account did you pay from?' : 'Change paying account'}
                </Label>
                {editingAccount && !missingAccount ? (
                  <button
                    type="button"
                    onClick={() => setEditingAccount(false)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Done
                  </button>
                ) : null}
              </div>
              <Select
                value={selectedAccount}
                onValueChange={(val) => {
                  setSelectedAccount(val);
                  setEditingAccount(false);
                }}
              >
                <SelectTrigger className={cn('h-8 bg-background text-[12px]', missingAccount && 'border-primary')}>
                  <SelectValue placeholder="Choose bank, cash, or card…" />
                </SelectTrigger>
                <SelectContent>
                  {paymentAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.name}>
                      {acc.name} ({acc.type === 'LIABILITY' ? 'Card/Debt' : 'Bank/Cash'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedAccount ? (
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={rememberAccount}
                    onChange={(e) => setRememberAccount(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span>Remember {selectedAccount} as default account</span>
                </label>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                Paid from: <strong className="font-medium text-foreground">{selectedAccount}</strong>
              </span>
              <button
                type="button"
                onClick={() => setEditingAccount(true)}
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <Pencil className="h-3 w-3" />
                Change
              </button>
            </div>
          )}

          {/* Category: ask dropdown ONLY if missing or user clicked Change */}
          {missingCategory || editingCategory ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-background/80 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-medium text-foreground">
                  {missingCategory ? 'Choose expense category' : 'Change category'}
                </Label>
                {editingCategory && !missingCategory ? (
                  <button
                    type="button"
                    onClick={() => setEditingCategory(false)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Done
                  </button>
                ) : null}
              </div>
              <Select
                value={selectedCategory}
                onValueChange={(val) => {
                  setSelectedCategory(val);
                  setEditingCategory(false);
                }}
              >
                <SelectTrigger className={cn('h-8 bg-background text-[12px]', missingCategory && 'border-primary')}>
                  <SelectValue placeholder="Choose category…" />
                </SelectTrigger>
                <SelectContent>
                  {expenseAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.name}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : selectedCategory ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                Category: <strong className="font-medium text-foreground">{selectedCategory}</strong>
              </span>
              {expenseAccounts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setEditingCategory(true)}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  <Pencil className="h-3 w-3" />
                  Change
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : !isQuickExpense ? (
        <div className="space-y-1 rounded bg-background/60 p-2 text-[11px] text-muted-foreground">
          {Object.entries(action.arguments ?? {}).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <span className="font-medium text-foreground">{k}</span>
              <span className="truncate">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
            </div>
          ))}
        </div>
      ) : null}

      {resolved ? (
        <span className="inline-flex items-center gap-1 text-success">
          <Check className="h-3.5 w-3.5" />
          {selectedAccount ? `Saved using ${selectedAccount}` : 'Saved to FinTrack'}
        </span>
      ) : skipped ? (
        <span className="text-muted-foreground">Skipped</span>
      ) : (
        <div className="flex items-center gap-2 pt-0.5">
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5"
            disabled={busy || missingAny}
            onClick={() => {
              const nextArgs = isQuickExpense
                ? {
                    ...action.arguments,
                    paid_from: selectedAccount,
                    ...(selectedCategory ? { category: selectedCategory } : {}),
                  }
                : action.arguments;
              onApprove(nextArgs, isQuickExpense && rememberAccount && selectedAccount ? selectedAccount : undefined);
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {writeMode === 'DIRECT' ? 'Post' : 'Save Draft'}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy} onClick={onSkip}>
            Skip
          </Button>
        </div>
      )}
    </div>
  );
}

export function AiAgentWorkspace({
  compact = false,
  onExpandToTab,
}: {
  compact?: boolean;
  onExpandToTab?: () => void;
}) {
  const providersQuery = useAiProviders();
  const accountsQuery = useGetAccounts();
  const testProvider = useTestAiProvider();
  const runAgent = useRunAiAgent();
  const executeTool = useExecuteAiTool();

  const [config, setConfig] = useState<StoredAiAgentConfig>(() => loadStoredAiConfig());
  const [memories, setMemories] = useState<string[]>(() => loadStoredMemories());
  const [newMemoryDraft, setNewMemoryDraft] = useState('');
  const [defaultMemAccount, setDefaultMemAccount] = useState('');
  const [messages, setMessages] = useState<AiChatItem[]>(() => loadAiThread());
  const [draft, setDraft] = useState('');
  const [liveStatus, setLiveStatus] = useState('Understanding your request…');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const providers = providersQuery.data ?? [];
  const activePreset = useMemo(
    () => providers.find((item) => item.id === config.provider) ?? providers[0],
    [providers, config.provider],
  );
  const activeEntry = config.entries[config.provider];

  const isConfigured = activePreset?.requiresApiKey
    ? Boolean(activeEntry.apiKey.trim())
    : Boolean(activeEntry.baseUrl.trim());

  const [view, setView] = useState<WorkspaceView>(() => {
    const initial = loadStoredAiConfig();
    const entry = initial.entries[initial.provider];
    const configured = initial.provider === 'openai_compatible' ? Boolean(entry.baseUrl.trim()) : Boolean(entry.apiKey.trim());
    return configured ? 'chat' : 'setup';
  });

  const paymentAccounts = useMemo(
    () =>
      (accountsQuery.data ?? []).filter(
        (a) => a.type === 'ASSET' || a.type === 'LIABILITY',
      ),
    [accountsQuery.data],
  );
  const expenseAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => a.type === 'EXPENSE'),
    [accountsQuery.data],
  );

  useEffect(() => {
    saveStoredAiConfig(config);
  }, [config]);

  useEffect(() => {
    saveAiThread(messages);
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, runAgent.isPending, liveStatus, view]);

  const updateActiveEntry = (patch: Partial<typeof activeEntry>) => {
    setConfig((prev) => ({
      ...prev,
      entries: {
        ...prev.entries,
        [prev.provider]: {
          ...prev.entries[prev.provider],
          ...patch,
        },
      },
    }));
  };

  const handleTest = async () => {
    try {
      const res = await testProvider.mutateAsync({
        provider: config.provider,
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
      });
      toast.success(`Connected to ${res.provider} (${res.model})`);
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
        (error instanceof Error ? error.message : 'Connection failed');
      toast.error(msg);
    }
  };

  const handleDoneSetup = () => {
    if (!isConfigured) {
      toast.error(
        activePreset?.requiresApiKey
          ? `Enter your ${activePreset.label} API key first.`
          : 'Enter a Base URL for your custom provider first.',
      );
      return;
    }
    setView('chat');
    toast.success('AI settings updated');
  };

  const handleAddMemory = (textOverride?: string) => {
    const clean = (textOverride ?? newMemoryDraft).trim();
    if (!clean) return;
    const updated = applyMemoryMutations(memories, [{ action: 'save', text: clean }]);
    setMemories(updated);
    if (!textOverride) setNewMemoryDraft('');
    toast.success('Saved to AI memories');
  };

  const handleRemoveMemory = (idx: number) => {
    const next = saveStoredMemories(memories.filter((_, i) => i !== idx));
    setMemories(next);
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || runAgent.isPending) return;
    if (!isConfigured) {
      setView('setup');
      toast.error('Set up your AI API key first.');
      return;
    }

    const userItem: AiChatItem = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextThread = [...messages, userItem];
    setMessages(nextThread);
    if (!overrideText) setDraft('');
    setLiveStatus(`Asking ${activePreset?.label ?? 'AI'}…`);

    try {
      const result = await runAgent.mutateAsync({
        provider: config.provider,
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
        messages: nextThread
          .filter((item) => item.id !== 'welcome')
          .map((item) => ({ role: item.role, content: item.content })),
        memories,
        writePolicy: config.writePolicy,
        writeMode: config.writeMode,
        onStatus: (statusText) => setLiveStatus(statusText),
      });

      if (result.memoryOperations?.length) {
        setMemories((prev) => applyMemoryMutations(prev, result.memoryOperations));
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
          memoryOperations: result.memoryOperations,
          resolvedIds: [],
          skippedIds: [],
        },
      ]);
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
        (error instanceof Error ? error.message : 'AI request failed');
      toast.error(msg);
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'assistant', content: `Error: ${msg}` },
      ]);
    }
  };

  const handleApproveAction = async (
    msgId: string,
    action: PendingWriteAction,
    editedArgs: Record<string, unknown>,
    rememberDefaultAccount?: string,
  ) => {
    if (runningActionId) return;
    setRunningActionId(action.id);
    try {
      const executed = await executeTool.mutateAsync({
        tool: action.tool,
        arguments: editedArgs,
        writeMode: config.writeMode,
      });
      if (executed.isError) {
        toast.error(`Could not save: ${JSON.stringify(executed.result)}`);
      } else {
        if (rememberDefaultAccount) {
          setMemories((prev) =>
            applyMemoryMutations(prev, [
              { action: 'save', text: `Default paying account: ${rememberDefaultAccount}` },
            ]),
          );
        }
        toast.success(
          rememberDefaultAccount
            ? `Saved & remembered ${rememberDefaultAccount} as default`
            : 'Saved to FinTrack',
        );
      }
      setMessages((prev) =>
        prev.map((item) =>
          item.id === msgId
            ? {
                ...item,
                executedTools: [...(item.executedTools ?? []), executed],
                resolvedIds: [...(item.resolvedIds ?? []), action.id],
              }
            : item,
        ),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not run tool';
      toast.error(msg);
    } finally {
      setRunningActionId(null);
    }
  };

  const handleSkipAction = (msgId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((item) =>
        item.id === msgId ? { ...item, skippedIds: [...(item.skippedIds ?? []), actionId] } : item,
      ),
    );
  };

  return (
    <section
      className={cn(
        'flex flex-col overflow-hidden',
        compact ? 'h-full bg-card' : 'panel h-[640px]',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-b border-border px-4 py-3',
          compact && 'pr-14',
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
            <Bot className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold text-foreground">
              {isConfigured ? activePreset?.label : 'Setup FinTrack AI'}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              {isConfigured
                ? `${activeEntry.model || activePreset?.defaultModel} · ${memories.length} ${memories.length === 1 ? 'memory' : 'memories'}`
                : 'Connect any AI provider key to get started'}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {view === 'chat' && messages.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Reset conversation"
              title="Reset conversation"
              onClick={() => setMessages(INITIAL_AI_MESSAGES)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {compact && onExpandToTab ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Open full FinTrack AI view"
              title="Open full view"
              onClick={onExpandToTab}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant={view === 'memories' ? 'secondary' : 'outline'}
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-[12px]"
            onClick={() => setView(view === 'memories' ? 'chat' : 'memories')}
          >
            <Bookmark className="h-3 w-3" />
            Memories{memories.length > 0 ? ` (${memories.length})` : ''}
          </Button>
          {view !== 'setup' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-[12px]"
              onClick={() => setView('setup')}
            >
              <Pencil className="h-3 w-3" />
              Edit
            </Button>
          ) : isConfigured ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-[12px]"
              onClick={() => setView('chat')}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>

      {view === 'memories' ? (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-md space-y-4">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">Saved AI Memories</h2>
              <p className="text-[12px] text-muted-foreground">
                Preferences saved here are automatically applied when recording entries (like which default account to use). You can also tell the AI “Remember…” in chat.
              </p>
            </div>

            {paymentAccounts.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
                <Label className="text-[12px]">Quick default paying account</Label>
                <div className="flex gap-2">
                  <Select value={defaultMemAccount} onValueChange={setDefaultMemAccount}>
                    <SelectTrigger className="h-8 flex-1 bg-background text-[12px]">
                      <SelectValue placeholder="Choose default account…" />
                    </SelectTrigger>
                    <SelectContent>
                      {paymentAccounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.name}>
                          {acc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8"
                    disabled={!defaultMemAccount}
                    onClick={() => {
                      handleAddMemory(`Default paying account: ${defaultMemAccount}`);
                      setDefaultMemAccount('');
                    }}
                  >
                    Save default
                  </Button>
                </div>
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddMemory();
              }}
              className="flex gap-2"
            >
              <Input
                value={newMemoryDraft}
                onChange={(e) => setNewMemoryDraft(e.target.value)}
                placeholder="e.g. Always categorize Swiggy under Food"
                className="flex-1"
              />
              <Button type="submit" size="sm" disabled={!newMemoryDraft.trim()} className="gap-1">
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>

            {memories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-[12px] text-muted-foreground">
                No memories saved yet. Add one above or pick a default account.
              </div>
            ) : (
              <div className="space-y-2">
                {memories.map((mem, idx) => (
                  <div
                    key={`${mem}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-[12.5px]"
                  >
                    <span className="text-foreground">{mem}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Remove memory"
                      onClick={() => handleRemoveMemory(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : view === 'setup' ? (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-md space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              <h2 className="text-[15px] font-semibold text-foreground">AI Provider (BYOK)</h2>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-provider-drawer' : 'ai-provider'}>Provider</Label>
              <Select
                value={config.provider}
                onValueChange={(value) =>
                  setConfig((prev) => ({ ...prev, provider: value as WebLlmProviderId }))
                }
              >
                <SelectTrigger id={compact ? 'ai-provider-drawer' : 'ai-provider'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {preset.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activePreset ? (
                <p className="text-[12px] text-muted-foreground">{activePreset.hint}</p>
              ) : null}
            </div>

            {activePreset?.supportsBaseUrl ? (
              <div className="space-y-1.5">
                <Label htmlFor={compact ? 'ai-base-url-drawer' : 'ai-base-url'}>Base URL</Label>
                <Input
                  id={compact ? 'ai-base-url-drawer' : 'ai-base-url'}
                  value={activeEntry.baseUrl}
                  onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                  placeholder="https://openrouter.ai/api/v1"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-api-key-drawer' : 'ai-api-key'}>
                API Key {activePreset?.requiresApiKey ? '' : '(optional for local endpoints)'}
              </Label>
              <Input
                id={compact ? 'ai-api-key-drawer' : 'ai-api-key'}
                type="password"
                value={activeEntry.apiKey}
                onChange={(e) => updateActiveEntry({ apiKey: e.target.value })}
                placeholder="Paste your provider API key"
              />
              <p className="text-[11px] text-muted-foreground">
                Stored in this browser only and cleared when you sign out.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-model-drawer' : 'ai-model'}>Model</Label>
              <Input
                id={compact ? 'ai-model-drawer' : 'ai-model'}
                value={activeEntry.model}
                onChange={(e) => updateActiveEntry({ model: e.target.value })}
                placeholder={activePreset?.defaultModel}
              />
              {activePreset?.suggestedModels.length ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activePreset.suggestedModels.map((candidate) => (
                    <button
                      key={candidate}
                      type="button"
                      onClick={() => updateActiveEntry({ model: candidate })}
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                        activeEntry.model === candidate
                          ? 'border-primary bg-primary-soft text-primary-strong'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {candidate}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center gap-2 text-[12px] font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <span>Write Safety</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Approval</Label>
                  <Select
                    value={config.writePolicy}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writePolicy: value as AiWritePolicy }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CONFIRM">Ask before writing</SelectItem>
                      <SelectItem value="AUTO">Run automatically</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select
                    value={config.writeMode}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writeMode: value as AiWriteMode }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DRAFT">Save as Draft</SelectItem>
                      <SelectItem value="DIRECT">Post directly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                disabled={testProvider.isPending || !isConfigured}
                onClick={() => void handleTest()}
              >
                {testProvider.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Test
              </Button>
              <Button
                type="button"
                className="flex-1 gap-1.5"
                disabled={!isConfigured}
                onClick={handleDoneSetup}
              >
                <Check className="h-4 w-4" />
                Save & chat
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {messages.length === 1 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Quick prompts
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => void handleSend(item)}
                      disabled={runAgent.isPending}
                      className="rounded-full border border-border bg-surface px-3 py-1.5 text-[12px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft/50 disabled:opacity-50"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((item) => {
              const isUser = item.role === 'user';
              return (
                <div key={item.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[88%] space-y-2.5 rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed',
                      isUser
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-surface text-foreground',
                    )}
                  >
                    <p className="whitespace-pre-wrap">{item.content}</p>

                    {item.executedTools && item.executedTools.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.executedTools.map((tool, index) => (
                          <span
                            key={`${tool.id}-${index}`}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                              tool.isError
                                ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                : 'border-success/30 bg-success/10 text-success',
                            )}
                          >
                            {tool.isError ? (
                              <AlertCircle className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {tool.label || tool.tool}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {item.pendingActions?.map((action) => (
                      <ActionApprovalCard
                        key={action.id}
                        action={action}
                        writeMode={config.writeMode}
                        paymentAccounts={paymentAccounts}
                        expenseAccounts={expenseAccounts}
                        resolved={item.resolvedIds?.includes(action.id)}
                        skipped={item.skippedIds?.includes(action.id)}
                        busy={runningActionId === action.id}
                        onApprove={(editedArgs, rememberDefaultAccount) =>
                          void handleApproveAction(item.id, action, editedArgs, rememberDefaultAccount)
                        }
                        onSkip={() => handleSkipAction(item.id, action.id)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {runAgent.isPending ? (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2.5 text-[13px] text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  <span>{liveStatus}</span>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2 border-t border-border p-3 sm:p-4"
          >
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Record ₹350 lunch or ask about your money…"
              disabled={runAgent.isPending}
              className="flex-1"
            />
            <Button
              type="submit"
              disabled={!draft.trim() || runAgent.isPending}
              className="gap-1.5"
            >
              <Send className="h-4 w-4" />
              {!compact ? 'Send' : null}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

export function AiAgentTab() {
  const toolsQuery = useAiTools();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">FinTrack AI</h1>
            <PageHelpButton pageKey="ai-agent" />
          </div>
          <p className="text-[13px] text-muted-foreground">
            Record entries, save account defaults as memories, and query your books with any AI key.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">
          <Wrench className="h-3.5 w-3.5 text-primary" />
          <span>{toolsQuery.data?.length ?? 0} tools ready</span>
        </div>
      </div>

      <AiAgentWorkspace />
    </div>
  );
}
