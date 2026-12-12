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
import { getAutoProcessNotificationsEnabled } from '../../src/services/aiParser';
import { loadNotificationFilterSettings } from '../../src/services/notificationFilter';

export default function AutomationSettingsHubScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const [engineMode, setEngineMode] = useState<AiEngineId>('gemini');
  const [modelName, setModelName] = useState('gemini-2.5-flash');
  const [visionModelName, setVisionModelName] = useState('gemini-2.5-flash');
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
      setVisionModelName(config.visionModel);
      setWritePolicy(prefs.writePolicy);
      setWriteMode(prefs.writeMode);
      setAutoProcess(autoEnabled);
      setAppCount(apps.length);
      setKeywordCount(filterSettings.keywords.length);
      setKeywordFilterEnabled(filterSettings.keywordFilterEnabled);
      setMemoryCount(memories.length);

      const preset = getCloudProviderPreset(config.provider);
      setEngineReady(
        preset.requiresApiKey ? Boolean(config.apiKey.trim()) : Boolean(config.baseUrl.trim()),
      );
    } catch {
      // Keep fallback summary state when local read fails
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void readCachedSummary();
    }, [readCachedSummary]),
  );

  useEffect(() => {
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

  const activePreset = getCloudProviderPreset(engineMode);

  return (
    <Screen
      title="AI & Alerts"
      eyebrow="Assistant & capture"
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      right={
        <Button
          label="Open chat"
          variant="tonal"
          size="sm"
          icon="chatbubble-ellipses-outline"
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
              name="chatbubble-ellipses-outline"
              size={22}
              color={engineReady ? colors.income : colors.warning}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {activePreset.shortLabel}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {engineReady
                ? `Text: ${modelName || activePreset.defaultModel} · Image: ${visionModelName || activePreset.defaultVisionModel}`
                : 'Add an API key to activate'}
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

        {!engineReady ? (
          <Button
            label="Add API key"
            variant="filled"
            size="sm"
            icon="key-outline"
            onPress={() => router.push('/automation/engine-cloud')}
          />
        ) : null}
      </Card>

      <View style={{ gap: space.xs }}>
        <SectionHeader
          title="AI Assistant"
          icon="chatbubble-ellipses-outline"
          iconTone={colors.primary}
        />
        <Card padding={0}>
          <ListItem
            title="Provider & models"
            subtitle={
              engineReady
                ? `${activePreset.shortLabel} · ${modelName || activePreset.defaultModel} / ${visionModelName || activePreset.defaultVisionModel}`
                : `${activePreset.shortLabel} · Key needed`
            }
            icon="key-outline"
            iconTone={engineReady ? colors.income : colors.primary}
            chevron
            divider
            onPress={() => router.push('/automation/engine-cloud')}
          />
          <ListItem
            title="Approval & writing"
            subtitle={`${writePolicy === 'CONFIRM' ? 'Ask before saving' : 'Auto-save'} · ${
              writeMode === 'DRAFT' ? 'Drafts first' : 'Direct ledger'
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
                ? 'Default account & custom rules'
                : `${memoryCount} ${memoryCount === 1 ? 'rule' : 'rules'} saved`
            }
            icon="bulb-outline"
            iconTone={colors.primaryStrong}
            chevron
            onPress={() => router.push('/automation/memories')}
          />
        </Card>
      </View>

      <View style={{ gap: space.xs }}>
        <SectionHeader
          title="Alert Auto-Capture"
          icon="notifications-outline"
          iconTone={colors.warning}
        />
        <Card padding={0}>
          <ListItem
            title="Monitored apps"
            subtitle={
              appCount === 0
                ? 'Choose bank & UPI apps'
                : `${appCount} ${appCount === 1 ? 'app' : 'apps'} · ${
                    autoProcess ? 'Auto-drafting' : 'Manual queue'
                  }`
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
                : 'Off · capturing all alerts'
            }
            icon="funnel-outline"
            iconTone={colors.info}
            chevron
            divider
            onPress={() => router.push('/automation/keywords')}
          />
          <ListItem
            title="Captured queue"
            subtitle="Review detected payment alerts"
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
