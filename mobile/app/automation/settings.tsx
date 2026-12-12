import React, { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import { useRouter } from 'expo-router';
import { NotificationStore, type AppInfo } from '../../src/services/notificationStore';
import * as SecureStore from '../../src/lib/secureStore';
import {
  CLOUD_PROVIDER_PRESETS,
  getActiveAiEngine,
  getAiAgentPreferences,
  getCloudProviderPreset,
  getProviderCredentials,
  saveProviderCredentials,
  setActiveAiEngine,
  setAiAgentPreferences,
  type AiEngineId,
  type AiWriteMode,
  type AiWritePolicy,
  type CloudProviderId,
} from '../../src/services/aiProviders';
import {
  cancelLocalModelDownload,
  deleteLocalModel,
  downloadLocalModel,
  getActiveLocalModelId,
  listLocalModels,
  setActiveLocalModelId,
  type DownloadProgress,
  type InstalledModelInfo,
} from '../../src/services/localAi';
import { formatBytes } from '../../src/services/localAiParser';
import { useTransactionAutomation } from '../../src/hooks/useTransactionAutomation';
import { useInstalledApps, type InstalledApp } from '../../src/hooks/useInstalledApps';
import { useAlert } from '../../src/context/AlertContext';

export default function AutomationSettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();
  const { hasPermission, requestPermission, isProcessing } = useTransactionAutomation();
  const [showSystemApps, setShowSystemApps] = useState(false);
  const { apps: installedApps, isLoading: isLoadingApps } = useInstalledApps(showSystemApps);

  const [whitelisted, setWhitelisted] = useState<AppInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [engineMode, setEngineMode] = useState<AiEngineId>('gemini');
  const [activeModelId, setActiveModelId] = useState('qwen2.5-0.5b');
  const [localModels, setLocalModels] = useState<InstalledModelInfo[]>([]);
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);
  const [providerApiKey, setProviderApiKey] = useState('');
  const [providerModel, setProviderModel] = useState('gemini-2.5-flash');
  const [providerBaseUrl, setProviderBaseUrl] = useState('');
  const [writePolicy, setWritePolicy] = useState<AiWritePolicy>('CONFIRM');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('DRAFT');
  const [keywords, setKeywords] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const refreshModels = useCallback(async () => {
    const [models, activeId] = await Promise.all([listLocalModels(), getActiveLocalModelId()]);
    setLocalModels(models);
    setActiveModelId(activeId);
  }, []);

  const loadProviderFields = useCallback(async (provider: AiEngineId) => {
    if (provider === 'local') return;
    const creds = await getProviderCredentials(provider);
    setProviderApiKey(creds.apiKey);
    setProviderModel(creds.model);
    setProviderBaseUrl(creds.baseUrl);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [apps, savedKeywords, savedMode, agentPrefs] = await Promise.all([
        NotificationStore.getWhitelistedApps(),
        SecureStore.getItemAsync('notification_keywords'),
        getActiveAiEngine(),
        getAiAgentPreferences(),
      ]);
      setWhitelisted(apps);
      if (savedKeywords) setKeywords(savedKeywords);
      setEngineMode(savedMode);
      setWritePolicy(agentPrefs.writePolicy);
      setWriteMode(agentPrefs.writeMode);
      await Promise.all([loadProviderFields(savedMode), refreshModels()]);
    } catch {
      snackbar.show({ message: 'Could not read the automation settings', tone: 'expense' });
    }
  }, [loadProviderFields, refreshModels, snackbar]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleWhitelist = async (app: InstalledApp | AppInfo, enable: boolean) => {
    if (enable) {
      await NotificationStore.addWhitelistedApp({
        packageName: app.packageName,
        appName: app.appName,
        lastSeen: new Date().toISOString(),
      });
    } else {
      await NotificationStore.removeWhitelistedApp(app.packageName);
    }
    await loadData();
  };

  const handleModeChange = async (nextMode: AiEngineId) => {
    if (engineMode !== 'local') {
      await saveProviderCredentials(engineMode, {
        apiKey: providerApiKey,
        model: providerModel,
        baseUrl: providerBaseUrl,
      });
    }
    setEngineMode(nextMode);
    await setActiveAiEngine(nextMode);
    await loadProviderFields(nextMode);
  };

  const startDownload = async (model: InstalledModelInfo) => {
    if (downloading) return;
    setDownloading({ modelId: model.id, writtenBytes: 0, totalBytes: model.sizeBytes, progress: 0 });
    try {
      const installed = await downloadLocalModel(model.id, (progress) => {
        setDownloading(progress);
      });
      await setActiveAiEngine('local');
      setEngineMode('local');
      setActiveModelId(installed.id);
      await refreshModels();
      snackbar.show({ message: `${model.name} downloaded and ready offline` });
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : 'Model download failed';
      if (!message.toLowerCase().includes('cancel')) {
        snackbar.show({ message, tone: 'expense' });
      }
    } finally {
      setDownloading(null);
    }
  };

  const cancelDownload = async () => {
    await cancelLocalModelDownload();
    setDownloading(null);
    snackbar.show({ message: 'Download cancelled' });
  };

  const selectModel = async (modelId: string) => {
    await setActiveLocalModelId(modelId);
    await setActiveAiEngine('local');
    setEngineMode('local');
    setActiveModelId(modelId);
    snackbar.show({ message: 'Active offline model updated' });
  };

  const confirmDeleteModel = (model: InstalledModelInfo) => {
    showAlert('Delete offline model', `Remove ${model.name} (${formatBytes(model.installedBytes)}) from this device?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteLocalModel(model.id);
          await refreshModels();
          snackbar.show({ message: `${model.name} deleted` });
        },
      },
    ]);
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      const ops: Promise<unknown>[] = [
        setActiveAiEngine(engineMode),
        setActiveLocalModelId(activeModelId),
        setAiAgentPreferences({ writePolicy, writeMode }),
        SecureStore.setItemAsync('notification_keywords', keywords),
      ];
      if (engineMode !== 'local') {
        ops.push(
          saveProviderCredentials(engineMode, {
            apiKey: providerApiKey,
            model: providerModel,
            baseUrl: providerBaseUrl,
          }),
        );
      }
      await Promise.all(ops);
      snackbar.show({ message: 'AI & automation settings saved', tone: 'income' });
    } catch {
      snackbar.show({ message: 'Could not save the settings', tone: 'expense' });
    } finally {
      setIsSaving(false);
    }
  };

  const cloudPreset = engineMode !== 'local' ? getCloudProviderPreset(engineMode) : null;

  const filteredApps = installedApps.filter(
    (app) =>
      app.appName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.packageName.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <Screen
      title="AI & Automation"
      eyebrow="BYOK, local LLM & alerts"
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Button
            label="AI Chat"
            variant="outline"
            size="sm"
            icon="sparkles-outline"
            onPress={() => router.push('/ai-agent')}
          />
          <Button
            label="Save"
            variant="tonal"
            size="sm"
            icon="checkmark"
            loading={isSaving}
            onPress={() => void saveSettings()}
          />
        </View>
      }
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="AI engine"
          hint={
            engineMode === 'local'
              ? 'Runs offline on this device using a downloaded GGUF model'
              : cloudPreset?.hint
          }
        />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {CLOUD_PROVIDER_PRESETS.map((preset) => (
              <Chip
                key={preset.id}
                label={preset.shortLabel}
                selected={engineMode === preset.id}
                compact
                onPress={() => void handleModeChange(preset.id as CloudProviderId)}
              />
            ))}
            <Chip
              label="Local AI (Offline)"
              icon="phone-portrait-outline"
              selected={engineMode === 'local'}
              compact
              onPress={() => void handleModeChange('local')}
            />
          </View>

          {engineMode !== 'local' && cloudPreset ? (
            <View style={{ gap: space.sm }}>
              {cloudPreset.supportsBaseUrl ? (
                <TextField
                  label="Base URL (OpenAI-compatible)"
                  value={providerBaseUrl}
                  onChangeText={setProviderBaseUrl}
                  placeholder="https://openrouter.ai/api/v1"
                  autoCapitalize="none"
                  hint="Supports OpenRouter, Groq, DeepSeek, Together, Mistral, LM Studio, or Ollama."
                />
              ) : null}
              <TextField
                label={`${cloudPreset.shortLabel} API key${cloudPreset.requiresApiKey ? '' : ' (optional)'}`}
                value={providerApiKey}
                onChangeText={setProviderApiKey}
                placeholder="Paste your key"
                secureTextEntry
                autoCapitalize="none"
                hint="Stored securely on this device only."
              />
              <TextField
                label="Model"
                value={providerModel}
                onChangeText={setProviderModel}
                placeholder={cloudPreset.defaultModel}
                autoCapitalize="none"
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {cloudPreset.suggestedModels.map((candidate) => (
                  <Chip
                    key={candidate}
                    label={candidate}
                    compact
                    selected={providerModel === candidate}
                    onPress={() => setProviderModel(candidate)}
                  />
                ))}
              </View>
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              <Text variant="caption" tone="muted">
                Download a compact GGUF model once over Wi-Fi. It loads only while tapping Create drafts, then frees memory.
              </Text>
              {localModels.map((model) => {
                const isDownloadingThis = downloading?.modelId === model.id;
                const isActive = model.installed && activeModelId === model.id;
                const percent = isDownloadingThis ? Math.round(downloading.progress * 100) : 0;

                return (
                  <View
                    key={model.id}
                    style={{
                      borderWidth: 1,
                      borderColor: isActive ? colors.primary : colors.border,
                      borderRadius: radius.md,
                      padding: space.md,
                      gap: space.xs,
                      backgroundColor: colors.surface,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                      <View style={{ flex: 1 }}>
                        <Text variant="title">{model.name}</Text>
                        <Text variant="caption" tone="muted">
                          {model.summary}
                        </Text>
                      </View>
                      {isActive ? (
                        <Chip label="Active" selected />
                      ) : model.recommended && !model.installed ? (
                        <Chip label="Recommended" />
                      ) : null}
                    </View>

                    {isDownloadingThis ? (
                      <View style={{ gap: space.xs, marginTop: space.xs }}>
                        <View
                          style={{
                            height: 6,
                            borderRadius: 999,
                            backgroundColor: colors.surfaceStrong,
                            overflow: 'hidden',
                          }}
                        >
                          <View
                            style={{
                              width: `${percent}%`,
                              height: '100%',
                              backgroundColor: colors.primary,
                            }}
                          />
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text variant="caption" tone="muted">
                            {`${formatBytes(downloading.writtenBytes)} / ${formatBytes(downloading.totalBytes)} (${percent}%)`}
                          </Text>
                          <Button label="Cancel" variant="ghost" size="sm" onPress={() => void cancelDownload()} />
                        </View>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.xs }}>
                        <Text variant="caption" tone="muted">
                          {model.installed
                            ? `Downloaded · ${formatBytes(model.installedBytes)}`
                            : `Download · ${formatBytes(model.sizeBytes)}`}
                        </Text>
                        {model.installed ? (
                          <View style={{ flexDirection: 'row', gap: space.xs }}>
                            {!isActive ? (
                              <Button label="Use" variant="tonal" size="sm" onPress={() => void selectModel(model.id)} />
                            ) : null}
                            <Button label="Delete" variant="ghost" size="sm" onPress={() => confirmDeleteModel(model)} />
                          </View>
                        ) : (
                          <Button
                            label="Download"
                            variant="tonal"
                            size="sm"
                            icon="cloud-download-outline"
                            disabled={Boolean(downloading)}
                            onPress={() => void startDownload(model)}
                          />
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
          <View style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              AI AGENT WRITE SAFETY
            </Text>
            <SegmentedControl<AiWritePolicy>
              value={writePolicy}
              onChange={(next) => setWritePolicy(next)}
              options={[
                { value: 'CONFIRM', label: 'Ask before writing' },
                { value: 'AUTO', label: 'Run automatically' },
              ]}
            />
            <SegmentedControl<AiWriteMode>
              value={writeMode}
              onChange={(next) => setWriteMode(next)}
              options={[
                { value: 'DRAFT', label: 'Save as Draft' },
                { value: 'DIRECT', label: 'Post directly' },
              ]}
            />
          </View>
          <TextField
            label="Trigger keywords"
            value={keywords}
            onChangeText={setKeywords}
            placeholder="spent, debited, credited…"
            multiline
            numberOfLines={4}
            hint="Comma separated. A notification must contain one to be parsed."
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Permissions" />
        <Card padding={0}>
          <ListItem
            title="Notification access"
            subtitle={hasPermission ? 'Active' : 'Required to read notifications'}
            icon="notifications-outline"
            iconTone={hasPermission ? colors.income : colors.warning}
            trailing={
              isProcessing ? (
                <Chip label="Checking" />
              ) : hasPermission ? (
                <Chip label="On" tone={colors.surfaceStrong} toneText={colors.income} />
              ) : (
                <Button label="Enable" variant="tonal" size="sm" onPress={() => void requestPermission()} />
              )
            }
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Apps to read" hint="Only whitelisted apps are parsed" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <TextField
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search apps"
            icon="search"
          />
          <ListItem
            title="Show system apps"
            subtitle="Include pre-installed applications"
            icon="layers-outline"
            iconTone={colors.mutedForeground}
            trailing={
              <Switch
                value={showSystemApps}
                onValueChange={setShowSystemApps}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
        </Card>

        {isLoadingApps ? (
          <SkeletonList rows={5} />
        ) : filteredApps.length === 0 ? (
          <EmptyState
            icon="apps-outline"
            title={searchQuery ? 'No app matches' : 'No apps found'}
            body={
              searchQuery
                ? 'Try a shorter search term.'
                : 'Allow notification access so FinTrack can list the apps on this device.'
            }
          />
        ) : (
          <Card padding={0}>
            {filteredApps.map((app, index) => {
              const enabled = whitelisted.some((entry) => entry.packageName === app.packageName);
              return (
                <ListItem
                  key={app.packageName}
                  title={app.appName}
                  subtitle={app.packageName}
                  icon="cube-outline"
                  iconTone={enabled ? colors.income : colors.mutedForeground}
                  divider={index < filteredApps.length - 1}
                  trailing={
                    <Switch
                      value={enabled}
                      onValueChange={(value) => void toggleWhitelist(app, value)}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
              );
            })}
          </Card>
        )}
        <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
          {whitelisted.length} apps whitelisted. Review every run in the automation log.
        </Text>
        <Button
          label="Open automation log"
          variant="outline"
          icon="list-outline"
          fullWidth
          onPress={() => void 0}
        />
      </View>
    </Screen>
  );
}
