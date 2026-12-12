import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  SelectField,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import {
  CLOUD_PROVIDER_PRESETS,
  getActiveAiEngine,
  getCloudProviderPreset,
  getProviderCredentials,
  saveProviderCredentials,
  setActiveAiEngine,
  testCloudProviderConnection,
  type CloudProviderId,
} from '../../src/services/aiProviders';

export default function CloudEngineSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();

  const [isCloudActive, setIsCloudActive] = useState(true);
  const [provider, setProvider] = useState<CloudProviderId>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState('gemini-2.5-flash');
  const [customModelMode, setCustomModelMode] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const loadProvider = useCallback(async (target: CloudProviderId) => {
    const creds = await getProviderCredentials(target);
    const preset = getCloudProviderPreset(target);
    setApiKey(creds.apiKey);
    setModel(creds.model);
    setCustomModelMode(!preset.suggestedModels.includes(creds.model));
    setBaseUrl(creds.baseUrl);
    setStatus(null);
  }, []);

  useEffect(() => {
    void (async () => {
      const savedMode = await getActiveAiEngine();
      const cloudId: CloudProviderId = savedMode === 'local' ? 'gemini' : savedMode;
      setIsCloudActive(savedMode !== 'local');
      setProvider(cloudId);
      await loadProvider(cloudId);
    })();
  }, [loadProvider]);

  const preset = getCloudProviderPreset(provider);

  const providerOptions: SelectOption<CloudProviderId>[] = useMemo(
    () =>
      CLOUD_PROVIDER_PRESETS.map((p) => ({
        value: p.id,
        label: p.label,
        subtitle: p.hint,
        icon: p.id === 'openai_compatible' ? 'server-outline' : 'sparkles-outline',
      })),
    [],
  );

  const modelOptions: SelectOption<string>[] = useMemo(
    () => [
      ...preset.suggestedModels.map((m, idx) => ({
        value: m,
        label: m,
        subtitle: idx === 0 ? 'Recommended default' : 'Supported model',
        icon: 'hardware-chip-outline' as const,
      })),
      {
        value: '__custom__',
        label: 'Custom model ID…',
        subtitle: 'Enter any model slug manually',
        icon: 'create-outline' as const,
      },
    ],
    [preset.suggestedModels],
  );

  const handleProviderChange = async (next: CloudProviderId) => {
    if (isCloudActive) {
      await saveProviderCredentials(provider, { apiKey, model, baseUrl });
    }
    setProvider(next);
    setIsCloudActive(true);
    await setActiveAiEngine(next);
    await loadProvider(next);
  };

  const handleActivateCloud = async () => {
    setIsCloudActive(true);
    await setActiveAiEngine(provider);
    snackbar.show({ message: `Switched active engine to ${preset.shortLabel}`, tone: 'income' });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await Promise.all([
        setActiveAiEngine(provider),
        saveProviderCredentials(provider, { apiKey, model, baseUrl }),
      ]);
      setIsCloudActive(true);
      snackbar.show({ message: `${preset.shortLabel} settings saved`, tone: 'income' });
    } catch {
      snackbar.show({ message: 'Could not save provider settings', tone: 'expense' });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setStatus(null);
    try {
      const res = await testCloudProviderConnection({ provider, apiKey, model, baseUrl });
      await saveProviderCredentials(provider, { apiKey, model, baseUrl });
      await setActiveAiEngine(provider);
      setIsCloudActive(true);
      setStatus({ ok: true, message: `Connected cleanly using ${res.model}.` });
      snackbar.show({ message: 'Connection verified & saved', tone: 'income' });
    } catch (error) {
      setStatus({
        ok: false,
        message: error instanceof Error && error.message ? error.message : 'Connection failed. Check key & model.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Screen title="Cloud AI Provider" eyebrow="BYOK engine" subtitle={preset.hint}>
      <Card padding={0}>
        <ListItem
          title={isCloudActive ? `${preset.shortLabel} is active` : 'Offline Local AI is currently active'}
          subtitle={
            isCloudActive
              ? 'Used for AI Chat and automatic alert drafting'
              : 'Tap Use Cloud AI to switch back to cloud responses'
          }
          icon="cloud-outline"
          iconTone={isCloudActive ? colors.income : colors.mutedForeground}
          trailing={
            isCloudActive ? (
              <Chip label="Active" compact selected tone={colors.income} toneText={colors.onPrimary} />
            ) : (
              <Button label="Activate" size="sm" variant="tonal" onPress={() => void handleActivateCloud()} />
            )
          }
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Provider credentials" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <SelectField
            label="AI Provider"
            value={provider}
            options={providerOptions}
            sheetTitle="Choose AI Provider"
            onChange={(val) => void handleProviderChange(val)}
          />

          {preset.supportsBaseUrl ? (
            <TextField
              label="Base URL (OpenAI-compatible)"
              value={baseUrl}
              onChangeText={setBaseUrl}
              placeholder="https://openrouter.ai/api/v1"
              autoCapitalize="none"
              autoCorrect={false}
              hint="OpenRouter, Groq, DeepSeek, Together, Mistral, or Ollama."
            />
          ) : null}

          <TextField
            label={`${preset.shortLabel} API key${preset.requiresApiKey ? '' : ' (optional)'}`}
            value={apiKey}
            onChangeText={(next) => {
              setApiKey(next);
              setStatus(null);
            }}
            placeholder="Paste your API key"
            secureTextEntry={!showKey}
            autoCapitalize="none"
            autoCorrect={false}
            hint="Encrypted on this device & synced across your signed-in devices."
            trailing={
              <IconButton
                icon={showKey ? 'eye-off-outline' : 'eye-outline'}
                label={showKey ? 'Hide API key' : 'Show API key'}
                onPress={() => setShowKey((v) => !v)}
              />
            }
          />

          <SelectField
            label="Model"
            value={customModelMode ? '__custom__' : model}
            options={modelOptions}
            sheetTitle={`Choose ${preset.shortLabel} model`}
            onChange={(val) => {
              if (val === '__custom__') {
                setCustomModelMode(true);
              } else {
                setCustomModelMode(false);
                setModel(val);
              }
            }}
          />

          {customModelMode ? (
            <TextField
              label="Custom model ID"
              value={model}
              onChangeText={setModel}
              placeholder={preset.defaultModel}
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}

          {status ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.xs,
                padding: space.sm,
                borderRadius: radius.sm,
                backgroundColor: alpha(status.ok ? colors.income : colors.expense, 0.12),
              }}
            >
              <Ionicons
                name={status.ok ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={status.ok ? colors.income : colors.expense}
              />
              <Text variant="caption" color={status.ok ? colors.income : colors.expense} style={{ flex: 1 }}>
                {status.message}
              </Text>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Test key"
              variant="outline"
              icon="pulse-outline"
              loading={testing}
              disabled={testing || saving}
              onPress={() => void handleTest()}
              style={{ flex: 1 }}
            />
            <Button
              label="Save engine"
              icon="checkmark"
              loading={saving}
              disabled={saving || testing}
              onPress={() => void handleSave()}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
      </View>
    </Screen>
  );
}
