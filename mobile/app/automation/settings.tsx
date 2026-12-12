import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  useTheme,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { NotificationStore } from '../../src/services/notificationStore';
import {
  getActiveAiConfig,
  getAiAgentPreferences,
  getCloudProviderPreset,
  syncAiSettingsFromServer,
  type AiEngineId,
  type AiWriteMode,
  type AiWritePolicy,
} from '../../src/services/aiProviders';
import { getLocalAiRuntimeStatus } from '../../src/services/localAi';
import { getAutoProcessNotificationsEnabled } from '../../src/services/aiParser';
import { loadNotificationFilterSettings } from '../../src/services/notificationFilter';

export default function AutomationSettingsHubScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const [engineMode, setEngineMode] = useState<AiEngineId>('gemini');
  const [modelName, setModelName] = useState('gemini-2.5-flash');
  const [engineReady, setEngineReady] = useState(false);
  const [writePolicy, setWritePolicy] = useState<AiWritePolicy>('CONFIRM');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('DRAFT');
  const [autoProcess, setAutoProcess] = useState(true);
  const [appCount, setAppCount] = useState(0);
  const [keywordCount, setKeywordCount] = useState(0);
  const [keywordFilterEnabled, setKeywordFilterEnabled] = useState(true);

  const readCachedSummary = useCallback(async () => {
    try {
      const [config, prefs, autoEnabled, apps, filterSettings] = await Promise.all([
        getActiveAiConfig(),
        getAiAgentPreferences(),
        getAutoProcessNotificationsEnabled(),
        NotificationStore.getWhitelistedApps(),
        loadNotificationFilterSettings(),
      ]);

      setEngineMode(config.provider);
      setModelName(config.model);
      setWritePolicy(prefs.writePolicy);
      setWriteMode(prefs.writeMode);
      setAutoProcess(autoEnabled);
      setAppCount(apps.length);
      setKeywordCount(filterSettings.keywords.length);
      setKeywordFilterEnabled(filterSettings.keywordFilterEnabled);

      if (config.provider === 'local') {
        setEngineReady(getLocalAiRuntimeStatus().available);
      } else {
        const preset = getCloudProviderPreset(config.provider);
        setEngineReady(
          preset.requiresApiKey ? Boolean(config.apiKey.trim()) : Boolean(config.baseUrl.trim()),
        );
      }
    } catch {
      // Keep default fallback state on read failure
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void readCachedSummary();
    }, [readCachedSummary]),
  );

  useEffect(() => {
    // Hydrate from server silently in the background without blocking navigation transitions
    void syncAiSettingsFromServer()
      .then((res) => {
        if (res.synced) void readCachedSummary();
      })
      .catch(() => undefined);
  }, [readCachedSummary]);

  const activeCloudPreset =
    engineMode === 'local' ? null : getCloudProviderPreset(engineMode);
  const activeSummaryLabel =
    engineMode === 'local'
      ? `Offline AI · ${modelName || 'GGUF'}`
      : `${activeCloudPreset?.shortLabel ?? 'Cloud'} · ${modelName || activeCloudPreset?.defaultModel || ''}`;

  return (
    <Screen
      title="AI Settings"
      eyebrow="Assistant & capture"
      right={
        <Button
          label="AI Chat"
          variant="tonal"
          size="sm"
          icon="sparkles-outline"
          onPress={() => router.push('/ai-agent')}
        />
      }
    >
      <Card padding={space.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: alpha(engineReady ? colors.income : colors.warning, 0.14),
          }}
        >
          <Ionicons
            name={engineMode === 'local' ? 'phone-portrait-outline' : 'sparkles-outline'}
            size={20}
            color={engineReady ? colors.income : colors.warning}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title" numberOfLines={1}>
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

      <View style={{ gap: space.sm }}>
        <SectionHeader title="AI engine" icon="hardware-chip-outline" iconTone={colors.primary} />
        <Card padding={0}>
          <ListItem
            title="Cloud AI (BYOK)"
            subtitle={
              engineMode !== 'local'
                ? `Active · ${activeCloudPreset?.shortLabel} (${modelName || 'configured'})`
                : 'Gemini, OpenAI, Claude, or OpenAI-compatible URL'
            }
            icon="cloud-outline"
            iconTone={engineMode !== 'local' ? colors.income : colors.primary}
            badge={engineMode !== 'local' ? 'Active' : undefined}
            badgeTone={colors.income}
            chevron
            divider
            onPress={() => router.push('/automation/engine-cloud')}
          />
          <ListItem
            title="Offline Local AI"
            subtitle={
              engineMode === 'local'
                ? 'Active · Running GGUF models on-device'
                : 'Private GGUF models that work without internet'
            }
            icon="phone-portrait-outline"
            iconTone={engineMode === 'local' ? colors.income : colors.investments}
            badge={engineMode === 'local' ? 'Active' : undefined}
            badgeTone={colors.income}
            chevron
            onPress={() => router.push('/automation/engine-local')}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Safety & memory" icon="shield-checkmark-outline" iconTone={colors.income} />
        <Card padding={0}>
          <ListItem
            title="Approval & writing mode"
            subtitle={`${writePolicy === 'CONFIRM' ? 'Ask before saving' : 'Run automatically'} · ${writeMode === 'DRAFT' ? 'Save as Draft' : 'Post directly'}`}
            icon="shield-checkmark-outline"
            iconTone={colors.income}
            chevron
            divider
            onPress={() => router.push('/automation/safety')}
          />
          <ListItem
            title="AI memories & default account"
            subtitle="Default payment accounts and merchant preferences"
            icon="bookmark-outline"
            iconTone={colors.primaryStrong}
            chevron
            onPress={() => router.push('/ai-agent?memories=1')}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Notification capture" icon="notifications-outline" iconTone={colors.warning} />
        <Card padding={0}>
          <ListItem
            title="Monitored apps & auto-draft"
            subtitle={
              appCount === 0
                ? 'No apps selected · Tap to enable capture'
                : `${autoProcess ? 'Auto-draft on' : 'Queue only'} · ${appCount} app${appCount > 1 ? 's' : ''} selected`
            }
            icon="apps-outline"
            iconTone={appCount > 0 ? colors.primary : colors.warning}
            chevron
            divider
            onPress={() => router.push('/automation/alert-apps')}
          />
          <ListItem
            title="Keyword filters"
            subtitle={
              keywordFilterEnabled
                ? `${keywordCount} active keyword${keywordCount === 1 ? '' : 's'}`
                : 'Off · capturing all alerts from selected apps'
            }
            icon="funnel-outline"
            iconTone={colors.info}
            chevron
            divider
            onPress={() => router.push('/automation/keywords')}
          />
          <ListItem
            title="Alert queue & processing runs"
            subtitle="Inspect captured alerts and agent run history"
            icon="list-outline"
            iconTone={colors.mutedForeground}
            chevron
            onPress={() => router.push('/automation')}
          />
        </Card>
      </View>
    </Screen>
  );
}
