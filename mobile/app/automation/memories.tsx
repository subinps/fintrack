import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  SelectField,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../src/design-system';
import { alpha, space } from '../../src/design-system/tokens';
import { useGetAccounts } from '../../src/hooks/useQueries';
import {
  applyMobileMemoryMutations,
  getAiMemories,
  saveAiMemories,
  syncAiSettingsFromServer,
} from '../../src/services/aiProviders';

const SUGGESTED_MEMORY_TEMPLATES = [
  'Categorize Swiggy and Zomato under Food & Dining',
  'Treat Uber and Ola trips as Transportation',
  'Round up cafe and coffee purchases as Dining',
  'Save split notifications as Drafts before posting',
] as const;

export default function AiMemoriesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const snackbar = useSnackbar();
  const { data: accounts = [] } = useGetAccounts();

  const [memories, setMemories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [newRule, setNewRule] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingRule, setEditingRule] = useState<string | null>(null);
  const [editRuleDraft, setEditRuleDraft] = useState('');
  const [newRuleError, setNewRuleError] = useState<string | null>(null);
  const [editRuleError, setEditRuleError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  const paymentAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'ASSET' || a.type === 'LIABILITY'),
    [accounts],
  );

  const loadMemories = useCallback(async () => {
    try {
      const saved = await getAiMemories();
      setMemories(saved);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadMemories();
    }, [loadMemories]),
  );

  useEffect(() => {
    void syncAiSettingsFromServer()
      .then((res) => {
        if (res.synced) void loadMemories();
      })
      .catch(() => undefined);
  }, [loadMemories]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncAiSettingsFromServer().catch(() => undefined);
      await loadMemories();
    } finally {
      setRefreshing(false);
    }
  };

  const defaultAccountName = useMemo(() => {
    const entry = memories.find((m) => m.toLowerCase().startsWith('default paying account:'));
    return entry ? entry.split(':').slice(1).join(':').trim() : '';
  }, [memories]);

  const customMemories = useMemo(
    () => memories.filter((m) => !m.toLowerCase().startsWith('default paying account:')),
    [memories],
  );

  const defaultAccountOptions: SelectOption<string>[] = useMemo(
    () => [
      {
        value: '',
        label: 'Ask me every time',
        subtitle: 'Show account picker when omitted in chat',
        icon: 'help-circle-outline',
      },
      ...paymentAccounts.map((a) => ({
        value: a.name,
        label: a.name,
        subtitle: a.type === 'LIABILITY' ? 'Credit / Liability' : a.subType || 'Asset account',
        icon: (a.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline') as
          | 'card-outline'
          | 'wallet-outline',
      })),
    ],
    [paymentAccounts],
  );

  const handleSetDefaultAccount = async (accountName: string) => {
    if (!accountName) {
      const next = memories.filter(
        (m) => !m.toLowerCase().startsWith('default paying account:'),
      );
      setMemories(await saveAiMemories(next));
      snackbar.show({ message: 'Cleared default paying account' });
      return;
    }
    const next = await applyMobileMemoryMutations([
      { action: 'save', text: `Default paying account: ${accountName}` },
    ]);
    setMemories(next);
    snackbar.show({ message: `Default account set to ${accountName}`, tone: 'income' });
  };

  const handleSaveRule = async (textOverride?: string) => {
    const clean = (textOverride ?? newRule).trim();
    if (saving) return;
    if (!clean) {
      setNewRuleError('Enter a rule instruction first.');
      return;
    }
    setNewRuleError(null);
    setSaving(true);
    try {
      const next = await applyMobileMemoryMutations([{ action: 'save', text: clean }]);
      setMemories(next);
      if (!textOverride) setNewRule('');
      snackbar.show({
        message: 'Saved to AI memory',
        tone: 'income',
        actionLabel: 'Undo',
        onAction: () => {
          void applyMobileMemoryMutations([{ action: 'delete', text: clean }]).then((after) => {
            setMemories(after);
            snackbar.show({ message: 'Removed from memory' });
          });
        },
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (text: string) => {
    const next = await applyMobileMemoryMutations([{ action: 'delete', text }]);
    setMemories(next);
    if (editingRule === text) {
      setEditingRule(null);
      setEditRuleDraft('');
      setEditRuleError(null);
    }
    snackbar.show({
      message: 'Removed from memory',
      actionLabel: 'Undo',
      onAction: () => {
        void applyMobileMemoryMutations([{ action: 'save', text }]).then((after) => {
          setMemories(after);
          snackbar.show({ message: 'Restored to memory', tone: 'income' });
        });
      },
    });
  };

  const handleUpdateRule = async () => {
    if (!editingRule || updating) return;
    const clean = editRuleDraft.trim();
    if (!clean) {
      setEditRuleError('Rule instruction cannot be blank.');
      return;
    }
    setEditRuleError(null);
    if (clean === editingRule) {
      setEditingRule(null);
      return;
    }
    setUpdating(true);
    try {
      const updated = memories.map((m) => (m === editingRule ? clean : m));
      const deduped = updated.filter(
        (item, idx) =>
          updated.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === idx,
      );
      const saved = await saveAiMemories(deduped);
      setMemories(saved);
      setEditingRule(null);
      setEditRuleDraft('');
      snackbar.show({ message: 'Memory rule updated', tone: 'income' });
    } finally {
      setUpdating(false);
    }
  };

  const availableTemplates = useMemo(
    () =>
      SUGGESTED_MEMORY_TEMPLATES.filter(
        (tpl) => !memories.some((m) => m.toLowerCase() === tpl.toLowerCase()),
      ),
    [memories],
  );

  return (
    <Screen
      title="AI Memories"
      eyebrow="Saved preferences"
      subtitle="Default accounts and categorization rules fynd.money AI remembers for you"
      info="aiAssistant"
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
      <Card padding={space.lg} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            borderCurve: 'continuous',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: alpha(colors.primary, 0.14),
          }}
        >
          <Ionicons name="bulb" size={20} color={colors.primaryStrong} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="title">
            {memories.length === 0
              ? 'No rules saved yet'
              : `${memories.length} active ${memories.length === 1 ? 'memory' : 'memories'}`}
          </Text>
          <Text variant="caption" tone="muted">
            Applied automatically across AI Chat and alert capture
          </Text>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Default payment account"
          hint="Used automatically when an expense omits the bank or card"
          icon="wallet-outline"
          iconTone={colors.income}
        />
        <Card padding={space.lg} style={{ gap: space.sm }}>
          <SelectField
            label="Default paying account"
            placeholder="Ask me every time"
            value={defaultAccountName}
            options={defaultAccountOptions}
            sheetTitle="Default paying account"
            sheetDescription="Used whenever you log an expense without specifying an account."
            onChange={(val) => void handleSetDefaultAccount(val)}
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Teach AI a rule"
          hint="Add merchant, category, or workflow instructions in plain English"
          icon="create-outline"
          iconTone={colors.primary}
        />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <TextField
            label="New preference rule"
            placeholder="e.g. Always tag Swiggy orders as Food & Dining"
            value={newRule}
            onChangeText={(next) => {
              setNewRule(next);
              if (newRuleError && next.trim()) setNewRuleError(null);
            }}
            error={newRuleError ?? undefined}
            multiline
            returnKeyType="done"
          />
          <Button
            label="Save rule to memory"
            icon="bulb-outline"
            fullWidth
            loading={saving}
            disabled={saving}
            onPress={() => void handleSaveRule()}
          />

          {availableTemplates.length > 0 ? (
            <View style={{ gap: space.xs, paddingTop: space.xs }}>
              <Text variant="caption" tone="muted">
                Starter rules (tap to add)
              </Text>
              <Card padding={0}>
                {availableTemplates.map((tpl, idx) => (
                  <ListItem
                    key={tpl}
                    title={tpl}
                    icon="add-circle-outline"
                    iconTone={colors.primary}
                    divider={idx < availableTemplates.length - 1}
                    onPress={() => void handleSaveRule(tpl)}
                  />
                ))}
              </Card>
            </View>
          ) : null}
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Saved rules"
          hint={
            customMemories.length > 0
              ? `${customMemories.length} custom ${customMemories.length === 1 ? 'rule' : 'rules'} stored`
              : undefined
          }
          icon="list-outline"
          iconTone={colors.equity}
        />
        {loading ? (
          <SkeletonList rows={3} />
        ) : customMemories.length === 0 ? (
          <Card>
            <EmptyState
              compact
              icon="bulb-outline"
              title="No custom rules yet"
              body="Save a merchant rule above or tell fynd.money AI “Remember to categorize Uber as Travel” in chat."
            />
          </Card>
        ) : (
          <Card padding={0}>
            {customMemories.map((mem, idx) => (
              <ListItem
                key={mem}
                title={mem}
                subtitle="Tap to view or edit"
                icon="bulb-outline"
                iconTone={colors.primary}
                divider={idx < customMemories.length - 1}
                onPress={() => {
                  setEditingRule(mem);
                  setEditRuleDraft(mem);
                }}
                trailing={
                  <IconButton
                    icon="create-outline"
                    label={`Edit memory ${mem}`}
                    size={36}
                    color={colors.primaryStrong}
                    onPress={() => {
                      setEditingRule(mem);
                      setEditRuleDraft(mem);
                      setEditRuleError(null);
                    }}
                  />
                }
              />
            ))}
          </Card>
        )}
      </View>

      <Sheet
        visible={editingRule !== null}
        onClose={() => {
          if (!updating) {
            setEditingRule(null);
            setEditRuleDraft('');
            setEditRuleError(null);
          }
        }}
        title="Memory Rule"
        description="View the full instruction or edit how fynd.money AI applies it."
        footer={
          <View style={{ gap: space.sm }}>
            <Button
              label="Save changes"
              variant="filled"
              icon="checkmark"
              loading={updating}
              disabled={updating}
              onPress={() => void handleUpdateRule()}
              fullWidth
            />
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.xs }}>
              <Button
                label="Delete memory rule"
                variant="ghost"
                icon="trash-outline"
                accent={colors.expense}
                disabled={updating}
                onPress={() => {
                  if (editingRule) void handleDeleteRule(editingRule);
                }}
                fullWidth
              />
            </View>
          </View>
        }
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="Rule instruction"
            placeholder="Write a categorization or account preference…"
            value={editRuleDraft}
            onChangeText={(next) => {
              setEditRuleDraft(next);
              if (editRuleError && next.trim()) setEditRuleError(null);
            }}
            error={editRuleError ?? undefined}
            multiline
            autoFocus
          />
        </View>
      </Sheet>
    </Screen>
  );
}
