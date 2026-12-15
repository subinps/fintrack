import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppBar,
  Button,
  Card,
  Chip,
  IconButton,
  SelectField,
  Text,
  useScaledTextMetrics,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';

const EASE_OUT_FN = Easing.out(Easing.cubic);
import { useAuth } from '../src/context/AuthContext';
import { ChatMarkdown } from '../src/components/ChatMarkdown';
import { AiMark } from '../src/components/AiMark';
import { ReceiptPreviewModal } from '../src/components/ReceiptPreviewModal';
import {
  useAddAccount,
  useAddCategory,
  useApproveTransaction,
  useGetAccounts,
  useGetCategories,
  type Account,
  type AccountInputPayload,
  type Category,
  type MobilePickedFile,
} from '../src/hooks/useQueries';
import {
  captureReceiptPhoto,
  consumePendingReceiptPhoto,
  isImageAttachment,
  pickGalleryImages,
  readFileAsBase64,
} from '../src/lib/attachments';
import { accountCategoryKind } from '../src/lib/categories';
import {
  EMPTY_CATEGORY_TERMS,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from '../src/components/CategoryAccountFields';
import { SuggestedAccountEditor } from '../src/features/ai/SuggestedAccountEditor';
import { getActiveAiParserInfo, type ActiveAiParserInfo } from '../src/services/aiParser';
import {
  applyMobileMemoryMutations,
  getActiveAiConfig,
  getAiMemories,
  getCloudProviderPreset,
  syncAiSettingsFromServer,
  type AgentImageAttachment,
  type AiEngineConfig,
} from '../src/services/aiProviders';
import {
  buildSharedTransactionPrompt,
  claimShareProcessing,
  consumeDeferredSharePayload,
  consumePendingShare,
  getShareOutcome,
  markShareOutcome,
  recordShareHistoryStart,
  subscribePendingShare,
  syncPendingShareFromNative,
  updateShareHistoryEntry,
  type SharedIntentPayload,
} from '../src/services/shareIntent';
import {
  executeMobilePendingAction,
  runMobileAgentTurn,
  type MobileExecutedTool,
  type MobilePendingAction,
  type MobileSuggestedAccountSpec,
} from '../src/services/aiAgent';
import { describeMobileToolActivity } from '../src/services/localAiTools';
import { errorMessage } from '../src/lib/notify';

const MAX_CHAT_IMAGES = 3;

interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: AgentImageAttachment[];
  executedTools?: MobileExecutedTool[];
  pendingActions?: MobilePendingAction[];
  resolvedActionIds?: string[];
  skippedActionIds?: string[];
  postedDraftIds?: number[];
}

interface DraftedTxInfo {
  id: number;
  description: string;
  status: 'DRAFT' | 'COMPLETED';
}

const WRITE_TX_TOOLS = new Set([
  'quick_add_expense',
  'post_transaction',
  'create_transaction',
  'update_transaction',
]);

function extractDraftTransactions(tools?: MobileExecutedTool[]): DraftedTxInfo[] {
  if (!tools?.length) return [];
  const out: DraftedTxInfo[] = [];
  const seen = new Set<number>();
  for (const tool of tools) {
    if (
      tool.isError ||
      (tool.access !== 'write:transactions' && !WRITE_TX_TOOLS.has(tool.tool)) ||
      !tool.result ||
      typeof tool.result !== 'object'
    ) {
      continue;
    }
    const res = tool.result as Record<string, unknown>;
    const createdObj =
      res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
    const status = String(res.status ?? createdObj?.status ?? 'DRAFT').toUpperCase();
    if (status === 'VOIDED') continue;
    const rawId = Number(res.id ?? createdObj?.id);
    if (!Number.isFinite(rawId) || rawId <= 0 || seen.has(rawId)) continue;
    seen.add(rawId);
    const description = String(
      res.description ?? createdObj?.description ?? tool.arguments?.description ?? tool.label ?? 'Draft entry',
    );
    out.push({
      id: rawId,
      description,
      status: status === 'COMPLETED' ? 'COMPLETED' : 'DRAFT',
    });
  }
  return out;
}

const QUICK_ACTIONS = [
  {
    title: 'Log ₹240 coffee',
    icon: 'cafe-outline' as const,
    prompt: 'Record ₹240 coffee expense',
  },
  {
    title: 'Net worth breakdown',
    icon: 'pie-chart-outline' as const,
    prompt: 'What is my net worth breakdown?',
  },
  {
    title: 'Safe to spend',
    icon: 'wallet-outline' as const,
    prompt: 'How much is safe to spend?',
  },
  {
    title: 'Default account rule',
    icon: 'bulb-outline' as const,
    prompt: 'Remember to use Cash when no account is specified',
  },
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
  onQuickCreateAccount?: (spec: MobileSuggestedAccountSpec) => Promise<void>;
  onApprove: (
    finalAction: MobilePendingAction,
    rememberAccountName?: string,
  ) => void;
  onSkip: () => void;
}

function MobileSuggestedAccountsCard({
  action,
  existingAccountNames,
  dynamicCategories,
  writeMode,
  done,
  skipped,
  loading,
  disabled,
  paymentAccounts,
  expenseAccounts,
  onCreateCategory,
  onCreateAccount,
  onRunFollowUp,
  onSkip,
}: {
  action: MobilePendingAction;
  existingAccountNames: Set<string>;
  dynamicCategories: Category[];
  writeMode: 'DRAFT' | 'DIRECT';
  done: boolean;
  skipped: boolean;
  loading: boolean;
  disabled: boolean;
  paymentAccounts: Account[];
  expenseAccounts: Account[];
  onCreateCategory: (name: string, type: string) => Promise<void>;
  onCreateAccount: (spec: MobileSuggestedAccountSpec, extraPayload?: Partial<AccountInputPayload>) => Promise<void>;
  onRunFollowUp: (
    followUp: NonNullable<MobilePendingAction['followUpAction']>,
    finalAction: MobilePendingAction,
    rememberAccountName?: string,
  ) => void;
  onSkip: () => void;
}) {
  const { colors } = useTheme();
  const [specs, setSpecs] = useState<MobileSuggestedAccountSpec[]>(action.suggestedAccounts ?? []);
  const [createdNames, setCreatedNames] = useState<string[]>([]);
  const [creatingIdx, setCreatingIdx] = useState<number | null>(null);
  const [termsByIdx, setTermsByIdx] = useState<Record<number, CategoryAccountTerms>>({});

  const allCreated =
    specs.length > 0 &&
    specs.every(
      (s) =>
        createdNames.includes(s.name.toLowerCase()) ||
        existingAccountNames.has(s.name.toLowerCase()),
    );

  const updateSpec = (idx: number, patch: Partial<MobileSuggestedAccountSpec>) => {
    setSpecs((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  if (skipped) {
    return (
      <Text variant="caption" tone="muted">
        Skipped account creation
      </Text>
    );
  }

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
      <View style={styles.inlineRowBetween}>
        <Text variant="label">Create missing account</Text>
        <Chip label="Prefilled" compact selected />
      </View>

      {specs.map((spec, idx) => {
        const isCreated =
          createdNames.includes(spec.name.toLowerCase()) ||
          existingAccountNames.has(spec.name.toLowerCase());
        const resolvedSubType = spec.subType?.trim() || '';
        const terms = termsByIdx[idx] ?? EMPTY_CATEGORY_TERMS;
        const kind = accountCategoryKind(spec.type, resolvedSubType);
        const openingStr =
          spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
            ? String(spec.openingBalance)
            : '';

        return (
          <View
            key={idx}
            style={[
              styles.suggestItemCard,
              { backgroundColor: alpha(colors.card, 0.85), borderColor: colors.border },
            ]}
          >
            <SuggestedAccountEditor
              spec={spec}
              dynamicCategories={dynamicCategories}
              terms={terms}
              disabled={isCreated}
              onChange={(patch) => updateSpec(idx, patch)}
              onTermsChange={(nextTerms) => setTermsByIdx((prev) => ({ ...prev, [idx]: nextTerms }))}
              onCreateCategory={onCreateCategory}
            />

            {isCreated ? (
              <Chip label={`${spec.name} created`} icon="checkmark-circle" compact selected />
            ) : (
              <Button
                label={`Create ${spec.name || 'Account'} (${spec.type})`}
                size="sm"
                icon="add"
                loading={creatingIdx === idx}
                disabled={creatingIdx !== null || !spec.name.trim()}
                onPress={async () => {
                  setCreatingIdx(idx);
                  try {
                    const extraPayload = termsToAccountPayload(kind, terms, {
                      openingBalance: openingStr,
                    });
                    await onCreateAccount(
                      { ...spec, subType: resolvedSubType || spec.subType },
                      extraPayload,
                    );
                    setCreatedNames((prev) => [...prev, spec.name.toLowerCase()]);
                  } finally {
                    setCreatingIdx(null);
                  }
                }}
              />
            )}
          </View>
        );
      })}

      {action.followUpAction && allCreated ? (
        <MobileActionCard
          action={{
            id: `${action.id}-followup`,
            tool: action.followUpAction.tool,
            label: action.followUpAction.label,
            arguments: action.followUpAction.arguments,
          }}
          writeMode={writeMode}
          done={done}
          skipped={false}
          loading={loading}
          disabled={disabled}
          paymentAccounts={paymentAccounts}
          expenseAccounts={expenseAccounts}
          onApprove={(finalAction, rememberAccountName) =>
            onRunFollowUp(action.followUpAction!, finalAction, rememberAccountName)
          }
          onSkip={onSkip}
        />
      ) : !allCreated ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Button label="Dismiss" size="sm" variant="ghost" onPress={onSkip} />
        </View>
      ) : null}
    </View>
  );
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
  onQuickCreateAccount,
  onApprove,
  onSkip,
}: MobileActionCardProps) {
  const { colors } = useTheme();
  const isQuickExpense = action.tool === 'quick_add_expense';
  const args = action.arguments ?? {};
  const initialPaid = String(args.paid_from ?? args.paidFrom ?? '').trim();
  const initialCategory = String(args.category ?? '').trim();
  const matchedInitialPaid = useMemo(
    () => matchAccountName(paymentAccounts, initialPaid),
    [paymentAccounts, initialPaid],
  );
  const matchedInitialCategory = useMemo(
    () => matchAccountName(expenseAccounts, initialCategory),
    [expenseAccounts, initialCategory],
  );

  const [paidFrom, setPaidFrom] = useState<string>(
    () => matchedInitialPaid || initialPaid,
  );
  const [category, setCategory] = useState<string>(
    () => matchedInitialCategory || initialCategory,
  );
  const [editingPaid, setEditingPaid] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [rememberDefault, setRememberDefault] = useState(false);
  const [creatingMissing, setCreatingMissing] = useState<'paid' | 'cat' | null>(null);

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
              {initialPaid && !matchedInitialPaid && onQuickCreateAccount ? (
                <Button
                  label={`Create "${initialPaid}" account`}
                  size="sm"
                  variant="tonal"
                  icon="add"
                  loading={creatingMissing === 'paid'}
                  disabled={creatingMissing !== null}
                  onPress={async () => {
                    setCreatingMissing('paid');
                    try {
                      await onQuickCreateAccount({
                        name: initialPaid,
                        type: /card|loan/i.test(initialPaid) ? 'LIABILITY' : 'ASSET',
                        subType: /card/i.test(initialPaid)
                          ? 'Credit Card'
                          : /cash/i.test(initialPaid)
                            ? 'Cash'
                            : 'Bank',
                      });
                      setPaidFrom(initialPaid);
                      setEditingPaid(false);
                    } finally {
                      setCreatingMissing(null);
                    }
                  }}
                />
              ) : null}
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
              {initialCategory && !matchedInitialCategory && onQuickCreateAccount ? (
                <Button
                  label={`Create "${initialCategory}" category`}
                  size="sm"
                  variant="tonal"
                  icon="add"
                  loading={creatingMissing === 'cat'}
                  disabled={creatingMissing !== null}
                  onPress={async () => {
                    setCreatingMissing('cat');
                    try {
                      await onQuickCreateAccount({
                        name: initialCategory,
                        type: 'EXPENSE',
                        subType: initialCategory,
                      });
                      setCategory(initialCategory);
                      setEditingCategory(false);
                    } finally {
                      setCreatingMissing(null);
                    }
                  }}
                />
              ) : null}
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

function TypingPulseDots({ color, reduceMotion }: { color: string; reduceMotion: boolean }) {
  return (
    <View style={styles.typingDotsRow}>
      {[0, 1, 2].map((index) => (
        <TypingDot key={index} color={color} delayMs={index * 160} reduceMotion={reduceMotion} />
      ))}
    </View>
  );
}

function TypingDot({
  color,
  delayMs,
  reduceMotion,
}: {
  color: string;
  delayMs: number;
  reduceMotion: boolean;
}) {
  const pulse = useSharedValue(0.35);

  useEffect(() => {
    if (reduceMotion) {
      pulse.value = 0.85;
      return;
    }
    pulse.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(withTiming(1, { duration: 420 }), withTiming(0.3, { duration: 420 })),
        -1,
        false,
      ),
    );
  }, [delayMs, pulse, reduceMotion]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.8 + pulse.value * 0.3 }],
  }));

  return <Animated.View style={[styles.typingDot, { backgroundColor: color }, animStyle]} />;
}

export default function AiAgentScreen() {
  const { colors, dark, fonts, shadow, reduceMotion } = useTheme();
  const inputMetrics = useScaledTextMetrics('body');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { isLocalMode } = useAuth();
  const scrollRef = useRef<FlatList<ChatBubble>>(null);
  const composerInputRef = useRef<TextInput>(null);

  const { data: accounts = [] } = useGetAccounts();
  const { data: dynamicCategories = [] } = useGetCategories();
  const addAccount = useAddAccount();
  const addCategory = useAddCategory();
  const approveTx = useApproveTransaction();
  const paymentAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'ASSET' || a.type === 'LIABILITY'),
    [accounts],
  );
  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'EXPENSE'),
    [accounts],
  );
  const existingAccountNames = useMemo(
    () => new Set(accounts.map((a) => a.name.toLowerCase())),
    [accounts],
  );

  const [engineInfo, setEngineInfo] = useState<ActiveAiParserInfo | null>(null);
  const [engineConfig, setEngineConfig] = useState<AiEngineConfig | null>(null);
  const [memories, setMemories] = useState<string[]>([]);

  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Ask fynd.money AI to record expenses, check budgets, inspect balances, or save default rules (like which bank account to use automatically).',
    },
  ]);
  const visibleMessages = useMemo(() => messages.filter((msg) => msg.id !== 'welcome'), [messages]);
  const [draft, setDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<AgentImageAttachment[]>([]);
  const [attachingImage, setAttachingImage] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ uri: string; title?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState('Thinking…');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [postingDraftId, setPostingDraftId] = useState<number | null>(null);
  const handledShareIdsRef = useRef<Set<string>>(new Set());
  const sendingRef = useRef(false);
  const messagesRef = useRef(messages);

  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const refreshEngineAndMemories = useCallback(() => {
    void Promise.all([getActiveAiParserInfo(), getActiveAiConfig(), getAiMemories()]).then(
      ([info, cfg, savedMems]) => {
        setEngineInfo(info);
        setEngineConfig(cfg);
        setMemories(savedMems);
      },
    );
    void syncAiSettingsFromServer()
      .then((res) => {
        if (!res.synced) return;
        return Promise.all([getActiveAiParserInfo(), getActiveAiConfig(), getAiMemories()]).then(
          ([info, cfg, savedMems]) => {
            setEngineInfo(info);
            setEngineConfig(cfg);
            setMemories(savedMems);
          },
        );
      })
      .catch(() => undefined);
  }, []);

  const attachPickedFiles = useCallback(
    async (files: MobilePickedFile[]) => {
      if (!files.length) return;
      const room = Math.max(0, MAX_CHAT_IMAGES - pendingImages.length);
      if (room <= 0) {
        snackbar.show({ message: `Up to ${MAX_CHAT_IMAGES} images per message.`, tone: 'default' });
        return;
      }
      const candidates = files.filter((f) => isImageAttachment(f.mimeType, f.name)).slice(0, room);
      if (candidates.length === 0) {
        snackbar.show({ message: 'Pick an image receipt or bill photo.', tone: 'default' });
        return;
      }
      setAttachingImage(true);
      try {
        const next: AgentImageAttachment[] = [];
        for (const file of candidates) {
          const base64 = await readFileAsBase64(file.uri);
          if (!base64) continue;
          next.push({
            uri: file.uri,
            mimeType: file.mimeType || 'image/jpeg',
            base64,
            name: file.name,
            size: file.size,
          });
        }
        if (next.length > 0) {
          setPendingImages((prev) => [...prev, ...next].slice(0, MAX_CHAT_IMAGES));
        }
      } catch (err) {
        snackbar.show({ message: errorMessage(err, 'Could not read that image'), tone: 'expense' });
      } finally {
        setAttachingImage(false);
      }
    },
    [pendingImages.length, snackbar],
  );

  const invalidateLedger = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['splits'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
    void queryClient.invalidateQueries({ queryKey: ['goals'] });
  }, [queryClient]);

  const dispatchTurn = useCallback(
    async (
      prompt: string,
      imagesToSend: AgentImageAttachment[],
      options?: {
        writeModeOverride?: 'DRAFT' | 'DIRECT';
        writePolicyOverride?: 'AUTO' | 'CONFIRM';
        clearComposer?: boolean;
      },
    ) => {
      if ((!prompt && imagesToSend.length === 0) || sendingRef.current) return;

      const userMsg: ChatBubble = {
        id: `user_${Date.now()}`,
        role: 'user',
        content: prompt,
        ...(imagesToSend.length > 0 ? { images: imagesToSend } : {}),
      };
      const nextHistory = [...messagesRef.current, userMsg];
      messagesRef.current = nextHistory;
      setMessages(nextHistory);
      if (options?.clearComposer) {
        setDraft('');
        setPendingImages([]);
      }
      sendingRef.current = true;
      setSending(true);
      setStatusText(
        imagesToSend.length > 0
          ? 'Reading your uploaded screenshot…'
          : 'Understanding your request…',
      );

      try {
        const apiMessages = nextHistory
          .filter((m) => m.id !== 'welcome')
          .map((m) => ({
            role: m.role,
            content: m.content,
            ...(m.images?.length ? { images: m.images } : {}),
          }));
        const result = await runMobileAgentTurn(
          apiMessages,
          (status) => {
            setStatusText(status);
          },
          options?.writeModeOverride || options?.writePolicyOverride
            ? {
                ...(options.writeModeOverride ? { writeMode: options.writeModeOverride } : {}),
                ...(options.writePolicyOverride ? { writePolicy: options.writePolicyOverride } : {}),
              }
            : undefined,
        );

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
        sendingRef.current = false;
        setSending(false);
      }
    },
    [invalidateLedger, snackbar],
  );

  const processSharedPayload = useCallback(
    async (shared: SharedIntentPayload) => {
      if (handledShareIdsRef.current.has(shared.id)) return;
      handledShareIdsRef.current.add(shared.id);

      const outcome = await getShareOutcome(shared.id);
      if (outcome?.status === 'drafted') {
        setMessages((prev) => [
          ...prev,
          {
            id: `share_done_${Date.now()}`,
            role: 'assistant',
            content: `${outcome.summary || 'Draft saved by fynd.money AI'}. ${outcome.message || 'Check Activity Drafts to review or post it.'}`,
          },
        ]);
        invalidateLedger();
        return;
      }

      const claimed = await claimShareProcessing(shared.id);
      if (!claimed && outcome?.status === 'processing') {
        setStatusText('Finishing shared receipt draft in background…');
        return;
      }

      await recordShareHistoryStart(shared, 'foreground');

      setAttachingImage(true);
      const attachments: AgentImageAttachment[] = [];
      try {
        for (const file of shared.files.slice(0, MAX_CHAT_IMAGES)) {
          const base64 = await readFileAsBase64(file.uri);
          if (!base64) continue;
          attachments.push({
            uri: file.uri,
            mimeType: file.mimeType || 'image/jpeg',
            base64,
            name: file.name,
            size: file.size,
          });
        }
      } catch (err) {
        const readMsg = errorMessage(err, 'Could not read shared screenshot');
        await updateShareHistoryEntry(shared.id, {
          status: 'error',
          summary: 'Unreadable screenshot',
          message: readMsg,
          retryPayload: shared,
        });
        snackbar.show({
          message: readMsg,
          tone: 'expense',
        });
      } finally {
        setAttachingImage(false);
      }

      if (attachments.length === 0 && !shared.text) {
        await updateShareHistoryEntry(shared.id, {
          status: 'error',
          summary: 'Unreadable share',
          message: 'No readable image or text was included.',
          retryPayload: shared,
        });
        return;
      }

      const prompt = buildSharedTransactionPrompt(shared);
      const cfg = await getActiveAiConfig();
      const preset = getCloudProviderPreset(cfg.provider);
      const keyReady = preset.requiresApiKey
        ? Boolean(cfg.apiKey.trim())
        : Boolean(cfg.baseUrl.trim());

      if (!keyReady) {
        if (attachments.length > 0) {
          setPendingImages((prev) => [...prev, ...attachments].slice(0, MAX_CHAT_IMAGES));
        } else if (shared.text) {
          setDraft(shared.text);
        }
        const keyMsg = `Add your ${preset.shortLabel} API key in AI Settings so fynd.money AI can draft this shared item.`;
        await markShareOutcome(shared.id, { status: 'needs_input', message: keyMsg });
        await updateShareHistoryEntry(shared.id, {
          status: 'needs_input',
          summary: 'AI setup needed',
          message: keyMsg,
          retryPayload: shared,
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `err_share_${Date.now()}`,
            role: 'assistant',
            content: `Your shared ${attachments.length > 0 ? 'screenshot is attached below' : 'message is ready'}. Add your ${preset.shortLabel} API key in AI Settings so fynd.money AI can read it and draft the transaction automatically.`,
          },
        ]);
        return;
      }

      try {
        await dispatchTurn(prompt, attachments, {
          writeModeOverride: 'DRAFT',
          writePolicyOverride: 'AUTO',
        });
        await markShareOutcome(shared.id, {
          status: 'drafted',
          summary: 'Processed in fynd.money AI',
          message: 'Opened and processed in assistant chat.',
        });
        await updateShareHistoryEntry(shared.id, {
          status: 'drafted',
          summary: 'Processed in fynd.money AI',
          message: 'Opened and processed in assistant chat.',
          retryPayload: null,
        });
      } catch (err) {
        const msg = errorMessage(err, 'Could not process shared receipt');
        await markShareOutcome(shared.id, { status: 'error', message: msg });
        await updateShareHistoryEntry(shared.id, {
          status: 'error',
          summary: 'Processing failed',
          message: msg,
          retryPayload: shared,
        });
      }
    },
    [dispatchTurn, invalidateLedger, snackbar],
  );

  useFocusEffect(
    useCallback(() => {
      refreshEngineAndMemories();
      void consumePendingReceiptPhoto().then((res) => {
        if (res.files.length > 0) {
          void attachPickedFiles(res.files);
        }
      });

      if (!sendingRef.current) {
        const immediateShare = consumePendingShare();
        if (immediateShare) {
          void processSharedPayload(immediateShare);
        } else {
          void syncPendingShareFromNative().then(async () => {
            if (sendingRef.current) return;
            const syncedShare = consumePendingShare();
            if (syncedShare) {
              void processSharedPayload(syncedShare);
              return;
            }
            const deferredShare = await consumeDeferredSharePayload();
            if (deferredShare) {
              void processSharedPayload(deferredShare);
            }
          });
        }
      }
    }, [attachPickedFiles, processSharedPayload, refreshEngineAndMemories]),
  );

  useEffect(() => {
    const consumeIfIdle = () => {
      if (sendingRef.current) return;
      const incoming = consumePendingShare();
      if (incoming) {
        void processSharedPayload(incoming);
      }
    };
    const unsubscribe = subscribePendingShare(consumeIfIdle);
    if (!sending) {
      consumeIfIdle();
    }
    return unsubscribe;
  }, [processSharedPayload, sending]);

  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [messages.length, sending, statusText, pendingImages.length]);

  const handleResetChat = () => {
    setMessages((prev) => (prev.length > 0 ? [prev[0]] : []));
    setDraft('');
    setPendingImages([]);
  };

  const handlePickGallery = async () => {
    if (attachingImage || sending) return;
    const room = Math.max(1, MAX_CHAT_IMAGES - pendingImages.length);
    const res = await pickGalleryImages(room);
    if (res.rejectedReason) {
      snackbar.show({ message: res.rejectedReason, tone: 'default' });
    }
    if (res.files.length > 0) {
      await attachPickedFiles(res.files);
    }
  };

  const handleTakePhoto = async () => {
    if (attachingImage || sending) return;
    const res = await captureReceiptPhoto();
    if (res.rejectedReason) {
      snackbar.show({ message: res.rejectedReason, tone: 'default' });
    }
    if (res.files.length > 0) {
      await attachPickedFiles(res.files);
    }
  };

  const draftFromSuggestion = (prompt: string) => {
    setDraft(prompt);
    setTimeout(() => {
      composerInputRef.current?.focus();
    }, 40);
  };

  const handleSend = async (overrideText?: string) => {
    const imagesToSend = overrideText ? [] : pendingImages;
    const rawPrompt = (overrideText ?? draft).trim();
    if ((!rawPrompt && imagesToSend.length === 0) || sending) return;

    const prompt =
      rawPrompt ||
      (imagesToSend.length === 1
        ? 'Please read this receipt or screenshot, ask any quick clarifying questions if anything is unclear, and prepare a draft transaction.'
        : 'Please read these receipts/images, ask any clarifying questions if needed, and prepare draft transactions.');

    await dispatchTurn(prompt, imagesToSend, { clearComposer: !overrideText });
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

  const handleCreateCategory = async (name: string, type: string) => {
    try {
      await addCategory.mutateAsync({ name: name.trim(), type });
      snackbar.show({ message: `Category "${name.trim()}" created`, tone: 'income' });
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not create category'), tone: 'expense' });
      throw error;
    }
  };

  const handleCreateSuggestedAccount = async (
    spec: MobileSuggestedAccountSpec,
    extraPayload?: Partial<AccountInputPayload>,
  ) => {
    try {
      await addAccount.mutateAsync({
        name: spec.name.trim(),
        type: spec.type,
        subType: spec.subType?.trim() || undefined,
        openingBalance:
          spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
            ? String(spec.openingBalance)
            : undefined,
        ...(extraPayload ?? {}),
      });
      invalidateLedger();
      snackbar.show({ message: `Created ${spec.name.trim()} (${spec.type})`, tone: 'income' });
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not create account'), tone: 'expense' });
      throw error;
    }
  };

  const handlePostDraft = async (bubbleId: string, txId: number) => {
    if (postingDraftId !== null) return;
    setPostingDraftId(txId);
    try {
      await approveTx.mutateAsync(txId);
      invalidateLedger();
      setMessages((prev) =>
        prev.map((bubble) =>
          bubble.id === bubbleId
            ? { ...bubble, postedDraftIds: [...(bubble.postedDraftIds ?? []), txId] }
            : bubble,
        ),
      );
      snackbar.show({ message: 'Posted to main ledger', tone: 'income' });
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not post draft'), tone: 'expense' });
    } finally {
      setPostingDraftId(null);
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

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <AppBar
        title="fynd.money AI"
        subtitle={
          engineInfo?.ready
            ? `${engineConfig?.model || engineInfo.label} · ${engineConfig?.writeMode === 'DIRECT' ? 'Direct' : 'Draft'}`
            : 'Tap settings to connect key'
        }
        onBack={() => router.back()}
        actions={
          <View style={styles.headerActions}>
            {messages.length > 1 ? (
              <IconButton
                icon="add-circle-outline"
                label="New chat"
                onPress={handleResetChat}
              />
            ) : null}
            <IconButton
              icon="time-outline"
              label="Share history"
              onPress={() => router.push('/automation/share-history')}
            />
            <IconButton
              icon={memories.length > 0 ? 'bookmark' : 'bookmark-outline'}
              label="Saved memories"
              onPress={() => router.push('/automation/memories')}
            />
            <IconButton
              icon="options-outline"
              label="Configure AI engine"
              onPress={() => router.push('/automation/settings')}
            />
          </View>
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
      >
        <FlatList
          ref={scrollRef}
          style={styles.flex}
          data={visibleMessages}
          keyExtractor={(item) => item.id}
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={[
            styles.chatContent,
            messages.length === 1 && !sending ? styles.emptyChatContent : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            messages.length === 1 && !sending ? (
            <View style={styles.emptyHero}>
              <View style={styles.heroHeader}>
                <View
                  style={[
                    styles.heroOrbRing,
                    {
                      backgroundColor: alpha(colors.primary, 0.1),
                      borderColor: alpha(colors.primary, 0.22),
                    },
                  ]}
                >
                  <AiMark size={28} color={colors.primaryStrong} />
                </View>
                <Text variant="h2" style={styles.heroTitle}>
                  How can I help with your money?
                </Text>
                <Text variant="body" tone="muted" style={styles.heroSubtitle}>
                  Log entries, scan receipts, or check your balances.
                </Text>
              </View>

              {!engineInfo?.ready ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/automation/engine-cloud')}
                  style={({ pressed }) => [
                    styles.setupChip,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.primary, 0.35),
                    },
                  ]}
                >
                  <Ionicons name="key-outline" size={16} color={colors.primaryStrong} />
                  <Text variant="label" style={{ flex: 1 }}>
                    Connect an API key to start
                  </Text>
                  <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
                </Pressable>
              ) : null}

              <View style={styles.promptGrid}>
                {QUICK_ACTIONS.map((item) => (
                  <Pressable
                    key={item.title}
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                    unstable_pressDelay={0}
                    pressRetentionOffset={8}
                    onPress={() => draftFromSuggestion(item.prompt)}
                    android_ripple={{ color: colors.borderStrong }}
                    style={({ pressed }) => [
                      styles.promptChipCard,
                      {
                        backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                        borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                      },
                    ]}
                  >
                    <Ionicons name={item.icon} size={17} color={colors.primaryStrong} />
                    <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {item.title}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Scan a receipt photo"
                  onPress={() => void handleTakePhoto()}
                  style={({ pressed }) => [
                    styles.promptChipCard,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                    },
                  ]}
                >
                  <Ionicons name="camera-outline" size={17} color={colors.primaryStrong} />
                  <Text variant="label" numberOfLines={1}>
                    Scan receipt
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Upload receipt image"
                  onPress={() => void handlePickGallery()}
                  style={({ pressed }) => [
                    styles.promptChipCard,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                    },
                  ]}
                >
                  <Ionicons name="image-outline" size={17} color={colors.primaryStrong} />
                  <Text variant="label" numberOfLines={1}>
                    Upload receipt
                  </Text>
                </Pressable>
              </View>
            </View>
            ) : null
          }
          renderItem={({ item: msg }) => {
            const isUser = msg.role === 'user';
            return (
              <Animated.View
                key={msg.id}
                entering={reduceMotion ? undefined : FadeInDown.duration(170).easing(EASE_OUT_FN)}
                style={[styles.bubbleWrap, isUser ? styles.bubbleRight : styles.bubbleLeft]}
              >
                {isUser ? (
                  <View
                    style={[
                      styles.userBubbleCard,
                      {
                        backgroundColor: colors.surfaceStrong,
                        borderColor: alpha(colors.foreground, dark ? 0.12 : 0.08),
                      },
                    ]}
                  >
                    {msg.images && msg.images.length > 0 ? (
                      <View style={styles.bubbleImageGrid}>
                        {msg.images.map((img, idx) => (
                          <Pressable
                            key={`${msg.id}-img-${idx}`}
                            accessibilityRole="imagebutton"
                            accessibilityLabel={`Preview uploaded receipt ${idx + 1}`}
                            onPress={() =>
                              setPreviewImage({
                                uri: img.uri,
                                title: img.name || `Receipt image ${idx + 1}`,
                              })
                            }
                            style={({ pressed }) => [
                              styles.bubbleImageWrap,
                              {
                                borderColor: colors.borderStrong,
                                opacity: pressed ? 0.85 : 1,
                              },
                            ]}
                          >
                            <Image
                              source={{ uri: img.uri }}
                              style={styles.bubbleImageThumb}
                              resizeMode="cover"
                            />
                            <View style={styles.bubbleImageBadge}>
                              <Ionicons name="expand-outline" size={11} color="#FFFFFF" />
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                    <ChatMarkdown content={msg.content} />
                  </View>
                ) : (
                  <View style={styles.assistantTurn}>
                    <View style={styles.assistantMeta}>
                      <View
                        style={[
                          styles.assistantDot,
                          {
                            backgroundColor: alpha(colors.primary, 0.14),
                            borderColor: alpha(colors.primary, 0.25),
                          },
                        ]}
                      >
                        <AiMark size={13} color={colors.primaryStrong} />
                      </View>
                      <Text variant="caption" tone="muted" style={{ fontWeight: '600' }}>
                        fynd.money AI
                      </Text>
                    </View>
                    <ChatMarkdown content={msg.content} />

                  {msg.id.startsWith('err_') &&
                  /ai settings|api key|image input|vision/i.test(msg.content) ? (
                    <View style={{ marginTop: space.xs }}>
                      <Button
                        label="Open AI Settings"
                        icon="options-outline"
                        size="sm"
                        variant="tonal"
                        onPress={() => router.push('/automation/engine-cloud')}
                      />
                    </View>
                  ) : null}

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

                  {extractDraftTransactions(msg.executedTools).map((draftTx) => {
                    const posted =
                      draftTx.status === 'COMPLETED' ||
                      Boolean(msg.postedDraftIds?.includes(draftTx.id));
                    return (
                      <Pressable
                        key={`draft-${draftTx.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${draftTx.description}`}
                        onPress={() => router.push(`/edit-transaction/${draftTx.id}`)}
                        android_ripple={{ color: alpha(colors.primary, 0.14) }}
                        style={({ pressed }) => [
                          styles.draftBanner,
                          {
                            backgroundColor: alpha(colors.primary, 0.08),
                            borderColor: alpha(colors.primary, 0.28),
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <View style={styles.flex}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
                              {draftTx.description}
                            </Text>
                            <Ionicons name="chevron-forward" size={14} color={colors.primaryStrong} />
                          </View>
                          <Text variant="caption" tone="muted">
                            {posted
                              ? 'Posted to ledger · Tap to review'
                              : 'Saved in Drafts · Tap to edit & post'}
                          </Text>
                        </View>
                        {posted ? (
                          <Chip
                            label="Posted"
                            icon="checkmark-circle"
                            compact
                            selected
                            onPress={() => router.push(`/edit-transaction/${draftTx.id}`)}
                          />
                        ) : (
                          <Button
                            label="Post"
                            size="sm"
                            icon="checkmark"
                            loading={postingDraftId === draftTx.id}
                            disabled={postingDraftId !== null}
                            onPress={() => void handlePostDraft(msg.id, draftTx.id)}
                          />
                        )}
                      </Pressable>
                    );
                  })}

                  {msg.pendingActions?.map((action) =>
                    action.tool === 'suggest_create_account' ? (
                      <MobileSuggestedAccountsCard
                        key={action.id}
                        action={action}
                        existingAccountNames={existingAccountNames}
                        dynamicCategories={dynamicCategories}
                        writeMode={engineConfig?.writeMode ?? 'DRAFT'}
                        done={Boolean(msg.resolvedActionIds?.includes(action.id))}
                        skipped={Boolean(msg.skippedActionIds?.includes(action.id))}
                        loading={runningActionId === action.id}
                        disabled={Boolean(runningActionId)}
                        paymentAccounts={paymentAccounts}
                        expenseAccounts={expenseAccounts}
                        onCreateCategory={handleCreateCategory}
                        onCreateAccount={handleCreateSuggestedAccount}
                        onRunFollowUp={(followUp, finalAction, rememberAccountName) =>
                          void handleApproveAction(
                            msg.id,
                            { ...action, tool: followUp.tool, arguments: finalAction.arguments },
                            rememberAccountName,
                          )
                        }
                        onSkip={() => handleSkipAction(msg.id, action.id)}
                      />
                    ) : (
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
                        onQuickCreateAccount={handleCreateSuggestedAccount}
                        onApprove={(updatedAction, rememberAccountName) =>
                          void handleApproveAction(msg.id, updatedAction, rememberAccountName)
                        }
                        onSkip={() => handleSkipAction(msg.id, action.id)}
                      />
                    ),
                  )}
                  </View>
                )}
              </Animated.View>
            );
          }}
          ListFooterComponent={
            sending ? (
            <Animated.View
              entering={reduceMotion ? undefined : FadeInDown.duration(160).easing(EASE_OUT_FN)}
              style={[styles.bubbleWrap, styles.bubbleLeft]}
            >
              <View style={styles.thinkingRow}>
                <View
                  style={[
                    styles.assistantDot,
                    {
                      backgroundColor: alpha(colors.primary, 0.14),
                      borderColor: alpha(colors.primary, 0.25),
                    },
                  ]}
                >
                  <AiMark size={13} color={colors.primaryStrong} />
                </View>
                <TypingPulseDots color={colors.primaryStrong} reduceMotion={reduceMotion} />
                <Text variant="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {statusText}
                </Text>
              </View>
            </Animated.View>
            ) : null
          }
        />

        <View
          style={[
            styles.composer,
            {
              backgroundColor: colors.background,
              borderTopColor: alpha(colors.foreground, dark ? 0.08 : 0.06),
              paddingBottom: Math.max(insets.bottom, space.sm),
            },
          ]}
        >
          {pendingImages.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.previewTray}
              style={styles.previewTrayScroll}
            >
              {pendingImages.map((img, idx) => (
                <View key={`${img.uri}-${idx}`} style={styles.previewThumbWrap}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Preview attached image ${idx + 1}`}
                    onPress={() => setPreviewImage({ uri: img.uri, title: img.name || 'Receipt' })}
                    style={[styles.previewThumbBox, { borderColor: alpha(colors.primary, 0.35) }]}
                  >
                    <Image source={{ uri: img.uri }} style={styles.previewThumbImg} resizeMode="cover" />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove attached image ${idx + 1}`}
                    hitSlop={8}
                    onPress={() =>
                      setPendingImages((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                    }
                    style={[styles.previewRemoveBtn, { backgroundColor: colors.expense }]}
                  >
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}

          <View
            style={[
              styles.inputPill,
              {
                backgroundColor: colors.card,
                borderColor:
                  pendingImages.length > 0
                    ? alpha(colors.primary, 0.35)
                    : alpha(colors.foreground, dark ? 0.14 : 0.08),
              },
              shadow(1),
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take receipt photo"
              disabled={sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES}
              onPress={() => void handleTakePhoto()}
              hitSlop={4}
              style={({ pressed }) => [
                styles.attachIconBtn,
                {
                  backgroundColor: colors.surfaceStrong,
                  opacity:
                    sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES
                      ? 0.4
                      : pressed
                        ? 0.72
                        : 1,
                },
              ]}
            >
              <Ionicons name="camera-outline" size={18} color={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Upload receipt or bill image"
              disabled={sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES}
              onPress={() => void handlePickGallery()}
              hitSlop={4}
              style={({ pressed }) => [
                styles.attachIconBtn,
                {
                  backgroundColor: colors.surfaceStrong,
                  opacity:
                    sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES
                      ? 0.4
                      : pressed
                        ? 0.72
                        : 1,
                },
              ]}
            >
              <Ionicons name="image-outline" size={18} color={colors.foreground} />
            </Pressable>
            <TextInput
              ref={composerInputRef}
              value={draft}
              onChangeText={setDraft}
              placeholder={
                pendingImages.length > 0
                  ? 'Add a note about this receipt (optional)…'
                  : 'Ask anything, log expense, or upload receipt…'
              }
              placeholderTextColor={colors.mutedForeground}
              multiline
              style={[
                styles.input,
                {
                  color: colors.foreground,
                  fontSize: inputMetrics.fontSize,
                  ...(fonts.regular ? { fontFamily: fonts.regular } : null),
                },
              ]}
              returnKeyType="send"
              onSubmitEditing={() => void handleSend()}
            />
            {draft.length > 0 && !sending ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear message draft"
                onPress={() => setDraft('')}
                hitSlop={6}
                style={styles.clearDraftBtn}
              >
                <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              unstable_pressDelay={0}
              pressRetentionOffset={8}
              disabled={(!draft.trim() && pendingImages.length === 0) || sending}
              onPress={() => void handleSend()}
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor:
                    (!draft.trim() && pendingImages.length === 0) || sending
                      ? colors.surfaceStrong
                      : pressed
                        ? alpha(colors.primarySolid, 0.85)
                        : colors.primarySolid,
                },
              ]}
            >
              <Ionicons
                name="arrow-up"
                size={18}
                color={
                  (!draft.trim() && pendingImages.length === 0) || sending
                    ? colors.mutedForeground
                    : colors.onPrimary
                }
              />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ReceiptPreviewModal
        visible={previewImage !== null}
        uri={previewImage?.uri ?? null}
        title={previewImage?.title}
        onClose={() => setPreviewImage(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  chatContent: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.lg,
    gap: space.md,
  },
  emptyChatContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: space.xl,
  },
  emptyHero: {
    alignItems: 'center',
    gap: space.lg,
  },
  heroHeader: {
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
  },
  heroOrbRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  setupChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    width: '100%',
  },
  promptGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    width: '100%',
  },
  promptChipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    width: '48.5%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 4,
  },
  bubbleImageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginBottom: space.xs,
  },
  bubbleImageWrap: {
    width: 96,
    height: 96,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  bubbleImageThumb: {
    width: '100%',
    height: '100%',
  },
  bubbleImageBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  typingDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 2,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  previewTrayScroll: {
    flexGrow: 0,
    marginBottom: space.xs,
  },
  previewTray: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: 2,
    paddingTop: 4,
  },
  previewThumbWrap: {
    position: 'relative',
  },
  previewThumbBox: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  previewThumbImg: {
    width: '100%',
    height: '100%',
  },
  previewRemoveBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    textAlign: 'center',
  },
  heroSubtitle: {
    textAlign: 'center',
    maxWidth: 320,
  },
  setupBanner: {
    width: '100%',
    gap: space.sm,
    marginTop: space.xs,
  },
  setupBannerText: {
    gap: 2,
  },
  suggestionList: {
    width: '100%',
    gap: space.sm,
    marginTop: space.xs,
  },
  suggestionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    paddingHorizontal: space.md + 2,
    paddingVertical: space.md,
    overflow: 'hidden',
  },
  suggestionIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  suggestionText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  quickBarWrap: {
    flexGrow: 0,
  },
  quickBar: {
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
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
  userBubbleCard: {
    maxWidth: '82%',
    borderRadius: 20,
    borderBottomRightRadius: 6,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm + 4,
    gap: space.xs + 2,
  },
  assistantTurn: {
    width: '100%',
    gap: space.xs + 2,
    paddingVertical: 2,
  },
  assistantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    marginBottom: 2,
  },
  assistantDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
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
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
  },
  composer: {
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inputPill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    borderCurve: 'continuous',
    paddingLeft: space.md,
    paddingRight: 6,
    paddingVertical: 6,
  },
  clearDraftBtn: {
    width: 32,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 34,
    maxHeight: 110,
    paddingVertical: 6,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  draftBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs + 2,
    marginTop: space.xs,
  },
  suggestItemCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: space.sm,
    gap: space.xs,
  },
  newCategoryBox: {
    gap: space.xs,
    paddingTop: space.xs,
  },
});
