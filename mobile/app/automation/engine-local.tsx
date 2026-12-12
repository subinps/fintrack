import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { getActiveAiEngine, setActiveAiEngine } from '../../src/services/aiProviders';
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
import { formatBytes } from '../../src/services/localAiParser';
import { useAlert } from '../../src/context/AlertContext';

export default function LocalEngineSettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();

  const [isLocalActive, setIsLocalActive] = useState(false);
  const [activeModelId, setActiveModelId] = useState('qwen2.5-0.5b');
  const [models, setModels] = useState<InstalledModelInfo[]>([]);
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);

  const runtime = useMemo(() => getLocalAiRuntimeStatus(), []);

  const refresh = useCallback(async () => {
    const [mode, list, activeId] = await Promise.all([
      getActiveAiEngine(),
      listLocalModels(),
      getActiveLocalModelId(),
    ]);
    setIsLocalActive(mode === 'local');
    setModels(list);
    setActiveModelId(activeId);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const activateLocal = async () => {
    await setActiveAiEngine('local');
    setIsLocalActive(true);
    snackbar.show({ message: 'Switched to Offline Local AI', tone: 'income' });
  };

  const startDownload = async (model: InstalledModelInfo) => {
    if (downloading) return;
    setDownloading({ modelId: model.id, writtenBytes: 0, totalBytes: model.sizeBytes, progress: 0 });
    try {
      const installed = await downloadLocalModel(model.id, setDownloading);
      await setActiveAiEngine('local');
      setIsLocalActive(true);
      setActiveModelId(installed.id);
      await refresh();
      snackbar.show({ message: `${model.name} ready offline`, tone: 'income' });
    } catch (error) {
      const msg = error instanceof Error && error.message ? error.message : 'Model download failed';
      if (!msg.toLowerCase().includes('cancel')) {
        snackbar.show({ message: msg, tone: 'expense' });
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
    setIsLocalActive(true);
    setActiveModelId(modelId);
    snackbar.show({ message: 'Active offline model updated', tone: 'income' });
  };

  const confirmDelete = (model: InstalledModelInfo) => {
    showAlert(
      'Delete offline model',
      `Remove ${model.name} (${formatBytes(model.installedBytes)}) from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteLocalModel(model.id);
            await refresh();
            snackbar.show({ message: `${model.name} deleted` });
          },
        },
      ],
    );
  };

  const hasInstalledModel = models.some((m) => m.installed);

  return (
    <Screen
      title="Offline Local AI"
      eyebrow="On-device GGUF"
      subtitle="Private local inference with zero internet dependency"
    >
      <Card padding={0}>
        <ListItem
          title={isLocalActive ? 'Offline Local AI is active' : 'Cloud API is currently active'}
          subtitle={
            isLocalActive
              ? 'Models run directly on your device'
              : hasInstalledModel
                ? 'Switch to run downloaded local models'
                : 'Download a model below to run AI offline'
          }
          icon="phone-portrait-outline"
          iconTone={isLocalActive ? colors.income : colors.mutedForeground}
          trailing={
            isLocalActive ? (
              <Chip label="Active" compact selected tone={colors.income} toneText={colors.surface} />
            ) : hasInstalledModel ? (
              <Button label="Use Offline" size="sm" variant="tonal" onPress={() => void activateLocal()} />
            ) : undefined
          }
        />
      </Card>

      {!runtime.available ? (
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
                {runtime.reason}
              </Text>
            </View>
          </View>
          <Button
            label="Configure Cloud API instead"
            variant="tonal"
            size="sm"
            icon="cloud-outline"
            onPress={() => router.replace('/automation/engine-cloud')}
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

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Available models"
          hint="Download once over Wi-Fi; runs 100% locally"
        />
        {models.map((model) => {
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
                    <View style={{ width: `${percent}%`, height: '100%', backgroundColor: colors.primary }} />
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
                        <Button label="Use model" variant="tonal" size="sm" onPress={() => void selectModel(model.id)} />
                      ) : null}
                      <Button label="Delete" variant="ghost" size="sm" onPress={() => confirmDelete(model)} />
                    </View>
                  ) : (
                    <Button
                      label="Download"
                      variant="tonal"
                      size="sm"
                      icon="cloud-download-outline"
                      disabled={Boolean(downloading) || !runtime.available}
                      onPress={() => void startDownload(model)}
                    />
                  )}
                </View>
              )}
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}
