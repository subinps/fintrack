import React, { useMemo, useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  ListItem,
  ProgressBar,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  describeTrigger,
  useAutomations,
  useAutomationTemplates,
  useKillSwitch,
  type Automation,
  type AutomationTemplate,
} from '../../src/hooks/useAutomations';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import api from '../../src/lib/api';
import { relativeDay } from '../../src/lib/format';
import { AutomationEditorSheet } from '../../src/features/automations/AutomationEditorSheet';

type Filter = 'ALL' | 'LIVE' | 'DRAFTS' | 'FAILING';

export default function AutomationsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();

  const list = useAutomations(true);
  const templates = useAutomationTemplates(true);
  const killSwitch = useKillSwitch();

  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<AutomationTemplate | null>(null);
  const [sweeping, setSweeping] = useState(false);

  const automations = list.data?.automations ?? [];
  const paused = list.data?.paused ?? false;

  const counts = useMemo(
    () => ({
      ALL: automations.length,
      LIVE: automations.filter((item) => item.isActive).length,
      DRAFTS: automations.filter((item) => !item.isActive).length,
      FAILING: automations.filter((item) => item.failCount > 0 || item.lastRunStatus === 'FAILED').length,
    }),
    [automations],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return automations.filter((item) => {
      if (filter === 'LIVE' && !item.isActive) return false;
      if (filter === 'DRAFTS' && item.isActive) return false;
      if (filter === 'FAILING' && item.failCount === 0 && item.lastRunStatus !== 'FAILED') return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q) ||
        item.script.toLowerCase().includes(q) ||
        describeTrigger(item.triggerType, item.triggerConfig).toLowerCase().includes(q)
      );
    });
  }, [automations, filter, search]);

  const guide = useMemo(() => {
    const hasOne = automations.length > 0;
    const hasRun = automations.some((item) => Boolean(item.lastRunAt));
    const hasLive = automations.some((item) => item.isActive);
    const doneCount = [hasOne, hasRun, hasLive].filter(Boolean).length;
    return { hasOne, hasRun, hasLive, doneCount };
  }, [automations]);

  const toggleKillSwitch = (nextPaused: boolean) => {
    killSwitch.mutate(nextPaused, {
      onSuccess: () =>
        snackbar.show({
          message: nextPaused
            ? isLocalMode
              ? 'All local automations paused'
              : 'All server automations paused'
            : isLocalMode
              ? 'Local automations resumed'
              : 'Server automations resumed',
          tone: nextPaused ? 'expense' : 'income',
        }),
      onError: () => snackbar.show({ message: 'Could not update global automation switch', tone: 'expense' }),
    });
  };

  const invalidateLedger = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
  };

  const runDueSchedules = async () => {
    setSweeping(true);
    try {
      const res = (await api.post('/automations/sweep')).data.data as { checked: number; ran: number; failed: number };
      await list.refetch();
      snackbar.show({
        message:
          res.ran > 0
            ? `Ran ${res.ran} due schedule${res.ran === 1 ? '' : 's'}${res.failed ? ` (${res.failed} failed)` : ''}`
            : `Checked ${res.checked} schedule${res.checked === 1 ? '' : 's'} - none due`,
        tone: res.failed ? 'expense' : 'income',
      });
    } catch {
      snackbar.show({ message: 'Could not run due schedules', tone: 'expense' });
    } finally {
      invalidateLedger();
      setSweeping(false);
    }
  };

  const openBlank = () => {
    setSelectedTemplate(null);
    setEditorOpen(true);
  };

  const openTemplate = (tpl: AutomationTemplate) => {
    setSelectedTemplate(tpl);
    setEditorOpen(true);
  };

  return (
    <Screen
      title="Smart rules"
      eyebrow={isLocalMode ? 'On-device rules (FinScript)' : 'Server rules (FinScript)'}
      info="automations"
      refreshing={list.isRefetching}
      onRefresh={() => void list.refetch()}
      right={<Button label="New" variant="tonal" size="sm" icon="add" onPress={openBlank} />}
    >
      <Card padding={space.md} style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Text variant="label">
              {paused ? 'Global kill switch is ON' : isLocalMode ? 'On-device engine active' : 'Server engine active'}
            </Text>
            <Text variant="caption" tone="muted">
              {paused
                ? 'All schedules and ledger-event rules are paused until switched back on.'
                : isLocalMode
                  ? 'Event and manual rules run locally inside the sandbox. Schedules catch up when checked or opened; inbound webhooks need a server.'
                  : 'Runs on schedules, webhooks and transaction events (including shared group splits).'}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Enable automation engine"
            value={!paused}
            onValueChange={(enabled) => toggleKillSwitch(!enabled)}
            disabled={list.isLoading || killSwitch.isPending}
            trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
            thumbColor={colors.onPrimary}
          />
        </View>
        {isLocalMode ? (
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button
              label="Check due schedules"
              variant="outline"
              size="sm"
              icon="time-outline"
              loading={sweeping}
              disabled={paused}
              onPress={() => void runDueSchedules()}
            />
          </View>
        ) : null}
      </Card>

      {guide.doneCount < 3 ? (
        <Card padding={space.lg} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text variant="title">Getting started</Text>
            <Text variant="caption" tone="muted">
              {guide.doneCount}/3 ready
            </Text>
          </View>
          <ProgressBar value={guide.doneCount / 3} tone={colors.primary} />
          <Text variant="caption" tone="muted">
            {guide.hasOne ? 'Done' : 'Step 1'}: Create a script · {guide.hasRun ? 'Done' : 'Step 2'}: Dry-run or trigger it ·{' '}
            {guide.hasLive ? 'Done' : 'Step 3'}: Switch one live
          </Text>
        </Card>
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Your automations" hint="Tap one for logs, runs & version history" />
        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, trigger, or FinScript…"
          icon="search-outline"
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xl }}
        >
          {(
            [
              { id: 'ALL', label: `All (${counts.ALL})` },
              { id: 'LIVE', label: `Live (${counts.LIVE})` },
              { id: 'DRAFTS', label: `Drafts (${counts.DRAFTS})` },
              { id: 'FAILING', label: `Attention (${counts.FAILING})` },
            ] as const
          ).map((entry) => (
            <Chip
              key={entry.id}
              label={entry.label}
              compact
              selected={filter === entry.id}
              onPress={() => setFilter(entry.id)}
            />
          ))}
        </ScrollView>

        {list.isError ? (
          <ErrorState message="Could not load automations." onRetry={() => void list.refetch()} />
        ) : list.isLoading ? (
          <SkeletonList rows={3} />
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              compact
              icon="code-slash-outline"
              title={automations.length === 0 ? 'No automations yet' : 'No matching automations'}
              body={
                automations.length === 0
                  ? 'Start from a template below (including event round-ups) or write your own FinScript.'
                  : 'Clear your filter or search query to see other scripts.'
              }
              actionLabel={automations.length === 0 ? 'Create script' : undefined}
              onAction={automations.length === 0 ? openBlank : undefined}
            />
          </Card>
        ) : (
          <Card padding={0}>
            {filtered.map((item: Automation, index: number) => {
              const failing = item.failCount > 0 || item.lastRunStatus === 'FAILED';
              const statusLabel = failing ? 'Error' : item.isActive ? 'Live' : 'Draft';
              const tone = failing ? colors.expense : item.isActive ? colors.income : colors.mutedForeground;
              return (
                <ListItem
                  key={item.id}
                  title={item.name}
                  subtitle={`${describeTrigger(item.triggerType, item.triggerConfig)}${
                    item.lastRunAt ? ` · ran ${relativeDay(item.lastRunAt)}` : ' · never run'
                  }`}
                  icon={
                    item.triggerType === 'EVENT'
                      ? 'flash-outline'
                      : item.triggerType === 'SCHEDULE'
                        ? 'time-outline'
                        : item.triggerType === 'WEBHOOK'
                          ? 'link-outline'
                          : 'play-outline'
                  }
                  iconTone={tone}
                  trailing={<Chip label={statusLabel} compact selected={failing || item.isActive} tone={tone} />}
                  chevron
                  divider={index < filtered.length - 1}
                  onPress={() => router.push(`/automations/${item.id}`)}
                />
              );
            })}
          </Card>
        )}
      </View>

      {(templates.data ?? []).length > 0 ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Templates" hint="Tap any template to customise & rehearse" />
          <Card padding={0}>
            {(templates.data ?? []).map((tpl, index, arr) => (
              <ListItem
                key={tpl.id}
                title={tpl.name}
                subtitle={`${describeTrigger(tpl.triggerType, tpl.triggerConfig)} · ${tpl.description}`}
                icon={tpl.triggerType === 'EVENT' ? 'flash-outline' : 'sparkles-outline'}
                iconTone={colors.primary}
                chevron
                divider={index < arr.length - 1}
                onPress={() => openTemplate(tpl)}
              />
            ))}
          </Card>
        </View>
      ) : null}

      <AutomationEditorSheet
        visible={editorOpen}
        onClose={() => setEditorOpen(false)}
        template={selectedTemplate}
        onSaved={(info) => {
          if (info.webhookSecret) {
            showAlert(
              'Save your webhook key',
              `Copy this key now - it will not be shown again:\n\n${info.webhookSecret}`,
              [{ text: 'OK' }],
            );
          }
        }}
      />
    </Screen>
  );
}
