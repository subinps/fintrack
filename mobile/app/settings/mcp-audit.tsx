import React from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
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
        title="MCP Tool Audit"
        eyebrow="AI access log"
        subtitle="Control database logging and review recent MCP tool calls"
      >
        <NeedsServer
          feature="MCP Tool Audit"
          title="MCP audit logs live on your server"
          body="In offline mode your ledger stays on this device, so external AI clients cannot connect via MCP and there are no server MCP logs to audit."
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
      title="MCP Tool Audit"
      eyebrow="AI access log"
      subtitle="Control database logging and review recent MCP tool calls"
      refreshing={audit.isRefetching}
      onRefresh={() => void audit.refetch()}
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Logging control" hint="Pause logging to save database space" />
        <Card padding={space.md} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Text variant="body">Log MCP tool calls</Text>
              <Text variant="caption" tone="muted">
                {auditEnabled
                  ? `${auditCount} log${auditCount === 1 ? '' : 's'} stored in DB`
                  : `Paused · ${auditCount} stored in DB`}
              </Text>
            </View>
            <Switch
              value={auditEnabled}
              onValueChange={toggleLogging}
              disabled={settings.isLoading || updateSettings.isPending}
              trackColor={{ false: colors.surfaceStrong, true: colors.primary }}
            />
          </View>
          <Button
            label={auditCount > 0 ? `Clear all logs (${auditCount})` : 'Clear all logs'}
            variant="outline"
            size="sm"
            icon="trash-outline"
            accent={colors.expense}
            disabled={auditCount === 0 || clearAudit.isPending}
            onPress={confirmClearLogs}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Recent tool calls" />
        {audit.isError ? (
          <ErrorState message="Could not load MCP logs." onRetry={() => void audit.refetch()} />
        ) : audit.isLoading ? (
          <SkeletonList rows={5} />
        ) : (audit.data ?? []).length === 0 ? (
          <Card>
            <EmptyState
              icon="terminal-outline"
              title="No MCP calls logged"
              body={auditEnabled ? 'Tool calls from connected MCP clients appear here.' : 'Logging is paused - new calls are not saved.'}
            />
          </Card>
        ) : (
          <Card padding={0}>
            {(audit.data ?? []).map((entry, index) => (
              <ListItem
                key={entry.id}
                title={entry.tool}
                subtitle={entry.summary ?? entry.error ?? '-'}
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
