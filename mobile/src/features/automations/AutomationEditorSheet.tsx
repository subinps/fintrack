import React, { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, Switch, TextInput, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  Money,
  MultiSelectField,
  SectionHeader,
  SegmentedControl,
  SelectField,
  Sheet,
  Text,
  TextField,
  useScaledTextMetrics,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import {
  AUTOMATION_EVENTS,
  useCreateAutomation,
  useFinScriptEval,
  useUpdateAutomation,
  type Automation,
  type AutomationInput,
  type AutomationTemplate,
  type FinScriptEvalResult,
  type TriggerType,
} from '../../hooks/useAutomations';
import { useGetTransactions } from '../../hooks/useQueries';
import { minor } from '../../lib/money';

const STARTER_SCRIPT = `#finScript
// Runs inside the FinScript sandbox. Rehearse below before switching live.
let flow = cashflow(30)
log("30d income " + formatINR(flow.incomePaise) + ", expense " + formatINR(flow.expensePaise))
`;

const CRON_PRESETS = [
  { label: 'Daily 9am', cron: '0 9 * * *' },
  { label: 'Mon 9am', cron: '0 9 * * 1' },
  { label: '1st of month', cron: '0 9 1 * *' },
] as const;

type VariableRow = { key: string; value: string };
type SecretRow = { key: string; value: string };

function rowsFromRecord(record: Record<string, string | number> | undefined): VariableRow[] {
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => ({ key, value: String(value) }));
}

function recordFromRows(rows: VariableRow[]): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    const trimmed = row.value.trim();
    const numeric = Number(trimmed);
    out[key] = trimmed !== '' && Number.isFinite(numeric) ? numeric : row.value;
  }
  return out;
}

export interface AutomationEditorSheetProps {
  visible: boolean;
  onClose: () => void;
  editing?: Automation | null;
  template?: AutomationTemplate | null;
  onSaved?: (info: { webhookSecret?: string | null; isNew: boolean }) => void;
}

export function AutomationEditorSheet({
  visible,
  onClose,
  editing,
  template,
  onSaved,
}: AutomationEditorSheetProps) {
  const { colors, fonts } = useTheme();
  const bodyCodeMetrics = useScaledTextMetrics('label', { tabular: true });
  const snackbar = useSnackbar();
  const createAutomation = useCreateAutomation();
  const updateAutomation = useUpdateAutomation();
  const evalScript = useFinScriptEval();
  const recentTx = useGetTransactions('COMPLETED', 15);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<TriggerType>('MANUAL');
  const [cron, setCron] = useState('0 9 * * 1');
  const [events, setEvents] = useState<string[]>(['transaction.created']);
  const [script, setScript] = useState(STARTER_SCRIPT);
  const [vars, setVars] = useState<VariableRow[]>([]);
  const [secrets, setSecrets] = useState<SecretRow[]>([]);
  const [isActive, setIsActive] = useState(false);

  const [testEventMode, setTestEventMode] = useState<'MANUAL' | 'EVENT'>('MANUAL');
  const [testTxId, setTestTxId] = useState<number | null>(null);
  const [evalResult, setEvalResult] = useState<FinScriptEvalResult | null>(null);

  useEffect(() => {
    if (!visible) return;
    setEvalResult(null);
    if (editing) {
      setName(editing.name);
      setDescription(editing.description ?? '');
      setTriggerType(editing.triggerType);
      setCron(editing.triggerConfig.cron ?? '0 9 * * 1');
      setEvents(editing.triggerConfig.events?.length ? editing.triggerConfig.events : ['transaction.created']);
      setScript(editing.script);
      setVars(rowsFromRecord(editing.variables));
      setSecrets([]);
      setIsActive(editing.isActive);
      setTestEventMode(editing.triggerType === 'EVENT' ? 'EVENT' : 'MANUAL');
    } else if (template) {
      setName(template.name);
      setDescription(template.description);
      setTriggerType(template.triggerType);
      setCron(template.triggerConfig.cron ?? '0 9 * * 1');
      setEvents(template.triggerConfig.events?.length ? template.triggerConfig.events : ['transaction.created']);
      setScript(template.script);
      setVars(rowsFromRecord(template.variables));
      setSecrets([]);
      setIsActive(false);
      setTestEventMode(template.triggerType === 'EVENT' ? 'EVENT' : 'MANUAL');
    } else {
      setName('');
      setDescription('');
      setTriggerType('MANUAL');
      setCron('0 9 * * 1');
      setEvents(['transaction.created']);
      setScript(STARTER_SCRIPT);
      setVars([]);
      setSecrets([]);
      setIsActive(false);
      setTestEventMode('MANUAL');
    }
    setTestTxId(null);
  }, [visible, editing, template]);

  const txChoices = useMemo(() => (recentTx.data ?? []).slice(0, 15), [recentTx.data]);
  const eventOptions = useMemo<SelectOption[]>(
    () =>
      AUTOMATION_EVENTS.map((ev) => ({
        value: ev,
        label: ev,
        icon: 'flash-outline',
      })),
    [],
  );
  const txOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'None (synthetic event)', icon: 'remove-circle-outline' },
      ...txChoices.map((tx) => ({
        value: String(tx.id),
        label: `#${tx.id} ${tx.description || 'Untitled'}`,
        subtitle: tx.date?.slice(0, 10),
        icon: 'receipt-outline' as const,
      })),
    ],
    [txChoices],
  );
  const saving = createAutomation.isPending || updateAutomation.isPending;

  const buildPayload = (): AutomationInput | null => {
    if (!name.trim()) {
      snackbar.show({ message: 'Enter an automation name', tone: 'expense' });
      return null;
    }
    if (!script.trim()) {
      snackbar.show({ message: 'Script cannot be empty', tone: 'expense' });
      return null;
    }
    if (triggerType === 'SCHEDULE' && !cron.trim()) {
      snackbar.show({ message: 'Enter a 5-field cron schedule', tone: 'expense' });
      return null;
    }
    if (triggerType === 'EVENT' && events.length === 0) {
      snackbar.show({ message: 'Pick at least one ledger event', tone: 'expense' });
      return null;
    }

    const triggerConfig: { cron?: string; events?: string[] } = {};
    if (triggerType === 'SCHEDULE') triggerConfig.cron = cron.trim();
    if (triggerType === 'EVENT') triggerConfig.events = events;

    const secretMap: Record<string, string> = {};
    for (const row of secrets) {
      const k = row.key.trim();
      if (k && row.value) secretMap[k] = row.value;
    }

    return {
      name: name.trim(),
      description: description.trim() || null,
      triggerType,
      triggerConfig,
      script,
      variables: recordFromRows(vars),
      ...(Object.keys(secretMap).length > 0 ? { secrets: secretMap } : {}),
      isActive,
    };
  };

  const rehearse = async () => {
    try {
      const selectedEvent = testEventMode === 'EVENT' ? events[0] ?? 'transaction.created' : 'MANUAL';
      const result = await evalScript.mutateAsync({
        script,
        variables: recordFromRows(vars),
        event:
          testEventMode === 'EVENT'
            ? { type: selectedEvent, ...(testTxId ? { transactionId: testTxId } : {}) }
            : { type: 'MANUAL' },
      });
      setEvalResult(result);
    } catch (error: unknown) {
      const message =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Dry run failed';
      snackbar.show({ message, tone: 'expense' });
    }
  };

  const save = async () => {
    const payload = buildPayload();
    if (!payload) return;
    try {
      if (editing) {
        await updateAutomation.mutateAsync({ id: editing.id, ...payload });
        snackbar.show({ message: 'Automation updated', tone: 'income' });
        onClose();
        onSaved?.({ isNew: false });
      } else {
        const created = await createAutomation.mutateAsync(payload);
        snackbar.show({ message: 'Automation created', tone: 'income' });
        onClose();
        onSaved?.({ webhookSecret: created.webhookSecret, isNew: true });
      }
    } catch (error: unknown) {
      const message =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Could not save automation';
      snackbar.show({ message, tone: 'expense' });
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? `Edit ${editing.name}` : template ? template.name : 'New FinScript automation'}
      description="Rehearse safely in dry-run before switching an automation live."
      height="92%"
      footer={
        <Button
          label={editing ? 'Save changes' : 'Create automation'}
          fullWidth
          loading={saving}
          onPress={() => void save()}
        />
      }
    >
      <View style={{ gap: space.lg }}>
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Round-up spare change" />
        <TextField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="What this script automates"
        />

        <View style={{ gap: space.xs }}>
          <Text variant="caption" tone="muted">
            Trigger
          </Text>
          <SegmentedControl<TriggerType>
            value={triggerType}
            onChange={(kind) => {
              setTriggerType(kind);
              if (kind === 'EVENT') setTestEventMode('EVENT');
            }}
            dense
            accessibilityLabel="Automation trigger"
            options={[
              { value: 'MANUAL', label: 'Manual' },
              { value: 'SCHEDULE', label: 'Schedule' },
              { value: 'EVENT', label: 'Event' },
              { value: 'WEBHOOK', label: 'Webhook' },
            ]}
          />
        </View>

        {triggerType === 'SCHEDULE' ? (
          <View style={{ gap: space.xs }}>
            <TextField
              label="Cron expression (UTC)"
              value={cron}
              onChangeText={setCron}
              placeholder="0 9 * * 1"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ flexDirection: 'row', gap: space.xs }}
            >
              {CRON_PRESETS.map((preset) => (
                <Chip
                  key={preset.cron}
                  label={preset.label}
                  compact
                  selected={cron.trim() === preset.cron}
                  onPress={() => setCron(preset.cron)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {triggerType === 'EVENT' ? (
          <MultiSelectField
            label="Ledger events"
            values={events}
            options={eventOptions}
            onChange={setEvents}
            placeholder="Select events…"
            icon="flash-outline"
            searchable={eventOptions.length > 5}
            sheetTitle="Ledger events"
            sheetDescription="Choose which events run this automation."
            emptyApplyLabel="Done"
          />
        ) : null}

        {triggerType === 'WEBHOOK' ? (
          <Card padding={space.md}>
            <Text variant="caption" tone="muted">
              Saving generates an x-automation-key secret header to call /api/automations/hooks/:id.
            </Text>
          </Card>
        ) : null}

        <View style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">
              FinScript
            </Text>
            <Text variant="caption" tone="muted">
              {script.length} chars
            </Text>
          </View>
          <View
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: radius.sm,
              backgroundColor: colors.surface,
              paddingHorizontal: space.md,
              paddingVertical: space.sm,
            }}
          >
            <TextInput
              value={script}
              onChangeText={setScript}
              multiline
              numberOfLines={9}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              textAlignVertical="top"
              placeholder="#finScript"
              placeholderTextColor={colors.mutedForeground}
              style={{
                minHeight: 168,
                color: colors.foreground,
                fontFamily: fonts.mono ?? (Platform.OS === 'ios' ? 'Menlo' : 'monospace'),
                fontSize: bodyCodeMetrics.fontSize,
                lineHeight: bodyCodeMetrics.lineHeight,
                padding: 0,
              }}
            />
          </View>
        </View>

        <View style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">
              Variables (vars.*)
            </Text>
            <Button
              label="Add var"
              variant="ghost"
              size="sm"
              icon="add"
              onPress={() => setVars((prev) => [...prev, { key: '', value: '' }])}
            />
          </View>
          {vars.map((row, idx) => (
            <View key={idx} style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}>
              <TextField
                value={row.key}
                onChangeText={(text) =>
                  setVars((prev) => prev.map((item, i) => (i === idx ? { ...item, key: text } : item)))
                }
                placeholder="key"
                autoCapitalize="none"
                containerStyle={{ flex: 1 }}
              />
              <TextField
                value={row.value}
                onChangeText={(text) =>
                  setVars((prev) => prev.map((item, i) => (i === idx ? { ...item, value: text } : item)))
                }
                placeholder="value"
                containerStyle={{ flex: 1 }}
              />
              <Button
                label="Remove"
                variant="ghost"
                size="sm"
                accent={colors.expense}
                onPress={() => setVars((prev) => prev.filter((_, i) => i !== idx))}
              />
            </View>
          ))}
        </View>

        <View style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">
              Secrets (encrypted at rest{editing?.secretKeys.length ? ` · saved: ${editing.secretKeys.join(', ')}` : ''})
            </Text>
            <Button
              label="Add secret"
              variant="ghost"
              size="sm"
              icon="key-outline"
              onPress={() => setSecrets((prev) => [...prev, { key: '', value: '' }])}
            />
          </View>
          {secrets.map((row, idx) => (
            <View key={idx} style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}>
              <TextField
                value={row.key}
                onChangeText={(text) =>
                  setSecrets((prev) => prev.map((item, i) => (i === idx ? { ...item, key: text } : item)))
                }
                placeholder="SECRET_NAME"
                autoCapitalize="none"
                containerStyle={{ flex: 1 }}
              />
              <TextField
                value={row.value}
                onChangeText={(text) =>
                  setSecrets((prev) => prev.map((item, i) => (i === idx ? { ...item, value: text } : item)))
                }
                placeholder="value"
                secureTextEntry
                containerStyle={{ flex: 1 }}
              />
              <Button
                label="Remove"
                variant="ghost"
                size="sm"
                accent={colors.expense}
                onPress={() => setSecrets((prev) => prev.filter((_, i) => i !== idx))}
              />
            </View>
          ))}
        </View>

        <Card padding={space.md} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Text variant="label">Switch live</Text>
              <Text variant="caption" tone="muted">
                {isActive ? 'Runs automatically on its trigger' : 'Saved as draft until switched live'}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Switch automation live"
              value={isActive}
              onValueChange={setIsActive}
              trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
              thumbColor={colors.onPrimary}
            />
          </View>
        </Card>

        <View style={{ gap: space.sm }}>
          <SectionHeader title="Rehearse script" hint="Dry-run without posting transactions" />
          <SegmentedControl<'MANUAL' | 'EVENT'>
            value={testEventMode}
            onChange={setTestEventMode}
            dense
            accessibilityLabel="Rehearsal event mode"
            options={[
              { value: 'MANUAL', label: 'Manual run' },
              { value: 'EVENT', label: 'Transaction event' },
            ]}
          />

          {testEventMode === 'EVENT' && txChoices.length > 0 ? (
            <SelectField
              label="Sample transaction"
              value={testTxId ? String(testTxId) : ''}
              options={txOptions}
              onChange={(val) => setTestTxId(val ? Number(val) : null)}
              placeholder="Choose a transaction…"
              icon="receipt-outline"
              searchable={txChoices.length > 5}
              sheetTitle="Pick sample transaction"
              sheetDescription="Passed as event.transaction during the dry run."
            />
          ) : null}

          <Button
            label="Dry run FinScript"
            variant="tonal"
            icon="play-outline"
            loading={evalScript.isPending}
            onPress={() => void rehearse()}
          />

          {evalResult ? (
            <Card padding={space.md} style={{ gap: space.sm }}>
              {evalResult.error ? (
                <Text variant="caption" tone="expense">
                  Error: {evalResult.error}
                </Text>
              ) : (
                <Text variant="caption" tone="income">
                  Dry run completed with no errors
                </Text>
              )}
              {evalResult.logs.length > 0 ? (
                <View style={{ gap: 2 }}>
                  <Text variant="eyebrow" tone="muted">
                    LOGS
                  </Text>
                  {evalResult.logs.map((line, idx) => (
                    <Text key={idx} variant="caption">
                      {line}
                    </Text>
                  ))}
                </View>
              ) : null}
              {evalResult.planned && evalResult.planned.length > 0 ? (
                <View style={{ gap: space.xs }}>
                  <Text variant="eyebrow" tone="muted">
                    PLANNED POSTS ({evalResult.planned.length})
                  </Text>
                  {evalResult.planned.map((post, idx) => (
                    <View key={idx} style={{ gap: 2 }}>
                      <Text variant="label">{post.description}</Text>
                      {post.lines.map((line, lineIdx) => (
                        <View key={lineIdx} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text variant="caption" tone="muted">
                            {line.account}
                          </Text>
                          <Money value={minor(line.amountPaise)} size="caption" signed />
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              ) : null}
              {evalResult.notifications && evalResult.notifications.length > 0 ? (
                <View style={{ gap: 2 }}>
                  <Text variant="eyebrow" tone="muted">
                    NOTIFICATIONS ({evalResult.notifications.length})
                  </Text>
                  {evalResult.notifications.map((note, idx) => (
                    <Text key={idx} variant="caption">
                      {note.title}: {note.message}
                    </Text>
                  ))}
                </View>
              ) : null}
            </Card>
          ) : null}
        </View>
      </View>
    </Sheet>
  );
}
