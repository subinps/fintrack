import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppBar,
  Button,
  Card,
  Chip,
  IconButton,
  ListItem,
  SelectField,
  Sheet,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useAuth } from '../src/context/AuthContext';
import { useGetAccounts, type Account } from '../src/hooks/useQueries';
import { getActiveAiParserInfo, type ActiveAiParserInfo } from '../src/services/aiParser';
import {
  applyMobileMemoryMutations,
  getActiveAiConfig,
  getAiMemories,
  saveAiMemories,
  type AiEngineConfig,
} from '../src/services/aiProviders';
import {
  executeMobilePendingAction,
  runMobileAgentTurn,
  type MobileExecutedTool,
  type MobilePendingAction,
} from '../src/services/aiAgent';
import { describeMobileToolActivity } from '../src/services/localAiTools';
import { errorMessage } from '../src/lib/notify';

interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  executedTools?: MobileExecutedTool[];
  pendingActions?: MobilePendingAction[];
  resolvedActionIds?: string[];
  skippedActionIds?: string[];
}

const STARTER_PROMPTS = [
  'Record ₹240 coffee expense',
  'What is my net worth breakdown?',
  'How much is safe to spend?',
  'Remember to use Cash when no account is specified',
] as const;

function matchAccountName(
  candidates: Account[],
  query?: unknown,
): string {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return '';
  return (
    candidates.find((a) => a.name.toLowerCase() === q)?.name ??
    candidates.find(
      (a) => a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase()),
    )?.name ??
    ''
  );
}

interface MobileActionCardProps {
  action: MobilePendingAction;
  writeMode: 'DRAFT' | 'DIRECT';
  done: boolean;
  skipped: boolean;
  loading: boolean;
  disabled: boolean;
  paymentAccounts: Account[];
  expenseAccounts: Account[];
  onApprove: (
    finalAction: MobilePendingAction,
    rememberAccountName?: string,
  ) => void;
  onSkip: () => void;
}

function MobileActionCard({
  action,
  writeMode,
  done,
  skipped,
  loading,
  disabled,
  paymentAccounts,
  expenseAccounts,
  onApprove,
  onSkip,
}: MobileActionCardProps) {
  const { colors } = useTheme();
  const isQuickExpense = action.tool === 'quick_add_expense';
  const args = action.arguments ?? {};
  const initialPaid = String(args.paid_from ?? args.paidFrom ?? '').trim();
  const initialCategory = String(args.category ?? '').trim();

  const [paidFrom, setPaidFrom] = useState<string>(
    () => matchAccountName(paymentAccounts, initialPaid) || initialPaid,
  );
  const [category, setCategory] = useState<string>(
    () => matchAccountName(expenseAccounts, initialCategory) || initialCategory,
  );
  const [editingPaid, setEditingPaid] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [rememberDefault, setRememberDefault] = useState(false);

  useEffect(() => {
    if (initialPaid) {
      const matched = matchAccountName(paymentAccounts, initialPaid);
      if (matched && (!paidFrom || paidFrom === initialPaid)) {
        setPaidFrom(matched);
      }
    }
  }, [paymentAccounts, paidFrom, initialPaid]);

  useEffect(() => {
    if (initialCategory) {
      const matched = matchAccountName(expenseAccounts, initialCategory);
      if (matched && (!category || category === initialCategory)) {
        setCategory(matched);
      }
    }
  }, [expenseAccounts, category, initialCategory]);

  const paymentOptions: SelectOption<string>[] = useMemo(
    () =>
      paymentAccounts.map((a) => ({
        value: a.name,
        label: a.name,
        subtitle: a.type === 'LIABILITY' ? 'Credit / Liability' : a.subType || 'Asset account',
        icon: a.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline',
      })),
    [paymentAccounts],
  );

  const categoryOptions: SelectOption<string>[] = useMemo(
    () =>
      expenseAccounts.map((a) => ({
        value: a.name,
        label: a.name,
        subtitle: 'Expense category',
        icon: 'pricetag-outline',
      })),
    [expenseAccounts],
  );

  const missingPaid = isQuickExpense && !paidFrom.trim();
  const missingCategory =
    isQuickExpense && expenseAccounts.length > 0 && !category.trim();
  const missingAny = missingPaid || missingCategory;
  const summaryParts = [
    typeof args.description === 'string' ? args.description : '',
    typeof args.amount === 'number' ? `₹${args.amount}` : '',
    typeof args.date === 'string' ? args.date : '',
  ].filter(Boolean);

  return (
    <View
      style={[
        styles.pendingBox,
        {
          backgroundColor: alpha(colors.primary, 0.08),
          borderColor: alpha(colors.primary, 0.3),
        },
      ]}
    >
      <Text variant="label">
        {summaryParts.length > 0
          ? summaryParts.join(' · ')
          : action.label || describeMobileToolActivity(action.tool, args, true)}
      </Text>

      {isQuickExpense && !done && !skipped ? (
        <View style={styles.pickerStack}>
          {missingPaid || editingPaid ? (
            <View style={styles.pickerStack}>
              <SelectField
                label={missingPaid ? 'Which account did you pay from?' : 'Change paying account'}
                placeholder="Select bank, cash, or card…"
                value={paidFrom}
                options={paymentOptions}
                searchable={paymentOptions.length > 5}
                sheetTitle="Select paying account"
                sheetDescription="Choose the bank, cash, or card account used for this expense."
                onChange={(val) => {
                  setPaidFrom(val);
                  setEditingPaid(false);
                }}
                disabled={loading || disabled}
              />
              {paidFrom.trim() ? (
                <View style={styles.inlineRowBetween}>
                  <Chip
                    label={`Remember ${paidFrom} as default`}
                    icon={rememberDefault ? 'bookmark' : 'bookmark-outline'}
                    selected={rememberDefault}
                    compact
                    onPress={() => setRememberDefault((v) => !v)}
                  />
                  {editingPaid && !missingPaid ? (
                    <Button
                      label="Done"
                      size="sm"
                      variant="ghost"
                      onPress={() => setEditingPaid(false)}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : (
            <View
              style={[
                styles.identifiedRow,
                { backgroundColor: alpha(colors.card, 0.7), borderColor: colors.border },
              ]}
            >
              <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
                Paid from: <Text variant="caption" style={{ fontWeight: '600' }}>{paidFrom}</Text>
              </Text>
              <Chip
                label="Change"
                icon="pencil-outline"
                compact
                onPress={() => setEditingPaid(true)}
              />
            </View>
          )}

          {missingCategory || editingCategory ? (
            <View style={styles.pickerStack}>
              <SelectField
                label={missingCategory ? 'Choose expense category' : 'Change category'}
                placeholder="Select category…"
                value={category}
                options={categoryOptions}
                searchable={categoryOptions.length > 5}
                sheetTitle="Select expense category"
                onChange={(val) => {
                  setCategory(val);
                  setEditingCategory(false);
                }}
                disabled={loading || disabled}
              />
              {editingCategory && !missingCategory ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Button
                    label="Done"
                    size="sm"
                    variant="ghost"
                    onPress={() => setEditingCategory(false)}
                  />
                </View>
              ) : null}
            </View>
          ) : category.trim() ? (
            <View
              style={[
                styles.identifiedRow,
                { backgroundColor: alpha(colors.card, 0.7), borderColor: colors.border },
              ]}
            >
              <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
                Category: <Text variant="caption" style={{ fontWeight: '600' }}>{category}</Text>
              </Text>
              {categoryOptions.length > 0 ? (
                <Chip
                  label="Change"
                  icon="pencil-outline"
                  compact
                  onPress={() => setEditingCategory(true)}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : !isQuickExpense ? (
        <View style={styles.kvList}>
          {Object.entries(args)
            .slice(0, 5)
            .map(([k, v]) => (
              <Text key={k} variant="caption" tone="muted" numberOfLines={2}>
                {k.replace(/_/g, ' ')}: {typeof v === 'string' || typeof v === 'number' ? String(v) : JSON.stringify(v)}
              </Text>
            ))}
        </View>
      ) : null}

      {done ? (
        <Chip label="Saved to ledger" icon="checkmark-circle" compact selected />
      ) : skipped ? (
        <Text variant="caption" tone="muted">
          Skipped
        </Text>
      ) : (
        <View style={styles.pendingButtons}>
          <Button
            label={
              missingAny
                ? 'Choose missing account'
                : writeMode === 'DIRECT'
                  ? 'Post'
                  : 'Save Draft'
            }
            size="sm"
            icon="checkmark"
            loading={loading}
            disabled={disabled || missingAny}
            onPress={() => {
              const nextArgs = isQuickExpense
                ? {
                    ...args,
                    paid_from: paidFrom.trim(),
                    ...(category.trim() ? { category: category.trim() } : {}),
                  }
                : args;
              onApprove(
                { ...action, arguments: nextArgs },
                rememberDefault && paidFrom.trim() ? paidFrom.trim() : undefined,
              );
            }}
          />
          <Button
            label="Skip"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onPress={onSkip}
          />
        </View>
      )}
    </View>
  );
}

export default function AiAgentScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { isLocalMode } = useAuth();
  const scrollRef = useRef<ScrollView>(null);

  const { data: accounts = [] } = useGetAccounts();
  const paymentAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'ASSET' || a.type === 'LIABILITY'),
    [accounts],
  );
  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'EXPENSE'),
    [accounts],
  );

  const [engineInfo, setEngineInfo] = useState<ActiveAiParserInfo | null>(null);
  const [engineConfig, setEngineConfig] = useState<AiEngineConfig | null>(null);
  const [memories, setMemories] = useState<string[]>([]);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [newMemoryDraft, setNewMemoryDraft] = useState('');

  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Ask FinTrack AI to record expenses, check budgets, inspect balances, or save default rules (like which bank account to use automatically).',
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState('Thinking…');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);

  const refreshEngineAndMemories = useCallback(() => {
    void Promise.all([
      getActiveAiParserInfo(),
      getActiveAiConfig(),
      getAiMemories(),
    ]).then(([info, cfg, savedMems]) => {
      setEngineInfo(info);
      setEngineConfig(cfg);
      setMemories(savedMems);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshEngineAndMemories();
    }, [refreshEngineAndMemories]),
  );

  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [messages.length, sending, statusText]);

  const invalidateLedger = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['splits'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
    void queryClient.invalidateQueries({ queryKey: ['goals'] });
  }, [queryClient]);

  const defaultAccountInMemory = useMemo(() => {
    const entry = memories.find((m) => m.toLowerCase().startsWith('default paying account:'));
    return entry ? entry.split(':').slice(1).join(':').trim() : '';
  }, [memories]);

  const handleSetDefaultAccountMemory = async (accountName: string) => {
    if (!accountName) {
      const next = memories.filter(
        (m) => !m.toLowerCase().startsWith('default paying account:'),
      );
      setMemories(await saveAiMemories(next));
      return;
    }
    const next = await applyMobileMemoryMutations([
      { action: 'save', text: `Default paying account: ${accountName}` },
    ]);
    setMemories(next);
    snackbar.show({ message: `Default account set to ${accountName}`, tone: 'income' });
  };

  const handleAddMemory = async () => {
    const clean = newMemoryDraft.trim();
    if (!clean) return;
    const next = await applyMobileMemoryMutations([{ action: 'save', text: clean }]);
    setMemories(next);
    setNewMemoryDraft('');
  };

  const handleDeleteMemory = async (memoryText: string) => {
    const next = await applyMobileMemoryMutations([{ action: 'delete', text: memoryText }]);
    setMemories(next);
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || sending) return;

    const userMsg: ChatBubble = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: prompt,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!overrideText) setDraft('');
    setSending(true);
    setStatusText('Understanding your request…');

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, content: m.content }));
      const result = await runMobileAgentTurn(apiMessages, (status) => {
        setStatusText(status);
      });

      if (result.memoryOperations?.length) {
        setMemories(await getAiMemories());
      }

      if (result.executedTools.some((t) => t.access === 'write:transactions' && !t.isError)) {
        invalidateLedger();
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant_${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
          resolvedActionIds: [],
          skippedActionIds: [],
        },
      ]);
    } catch (error) {
      const msg = errorMessage(error, 'Could not reach AI engine');
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: msg,
        },
      ]);
      snackbar.show({ message: msg, tone: 'expense' });
    } finally {
      setSending(false);
    }
  };

  const handleApproveAction = async (
    bubbleId: string,
    action: MobilePendingAction,
    rememberAccountName?: string,
  ) => {
    if (runningActionId) return;
    setRunningActionId(action.id);
    try {
      const executed = await executeMobilePendingAction(action);
      if (executed.isError) {
        const errPayload = executed.result as { error?: string } | undefined;
        snackbar.show({
          message: errPayload?.error || 'Could not save entry',
          tone: 'expense',
        });
      } else {
        if (rememberAccountName) {
          const nextMems = await applyMobileMemoryMutations([
            { action: 'save', text: `Default paying account: ${rememberAccountName}` },
          ]);
          setMemories(nextMems);
        }
        invalidateLedger();
        snackbar.show({ message: 'Saved to ledger', tone: 'income' });
      }
      setMessages((prev) =>
        prev.map((bubble) =>
          bubble.id === bubbleId
            ? {
                ...bubble,
                executedTools: [...(bubble.executedTools ?? []), executed],
                resolvedActionIds: executed.isError
                  ? bubble.resolvedActionIds ?? []
                  : [...(bubble.resolvedActionIds ?? []), action.id],
              }
            : bubble,
        ),
      );
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not run action'), tone: 'expense' });
    } finally {
      setRunningActionId(null);
    }
  };

  const handleSkipAction = (bubbleId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((bubble) =>
        bubble.id === bubbleId
          ? { ...bubble, skippedActionIds: [...(bubble.skippedActionIds ?? []), actionId] }
          : bubble,
      ),
    );
  };

  const defaultAccountOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: 'Ask me every time', subtitle: 'Show account picker when omitted', icon: 'help-circle-outline' },
      ...paymentAccounts.map((a) => ({
        value: a.name,
        label: a.name,
        subtitle: a.type === 'LIABILITY' ? 'Credit / Liability' : a.subType || 'Asset account',
        icon: (a.type === 'LIABILITY' ? 'card-outline' : 'wallet-outline') as 'card-outline' | 'wallet-outline',
      })),
    ],
    [paymentAccounts],
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <AppBar
        title="FinTrack AI"
        subtitle={engineInfo?.label ?? 'In-house assistant'}
        onBack={() => router.back()}
        actions={
          <IconButton
            icon="options-outline"
            label="Configure AI engine"
            onPress={() => router.push('/automation/settings')}
          />
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
      >
        <View style={styles.statusStrip}>
          <Chip
            label={engineInfo?.ready ? engineInfo.label : engineInfo?.label ?? 'Configure AI'}
            icon={engineConfig?.provider === 'local' ? 'phone-portrait-outline' : 'sparkles-outline'}
            selected={Boolean(engineInfo?.ready)}
            compact
            onPress={() => router.push('/automation/settings')}
          />
          <Chip
            label={`Memories (${memories.length})`}
            icon="bookmark-outline"
            selected={memories.length > 0}
            compact
            onPress={() => setMemoriesOpen(true)}
          />
          <Chip
            label={isLocalMode ? 'Offline SQLite' : 'Server'}
            icon={isLocalMode ? 'shield-checkmark-outline' : 'git-network-outline'}
            compact
          />
          <Chip
            label={
              engineConfig?.writePolicy === 'AUTO'
                ? engineConfig.writeMode === 'DIRECT'
                  ? 'Auto Post'
                  : 'Auto Draft'
                : 'Ask before write'
            }
            compact
            onPress={() => router.push('/automation/settings')}
          />
        </View>

        {!engineInfo?.ready ? (
          <Card padding={space.md} style={{ marginHorizontal: space.lg, marginBottom: space.sm, gap: space.xs }}>
            <Text variant="label">Set up your AI engine</Text>
            <Text variant="caption" tone="muted">
              {engineInfo?.setupHint || 'Add any API key (Gemini, OpenAI, Claude, OpenRouter, Ollama) or download an offline model.'}
            </Text>
            <Button
              label="Configure AI & Models"
              size="sm"
              variant="tonal"
              icon="settings-outline"
              onPress={() => router.push('/automation/settings')}
            />
          </Card>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.chatContent}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 1 ? (
            <View style={styles.starters}>
              <Text variant="eyebrow" tone="muted">
                TRY ASKING
              </Text>
              <View style={styles.starterChips}>
                {STARTER_PROMPTS.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    compact
                    onPress={() => void handleSend(item)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <View
                key={msg.id}
                style={[styles.bubbleWrap, isUser ? styles.bubbleRight : styles.bubbleLeft]}
              >
                <Card
                  padding={space.md}
                  style={[
                    styles.bubbleCard,
                    {
                      backgroundColor: isUser ? colors.primarySolid : colors.card,
                    },
                  ]}
                >
                  <Text
                    variant="body"
                    color={isUser ? colors.onPrimary : colors.foreground}
                  >
                    {msg.content}
                  </Text>

                  {msg.executedTools && msg.executedTools.length > 0 ? (
                    <View style={styles.toolChips}>
                      {msg.executedTools.map((tool, index) => (
                        <Chip
                          key={`${tool.id}-${index}`}
                          label={
                            tool.label ||
                            describeMobileToolActivity(tool.tool, tool.arguments, true)
                          }
                          icon={tool.isError ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                          compact
                          tone={tool.isError ? colors.expense : colors.income}
                        />
                      ))}
                    </View>
                  ) : null}

                  {msg.pendingActions?.map((action) => (
                    <MobileActionCard
                      key={action.id}
                      action={action}
                      writeMode={engineConfig?.writeMode ?? 'DRAFT'}
                      done={Boolean(msg.resolvedActionIds?.includes(action.id))}
                      skipped={Boolean(msg.skippedActionIds?.includes(action.id))}
                      loading={runningActionId === action.id}
                      disabled={Boolean(runningActionId)}
                      paymentAccounts={paymentAccounts}
                      expenseAccounts={expenseAccounts}
                      onApprove={(updatedAction, rememberAccountName) =>
                        void handleApproveAction(msg.id, updatedAction, rememberAccountName)
                      }
                      onSkip={() => handleSkipAction(msg.id, action.id)}
                    />
                  ))}
                </Card>
              </View>
            );
          })}

          {sending ? (
            <View style={[styles.bubbleWrap, styles.bubbleLeft]}>
              <Card padding={space.md} style={styles.thinkingCard}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text variant="caption" tone="muted">
                  {statusText}
                </Text>
              </Card>
            </View>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.composer,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, space.sm),
            },
          ]}
        >
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Record an expense or ask about your money…"
            placeholderTextColor={colors.mutedForeground}
            multiline
            style={[
              styles.input,
              {
                color: colors.foreground,
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
            returnKeyType="send"
            onSubmitEditing={() => void handleSend()}
          />
          <IconButton
            icon="send"
            label="Send message"
            onPress={() => void handleSend()}
            disabled={!draft.trim() || sending}
          />
        </View>
      </KeyboardAvoidingView>

      <Sheet
        visible={memoriesOpen}
        onClose={() => setMemoriesOpen(false)}
        title="Saved Memories"
        description="Rules your AI assistant follows automatically, such as a default paying account."
      >
        <View style={{ gap: space.md }}>
          <SelectField
            label="Default paying account"
            placeholder="Ask me every time"
            value={defaultAccountInMemory}
            options={defaultAccountOptions}
            sheetTitle="Default paying account"
            sheetDescription="Used whenever you log an expense without naming an account."
            onChange={(val) => void handleSetDefaultAccountMemory(val)}
          />

          <View style={styles.memoryAddRow}>
            <View style={styles.flex}>
              <TextField
                label="Add a custom rule"
                placeholder="e.g. Categorize Swiggy as Food & Dining"
                value={newMemoryDraft}
                onChangeText={setNewMemoryDraft}
                onSubmitEditing={() => void handleAddMemory()}
              />
            </View>
            <Button
              label="Save"
              size="sm"
              variant="tonal"
              disabled={!newMemoryDraft.trim()}
              onPress={() => void handleAddMemory()}
            />
          </View>

          {memories.length === 0 ? (
            <Text variant="caption" tone="muted">
              No saved memories yet. Ask the assistant to remember something or pick a default account above.
            </Text>
          ) : (
            <View style={{ gap: space.xs }}>
              {memories.map((mem) => (
                <ListItem
                  key={mem}
                  title={mem}
                  icon="bookmark-outline"
                  padded={false}
                  trailing={
                    <IconButton
                      icon="trash-outline"
                      label="Delete memory"
                      onPress={() => void handleDeleteMemory(mem)}
                    />
                  }
                />
              ))}
            </View>
          )}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  statusStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  chatContent: {
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    gap: space.sm,
  },
  starters: {
    gap: space.xs,
    marginBottom: space.xs,
  },
  starterChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  bubbleWrap: {
    width: '100%',
    flexDirection: 'row',
  },
  bubbleLeft: {
    justifyContent: 'flex-start',
  },
  bubbleRight: {
    justifyContent: 'flex-end',
  },
  bubbleCard: {
    maxWidth: '90%',
    gap: space.xs,
  },
  toolChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginTop: space.xs,
  },
  pendingBox: {
    marginTop: space.xs,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: space.sm,
    gap: space.xs,
  },
  pickerStack: {
    gap: space.xs,
    marginTop: space.xs,
  },
  identifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  inlineRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  kvList: {
    gap: 2,
  },
  pendingButtons: {
    flexDirection: 'row',
    gap: space.xs,
    marginTop: space.xs,
  },
  thinkingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 15,
  },
  memoryAddRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
  },
});
