import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ChoiceCard,
  EmptyState,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  SubTabScene,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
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
  testCloudProviderConnection,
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
  getLocalAiRuntimeStatus,
  listLocalModels,
  setActiveLocalModelId,
  type DownloadProgress,
  type InstalledModelInfo,
} from '../../src/services/localAi';
import {
  getAutoProcessNotificationsEnabled,
  setAutoProcessNotificationsEnabled,
} from '../../src/services/aiParser';
import { formatBytes } from '../../src/services/localAiParser';
import { useTransactionAutomation } from '../../src/hooks/useTransactionAutomation';
import { useInstalledApps, type InstalledApp } from '../../src/hooks/useInstalledApps';
import { useAlert } from '../../src/context/AlertContext';

type SettingsTab = 'ENGINE' | 'SAFETY' | 'ALERTS';
type AppFilterTab = 'PAYMENT' | 'SELECTED' | 'ALL';
const TAB_ORDER: readonly SettingsTab[] = ['ENGINE', 'SAFETY', 'ALERTS'];

const DEFAULT_KEYWORDS_TEXT =
  'spent, debited, credited, bank, acct, txn, payment, sent, received, purchase, paid, upi';

const PAYMENT_APP_REGEX =
  /gpay|google\.android\.apps\.nbu\.paisa|phonepe|paytm|bhim|cred|upi|amazon\.mShop|hdfc|icici|sbi|axis|kotak|indus|idfc|yesbank|bob|canara|union|federal|jupiter|fi\.|slice|niyo|navi|mobikwik|freecharge|paypal|wallet|bank|pay|sms|messaging|messages/i;

function isPaymentOrBankApp(app: { appName: string; packageName: string }): boolean {
  return PAYMENT_APP_REGEX.test(`${app.appName} ${app.packageName}`);
}

export default function AutomationSettingsScreen() {
  const { colors, screenWidth } = useTheme();
  const compact = screenWidth < 360;
  const router = useRouter();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();
  const { hasPermission, requestPermission, isProcessing } = useTransactionAutomation();

  const [tab, setTab] = useState<SettingsTab>('ENGINE');
  const [tabDirection, setTabDirection] = useState<'next' | 'prev' | 'none'>('none');

  const [showSystemApps, setShowSystemApps] = useState(false);
  const { apps: installedApps, isLoading: isLoadingApps } = useInstalledApps(showSystemApps);

  const [whitelisted, setWhitelisted] = useState<AppInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [appsPickerOpen, setAppsPickerOpen] = useState(false);
  const [appFilter, setAppFilter] = useState<AppFilterTab>('PAYMENT');
  const [autoProcess, setAutoProcess] = useState(true);
  const [engineMode, setEngineMode] = useState<AiEngineId>('gemini');
  const [activeCloudProvider, setActiveCloudProvider] = useState<CloudProviderId>('gemini');
  const [activeModelId, setActiveModelId] = useState('qwen2.5-0.5b');
  const [localModels, setLocalModels] = useState<InstalledModelInfo[]>([]);
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);
  const [providerApiKey, setProviderApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [providerModel, setProviderModel] = useState('gemini-2.5-flash');
  const [providerBaseUrl, setProviderBaseUrl] = useState('');
  const [writePolicy, setWritePolicy] = useState<AiWritePolicy>('CONFIRM');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('DRAFT');
  const [keywords, setKeywords] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const runtimeStatus = useMemo(() => getLocalAiRuntimeStatus(), []);

  const switchTab = (next: SettingsTab) => {
    const prevIdx = TAB_ORDER.indexOf(tab);
    const nextIdx = TAB_ORDER.indexOf(next);
    setTabDirection(nextIdx >= prevIdx ? 'next' : 'prev');
    setTab(next);
  };

  const refreshModels = useCallback(async () => {
    const [models, activeId] = await Promise.all([listLocalModels(), getActiveLocalModelId()]);
    setLocalModels(models);
    setActiveModelId(activeId);
  }, []);

  const loadProviderFields = useCallback(async (provider: CloudProviderId) => {
    const creds = await getProviderCredentials(provider);
    setProviderApiKey(creds.apiKey);
    setProviderModel(creds.model);
    setProviderBaseUrl(creds.baseUrl);
    setConnectionStatus(null);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [apps, savedKeywords, savedMode, agentPrefs, autoEnabled] = await Promise.all([
        NotificationStore.getWhitelistedApps(),
        SecureStore.getItemAsync('notification_keywords'),
        getActiveAiEngine(),
        getAiAgentPreferences(),
        getAutoProcessNotificationsEnabled(),
      ]);
      setWhitelisted(apps);
      setKeywords(savedKeywords || DEFAULT_KEYWORDS_TEXT);
      setAutoProcess(autoEnabled);
      setEngineMode(savedMode);
      const initialCloud: CloudProviderId = savedMode === 'local' ? 'gemini' : savedMode;
      setActiveCloudProvider(initialCloud);
      setWritePolicy(agentPrefs.writePolicy);
      setWriteMode(agentPrefs.writeMode);
      await Promise.all([loadProviderFields(initialCloud), refreshModels()]);
    } catch {
      snackbar.show({ message: 'Could not read AI settings', tone: 'expense' });
    }
  }, [loadProviderFields, refreshModels, snackbar]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleEngineCategoryChange = async (category: 'cloud' | 'local') => {
    if (category === 'local') {
      if (engineMode !== 'local') {
        await saveProviderCredentials(engineMode, {
          apiKey: providerApiKey,
          model: providerModel,
          baseUrl: providerBaseUrl,
        });
      }
      setEngineMode('local');
      await setActiveAiEngine('local');
      snackbar.show({ message: 'Switched to On-Device Local AI' });
      return;
    }
    const target = activeCloudProvider;
    setEngineMode(target);
    await setActiveAiEngine(target);
    await loadProviderFields(target);
    snackbar.show({ message: `Switched to ${getCloudProviderPreset(target).shortLabel}` });
  };

  const handleCloudProviderChange = async (nextProvider: CloudProviderId) => {
    if (engineMode !== 'local') {
      await saveProviderCredentials(engineMode, {
        apiKey: providerApiKey,
        model: providerModel,
        baseUrl: providerBaseUrl,
      });
    }
    setActiveCloudProvider(nextProvider);
    setEngineMode(nextProvider);
    await setActiveAiEngine(nextProvider);
    await loadProviderFields(nextProvider);
  };

  const handleSaveCloudSettings = async () => {
    setIsSaving(true);
    try {
      await Promise.all([
        setActiveAiEngine(activeCloudProvider),
        saveProviderCredentials(activeCloudProvider, {
          apiKey: providerApiKey,
          model: providerModel,
          baseUrl: providerBaseUrl,
        }),
      ]);
      setEngineMode(activeCloudProvider);
      snackbar.show({
        message: `${getCloudProviderPreset(activeCloudProvider).shortLabel} settings saved`,
        tone: 'income',
      });
    } catch {
      snackbar.show({ message: 'Could not save provider settings', tone: 'expense' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (testingConnection) return;
    setTestingConnection(true);
    setConnectionStatus(null);
    try {
      const res = await testCloudProviderConnection({
        provider: activeCloudProvider,
        apiKey: providerApiKey,
        model: providerModel,
        baseUrl: providerBaseUrl,
      });
      await saveProviderCredentials(activeCloudProvider, {
        apiKey: providerApiKey,
        model: providerModel,
        baseUrl: providerBaseUrl,
      });
      await setActiveAiEngine(activeCloudProvider);
      setEngineMode(activeCloudProvider);
      setConnectionStatus({ ok: true, message: `Connected cleanly using ${res.model}.` });
      snackbar.show({ message: 'Connection verified & saved', tone: 'income' });
    } catch (error) {
      const msg =
        error instanceof Error && error.message ? error.message : 'Connection failed. Check key & model.';
      setConnectionStatus({ ok: false, message: msg });
    } finally {
      setTestingConnection(false);
    }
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
      snackbar.show({ message: `${model.name} ready offline`, tone: 'income' });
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
    snackbar.show({ message: 'Active offline model updated', tone: 'income' });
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

  const handlePolicyChange = async (next: AiWritePolicy) => {
    setWritePolicy(next);
    await setAiAgentPreferences({ writePolicy: next });
    snackbar.show({
      message: next === 'CONFIRM' ? 'AI will ask before writing' : 'AI will auto-run matched entries',
    });
  };

  const handleModeChange = async (next: AiWriteMode) => {
    setWriteMode(next);
    await setAiAgentPreferences({ writeMode: next });
    snackbar.show({
      message: next === 'DRAFT' ? 'New entries save as Drafts' : 'New entries post directly',
    });
  };

  const saveKeywords = async () => {
    setIsSaving(true);
    try {
      await SecureStore.setItemAsync('notification_keywords', keywords);
      snackbar.show({ message: 'Alert keywords saved', tone: 'income' });
    } catch {
      snackbar.show({ message: 'Could not save keywords', tone: 'expense' });
    } finally {
      setIsSaving(false);
    }
  };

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
    setWhitelisted(await NotificationStore.getWhitelistedApps());
  };

  const handleToggleAutoProcess = async (enabled: boolean) => {
    setAutoProcess(enabled);
    await setAutoProcessNotificationsEnabled(enabled);
    snackbar.show({
      message: enabled
        ? 'AI agent will auto-draft captured alerts for your review'
        : 'Alerts will wait in queue until you process them',
    });
  };

  const whitelistedSet = useMemo(
    () => new Set(whitelisted.map((entry) => entry.packageName)),
    [whitelisted],
  );

  const detectedPaymentApps = useMemo(
    () => installedApps.filter((app) => isPaymentOrBankApp(app)),
    [installedApps],
  );

  const unselectedPaymentApps = useMemo(
    () => detectedPaymentApps.filter((app) => !whitelistedSet.has(app.packageName)),
    [detectedPaymentApps, whitelistedSet],
  );

  const enableDetectedPaymentApps = async () => {
    if (unselectedPaymentApps.length === 0) return;
    for (const app of unselectedPaymentApps) {
      await NotificationStore.addWhitelistedApp({
        packageName: app.packageName,
        appName: app.appName,
        lastSeen: new Date().toISOString(),
      });
    }
    setWhitelisted(await NotificationStore.getWhitelistedApps());
    snackbar.show({
      message: `Added ${unselectedPaymentApps.length} payment & bank app${unselectedPaymentApps.length > 1 ? 's' : ''}`,
      tone: 'income',
    });
  };

  const cloudPreset = getCloudProviderPreset(activeCloudProvider);
  const installedActiveModel = localModels.find((m) => m.installed && m.id === activeModelId) ?? localModels.find((m) => m.installed);

  const engineReady =
    engineMode === 'local'
      ? Boolean(runtimeStatus.available && installedActiveModel)
      : cloudPreset.requiresApiKey
        ? Boolean(providerApiKey.trim())
        : Boolean(providerBaseUrl.trim());

  const activeSummaryLabel =
    engineMode === 'local'
      ? installedActiveModel
        ? `Offline · ${installedActiveModel.name}`
        : 'Offline AI · Download a model'
      : `${cloudPreset.shortLabel} · ${providerModel || cloudPreset.defaultModel}`;

  const pickerApps = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const base =
      appFilter === 'SELECTED'
        ? whitelisted.map((w) => ({ appName: w.appName, packageName: w.packageName }))
        : appFilter === 'PAYMENT'
          ? detectedPaymentApps
          : installedApps;

    const searched = query
      ? base.filter(
          (app) =>
            app.appName.toLowerCase().includes(query) ||
            app.packageName.toLowerCase().includes(query),
        )
      : base;

    return [...searched].sort((a, b) => {
      const aOn = whitelistedSet.has(a.packageName) ? 0 : 1;
      const bOn = whitelistedSet.has(b.packageName) ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return a.appName.localeCompare(b.appName);
    });
  }, [appFilter, detectedPaymentApps, installedApps, searchQuery, whitelisted, whitelistedSet]);

  const parsedKeywordList = useMemo(
    () =>
      keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    [keywords],
  );

  return (
    <Screen
      title="AI Settings"
      eyebrow="Assistant, safety & alerts"
      right={
        <Button
          label="AI Chat"
          variant="tonal"
          size="sm"
          icon="sparkles-outline"
          onPress={() => router.push('/ai-agent')}
        />
      }
      headerExtra={
        <View style={{ gap: space.sm }}>
          <Card padding={space.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: alpha(engineReady ? colors.income : colors.warning, 0.14),
              }}
            >
              <Ionicons
                name={engineMode === 'local' ? 'phone-portrait-outline' : 'sparkles-outline'}
                size={18}
                color={engineReady ? colors.income : colors.warning}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="label" numberOfLines={1}>
                {activeSummaryLabel}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {writePolicy === 'CONFIRM' ? 'Ask before writing' : 'Auto-run'} ·{' '}
                {writeMode === 'DRAFT' ? 'Save as Draft' : 'Post directly'}
              </Text>
            </View>
            <Chip
              label={engineReady ? 'Ready' : 'Setup'}
              compact
              selected={engineReady}
              tone={engineReady ? colors.income : colors.warning}
              toneText={colors.surface}
            />
          </Card>

          <SegmentedControl<SettingsTab>
            value={tab}
            onChange={switchTab}
            accessibilityLabel="AI settings sections"
            options={[
              { value: 'ENGINE', label: 'AI Engine', icon: 'hardware-chip-outline' },
              { value: 'SAFETY', label: 'Safety', icon: 'shield-checkmark-outline' },
              { value: 'ALERTS', label: 'Alerts', icon: 'notifications-outline' },
            ]}
          />
        </View>
      }
    >
      <SubTabScene tabKey={tab} direction={tabDirection}>
        {tab === 'ENGINE' ? (
          <View style={{ gap: space.lg }}>
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="1. Where AI runs"
                hint="Pick Cloud BYOK for speed or On-Device for offline privacy"
                info="aiEngineModes"
              />
              <View style={{ flexDirection: compact ? 'column' : 'row', gap: space.sm }}>
                <ChoiceCard
                  title="Cloud API"
                  subtitle="Gemini, OpenAI, Claude or custom key"
                  icon="cloud-outline"
                  selected={engineMode !== 'local'}
                  badge={engineMode !== 'local' ? 'Active' : undefined}
                  onPress={() => void handleEngineCategoryChange('cloud')}
                  style={compact ? undefined : { flex: 1 }}
                />
                <ChoiceCard
                  title="Offline AI"
                  subtitle="GGUF model stored on this phone"
                  icon="phone-portrait-outline"
                  selected={engineMode === 'local'}
                  badge={engineMode === 'local' ? 'Active' : undefined}
                  onPress={() => void handleEngineCategoryChange('local')}
                  style={compact ? undefined : { flex: 1 }}
                />
              </View>
            </View>

            {engineMode !== 'local' ? (
              <View style={{ gap: space.sm }}>
                <SectionHeader
                  title="2. Provider & API key"
                  hint={cloudPreset.hint}
                />
                <Card padding={space.lg} style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    {CLOUD_PROVIDER_PRESETS.map((preset) => (
                      <Chip
                        key={preset.id}
                        label={preset.shortLabel}
                        selected={activeCloudProvider === preset.id}
                        compact
                        onPress={() => void handleCloudProviderChange(preset.id)}
                      />
                    ))}
                  </View>

                  {cloudPreset.supportsBaseUrl ? (
                    <TextField
                      label="Base URL (OpenAI-compatible)"
                      value={providerBaseUrl}
                      onChangeText={setProviderBaseUrl}
                      placeholder="https://openrouter.ai/api/v1"
                      autoCapitalize="none"
                      autoCorrect={false}
                      hint="Works with OpenRouter, Groq, DeepSeek, Together, Mistral, or Ollama."
                    />
                  ) : null}

                  <TextField
                    label={`${cloudPreset.shortLabel} API key${cloudPreset.requiresApiKey ? '' : ' (optional)'}`}
                    value={providerApiKey}
                    onChangeText={(next) => {
                      setProviderApiKey(next);
                      setConnectionStatus(null);
                    }}
                    placeholder="Paste your API key"
                    secureTextEntry={!showApiKey}
                    autoCapitalize="none"
                    autoCorrect={false}
                    hint="Encrypted in device SecureStore — never uploaded to FinTrack servers."
                    trailing={
                      <IconButton
                        icon={showApiKey ? 'eye-off-outline' : 'eye-outline'}
                        label={showApiKey ? 'Hide API key' : 'Show API key'}
                        onPress={() => setShowApiKey((v) => !v)}
                      />
                    }
                  />

                  <TextField
                    label="Model name"
                    value={providerModel}
                    onChangeText={setProviderModel}
                    placeholder={cloudPreset.defaultModel}
                    autoCapitalize="none"
                    autoCorrect={false}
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

                  {connectionStatus ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space.xs,
                        padding: space.sm,
                        borderRadius: radius.sm,
                        backgroundColor: alpha(
                          connectionStatus.ok ? colors.income : colors.expense,
                          0.12,
                        ),
                      }}
                    >
                      <Ionicons
                        name={connectionStatus.ok ? 'checkmark-circle' : 'alert-circle'}
                        size={16}
                        color={connectionStatus.ok ? colors.income : colors.expense}
                      />
                      <Text
                        variant="caption"
                        color={connectionStatus.ok ? colors.income : colors.expense}
                        style={{ flex: 1 }}
                      >
                        {connectionStatus.message}
                      </Text>
                    </View>
                  ) : null}

                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Button
                      label="Test key"
                      variant="outline"
                      icon="pulse-outline"
                      loading={testingConnection}
                      disabled={testingConnection || isSaving}
                      onPress={() => void handleTestConnection()}
                      style={{ flex: 1 }}
                    />
                    <Button
                      label="Save engine"
                      icon="checkmark"
                      loading={isSaving}
                      disabled={isSaving || testingConnection}
                      onPress={() => void handleSaveCloudSettings()}
                      style={{ flex: 1 }}
                    />
                  </View>
                </Card>
              </View>
            ) : (
              <View style={{ gap: space.sm }}>
                <SectionHeader
                  title="2. Offline GGUF models"
                  hint="Download once over Wi-Fi; runs 100% locally"
                />

                {!runtimeStatus.available ? (
                  <Card
                    padding={space.md}
                    style={{
                      gap: space.sm,
                      backgroundColor: alpha(colors.warning, 0.1),
                      borderColor: alpha(colors.warning, 0.35),
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
                      <Ionicons name="warning-outline" size={18} color={colors.warning} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="label">Native build required for Offline AI</Text>
                        <Text variant="caption" tone="muted">
                          {runtimeStatus.reason}
                        </Text>
                      </View>
                    </View>
                    <Button
                      label="Use Cloud API instead"
                      variant="tonal"
                      size="sm"
                      icon="cloud-outline"
                      onPress={() => void handleEngineCategoryChange('cloud')}
                    />
                  </Card>
                ) : (
                  <Card
                    padding={space.md}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.sm,
                      backgroundColor: alpha(colors.income, 0.08),
                      borderColor: alpha(colors.income, 0.25),
                    }}
                  >
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.income} />
                    <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                      Native runtime detected. Models load into RAM only while chatting or parsing alerts, then release cleanly.
                    </Text>
                  </Card>
                )}

                {localModels.map((model) => {
                  const isDownloadingThis = downloading?.modelId === model.id;
                  const isActive = model.installed && activeModelId === model.id;
                  const percent = isDownloadingThis ? Math.round(downloading.progress * 100) : 0;

                  return (
                    <Card
                      key={model.id}
                      padding={space.md}
                      style={{
                        gap: space.sm,
                        borderColor: isActive ? colors.primary : colors.border,
                        borderWidth: isActive ? 1.5 : 1,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="title">{model.name}</Text>
                          <Text variant="caption" tone="muted">
                            {model.summary}
                          </Text>
                        </View>
                        {isActive ? (
                          <Chip label="Active" selected compact />
                        ) : model.recommended ? (
                          <Chip label="Recommended" compact />
                        ) : null}
                      </View>

                      {isDownloadingThis ? (
                        <View style={{ gap: space.xs }}>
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
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text variant="caption" tone="muted">
                            {model.installed
                              ? `Stored · ${formatBytes(model.installedBytes)}`
                              : `Size · ${formatBytes(model.sizeBytes)}`}
                          </Text>
                          {model.installed ? (
                            <View style={{ flexDirection: 'row', gap: space.xs }}>
                              {!isActive ? (
                                <Button
                                  label="Use model"
                                  variant="tonal"
                                  size="sm"
                                  onPress={() => void selectModel(model.id)}
                                />
                              ) : null}
                              <Button
                                label="Delete"
                                variant="ghost"
                                size="sm"
                                onPress={() => confirmDeleteModel(model)}
                              />
                            </View>
                          ) : (
                            <Button
                              label="Download"
                              variant="tonal"
                              size="sm"
                              icon="cloud-download-outline"
                              disabled={Boolean(downloading) || !runtimeStatus.available}
                              onPress={() => void startDownload(model)}
                            />
                          )}
                        </View>
                      )}
                    </Card>
                  );
                })}
              </View>
            )}
          </View>
        ) : tab === 'SAFETY' ? (
          <View style={{ gap: space.lg }}>
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="Approval before saving"
                hint="Decide if AI shows a review card first"
                info="aiSafetyRules"
              />
              <View style={{ gap: space.sm }}>
                <ChoiceCard
                  title="Ask before saving"
                  subtitle="Preview paying account & category in chat before anything saves."
                  icon="hand-left-outline"
                  badge="Recommended"
                  selected={writePolicy === 'CONFIRM'}
                  onPress={() => void handlePolicyChange('CONFIRM')}
                />
                <ChoiceCard
                  title="Run automatically"
                  subtitle="Save right away whenever both paying account & category match."
                  icon="flash-outline"
                  selected={writePolicy === 'AUTO'}
                  onPress={() => void handlePolicyChange('AUTO')}
                />
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="Where new entries land"
                hint="Applies to both AI Chat and Auto-run"
              />
              <View style={{ gap: space.sm }}>
                <ChoiceCard
                  title="Save as Draft"
                  subtitle="Review drafted entries in Activity and tap Post to Ledger when ready."
                  icon="document-text-outline"
                  badge="Recommended"
                  selected={writeMode === 'DRAFT'}
                  onPress={() => void handleModeChange('DRAFT')}
                />
                <ChoiceCard
                  title="Post directly"
                  subtitle="Immediately update account balances as Completed transactions."
                  icon="checkmark-done-outline"
                  selected={writeMode === 'DIRECT'}
                  onPress={() => void handleModeChange('DIRECT')}
                />
              </View>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="Memories & default account" />
              <Card padding={0}>
                <ListItem
                  title="Manage AI Memories"
                  subtitle="Set a default paying account (e.g. HDFC or Cash) and category rules"
                  icon="bookmark-outline"
                  iconTone={colors.primaryStrong}
                  chevron
                  onPress={() => router.push('/ai-agent')}
                />
              </Card>
            </View>
          </View>
        ) : (
          <View style={{ gap: space.lg }}>
            {Platform.OS !== 'android' ? (
              <Card padding={space.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Ionicons name="information-circle-outline" size={20} color={colors.mutedForeground} />
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                  Automatic notification capture is Android-only. You can still log entries anytime in FinTrack AI Chat.
                </Text>
              </Card>
            ) : null}

            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="1. Auto-draft with AI"
                hint="Agent processes alerts with MCP tools & saves Drafts for your approval"
              />
              <Card padding={0}>
                <ListItem
                  title="Auto-draft captured alerts"
                  subtitle="Skip OTPs & promos; draft real spends automatically"
                  icon="sparkles-outline"
                  iconTone={autoProcess ? colors.income : colors.mutedForeground}
                  divider
                  trailing={
                    <Switch
                      value={autoProcess}
                      onValueChange={(val) => void handleToggleAutoProcess(val)}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
                <ListItem
                  title="Notification listener permission"
                  subtitle={hasPermission ? 'Active · listening to selected apps' : 'Required to read bank & UPI alerts'}
                  icon="notifications-outline"
                  iconTone={hasPermission ? colors.income : colors.warning}
                  trailing={
                    isProcessing ? (
                      <Chip label="Running" compact />
                    ) : hasPermission ? (
                      <Chip label="On" compact selected tone={colors.income} toneText={colors.surface} />
                    ) : (
                      <Button label="Enable" variant="tonal" size="sm" onPress={() => void requestPermission()} />
                    )
                  }
                />
              </Card>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="2. Monitored apps"
                hint={`${whitelisted.length} selected`}
              />
              <Card padding={space.lg} style={{ gap: space.md }}>
                {whitelisted.length === 0 ? (
                  <Text variant="caption" tone="muted">
                    No apps chosen yet. Pick your UPI, bank, or SMS apps — or add detected payment apps in one tap.
                  </Text>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    {whitelisted.map((app) => (
                      <Chip
                        key={app.packageName}
                        label={app.appName === app.packageName ? app.packageName.split('.').slice(-1)[0] || app.appName : app.appName}
                        icon="close-circle-outline"
                        selected
                        compact
                        onPress={() => void toggleWhitelist(app, false)}
                      />
                    ))}
                  </View>
                )}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button
                    label={whitelisted.length > 0 ? `Edit Apps (${whitelisted.length})` : 'Choose Apps'}
                    variant="tonal"
                    icon="apps-outline"
                    onPress={() => setAppsPickerOpen(true)}
                    style={{ flex: 1 }}
                  />
                  {unselectedPaymentApps.length > 0 ? (
                    <Button
                      label={`+ Payment Apps (${unselectedPaymentApps.length})`}
                      variant="outline"
                      icon="card-outline"
                      onPress={() => void enableDetectedPaymentApps()}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                </View>
              </Card>
            </View>

            <View style={{ gap: space.sm }}>
              <SectionHeader title="3. Trigger keywords" hint="Alerts must include at least one" />
              <Card padding={space.lg} style={{ gap: space.md }}>
                {parsedKeywordList.length > 0 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    {parsedKeywordList.slice(0, 12).map((kw) => (
                      <Chip key={kw} label={kw} compact />
                    ))}
                  </View>
                ) : null}
                <TextField
                  label="Keywords (comma separated)"
                  value={keywords}
                  onChangeText={setKeywords}
                  placeholder={DEFAULT_KEYWORDS_TEXT}
                  multiline
                  numberOfLines={2}
                />
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Button
                    label="Reset defaults"
                    variant="ghost"
                    size="sm"
                    onPress={() => setKeywords(DEFAULT_KEYWORDS_TEXT)}
                  />
                  <View style={{ flex: 1 }}>
                    <Button
                      label="Save keywords"
                      variant="tonal"
                      icon="checkmark"
                      loading={isSaving}
                      onPress={() => void saveKeywords()}
                    />
                  </View>
                </View>
              </Card>
            </View>

            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label="Alert Queue & Runs"
                variant="outline"
                icon="list-outline"
                onPress={() => router.push('/automation')}
                style={{ flex: 1 }}
              />
              <Button
                label="Review Drafts"
                variant="tonal"
                icon="checkmark-done-outline"
                onPress={() => router.push('/(tabs)/transactions')}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        )}
      </SubTabScene>

      <Sheet
        visible={appsPickerOpen}
        onClose={() => setAppsPickerOpen(false)}
        title="Choose Monitored Apps"
        description="Enable payment, bank, or SMS apps that FinTrack AI should turn into draft transactions."
        height="84%"
        scroll
        footer={
          <Button
            label={`Done (${whitelisted.length} selected)`}
            fullWidth
            onPress={() => setAppsPickerOpen(false)}
          />
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <TextField
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search GPay, HDFC, Paytm, SMS…"
            icon="search"
          />

          <SegmentedControl<AppFilterTab>
            value={appFilter}
            onChange={setAppFilter}
            dense
            options={[
              { value: 'PAYMENT', label: 'Payment', count: detectedPaymentApps.length },
              { value: 'SELECTED', label: 'Selected', count: whitelisted.length },
              { value: 'ALL', label: 'All Apps' },
            ]}
          />

          {appFilter === 'ALL' ? (
            <ListItem
              title="Include system apps"
              subtitle="Show pre-installed SMS & carrier apps"
              icon="layers-outline"
              iconTone={colors.mutedForeground}
              padded={false}
              trailing={
                <Switch
                  value={showSystemApps}
                  onValueChange={setShowSystemApps}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              }
            />
          ) : null}

          {unselectedPaymentApps.length > 0 && appFilter === 'PAYMENT' ? (
            <Button
              label={`Enable all ${unselectedPaymentApps.length} detected payment apps`}
              variant="tonal"
              size="sm"
              icon="checkmark-circle-outline"
              onPress={() => void enableDetectedPaymentApps()}
            />
          ) : null}

          {isLoadingApps && appFilter !== 'SELECTED' ? (
            <SkeletonList rows={5} />
          ) : pickerApps.length === 0 ? (
            <EmptyState
              icon="apps-outline"
              title={searchQuery ? 'No matching app' : appFilter === 'SELECTED' ? 'None selected yet' : 'No payment apps detected'}
              body={
                searchQuery
                  ? 'Try searching in "All Apps" or shorten your search term.'
                  : appFilter === 'PAYMENT'
                    ? 'Switch to "All Apps" above to browse every app on this phone.'
                    : 'Allow Notification listener permission on Android to list installed apps.'
              }
            />
          ) : (
            <Card padding={0}>
              {pickerApps.map((app, index) => {
                const enabled = whitelistedSet.has(app.packageName);
                const shortSub = app.packageName === app.appName ? undefined : app.packageName;
                return (
                  <ListItem
                    key={app.packageName}
                    title={app.appName}
                    subtitle={shortSub}
                    icon={enabled ? 'checkmark-circle' : 'apps-outline'}
                    iconTone={enabled ? colors.income : colors.mutedForeground}
                    divider={index < pickerApps.length - 1}
                    onPress={() => void toggleWhitelist(app, !enabled)}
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
        </View>
      </Sheet>
    </Screen>
  );
}
