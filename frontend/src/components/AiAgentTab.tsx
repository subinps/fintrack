import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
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
  loadStoredAiConfig,
  saveStoredAiConfig,
  useAiProviders,
  useAiTools,
  useExecuteAiTool,
  useRunAiAgent,
  useTestAiProvider,
  type AiWriteMode,
  type AiWritePolicy,
  type ExecutedToolTrace,
  type PendingWriteAction,
  type StoredAiAgentConfig,
  type WebLlmProviderId,
} from '../hooks/useAiAgent';

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  executedTools?: ExecutedToolTrace[];
  pendingActions?: PendingWriteAction[];
  resolvedIds?: string[];
  skippedIds?: string[];
}

const QUICK_PROMPTS = [
  'Record ₹240 coffee expense',
  'What is my net worth breakdown?',
  'How much is safe to spend this month?',
  'Show my last 5 transactions',
] as const;

export function AiAgentTab() {
  const providersQuery = useAiProviders();
  const toolsQuery = useAiTools();
  const testProvider = useTestAiProvider();
  const runAgent = useRunAiAgent();
  const executeTool = useExecuteAiTool();

  const [config, setConfig] = useState<StoredAiAgentConfig>(() => loadStoredAiConfig());
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Connect any API key on the left (Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, or local Ollama) and ask me to record transactions or inspect your ledger via FinTrack MCP tools.',
    },
  ]);
  const [draft, setDraft] = useState('');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saveStoredAiConfig(config);
  }, [config]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, runAgent.isPending]);

  const providers = providersQuery.data ?? [];
  const activePreset = useMemo(
    () => providers.find((item) => item.id === config.provider) ?? providers[0],
    [providers, config.provider],
  );
  const activeEntry = config.entries[config.provider];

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

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || runAgent.isPending) return;

    const userItem: ChatItem = { id: `u_${Date.now()}`, role: 'user', content: prompt };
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

  const isConfigured = activePreset?.requiresApiKey
    ? Boolean(activeEntry.apiKey.trim())
    : Boolean(activeEntry.baseUrl.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">FinTrack AI Agent</h1>
            <PageHelpButton pageKey="ai-agent" />
          </div>
          <p className="text-[13px] text-muted-foreground">
            Bring your own API key from any supported provider to record entries and query your books through FinTrack MCP tools.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">
          <Wrench className="h-3.5 w-3.5 text-primary" />
          <span>{toolsQuery.data?.length ?? 0} MCP tools connected</span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <section className="panel space-y-4 p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <h2 className="text-[15px] font-semibold text-foreground">AI Provider (BYOK)</h2>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ai-provider">Provider</Label>
            <Select
              value={config.provider}
              onValueChange={(value) =>
                setConfig((prev) => ({ ...prev, provider: value as WebLlmProviderId }))
              }
            >
              <SelectTrigger id="ai-provider">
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
            {activePreset ? <p className="text-[12px] text-muted-foreground">{activePreset.hint}</p> : null}
          </div>

          {activePreset?.supportsBaseUrl ? (
            <div className="space-y-1.5">
              <Label htmlFor="ai-base-url">Base URL</Label>
              <Input
                id="ai-base-url"
                value={activeEntry.baseUrl}
                onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                placeholder="https://openrouter.ai/api/v1"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="ai-api-key">
              API Key {activePreset?.requiresApiKey ? '' : '(optional for local servers)'}
            </Label>
            <Input
              id="ai-api-key"
              type="password"
              value={activeEntry.apiKey}
              onChange={(e) => updateActiveEntry({ apiKey: e.target.value })}
              placeholder="Paste your provider API key"
            />
            <p className="text-[11px] text-muted-foreground">
              Stored in this browser only and forwarded only when you run a prompt.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ai-model">Model</Label>
            <Input
              id="ai-model"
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
            <div className="space-y-1.5">
              <Label htmlFor="ai-write-policy">When recording entries</Label>
              <Select
                value={config.writePolicy}
                onValueChange={(value) =>
                  setConfig((prev) => ({ ...prev, writePolicy: value as AiWritePolicy }))
                }
              >
                <SelectTrigger id="ai-write-policy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CONFIRM">Ask for approval card first</SelectItem>
                  <SelectItem value="AUTO">Execute tool calls automatically</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-write-mode">Target status</Label>
              <Select
                value={config.writeMode}
                onValueChange={(value) =>
                  setConfig((prev) => ({ ...prev, writeMode: value as AiWriteMode }))
                }
              >
                <SelectTrigger id="ai-write-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DRAFT">Save as Draft (review later)</SelectItem>
                  <SelectItem value="DIRECT">Post directly to ledger</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            disabled={testProvider.isPending || !isConfigured}
            onClick={() => void handleTest()}
          >
            {testProvider.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Test provider connection
          </Button>
        </section>

        <section className="panel flex h-[640px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <span className="text-[14px] font-semibold text-foreground">
                {activePreset?.label} · {activeEntry.model || activePreset?.defaultModel}
              </span>
            </div>
            <span
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[11px]',
                isConfigured
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-warning/30 bg-warning/10 text-warning',
              )}
            >
              {isConfigured ? 'Ready' : 'Enter API key'}
            </span>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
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
                      disabled={!isConfigured || runAgent.isPending}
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
                      'max-w-[85%] space-y-2.5 rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed',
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
            className="flex items-center gap-2 border-t border-border p-4"
          >
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                isConfigured
                  ? 'e.g. Record ₹350 lunch at Cafe paid via HDFC Bank…'
                  : 'Enter your API key on the left first…'
              }
              disabled={runAgent.isPending}
              className="flex-1"
            />
            <Button
              type="submit"
              disabled={!draft.trim() || !isConfigured || runAgent.isPending}
              className="gap-1.5"
            >
              <Send className="h-4 w-4" />
              Send
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
