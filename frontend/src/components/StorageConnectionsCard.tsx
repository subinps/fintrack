import { isAllowedOAuthRedirect } from '@/lib/oauth-url';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Cloud, FolderOpen, HardDrive, Plug, Send, Trash2, TriangleAlert } from 'lucide-react';
import { SparkBars } from '@/components/system/FinanceLoader';
import { toast } from 'sonner';
import api from '../lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

type StorageChoice = 'platform' | 'google_drive' | 'telegram';

type Usage = {
  usedBytes: number;
  maxBytes: number | null;
  externalUsedBytes?: number | null;
  externalMaxBytes?: number | null;
  maxFileBytes: number;
  count: number;
  provider: string;
  activeProvider?: StorageChoice;
};

type Connection = {
  id: string;
  provider: 'google_drive' | 'telegram';
  providerName: string;
  label: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ERROR';
  lastError: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
};

type ProviderInfo = { id: string; name: string; configured: boolean; authType: string };

const STORAGE_LABELS: Record<StorageChoice, string> = {
  platform: 'fynd.money Default (50 MB)',
  google_drive: 'Google Drive (Your Drive)',
  telegram: 'Telegram Bot (Your Chat)',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function StorageConnectionsCard() {
  const queryClient = useQueryClient();
  const [selectedChoice, setSelectedChoice] = useState<StorageChoice | null>(null);
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [editingTelegram, setEditingTelegram] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const usage = useQuery<Usage>({ queryKey: ['attachment-usage'], queryFn: async () => (await api.get('/attachments/usage')).data });
  const connections = useQuery<Connection[]>({ queryKey: ['storage-connections'], queryFn: async () => (await api.get('/storage/connections')).data });
  const providers = useQuery<ProviderInfo[]>({
    queryKey: ['storage-providers'],
    queryFn: async () => ((await api.get('/storage/providers')).data?.providers ?? []) as ProviderInfo[],
  });

  // Read the OAuth callback result (?storage=google&connected=1 / &error=...).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('storage') === 'google') {
      if (params.get('connected')) {
        toast.success('Google Drive connected');
        setSelectedChoice('google_drive');
      } else {
        const errorCode = params.get('error') || '';
        const errorMessages = new Map<string, string>([
          ['expired', 'The Google Drive sign-in link expired. Please try again.'],
          ['csrf', 'Security check failed while linking Google Drive. Please try again.'],
          ['not_configured', 'Google Drive storage is not configured on this server.'],
          ['failed', 'Google Drive connection failed. Please try again.'],
        ]);
        setOauthError(errorMessages.get(errorCode) ?? 'Google Drive connection failed.');
        setSelectedChoice('google_drive');
      }
      params.delete('storage');
      params.delete('connected');
      params.delete('error');
      params.delete('detail');
      if (params.get('tab') === 'profile') params.delete('tab');
      if (params.get('section') === 'data') params.delete('section');
      const next = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (next ? `?${next}` : ''));
      void queryClient.invalidateQueries({ queryKey: ['storage-connections'] });
      void queryClient.invalidateQueries({ queryKey: ['attachment-usage'] });
    }
  }, [queryClient]);

  const activeChoice: StorageChoice = useMemo(() => {
    if (usage.data?.activeProvider) return usage.data.activeProvider;
    const activeConn = (connections.data ?? []).find((c) => c.status === 'ACTIVE');
    return activeConn?.provider ?? 'platform';
  }, [usage.data?.activeProvider, connections.data]);

  const currentChoice = selectedChoice ?? activeChoice;
  const driveConnection = (connections.data ?? []).find((c) => c.provider === 'google_drive');
  const telegramConnection = (connections.data ?? []).find((c) => c.provider === 'telegram');

  const setActiveStorage = useMutation({
    mutationFn: async (provider: StorageChoice) => (await api.put('/storage/active', { provider })).data as { activeProvider: StorageChoice },
    onSuccess: (data) => {
      toast.success(`Receipt storage set to ${STORAGE_LABELS[data.activeProvider]}`);
      void queryClient.invalidateQueries({ queryKey: ['storage-connections'] });
      void queryClient.invalidateQueries({ queryKey: ['attachment-usage'] });
    },
    onError: (error) => {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Could not switch storage.';
      toast.error(message);
    },
  });

  const startGoogle = useMutation({
    mutationFn: async () => (await api.get('/storage/google/start')).data as { url: string },
    onSuccess: (data) => {
      if (!isAllowedOAuthRedirect(data.url, ['accounts.google.com'])) {
        setOauthError('The Google sign-in link could not be verified. Please try again.');
        return;
      }
      window.location.href = data.url;
    },
    onError: (error) => {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Could not start Google sign-in.';
      setOauthError(message);
    },
  });

  const connectTelegram = useMutation({
    mutationFn: async () => {
      const response = await api.post('/storage/telegram', { botToken: telegramBotToken.trim(), chatId: telegramChatId.trim() });
      return response.data as Connection;
    },
    onSuccess: (connection) => {
      toast.success(`Telegram connected (${connection.label ?? 'ok'})`);
      setTelegramBotToken('');
      setTelegramChatId('');
      setEditingTelegram(false);
      setSelectedChoice('telegram');
      void queryClient.invalidateQueries({ queryKey: ['storage-connections'] });
      void queryClient.invalidateQueries({ queryKey: ['attachment-usage'] });
    },
    onError: (error) => {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Telegram connection failed.';
      toast.error(message);
    },
  });

  const disconnect = useMutation({
    mutationFn: async (provider: string) => api.delete(`/storage/${provider}`),
    onSuccess: () => {
      toast.success('Storage disconnected. New receipts use fynd.money Default storage.');
      setSelectedChoice('platform');
      void queryClient.invalidateQueries({ queryKey: ['storage-connections'] });
      void queryClient.invalidateQueries({ queryKey: ['attachment-usage'] });
    },
    onError: () => toast.error('Could not disconnect that storage.'),
  });

  const testConnection = useMutation({
    mutationFn: async (provider: string) => api.post(`/storage/${provider}/test`),
    onSuccess: () => toast.success('Round-trip test passed: a file was uploaded and removed.'),
    onError: (error) => {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Storage test failed.';
      toast.error(message);
      void queryClient.invalidateQueries({ queryKey: ['storage-connections'] });
    },
  });

  const handleSelectChoice = (next: StorageChoice) => {
    setSelectedChoice(next);
    setOauthError(null);
    if (next === 'platform') {
      if (activeChoice !== 'platform') setActiveStorage.mutate('platform');
      return;
    }
    const existing = (connections.data ?? []).find((c) => c.provider === next);
    if (existing && activeChoice !== next) {
      setActiveStorage.mutate(next);
    }
  };

  const used = usage.data?.usedBytes ?? 0;
  const max = usage.data?.maxBytes;
  const externalUsed = usage.data?.externalUsedBytes;
  const externalMax = usage.data?.externalMaxBytes;
  const platformPercent = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const drivePercent = externalMax && externalUsed != null ? Math.min(100, Math.round((externalUsed / externalMax) * 100)) : 0;
  const driveProvider = providers.data?.find((provider) => provider.id === 'google_drive');

  return (
    <Card className="border-border shadow-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Cloud className="h-4 w-4 text-primary" />
          Receipt storage
        </CardTitle>
        <CardDescription>
          Choose one destination for your receipt attachments: fynd.money Default (50 MB), Google Drive, or Telegram.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {connections.isLoading || usage.isLoading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading storage settings">
            <div className="h-10 animate-pulse rounded-lg border border-border bg-muted/50" />
            <div className="h-28 animate-pulse rounded-xl border border-border bg-muted/50" />
          </div>
        ) : connections.isError || usage.isError ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            <p className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              Could not load your storage settings.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void connections.refetch();
                void usage.refetch();
                void providers.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="storage-destination-select">Storage destination</Label>
              <Select value={currentChoice} onValueChange={(v) => handleSelectChoice(v as StorageChoice)}>
                <SelectTrigger id="storage-destination-select" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="platform">
                    fynd.money Default (50 MB){activeChoice === 'platform' ? ' · Active' : ''}
                  </SelectItem>
                  <SelectItem value="google_drive">
                    Google Drive{driveConnection ? (activeChoice === 'google_drive' ? ' · Active' : ' · Connected') : ''}
                  </SelectItem>
                  <SelectItem value="telegram">
                    Telegram{telegramConnection ? (activeChoice === 'telegram' ? ' · Active' : ' · Connected') : ''}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {oauthError && (
              <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {oauthError}
              </p>
            )}

            {currentChoice === 'platform' && (
              <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <HardDrive className="h-4 w-4 text-primary" />
                    fynd.money Default storage
                  </div>
                  {activeChoice === 'platform' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{usage.data?.count ?? 0} receipts</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(used)} of {formatBytes(max ?? 50 * 1024 * 1024)}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={platformPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${platformPercent}% of storage used`}
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${platformPercent}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Receipts are stored on fynd.money up to the 50 MB platform limit. Switch to Google Drive or Telegram anytime to use your own storage.
                </p>
              </div>
            )}

            {currentChoice === 'google_drive' && (
              <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <FolderOpen className="h-4 w-4 text-primary" />
                    Google Drive
                  </div>
                  {driveConnection && activeChoice === 'google_drive' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>

                {driveConnection ? (
                  <>
                    <div className="space-y-1.5 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">{driveConnection.label ?? 'Google Drive connected'}</p>
                      {activeChoice === 'google_drive' && externalMax != null ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between text-xs">
                            <span>Google Drive space</span>
                            <span className="font-mono tabular-nums text-foreground">
                              {externalUsed != null ? `${formatBytes(externalUsed)} of ` : ''}
                              {formatBytes(externalMax)}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-valuenow={drivePercent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${drivePercent}% of Google Drive storage used`}
                            className="h-2 w-full overflow-hidden rounded-full bg-muted"
                          >
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${drivePercent}%` }} />
                          </div>
                        </div>
                      ) : activeChoice === 'google_drive' && externalUsed != null ? (
                        <p className="font-mono tabular-nums text-foreground">
                          Google Drive: {formatBytes(externalUsed)} used (no fixed Drive limit)
                        </p>
                      ) : null}
                      <p>
                        {usage.data?.count ?? 0} fynd.money receipts ({formatBytes(used)}). fynd.money only accesses files it creates.
                      </p>
                      {driveConnection.lastError ? <p className="text-destructive">{driveConnection.lastError}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeChoice !== 'google_drive' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setActiveStorage.mutate('google_drive')}
                          disabled={setActiveStorage.isPending}
                        >
                          Use Google Drive
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => testConnection.mutate('google_drive')}
                        disabled={testConnection.isPending}
                      >
                        {testConnection.isPending ? <SparkBars size="xs" bars={3} /> : <Plug className="h-4 w-4" />}
                        Test
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => startGoogle.mutate()}
                        disabled={!driveProvider?.configured || startGoogle.isPending}
                      >
                        Reconnect
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => disconnect.mutate('google_drive')}
                        disabled={disconnect.isPending}
                      >
                        <Trash2 className="h-4 w-4" />
                        Disconnect
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      Sign in with Google to store receipts in your own Drive (limited to files fynd.money creates) with no 50 MB cap.
                    </p>
                    {driveProvider && !driveProvider.configured && (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        This server has not configured Google OAuth (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).
                      </p>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => startGoogle.mutate()}
                      disabled={!driveProvider?.configured || startGoogle.isPending}
                    >
                      {startGoogle.isPending ? <SparkBars size="xs" bars={3} /> : <FolderOpen className="h-4 w-4" />}
                      Connect Google Drive
                    </Button>
                  </>
                )}
              </div>
            )}

            {currentChoice === 'telegram' && (
              <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Send className="h-4 w-4 text-primary" />
                    Telegram
                  </div>
                  {telegramConnection && activeChoice === 'telegram' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>

                {telegramConnection && !editingTelegram ? (
                  <>
                    <div className="space-y-0.5 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">{telegramConnection.label ?? 'Telegram bot connected'}</p>
                      <p>
                        {usage.data?.count ?? 0} receipts · {formatBytes(used)} · Effectively unlimited (files saved to your own chat).
                      </p>
                      {telegramConnection.lastError ? <p className="text-destructive">{telegramConnection.lastError}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeChoice !== 'telegram' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setActiveStorage.mutate('telegram')}
                          disabled={setActiveStorage.isPending}
                        >
                          Use Telegram
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => testConnection.mutate('telegram')}
                        disabled={testConnection.isPending}
                      >
                        {testConnection.isPending ? <SparkBars size="xs" bars={3} /> : <Plug className="h-4 w-4" />}
                        Test
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditingTelegram(true)}>
                        Update bot
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => disconnect.mutate('telegram')}
                        disabled={disconnect.isPending}
                      >
                        <Trash2 className="h-4 w-4" />
                        Disconnect
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Create a bot with @BotFather, message it once, and paste its bot token and your chat ID.
                    </p>
                    <div className="space-y-1">
                      <Label htmlFor="telegram-bot-token" className="text-xs">Bot token</Label>
                      <Input
                        id="telegram-bot-token"
                        type="password"
                        autoComplete="off"
                        placeholder="123456:ABC-your-token"
                        value={telegramBotToken}
                        onChange={(event) => setTelegramBotToken(event.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="telegram-chat-id" className="text-xs">Chat ID</Label>
                      <Input
                        id="telegram-chat-id"
                        inputMode="numeric"
                        placeholder="e.g. 123456789"
                        value={telegramChatId}
                        onChange={(event) => setTelegramChatId(event.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={!telegramBotToken.trim() || !telegramChatId.trim() || connectTelegram.isPending}
                        onClick={() => connectTelegram.mutate()}
                      >
                        {connectTelegram.isPending ? <SparkBars size="xs" bars={3} /> : <Send className="h-4 w-4" />}
                        Connect Telegram
                      </Button>
                      {telegramConnection && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditingTelegram(false)}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
