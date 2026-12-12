import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Maximize2,
  Pencil,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { PageHelpButton } from '@/components/system/PageGuide';
import {
  INITIAL_AI_MESSAGES,
  loadAiThread,
  loadStoredAiConfig,
  saveAiThread,
  saveStoredAiConfig,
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

export function AiAgentWorkspace({
  compact = false,
  onExpandToTab,
}: {
  compact?: boolean;
  onExpandToTab?: () => void;
}) {
  const providersQuery = useAiProviders();
  const toolsQuery = useAiTools();
  const testProvider = useTestAiProvider();
  const runAgent = useRunAiAgent();
  const executeTool = useExecuteAiTool();

  const [config, setConfig] = useState<StoredAiAgentConfig>(() => loadStoredAiConfig());
  const [messages, setMessages] = useState<AiChatItem[]>(() => loadAiThread());
  const [draft, setDraft] = useState('');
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

  const [editingSetup, setEditingSetup] = useState<boolean>(() => {
    const initial = loadStoredAiConfig();
    const entry = initial.entries[initial.provider];
    return initial.provider === 'openai_compatible' ? !entry.baseUrl.trim() : !entry.apiKey.trim();
  });

  useEffect(() => {
    saveStoredAiConfig(config);
  }, [config]);

  useEffect(() => {
    saveAiThread(messages);
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, runAgent.isPending, editingSetup]);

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
    setEditingSetup(false);
    toast.success('AI settings updated');
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || runAgent.isPending) return;
    if (!isConfigured) {
      setEditingSetup(true);
      toast.error('Set up your AI API key first.');
      return;
    }

    const userItem: AiChatItem = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextThread = [...messages, userItem];
    setMessages(nextThread);
    if (!overrideText) setDraft('');

    try {
      const result = await runAgent.mutateAsync({
        provider: config.provider,
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
        messages: nextThread
          .filter((item) => item.id !== 'welcome')
          .map((item) => ({ role: item.role, content: item.content })),
        writePolicy: config.writePolicy,
        writeMode: config.writeMode,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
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

  const handleApproveAction = async (msgId: string, action: PendingWriteAction) => {
    if (runningActionId) return;
    setRunningActionId(action.id);
    try {
      const executed = await executeTool.mutateAsync({
        tool: action.tool,
        arguments: action.arguments,
        writeMode: config.writeMode,
      });
      if (executed.isError) {
        toast.error(`Tool failed: ${JSON.stringify(executed.result)}`);
      } else {
        toast.success(`${action.tool} completed`);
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

  const handleClearChat = () => {
    setMessages(INITIAL_AI_MESSAGES);
  };

  return (
    <section
      className={cn(
        'flex flex-col overflow-hidden',
        compact ? 'h-full bg-card' : 'panel h-[640px]',
      )}
    >
      {/* Minimal Header — when configured, shows active model badge + Edit button on right */}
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
                ? `${activeEntry.model || activePreset?.defaultModel} · ${toolsQuery.data?.length ?? 0} MCP tools`
                : 'Connect any AI provider key to get started'}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!editingSetup && messages.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Reset conversation"
              title="Reset conversation"
              onClick={handleClearChat}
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
          {!editingSetup ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-[12px]"
              onClick={() => setEditingSetup(true)}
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
              onClick={() => setEditingSetup(false)}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>

      {editingSetup ? (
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
                            {tool.tool}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {item.pendingActions?.map((action) => {
                      const resolved = item.resolvedIds?.includes(action.id);
                      const skipped = item.skippedIds?.includes(action.id);
                      return (
                        <div
                          key={action.id}
                          className="space-y-2 rounded-xl border border-primary/30 bg-primary-soft/30 p-3 text-[12px]"
                        >
                          <div className="font-semibold text-foreground">{action.tool}</div>
                          <pre className="overflow-x-auto rounded bg-background/60 p-2 font-mono text-[11px] text-muted-foreground">
                            {JSON.stringify(action.arguments, null, 2)}
                          </pre>
                          {resolved ? (
                            <span className="inline-flex items-center gap-1 text-success">
                              <Check className="h-3.5 w-3.5" /> Saved to FinTrack
                            </span>
                          ) : skipped ? (
                            <span className="text-muted-foreground">Skipped</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 gap-1.5"
                                disabled={Boolean(runningActionId)}
                                onClick={() => void handleApproveAction(item.id, action)}
                              >
                                {runningActionId === action.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                                {config.writeMode === 'DIRECT' ? 'Approve & Post' : 'Save Draft'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8"
                                disabled={Boolean(runningActionId)}
                                onClick={() => handleSkipAction(item.id, action.id)}
                              >
                                Skip
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {runAgent.isPending ? (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2.5 text-[13px] text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  Running MCP tools…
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
            Record entries and query your books using your own AI API key.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">
          <Wrench className="h-3.5 w-3.5 text-primary" />
          <span>{toolsQuery.data?.length ?? 0} MCP tools</span>
        </div>
      </div>

      <AiAgentWorkspace />
    </div>
  );
}
