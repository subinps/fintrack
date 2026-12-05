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
import { NotificationStore, type AppInfo } from '../../src/services/notificationStore';
import * as SecureStore from '../../src/lib/secureStore';
import { getGeminiApiKey, setGeminiApiKey } from '../../src/services/gemini';
import {
  cancelLocalModelDownload,
  deleteLocalModel,
  downloadLocalModel,
  getActiveLocalModelId,
  getAiParserMode,
  listLocalModels,
  setActiveLocalModelId,
  setAiParserMode,
  type DownloadProgress,
  type InstalledModelInfo,
} from '../../src/services/localAi';
import { formatBytes, type AiParserMode } from '../../src/services/localAiParser';
import { useTransactionAutomation } from '../../src/hooks/useTransactionAutomation';
import { useInstalledApps, type InstalledApp } from '../../src/hooks/useInstalledApps';
import { useAlert } from '../../src/context/AlertContext';

export default function AutomationSettingsScreen() {
  const { colors } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();
  const { hasPermission, requestPermission, isProcessing } = useTransactionAutomation();
  const [showSystemApps, setShowSystemApps] = useState(false);
  const { apps: installedApps, isLoading: isLoadingApps } = useInstalledApps(showSystemApps);

  const [whitelisted, setWhitelisted] = useState<AppInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [parserMode, setParserMode] = useState<AiParserMode>('gemini');
  const [activeModelId, setActiveModelId] = useState('qwen2.5-0.5b');
  const [localModels, setLocalModels] = useState<InstalledModelInfo[]>([]);
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);
  const [geminiKey, setGeminiKey] = useState('');
  const [keywords, setKeywords] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const refreshModels = useCallback(async () => {
    const [models, activeId] = await Promise.all([listLocalModels(), getActiveLocalModelId()]);
    setLocalModels(models);
    setActiveModelId(activeId);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [apps, key, savedKeywords, savedMode] = await Promise.all([
        NotificationStore.getWhitelistedApps(),
        getGeminiApiKey(),
        SecureStore.getItemAsync('notification_keywords'),
        getAiParserMode(),
      ]);
      setWhitelisted(apps);
      if (key) setGeminiKey(key);
      if (savedKeywords) setKeywords(savedKeywords);
      setParserMode(savedMode);
      await refreshModels();
    } catch (error) {
      snackbar.show({ message: 'Could not read the automation settings', tone: 'expense' });
    }
  }, [refreshModels, snackbar]);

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

  const handleModeChange = async (nextMode: AiParserMode) => {
    setParserMode(nextMode);
    await setAiParserMode(nextMode);
  };

  const startDownload = async (model: InstalledModelInfo) => {
    if (downloading) return;
    setDownloading({ modelId: model.id, writtenBytes: 0, totalBytes: model.sizeBytes, progress: 0 });
    try {
      const installed = await downloadLocalModel(model.id, (progress) => {
        setDownloading(progress);
      });
      await setAiParserMode('local');
      setParserMode('local');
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
    await setAiParserMode('local');
    setParserMode('local');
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
      await Promise.all([
        setAiParserMode(parserMode),
        setActiveLocalModelId(activeModelId),
        setGeminiApiKey(geminiKey.trim()),
        SecureStore.setItemAsync('notification_keywords', keywords),
      ]);
      snackbar.show({ message: 'Automation settings saved' });
    } catch (error) {
      snackbar.show({ message: 'Could not save the settings', tone: 'expense' });
    } finally {
      setIsSaving(false);
    }
  };

  const filteredApps = installedApps.filter(
    (app) =>
      app.appName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.packageName.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <Screen
      title="Automation"
      eyebrow="Notifications to ledger"
      right={
        <Button
          label="Save"
          variant="tonal"
          size="sm"
          icon="checkmark"
          loading={isSaving}
          onPress={() => void saveSettings()}
        />
      }
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="AI parser"
          hint={
            parserMode === 'local'
              ? 'Processes notification text offline using a downloaded GGUF model'
              : 'The Gemini key turns notification text into a transaction draft'
          }
        />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <SegmentedControl<AiParserMode>
            value={parserMode}
            onChange={(next) => void handleModeChange(next)}
            accessibilityLabel="AI parser mode"
            options={[
              { value: 'gemini', label: 'Gemini Cloud' },
              { value: 'local', label: 'Local AI (Offline)' },
            ]}
          />
          {parserMode === 'gemini' ? (
            <TextField
              label="Gemini API key"
              value={geminiKey}
              onChangeText={setGeminiKey}
              placeholder="Paste your key"
              secureTextEntry
              autoCapitalize="none"
              hint="Stored on this device only, never sent to FinTrack."
            />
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
