import React, { useState } from 'react';
import { Platform, Switch, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  NeedsServer,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  describeTrigger,
  useArchiveAutomation,
  useAutomationDetail,
  useRestoreVersion,
  useRunAutomation,
  useUpdateAutomation,
  type AutomationRun,
} from '../../src/hooks/useAutomations';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { relativeDay } from '../../src/lib/format';
import { AutomationEditorSheet } from '../../src/features/automations/AutomationEditorSheet';

export default function AutomationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const automationId = typeof id === 'string' ? id : null;
  const router = useRouter();
  const { colors, fonts } = useTheme();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
  const online = !isLocalMode;

  const detail = useAutomationDetail(automationId, online);
  const updateAutomation = useUpdateAutomation();
  const runAutomation = useRunAutomation();
  const restoreVersion = useRestoreVersion();
  const archiveAutomation = useArchiveAutomation();

  const [editorOpen, setEditorOpen] = useState(false);
  const [lastDryRun, setLastDryRun] = useState<AutomationRun | null>(null);

  if (isLocalMode) {
    return (
      <Screen title="Automation" eyebrow="FinScript">
        <NeedsServer
          feature="FinScript automations"
          title="Automation rules live on the server"
          body="Sign in to a server account to inspect, trigger, or restore FinScript automations."
          actionLabel="Back"
          actionIcon="arrow-back"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  const item = detail.data?.automation;
  const versions = detail.data?.versions ?? [];
  const runs = detail.data?.runs ?? [];

  const toggleActive = (next: boolean) => {
    if (!item) return;
    updateAutomation.mutate(
      { id: item.id, isActive: next },
      {
        onSuccess: () =>
          snackbar.show({
            message: next ? `${item.name} is now live` : `${item.name} paused`,
            tone: next ? 'income' : 'default',
          }),
        onError: () => snackbar.show({ message: 'Could not update status', tone: 'expense' }),
      },
    );
  };

  const trigger = (dryRun: boolean) => {
    if (!item) return;
    runAutomation.mutate(
      { id: item.id, dryRun },
      {
        onSuccess: (run) => {
          if (dryRun) setLastDryRun(run);
          if (run.status === 'FAILED') {
            snackbar.show({ message: run.error ?? 'Run failed', tone: 'expense' });
          } else {
            snackbar.show({
              message: dryRun
                ? `Dry run finished (${run.logs.length} logs)`
                : `Ran cleanly (${run.transactionIds.length} posted)`,
              tone: 'income',
            });
          }
        },
        onError: (err: unknown) => {
          const message =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
            'Could not run automation';
          snackbar.show({ message, tone: 'expense' });
        },
      },
    );
  };

  const confirmRestore = (versionId: string, versionNumber: number) => {
    if (!item) return;
    showAlert('Restore version', `Revert script & variables back to v${versionNumber}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        onPress: () => {
          restoreVersion.mutate(
            { id: item.id, versionId },
            {
              onSuccess: () => snackbar.show({ message: `Restored v${versionNumber}`, tone: 'income' }),
              onError: () => snackbar.show({ message: 'Could not restore version', tone: 'expense' }),
            },
          );
        },
      },
    ]);
  };

  const confirmArchive = () => {
    if (!item) return;
    showAlert('Archive automation', `${item.name} will stop running immediately and move out of your list.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        style: 'destructive',
        onPress: () => {
          archiveAutomation.mutate(item.id, {
            onSuccess: () => {
              snackbar.show({ message: `${item.name} archived` });
              router.back();
            },
            onError: () => snackbar.show({ message: 'Could not archive automation', tone: 'expense' }),
          });
        },
      },
    ]);
  };

  return (
    <Screen
      title={item?.name ?? 'Automation'}
      eyebrow={item ? describeTrigger(item.triggerType, item.triggerConfig) : 'FinScript'}
      refreshing={detail.isRefetching}
      onRefresh={() => void detail.refetch()}
      right={item ? <Button label="Edit" variant="tonal" size="sm" icon="create-outline" onPress={() => setEditorOpen(true)} /> : undefined}
    >
      {detail.isLoading ? (
        <SkeletonList rows={4} />
      ) : !item ? (
        <EmptyState
          icon="alert-circle-outline"
          title="Automation not found"
          body="It may have been archived."
          actionLabel="Back to automations"
          onAction={() => router.back()}
        />
      ) : (
        <>
          <Card padding={space.lg} style={{ gap: space.md }}>
            {item.description ? <Text variant="body" tone="muted">{item.description}</Text> : null}

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Text variant="label">{item.isActive ? 'Live' : 'Paused draft'}</Text>
                <Text variant="caption" tone="muted">
                  {describeTrigger(item.triggerType, item.triggerConfig)} · {Object.keys(item.variables ?? {}).length} vars · {item.secretKeys.length} secrets
                </Text>
              </View>
              <Switch
                value={item.isActive}
                onValueChange={toggleActive}
                disabled={updateAutomation.isPending}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            </View>

            {item.failCount > 0 ? (
              <Text variant="caption" tone="expense">
                {item.failCount} consecutive failure{item.failCount === 1 ? '' : 's'} — check recent logs below.
              </Text>
            ) : null}

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button
                label="Dry run"
                variant="outline"
                size="sm"
                icon="flask-outline"
                loading={runAutomation.isPending}
                onPress={() => trigger(true)}
              />
              <Button
                label="Run now"
                variant="tonal"
                size="sm"
                icon="play-outline"
                loading={runAutomation.isPending}
                onPress={() => trigger(false)}
              />
              <Button
                label="Archive"
                variant="ghost"
                size="sm"
                icon="trash-outline"
                accent={colors.expense}
                loading={archiveAutomation.isPending}
                onPress={confirmArchive}
              />
            </View>
          </Card>

          {lastDryRun ? (
            <Card padding={space.md} style={{ gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                LATEST DRY RUN ({lastDryRun.durationMs} ms)
              </Text>
              {lastDryRun.error ? (
                <Text variant="caption" tone="expense">
                  {lastDryRun.error}
                </Text>
              ) : null}
              {lastDryRun.logs.map((line, idx) => (
                <Text key={idx} variant="caption">
                  {line}
                </Text>
              ))}
              {lastDryRun.planned && lastDryRun.planned.length > 0 ? (
                <Text variant="caption" tone="income">
                  Would post {lastDryRun.planned.length} transaction(s)
                </Text>
              ) : null}
            </Card>
          ) : null}

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Script" />
            <Card padding={space.md}>
              <Text
                variant="caption"
                selectable
                style={{
                  fontFamily: fonts.mono ?? (Platform.OS === 'ios' ? 'Menlo' : 'monospace'),
                  lineHeight: 18,
                }}
              >
                {item.script}
              </Text>
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Recent runs" hint="Logs & status from server executions" />
            {runs.length === 0 ? (
              <Card>
                <Text variant="caption" tone="muted">
                  No runs recorded yet. Try Dry run above to inspect output.
                </Text>
              </Card>
            ) : (
              <Card padding={0}>
                {runs.map((run, index) => {
                  const statusTone =
                    run.status === 'OK' || run.status === 'DRY_RUN'
                      ? colors.income
                      : run.status === 'FAILED'
                        ? colors.expense
                        : colors.mutedForeground;
                  return (
                    <ListItem
                      key={run.id}
                      title={`${run.status}${run.isDryRun ? ' (Dry run)' : ''} · ${run.trigger}`}
                      subtitle={run.error ?? (run.logs[0] || `${run.transactionIds.length} transaction(s) posted`)}
                      meta={`${relativeDay(run.createdAt)} · ${run.durationMs} ms`}
                      icon={run.status === 'FAILED' ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                      iconTone={statusTone}
                      divider={index < runs.length - 1}
                      onPress={() => {
                        if (run.logs.length > 0 || run.error) {
                          showAlert(
                            `${run.status} (${run.trigger})`,
                            [...(run.error ? [`Error: ${run.error}`] : []), ...run.logs].join('\n') || 'No output logs',
                            [{ text: 'Close' }],
                          );
                        }
                      }}
                    />
                  );
                })}
              </Card>
            )}
          </View>

          {versions.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Version history" hint="Tap restore to roll back a script edit" />
              <Card padding={0}>
                {versions.map((ver, index) => (
                  <ListItem
                    key={ver.id}
                    title={`Version ${ver.version}`}
                    subtitle={`${ver.createdBy === 'RESTORE' ? 'Restored' : 'Saved'} ${relativeDay(ver.createdAt)}`}
                    icon="git-commit-outline"
                    iconTone={colors.mutedForeground}
                    trailing={
                      <Button
                        label="Restore"
                        variant="ghost"
                        size="sm"
                        loading={restoreVersion.isPending}
                        onPress={() => confirmRestore(ver.id, ver.version)}
                      />
                    }
                    divider={index < versions.length - 1}
                  />
                ))}
              </Card>
            </View>
          ) : null}

          <AutomationEditorSheet
            visible={editorOpen}
            onClose={() => setEditorOpen(false)}
            editing={item}
          />
        </>
      )}
    </Screen>
  );
}
