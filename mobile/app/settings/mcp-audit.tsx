import React from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Card,
  EmptyState,
  ErrorState,
  ListItem,
  NeedsServer,
  Screen,
  SectionHeader,
  SkeletonList,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  useClearMcpAudit,
  useMcpAudit,
  useMcpSettings,
  useUpdateMcpSettings,
} from '../../src/hooks/useMcp';
import { useAlert } from '../../src/context/AlertContext';
import { useAuth } from '../../src/context/AuthContext';

export default function McpAuditScreen() {
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();

  const audit = useMcpAudit(30, !isLocalMode);
  const settings = useMcpSettings(!isLocalMode);
  const updateSettings = useUpdateMcpSettings();
  const clearAudit = useClearMcpAudit();

  if (isLocalMode) {
    return (
      <Screen
        title="AI app activity log"
        eyebrow="Connector access log"
        subtitle="Control logging and review recent external AI requests (MCP)"
      >
        <NeedsServer
          feature="AI connector log"
          title="AI connector logs live on your server"
          body="In offline mode your data stays on this device, so external AI clients cannot connect and there are no remote request logs."
          offlineNotes={[
            'On-device AI and local transactions work normally without a server',
            'Connect to a fynd.money server in Settings if you want remote MCP access and logs',
          ]}
          actionLabel="Open server settings"
          onAction={() => router.push('/settings/account')}
        />
      </Screen>
    );
  }

  const auditEnabled = settings.data?.auditEnabled ?? true;
  const auditCount = settings.data?.auditCount ?? audit.data?.length ?? 0;

  const toggleLogging = (next: boolean) => {
    updateSettings.mutate(
      { auditEnabled: next },
      {
        onSuccess: () =>
          snackbar.show({
            message: next ? 'MCP logging enabled' : 'MCP logging disabled',
            tone: 'income',
          }),
        onError: () => snackbar.show({ message: 'Could not update logging setting', tone: 'expense' }),
      },
    );
  };

  const confirmClearLogs = () => {
    showAlert('Clear MCP logs', `Delete all ${auditCount} stored MCP activity log${auditCount === 1 ? '' : 's'} from your database?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear logs',
        style: 'destructive',
        onPress: () => {
          clearAudit.mutate(undefined, {
            onSuccess: (res) =>
              snackbar.show({
                message: `Cleared ${res.deletedCount} log${res.deletedCount === 1 ? '' : 's'}`,
                tone: 'income',
              }),
            onError: () => snackbar.show({ message: 'Could not clear MCP logs', tone: 'expense' }),
          });
        },
      },
    ]);
  };

  return (
    <Screen
      title="AI app activity log"
      info="connectAi"
      refreshing={audit.isRefetching}
      onRefresh={() => void audit.refetch()}
    >
      <View style={{ gap: space.xs }}>
        <SectionHeader title="Logging" />
        <Card padding={0}>
          <ListItem
            title="Log tool calls"
            subtitle={auditEnabled ? `${auditCount} saved` : `Paused · ${auditCount} saved`}
            icon="pulse-outline"
            iconTone={auditEnabled ? colors.primary : colors.mutedForeground}
            trailing={
              <Switch
                accessibilityLabel="Log AI tool calls"
                value={auditEnabled}
                onValueChange={toggleLogging}
                disabled={settings.isLoading || updateSettings.isPending}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
            divider={auditCount > 0}
          />
          {auditCount > 0 ? (
            <ListItem
              title={`Clear logs (${auditCount})`}
              icon="trash-outline"
              iconTone={colors.expense}
              dimmed={clearAudit.isPending}
              onPress={clearAudit.isPending ? undefined : confirmClearLogs}
            />
          ) : null}
        </Card>
      </View>

      <View style={{ gap: space.xs }}>
        <SectionHeader title="Recent calls" />
        {audit.isError ? (
          <ErrorState message="Could not load MCP logs." onRetry={() => void audit.refetch()} />
        ) : audit.isLoading ? (
          <SkeletonList rows={5} />
        ) : (audit.data ?? []).length === 0 ? (
          <EmptyState
            icon="terminal-outline"
            title="No calls logged"
            body={auditEnabled ? 'Calls from MCP clients appear here.' : 'Logging is paused.'}
          />
        ) : (
          <Card padding={0}>
            {(audit.data ?? []).map((entry, index) => (
              <ListItem
                key={entry.id}
                title={entry.tool}
                subtitle={entry.summary ?? entry.error ?? undefined}
                meta={`${new Date(entry.createdAt).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })} · ${entry.durationMs ?? 0} ms`}
                icon={entry.status === 'OK' ? 'checkmark-circle-outline' : entry.status === 'DENIED' ? 'lock-closed-outline' : 'alert-circle-outline'}
                iconTone={entry.status === 'OK' ? colors.income : entry.status === 'DENIED' ? colors.mutedForeground : colors.expense}
                divider={index < (audit.data ?? []).length - 1}
              />
            ))}
          </Card>
        )}
      </View>
    </Screen>
  );
}
