import React, { useEffect, useMemo, useState } from 'react';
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
  SelectField,
  Text,
  TextField,
  space,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../src/design-system';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { useAttachmentUsage } from '../../src/hooks/useQueries';
import {
  MOBILE_STORAGE_RETURN,
  StorageChoice,
  StorageConnection,
  StorageProviderId,
  useConnectTelegram,
  useDisconnectStorage,
  useSetActiveStorage,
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

  const { data: connections, refetch: refetchConnections } = useStorageConnections(!isLocalMode);
  const { data: providers, isLoading: providersLoading } = useStorageProviders(!isLocalMode);
  const { data: usage, isLoading: usageLoading } = useAttachmentUsage();
  const startDrive = useStartGoogleDrive();
  const connectTelegram = useConnectTelegram();
  const disconnect = useDisconnectStorage();
  const testStorage = useTestStorage();
  const setActiveStorage = useSetActiveStorage();

  const [selectedChoice, setSelectedChoice] = useState<StorageChoice | null>(null);
  const [editingTelegram, setEditingTelegram] = useState(false);
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [telegramError, setTelegramError] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<StorageProviderId | null>(null);

  const driveConfigured = Boolean(providers?.find((p) => p.id === 'google_drive')?.configured);
  const driveConnection = connections?.find((c) => c.provider === 'google_drive');
  const telegramConnection = connections?.find((c) => c.provider === 'telegram');

  const activeChoice: StorageChoice = useMemo(() => {
    if (usage?.activeProvider) return usage.activeProvider;
    const activeConn = connections?.find((c) => c.status === 'ACTIVE');
    return activeConn?.provider ?? 'platform';
  }, [usage?.activeProvider, connections]);

  const currentChoice = selectedChoice ?? activeChoice;

  const storageOptions: SelectOption<StorageChoice>[] = useMemo(
    () => [
      {
        value: 'platform',
        label: 'fynd.money Default (50 MB)',
        subtitle: activeChoice === 'platform' ? 'Currently active · built-in storage' : 'Built-in storage up to 50 MB',
        icon: 'server-outline',
        tone: colors.primary,
      },
      {
        value: 'google_drive',
        label: 'Google Drive',
        subtitle: driveConnection
          ? `${activeChoice === 'google_drive' ? 'Active' : 'Connected'}${
              activeChoice === 'google_drive' && usage?.externalUsedBytes != null && usage?.externalMaxBytes != null
                ? ` · ${formatFileBytes(usage.externalUsedBytes)} / ${formatFileBytes(usage.externalMaxBytes)}`
                : ''
            } · ${driveConnection.label ?? 'Your Drive'}`
          : 'Use your Google Drive storage quota',
        icon: 'logo-google',
        tone: colors.assets,
      },
      {
        value: 'telegram',
        label: 'Telegram Bot',
        subtitle: telegramConnection
          ? `${activeChoice === 'telegram' ? 'Active' : 'Connected'} · ${telegramConnection.label ?? 'Your Chat'}`
          : 'Unlimited receipts sent to your Telegram chat',
        icon: 'paper-plane-outline',
        tone: colors.income,
      },
    ],
    [activeChoice, driveConnection, telegramConnection, colors, usage?.externalUsedBytes, usage?.externalMaxBytes],
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['storage'] });
    void queryClient.invalidateQueries({ queryKey: ['attachments', 'usage'] });
  };

  useEffect(() => {
    if (isLocalMode || params.storage !== 'google') return;
    if (params.connected === '1') {
      snackbar.show({ message: 'Google Drive connected' });
      setSelectedChoice('google_drive');
      refresh();
      return;
    }
    if (params.error) {
      setSelectedChoice('google_drive');
      snackbar.show({ message: oauthErrorMessage(params.error, params.detail), tone: 'expense' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.storage, params.connected, params.error, params.detail, isLocalMode]);

  const handleSelectChoice = async (next: StorageChoice) => {
    setSelectedChoice(next);
    if (next === 'platform') {
      if (activeChoice !== 'platform') {
        try {
          await setActiveStorage.mutateAsync('platform');
          snackbar.show({ message: 'Switched to fynd.money Default (50 MB)' });
        } catch (error) {
          snackbar.show({ message: errorMessage(error, 'Could not switch storage.'), tone: 'expense' });
        }
      }
      return;
    }
    const existing = connections?.find((c) => c.provider === next);
    if (existing && activeChoice !== next) {
      try {
        await setActiveStorage.mutateAsync(next);
        snackbar.show({ message: `Switched to ${existing.providerName}` });
      } catch (error) {
        snackbar.show({ message: errorMessage(error, 'Could not switch storage.'), tone: 'expense' });
      }
    }
  };

  const connectDrive = async () => {
    try {
      const isWeb = Platform.OS === 'web';
      const { url } = await startDrive.mutateAsync(isWeb ? undefined : MOBILE_STORAGE_RETURN);
      let oauthUrl: URL;
      try {
        oauthUrl = new URL(url);
      } catch {
        throw new Error('Invalid Google sign-in URL returned by server.');
      }
      if (oauthUrl.protocol !== 'https:' || oauthUrl.hostname.toLowerCase() !== 'accounts.google.com') {
        throw new Error('Blocked unexpected Google sign-in redirect host.');
      }
      if (isWeb) {
        await Linking.openURL(oauthUrl.toString());
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(oauthUrl.toString(), MOBILE_STORAGE_RETURN);
      if (result.type !== 'success' || !result.url) return;
      const parsed = ExpoLinking.parse(result.url);
      const query = (parsed.queryParams ?? {}) as Record<string, string | undefined>;
      if (query.connected === '1') {
        snackbar.show({ message: 'Google Drive connected' });
        setSelectedChoice('google_drive');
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
      setEditingTelegram(false);
      setSelectedChoice('telegram');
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
      'Existing receipts stay where they are, and new uploads go back to the fynd.money 50 MB cap.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            try {
              await disconnect.mutateAsync(connection.provider);
              setSelectedChoice('platform');
              snackbar.show({ message: `${connection.providerName} disconnected` });
            } catch (error) {
              logError('storage', error);
              snackbar.show({ message: errorMessage(error, 'Could not disconnect.'), tone: 'expense' });
            }
          },
        },
      ],
    );
  };

  const unlimited = usage?.maxBytes == null;

  return (
    <Screen title="Receipt storage" eyebrow="Data" info="storage">
      {isLocalMode ? (
        <InlineBanner
          tone="info"
          icon="cloud-offline-outline"
          title="Sign in to connect storage"
          body="Cloud storage connections need a fynd.money server account. Local mode keeps receipts on this device."
        />
      ) : (
        <View style={{ gap: space.xl }}>
          <View style={{ gap: space.xs }}>
            <SelectField<StorageChoice>
              label="Storage destination"
              value={currentChoice}
              options={storageOptions}
              onChange={(val) => void handleSelectChoice(val)}
              sheetTitle="Choose receipt storage"
            />
            <Text variant="caption" tone="muted">
              Use one destination at a time: Default (50 MB), Google Drive, or Telegram.
            </Text>
          </View>

          {currentChoice === 'platform' ? (
            <View style={{ gap: space.md }}>
              <SectionHeader title="fynd.money Default (50 MB)" />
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
                    <ProgressBar
                      value={usage.maxBytes && usage.maxBytes > 0 ? usage.usedBytes / usage.maxBytes : 0}
                      tone={usage.maxBytes && usage.usedBytes >= usage.maxBytes ? colors.expense : colors.primary}
                      height={6}
                      style={{ marginTop: space.sm }}
                    />
                    <Text variant="caption" tone="muted" style={{ marginTop: space.sm }}>
                      Built-in fynd.money storage includes a 50 MB quota per account. Pick Google Drive (your Drive quota) or Telegram (unlimited) above.
                    </Text>
                  </>
                ) : (
                  <Text variant="caption" tone="muted">
                    Storage usage is unavailable right now.
                  </Text>
                )}
              </Card>
            </View>
          ) : null}

          {currentChoice === 'google_drive' ? (
            <View style={{ gap: space.md }}>
              <SectionHeader title="Google Drive" />
              <Card padding={space.lg} style={{ gap: space.md }}>
                {driveConnection ? (
                  <>
                    <View style={{ gap: space.xs }}>
                      <Text variant="title">{driveConnection.label ?? 'Google Drive'}</Text>
                      <Text variant="caption" tone="muted">
                        {activeChoice === 'google_drive' ? 'Active' : 'Connected (inactive)'}
                        {usage
                          ? ` · ${usage.count} ${usage.count === 1 ? 'receipt' : 'receipts'} (${formatFileBytes(usage.usedBytes)})`
                          : ''}
                      </Text>
                      {activeChoice === 'google_drive' && usage ? (
                        usage.externalMaxBytes != null ? (
                          <View style={{ gap: space.xs, marginTop: space.xs }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                              <Text variant="caption" tone="muted">
                                Google Drive space
                              </Text>
                              <Text variant="caption" tone="muted" tabular>
                                {formatFileBytes(usage.externalUsedBytes ?? 0)} of {formatFileBytes(usage.externalMaxBytes)}
                              </Text>
                            </View>
                            <ProgressBar
                              value={
                                usage.externalMaxBytes > 0
                                  ? Math.min(1, (usage.externalUsedBytes ?? 0) / usage.externalMaxBytes)
                                  : 0
                              }
                              tone={
                                usage.externalMaxBytes > 0 && (usage.externalUsedBytes ?? 0) >= usage.externalMaxBytes
                                  ? colors.expense
                                  : colors.assets
                              }
                              height={6}
                            />
                          </View>
                        ) : usage.externalUsedBytes != null ? (
                          <Text variant="caption" tone="muted" tabular>
                            Google Drive space: {formatFileBytes(usage.externalUsedBytes)} used (no fixed Drive limit)
                          </Text>
                        ) : (
                          <Text variant="caption" tone="muted">
                            Drive space unavailable right now.
                          </Text>
                        )
                      ) : null}
                      {driveConnection.status === 'ERROR' && driveConnection.lastError ? (
                        <Text variant="caption" style={{ color: colors.expense }}>
                          {driveConnection.lastError}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {activeChoice !== 'google_drive' ? (
                        <Button
                          label="Use Drive"
                          size="sm"
                          loading={setActiveStorage.isPending}
                          onPress={() => void handleSelectChoice('google_drive')}
                        />
                      ) : null}
                      <Button
                        label="Test"
                        variant="tonal"
                        size="sm"
                        loading={testingProvider === 'google_drive'}
                        onPress={() => void runTest('google_drive')}
                      />
                      <Button
                        label="Reconnect"
                        variant="outline"
                        size="sm"
                        loading={startDrive.isPending}
                        onPress={() => void connectDrive()}
                      />
                      <Button
                        label="Disconnect"
                        variant="ghost"
                        size="sm"
                        loading={disconnect.isPending && disconnect.variables === 'google_drive'}
                        onPress={() => confirmDisconnect(driveConnection)}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <Text variant="body" tone="muted">
                      Receipts upload to a private Drive folder owned by your Google account with no 50 MB cap. fynd.money only sees files it creates.
                    </Text>
                    {!providersLoading && !driveConfigured ? (
                      <InlineBanner
                        tone="warning"
                        icon="alert-circle-outline"
                        title="Drive is not configured on this server"
                        body="An admin needs to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
                      />
                    ) : (
                      <Button
                        label="Connect Google Drive"
                        icon="logo-google"
                        fullWidth
                        disabled={providersLoading}
                        loading={startDrive.isPending}
                        onPress={() => void connectDrive()}
                      />
                    )}
                  </>
                )}
              </Card>
            </View>
          ) : null}

          {currentChoice === 'telegram' ? (
            <View style={{ gap: space.md }}>
              <SectionHeader title="Telegram bot" />
              <Card padding={space.lg} style={{ gap: space.md }}>
                {telegramConnection && !editingTelegram ? (
                  <>
                    <View style={{ gap: space.xs }}>
                      <Text variant="title">{telegramConnection.label ?? 'Telegram bot'}</Text>
                      <Text variant="caption" tone="muted">
                        {activeChoice === 'telegram' ? 'Active · Effectively unlimited' : 'Connected (inactive)'} ·{' '}
                        {usage ? `${usage.count} receipts (${formatFileBytes(usage.usedBytes)})` : ''}
                      </Text>
                      {telegramConnection.status === 'ERROR' && telegramConnection.lastError ? (
                        <Text variant="caption" style={{ color: colors.expense }}>
                          {telegramConnection.lastError}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {activeChoice !== 'telegram' ? (
                        <Button
                          label="Use Telegram"
                          size="sm"
                          loading={setActiveStorage.isPending}
                          onPress={() => void handleSelectChoice('telegram')}
                        />
                      ) : null}
                      <Button
                        label="Test"
                        variant="tonal"
                        size="sm"
                        loading={testingProvider === 'telegram'}
                        onPress={() => void runTest('telegram')}
                      />
                      <Button label="Update bot" variant="outline" size="sm" onPress={() => setEditingTelegram(true)} />
                      <Button
                        label="Disconnect"
                        variant="ghost"
                        size="sm"
                        loading={disconnect.isPending && disconnect.variables === 'telegram'}
                        onPress={() => confirmDisconnect(telegramConnection)}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <Text variant="body" tone="muted">
                      Create a bot with @BotFather, message it once, then enter its token and your chat ID. Uploads are saved as documents in that chat.
                    </Text>
                    <View style={{ gap: space.md }}>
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
                        label="Connect Telegram bot"
                        icon="paper-plane-outline"
                        fullWidth
                        loading={connectTelegram.isPending}
                        onPress={() => void submitTelegram()}
                      />
                      {telegramConnection ? (
                        <Button label="Cancel" variant="ghost" onPress={() => setEditingTelegram(false)} />
                      ) : null}
                    </View>
                  </>
                )}
              </Card>
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
