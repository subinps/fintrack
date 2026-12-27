import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppBar,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  InfoButton,
  SegmentedControl,
  SelectField,
  Sheet,
  SparkPulse,
  Text,
  useScaledTextMetrics,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useNativeBackHandler } from '../src/lib/navigationBack';
import { currencySymbol } from '../src/lib/money';

const EASE_OUT_FN = Easing.out(Easing.cubic);
import { useAlert } from '../src/context/AlertContext';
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
  estimateBase64Bytes,
  formatFileBytes,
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
  setAiAgentPreferences,
  syncAiSettingsFromServer,
  type AgentImageAttachment,
  type AiEngineConfig,
} from '../src/services/aiProviders';
import {
  buildSharedTransactionDisplayText,
  buildSharedTransactionPrompt,
  claimShareProcessing,
  cleanDisplayedUserPrompt,
  consumeDeferredSharePayload,
  consumePendingShare,
  getShareHistory,
  getShareOutcome,
  isShareActiveInFlight,
  markShareOutcome,
  recordShareHistoryStart,
  resetShareClaim,
  subscribePendingShare,
  syncPendingShareFromNative,
  updateShareHistoryEntry,
  type ShareHistoryEntry,
  type SharedIntentPayload,
} from '../src/services/shareIntent';
import {
  clearChatThreads,
  createChatThreadId,
  deleteChatThread,
  deriveLatestThreadStatus,
  findChatThreadByShareId,
  getChatThread,
  getChatThreads,
  isThreadFinished,
  shareChatId,
  subscribeChatThreads,
  updateChatThreadMeta,
  upsertChatThread,
  type ChatThread,
  type PersistedChatImage,
} from '../src/services/chatHistory';
import {
  cancelActiveChatTurn,
  getActiveChatSnapshot,
  getLiveMessagesForChat,
  runMobileChatTurnInBackground,
  setActiveChatDraft,
  setActiveChatPendingImages,
  setLastActiveChatId,
  setLiveMessagesForChat,
  subscribeActiveChat,
  subscribeActiveChatSettled,
} from '../src/services/activeAiChat';
import { aiSetupNoticeForSend } from '../src/services/aiSetupNotice';
import {
  executeMobilePendingAction,
  extractMobileActionConfirmation,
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
  createdAt?: number;
  images?: PersistedChatImage[];
  executedTools?: MobileExecutedTool[];
  pendingActions?: MobilePendingAction[];
  resolvedActionIds?: string[];
  skippedActionIds?: string[];
  postedDraftIds?: number[];
  isError?: boolean;
  errorDetails?: string;
  retryShareId?: string;
}

const WELCOME_BUBBLE: ChatBubble = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Ask fynd.money AI to record expenses, check budgets, inspect balances, or save default rules (like which bank account to use automatically).',
};

interface DraftedTxInfo {
  id: number;
  description: string;
  status: 'DRAFT' | 'COMPLETED';
  amount?: number;
  category?: string;
  paidFrom?: string;
}

function formatMessageTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function shortImageExt(mimeType?: string, name?: string): string {
  const src = `${name ?? ''} ${mimeType ?? ''}`.toLowerCase();
  if (src.includes('png')) return 'PNG';
  if (src.includes('webp')) return 'WEBP';
  if (src.includes('heic') || src.includes('heif')) return 'HEIC';
  return 'JPG';
}

const WRITE_TX_TOOLS = new Set([
  'quick_add_expense',
  'post_transaction',
  'create_transaction',
  'transfer_between_accounts',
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
    const args = (tool.arguments ?? {}) as Record<string, unknown>;
    const createdObj =
      res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
    const txObj =
      res.transaction && typeof res.transaction === 'object' ? (res.transaction as Record<string, unknown>) : null;
    const status = String(res.status ?? createdObj?.status ?? txObj?.status ?? 'DRAFT').toUpperCase();
    if (status === 'VOIDED') continue;
    const rawId = Number(res.id ?? res.transactionId ?? createdObj?.id ?? txObj?.id);
    if (!Number.isFinite(rawId) || rawId <= 0 || seen.has(rawId)) continue;
    seen.add(rawId);
    const description = String(
      res.description ??
        createdObj?.description ??
        txObj?.description ??
        args.description ??
        tool.label ??
        'Draft entry',
    );
    const rawAmount = Number(args.amount ?? res.amount ?? createdObj?.amount ?? txObj?.amount);
    const category =
      typeof args.category === 'string' && args.category.trim() ? args.category.trim() : undefined;
    const paidFromRaw = args.paid_from ?? args.paidFrom;
    const paidFrom =
      typeof paidFromRaw === 'string' && paidFromRaw.trim() ? paidFromRaw.trim() : undefined;
    out.push({
      id: rawId,
      description,
      status: status === 'COMPLETED' ? 'COMPLETED' : 'DRAFT',
      ...(Number.isFinite(rawAmount) && rawAmount > 0 ? { amount: rawAmount } : {}),
      ...(category ? { category } : {}),
      ...(paidFrom ? { paidFrom } : {}),
    });
  }
  return out;
}

function ledgerIconForTx(description: string, category?: string): React.ComponentProps<typeof Ionicons>['name'] {
  const hay = `${description} ${category ?? ''}`.toLowerCase();
  if (/coffee|cafe|food|dining|restaurant|swiggy|zomato|lunch|dinner|breakfast/.test(hay)) {
    return 'cafe-outline';
  }
  if (/uber|ola|fuel|petrol|train|flight|bus|metro|transport|travel/.test(hay)) {
    return 'car-outline';
  }
  if (/grocer|mart|blinkit|zepto|bigbasket/.test(hay)) {
    return 'cart-outline';
  }
  if (/rent|home|electric|bill|utility|wifi|broadband/.test(hay)) {
    return 'home-outline';
  }
  if (/transfer|self/.test(hay)) {
    return 'swap-horizontal-outline';
  }
  return 'receipt-outline';
}

interface ClassifiedChatError {
  badge: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  isCancel: boolean;
  showSettings: boolean;
}

function classifyChatError(message: string): ClassifiedChatError {
  const lower = message.toLowerCase();
  if (/^cancelled|request cancelled/.test(lower)) {
    return { badge: 'Cancelled', icon: 'stop-circle-outline', isCancel: true, showSettings: false };
  }
  if (/timed? ?out/.test(lower)) {
    return { badge: 'Timed out', icon: 'timer-outline', isCancel: false, showSettings: true };
  }
  if (/too large|http 413|payload/.test(lower)) {
    return { badge: 'Image too large', icon: 'resize-outline', isCancel: false, showSettings: false };
  }
  if (/does not support image|image input|vision/.test(lower)) {
    return { badge: 'Vision unsupported', icon: 'eye-off-outline', isCancel: false, showSettings: true };
  }
  if (/network error|network request failed|failed to fetch|offline|connection|econnreset|etimedout/.test(lower)) {
    return { badge: 'Network issue', icon: 'cloud-offline-outline', isCancel: false, showSettings: true };
  }
  if (/unauthorized|http 401|http 403|invalid.*key|api key.*reject/i.test(lower)) {
    return { badge: 'Key rejected', icon: 'key-outline', isCancel: false, showSettings: true };
  }
  if (/api key|404|model/.test(lower)) {
    return { badge: 'Setup / Model', icon: 'key-outline', isCancel: false, showSettings: true };
  }
  return { badge: 'Failed', icon: 'alert-circle-outline', isCancel: false, showSettings: false };
}

function imageByteSize(img: { size?: number; base64?: string }): number {
  if (typeof img.size === 'number' && Number.isFinite(img.size) && img.size > 0) return img.size;
  return estimateBase64Bytes(img.base64);
}

function buildQuickActions(symbol: string) {
  return [
    {
      title: `Log ${symbol}240 coffee`,
      subtitle: 'Quick expense entry',
      icon: 'cafe-outline' as const,
      prompt: `Record ${symbol}240 coffee expense`,
    },
    {
      title: 'Net worth',
      subtitle: 'Assets & liabilities',
      icon: 'pie-chart-outline' as const,
      prompt: 'What is my net worth breakdown?',
    },
  ] as const;
}

const SECONDARY_QUICK_CHIPS = [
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
  const { colors, currency, locale } = useTheme();
  const displaySymbol = currencySymbol(currency, locale);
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
        subtitle: 'Expense ledger',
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
    typeof args.amount === 'number' ? `${displaySymbol}${args.amount}` : '',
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
                label={missingCategory ? 'Choose expense ledger' : 'Change expense ledger'}
                placeholder="Select ledger…"
                value={category}
                options={categoryOptions}
                searchable={categoryOptions.length > 5}
                sheetTitle="Select expense ledger"
                onChange={(val) => {
                  setCategory(val);
                  setEditingCategory(false);
                }}
                disabled={loading || disabled}
              />
              {initialCategory && !matchedInitialCategory && onQuickCreateAccount ? (
                <Button
                  label={`Create "${initialCategory}" ledger`}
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
                Ledger: <Text variant="caption" style={{ fontWeight: '600' }}>{category}</Text>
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

      {!done && !skipped && action.confirmation ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: space.xs + 2,
            borderWidth: 1,
            borderColor: alpha(colors.expense, 0.35),
            backgroundColor: alpha(colors.expense, 0.08),
            borderRadius: radius.sm,
            padding: space.sm,
          }}
        >
          <Ionicons
            name="warning-outline"
            size={16}
            color={colors.expense}
            style={{ marginTop: 1 }}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label" color={colors.expense}>
              {action.confirmation.kind === 'overdraft'
                ? 'Account will go below zero'
                : 'Confirm large amount'}
            </Text>
            <Text variant="caption" tone="muted">
              {action.confirmation.message}
            </Text>
          </View>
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
                : action.confirmation
                  ? 'Post anyway'
                  : writeMode === 'DIRECT'
                    ? 'Post'
                    : 'Save Draft'
            }
            size="sm"
            icon="checkmark"
            loading={loading}
            disabled={disabled || missingAny}
            onPress={() => {
              const confirmExtra = action.confirmation
                ? { [action.confirmation.field]: true }
                : {};
              const nextArgs = isQuickExpense
                ? {
                    ...args,
                    paid_from: paidFrom.trim(),
                    ...(category.trim() ? { category: category.trim() } : {}),
                    ...confirmExtra,
                  }
                : { ...args, ...confirmExtra };
              onApprove(
                { ...action, arguments: nextArgs },
                rememberDefault && paidFrom.trim() ? paidFrom.trim() : undefined,
              );
            }}
          />
          <Button
            label={action.confirmation ? 'Go back' : 'Skip'}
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
  const { colors, dark, fonts, shadow, reduceMotion, currency, locale } = useTheme();
  const quickActions = useMemo(() => buildQuickActions(currencySymbol(currency, locale)), [currency, locale]);
  const inputMetrics = useScaledTextMetrics('body');
  const router = useRouter();
  const { chatId: paramChatId, shareId: paramShareId, retry: paramRetry } = useLocalSearchParams<{
    chatId?: string;
    shareId?: string;
    retry?: string;
  }>();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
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
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [engineConfig, setEngineConfig] = useState<AiEngineConfig | null>(null);
  const [memories, setMemories] = useState<string[]>([]);

  const chatSnapshot = useSyncExternalStore(
    subscribeActiveChat,
    getActiveChatSnapshot,
    getActiveChatSnapshot,
  );
  const [activeChatId, setActiveChatId] = useState<string>(() => {
    if (paramChatId) return paramChatId;
    if (paramShareId) return shareChatId(paramShareId);
    if (chatSnapshot.inFlightChatId) return chatSnapshot.inFlightChatId;
    if (chatSnapshot.lastActiveChatId) {
      const live = getLiveMessagesForChat(chatSnapshot.lastActiveChatId);
      if (live && live.filter((m) => m.id !== 'welcome').length > 0) {
        const status = deriveLatestThreadStatus({ messages: live });
        if (!isThreadFinished(status)) return chatSnapshot.lastActiveChatId;
      }
    }
    return createChatThreadId();
  });
  const [messages, setMessages] = useState<ChatBubble[]>(() => {
    const initialId =
      paramChatId ||
      (paramShareId
        ? shareChatId(paramShareId)
        : chatSnapshot.inFlightChatId || chatSnapshot.lastActiveChatId || '');
    const live = initialId ? getLiveMessagesForChat(initialId) : null;
    if (live && live.length > 0) {
      const shouldResume =
        Boolean(paramChatId || paramShareId) ||
        Boolean(chatSnapshot.inFlightChatId && initialId === chatSnapshot.inFlightChatId) ||
        !isThreadFinished(deriveLatestThreadStatus({ messages: live }));
      if (shouldResume) {
        return live[0]?.id === 'welcome' ? live : [WELCOME_BUBBLE, ...live];
      }
    }
    return [WELCOME_BUBBLE];
  });
  const [allThreads, setAllThreads] = useState<ChatThread[]>([]);
  const [historySheetOpen, setHistorySheetOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'SHARE' | 'CHAT'>('ALL');
  const [failedThumbUris, setFailedThumbUris] = useState<Record<string, boolean>>({});
  const [expandedErrorIds, setExpandedErrorIds] = useState<Record<string, boolean>>({});
  const visibleMessages = useMemo(() => messages.filter((msg) => msg.id !== 'welcome'), [messages]);
  const draft = chatSnapshot.draft;
  const setDraft = setActiveChatDraft;
  const pendingImages = chatSnapshot.pendingImages;
  const setPendingImages = setActiveChatPendingImages;
  const [attachingImage, setAttachingImage] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ uri: string; title?: string } | null>(null);
  const sending = chatSnapshot.inFlightChatId === activeChatId;
  const [backgroundProcessing, setBackgroundProcessing] = useState(false);
  const statusText = sending
    ? chatSnapshot.liveStatus
    : backgroundProcessing
      ? 'Processing receipt in background with fynd.money AI…'
      : 'Thinking…';
  const setStatusText = useCallback((_next: string) => {
    // Live status is managed by activeAiChat store while a turn runs.
  }, []);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [postingDraftId, setPostingDraftId] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const handledShareIdsRef = useRef<Set<string>>(new Set());
  const handledRouteKeyRef = useRef<string | null>(null);
  const explicitlyStartedNewRef = useRef(false);
  const sendingRef = useRef(sending);
  const messagesRef = useRef(messages);
  const activeChatIdRef = useRef(activeChatId);

  useEffect(() => {
    if (!sending && !backgroundProcessing) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    setElapsedSeconds(0);
    const id = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [sending, backgroundProcessing]);

  const totalPendingBytes = useMemo(
    () => pendingImages.reduce((sum, img) => sum + imageByteSize(img), 0),
    [pendingImages],
  );
  const hasLargePendingImages = totalPendingBytes >= 2 * 1024 * 1024;
  const activeModelShort = useMemo(() => {
    const raw = (engineConfig?.model || '').trim();
    if (!raw) return engineInfo?.label || 'Not configured';
    const tail = raw.includes('/') ? raw.split('/').slice(-1)[0] : raw;
    return tail.replace(/:free$/i, ' (free)');
  }, [engineConfig?.model, engineInfo?.label]);

  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  useEffect(() => {
    if (engineInfo?.ready) setSetupNotice(null);
  }, [engineInfo?.ready]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
    setLastActiveChatId(activeChatId);
  }, [activeChatId]);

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

  const loadThreadIntoView = useCallback((thread: ChatThread) => {
    activeChatIdRef.current = thread.id;
    setLastActiveChatId(thread.id);
    setActiveChatId(thread.id);
    const hydrated: ChatBubble[] = [WELCOME_BUBBLE, ...thread.messages];
    messagesRef.current = hydrated;
    setLiveMessagesForChat(thread.id, hydrated);
    setMessages(hydrated);
    const bgActive =
      thread.source === 'share' &&
      thread.status === 'processing' &&
      Boolean(thread.shareId && isShareActiveInFlight(thread.shareId));
    setBackgroundProcessing(bgActive);
  }, []);

  useEffect(() => {
    return subscribeActiveChatSettled(({ chatId, hadWrites, hadMemoryOps }) => {
      if (hadWrites) invalidateLedger();
      if (hadMemoryOps) {
        void getAiMemories().then(setMemories).catch(() => undefined);
      }
      if (chatId === activeChatIdRef.current) {
        const live = getLiveMessagesForChat(chatId);
        if (live && live.length > 0) {
          const next = live[0]?.id === 'welcome' ? live : [WELCOME_BUBBLE, ...live];
          messagesRef.current = next;
          setMessages(next);
        }
      }
    });
  }, [invalidateLedger]);

  const persistMessagesForChat = useCallback(
    async (
      chatId: string,
      nextBubbles: ChatBubble[],
      meta?: {
        title?: string;
        source?: 'chat' | 'share';
        shareId?: string;
        status?: ChatThread['status'];
        errorMessage?: string | null;
        draftTransactionIds?: number[];
      },
    ) => {
      return upsertChatThread({
        id: chatId,
        ...(meta ?? {}),
        messages: nextBubbles.filter((b) => b.id !== 'welcome'),
      });
    },
    [],
  );

  useEffect(() => {
    void getChatThreads().then(setAllThreads);
    const unsub = subscribeChatThreads((nextThreads) => {
      setAllThreads(nextThreads);
      const current = nextThreads.find((t) => t.id === activeChatIdRef.current);
      if (current && !sendingRef.current) {
        loadThreadIntoView(current);
        if (current.status === 'drafted' && (current.draftTransactionIds?.length ?? 0) > 0) {
          invalidateLedger();
        }
      }
    });
    return unsub;
  }, [invalidateLedger, loadThreadIntoView]);

  const dispatchTurn = useCallback(
    async (
      prompt: string,
      imagesToSend: PersistedChatImage[],
      options?: {
        writeModeOverride?: 'DRAFT' | 'DIRECT';
        writePolicyOverride?: 'AUTO' | 'CONFIRM';
        clearComposer?: boolean;
        targetChatId?: string;
        threadSource?: 'chat' | 'share';
        shareId?: string;
        retryShareId?: string;
        baseMessages?: ChatBubble[];
        userBubbleId?: string;
        displayContent?: string;
      },
    ): Promise<{
      ok: boolean;
      reply?: string;
      executedTools: MobileExecutedTool[];
      pendingActions: MobilePendingAction[];
      errorMessage?: string;
    }> => {
      if ((!prompt && imagesToSend.length === 0) || sendingRef.current) {
        return { ok: false, executedTools: [], pendingActions: [], errorMessage: 'Request already in progress.' };
      }

      const targetChatId = options?.targetChatId ?? activeChatIdRef.current;
      if (targetChatId !== activeChatIdRef.current) {
        activeChatIdRef.current = targetChatId;
        setActiveChatId(targetChatId);
      }
      setLastActiveChatId(targetChatId);

      const hydratedImages: AgentImageAttachment[] = [];
      for (const img of imagesToSend) {
        if (img.base64) {
          hydratedImages.push({
            uri: img.uri,
            mimeType: img.mimeType || 'image/jpeg',
            base64: img.base64,
            name: img.name,
            size: img.size,
          });
        } else if (img.uri) {
          try {
            const b64 = await readFileAsBase64(img.uri);
            if (b64) {
              hydratedImages.push({
                uri: img.uri,
                mimeType: img.mimeType || 'image/jpeg',
                base64: b64,
                name: img.name,
                size: img.size,
              });
            }
          } catch {
            // Cached image may have been cleaned up; continue with text if present
          }
        }
      }

      if (!prompt && hydratedImages.length === 0) {
        const msg = 'Could not read that receipt image from device cache. Please re-attach it and try again.';
        snackbar.show({ message: msg, tone: 'expense' });
        return { ok: false, executedTools: [], pendingActions: [], errorMessage: msg };
      }

      const base = options?.baseMessages ?? messagesRef.current;
      const userBubbleId = options?.userBubbleId ?? `user_${Date.now()}`;
      const existingUserIdx = base.findIndex((m) => m.id === userBubbleId);
      const userMsg: ChatBubble = {
        id: userBubbleId,
        role: 'user',
        content: options?.displayContent ?? cleanDisplayedUserPrompt(prompt),
        createdAt: Date.now(),
        ...(hydratedImages.length > 0 ? { images: hydratedImages } : {}),
      };
      const nextHistory =
        existingUserIdx >= 0
          ? base.map((m, idx) => (idx === existingUserIdx ? userMsg : m))
          : [...base, userMsg];

      messagesRef.current = nextHistory;
      setLiveMessagesForChat(targetChatId, nextHistory);
      setMessages(nextHistory);
      setBackgroundProcessing(false);
      sendingRef.current = true;

      const outcome = await runMobileChatTurnInBackground({
        targetChatId,
        history: nextHistory,
        hydratedImages,
        clearComposer: Boolean(options?.clearComposer),
        threadSource: options?.threadSource ?? (options?.shareId ? 'share' : 'chat'),
        shareId: options?.shareId,
        retryShareId: options?.retryShareId,
        writeModeOverride: options?.writeModeOverride,
        writePolicyOverride: options?.writePolicyOverride,
        ...(options?.displayContent ? { modelPromptOverride: prompt } : {}),
        initialStatus:
          hydratedImages.length > 0
            ? 'Reading your uploaded screenshot…'
            : 'Understanding your request…',
        onErrorToast: (msg) => snackbar.show({ message: msg, tone: 'expense' }),
      });

      const refreshedLive = getLiveMessagesForChat(targetChatId);
      if (refreshedLive && activeChatIdRef.current === targetChatId) {
        const hydratedLive = refreshedLive[0]?.id === 'welcome' ? refreshedLive : [WELCOME_BUBBLE, ...refreshedLive];
        messagesRef.current = hydratedLive;
        setMessages(hydratedLive);
      }
      if (outcome.hadMemoryOps) {
        setMemories(await getAiMemories());
      }
      if (outcome.hadWrites) {
        invalidateLedger();
      }
      return {
        ok: outcome.ok,
        reply: outcome.reply,
        executedTools: outcome.executedTools,
        pendingActions: outcome.pendingActions,
        errorMessage: outcome.errorMessage,
      };
    },
    [invalidateLedger, loadThreadIntoView, snackbar],
  );

  const processSharedPayload = useCallback(
    async (
      shared: SharedIntentPayload,
      options?: { forceRetry?: boolean },
    ) => {
      const forceRetry = Boolean(options?.forceRetry);
      if (!forceRetry && handledShareIdsRef.current.has(shared.id)) return;
      handledShareIdsRef.current.add(shared.id);

      const cid = shareChatId(shared.id);
      if (forceRetry) {
        await resetShareClaim(shared.id);
      }

      const outcome = await getShareOutcome(shared.id);
      const existingThread = await getChatThread(cid);

      if (!forceRetry && outcome?.status === 'drafted') {
        if (existingThread && existingThread.messages.length > 0) {
          loadThreadIntoView(existingThread);
        } else {
          const fallbackMsgs: ChatBubble[] = [
            WELCOME_BUBBLE,
            {
              id: `user_share_${shared.id}`,
              role: 'user',
              content: buildSharedTransactionDisplayText(shared),
              createdAt: shared.createdAt || Date.now(),
              ...(shared.files.length > 0
                ? {
                    images: shared.files.map((f) => ({
                      uri: f.uri,
                      mimeType: f.mimeType || 'image/jpeg',
                      name: f.name,
                      size: f.size,
                    })),
                  }
                : {}),
            },
            {
              id: `share_done_${shared.id}`,
              role: 'assistant',
              content: `${outcome.summary || 'Draft saved by fynd.money AI'}. ${outcome.message || 'Check Activity Drafts to review or post it.'}`,
              createdAt: outcome.updatedAt || Date.now(),
            },
          ];
          await persistMessagesForChat(cid, fallbackMsgs, {
            source: 'share',
            shareId: shared.id,
            status: 'drafted',
          });
          activeChatIdRef.current = cid;
          setActiveChatId(cid);
          messagesRef.current = fallbackMsgs;
          setMessages(fallbackMsgs);
        }
        invalidateLedger();
        return;
      }

      const claimed = await claimShareProcessing(shared.id);
      if (!claimed && !forceRetry) {
        if (existingThread && existingThread.messages.length > 0) {
          loadThreadIntoView(existingThread);
        }
        if (outcome?.status === 'processing' && isShareActiveInFlight(shared.id)) {
          setBackgroundProcessing(true);
          setStatusText('Finishing shared receipt draft in background…');
          return;
        }
        if (outcome?.status === 'error' || outcome?.status === 'needs_input') {
          return;
        }
      }

      await recordShareHistoryStart(shared, 'foreground');
      const startedThread = await getChatThread(cid);
      if (startedThread) {
        loadThreadIntoView(startedThread);
      }

      setAttachingImage(true);
      const attachments: AgentImageAttachment[] = [];
      let imageReadError: string | null = null;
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
        imageReadError = errorMessage(err, 'Could not read shared screenshot');
      } finally {
        setAttachingImage(false);
      }

      if (attachments.length === 0 && !shared.text) {
        const readMsg = imageReadError || 'No readable image or text was included.';
        const errMsgs: ChatBubble[] = [
          ...(startedThread ? [WELCOME_BUBBLE, ...startedThread.messages] : [WELCOME_BUBBLE]),
          {
            id: `err_read_${shared.id}_${Date.now()}`,
            role: 'assistant',
            content: readMsg,
            createdAt: Date.now(),
            isError: true,
            retryShareId: shared.id,
          },
        ];
        await persistMessagesForChat(cid, errMsgs, {
          source: 'share',
          shareId: shared.id,
          status: 'error',
          errorMessage: readMsg,
        });
        await markShareOutcome(shared.id, { status: 'error', message: readMsg });
        await updateShareHistoryEntry(shared.id, {
          chatId: cid,
          status: 'error',
          summary: 'Unreadable share',
          message: readMsg,
          retryPayload: shared,
        });
        messagesRef.current = errMsgs;
        setMessages(errMsgs);
        snackbar.show({ message: readMsg, tone: 'expense' });
        return;
      }

      const prompt = buildSharedTransactionPrompt(shared);
      const cfg = await getActiveAiConfig();
      const preset = getCloudProviderPreset(cfg.provider);
      const keyReady = preset.requiresApiKey
        ? Boolean(cfg.apiKey.trim() || cfg.hasServerKey)
        : Boolean(cfg.baseUrl.trim());

      if (!keyReady) {
        if (attachments.length > 0) {
          setPendingImages((prev) => [...prev, ...attachments].slice(0, MAX_CHAT_IMAGES));
        } else if (shared.text) {
          setDraft(shared.text);
        }
        const keyMsg = `Add your ${preset.shortLabel} API key in AI Settings so fynd.money AI can read this shared item and draft the transaction automatically.`;
        const setupMsgs: ChatBubble[] = [
          ...(startedThread ? [WELCOME_BUBBLE, ...startedThread.messages] : [WELCOME_BUBBLE]),
          {
            id: `err_share_key_${shared.id}_${Date.now()}`,
            role: 'assistant',
            content: keyMsg,
            createdAt: Date.now(),
            isError: true,
            retryShareId: shared.id,
          },
        ];
        await persistMessagesForChat(cid, setupMsgs, {
          source: 'share',
          shareId: shared.id,
          status: 'needs_input',
          errorMessage: keyMsg,
        });
        await markShareOutcome(shared.id, { status: 'needs_input', message: keyMsg });
        await updateShareHistoryEntry(shared.id, {
          chatId: cid,
          status: 'needs_input',
          summary: 'AI setup needed',
          message: keyMsg,
          retryPayload: shared,
        });
        messagesRef.current = setupMsgs;
        setMessages(setupMsgs);
        return;
      }

      const turnResult = await dispatchTurn(prompt, attachments, {
        writeModeOverride: 'DRAFT',
        writePolicyOverride: 'AUTO',
        targetChatId: cid,
        threadSource: 'share',
        shareId: shared.id,
        retryShareId: shared.id,
        baseMessages: [WELCOME_BUBBLE],
        userBubbleId: `user_share_${shared.id}`,
        displayContent: buildSharedTransactionDisplayText(shared),
      });

      if (!turnResult.ok) {
        const failMsg = turnResult.errorMessage || 'Could not process shared receipt.';
        await markShareOutcome(shared.id, { status: 'error', message: failMsg });
        await updateShareHistoryEntry(shared.id, {
          chatId: cid,
          status: 'error',
          summary: 'Processing failed',
          message: failMsg,
          retryPayload: shared,
        });
        await updateChatThreadMeta(cid, { status: 'error', errorMessage: failMsg });
        return;
      }

      const draftedTxs = extractDraftTransactions(turnResult.executedTools);
      if (draftedTxs.length > 0) {
        const draftSummary =
          draftedTxs.length === 1
            ? `Draft saved · ${draftedTxs[0].description}`
            : `${draftedTxs.length} drafts saved`;
        const replySnippet = (turnResult.reply || 'Drafted in fynd.money AI chat.').slice(0, 140);
        await markShareOutcome(shared.id, {
          status: 'drafted',
          summary: draftSummary,
          message: replySnippet,
        });
        await updateShareHistoryEntry(shared.id, {
          chatId: cid,
          status: 'drafted',
          summary: draftSummary,
          message: replySnippet,
          draftTransactionIds: draftedTxs.map((d) => d.id),
          retryPayload: null,
        });
        await updateChatThreadMeta(cid, {
          title: draftSummary,
          status: 'drafted',
          errorMessage: null,
          draftTransactionIds: draftedTxs.map((d) => d.id),
        });
        return;
      }

      const needsDetailMsg = (turnResult.reply || 'Check fynd.money AI chat to finish drafting.').slice(0, 140);
      await markShareOutcome(shared.id, {
        status: 'needs_input',
        message: needsDetailMsg,
      });
      await updateShareHistoryEntry(shared.id, {
        chatId: cid,
        status: 'needs_input',
        summary: turnResult.pendingActions.length > 0 ? 'Quick detail needed' : 'Reply in chat',
        message: needsDetailMsg,
        retryPayload: shared,
      });
      await updateChatThreadMeta(cid, {
        status: 'needs_input',
        errorMessage: null,
      });
    },
    [dispatchTurn, invalidateLedger, loadThreadIntoView, persistMessagesForChat, snackbar],
  );

  const openThreadOrHistoryEntry = useCallback(
    async (chatId?: string, shareId?: string, retry?: boolean) => {
      const targetCid = chatId || (shareId ? shareChatId(shareId) : '');
      const historyList = await getShareHistory();
      const histEntry: ShareHistoryEntry | undefined = historyList.find(
        (h) => (shareId && h.id === shareId) || (targetCid && (h.chatId === targetCid || shareChatId(h.id) === targetCid)),
      );

      let thread =
        (targetCid ? await getChatThread(targetCid) : null) ??
        (shareId ? await findChatThreadByShareId(shareId) : null);

      if (!thread && histEntry) {
        const cid = histEntry.chatId ?? shareChatId(histEntry.id);
        const promptText = histEntry.retryPayload
          ? buildSharedTransactionDisplayText(histEntry.retryPayload)
          : histEntry.previewText || histEntry.fileNames.join(', ') || histEntry.summary || 'Shared receipt';
        const reconstructed: ChatBubble[] = [
          WELCOME_BUBBLE,
          {
            id: `user_share_${histEntry.id}`,
            role: 'user',
            content: promptText,
            createdAt: histEntry.createdAt,
            ...(histEntry.retryPayload?.files?.length
              ? {
                  images: histEntry.retryPayload.files.map((f) => ({
                    uri: f.uri,
                    mimeType: f.mimeType || 'image/jpeg',
                    name: f.name,
                    size: f.size,
                  })),
                }
              : {}),
          },
        ];
        if (histEntry.status !== 'processing' && histEntry.status !== 'queued') {
          const syntheticTools: MobileExecutedTool[] = (histEntry.draftTransactionIds ?? []).map((txId) => ({
            id: `hist_tx_${txId}`,
            tool: 'quick_add_expense',
            label: histEntry.summary || `Draft #${txId}`,
            access: 'write:transactions',
            arguments: {},
            isError: false,
            result: {
              id: txId,
              description: histEntry.summary || histEntry.previewText || `Draft #${txId}`,
              status: 'DRAFT',
            },
          }));
          reconstructed.push({
            id: `${histEntry.status === 'error' ? 'err' : 'assistant'}_hist_${histEntry.id}`,
            role: 'assistant',
            content:
              histEntry.message ||
              histEntry.summary ||
              (histEntry.status === 'drafted' ? 'Drafted in Activity Drafts.' : 'Could not process shared item.'),
            createdAt: histEntry.updatedAt,
            ...(syntheticTools.length > 0 ? { executedTools: syntheticTools } : {}),
            isError: histEntry.status === 'error' || histEntry.status === 'needs_auth',
            retryShareId: histEntry.retryPayload ? histEntry.id : undefined,
          });
        }
        thread = await upsertChatThread({
          id: cid,
          title: histEntry.summary || histEntry.previewText || 'Shared receipt',
          source: 'share',
          shareId: histEntry.id,
          status: histEntry.status,
          errorMessage: histEntry.status === 'error' ? histEntry.message : undefined,
          draftTransactionIds: histEntry.draftTransactionIds,
          messages: reconstructed,
        });
      }

      if (thread) {
        loadThreadIntoView(thread);
        if (retry && histEntry?.retryPayload && !isShareActiveInFlight(histEntry.id)) {
          consumePendingShare();
          await processSharedPayload(histEntry.retryPayload, { forceRetry: true });
        }
        return;
      }

      if (retry && histEntry?.retryPayload) {
        consumePendingShare();
        await processSharedPayload(histEntry.retryPayload, { forceRetry: true });
      }
    },
    [loadThreadIntoView, processSharedPayload],
  );

  const retryFromChat = useCallback(
    async (msg: ChatBubble) => {
      if (sendingRef.current) return;
      if (msg.retryShareId) {
        const list = await getShareHistory();
        const entry = list.find((h) => h.id === msg.retryShareId);
        if (entry?.retryPayload) {
          await processSharedPayload(entry.retryPayload, { forceRetry: true });
          return;
        }
      }
      const prevUser = [...messagesRef.current]
        .reverse()
        .find((m) => m.role === 'user');
      if (prevUser) {
        const cleanBase = messagesRef.current.filter((m) => m.id !== msg.id);
        await dispatchTurn(prevUser.content, prevUser.images ?? [], {
          baseMessages: cleanBase,
          userBubbleId: prevUser.id,
        });
      }
    },
    [dispatchTurn, processSharedPayload],
  );

  useEffect(() => {
    if (!paramChatId && !paramShareId) return;
    const key = `${paramChatId ?? ''}|${paramShareId ?? ''}|${paramRetry ?? ''}`;
    if (handledRouteKeyRef.current === key) return;
    handledRouteKeyRef.current = key;
    void openThreadOrHistoryEntry(paramChatId, paramShareId, paramRetry === '1');
  }, [openThreadOrHistoryEntry, paramChatId, paramRetry, paramShareId]);

  useFocusEffect(
    useCallback(() => {
      refreshEngineAndMemories();
      void getShareHistory()
        .then(() => getChatThreads())
        .then((threads) => {
          setAllThreads(threads);
          // When reopening `/ai-agent` without route params:
          // - Always resume if a chat is still actively processing.
          // - If the last chat is already drafted/posted, start a fresh chat to save context.
          // - Otherwise (e.g. needs detail / error), resume it so the user doesn't lose progress.
          if (paramChatId || paramShareId || explicitlyStartedNewRef.current) return;
          const hasOnlyWelcome = messagesRef.current.filter((m) => m.id !== 'welcome').length === 0;
          if (!hasOnlyWelcome) return;
          const snap = getActiveChatSnapshot();
          if (snap.inFlightChatId) {
            const liveInFlight = getLiveMessagesForChat(snap.inFlightChatId);
            if (liveInFlight && liveInFlight.filter((m) => m.id !== 'welcome').length > 0) {
              activeChatIdRef.current = snap.inFlightChatId;
              setActiveChatId(snap.inFlightChatId);
              const hydrated = liveInFlight[0]?.id === 'welcome' ? liveInFlight : [WELCOME_BUBBLE, ...liveInFlight];
              messagesRef.current = hydrated;
              setMessages(hydrated);
              return;
            }
            const inFlightThread = threads.find((t) => t.id === snap.inFlightChatId && t.messages.length > 0);
            if (inFlightThread) {
              loadThreadIntoView(inFlightThread);
              return;
            }
          }
          const lastId = snap.lastActiveChatId;
          const liveLast = lastId ? getLiveMessagesForChat(lastId) : null;
          if (lastId && liveLast && liveLast.filter((m) => m.id !== 'welcome').length > 0) {
            const liveStatus = deriveLatestThreadStatus({ messages: liveLast });
            if (!isThreadFinished(liveStatus)) {
              activeChatIdRef.current = lastId;
              setActiveChatId(lastId);
              const hydrated = liveLast[0]?.id === 'welcome' ? liveLast : [WELCOME_BUBBLE, ...liveLast];
              messagesRef.current = hydrated;
              setMessages(hydrated);
            }
            return;
          }
          const resumeTarget =
            (lastId ? threads.find((t) => t.id === lastId && t.messages.length > 0) : undefined) ??
            threads.find((t) => t.messages.length > 0);
          if (resumeTarget && !isThreadFinished(deriveLatestThreadStatus(resumeTarget))) {
            loadThreadIntoView(resumeTarget);
          }
        });
      void consumePendingReceiptPhoto().then((res) => {
        if (res.files.length > 0) {
          void attachPickedFiles(res.files);
        }
      });

      if (paramChatId || paramShareId) return;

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
    }, [attachPickedFiles, paramChatId, paramShareId, processSharedPayload, refreshEngineAndMemories]),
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
    if (!sending && !paramChatId && !paramShareId) {
      consumeIfIdle();
    }
    return unsubscribe;
  }, [paramChatId, paramShareId, processSharedPayload, sending]);

  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [messages.length, sending, backgroundProcessing, statusText, pendingImages.length]);

  const handleResetChat = () => {
    explicitlyStartedNewRef.current = true;
    const freshId = createChatThreadId();
    activeChatIdRef.current = freshId;
    setLastActiveChatId(freshId);
    setActiveChatId(freshId);
    setBackgroundProcessing(false);
    const resetMsgs = [WELCOME_BUBBLE];
    messagesRef.current = resetMsgs;
    setLiveMessagesForChat(freshId, resetMsgs);
    setMessages(resetMsgs);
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

    // No provider connected: explain inline at send time and keep the draft,
    // instead of clearing the composer and producing no answer.
    const notice = aiSetupNoticeForSend(engineInfo?.ready);
    if (notice) {
      setSetupNotice(notice);
      return;
    }
    setSetupNotice(null);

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
        const confirmation = extractMobileActionConfirmation(action.tool, executed.result);
        if (confirmation) {
          setMessages((prev) => {
            const next = prev.map((bubble) =>
              bubble.id === bubbleId
                ? {
                    ...bubble,
                    pendingActions: bubble.pendingActions?.map((p) =>
                      p.id === action.id ? { ...p, arguments: action.arguments, confirmation } : p,
                    ),
                  }
                : bubble,
            );
            void persistMessagesForChat(activeChatIdRef.current, next);
            return next;
          });
          snackbar.show({ message: confirmation.message, tone: 'expense' });
          return;
        }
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
      setMessages((prev) => {
        const next = prev.map((bubble) =>
          bubble.id === bubbleId
            ? {
                ...bubble,
                executedTools: [...(bubble.executedTools ?? []), executed],
                resolvedActionIds: executed.isError
                  ? bubble.resolvedActionIds ?? []
                  : [...(bubble.resolvedActionIds ?? []), action.id],
                pendingActions: executed.isError
                  ? bubble.pendingActions
                  : bubble.pendingActions?.map((p) =>
                      p.id === action.id ? { ...p, confirmation: undefined } : p,
                    ),
              }
            : bubble,
        );
        void persistMessagesForChat(activeChatIdRef.current, next);
        return next;
      });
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
      setMessages((prev) => {
        const next = prev.map((bubble) =>
          bubble.id === bubbleId
            ? { ...bubble, postedDraftIds: [...(bubble.postedDraftIds ?? []), txId] }
            : bubble,
        );
        void persistMessagesForChat(activeChatIdRef.current, next);
        return next;
      });
      snackbar.show({ message: 'Posted to main ledger', tone: 'income' });
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not post draft'), tone: 'expense' });
    } finally {
      setPostingDraftId(null);
    }
  };

  const handleSkipAction = (bubbleId: string, actionId: string) => {
    setMessages((prev) => {
      const next = prev.map((bubble) =>
        bubble.id === bubbleId
          ? { ...bubble, skippedActionIds: [...(bubble.skippedActionIds ?? []), actionId] }
          : bubble,
      );
      void persistMessagesForChat(activeChatIdRef.current, next);
      return next;
    });
  };

  const handleGoBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [router]);

  useNativeBackHandler(!router.canGoBack(), () => {
    router.replace('/(tabs)');
    return true;
  });

  const handleToggleWriteMode = useCallback(async () => {
    const currentMode = engineConfig?.writeMode ?? 'DRAFT';
    const nextMode = currentMode === 'DIRECT' ? 'DRAFT' : 'DIRECT';
    setEngineConfig((prev) => (prev ? { ...prev, writeMode: nextMode } : prev));
    await setAiAgentPreferences({ writeMode: nextMode });
    snackbar.show({
      message:
        nextMode === 'DIRECT'
          ? 'Save without asking is ON. Entries post without review.'
          : 'Switched to Review drafts (recommended)',
      tone: nextMode === 'DIRECT' ? 'default' : 'income',
    });
  }, [engineConfig?.writeMode, snackbar]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View
        style={[
          styles.headerShell,
          {
            backgroundColor: colors.background,
            borderBottomColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
          },
        ]}
      >
        <View style={styles.headerTopRow}>
          <View style={styles.headerLeftGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={4}
              onPress={handleGoBack}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                styles.headerBackBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.12 : 0.1),
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons
                name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
                size={Platform.OS === 'ios' ? 24 : 22}
                color={colors.foreground}
              />
            </Pressable>
            <View style={{ minWidth: 0, flexShrink: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                  fynd.money AI
                </Text>
                <InfoButton topic="aiAssistant" size="xs" />
              </View>
              <Text
                variant="caption"
                color={engineInfo?.ready ? colors.primaryStrong : colors.warning}
                style={{ fontWeight: '600' }}
                numberOfLines={1}
              >
                {engineInfo?.ready
                  ? `${engineConfig?.writeMode === 'DIRECT' ? 'Save without asking' : 'Review drafts'}${isLocalMode ? ' · Local' : ''}`
                  : 'Connect an AI key'}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            {messages.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New chat"
                hitSlop={6}
                onPress={handleResetChat}
                style={({ pressed }) => [
                  styles.headerCircleBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: alpha(colors.foreground, dark ? 0.12 : 0.1),
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons name="add" size={18} color={colors.foreground} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chat & share history"
              hitSlop={6}
              onPress={() => {
                void getShareHistory().then(() => getChatThreads().then(setAllThreads));
                setHistorySheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.12 : 0.1),
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="time-outline" size={17} color={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Saved memories"
              hitSlop={6}
              onPress={() => router.push('/automation/memories')}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.12 : 0.1),
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons
                name={memories.length > 0 ? 'bookmark' : 'bookmark-outline'}
                size={16}
                color={memories.length > 0 ? colors.primaryStrong : colors.foreground}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Configure AI engine"
              hitSlop={6}
              onPress={() => router.push('/automation/settings')}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.12 : 0.1),
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="options-outline" size={17} color={colors.foreground} />
            </Pressable>
          </View>
        </View>

        <View
          style={[
            styles.providerStrip,
            {
              backgroundColor: colors.surface,
              borderTopColor: alpha(colors.foreground, dark ? 0.08 : 0.06),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Switch AI provider or model"
            onPress={() => router.push('/automation/engine-cloud')}
            style={({ pressed }) => [
              styles.providerStripLeft,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <View
              style={[
                styles.providerStatusDot,
                { backgroundColor: engineInfo?.ready ? colors.income : colors.warning },
              ]}
            />
            <Text variant="caption" tone="muted" style={styles.providerStripText} numberOfLines={1}>
              {engineInfo?.ready
                ? engineInfo.label.includes('·')
                  ? engineInfo.label
                  : `${engineInfo.label} · ${activeModelShort}`
                : 'No AI key connected · Tap to set up'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle review drafts or save without asking mode"
            onPress={() => {
              if (!engineInfo?.ready) {
                router.push('/automation/engine-cloud');
                return;
              }
              void handleToggleWriteMode();
            }}
            style={({ pressed }) => [
              styles.providerModePill,
              {
                backgroundColor: engineInfo?.ready
                  ? colors.primarySoft
                  : alpha(colors.warning, 0.16),
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text
              variant="caption"
              color={engineInfo?.ready ? colors.primaryStrong : colors.warning}
              style={{ fontWeight: '600', fontSize: 12 }}
            >
              {engineInfo?.ready
                ? engineConfig?.writeMode === 'DIRECT'
                  ? 'Direct'
                  : 'Draft'
                : 'Setup'}
            </Text>
            <Ionicons
              name={engineInfo?.ready ? 'chevron-down' : 'chevron-forward'}
              size={13}
              color={engineInfo?.ready ? colors.primaryStrong : colors.warning}
            />
          </Pressable>
        </View>
      </View>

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
            messages.length === 1 && !sending && !backgroundProcessing ? styles.emptyChatContent : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            messages.length === 1 && !sending && !backgroundProcessing ? (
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
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Scan a receipt photo"
                  onPress={() => void handleTakePhoto()}
                  style={({ pressed }) => [
                    styles.promptTile,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.primary, 0.22),
                    },
                  ]}
                >
                  <View style={[styles.promptTileIcon, { backgroundColor: alpha(colors.primary, 0.14) }]}>
                    <Ionicons name="camera-outline" size={18} color={colors.primaryStrong} />
                  </View>
                  <View style={{ gap: 2 }}>
                    <Text variant="label" numberOfLines={1}>
                      Scan receipt
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      Snap with camera
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Upload receipt image"
                  onPress={() => void handlePickGallery()}
                  style={({ pressed }) => [
                    styles.promptTile,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                    },
                  ]}
                >
                  <View style={[styles.promptTileIcon, { backgroundColor: alpha(colors.income, 0.14) }]}>
                    <Ionicons name="image-outline" size={18} color={colors.income} />
                  </View>
                  <View style={{ gap: 2 }}>
                    <Text variant="label" numberOfLines={1}>
                      Upload photo
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      Bill or screenshot
                    </Text>
                  </View>
                </Pressable>
                {quickActions.map((item) => (
                  <Pressable
                    key={item.title}
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                    unstable_pressDelay={0}
                    pressRetentionOffset={8}
                    onPress={() => draftFromSuggestion(item.prompt)}
                    android_ripple={{ color: colors.borderStrong }}
                    style={({ pressed }) => [
                      styles.promptTile,
                      {
                        backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                        borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                      },
                    ]}
                  >
                    <View style={[styles.promptTileIcon, { backgroundColor: colors.surfaceStrong }]}>
                      <Ionicons name={item.icon} size={18} color={colors.foreground} />
                    </View>
                    <View style={{ gap: 2 }}>
                      <Text variant="label" numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {item.subtitle}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>

              <View style={styles.secondaryChipRow}>
                {SECONDARY_QUICK_CHIPS.map((item) => (
                  <Chip
                    key={item.title}
                    label={item.title}
                    icon={item.icon}
                    compact
                    onPress={() => draftFromSuggestion(item.prompt)}
                  />
                ))}
              </View>
            </View>
            ) : null
          }
          renderItem={({ item: msg }) => {
            const isUser = msg.role === 'user';
            const timeLabel = formatMessageTime(msg.createdAt);
            const isErrMsg = !isUser && Boolean(msg.isError || msg.id.startsWith('err_'));
            const errMeta = isErrMsg ? classifyChatError(msg.content) : null;
            const errTone = errMeta?.isCancel ? colors.mutedForeground : colors.expense;
            const draftedTxs = !isUser ? extractDraftTransactions(msg.executedTools) : [];
            return (
              <Animated.View
                key={msg.id}
                entering={reduceMotion ? undefined : FadeInDown.duration(170).easing(EASE_OUT_FN)}
                style={[styles.bubbleWrap, isUser ? styles.bubbleRight : styles.bubbleLeft]}
              >
                {isUser ? (
                  <View style={styles.userColumn}>
                    <View
                      style={[
                        styles.userBubbleCard,
                        {
                          backgroundColor: colors.primarySoft,
                          borderColor: alpha(colors.primary, dark ? 0.24 : 0.16),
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
                                  borderColor: alpha(colors.foreground, 0.12),
                                  backgroundColor: colors.card,
                                  opacity: pressed ? 0.85 : 1,
                                },
                              ]}
                            >
                              {failedThumbUris[img.uri] ? (
                                <View
                                  style={[
                                    styles.bubbleImageThumb,
                                    { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, gap: 2 },
                                  ]}
                                >
                                  <Ionicons name="image-outline" size={20} color={colors.mutedForeground} />
                                  <Text variant="caption" tone="muted" numberOfLines={1}>
                                    Receipt
                                  </Text>
                                </View>
                              ) : (
                                <>
                                  <Image
                                    source={{ uri: img.uri }}
                                    style={styles.bubbleImageThumb}
                                    resizeMode="cover"
                                    onError={() =>
                                      setFailedThumbUris((prev) => ({ ...prev, [img.uri]: true }))
                                    }
                                  />
                                  {imageByteSize(img) > 0 ? (
                                    <View style={styles.bubbleSizePill}>
                                      <Text variant="caption" style={styles.bubbleSizeText}>
                                        {formatFileBytes(imageByteSize(img))} · {shortImageExt(img.mimeType, img.name)}
                                      </Text>
                                    </View>
                                  ) : null}
                                  <View style={styles.bubbleImageBadge}>
                                    <Ionicons name="expand-outline" size={11} color="#FFFFFF" />
                                  </View>
                                </>
                              )}
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                      <ChatMarkdown content={cleanDisplayedUserPrompt(msg.content)} />
                    </View>
                    {timeLabel ? (
                      <Text variant="caption" tone="muted" style={styles.msgTimestampRight}>
                        {timeLabel}
                      </Text>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.assistantTurn}>
                    <View style={styles.assistantMeta}>
                      <View
                        style={[
                          styles.assistantDot,
                          {
                            backgroundColor: isErrMsg
                              ? alpha(errTone, 0.16)
                              : colors.primarySoft,
                            borderColor: isErrMsg
                              ? alpha(errTone, 0.35)
                              : alpha(colors.primary, 0.28),
                          },
                        ]}
                      >
                        {isErrMsg && errMeta ? (
                          <Ionicons name={errMeta.icon} size={13} color={errTone} />
                        ) : (
                          <AiMark size={13} color={colors.primaryStrong} />
                        )}
                      </View>
                      <Text
                        variant="caption"
                        color={isErrMsg ? errTone : colors.mutedForeground}
                        style={{ fontWeight: '600' }}
                      >
                        {isErrMsg && errMeta
                          ? `fynd.money AI · ${errMeta.badge}`
                          : 'fynd.money AI'}
                      </Text>
                    </View>

                    {isErrMsg && errMeta ? (
                      <View
                        style={[
                          styles.errorBubbleBox,
                          {
                            backgroundColor: alpha(errTone, errMeta.isCancel ? 0.08 : 0.12),
                            borderColor: alpha(errTone, errMeta.isCancel ? 0.24 : 0.45),
                          },
                        ]}
                      >
                        <View style={styles.errorHeaderRow}>
                          <Ionicons name={errMeta.icon} size={18} color={errTone} />
                          <View style={{ flex: 1, gap: 3 }}>
                            <Text variant="label" color={errMeta.isCancel ? colors.foreground : errTone}>
                              {errMeta.isCancel ? 'Request cancelled' : "Couldn't complete request"}
                            </Text>
                            <Text variant="caption" color={colors.foreground} style={{ lineHeight: 18 }}>
                              {msg.content}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.errorFooterRow}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={sending}
                            onPress={() => void retryFromChat(msg)}
                            style={({ pressed }) => [
                              styles.errorPrimaryPill,
                              {
                                backgroundColor: errMeta.isCancel ? colors.primarySolid : errTone,
                                opacity: sending ? 0.5 : pressed ? 0.85 : 1,
                              },
                            ]}
                          >
                            <Ionicons name="refresh" size={14} color="#FFFFFF" />
                            <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '600' }}>
                              Retry
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => router.push('/add-transaction')}
                            style={({ pressed }) => [
                              styles.errorSecondaryPill,
                              {
                                backgroundColor: colors.card,
                                borderColor: alpha(colors.foreground, dark ? 0.16 : 0.12),
                                opacity: pressed ? 0.8 : 1,
                              },
                            ]}
                          >
                            <Text variant="caption" color={colors.foreground} style={{ fontWeight: '600' }}>
                              Log manually
                            </Text>
                          </Pressable>
                          {errMeta.showSettings ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => router.push('/automation/engine-cloud')}
                              style={({ pressed }) => [
                                styles.errorSecondaryPill,
                                {
                                  backgroundColor: colors.card,
                                  borderColor: alpha(colors.foreground, dark ? 0.16 : 0.12),
                                  opacity: pressed ? 0.8 : 1,
                                },
                              ]}
                            >
                              <Text variant="caption" color={colors.foreground} style={{ fontWeight: '600' }}>
                                Switch model
                              </Text>
                            </Pressable>
                          ) : null}
                          {!errMeta.isCancel ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() =>
                                setExpandedErrorIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                              style={({ pressed }) => [
                                styles.errorSecondaryPill,
                                {
                                  backgroundColor: colors.card,
                                  borderColor: alpha(colors.foreground, dark ? 0.16 : 0.12),
                                  opacity: pressed ? 0.8 : 1,
                                },
                              ]}
                            >
                              <Text variant="caption" color={colors.foreground} style={{ fontWeight: '600' }}>
                                {expandedErrorIds[msg.id] ? 'Hide details' : 'Error details'}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                        {!errMeta.isCancel && expandedErrorIds[msg.id] ? (
                          <View
                            style={{
                              borderRadius: radius.sm,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: alpha(errTone, 0.35),
                              backgroundColor: alpha(colors.background, dark ? 0.55 : 0.72),
                              padding: space.sm + 2,
                              gap: space.xs + 2,
                            }}
                          >
                            <Text
                              variant="caption"
                              selectable
                              style={{
                                fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                                fontSize: 11,
                                lineHeight: 16,
                                color: colors.foreground,
                              }}
                            >
                              {msg.errorDetails ? `${msg.errorDetails}\nError: ${msg.content}` : msg.content}
                            </Text>
                            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                              <Pressable
                                accessibilityRole="button"
                                onPress={() => {
                                  const full = msg.errorDetails
                                    ? `${msg.errorDetails}\nError: ${msg.content}`
                                    : msg.content;
                                  void Share.share({
                                    title: 'fynd.money AI Error Details',
                                    message: full,
                                  });
                                }}
                                style={({ pressed }) => [
                                  styles.errorSecondaryPill,
                                  {
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 5,
                                    backgroundColor: colors.card,
                                    borderColor: alpha(colors.foreground, dark ? 0.16 : 0.12),
                                    paddingVertical: 5,
                                    opacity: pressed ? 0.8 : 1,
                                  },
                                ]}
                              >
                                <Ionicons name="share-outline" size={13} color={colors.foreground} />
                                <Text variant="caption" color={colors.foreground} style={{ fontWeight: '600' }}>
                                  Copy / Share error
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.assistantCard,
                          {
                            backgroundColor: colors.card,
                            borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                          },
                        ]}
                      >
                        <ChatMarkdown content={cleanDisplayedUserPrompt(msg.content)} />

                        {msg.executedTools && msg.executedTools.length > 0 ? (
                          <View style={styles.toolChips}>
                            {msg.executedTools.map((tool, index) => (
                              <View
                                key={`${tool.id}-${index}`}
                                style={[
                                  styles.tracePill,
                                  {
                                    backgroundColor: colors.surface,
                                    borderColor: alpha(colors.foreground, dark ? 0.1 : 0.08),
                                  },
                                ]}
                              >
                                <Ionicons
                                  name={tool.isError ? 'alert-circle' : 'checkmark-circle'}
                                  size={14}
                                  color={tool.isError ? colors.expense : colors.income}
                                />
                                <Text variant="caption" tone="muted" numberOfLines={1}>
                                  {tool.label || describeMobileToolActivity(tool.tool, tool.arguments, true)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        {draftedTxs.map((draftTx) => {
                          const posted =
                            draftTx.status === 'COMPLETED' ||
                            Boolean(msg.postedDraftIds?.includes(draftTx.id));
                          const metaSub = [draftTx.category, draftTx.paidFrom].filter(Boolean).join(' · ');
                          return (
                            <Pressable
                              key={`draft-${draftTx.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Edit ${draftTx.description}`}
                              onPress={() => router.push(`/edit-transaction/${draftTx.id}`)}
                              android_ripple={{ color: alpha(colors.primary, 0.14) }}
                              style={({ pressed }) => [
                                styles.ledgerCard,
                                {
                                  backgroundColor: colors.surfaceStrong,
                                  borderColor: alpha(colors.foreground, dark ? 0.12 : 0.08),
                                  opacity: pressed ? 0.85 : 1,
                                },
                              ]}
                            >
                              <View
                                style={[
                                  styles.ledgerIconBox,
                                  { backgroundColor: colors.card },
                                ]}
                              >
                                <Ionicons
                                  name={ledgerIconForTx(draftTx.description, draftTx.category)}
                                  size={19}
                                  color={colors.primaryStrong}
                                />
                              </View>
                              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                <View style={styles.ledgerTitleRow}>
                                  <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
                                    {draftTx.description}
                                  </Text>
                                  <View
                                    style={[
                                      styles.ledgerStatusPill,
                                      {
                                        backgroundColor: posted
                                          ? colors.primarySolid
                                          : colors.primarySoft,
                                      },
                                    ]}
                                  >
                                    <Ionicons
                                      name={posted ? 'checkmark-circle' : 'time-outline'}
                                      size={11}
                                      color={posted ? colors.onPrimary : colors.primaryStrong}
                                    />
                                    <Text
                                      variant="caption"
                                      color={posted ? colors.onPrimary : colors.primaryStrong}
                                      style={{ fontSize: 10.5, fontWeight: '700' }}
                                    >
                                      {posted ? 'Posted' : 'Draft'}
                                    </Text>
                                  </View>
                                </View>
                                <Text variant="caption" tone="muted" numberOfLines={1}>
                                  {metaSub || (posted ? 'Posted to ledger' : 'Tap to edit & post')}
                                </Text>
                              </View>

                              {posted ? (
                                <View style={styles.ledgerRightMeta}>
                                  {draftTx.amount ? (
                                    <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                                      ₹{draftTx.amount.toLocaleString('en-IN')}
                                    </Text>
                                  ) : null}
                                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                                </View>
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

                    {timeLabel ? (
                      <Text variant="caption" tone="muted" style={styles.msgTimestampLeft}>
                        {timeLabel}
                      </Text>
                    ) : null}
                  </View>
                )}
              </Animated.View>
            );
          }}
          ListFooterComponent={
            sending || backgroundProcessing ? (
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
                {elapsedSeconds >= 3 ? (
                  <Text variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                    {elapsedSeconds}s
                  </Text>
                ) : null}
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
          {attachingImage || pendingImages.length > 0 ? (
            <View style={{ gap: 6, marginBottom: space.xs }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.previewTray}
                style={styles.previewTrayScroll}
              >
                {pendingImages.map((img, idx) => {
                  const bytes = imageByteSize(img);
                  const isHeavy = bytes >= 1_500_000;
                  return (
                    <View key={`${img.uri}-${idx}`} style={styles.previewThumbWrap}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Preview attached image ${idx + 1}`}
                        onPress={() => setPreviewImage({ uri: img.uri, title: img.name || 'Receipt' })}
                        style={[
                          styles.previewThumbBox,
                          { borderColor: isHeavy ? alpha(colors.warning, 0.7) : alpha(colors.primary, 0.35) },
                        ]}
                      >
                        <Image source={{ uri: img.uri }} style={styles.previewThumbImg} resizeMode="cover" />
                        {bytes > 0 ? (
                          <View
                            style={[
                              styles.previewSizePill,
                              { backgroundColor: isHeavy ? alpha(colors.warning, 0.92) : 'rgba(0,0,0,0.62)' },
                            ]}
                          >
                            <Text variant="caption" style={styles.bubbleSizeText}>
                              {formatFileBytes(bytes)}
                            </Text>
                          </View>
                        ) : null}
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
                  );
                })}
                {attachingImage ? (
                  <View
                    style={[
                      styles.previewThumbBox,
                      styles.previewLoadingTile,
                      { backgroundColor: colors.surfaceStrong, borderColor: alpha(colors.primary, 0.25) },
                    ]}
                  >
                    <SparkPulse size="sm" color={colors.primaryStrong} />
                  </View>
                ) : null}
              </ScrollView>
              {hasLargePendingImages ? (
                <View style={styles.sizeHintRow}>
                  <Ionicons name="information-circle-outline" size={13} color={colors.warning} />
                  <Text variant="caption" color={colors.warning} numberOfLines={1} style={{ flexShrink: 1 }}>
                    Large photo ({formatFileBytes(totalPendingBytes)}) · may take longer on mobile data
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {setupNotice ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.setupNotice,
                {
                  backgroundColor: alpha(colors.warning, 0.12),
                  borderColor: alpha(colors.warning, 0.45),
                },
              ]}
            >
              <Ionicons name="key-outline" size={16} color={colors.warning} />
              <Text variant="caption" style={{ flex: 1 }}>
                {setupNotice}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open AI setup"
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                onPress={() => router.push('/automation/engine-cloud')}
                style={({ pressed }) => [
                  styles.setupNoticeAction,
                  { backgroundColor: colors.primarySolid, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text variant="caption" color={colors.onPrimary} style={{ fontWeight: '700' }}>
                  Open AI setup
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss AI setup notice"
                hitSlop={16}
                onPress={() => setSetupNotice(null)}
              >
                <Ionicons name="close" size={16} color={colors.mutedForeground} />
              </Pressable>
            </View>
          ) : null}

          <View style={styles.composerDockRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take receipt photo"
              disabled={sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES}
              onPress={() => void handleTakePhoto()}
              hitSlop={4}
              style={({ pressed }) => [
                styles.dockIconBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.14 : 0.1),
                  opacity:
                    sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES
                      ? 0.4
                      : pressed
                        ? 0.72
                        : 1,
                },
              ]}
            >
              <Ionicons name="camera-outline" size={19} color={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Upload receipt or bill image"
              disabled={sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES}
              onPress={() => void handlePickGallery()}
              hitSlop={4}
              style={({ pressed }) => [
                styles.dockIconBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, dark ? 0.14 : 0.1),
                  opacity:
                    sending || attachingImage || pendingImages.length >= MAX_CHAT_IMAGES
                      ? 0.4
                      : pressed
                        ? 0.72
                        : 1,
                },
              ]}
            >
              <Ionicons name="image-outline" size={19} color={colors.foreground} />
            </Pressable>

            <View
              style={[
                styles.dockInputPill,
                {
                  backgroundColor: colors.surfaceStrong,
                  borderColor:
                    pendingImages.length > 0
                      ? alpha(colors.primary, 0.38)
                      : alpha(colors.foreground, dark ? 0.14 : 0.1),
                },
              ]}
            >
              <TextInput
                ref={composerInputRef}
                value={draft}
                onChangeText={setDraft}
                placeholder={
                  pendingImages.length > 0
                    ? 'Add a note (optional)…'
                    : 'Ask or log an expense…'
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
            </View>

            {sending ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop generating"
                unstable_pressDelay={0}
                pressRetentionOffset={8}
                onPress={() => cancelActiveChatTurn()}
                style={({ pressed }) => [
                  styles.dockSendBtn,
                  {
                    backgroundColor: pressed ? alpha(colors.expense, 0.85) : alpha(colors.expense, 0.16),
                    borderWidth: 1,
                    borderColor: alpha(colors.expense, 0.45),
                  },
                ]}
              >
                <Ionicons name="stop" size={16} color={colors.expense} />
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send message"
                unstable_pressDelay={0}
                pressRetentionOffset={8}
                disabled={!draft.trim() && pendingImages.length === 0}
                onPress={() => void handleSend()}
                style={({ pressed }) => [
                  styles.dockSendBtn,
                  {
                    backgroundColor:
                      !draft.trim() && pendingImages.length === 0
                        ? colors.surfaceStrong
                        : pressed
                          ? alpha(colors.primarySolid, 0.85)
                          : colors.primarySolid,
                  },
                ]}
              >
                <Ionicons
                  name="arrow-up"
                  size={19}
                  color={
                    !draft.trim() && pendingImages.length === 0
                      ? colors.mutedForeground
                      : colors.onPrimary
                  }
                />
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      <ReceiptPreviewModal
        visible={previewImage !== null}
        uri={previewImage?.uri ?? null}
        title={previewImage?.title}
        onClose={() => setPreviewImage(null)}
      />

      <Sheet
        visible={historySheetOpen}
        onClose={() => setHistorySheetOpen(false)}
        title="Chat & share history"
        description="Reopen any conversation or shared receipt to view details, drafts, or failure messages."
        footer={
          <View style={{ gap: space.xs }}>
            <Button
              label="Full Share History"
              variant="tonal"
              icon="share-social-outline"
              fullWidth
              onPress={() => {
                setHistorySheetOpen(false);
                router.push('/automation/share-history');
              }}
            />
            {allThreads.length > 0 ? (
              <Button
                label="Clear history"
                variant="ghost"
                icon="trash-outline"
                fullWidth
                onPress={() => {
                  showAlert(
                    'Clear chat history?',
                    'This removes all saved AI conversations from this device. Posted and drafted transactions stay untouched.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Clear all',
                        style: 'destructive',
                        onPress: () => {
                          void clearChatThreads().then(() => {
                            setAllThreads([]);
                            if (!sendingRef.current) {
                              handleResetChat();
                            }
                            setHistorySheetOpen(false);
                            snackbar.show({ message: 'Chat history cleared' });
                          });
                        },
                      },
                    ],
                  );
                }}
              />
            ) : null}
          </View>
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <SegmentedControl<'ALL' | 'SHARE' | 'CHAT'>
            value={historyFilter}
            onChange={setHistoryFilter}
            dense
            options={[
              { value: 'ALL', label: 'All', count: allThreads.length },
              {
                value: 'SHARE',
                label: 'Shared',
                count: allThreads.filter((t) => t.source === 'share').length,
              },
              {
                value: 'CHAT',
                label: 'Chats',
                count: allThreads.filter((t) => t.source === 'chat').length,
              },
            ]}
          />

          {(() => {
            const visibleThreads = allThreads.filter((t) =>
              historyFilter === 'ALL'
                ? true
                : historyFilter === 'SHARE'
                  ? t.source === 'share'
                  : t.source === 'chat',
            );
            if (visibleThreads.length === 0) {
              return (
                <EmptyState
                  icon="chatbubbles-outline"
                  title="No saved conversations yet"
                  body="Chats and shared receipts appear here automatically so you can revisit drafts or retry failed runs anytime."
                />
              );
            }
            return (
              <View style={{ gap: space.xs }}>
                {visibleThreads.map((thread) => {
                  const effectiveStatus = deriveLatestThreadStatus(thread);
                  const statusTone =
                    effectiveStatus === 'posted' || effectiveStatus === 'drafted'
                      ? colors.income
                      : effectiveStatus === 'error'
                        ? colors.expense
                        : effectiveStatus === 'needs_input' || effectiveStatus === 'needs_auth'
                          ? colors.warning
                          : colors.primary;
                  const statusLabel =
                    effectiveStatus === 'posted'
                      ? 'Posted'
                      : effectiveStatus === 'drafted'
                        ? 'Drafted'
                        : effectiveStatus === 'error'
                          ? 'Failed'
                          : effectiveStatus === 'processing'
                            ? 'Processing'
                            : effectiveStatus === 'needs_input'
                              ? 'Needs detail'
                              : effectiveStatus === 'needs_auth'
                                ? 'Sign in'
                                : thread.source === 'share'
                                  ? 'Shared'
                                  : 'Chat';
                  const lastBubble = thread.messages[thread.messages.length - 1];
                  const snippet =
                    effectiveStatus === 'error' && thread.errorMessage
                      ? thread.errorMessage
                      : lastBubble?.content || 'Tap to open conversation';
                  const timeLabel = new Date(thread.updatedAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const isActive = thread.id === activeChatId;

                  return (
                    <Pressable
                      key={thread.id}
                      onPress={() => {
                        setHistorySheetOpen(false);
                        loadThreadIntoView(thread);
                      }}
                      style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }]}
                    >
                      <Card
                        padding={space.sm + 4}
                        style={[
                          styles.historyRowCard,
                          isActive ? { borderColor: alpha(colors.primary, 0.45) } : undefined,
                          effectiveStatus === 'error' ? { borderColor: alpha(colors.expense, 0.3) } : undefined,
                        ]}
                      >
                        <View style={styles.inlineRowBetween}>
                          <Text variant="label" numberOfLines={1} style={styles.flex}>
                            {thread.title}
                          </Text>
                          <View
                            style={[
                              styles.historyStatusBadge,
                              { backgroundColor: alpha(statusTone, 0.14) },
                            ]}
                          >
                            <Text variant="caption" color={statusTone} style={{ fontWeight: '700' }}>
                              {statusLabel}
                            </Text>
                          </View>
                        </View>
                        <Text
                          variant="caption"
                          color={effectiveStatus === 'error' ? colors.expense : colors.mutedForeground}
                          numberOfLines={2}
                        >
                          {snippet}
                        </Text>
                        <View style={styles.inlineRowBetween}>
                          <Text variant="caption" tone="muted">
                            {timeLabel} · {thread.messages.length} msg{thread.messages.length === 1 ? '' : 's'}
                          </Text>
                          <Pressable
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${thread.title}`}
                            onPress={() => {
                              void deleteChatThread(thread.id);
                              if (thread.id === activeChatId) handleResetChat();
                            }}
                          >
                            <Ionicons name="trash-outline" size={15} color={colors.mutedForeground} />
                          </Pressable>
                        </View>
                      </Card>
                    </Pressable>
                  );
                })}
              </View>
            );
          })()}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  headerShell: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    flex: 1,
    minWidth: 0,
  },
  headerCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBackBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  providerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 3,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  providerStripLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    flex: 1,
    minWidth: 0,
  },
  providerStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  providerStripText: {
    flex: 1,
    minWidth: 0,
    fontWeight: '500',
  },
  providerModePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: space.sm + 3,
    paddingVertical: 4,
  },
  chatContent: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: 96,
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
  promptTile: {
    width: '48.5%',
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: space.md,
    gap: space.sm,
    minHeight: 88,
    justifyContent: 'space-between',
  },
  promptTileIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.xs,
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
  bubbleSizePill: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  bubbleSizeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  previewSizePill: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  previewLoadingTile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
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
  setupNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    marginBottom: space.sm,
  },
  setupNoticeAction: {
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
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
  userColumn: {
    maxWidth: '84%',
    alignItems: 'flex-end',
    gap: 4,
  },
  userBubbleCard: {
    borderRadius: 18,
    borderTopRightRadius: 6,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm + 4,
    gap: space.xs + 2,
  },
  assistantTurn: {
    width: '100%',
    gap: space.xs + 2,
  },
  assistantCard: {
    width: '100%',
    borderRadius: 18,
    borderTopLeftRadius: 6,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: space.md + 2,
    gap: space.sm + 2,
  },
  msgTimestampRight: {
    fontSize: 11,
    paddingHorizontal: 4,
    fontVariant: ['tabular-nums'],
  },
  msgTimestampLeft: {
    fontSize: 11,
    paddingHorizontal: 4,
    fontVariant: ['tabular-nums'],
  },
  tracePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
  },
  ledgerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: space.sm + 4,
  },
  ledgerIconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  ledgerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  ledgerStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    flexShrink: 0,
  },
  ledgerRightMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  errorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm + 2,
  },
  errorFooterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  errorPrimaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: space.md + 2,
    paddingVertical: 8,
  },
  errorSecondaryPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: 8,
  },
  composerDockRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs + 2,
  },
  dockIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dockInputPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    paddingLeft: space.md,
    paddingRight: space.xs,
    minHeight: 40,
  },
  dockSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  errorBubbleBox: {
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: space.md,
    gap: space.md,
  },
  historyRowCard: {
    gap: 4,
  },
  historyStatusBadge: {
    borderRadius: 999,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  newCategoryBox: {
    gap: space.xs,
    paddingTop: space.xs,
  },
});
