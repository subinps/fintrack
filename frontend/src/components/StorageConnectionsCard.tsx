import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Cloud, FolderOpen, Loader2, Plug, Send, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';

type Usage = {
  usedBytes: number;
  maxBytes: number | null;
  maxFileBytes: number;
  count: number;
  provider: string;
};

type Connection = {
  id: string;
  provider: string;
  providerName: string;
  label: string | null;
  status: string;
  lastError: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
};

type ProviderInfo = { id: string; name: string; configured: boolean; authType: string };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function StorageConnectionsCard() {
  const queryClient = useQueryClient();
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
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
      } else {
        setOauthError(params.get('detail') || params.get('error') || 'Google Drive connection failed.');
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

  const connectedProviders = useMemo(
    () => new Set((connections.data ?? []).map((connection) => connection.provider)),
    [connections.data],
  );
  const hasExternal = connectedProviders.size > 0;

  const startGoogle = useMutation({
    mutationFn: async () => (await api.get('/storage/google/start')).data as { url: string },
    onSuccess: (data) => {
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
      toast.success('Storage disconnected. New receipts go back to fynd.money storage.');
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

  const used = usage.data?.usedBytes ?? 0;
  const max = usage.data?.maxBytes;
  const percent = max ? Math.min(100, Math.round((used / max) * 100)) : 0;

  const driveProvider = providers.data?.find((provider) => provider.id === 'google_drive');
  const driveConnected = connectedProviders.has('google_drive');
  const telegramConnected = connectedProviders.has('telegram');

  return (
    <Card className="border-border shadow-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Cloud className="h-4 w-4 text-primary" />
          Receipt storage
        </CardTitle>
        <CardDescription>
          {hasExternal
            ? 'Receipts upload to your own connected storage with no fynd.money cap.'
            : `Receipts save to fynd.money storage with a ${formatBytes(max ?? 50 * 1024 * 1024)} cap. Connect your own storage for more room.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {connections.isLoading || usage.isLoading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading storage settings">
            <div className="h-20 animate-pulse rounded-xl border border-border bg-muted/50" />
            <div className="h-24 animate-pulse rounded-xl border border-border bg-muted/50" />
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
        {/* Usage */}
        <div className="rounded-xl border border-border bg-surface/60 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-foreground">{usage.data?.count ?? 0} receipts</span>
            <span className="text-muted-foreground">
              {formatBytes(used)}
              {max ? ` of ${formatBytes(max)}` : ' · unlimited (own storage)'}
            </span>
          </div>
          {max ? (
            <div
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${percent}% of storage used`}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
            </div>
          ) : (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              External storage connected: the fynd.money cap does not apply.
            </p>
          )}
        </div>

        {oauthError && (
          <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {oauthError}
          </p>
        )}

        {/* Existing connections */}
        {(connections.data ?? []).map((connection) => (
          <div key={connection.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                {connection.provider === 'google_drive' ? <FolderOpen className="h-4 w-4 text-primary" /> : <Send className="h-4 w-4 text-primary" />}
                {connection.providerName}
                {connection.status === 'ERROR' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                    <TriangleAlert className="h-3 w-3" /> needs attention
                  </span>
                )}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {connection.label ?? connection.provider}
                {connection.lastError ? `: ${connection.lastError}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => testConnection.mutate(connection.provider)} disabled={testConnection.isPending}>
                {testConnection.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                Test
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => disconnect.mutate(connection.provider)}
                disabled={disconnect.isPending}
              >
                <Trash2 className="h-4 w-4" />
                Disconnect
              </Button>
            </div>
          </div>
        ))}

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Google Drive */}
          <div className="rounded-xl border border-border p-4">
            <p className="text-sm font-medium text-foreground">Google Drive</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {driveConnected
                ? 'Connected. Receipts upload to a folder only fynd.money created in your Drive.'
                : 'Sign in with Google to store receipts in your own Drive (files the app creates only).'}
            </p>
            {driveProvider && !driveProvider.configured && !driveConnected && (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">This server has not configured Google sign-in yet.</p>
            )}
            <Button
              type="button"
              size="sm"
              className="mt-3"
              onClick={() => startGoogle.mutate()}
              disabled={driveConnected || !driveProvider?.configured || startGoogle.isPending}
            >
              {startGoogle.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
              {driveConnected ? 'Connected' : 'Connect Google Drive'}
            </Button>
          </div>

          {/* Telegram */}
          <div className="rounded-xl border border-border p-4">
            <p className="text-sm font-medium text-foreground">Telegram</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {telegramConnected
                ? 'Connected. Receipts are sent to your bot chat, effectively unlimited.'
                : 'Create a bot with @BotFather, message it once, and paste the token plus your chat id. Files stay in your own chat.'}
            </p>
            {!telegramConnected && (
              <div className="mt-3 space-y-2">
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
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  disabled={!telegramBotToken.trim() || !telegramChatId.trim() || connectTelegram.isPending}
                  onClick={() => connectTelegram.mutate()}
                >
                  {connectTelegram.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Connect Telegram
                </Button>
              </div>
            )}
          </div>
        </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
