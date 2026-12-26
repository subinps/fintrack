import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  IconButton,
  Screen,
  SelectField,
  Sheet,
  SparkPulse,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { selectionHaptic } from '../../src/lib/haptics';
import {
  CLOUD_PROVIDER_PRESETS,
  KEEP_KEY_SENTINEL,
  createCustomProviderId,
  deleteCustomProvider,
  getActiveAiEngine,
  getActiveCustomProviderId,
  getCloudProviderPreset,
  getCustomProviders,
  getProviderCredentials,
  getSyncedKeyMeta,
  listProviderModels,
  saveProviderCredentials,
  setActiveAiEngine,
  setActiveCustomProviderId,
  testCloudProviderConnection,
  upsertCustomProvider,
  type CloudProviderId,
  type CustomAiProvider,
  type ProviderModelInfo,
  type SyncedKeyMeta,
} from '../../src/services/aiProviders';

const HOST_PRESETS = [
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Ollama', baseUrl: 'http://localhost:11434/v1' },
] as const;

const PROVIDER_ICON: Record<CloudProviderId, keyof typeof Ionicons.glyphMap> = {
  gemini: 'sparkles',
  openrouter: 'git-branch',
  nvidia: 'hardware-chip',
  openai: 'flash',
  anthropic: 'chatbubbles',
  openai_compatible: 'server',
};

type PickerRole = 'text' | 'vision' | null;
type ModelFilter = 'ALL' | 'VISION' | 'FREE';

export default function CloudEngineSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();

  const [provider, setProvider] = useState<CloudProviderId>('gemini');
  const [customProviders, setCustomProviders] = useState<CustomAiProvider[]>([]);
  const [activeCustomId, setActiveCustomId] = useState<string | null>(null);
  const [customName, setCustomName] = useState('Custom API');
  const [apiKey, setApiKey] = useState('');
  const [serverKeyMeta, setServerKeyMeta] = useState<SyncedKeyMeta>({ hasApiKey: false, maskedApiKey: '' });
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(() => getCloudProviderPreset('gemini').defaultModel);
  const [visionModel, setVisionModel] = useState(() => getCloudProviderPreset('gemini').defaultVisionModel);
  const [baseUrl, setBaseUrl] = useState('');
  const [configuredMap, setConfiguredMap] = useState<Partial<Record<CloudProviderId, boolean>>>({});

  const [availableModels, setAvailableModels] = useState<ProviderModelInfo[]>([]);
  const [modelSource, setModelSource] = useState<'live' | 'preset'>('preset');
  const [loadingModels, setLoadingModels] = useState(false);
  const [pickerRole, setPickerRole] = useState<PickerRole>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('ALL');
  const [customSlug, setCustomSlug] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const preset = getCloudProviderPreset(provider);

  const refreshConfiguredDots = useCallback(async () => {
    const entries = await Promise.all(
      CLOUD_PROVIDER_PRESETS.map(async (p) => {
        const [creds, meta] = await Promise.all([
          getProviderCredentials(p.id),
          getSyncedKeyMeta(p.id),
        ]);
        const ready = p.requiresApiKey
          ? Boolean(creds.apiKey.trim() || meta.hasApiKey)
          : Boolean(creds.baseUrl.trim());
        return [p.id, ready] as const;
      }),
    );
    setConfiguredMap(Object.fromEntries(entries));
  }, []);

  const fetchModels = useCallback(
    async (
      targetProvider: CloudProviderId,
      targetKey: string,
      targetUrl: string,
      notifyOnSuccess = false,
    ) => {
      setLoadingModels(true);
      try {
        const res = await listProviderModels({
          provider: targetProvider,
          apiKey: targetKey,
          baseUrl: targetUrl,
        });
        setAvailableModels(res.models);
        setModelSource(res.source);

        if (res.source === 'live' && res.models.length > 0) {
          const liveIds = new Set(res.models.map((item) => item.id));
          const targetPreset = getCloudProviderPreset(targetProvider);
          const pickBestText = (): string => {
            if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
              return 'openrouter/free';
            }
            if (liveIds.has(targetPreset.defaultModel)) {
              return targetPreset.defaultModel;
            }
            const free = res.models.find((item) => item.isFree);
            return free?.id ?? res.models[0].id;
          };
          const pickBestVision = (): string => {
            if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
              return 'openrouter/free';
            }
            if (liveIds.has(targetPreset.defaultVisionModel)) {
              return targetPreset.defaultVisionModel;
            }
            const freeVision = res.models.find((item) => item.isFree && item.supportsImage);
            if (freeVision) return freeVision.id;
            const anyVision = res.models.find((item) => item.supportsImage);
            return anyVision?.id ?? pickBestText();
          };

          setModel((prev) => (liveIds.has(prev) ? prev : pickBestText()));
          setVisionModel((prev) => (liveIds.has(prev) ? prev : pickBestVision()));
        }

        if (notifyOnSuccess) {
          if (res.source === 'live') {
            snackbar.show({
              message: `Loaded ${res.models.length} live models`,
              tone: 'income',
            });
          } else if (res.error) {
            snackbar.show({ message: res.error, tone: 'expense' });
          }
        }
      } finally {
        setLoadingModels(false);
      }
    },
    [snackbar],
  );

  const loadProvider = useCallback(
    async (target: CloudProviderId, customOverride?: CustomAiProvider | null) => {
      if (target === 'openai_compatible') {
        const list = await getCustomProviders();
        const savedId = await getActiveCustomProviderId();
        setCustomProviders(list);
        const chosen =
          customOverride ??
          list.find((c) => c.id === savedId) ??
          list[0] ??
          null;
        if (chosen) {
          const meta = await getSyncedKeyMeta(target, chosen.id);
          setActiveCustomId(chosen.id);
          setCustomName(chosen.name);
          setApiKey(chosen.apiKey);
          setServerKeyMeta(meta);
          setModel(chosen.model);
          setVisionModel(chosen.visionModel);
          setBaseUrl(chosen.baseUrl);
          setStatus(null);
          void fetchModels(target, chosen.apiKey, chosen.baseUrl);
          return;
        }
        const presetCustom = getCloudProviderPreset('openai_compatible');
        const freshId = createCustomProviderId();
        setActiveCustomId(freshId);
        setCustomName('Custom API');
        setApiKey('');
        setServerKeyMeta({ hasApiKey: false, maskedApiKey: '' });
        setModel(presetCustom.defaultModel);
        setVisionModel(presetCustom.defaultVisionModel);
        setBaseUrl(presetCustom.defaultBaseUrl ?? '');
        setStatus(null);
        void fetchModels(target, '', presetCustom.defaultBaseUrl ?? '');
        return;
      }
      const [creds, meta] = await Promise.all([
        getProviderCredentials(target),
        getSyncedKeyMeta(target),
      ]);
      setApiKey(creds.apiKey);
      setServerKeyMeta(meta);
      setModel(creds.model);
      setVisionModel(creds.visionModel);
      setBaseUrl(creds.baseUrl);
      setStatus(null);
      void fetchModels(target, creds.apiKey, creds.baseUrl);
    },
    [fetchModels],
  );

  const persistCurrentSlot = useCallback(async () => {
    const resolvedKey = apiKey.trim() || (serverKeyMeta.hasApiKey ? KEEP_KEY_SENTINEL : '');
    if (provider === 'openai_compatible') {
      const id = activeCustomId || createCustomProviderId();
      if (!baseUrl.trim() && !apiKey.trim() && !serverKeyMeta.hasApiKey) return;
      const item: CustomAiProvider = {
        id,
        name: customName.trim() || 'Custom API',
        apiKey: resolvedKey,
        model,
        visionModel,
        baseUrl,
      };
      const updated = await upsertCustomProvider(item, { makeActive: true });
      setCustomProviders(updated);
      setActiveCustomId(id);
      return;
    }
    await saveProviderCredentials(provider, { apiKey: resolvedKey, model, visionModel, baseUrl });
  }, [activeCustomId, apiKey, baseUrl, customName, model, provider, serverKeyMeta.hasApiKey, visionModel]);

  useEffect(() => {
    void (async () => {
      const [savedMode, list] = await Promise.all([getActiveAiEngine(), getCustomProviders()]);
      setCustomProviders(list);
      setProvider(savedMode);
      await Promise.all([loadProvider(savedMode), refreshConfiguredDots()]);
    })();
  }, [loadProvider, refreshConfiguredDots]);

  const handleSelectDropdownValue = async (rawValue: string) => {
    void selectionHaptic();
    if (rawValue === '__add_custom__') {
      await persistCurrentSlot();
      const presetCustom = getCloudProviderPreset('openai_compatible');
      const freshId = createCustomProviderId();
      setProvider('openai_compatible');
      setActiveCustomId(freshId);
      setCustomName(`Custom API ${customProviders.length + 1}`);
      setApiKey('');
      setServerKeyMeta({ hasApiKey: false, maskedApiKey: '' });
      setModel(presetCustom.defaultModel);
      setVisionModel(presetCustom.defaultVisionModel);
      setBaseUrl('https://api.groq.com/openai/v1');
      setStatus(null);
      void fetchModels('openai_compatible', '', 'https://api.groq.com/openai/v1');
      return;
    }
    if (rawValue.startsWith('custom:')) {
      const targetId = rawValue.slice('custom:'.length);
      await persistCurrentSlot();
      const match = customProviders.find((c) => c.id === targetId);
      setProvider('openai_compatible');
      await setActiveAiEngine('openai_compatible', { skipSync: true });
      await setActiveCustomProviderId(targetId);
      await loadProvider('openai_compatible', match ?? null);
      await refreshConfiguredDots();
      return;
    }
    const next = rawValue as CloudProviderId;
    if (next === provider) return;
    await persistCurrentSlot();
    setProvider(next);
    await setActiveAiEngine(next);
    await Promise.all([loadProvider(next), refreshConfiguredDots()]);
  };

  const handleAddCustomProvider = async () => {
    void selectionHaptic();
    await persistCurrentSlot();
    const presetCustom = getCloudProviderPreset('openai_compatible');
    const freshId = createCustomProviderId();
    setActiveCustomId(freshId);
    setCustomName(`Custom API ${customProviders.length + 1}`);
    setApiKey('');
    setServerKeyMeta({ hasApiKey: false, maskedApiKey: '' });
    setModel(presetCustom.defaultModel);
    setVisionModel(presetCustom.defaultVisionModel);
    setBaseUrl('https://api.groq.com/openai/v1');
    setStatus(null);
    void fetchModels('openai_compatible', '', 'https://api.groq.com/openai/v1');
  };

  const handleSelectCustomChip = async (item: CustomAiProvider) => {
    if (item.id === activeCustomId) return;
    void selectionHaptic();
    await persistCurrentSlot();
    setActiveCustomId(item.id);
    await setActiveCustomProviderId(item.id);
    setCustomName(item.name);
    setApiKey(item.apiKey);
    setModel(item.model);
    setVisionModel(item.visionModel);
    setBaseUrl(item.baseUrl);
    setStatus(null);
    void fetchModels('openai_compatible', item.apiKey, item.baseUrl);
  };

  const handleDeleteCustomProvider = async () => {
    if (!activeCustomId) return;
    void selectionHaptic();
    const res = await deleteCustomProvider(activeCustomId);
    setCustomProviders(res.list);
    await refreshConfiguredDots();
    if (res.list.length > 0) {
      const nextItem = res.list.find((c) => c.id === res.activeId) ?? res.list[0];
      setActiveCustomId(nextItem.id);
      setCustomName(nextItem.name);
      setApiKey(nextItem.apiKey);
      setModel(nextItem.model);
      setVisionModel(nextItem.visionModel);
      setBaseUrl(nextItem.baseUrl);
      setStatus(null);
      snackbar.show({ message: `Deleted "${customName}"`, tone: 'default' });
    } else {
      const presetCustom = getCloudProviderPreset('openai_compatible');
      setActiveCustomId(createCustomProviderId());
      setCustomName('Custom API');
      setApiKey('');
      setModel(presetCustom.defaultModel);
      setVisionModel(presetCustom.defaultVisionModel);
      setBaseUrl(presetCustom.defaultBaseUrl ?? '');
      setStatus(null);
      snackbar.show({ message: 'Custom provider removed', tone: 'default' });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await persistCurrentSlot();
      await setActiveAiEngine(provider);
      await refreshConfiguredDots();
      const label = provider === 'openai_compatible' ? customName.trim() || 'Custom API' : preset.shortLabel;
      snackbar.show({ message: `${label} settings saved`, tone: 'income' });
    } catch {
      snackbar.show({ message: 'Could not save provider settings', tone: 'expense' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestAndSave = async () => {
    if (testing) return;
    setTesting(true);
    setStatus(null);
    try {
      if (!apiKey.trim() && serverKeyMeta.hasApiKey) {
        await persistCurrentSlot();
        await setActiveAiEngine(provider);
        await refreshConfiguredDots();
        const label = serverKeyMeta.maskedApiKey ? ` (${serverKeyMeta.maskedApiKey})` : '';
        setStatus({
          ok: true,
          message: `Key saved${label} (not re-verified). Paste a new key to run a live test and replace it.`,
        });
        snackbar.show({ message: 'Saved synced key (unverified)', tone: 'default' });
        return;
      }
      const res = await testCloudProviderConnection({ provider, apiKey, model, baseUrl });
      await persistCurrentSlot();
      await setActiveAiEngine(provider);
      await refreshConfiguredDots();
      setStatus({ ok: true, message: `Connected: live test passed with ${res.model} at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` });
      snackbar.show({ message: 'Connected & saved', tone: 'income' });
    } catch (error) {
      const rawMsg = error instanceof Error && error.message ? error.message : '';
      const isAuthErr = /401|403|unauthorized|invalid.*key|api key/i.test(rawMsg);
      setStatus({
        ok: false,
        message: isAuthErr
          ? 'API key was rejected (401/403). Check or replace your key, then test again.'
          : rawMsg || 'Connection failed. Check API key or model.',
      });
    } finally {
      setTesting(false);
    }
  };

  const openModelPicker = (role: 'text' | 'vision') => {
    Keyboard.dismiss();
    void selectionHaptic();
    setModelSearch('');
    setModelFilter(role === 'vision' ? 'VISION' : 'ALL');
    setCustomSlug(role === 'vision' ? visionModel : model);
    setPickerRole(role);
  };

  const applyPickedModel = (nextId: string) => {
    const clean = nextId.trim();
    if (!clean) return;
    void selectionHaptic();
    if (pickerRole === 'vision') setVisionModel(clean);
    else if (pickerRole === 'text') setModel(clean);
    setPickerRole(null);
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return availableModels.filter((item) => {
      if (modelFilter === 'VISION' && !item.supportsImage) return false;
      if (modelFilter === 'FREE' && !item.isFree) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [availableModels, modelFilter, modelSearch]);

  const textModelInfo = useMemo(
    () => availableModels.find((m) => m.id === model),
    [availableModels, model],
  );
  const visionModelInfo = useMemo(
    () => availableModels.find((m) => m.id === visionModel),
    [availableModels, visionModel],
  );

  const keyReady = preset.requiresApiKey
    ? Boolean(apiKey.trim() || serverKeyMeta.hasApiKey)
    : Boolean(baseUrl.trim());

  const selectedDropdownValue =
    provider === 'openai_compatible' && activeCustomId && customProviders.some((c) => c.id === activeCustomId)
      ? `custom:${activeCustomId}`
      : provider;

  const providerOptions = useMemo<SelectOption<string>[]>(
    () => [
      ...CLOUD_PROVIDER_PRESETS.filter((item) => item.id !== 'openai_compatible').map((item) => {
        const hasSavedKey = Boolean(configuredMap[item.id]);
        return {
          value: item.id,
          label: item.label,
          subtitle: hasSavedKey ? 'Configured · Key saved' : item.defaultModel,
          icon: PROVIDER_ICON[item.id],
          tone: hasSavedKey ? colors.income : undefined,
        };
      }),
      ...customProviders.map((item) => {
        const ready = Boolean(item.baseUrl.trim());
        const host = item.baseUrl.replace(/^https?:\/\//i, '').split('/')[0] || '';
        const hasDup =
          customProviders.filter((other) => other.name.trim().toLowerCase() === item.name.trim().toLowerCase()).length > 1;
        return {
          value: `custom:${item.id}`,
          label: hasDup && host ? `${item.name} · ${host}` : item.name,
          subtitle: item.baseUrl ? `${item.baseUrl} · Custom` : 'Custom OpenAI-compatible',
          icon: 'server-outline' as const,
          tone: ready ? colors.income : undefined,
        };
      }),
      {
        value: '__add_custom__',
        label: 'Add custom provider',
        subtitle: 'Groq, DeepSeek, Ollama, LM Studio, or any OpenAI API',
        icon: 'add-circle-outline' as const,
      },
    ],
    [colors.income, configuredMap, customProviders],
  );

  const hostOptions = useMemo<SelectOption<string>[]>(
    () => [
      ...HOST_PRESETS.map((host) => ({
        value: host.baseUrl,
        label: host.label,
        subtitle: host.baseUrl,
        icon: 'server-outline' as const,
      })),
      ...(baseUrl.trim() && !HOST_PRESETS.some((h) => h.baseUrl === baseUrl.trim().replace(/\/+$/, ''))
        ? [
            {
              value: baseUrl.trim(),
              label: 'Custom URL',
              subtitle: baseUrl.trim(),
              icon: 'link-outline' as const,
            },
          ]
        : []),
    ],
    [baseUrl],
  );

  return (
    <Screen title="AI Provider & Models" eyebrow="fynd.money AI" info="aiEngineModes">
      <Card padding={space.lg} style={{ gap: space.md }}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.providerTitleRow}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: keyReady ? colors.income : colors.mutedForeground },
              ]}
            />
            <Text variant="eyebrow" tone="muted">
              {status?.ok && status.message.startsWith('Connected:')
                ? 'CONNECTED'
                : keyReady
                  ? 'KEY SAVED'
                  : 'PROVIDER'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(preset.keyUrl)}
            style={styles.getKeyLink}
          >
            <Text variant="caption" color={colors.primaryStrong}>
              {preset.keyPortalLabel}
            </Text>
            <Ionicons name="open-outline" size={13} color={colors.primaryStrong} />
          </Pressable>
        </View>

        <SelectField
          label="AI Provider"
          value={selectedDropdownValue}
          options={providerOptions}
          onChange={(next) => void handleSelectDropdownValue(next)}
          icon={PROVIDER_ICON[provider]}
          sheetTitle="Choose AI Provider"
          sheetDescription="Switch between built-in providers or add multiple named custom endpoints."
        />

        {preset.supportsBaseUrl ? (
          <View style={{ gap: space.sm }}>
            {customProviders.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsRow}
                style={{ flexGrow: 0 }}
              >
                {customProviders.map((item, idx) => {
                  const hasDupName = customProviders.filter((c) => c.name === item.name).length > 1;
                  const shortHost = (() => {
                    try {
                      return item.baseUrl ? new URL(item.baseUrl).hostname.replace(/^www\./, '') : '';
                    } catch {
                      return '';
                    }
                  })();
                  const chipLabel = hasDupName
                    ? shortHost
                      ? `${item.name} · ${shortHost}`
                      : `${item.name} ${idx + 1}`
                    : item.name;
                  return (
                    <Chip
                      key={item.id}
                      label={chipLabel}
                      icon="server-outline"
                      compact
                      selected={item.id === activeCustomId}
                      onPress={() => void handleSelectCustomChip(item)}
                    />
                  );
                })}
                <Chip
                  label="New"
                  icon="add-outline"
                  compact
                  onPress={() => void handleAddCustomProvider()}
                />
              </ScrollView>
            ) : null}

            <TextField
              label="Provider name"
              value={customName}
              onChangeText={setCustomName}
              placeholder="e.g. Groq Fast, Home Ollama, DeepSeek"
              autoCorrect={false}
              icon="pricetag-outline"
              trailing={
                customProviders.some((c) => c.id === activeCustomId) ? (
                  <IconButton
                    icon="trash-outline"
                    label="Delete custom provider"
                    onPress={() => void handleDeleteCustomProvider()}
                  />
                ) : undefined
              }
            />

            <SelectField
              label="Host preset"
              value={baseUrl.trim().replace(/\/+$/, '')}
              options={hostOptions}
              onChange={(nextUrl) => {
                void selectionHaptic();
                setBaseUrl(nextUrl);
                void fetchModels(provider, apiKey, nextUrl, true);
              }}
              icon="server-outline"
              placeholder="Choose host or enter URL below"
              sheetTitle="Choose OpenAI-compatible host"
            />
            <TextField
              label="Base URL"
              value={baseUrl}
              onChangeText={setBaseUrl}
              onBlur={() => {
                if (baseUrl.trim()) {
                  void fetchModels(provider, apiKey, baseUrl, false);
                }
              }}
              placeholder="https://api.groq.com/openai/v1"
              autoCapitalize="none"
              autoCorrect={false}
              icon="link-outline"
            />
          </View>
        ) : null}

        <TextField
          label={`${provider === 'openai_compatible' ? customName.trim() || 'Custom API' : preset.shortLabel} API key${preset.requiresApiKey ? '' : ' (optional)'}`}
          value={apiKey}
          onChangeText={(next) => {
            setApiKey(next);
            setStatus(null);
          }}
          onBlur={() => {
            if (apiKey.trim().length >= 8) {
              void fetchModels(provider, apiKey, baseUrl, false);
            }
          }}
          placeholder={
            serverKeyMeta.hasApiKey && !apiKey.trim()
              ? `Synced (${serverKeyMeta.maskedApiKey || 'saved on account'}) - leave blank to keep`
              : 'Paste key…'
          }
          secureTextEntry={!showKey}
          autoCapitalize="none"
          autoCorrect={false}
          icon="key-outline"
          trailing={
            <IconButton
              icon={showKey ? 'eye-off-outline' : 'eye-outline'}
              label={showKey ? 'Hide API key' : 'Show API key'}
              onPress={() => setShowKey((v) => !v)}
            />
          }
        />

        {preset.howToGetKey?.length ? (
          <View
            style={{
              borderRadius: radius.md,
              backgroundColor: alpha(colors.primary, 0.06),
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: alpha(colors.primary, 0.18),
              padding: space.md,
              gap: 6,
            }}
          >
            <Text variant="caption" color={colors.primaryStrong} style={{ fontWeight: '600' }}>
              How to get {preset.id === 'openrouter' || preset.id === 'openai' || preset.id === 'anthropic' ? 'an' : 'a'} {preset.shortLabel} key
            </Text>
            {preset.howToGetKey.map((step, idx) => (
              <View key={step} style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
                <Text variant="caption" color={colors.primaryStrong} style={{ width: 14, fontWeight: '600' }}>
                  {idx + 1}.
                </Text>
                <Text variant="caption" tone="muted" style={{ flex: 1, lineHeight: 17 }}>
                  {step}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Card>

      <Card padding={space.lg} style={{ gap: space.md }}>
        <View style={styles.modelsHeader}>
          <View style={styles.flex}>
            <Text variant="title">Models</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fetch available models"
            onPress={() => void fetchModels(provider, apiKey, baseUrl, true)}
            disabled={loadingModels}
            style={({ pressed }) => [
              styles.refreshPill,
              {
                backgroundColor: alpha(colors.primary, 0.1),
                borderColor: alpha(colors.primary, 0.24),
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            {loadingModels ? (
              <SparkPulse size="sm" color={colors.primaryStrong} />
            ) : (
              <Ionicons name="refresh-outline" size={15} color={colors.primaryStrong} />
            )}
            <Text variant="caption" color={colors.primaryStrong}>
              {modelSource === 'live' ? `${availableModels.length} live` : 'Refresh'}
            </Text>
          </Pressable>
        </View>

        <ModelRoleTrigger
          roleLabel="TEXT & CHAT"
          modelId={model}
          info={textModelInfo}
          showVisionBadge={false}
          icon="chatbubble-ellipses-outline"
          accent={colors.primaryStrong}
          onPress={() => openModelPicker('text')}
        />

        <ModelRoleTrigger
          roleLabel="IMAGE & RECEIPTS"
          modelId={visionModel}
          info={visionModelInfo}
          showVisionBadge
          icon="image-outline"
          accent={colors.investments}
          onPress={() => openModelPicker('vision')}
        />

        {status ? (
          <View
            style={[
              styles.statusBanner,
              { backgroundColor: alpha(status.ok ? colors.income : colors.expense, 0.12) },
            ]}
          >
            <Ionicons
              name={status.ok ? 'checkmark-circle' : 'alert-circle'}
              size={16}
              color={status.ok ? colors.income : colors.expense}
            />
            <Text variant="caption" color={status.ok ? colors.income : colors.expense} style={styles.flex}>
              {status.message}
            </Text>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          <Button
            label="Save"
            variant="outline"
            icon="checkmark"
            loading={saving}
            disabled={saving || testing}
            onPress={() => void handleSave()}
            style={styles.flex}
          />
          <Button
            label="Verify & Save"
            icon="pulse-outline"
            loading={testing}
            disabled={testing || saving}
            onPress={() => void handleTestAndSave()}
            style={styles.flex}
          />
        </View>
      </Card>

      <Sheet
        visible={pickerRole !== null}
        onClose={() => setPickerRole(null)}
        title={pickerRole === 'vision' ? 'Image & Receipt Model' : 'Text & Chat Model'}
        description={
          pickerRole === 'vision'
            ? 'Used automatically when you upload receipts or screenshots.'
            : 'Used for chat replies, summaries, and tool actions.'
        }
        scroll={false}
        height="78%"
      >
        <View style={styles.sheetContainer}>
          <View style={styles.sheetTopControls}>
            <TextField
              placeholder="Search models…"
              value={modelSearch}
              onChangeText={setModelSearch}
              icon="search-outline"
              autoCorrect={false}
              autoCapitalize="none"
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsRow}
              style={{ flexGrow: 0 }}
            >
              {(
                [
                  { id: 'ALL', label: `All (${availableModels.length})` },
                  {
                    id: 'VISION',
                    label: `Vision (${availableModels.filter((m) => m.supportsImage).length})`,
                  },
                  {
                    id: 'FREE',
                    label: `Free (${availableModels.filter((m) => m.isFree).length})`,
                  },
                ] as const
              ).map((tab) => (
                <Chip
                  key={tab.id}
                  label={tab.label}
                  compact
                  selected={modelFilter === tab.id}
                  onPress={() => setModelFilter(tab.id)}
                />
              ))}
              <Chip
                label={loadingModels ? 'Refreshing…' : 'Refresh live'}
                icon="refresh-outline"
                compact
                onPress={() => void fetchModels(provider, apiKey, baseUrl, true)}
              />
            </ScrollView>
          </View>

          <ScrollView
            style={styles.sheetScroll}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ gap: space.xs }}>
              {filteredModels.map((item) => {
                const currentId = pickerRole === 'vision' ? visionModel : model;
                const active = item.id === currentId;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => applyPickedModel(item.id)}
                    style={({ pressed }) => [
                      styles.modelOptionRow,
                      {
                        backgroundColor: active
                          ? alpha(colors.primary, 0.12)
                          : pressed
                            ? colors.surfaceStrong
                            : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <View style={styles.flex}>
                      <Text variant="label" numberOfLines={1}>
                        {item.label}
                      </Text>
                      {item.description ? (
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {item.description}
                        </Text>
                      ) : null}
                      <View style={styles.badgeRow}>
                        {item.supportsImage ? (
                          <View style={[styles.miniTag, { backgroundColor: alpha(colors.investments, 0.14) }]}>
                            <Ionicons name="image-outline" size={10} color={colors.investments} />
                            <Text variant="caption" color={colors.investments} style={styles.miniTagText}>
                              Vision
                            </Text>
                          </View>
                        ) : null}
                        {item.isFree ? (
                          <View style={[styles.miniTag, { backgroundColor: alpha(colors.income, 0.14) }]}>
                            <Text variant="caption" color={colors.income} style={styles.miniTagText}>
                              Free
                            </Text>
                          </View>
                        ) : null}
                        {item.supportsTools ? (
                          <View style={[styles.miniTag, { backgroundColor: alpha(colors.primary, 0.12) }]}>
                            <Text variant="caption" color={colors.primaryStrong} style={styles.miniTagText}>
                              Tools
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <Ionicons
                      name={active ? 'checkmark-circle' : 'chevron-forward'}
                      size={18}
                      color={active ? colors.primaryStrong : colors.mutedForeground}
                    />
                  </Pressable>
                );
              })}

              {filteredModels.length === 0 ? (
                <View style={styles.emptyModels}>
                  <Text variant="caption" tone="muted">
                    No matching models. Enter a custom ID below.
                  </Text>
                </View>
              ) : null}
            </View>
          </ScrollView>

          <View style={[styles.customBar, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <TextField
                placeholder="Or type custom model ID…"
                value={customSlug}
                onChangeText={setCustomSlug}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <Button
              label="Use"
              size="sm"
              disabled={!customSlug.trim()}
              onPress={() => applyPickedModel(customSlug)}
            />
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}

function ModelRoleTrigger({
  roleLabel,
  modelId,
  info,
  showVisionBadge = true,
  icon,
  accent,
  onPress,
}: {
  roleLabel: string;
  modelId: string;
  info?: ProviderModelInfo;
  showVisionBadge?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${roleLabel}: ${modelId}`}
      onPress={onPress}
      android_ripple={{ color: colors.borderStrong }}
      style={({ pressed }) => [
        styles.roleTrigger,
        {
          backgroundColor: colors.surface,
          borderColor: alpha(colors.foreground, 0.1),
          opacity: pressed ? 0.86 : 1,
        },
      ]}
    >
      <View style={[styles.roleIconBox, { backgroundColor: alpha(accent, 0.14) }]}>
        <Ionicons name={icon} size={18} color={accent} />
      </View>
      <View style={styles.flex}>
        <View style={styles.roleMetaRow}>
          <Text variant="eyebrow" tone="muted">
            {roleLabel}
          </Text>
          {showVisionBadge && info?.supportsImage ? (
            <View style={[styles.miniTag, { backgroundColor: alpha(colors.investments, 0.14) }]}>
              <Text variant="caption" color={colors.investments} style={styles.miniTagText}>
                Vision
              </Text>
            </View>
          ) : null}
          {info?.isFree ? (
            <View style={[styles.miniTag, { backgroundColor: alpha(colors.income, 0.14) }]}>
              <Text variant="caption" color={colors.income} style={styles.miniTagText}>
                Free
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="label" numberOfLines={1}>
          {modelId}
        </Text>
      </View>
      <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  getKeyLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  modelsHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  refreshPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  roleTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  roleIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleMetaRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    padding: space.sm,
    borderRadius: radius.sm,
  },
  actionsRow: { flexDirection: 'row', gap: space.sm },
  sheetContainer: { flex: 1, minHeight: 0, gap: space.md },
  sheetTopControls: { gap: space.sm },
  filterChipsRow: { flexDirection: 'row', gap: space.xs, paddingRight: space.xl },
  sheetScroll: { flex: 1, minHeight: 0 },
  modelOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  miniTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  miniTagText: { fontSize: 10.5, lineHeight: 13 },
  emptyModels: { padding: space.lg, alignItems: 'center' },
  customBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
