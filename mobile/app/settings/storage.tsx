import React, { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import * as ExpoLinking from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  InlineBanner,
  ProgressBar,
  Screen,
  SectionHeader,
  Text,
  TextField,
  space,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useAttachmentUsage } from '../../src/hooks/useQueries';
import {
  MOBILE_STORAGE_RETURN,
  StorageConnection,
  StorageProviderId,
  useConnectTelegram,
  useDisconnectStorage,
  useStartGoogleDrive,
  useStorageConnections,
  useStorageProviders,
  useTestStorage,
} from '../../src/hooks/useStorage';
import { formatFileBytes } from '../../src/lib/attachments';
import { errorMessage } from '../../src/lib/notify';
import { logError } from '../../src/lib/logError';

function oauthErrorMessage(code: string, detail: string | undefined): string {
  if (code === 'expired') return 'The Google sign-in expired. Try connecting again.';
  if (code === 'not_configured') return 'Google Drive is not configured on this server yet.';
  return detail ? `Google Drive connection failed: ${detail}` : 'Google Drive connection failed.';
}

export default function StorageConnectionsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
  const { isLocalMode } = useAuth();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ storage?: string; connected?: string; error?: string; detail?: string }>();

  const { data: connections, isLoading: connectionsLoading, refetch: refetchConnections } = useStorageConnections(!isLocalMode);
  const { data: providers, isLoading: providersLoading } = useStorageProviders(!isLocalMode);
  const { data: usage, isLoading: usageLoading } = useAttachmentUsage();
  const startDrive = useStartGoogleDrive();
  const connectTelegram = useConnectTelegram();
  const disconnect = useDisconnectStorage();
  const testStorage = useTestStorage();

  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [telegramError, setTelegramError] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<StorageProviderId | null>(null);

  const driveConfigured = Boolean(providers?.find((p) => p.id === 'google_drive')?.configured);
  const driveConnection = connections?.find((c) => c.provider === 'google_drive');
  const telegramConnection = connections?.find((c) => c.provider === 'telegram');
  const unlimited = usage?.maxBytes == null;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['storage'] });
    void queryClient.invalidateQueries({ queryKey: ['attachments', 'usage'] });
  };

  useEffect(() => {
    if (isLocalMode || params.storage !== 'google') return;
    if (params.connected === '1') {
      snackbar.show({ message: 'Google Drive connected' });
      refresh();
      return;
    }
    if (params.error) {
      snackbar.show({ message: oauthErrorMessage(params.error, params.detail), tone: 'expense' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.storage, params.connected, params.error, params.detail, isLocalMode]);

  const connectDrive = async () => {
    try {
      const isWeb = Platform.OS === 'web';
      const { url } = await startDrive.mutateAsync(isWeb ? undefined : MOBILE_STORAGE_RETURN);
      if (isWeb) {
        await Linking.openURL(url);
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(url, MOBILE_STORAGE_RETURN);
      if (result.type !== 'success' || !result.url) return;
      const parsed = ExpoLinking.parse(result.url);
      const query = (parsed.queryParams ?? {}) as Record<string, string | undefined>;
      if (query.connected === '1') {
        snackbar.show({ message: 'Google Drive connected' });
        refresh();
      } else if (query.error) {
        snackbar.show({ message: oauthErrorMessage(query.error, query.detail), tone: 'expense' });
      }
      void refetchConnections();
    } catch (error) {
      logError('storage', error);
      snackbar.show({ message: errorMessage(error, 'Could not start Google Drive sign-in.'), tone: 'expense' });
    }
  };

  const submitTelegram = async () => {
    const token = botToken.trim();
    const chat = chatId.trim();
    if (!token || !chat) {
      setTelegramError('Enter both the bot token and the chat ID.');
      return;
    }
    setTelegramError(null);
    try {
      const saved = await connectTelegram.mutateAsync({ botToken: token, chatId: chat });
      setBotToken('');
      setChatId('');
      snackbar.show({ message: `Connected ${saved.label}` });
    } catch (error) {
      logError('storage', error);
      setTelegramError(errorMessage(error, 'Telegram refused these credentials.'));
    }
  };

  const runTest = async (provider: StorageProviderId) => {
    setTestingProvider(provider);
    try {
      await testStorage.mutateAsync(provider);
      snackbar.show({ message: 'Storage test passed' });
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Storage test failed.'), tone: 'expense' });
    } finally {
      setTestingProvider(null);
    }
  };

  const confirmDisconnect = (connection: StorageConnection) => {
    showAlert(
      `Disconnect ${connection.providerName}?`,
      'Existing receipts stay where they are, but new uploads go back to the fynd.money 50 MB cap.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            try {
              await disconnect.mutateAsync(connection.provider);
              snackbar.show({ message: `${connection.providerName} disconnected` });
            } catch (error) {
              logError('storage', error);
              snackbar.show({ message: errorMessage(error, 'Could not disconnect.'), tone: 'expense' });
            }
          },
        },
      ]
    );
  };

  const renderConnection = (connection: StorageConnection) => (
    <Card key={connection.id} padding={space.lg}>
      <View style={{ gap: space.xs }}>
        <Text variant="title">{connection.providerName}</Text>
        <Text variant="caption" tone="muted">
          {connection.label}
        </Text>
        {connection.status === 'ERROR' && connection.lastError ? (
          <Text variant="caption" style={{ color: colors.expense }}>
            {connection.lastError}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        <Button
          label="Test"
          variant="tonal"
          size="sm"
          loading={testingProvider === connection.provider}
          onPress={() => void runTest(connection.provider)}
        />
        <Button
          label="Disconnect"
          variant="ghost"
          size="sm"
          loading={disconnect.isPending && disconnect.variables === connection.provider}
          onPress={() => confirmDisconnect(connection)}
        />
      </View>
    </Card>
  );

  return (
    <Screen title="Receipt storage" eyebrow="Data">
      {isLocalMode ? (
        <InlineBanner
          tone="info"
          icon="cloud-offline-outline"
          title="Sign in to connect storage"
          body="Cloud storage connections need a fynd.money server account. Local mode keeps receipts on this device."
        />
      ) : (
        <View style={{ gap: space.xxl }}>
          <View style={{ gap: space.md }}>
            <SectionHeader title="Storage used" />
            <Card padding={space.lg}>
              {usageLoading ? (
                <Text variant="caption" tone="muted">
                  Checking storage…
                </Text>
              ) : usage ? (
                <>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text variant="title" tabular>
                      {formatFileBytes(usage.usedBytes)}
                    </Text>
                    <Text variant="caption" tone="muted" tabular>
                      {unlimited ? 'Unlimited' : `of ${formatFileBytes(usage.maxBytes ?? 0)}`} · {usage.count}{' '}
                      {usage.count === 1 ? 'file' : 'files'}
                    </Text>
                  </View>
                  {unlimited ? (
                    <Text variant="caption" tone="muted" style={{ marginTop: space.xs }}>
                      Your connected storage lifts the 50 MB fynd.money cap.
                    </Text>
                  ) : (
                    <ProgressBar
                      value={usage.maxBytes && usage.maxBytes > 0 ? usage.usedBytes / usage.maxBytes : 0}
                      tone={usage.maxBytes && usage.usedBytes >= usage.maxBytes ? colors.expense : colors.primary}
                      height={6}
                      style={{ marginTop: space.sm }}
                    />
                  )}
                </>
              ) : (
                <Text variant="caption" tone="muted">
                  Storage usage is unavailable right now.
                </Text>
              )}
            </Card>
          </View>

          <View style={{ gap: space.md }}>
            <SectionHeader title="Connected storage" />
            {connectionsLoading ? (
              <Card padding={space.lg}>
                <Text variant="caption" tone="muted">
                  Loading connections…
                </Text>
              </Card>
            ) : connections && connections.length > 0 ? (
              <View style={{ gap: space.md }}>{connections.map(renderConnection)}</View>
            ) : (
              <Text variant="caption" tone="muted">
                No outside storage connected yet. Connect Google Drive or a Telegram bot to store receipts there.
              </Text>
            )}
          </View>

          <View style={{ gap: space.md }}>
            <SectionHeader title="Google Drive" />
            <Card padding={space.lg}>
              <Text variant="body" tone="muted">
                Receipts upload to a private Drive folder owned by your Google account. fynd.money only sees files
                it creates.
              </Text>
              {!providersLoading && !driveConfigured ? (
                <View style={{ marginTop: space.md }}>
                  <InlineBanner
                    tone="warning"
                    icon="alert-circle-outline"
                    title="Drive is not configured on this server"
                    body="An admin needs to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
                  />
                </View>
              ) : (
                <Button
                  label={driveConnection ? 'Reconnect Google Drive' : 'Connect Google Drive'}
                  icon="logo-google"
                  variant={driveConnection ? 'tonal' : 'filled'}
                  fullWidth
                  disabled={providersLoading}
                  loading={startDrive.isPending}
                  onPress={() => void connectDrive()}
                  style={{ marginTop: space.md }}
                />
              )}
            </Card>
          </View>

          <View style={{ gap: space.md }}>
            <SectionHeader title="Telegram bot" />
            <Card padding={space.lg}>
              <Text variant="body" tone="muted">
                Create a bot with @BotFather, message it once, then enter its token and your chat ID. Uploads are
                delivered as documents in that chat.
              </Text>
              <View style={{ gap: space.md, marginTop: space.md }}>
                <TextField
                  label="Bot token"
                  placeholder="123456:ABC-DEF…"
                  value={botToken}
                  onChangeText={setBotToken}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                />
                <TextField
                  label="Chat ID"
                  placeholder="e.g. 987654321"
                  value={chatId}
                  onChangeText={setChatId}
                  keyboardType="numeric"
                  error={telegramError ?? undefined}
                />
                <Button
                  label={telegramConnection ? 'Update Telegram bot' : 'Connect Telegram bot'}
                  icon="paper-plane-outline"
                  fullWidth
                  loading={connectTelegram.isPending}
                  onPress={() => void submitTelegram()}
                />
              </View>
            </Card>
          </View>
        </View>
      )}
    </Screen>
  );
}
