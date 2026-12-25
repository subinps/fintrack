import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { AutomationHistoryService, type AutomationLog } from '../../src/services/automationHistory';
import { useAlert } from '../../src/context/AlertContext';

const TONE: Record<string, 'income' | 'expense' | 'muted'> = {
  SUCCESS: 'income',
  FAILED: 'expense',
  IGNORED: 'muted',
  PROCESSING: 'muted',
};

export default function AutomationHistoryScreen() {
  const { colors } = useTheme();
  const { showAlert } = useAlert();
  const [logs, setLogs] = useState<AutomationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setLogs(await AutomationHistoryService.getLogs());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const clear = () => {
    showAlert('Clear history', 'Every automation log on this device is deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await AutomationHistoryService.clearLogs();
          await load();
        },
      },
    ]);
  };

  const dot = (status: string) => (TONE[status] === 'expense' ? colors.expense : TONE[status] === 'income' ? colors.income : colors.mutedForeground);

  return (
    <Screen
      title="Automation log"
      eyebrow="What the rules did"
      info="automations"
      refreshing={refreshing}
      onRefresh={onRefresh}
      right={logs.length > 0 ? <Button label="Clear" variant="ghost" size="sm" icon="trash-outline" onPress={clear} /> : undefined}
    >
      {loading ? (
        <SkeletonList rows={4} />
      ) : logs.length === 0 ? (
        <EmptyState
          icon="flash-outline"
          title="No automation runs yet"
          body="When a notification is processed by your rules, the result is logged here with what it changed."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Recent runs" hint={`${logs.length} entries on this device`} />
          <Card padding={0}>
            {logs.map((log, index) => (
              <ListItem
                key={log.id}
                title={log.result}
                subtitle={`${log.notificationText}`}
                icon="flash-outline"
                iconTone={dot(log.status)}
                meta={new Date(log.timestamp).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                trailing={<Chip label={log.status} />}
                divider={index < logs.length - 1}
              />
            ))}
          </Card>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Tap Clear to wipe the local log; your rules are not affected.
          </Text>
        </View>
      )}
    </Screen>
  );
}
