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
  getAiMemories,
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
  const [memoryCount, setMemoryCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const readCachedSummary = useCallback(async () => {
    try {
      const [config, prefs, autoEnabled, apps, filterSettings, memories] = await Promise.all([
        getActiveAiConfig(),
        getAiAgentPreferences(),
        getAutoProcessNotificationsEnabled(),
        NotificationStore.getWhitelistedApps(),
        loadNotificationFilterSettings(),
        getAiMemories(),
      ]);

      setEngineMode(config.provider);
      setModelName(config.model);
      setWritePolicy(prefs.writePolicy);
      setWriteMode(prefs.writeMode);
      setAutoProcess(autoEnabled);
      setAppCount(apps.length);
      setKeywordCount(filterSettings.keywords.length);
      setKeywordFilterEnabled(filterSettings.keywordFilterEnabled);
      setMemoryCount(memories.length);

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

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncAiSettingsFromServer().catch(() => undefined);
      await readCachedSummary();
    } finally {
      setRefreshing(false);
    }
  };

  const activeCloudPreset =
    engineMode === 'local' ? null : getCloudProviderPreset(engineMode);
  const activeTitle =
    engineMode === 'local' ? 'Offline AI' : `${activeCloudPreset?.shortLabel ?? 'Cloud AI'}`;
  const activeSubtitle = modelName || (engineMode === 'local' ? 'On-device GGUF' : 'Not configured');

  return (
    <Screen
      title="AI Settings"
      eyebrow="Assistant & capture"
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      right={
        <Button
          label="Open chat"
          variant="tonal"
          size="sm"
          icon="sparkles-outline"
          onPress={() => router.push('/ai-agent')}
        />
      }
    >
      <Card padding={space.lg} style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              borderCurve: 'continuous',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: alpha(engineReady ? colors.income : colors.warning, 0.14),
            }}
          >
            <Ionicons
              name={engineMode === 'local' ? 'phone-portrait-outline' : 'sparkles-outline'}
              size={22}
              color={engineReady ? colors.income : colors.warning}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {activeTitle}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {activeSubtitle}
            </Text>
          </View>
          <Chip
            label={engineReady ? 'Ready' : 'Setup'}
            compact
            selected={engineReady}
            tone={engineReady ? colors.income : colors.warning}
            toneText={colors.onPrimary}
          />
        </View>

        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            label="Change engine"
            variant="tonal"
            size="sm"
            icon={engineMode === 'local' ? 'phone-portrait-outline' : 'cloud-outline'}
            onPress={() =>
              router.push(engineMode === 'local' ? '/automation/engine-local' : '/automation/engine-cloud')
            }
            style={{ flex: 1 }}
          />
          <Button
            label="Writing rules"
            variant="outline"
            size="sm"
            icon="shield-checkmark-outline"
            onPress={() => router.push('/automation/safety')}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Engine"
          hint="Choose between cloud APIs or private offline models"
          icon="hardware-chip-outline"
          iconTone={colors.primary}
        />
        <Card padding={0}>
          <ListItem
            title="Cloud AI (BYOK)"
            subtitle={
              engineMode !== 'local'
                ? `${activeCloudPreset?.shortLabel} · ${modelName || 'ready'}`
                : 'Gemini, OpenAI, Claude, or custom endpoint'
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
                ? 'On-device GGUF inference enabled'
                : 'Download a local model for offline use'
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
        <SectionHeader
          title="Behavior & memory"
          hint="Approval rules and learned categorization preferences"
          icon="bookmark-outline"
          iconTone={colors.income}
        />
        <Card padding={0}>
          <ListItem
            title="Safety & writing rules"
            subtitle={`${writePolicy === 'CONFIRM' ? 'Ask first' : 'Auto-run'} · ${
              writeMode === 'DRAFT' ? 'Save as Draft' : 'Post directly'
            }`}
            icon="shield-checkmark-outline"
            iconTone={colors.income}
            chevron
            divider
            onPress={() => router.push('/automation/safety')}
          />
          <ListItem
            title="Saved memories"
            subtitle={
              memoryCount === 0
                ? 'Default paying account & custom rules'
                : `${memoryCount} ${memoryCount === 1 ? 'rule' : 'rules'} active`
            }
            icon="bookmark-outline"
            iconTone={colors.primaryStrong}
            badge={memoryCount > 0 ? String(memoryCount) : undefined}
            badgeTone={colors.primaryStrong}
            chevron
            onPress={() => router.push('/automation/memories')}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Alert auto-capture"
          hint="Turn bank & UPI alerts into draft entries on Android"
          icon="notifications-outline"
          iconTone={colors.warning}
        />
        <Card padding={0}>
          <ListItem
            title="Monitored apps"
            subtitle={
              appCount === 0
                ? 'None selected yet'
                : `${appCount} ${appCount === 1 ? 'app' : 'apps'} · ${autoProcess ? 'Auto-draft on' : 'Queue only'}`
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
                ? `${keywordCount} active ${keywordCount === 1 ? 'keyword' : 'keywords'}`
                : 'Disabled · capture all alerts'
            }
            icon="funnel-outline"
            iconTone={colors.info}
            chevron
            divider
            onPress={() => router.push('/automation/keywords')}
          />
          <ListItem
            title="Captured alerts queue"
            subtitle="Review captured SMS & notification runs"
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
