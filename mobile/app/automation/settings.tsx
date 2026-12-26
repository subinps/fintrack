import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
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
import { getShareHistory } from '../../src/services/shareIntent';

export default function AutomationSettingsHubScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const [engineMode, setEngineMode] = useState<AiEngineId>('gemini');
  const [modelName, setModelName] = useState(() => getCloudProviderPreset('gemini').defaultModel);
  const [visionModelName, setVisionModelName] = useState(
    () => getCloudProviderPreset('gemini').defaultVisionModel,
  );
  const [engineReady, setEngineReady] = useState(false);
  const [writePolicy, setWritePolicy] = useState<AiWritePolicy>('CONFIRM');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('DRAFT');
  const [autoProcess, setAutoProcess] = useState(true);
  const [appCount, setAppCount] = useState(0);
  const [keywordCount, setKeywordCount] = useState(0);
  const [ignoredKeywordCount, setIgnoredKeywordCount] = useState(0);
  const [keywordFilterEnabled, setKeywordFilterEnabled] = useState(true);
  const [memoryCount, setMemoryCount] = useState(0);
  const [shareCount, setShareCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const readCachedSummary = useCallback(async () => {
    try {
      const [config, prefs, autoEnabled, apps, filterSettings, memories, shareLogs] = await Promise.all([
        getActiveAiConfig(),
        getAiAgentPreferences(),
        getAutoProcessNotificationsEnabled(),
        NotificationStore.getWhitelistedApps(),
        loadNotificationFilterSettings(),
        getAiMemories(),
        getShareHistory(),
      ]);

      setEngineMode(config.provider);
      setModelName(config.model);
      setVisionModelName(config.visionModel);
      setWritePolicy(prefs.writePolicy);
      setWriteMode(prefs.writeMode);
      setAutoProcess(autoEnabled);
      setAppCount(apps.length);
      setKeywordCount(filterSettings.keywords.length);
      setIgnoredKeywordCount(filterSettings.ignoredKeywords.length);
      setKeywordFilterEnabled(filterSettings.keywordFilterEnabled);
      setMemoryCount(memories.length);
      setShareCount(shareLogs.length);

      const preset = getCloudProviderPreset(config.provider);
      setEngineReady(
        preset.requiresApiKey ? Boolean(config.apiKey.trim() || config.hasServerKey) : Boolean(config.baseUrl.trim()),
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
      info="automationParser"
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
      {!engineReady ? (
        <Card padding={space.md} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Ionicons name="key-outline" size={18} color={colors.warning} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="label">Optional: add a free AI key to scan receipts</Text>
              <Text variant="caption" tone="muted">
                Manual entry works free without setup · Selected: {activePreset.shortLabel}
              </Text>
            </View>
            <Button
              label="Set up"
              variant="filled"
              size="sm"
              onPress={() => router.push('/automation/engine-cloud')}
            />
          </View>
        </Card>
      ) : null}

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
              writeMode === 'DRAFT' ? 'Drafts first' : 'Save without asking'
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
            divider
            onPress={() => router.push('/automation/memories')}
          />
          <ListItem
            title="Share-to-fynd history"
            subtitle={
              shareCount === 0
                ? 'Track shared receipts & messages'
                : `${shareCount} ${shareCount === 1 ? 'shared item' : 'shared items'} logged`
            }
            icon="share-social-outline"
            iconTone={colors.primary}
            chevron
            onPress={() => router.push('/automation/share-history')}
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
                ? `${keywordCount} match words · skips promos & OTPs`
                : `Match filter off · skips promos & OTPs`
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
