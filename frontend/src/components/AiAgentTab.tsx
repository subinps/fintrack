import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUp,
  Bookmark,
  Check,
  CheckCircle2,
  Coffee,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  KeyRound,
  Loader2,
  Maximize2,
  MessageSquareText,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { PageHelpButton } from '@/components/system/PageGuide';
import { AiAssistantMark } from '@/components/system/SurfacePrimitives';
import { ChatMarkdown } from './ChatMarkdown';
import { TransactionDialog } from './TransactionDialog';
import api from '../lib/api';
import { aiSetupNoticeForSend } from '../lib/ai-setup-notice';
import { invalidateLedgerCaches } from '../lib/query-keys';
import { useAuth } from '../context/AuthContext';
import {
  useAddAccount,
  useAddCategory,
  useApproveTransaction,
  useGetAccounts,
  useGetCategories,
  type AccountInputPayload,
  type Category,
  type Transaction,
} from '../hooks/useQueries';
import { accountCategoryKind, defaultCategoryNames, type CategoryType } from '@/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from './CategoryAccountFields';
import {
  applyMemoryMutations,
  clearAiChatError,
  createWebCustomProviderId,
  getAiChatSnapshot,
  loadStoredAiConfig,
  loadStoredMemories,
  resetAiChatSession,
  runAiAgentTurnInBackground,
  saveStoredAiConfig,
  saveStoredMemories,
  setAiChatDraft,
  setAiChatPendingImages,
  subscribeAiChat,
  updateAiChatMessages,
  useAiProviders,
  useAiTools,
  useExecuteAiTool,
  useListAiModels,
  useSaveSyncedAiSettings,
  useSyncedAiSettings,
  useTestAiProvider,
  type AiChatItem,
  type AiImageAttachment,
  type AiWriteMode,
  type AiWritePolicy,
  type ExecutedToolTrace,
  type PendingWriteAction,
  type StoredAiAgentConfig,
  type StoredCustomProvider,
  type SuggestedAccountSpec,
  type WebLlmProviderId,
  type WebProviderModelInfo,
} from '../hooks/useAiAgent';

const CUSTOM_HOST_PRESETS = [
  { label: 'NVIDIA', baseUrl: 'https://integrate.api.nvidia.com/v1' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Ollama', baseUrl: 'http://localhost:11434/v1' },
  { label: 'LM Studio', baseUrl: 'http://localhost:1234/v1' },
] as const;

async function encodeReceiptImageFile(file: File): Promise<AiImageAttachment> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image'));
      el.src = objectUrl;
    });
    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 800) * scale));
    const height = Math.max(1, Math.round((img.height || 800) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] ?? '';
    return {
      mimeType: 'image/jpeg',
      base64,
      dataUrl,
      name: file.name,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const QUICK_PROMPTS = [
  {
    prompt: 'Record ₹240 coffee expense',
    title: 'Record ₹240 coffee expense',
    hint: 'Log from plain English',
    icon: Coffee,
  },
  {
    prompt: 'What is my net worth breakdown?',
    title: 'What is my net worth breakdown?',
    hint: 'Assets vs. liabilities',
    icon: PieChart,
  },
  {
    prompt: 'How much is safe to spend?',
    title: 'How much is safe to spend?',
    hint: 'Monthly budget room',
    icon: Wallet,
  },
  {
    prompt: 'Show my last 5 transactions',
    title: 'Show my last 5 transactions',
    hint: 'Latest ledger entries',
    icon: History,
  },
] as const;

type WorkspaceView = 'chat' | 'setup' | 'memories';

interface SavedTxInfo {
  id: number;
  description: string;
  status: 'DRAFT' | 'COMPLETED';
  toolName: string;
}

const WRITE_TX_TOOLS = new Set([
  'quick_add_expense',
  'create_transaction',
  'post_transaction',
  'transfer_between_accounts',
  'update_transaction',
]);

function extractSavedTransactions(tools?: ExecutedToolTrace[]): SavedTxInfo[] {
  if (!tools?.length) return [];
  const out: SavedTxInfo[] = [];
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
    const txObj =
      res.transaction && typeof res.transaction === 'object'
        ? (res.transaction as Record<string, unknown>)
        : null;
    const status = String(res.status ?? createdObj?.status ?? txObj?.status ?? '').toUpperCase();
    if (status === 'VOIDED') continue;
    const rawId = Number(res.id ?? res.transactionId ?? createdObj?.id ?? txObj?.id);
    if (!Number.isFinite(rawId) || rawId <= 0 || seen.has(rawId)) continue;
    seen.add(rawId);
    const description = String(
      res.description ??
        createdObj?.description ??
        txObj?.description ??
        tool.arguments?.description ??
        tool.label ??
        'Transaction',
    );
    out.push({
      id: rawId,
      description,
      status: status === 'COMPLETED' ? 'COMPLETED' : 'DRAFT',
      toolName: tool.tool,
    });
  }
  return out;
}

function getToolTransactionId(tool: ExecutedToolTrace): number | null {
  if (tool.isError || !tool.result || typeof tool.result !== 'object') return null;
  if (tool.access !== 'write:transactions' && !WRITE_TX_TOOLS.has(tool.tool)) return null;
  const res = tool.result as Record<string, unknown>;
  const createdObj =
    res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
  const txObj =
    res.transaction && typeof res.transaction === 'object'
      ? (res.transaction as Record<string, unknown>)
      : null;
  const status = String(res.status ?? createdObj?.status ?? txObj?.status ?? '').toUpperCase();
  if (status === 'VOIDED') return null;
  const rawId = Number(res.id ?? res.transactionId ?? createdObj?.id ?? txObj?.id);
  return Number.isFinite(rawId) && rawId > 0 ? rawId : null;
}

function SuggestedAccountsCard({
  action,
  existingAccountNames,
  dynamicCategories,
  writeMode,
  paymentAccounts,
  expenseAccounts,
  resolved,
  skipped,
  busy,
  onCreateCategory,
  onCreateAccount,
  onRunFollowUp,
  onSkip,
}: {
  action: PendingWriteAction;
  existingAccountNames: Set<string>;
  dynamicCategories: Category[];
  writeMode: AiWriteMode;
  paymentAccounts: Array<{ id: number; name: string; type: string }>;
  expenseAccounts: Array<{ id: number; name: string }>;
  resolved?: boolean;
  skipped?: boolean;
  busy: boolean;
  onCreateCategory: (name: string, type: string) => Promise<void>;
  onCreateAccount: (spec: SuggestedAccountSpec, extraPayload?: Partial<AccountInputPayload>) => Promise<void>;
  onRunFollowUp: (
    followUp: NonNullable<PendingWriteAction['followUpAction']>,
    editedArgs: Record<string, unknown>,
    rememberDefaultAccount?: string,
  ) => Promise<void>;
  onSkip: () => void;
}) {
  const initialSpecs = action.suggestedAccounts ?? [];
  const [specs, setSpecs] = useState<SuggestedAccountSpec[]>(initialSpecs);
  const [createdNames, setCreatedNames] = useState<string[]>([]);
  const [creatingIdx, setCreatingIdx] = useState<number | null>(null);
  const [termsByIdx, setTermsByIdx] = useState<Record<number, CategoryAccountTerms>>({});
  const [newCategoryIdx, setNewCategoryIdx] = useState<number | null>(null);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);

  const categoriesForType = (type: SuggestedAccountSpec['type'], currentSubType?: string) => {
    const defaults = defaultCategoryNames(type as CategoryType);
    const dynamic = dynamicCategories.filter((c) => c.type === type).map((c) => c.name);
    const list = Array.from(new Set([...defaults, ...dynamic])).sort((a, b) => a.localeCompare(b));
    const trimmed = currentSubType?.trim();
    if (trimmed && !list.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      list.unshift(trimmed);
    }
    return list;
  };

  const allCreated =
    specs.length > 0 &&
    specs.every(
      (s) =>
        createdNames.includes(s.name.toLowerCase()) ||
        existingAccountNames.has(s.name.toLowerCase()),
    );

  const updateSpec = (idx: number, patch: Partial<SuggestedAccountSpec>) => {
    setSpecs((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  if (skipped) {
    return (
      <div className="rounded-xl border border-border bg-background/60 p-3 text-[12px] text-muted-foreground">
        Skipped account creation
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary-soft/20 p-3 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">Create missing account</span>
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-medium text-primary-strong">
          Prefilled
        </span>
      </div>

      <div className="space-y-2.5">
        {specs.map((spec, idx) => {
          const isCreated =
            createdNames.includes(spec.name.toLowerCase()) ||
            existingAccountNames.has(spec.name.toLowerCase());
          const availableCategories = categoriesForType(spec.type, spec.subType);
          const resolvedSubType = spec.subType?.trim() || availableCategories[0] || '';
          const terms = termsByIdx[idx] ?? EMPTY_CATEGORY_TERMS;
          const kind = accountCategoryKind(spec.type, resolvedSubType);
          const openingStr =
            spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
              ? String(spec.openingBalance)
              : '';

          return (
            <div key={idx} className="space-y-2 rounded-lg border border-border bg-background/85 p-2.5">
              {spec.reason ? (
                <p className="text-[11px] text-muted-foreground">{spec.reason}</p>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Name</Label>
                  <Input
                    value={spec.name}
                    disabled={isCreated}
                    onChange={(e) => updateSpec(idx, { name: e.target.value })}
                    className="h-8 text-[12px]"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Type</Label>
                  <Select
                    value={spec.type}
                    disabled={isCreated}
                    onValueChange={(val) => {
                      const nextType = val as SuggestedAccountSpec['type'];
                      const nextCats = categoriesForType(nextType);
                      updateSpec(idx, { type: nextType, subType: nextCats[0] ?? '' });
                      setTermsByIdx((prev) => ({ ...prev, [idx]: EMPTY_CATEGORY_TERMS }));
                      if (newCategoryIdx === idx) setNewCategoryIdx(null);
                    }}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="EXPENSE">Expense</SelectItem>
                      <SelectItem value="INCOME">Income</SelectItem>
                      <SelectItem value="ASSET">Asset (Bank/Cash)</SelectItem>
                      <SelectItem value="LIABILITY">Liability (Card/Loan)</SelectItem>
                      <SelectItem value="EQUITY">Equity</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Ledger group
                  </Label>
                  <Select
                    value={resolvedSubType}
                    disabled={isCreated}
                    onValueChange={(val) => {
                      if (val === '__create_new__') {
                        setNewCategoryIdx(idx);
                        setNewCategoryDraft('');
                        return;
                      }
                      updateSpec(idx, { subType: val });
                      if (newCategoryIdx === idx) setNewCategoryIdx(null);
                    }}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue placeholder="Choose group" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCategories.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                      <SelectItem value="__create_new__">+ Create new group…</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {(spec.type === 'ASSET' || spec.type === 'LIABILITY' || spec.openingBalance !== undefined) ? (
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Opening balance (₹)
                    </Label>
                    <Input
                      type="number"
                      value={spec.openingBalance ?? ''}
                      disabled={isCreated}
                      placeholder="0"
                      onChange={(e) =>
                        updateSpec(idx, {
                          openingBalance: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="h-8 text-[12px]"
                    />
                  </div>
                ) : null}
              </div>

              {!isCreated && newCategoryIdx === idx ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface/60 p-2">
                  <Input
                    value={newCategoryDraft}
                    placeholder={`New ${spec.type.toLowerCase()} group name…`}
                    onChange={(e) => setNewCategoryDraft(e.target.value)}
                    className="h-8 flex-1 text-[12px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-[11px]"
                    disabled={!newCategoryDraft.trim() || savingCategory}
                    onClick={async () => {
                      const clean = newCategoryDraft.trim();
                      if (!clean) return;
                      setSavingCategory(true);
                      try {
                        await onCreateCategory(clean, spec.type);
                        updateSpec(idx, { subType: clean });
                        setNewCategoryIdx(null);
                        setNewCategoryDraft('');
                      } finally {
                        setSavingCategory(false);
                      }
                    }}
                  >
                    {savingCategory ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                    Save group
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-[11px]"
                    onClick={() => {
                      setNewCategoryIdx(null);
                      setNewCategoryDraft('');
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}

              {!isCreated && kind ? (
                <CategoryAccountFields
                  type={spec.type}
                  subType={resolvedSubType}
                  terms={terms}
                  onChange={(nextTerms) => setTermsByIdx((prev) => ({ ...prev, [idx]: nextTerms }))}
                  openingBalance={openingStr}
                  onOpeningBalanceChange={(nextVal) =>
                    updateSpec(idx, {
                      openingBalance: nextVal.trim() === '' ? undefined : Number(nextVal),
                    })
                  }
                  idPrefix={`ai-suggest-${idx}`}
                />
              ) : null}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                {isCreated ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {spec.name} created
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 gap-1.5"
                    disabled={creatingIdx !== null || !spec.name.trim()}
                    onClick={async () => {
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
                  >
                    {creatingIdx === idx ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    Create {spec.name || 'Account'} ({spec.type})
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {action.followUpAction && allCreated ? (
        <ActionApprovalCard
          action={{
            id: `${action.id}-followup`,
            tool: action.followUpAction.tool,
            label: action.followUpAction.label,
            arguments: action.followUpAction.arguments,
          }}
          writeMode={writeMode}
          paymentAccounts={paymentAccounts}
          expenseAccounts={expenseAccounts}
          resolved={resolved}
          skipped={false}
          busy={busy}
          onApprove={(editedArgs, rememberDefault) => {
            if (action.followUpAction) {
              void onRunFollowUp(action.followUpAction, editedArgs, rememberDefault);
            }
          }}
          onSkip={onSkip}
        />
      ) : !allCreated ? (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" className="h-7 text-[11px]" onClick={onSkip}>
            Dismiss
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function matchAccountByName<T extends { name: string }>(accounts: T[], query: string): string {
  const clean = query.trim().toLowerCase();
  if (!clean) return '';
  return (
    accounts.find((a) => a.name.toLowerCase() === clean)?.name ??
    accounts.find((a) => a.name.toLowerCase().includes(clean) || clean.includes(a.name.toLowerCase()))?.name ??
    ''
  );
}

function extractActionConfirmation(
  toolName: string,
  result: unknown,
): PendingWriteAction['confirmation'] | null {
  if (!result || typeof result !== 'object') return null;
  const obj = result as {
    code?: unknown;
    error?: unknown;
    message?: unknown;
    details?: {
      confirmField?: unknown;
      warnings?: Array<{ accountId?: number; accountName?: string; balanceAfterPaise?: string }>;
      amountPaise?: unknown;
    };
  };
  const code = typeof obj.code === 'string' ? obj.code : '';
  if (code !== 'OVERDRAFT_CONFIRMATION_REQUIRED' && code !== 'LARGE_AMOUNT_CONFIRMATION_REQUIRED') {
    return null;
  }
  const kind: 'overdraft' | 'large' = code === 'OVERDRAFT_CONFIRMATION_REQUIRED' ? 'overdraft' : 'large';
  const camelTool = toolName === 'record_investment_trade';
  const fallbackField =
    kind === 'overdraft'
      ? camelTool
        ? 'confirmOverdraft'
        : 'confirm_overdraft'
      : camelTool
        ? 'confirmLargeAmount'
        : 'confirm_large_amount';
  const field =
    typeof obj.details?.confirmField === 'string' && obj.details.confirmField.trim()
      ? obj.details.confirmField.trim()
      : fallbackField;
  const warnings = Array.isArray(obj.details?.warnings) ? obj.details!.warnings : undefined;
  const first = warnings?.[0];
  const fmt = (raw: string | number | undefined) => {
    const n = Number(raw ?? 0);
    return Number.isFinite(n)
      ? (n / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })
      : '';
  };
  const message =
    kind === 'overdraft' && first?.accountName && first.balanceAfterPaise
      ? `${first.accountName} will go to ${fmt(first.balanceAfterPaise)} after this entry. Post anyway?`
      : kind === 'large' && obj.details?.amountPaise !== undefined
        ? `This entry moves ${fmt(String(obj.details.amountPaise))}. Confirm to post anyway?`
        : typeof obj.error === 'string' && obj.error.trim()
          ? obj.error.trim()
          : typeof obj.message === 'string' && obj.message.trim()
            ? obj.message.trim()
            : kind === 'overdraft'
              ? 'This entry would take a cash or bank account below zero. Post anyway?'
              : 'This entry moves ₹10 lakh or more. Post anyway?';
  return { kind, field, message, ...(warnings ? { warnings } : {}) };
}

function ActionApprovalCard({
  action,
  writeMode,
  paymentAccounts,
  expenseAccounts,
  resolved,
  skipped,
  busy,
  savedTxId,
  onOpenTx,
  onQuickCreateAccount,
  onApprove,
  onSkip,
}: {
  action: PendingWriteAction;
  writeMode: AiWriteMode;
  paymentAccounts: Array<{ id: number; name: string; type: string }>;
  expenseAccounts: Array<{ id: number; name: string }>;
  resolved?: boolean;
  skipped?: boolean;
  busy: boolean;
  savedTxId?: number | null;
  onOpenTx?: (txId: number) => void;
  onQuickCreateAccount?: (spec: SuggestedAccountSpec) => Promise<void>;
  onApprove: (editedArgs: Record<string, unknown>, rememberDefaultAccount?: string) => void;
  onSkip: () => void;
}) {
  const isQuickExpense = action.tool === 'quick_add_expense';
  const initialPaid = String(action.arguments?.paid_from ?? action.arguments?.paidFrom ?? '').trim();
  const initialCategory = String(action.arguments?.category ?? '').trim();

  const matchedPaid = useMemo(
    () => matchAccountByName(paymentAccounts, initialPaid),
    [paymentAccounts, initialPaid],
  );
  const matchedCat = useMemo(
    () => matchAccountByName(expenseAccounts, initialCategory),
    [expenseAccounts, initialCategory],
  );

  const [selectedAccount, setSelectedAccount] = useState(() => matchedPaid || initialPaid);
  const [selectedCategory, setSelectedCategory] = useState(() => matchedCat || initialCategory);
  const [editingAccount, setEditingAccount] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(false);
  const [creatingMissing, setCreatingMissing] = useState<'paid' | 'cat' | null>(null);

  useEffect(() => {
    if (matchedPaid && (!selectedAccount || selectedAccount === initialPaid)) {
      setSelectedAccount(matchedPaid);
    }
  }, [matchedPaid, selectedAccount, initialPaid]);

  useEffect(() => {
    if (matchedCat && (!selectedCategory || selectedCategory === initialCategory)) {
      setSelectedCategory(matchedCat);
    }
  }, [matchedCat, selectedCategory, initialCategory]);

  const amount = action.arguments?.amount;
  const description = String(action.arguments?.description ?? action.label ?? action.tool);
  const missingAccount = isQuickExpense && !selectedAccount.trim();
  const missingCategory = isQuickExpense && expenseAccounts.length > 0 && !selectedCategory.trim();
  const missingAny = missingAccount || missingCategory;

  const canOpenSaved = Boolean(resolved && savedTxId && onOpenTx);

  return (
    <div
      role={canOpenSaved ? 'button' : undefined}
      tabIndex={canOpenSaved ? 0 : undefined}
      onClick={canOpenSaved ? () => onOpenTx!(savedTxId!) : undefined}
      onKeyDown={
        canOpenSaved
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenTx!(savedTxId!);
              }
            }
          : undefined
      }
      className={cn(
        'space-y-2.5 rounded-xl border border-primary/30 bg-primary-soft/25 p-3 text-[12px]',
        canOpenSaved && 'cursor-pointer transition-colors hover:border-primary/60 hover:bg-primary-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">
          {isQuickExpense ? `${description} · ₹${amount ?? ''}` : action.label || action.tool}
        </span>
        {isQuickExpense && !resolved && !skipped ? (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-medium',
              missingAny
                ? 'bg-warning-soft/50 text-warning'
                : 'bg-success-soft/50 text-success',
            )}
          >
            {missingAny ? 'Needs account' : 'Draft ready'}
          </span>
        ) : null}
      </div>

      {isQuickExpense && !resolved && !skipped ? (
        <div className="space-y-2">
          {/* Paid from: ask dropdown ONLY if missing or user clicked Change */}
          {missingAccount || editingAccount ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-background/80 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-medium text-foreground">
                  {missingAccount ? 'Which account did you pay from?' : 'Change paying account'}
                </Label>
                {editingAccount && !missingAccount ? (
                  <button
                    type="button"
                    onClick={() => setEditingAccount(false)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Done
                  </button>
                ) : null}
              </div>
              <Select
                value={selectedAccount}
                onValueChange={(val) => {
                  setSelectedAccount(val);
                  setEditingAccount(false);
                }}
              >
                <SelectTrigger className={cn('h-8 bg-background text-[12px]', missingAccount && 'border-primary')}>
                  <SelectValue placeholder="Choose bank, cash, or card…" />
                </SelectTrigger>
                <SelectContent>
                  {paymentAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.name}>
                      {acc.name} ({acc.type === 'LIABILITY' ? 'Card/Debt' : 'Bank/Cash'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {initialPaid && !matchedPaid && onQuickCreateAccount ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-[11px]"
                  disabled={creatingMissing !== null}
                  onClick={async () => {
                    setCreatingMissing('paid');
                    try {
                      await onQuickCreateAccount({
                        name: initialPaid,
                        type: /card|loan/i.test(initialPaid) ? 'LIABILITY' : 'ASSET',
                        subType: /card/i.test(initialPaid) ? 'Credit Card' : /cash/i.test(initialPaid) ? 'Cash' : 'Bank',
                      });
                      setSelectedAccount(initialPaid);
                      setEditingAccount(false);
                    } finally {
                      setCreatingMissing(null);
                    }
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Create “{initialPaid}” account
                </Button>
              ) : null}
              {selectedAccount ? (
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={rememberAccount}
                    onChange={(e) => setRememberAccount(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span>Remember {selectedAccount} as default account</span>
                </label>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                Paid from: <strong className="font-medium text-foreground">{selectedAccount}</strong>
              </span>
              <button
                type="button"
                onClick={() => setEditingAccount(true)}
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <Pencil className="h-3 w-3" />
                Change
              </button>
            </div>
          )}

          {/* Category: ask dropdown ONLY if missing or user clicked Change */}
          {missingCategory || editingCategory ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-background/80 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-medium text-foreground">
                  {missingCategory ? 'Choose expense ledger' : 'Change expense ledger'}
                </Label>
                {editingCategory && !missingCategory ? (
                  <button
                    type="button"
                    onClick={() => setEditingCategory(false)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Done
                  </button>
                ) : null}
              </div>
              <Select
                value={selectedCategory}
                onValueChange={(val) => {
                  setSelectedCategory(val);
                  setEditingCategory(false);
                }}
              >
                <SelectTrigger className={cn('h-8 bg-background text-[12px]', missingCategory && 'border-primary')}>
                  <SelectValue placeholder="Choose expense ledger…" />
                </SelectTrigger>
                <SelectContent>
                  {expenseAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.name}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {initialCategory && !matchedCat && onQuickCreateAccount ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-[11px]"
                  disabled={creatingMissing !== null}
                  onClick={async () => {
                    setCreatingMissing('cat');
                    try {
                      await onQuickCreateAccount({
                        name: initialCategory,
                        type: 'EXPENSE',
                        subType: initialCategory,
                      });
                      setSelectedCategory(initialCategory);
                      setEditingCategory(false);
                    } finally {
                      setCreatingMissing(null);
                    }
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Create “{initialCategory}” expense ledger
                </Button>
              ) : null}
            </div>
          ) : selectedCategory ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                Ledger: <strong className="font-medium text-foreground">{selectedCategory}</strong>
              </span>
              {expenseAccounts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setEditingCategory(true)}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  <Pencil className="h-3 w-3" />
                  Change
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : !isQuickExpense ? (
        <div className="space-y-1 rounded bg-background/60 p-2 text-[11px] text-muted-foreground">
          {Object.entries(action.arguments ?? {}).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <span className="font-medium text-foreground">{k}</span>
              <span className="truncate">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
            </div>
          ))}
        </div>
      ) : null}

      {!resolved && !skipped && action.confirmation ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11px] text-foreground"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {action.confirmation.kind === 'overdraft'
                ? 'Account will go below zero'
                : 'Confirm large amount'}
            </p>
            <p className="text-muted-foreground">{action.confirmation.message}</p>
          </div>
        </div>
      ) : null}

      {resolved ? (
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-success">
            <Check className="h-3.5 w-3.5" />
            {selectedAccount ? `Saved using ${selectedAccount}` : 'Saved to fynd.money'}
          </span>
          {savedTxId && onOpenTx ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-strong">
              <Pencil className="h-3 w-3" />
              Edit
            </span>
          ) : null}
        </div>
      ) : skipped ? (
        <span className="text-muted-foreground">Skipped</span>
      ) : (
        <div className="flex items-center gap-2 pt-0.5">
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5"
            disabled={busy || missingAny}
            onClick={() => {
              const confirmExtra = action.confirmation
                ? { [action.confirmation.field]: true }
                : {};
              const nextArgs = isQuickExpense
                ? {
                    ...action.arguments,
                    paid_from: selectedAccount,
                    ...(selectedCategory ? { category: selectedCategory } : {}),
                    ...confirmExtra,
                  }
                : { ...action.arguments, ...confirmExtra };
              onApprove(nextArgs, isQuickExpense && rememberAccount && selectedAccount ? selectedAccount : undefined);
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {action.confirmation
              ? 'Post anyway'
              : writeMode === 'DIRECT'
                ? 'Post'
                : 'Save Draft'}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy} onClick={onSkip}>
            {action.confirmation ? 'Go back' : 'Skip'}
          </Button>
        </div>
      )}
    </div>
  );
}

export function AiAgentWorkspace({
  compact = false,
  onExpandToTab,
}: {
  compact?: boolean;
  onExpandToTab?: () => void;
}) {
  const providersQuery = useAiProviders();
  const syncedSettingsQuery = useSyncedAiSettings();
  const saveSyncedSettings = useSaveSyncedAiSettings();
  const accountsQuery = useGetAccounts();
  const categoriesQuery = useGetCategories();
  const addAccount = useAddAccount();
  const addCategory = useAddCategory();
  const approveTx = useApproveTransaction();
  const testProvider = useTestAiProvider();
  const queryClient = useQueryClient();
  const chatSnapshot = useSyncExternalStore(subscribeAiChat, getAiChatSnapshot, getAiChatSnapshot);
  const { messages, draft, pendingImages, liveStatus, inFlight: isAiPending, lastError: lastChatError } = chatSnapshot;
  const setMessages = updateAiChatMessages;
  const setDraft = setAiChatDraft;
  const setPendingImages = setAiChatPendingImages;

  const listModelsMutation = useListAiModels();
  const executeTool = useExecuteAiTool();

  const [config, setConfig] = useState<StoredAiAgentConfig>(() => loadStoredAiConfig());
  const [memories, setMemories] = useState<string[]>(() => loadStoredMemories());
  const [newMemoryDraft, setNewMemoryDraft] = useState('');
  const [defaultMemAccount, setDefaultMemAccount] = useState('');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [postingDraftId, setPostingDraftId] = useState<number | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [loadingEditTxId, setLoadingEditTxId] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [modelPickerTarget, setModelPickerTarget] = useState<'text' | 'vision' | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<'ALL' | 'VISION' | 'FREE'>('ALL');
  const [fetchedModels, setFetchedModels] = useState<WebProviderModelInfo[]>([]);
  const [modelSource, setModelSource] = useState<'live' | 'preset'>('preset');
  const [quickPickTarget, setQuickPickTarget] = useState<'text' | 'vision'>('text');
  // One provider-health source for Setup and Chat (P1-2): the last Test
  // probe result, falling back to the last chat failure. A saved key alone
  // is "Configured", never "Ready".
  const [lastTest, setLastTest] = useState<
    | { ok: true; provider: string; model: string; at: number }
    | { ok: false; message: string; at: number }
    | null
  >(null);
  // The server's probe verdict from the last settings save/load (P1-2):
  // READY only when the provider actually answered.
  const [serverHealth, setServerHealth] = useState<{
    status: 'READY' | 'SAVED_UNVERIFIED';
    message?: string;
    model?: string;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      toast.error('Could not copy message');
    }
  };
  const hydratedSyncRef = useRef(false);

  const providers = useMemo(() => providersQuery.data ?? [], [providersQuery.data]);
  const activePreset = useMemo(
    () => providers.find((item) => item.id === config.provider) ?? providers[0],
    [providers, config.provider],
  );
  const customProviders = useMemo(() => config.customProviders ?? [], [config.customProviders]);
  const activeCustomProvider = useMemo(
    () =>
      config.provider === 'openai_compatible'
        ? customProviders.find((c) => c.id === config.activeCustomProviderId) ?? customProviders[0] ?? null
        : null,
    [config.activeCustomProviderId, config.provider, customProviders],
  );
  const activeEntry = activeCustomProvider ?? config.entries[config.provider];
  const activeProviderDisplayName = activeCustomProvider?.name || activePreset?.label || 'fynd.money AI';

  const isConfigured = activePreset?.requiresApiKey
    ? Boolean(activeEntry.apiKey.trim() || activeEntry.hasApiKey)
    : Boolean(activeEntry.baseUrl.trim());

  useEffect(() => {
    if (isConfigured) setSetupNotice(null);
  }, [isConfigured]);

  // Changing provider, key, model or base URL invalidates the last probe.
  useEffect(() => {
    setLastTest(null);
    clearAiChatError();
    setServerHealth(null);
  }, [config.provider, activeEntry.apiKey, activeEntry.model, activeEntry.baseUrl]);

  // Adopt the server's probe verdict whenever settings load or save.
  useEffect(() => {
    const remote = syncedSettingsQuery.data;
    if (remote?.status) {
      setServerHealth({
        status: remote.status,
        message: remote.providerHealth?.message,
        model: remote.providerHealth?.model,
      });
    }
  }, [syncedSettingsQuery.data]);

  const providerStatus: { label: string; tone: 'ready' | 'configured' | 'error' | 'setup'; detail: string } = !isConfigured
    ? { label: 'Not set up', tone: 'setup', detail: 'Connect an API key to start chatting' }
    : lastTest?.ok === false
      ? { label: 'Connection issue', tone: 'error', detail: lastTest.message }
      : lastChatError
        ? { label: 'Connection issue', tone: 'error', detail: lastChatError }
        : lastTest?.ok
          ? { label: 'Ready', tone: 'ready', detail: `${lastTest.model} · verified ${new Date(lastTest.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` }
          : serverHealth?.status === 'READY'
            ? { label: 'Ready', tone: 'ready', detail: `${serverHealth.model ?? activeEntry.model} · verified by the server probe` }
            : serverHealth?.status === 'SAVED_UNVERIFIED'
              ? {
                  label: 'Configured',
                  tone: 'configured',
                  detail: serverHealth.message ?? 'Saved, but the provider did not answer the server probe — run Test in Setup',
                }
              : { label: 'Configured', tone: 'configured', detail: 'Key saved — run Test in Setup to verify the connection' };

  const [view, setView] = useState<WorkspaceView>(() => {
    const initial = loadStoredAiConfig();
    const entry = initial.entries[initial.provider];
    const configured = initial.provider === 'openai_compatible'
      ? Boolean(entry?.baseUrl?.trim())
      : Boolean(entry?.apiKey?.trim() || entry?.hasApiKey);
    return configured ? 'chat' : 'setup';
  });

  const handleFetchModels = async (
    targetProvider: WebLlmProviderId = config.provider,
    overrideKey?: string,
    overrideBaseUrl?: string,
    notify = false,
  ) => {
    const entry = config.entries[targetProvider];
    try {
      const res = await listModelsMutation.mutateAsync({
        provider: targetProvider,
        ...(targetProvider === 'openai_compatible' && activeCustomProvider
          ? { customProviderId: activeCustomProvider.id }
          : {}),
        apiKey: overrideKey ?? entry?.apiKey,
        baseUrl: overrideBaseUrl ?? entry?.baseUrl,
      });
      setFetchedModels(res.models);
      setModelSource(res.source);

      if (res.source === 'live' && res.models.length > 0) {
        const liveIds = new Set(res.models.map((m) => m.id));
        const presetMeta = providers.find((item) => item.id === targetProvider);
        const pickBestText = (): string => {
          if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
            return 'openrouter/free';
          }
          if (presetMeta && liveIds.has(presetMeta.defaultModel)) {
            return presetMeta.defaultModel;
          }
          return res.models.find((m) => m.isFree)?.id ?? res.models[0].id;
        };
        const pickBestVision = (): string => {
          if (targetProvider === 'openrouter' && liveIds.has('openrouter/free')) {
            return 'openrouter/free';
          }
          if (presetMeta?.defaultVisionModel && liveIds.has(presetMeta.defaultVisionModel)) {
            return presetMeta.defaultVisionModel;
          }
          return (
            res.models.find((m) => m.isFree && m.supportsImage)?.id ??
            res.models.find((m) => m.supportsImage)?.id ??
            pickBestText()
          );
        };

        setConfig((prev) => {
          const cur = prev.entries[targetProvider];
          if (!cur) return prev;
          const nextModel = liveIds.has(cur.model) ? cur.model : pickBestText();
          const nextVision = liveIds.has(cur.visionModel) ? cur.visionModel : pickBestVision();
          if (nextModel === cur.model && nextVision === cur.visionModel) return prev;
          return {
            ...prev,
            entries: {
              ...prev.entries,
              [targetProvider]: {
                ...cur,
                model: nextModel,
                visionModel: nextVision,
              },
            },
          };
        });
      }

      if (notify) {
        if (res.source === 'live') {
          toast.success(`Loaded ${res.models.length} live models`);
        } else if (res.error) {
          toast.info(`Using curated models (${res.error})`);
        }
      }
    } catch (error) {
      if (notify) {
        toast.error(error instanceof Error ? error.message : 'Could not fetch live models');
      }
    }
  };

  useEffect(() => {
    if (view !== 'setup') return;
    setModelPickerTarget(null);
    setModelSearch('');
    void handleFetchModels(config.provider, activeEntry?.apiKey, activeEntry?.baseUrl, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, config.provider]);

  const catalogModels = useMemo<WebProviderModelInfo[]>(() => {
    if (fetchedModels.length > 0) return fetchedModels;
    return (activePreset?.suggestedModels ?? []).map((id, idx) => ({
      id,
      label: id,
      description: idx === 0 ? 'Recommended' : 'Preset model',
      supportsImage: true,
      supportsTools: true,
      isFree: id.endsWith(':free') || id === 'openrouter/free',
      isPreset: true,
    }));
  }, [fetchedModels, activePreset]);

  const filteredCatalogModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return catalogModels.filter((m) => {
      if (modelFilter === 'VISION' && !m.supportsImage) return false;
      if (modelFilter === 'FREE' && !m.isFree) return false;
      if (modelPickerTarget === 'vision' && !m.supportsImage && !q) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        (m.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [catalogModels, modelSearch, modelFilter, modelPickerTarget]);

  const paymentAccounts = useMemo(
    () =>
      (accountsQuery.data ?? []).filter(
        (a) => a.type === 'ASSET' || a.type === 'LIABILITY',
      ),
    [accountsQuery.data],
  );
  const expenseAccounts = useMemo(
    () => (accountsQuery.data ?? []).filter((a) => a.type === 'EXPENSE'),
    [accountsQuery.data],
  );
  const existingAccountNames = useMemo(
    () => new Set((accountsQuery.data ?? []).map((a) => a.name.toLowerCase())),
    [accountsQuery.data],
  );

  useEffect(() => {
    saveStoredAiConfig(config);
  }, [config]);

  useEffect(() => {
    if (hydratedSyncRef.current || syncedSettingsQuery.isLoading) return;
    const remote = syncedSettingsQuery.data;
    if (remote === undefined) return;
    hydratedSyncRef.current = true;

    if (remote) {
      const mergedEntries = { ...config.entries };
      (Object.keys(mergedEntries) as WebLlmProviderId[]).forEach((key) => {
        if (remote.entries?.[key]) {
          mergedEntries[key] = { ...mergedEntries[key], ...remote.entries[key] };
        }
      });
      const nextConfig: StoredAiAgentConfig = {
        provider: remote.provider && remote.provider in mergedEntries ? remote.provider : config.provider,
        activeCustomProviderId: remote.activeCustomProviderId ?? config.activeCustomProviderId ?? null,
        writePolicy: remote.writePolicy,
        writeMode: remote.writeMode,
        entries: mergedEntries,
        customProviders:
          Array.isArray(remote.customProviders) && remote.customProviders.length > 0
            ? remote.customProviders
            : config.customProviders,
      };
      setConfig(nextConfig);
      saveStoredAiConfig(nextConfig);
      const syncedMemories = saveStoredMemories(remote.memories ?? []);
      setMemories(syncedMemories);
      const entry = nextConfig.entries[nextConfig.provider];
      const hasReadyCreds =
        nextConfig.provider === 'openai_compatible'
          ? Boolean(entry?.baseUrl?.trim())
          : Boolean(entry?.apiKey?.trim() || entry?.hasApiKey);
      if (hasReadyCreds) {
        setView((prev) => (prev === 'setup' ? 'chat' : prev));
      }
      return;
    }

    // First-time migration: push existing local Web config/memories to encrypted server storage
    const hasLocalConfig =
      memories.length > 0 ||
      Object.values(config.entries).some((entry) => Boolean(entry.apiKey.trim() || entry.hasApiKey));
    if (hasLocalConfig) {
      saveSyncedSettings.mutate({ ...config, memories });
    }
  }, [config, memories, saveSyncedSettings, syncedSettingsQuery.data, syncedSettingsQuery.isLoading]);

  const syncSettingsToServer = (
    nextConfig: StoredAiAgentConfig = config,
    nextMemories: string[] = memories,
  ) => {
    saveSyncedSettings.mutate(
      {
        ...nextConfig,
        memories: nextMemories,
      },
      {
        onSuccess: (redacted) => {
          setConfig((prev) => ({
            ...prev,
            activeCustomProviderId: redacted.activeCustomProviderId ?? prev.activeCustomProviderId,
            entries: {
              ...prev.entries,
              ...redacted.entries,
            },
            customProviders: redacted.customProviders ?? prev.customProviders,
          }));
          if (redacted.status) {
            setServerHealth({
              status: redacted.status,
              message: redacted.providerHealth?.message,
              model: redacted.providerHealth?.model,
            });
          }
        },
        onError: (error) => {
          const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
          if (code === 'MODEL_NOT_CHAT_CAPABLE') {
            setServerHealth({
              status: 'SAVED_UNVERIFIED',
              message: 'That model cannot chat (it looks like an embedding model). Pick a chat model.',
            });
            toast.error('That model cannot chat — pick a chat model instead of an embedding model.');
          }
        },
      },
    );
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isAiPending, liveStatus, view]);

  const updateActiveEntry = (patch: Partial<StoredCustomProvider>) => {
    setConfig((prev) => {
      if (prev.provider === 'openai_compatible') {
        const list = prev.customProviders ?? [];
        const currentId = prev.activeCustomProviderId ?? list[0]?.id ?? createWebCustomProviderId();
        const exists = list.some((c) => c.id === currentId);
        const nextList: StoredCustomProvider[] = exists
          ? list.map((c) => (c.id === currentId ? { ...c, ...patch } : c))
          : [
              ...list,
              {
                id: currentId,
                name: patch.name?.trim() || 'Custom API',
                ...prev.entries.openai_compatible,
                ...patch,
              },
            ];
        const activeUpdated = nextList.find((c) => c.id === currentId);
        return {
          ...prev,
          activeCustomProviderId: currentId,
          customProviders: nextList,
          entries: {
            ...prev.entries,
            openai_compatible: activeUpdated
              ? {
                  apiKey: activeUpdated.apiKey,
                  hasApiKey: activeUpdated.hasApiKey,
                  maskedApiKey: activeUpdated.maskedApiKey,
                  model: activeUpdated.model,
                  visionModel: activeUpdated.visionModel,
                  baseUrl: activeUpdated.baseUrl,
                }
              : { ...prev.entries.openai_compatible, ...patch },
          },
        };
      }
      return {
        ...prev,
        entries: {
          ...prev.entries,
          [prev.provider]: {
            ...prev.entries[prev.provider],
            ...patch,
          },
        },
      };
    });
  };

  const handleAddCustomProvider = () => {
    const newId = createWebCustomProviderId();
    const newName = `Custom API ${(config.customProviders?.length ?? 0) + 1}`;
    const newItem: StoredCustomProvider = {
      id: newId,
      name: newName,
      apiKey: '',
      hasApiKey: false,
      model: 'llama-3.3-70b-versatile',
      visionModel: 'llama-3.2-90b-vision-preview',
      baseUrl: 'https://api.groq.com/openai/v1',
    };
    setConfig((prev) => ({
      ...prev,
      provider: 'openai_compatible',
      activeCustomProviderId: newId,
      customProviders: [...(prev.customProviders ?? []), newItem],
      entries: {
        ...prev.entries,
        openai_compatible: {
          apiKey: newItem.apiKey,
          hasApiKey: false,
          model: newItem.model,
          visionModel: newItem.visionModel,
          baseUrl: newItem.baseUrl,
        },
      },
    }));
  };

  const handleDeleteCustomProvider = (targetId: string) => {
    setConfig((prev) => {
      const nextList = (prev.customProviders ?? []).filter((c) => c.id !== targetId);
      const nextActive = nextList[0] ?? null;
      return {
        ...prev,
        activeCustomProviderId: nextActive?.id ?? null,
        customProviders: nextList,
        entries: {
          ...prev.entries,
          openai_compatible: nextActive
            ? {
                apiKey: nextActive.apiKey,
                hasApiKey: nextActive.hasApiKey,
                maskedApiKey: nextActive.maskedApiKey,
                model: nextActive.model,
                visionModel: nextActive.visionModel,
                baseUrl: nextActive.baseUrl,
              }
            : {
                apiKey: '',
                hasApiKey: false,
                model: 'llama-3.3-70b-versatile',
                visionModel: 'llama-3.2-90b-vision-preview',
                baseUrl: 'https://api.groq.com/openai/v1',
              },
        },
      };
    });
    toast.success('Custom provider removed');
  };

  const handleTest = async () => {
    try {
      const res = await testProvider.mutateAsync({
        provider: config.provider,
        ...(activeCustomProvider ? { customProviderId: activeCustomProvider.id } : {}),
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
      });
      setLastTest({ ok: true, provider: res.provider, model: res.model, at: Date.now() });
      clearAiChatError();
      toast.success(`Connected to ${res.provider} (${res.model})`);
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
        (error instanceof Error ? error.message : 'Connection failed');
      setLastTest({ ok: false, message: msg, at: Date.now() });
      toast.error(msg);
    }
  };

  const handleDoneSetup = () => {
    if (!isConfigured) {
      toast.error(
        activePreset?.requiresApiKey
          ? `Enter your ${activePreset.label} API key first.`
          : 'Enter a Base URL for your custom provider first.',
      );
      return;
    }
    syncSettingsToServer(config, memories);
    setView('chat');
    toast.success('AI settings saved & synced across devices');
  };

  const handleAddMemory = (textOverride?: string) => {
    const clean = (textOverride ?? newMemoryDraft).trim();
    if (!clean) return;
    const updated = applyMemoryMutations(memories, [{ action: 'save', text: clean }]);
    setMemories(updated);
    syncSettingsToServer(config, updated);
    if (!textOverride) setNewMemoryDraft('');
    toast.success('Saved to AI memories');
  };

  const handleRemoveMemory = (idx: number) => {
    const next = saveStoredMemories(memories.filter((_, i) => i !== idx));
    setMemories(next);
    syncSettingsToServer(config, next);
  };

  const handlePickImageFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const picked = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 3 - pendingImages.length);
    if (picked.length === 0) {
      toast.error('Select a valid image (PNG, JPG, WebP)');
      return;
    }
    try {
      const encoded = await Promise.all(picked.map(encodeReceiptImageFile));
      setPendingImages((prev) => [...prev, ...encoded].slice(0, 3));
    } catch {
      toast.error('Could not process that image');
    }
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    const attached = overrideText ? [] : pendingImages;
    if ((!prompt && attached.length === 0) || isAiPending) return;
    // No provider connected: explain inline in the chat at send time and
    // keep the draft, instead of silently switching to the setup tab.
    const notice = aiSetupNoticeForSend(isConfigured);
    if (notice) {
      if (overrideText) setDraft(overrideText);
      setSetupNotice(notice);
      return;
    }
    setSetupNotice(null);

    const userItem: AiChatItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: prompt || 'Inspect this receipt image and extract transaction details.',
      ...(attached.length > 0 ? { images: attached } : {}),
    };

    const initialStatus =
      attached.length > 0
        ? `Scanning receipt with ${activeEntry.visionModel || activePreset?.defaultVisionModel || activeEntry.model}…`
        : `Asking ${activePreset?.label ?? 'AI'}…`;

    const outcome = await runAiAgentTurnInBackground({
      queryClient,
      userItem,
      initialStatus,
      clearComposer: !overrideText,
      payload: {
        provider: config.provider,
        ...(activeCustomProvider ? { customProviderId: activeCustomProvider.id } : {}),
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        visionModel: activeEntry.visionModel || activePreset?.defaultVisionModel || activeEntry.model,
        baseUrl: activeEntry.baseUrl,
        memories,
        writePolicy: config.writePolicy,
        writeMode: config.writeMode,
      },
      onMemoriesSaved: (nextMemories) => {
        setMemories(nextMemories);
        syncSettingsToServer(config, nextMemories);
      },
    });
    if (!outcome.ok && outcome.error) {
      toast.error(outcome.error);
    }
  };

  const handleApproveAction = async (
    msgId: string,
    action: PendingWriteAction,
    editedArgs: Record<string, unknown>,
    rememberDefaultAccount?: string,
  ) => {
    if (runningActionId) return;
    setRunningActionId(action.id);
    try {
      const executed = await executeTool.mutateAsync({
        tool: action.tool,
        arguments: editedArgs,
        writeMode: config.writeMode,
      });
      if (executed.isError) {
        const confirmation = extractActionConfirmation(action.tool, executed.result);
        if (confirmation) {
          setMessages((prev) =>
            prev.map((item) =>
              item.id === msgId
                ? {
                    ...item,
                    pendingActions: item.pendingActions?.map((p) =>
                      p.id === action.id ? { ...p, arguments: editedArgs, confirmation } : p,
                    ),
                  }
                : item,
            ),
          );
          toast.warning(confirmation.message);
          return;
        }
        const errText =
          executed.result && typeof executed.result === 'object' && 'error' in executed.result
            ? String((executed.result as { error?: unknown }).error ?? 'Could not save')
            : JSON.stringify(executed.result);
        toast.error(`Could not save: ${errText}`);
      } else {
        if (rememberDefaultAccount) {
          const nextMemories = applyMemoryMutations(memories, [
            { action: 'save', text: `Default paying account: ${rememberDefaultAccount}` },
          ]);
          setMemories(nextMemories);
          syncSettingsToServer(config, nextMemories);
        }
        toast.success(
          rememberDefaultAccount
            ? `Saved & remembered ${rememberDefaultAccount} as default`
            : 'Saved to fynd.money',
        );
      }
      setMessages((prev) =>
        prev.map((item) =>
          item.id === msgId
            ? {
                ...item,
                executedTools: [...(item.executedTools ?? []), executed],
                resolvedIds: executed.isError
                  ? item.resolvedIds ?? []
                  : [...(item.resolvedIds ?? []), action.id],
                pendingActions: executed.isError
                  ? item.pendingActions
                  : item.pendingActions?.map((p) =>
                      p.id === action.id ? { ...p, confirmation: undefined } : p,
                    ),
              }
            : item,
        ),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not run tool';
      toast.error(msg);
    } finally {
      setRunningActionId(null);
    }
  };

  const handleCreateCategory = async (name: string, type: string) => {
    try {
      await addCategory.mutateAsync({ name: name.trim(), type });
      toast.success(`Category "${name.trim()}" created`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not create category';
      toast.error(msg);
      throw error;
    }
  };

  const handleCreateSuggestedAccount = async (
    spec: SuggestedAccountSpec,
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
      toast.success(`Created ${spec.name.trim()} (${spec.type})`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not create account';
      toast.error(msg);
      throw error;
    }
  };

  const handlePostDraft = async (msgId: string, txId: number) => {
    if (postingDraftId !== null) return;
    setPostingDraftId(txId);
    try {
      await approveTx.mutateAsync(txId);
      setMessages((prev) =>
        prev.map((item) =>
          item.id === msgId
            ? { ...item, postedDraftIds: [...(item.postedDraftIds ?? []), txId] }
            : item,
        ),
      );
      toast.success('Draft posted to main ledger');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not post draft';
      toast.error(msg);
    } finally {
      setPostingDraftId(null);
    }
  };

  const handleOpenTransaction = async (txId: number) => {
    if (loadingEditTxId !== null) return;
    setLoadingEditTxId(txId);
    try {
      const res = await api.get(`/transactions/${txId}`);
      const tx = (res.data?.data ?? res.data) as Transaction | undefined;
      if (!tx || !tx.id) {
        toast.error('Could not find that transaction.');
        return;
      }
      setEditingTx(tx);
    } catch {
      toast.error('Could not open that transaction for editing.');
    } finally {
      setLoadingEditTxId(null);
    }
  };

  const handleSkipAction = (msgId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((item) =>
        item.id === msgId ? { ...item, skippedIds: [...(item.skippedIds ?? []), actionId] } : item,
      ),
    );
  };

  return (
    <section
      className={cn(
        'flex flex-col overflow-hidden',
        compact ? 'h-full bg-card' : 'ft-card h-[calc(100dvh-14.5rem)] min-h-[420px] sm:h-[min(700px,calc(100dvh-11rem))] sm:min-h-[540px]',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2.5 border-b border-border/75 bg-surface/70 px-4 py-3 backdrop-blur-md',
          compact && 'pr-14',
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="ft-orb flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs">
            <AiAssistantMark className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-bold tracking-tight text-foreground">
                {isConfigured ? activeProviderDisplayName : 'fynd.money AI'}
              </span>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em]',
                  providerStatus.tone === 'ready' && 'bg-success/12 text-success',
                  providerStatus.tone === 'configured' && 'bg-warning/15 text-warning',
                  providerStatus.tone === 'error' && 'bg-destructive/12 text-destructive',
                  providerStatus.tone === 'setup' && 'bg-muted text-muted-foreground',
                )}
                role="status"
              >
                {providerStatus.tone === 'ready' && <span className="ft-live-dot h-1.5 w-1.5" aria-hidden="true" />}
                {providerStatus.label}
              </span>
            </div>
            <div className={cn('truncate text-[11px]', providerStatus.tone === 'error' ? 'text-destructive' : 'text-muted-foreground')} title={providerStatus.detail}>
              {providerStatus.tone === 'error'
                ? providerStatus.detail
                : isConfigured
                  ? `${activeEntry.model || activePreset?.defaultModel} · ${memories.length} ${memories.length === 1 ? 'memory' : 'memories'}`
                  : providerStatus.detail}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {view === 'chat' && messages.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="New conversation"
              title="New conversation"
              onClick={() => resetAiChatSession()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {compact && onExpandToTab ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Open full fynd.money AI view"
              title="Open full view"
              onClick={onExpandToTab}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          <div className="ml-0.5 inline-flex items-center rounded-full border border-border/80 bg-card/85 p-0.5 text-[11.5px] font-medium shadow-2xs">
            <button
              type="button"
              onClick={() => setView('chat')}
              className={cn(
                'rounded-full px-2.5 py-1 transition-all',
                view === 'chat'
                  ? 'bg-primary-soft text-primary-strong font-semibold shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setView('memories')}
              title="Saved AI memories"
              aria-label="Saved AI memories"
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-all',
                view === 'memories'
                  ? 'bg-primary-soft text-primary-strong font-semibold shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Bookmark className="h-3 w-3" />
              {!compact && <span>Memories</span>}
              {memories.length > 0 && (
                <span className="mono rounded-full bg-surface-strong px-1.5 text-[9.5px] tabular-nums">{memories.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setView('setup')}
              title="Provider & safety setup"
              aria-label="Provider & safety setup"
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-all',
                view === 'setup'
                  ? 'bg-primary-soft text-primary-strong font-semibold shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <SlidersHorizontal className="h-3 w-3" />
              {!compact && <span>Setup</span>}
            </button>
          </div>
        </div>
      </div>

      {view === 'memories' ? (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-md space-y-4">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">Saved AI Memories</h2>
              <p className="text-[12px] text-muted-foreground">
                Preferences saved here are automatically applied when recording entries (like which default account to use). You can also tell the AI “Remember…” in chat.
              </p>
            </div>

            {paymentAccounts.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
                <Label className="text-[12px]">Quick default paying account</Label>
                <div className="flex gap-2">
                  <Select value={defaultMemAccount} onValueChange={setDefaultMemAccount}>
                    <SelectTrigger className="h-8 flex-1 bg-background text-[12px]">
                      <SelectValue placeholder="Choose default account…" />
                    </SelectTrigger>
                    <SelectContent>
                      {paymentAccounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.name}>
                          {acc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8"
                    disabled={!defaultMemAccount}
                    onClick={() => {
                      handleAddMemory(`Default paying account: ${defaultMemAccount}`);
                      setDefaultMemAccount('');
                    }}
                  >
                    Save default
                  </Button>
                </div>
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddMemory();
              }}
              className="flex gap-2"
            >
              <Input
                value={newMemoryDraft}
                onChange={(e) => setNewMemoryDraft(e.target.value)}
                placeholder="e.g. Always categorize Swiggy under Food"
                className="flex-1"
              />
              <Button type="submit" size="sm" disabled={!newMemoryDraft.trim()} className="gap-1">
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>

            {memories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-[12px] text-muted-foreground">
                No memories saved yet. Add one above or pick a default account.
              </div>
            ) : (
              <div className="space-y-2">
                {memories.map((mem, idx) => (
                  <div
                    key={`${mem}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-[12.5px]"
                  >
                    <span className="text-foreground">{mem}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Remove memory"
                      onClick={() => handleRemoveMemory(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : view === 'setup' ? (
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="mx-auto max-w-xl space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/75 bg-surface/65 px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-[14px] font-semibold tracking-tight text-foreground">
                    AI Provider &amp; Key
                  </h2>
                  <p className="truncate text-[11px] text-muted-foreground">
                    Encrypted per user across Web &amp; Mobile
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/12 px-2.5 py-1 text-[10.5px] font-semibold text-success">
                <ShieldCheck className="h-3 w-3" />
                Synced
              </span>
            </div>

            {/* Provider & Key Card */}
            <div className="space-y-3.5 rounded-2xl border border-border/80 bg-surface/50 p-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ai-provider-select" className="text-[12px] font-medium text-foreground">
                    AI Provider
                  </Label>
                  {activePreset?.keyUrl && /^https:\/\//i.test(activePreset.keyUrl) ? (
                    <a
                      href={activePreset.keyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      {activePreset.keyPortalLabel || 'Get API key'}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
                <Select
                  value={
                    config.provider === 'openai_compatible' && activeCustomProvider
                      ? `custom:${activeCustomProvider.id}`
                      : config.provider
                  }
                  onValueChange={(next) => {
                    if (next === '__add_custom__') {
                      handleAddCustomProvider();
                      return;
                    }
                    if (next.startsWith('custom:')) {
                      const targetId = next.slice('custom:'.length);
                      const chosen = customProviders.find((c) => c.id === targetId);
                      setConfig((prev) => ({
                        ...prev,
                        provider: 'openai_compatible',
                        activeCustomProviderId: targetId,
                        entries: chosen
                          ? {
                              ...prev.entries,
                              openai_compatible: {
                                apiKey: chosen.apiKey,
                                hasApiKey: chosen.hasApiKey,
                                maskedApiKey: chosen.maskedApiKey,
                                model: chosen.model,
                                visionModel: chosen.visionModel,
                                baseUrl: chosen.baseUrl,
                              },
                            }
                          : prev.entries,
                      }));
                      return;
                    }
                    setConfig((prev) => ({ ...prev, provider: next as WebLlmProviderId }));
                  }}
                >
                  <SelectTrigger id="ai-provider-select" className="h-10 w-full rounded-xl bg-card">
                    <SelectValue placeholder="Choose provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {providers
                      .filter((preset) => preset.id !== 'openai_compatible')
                      .map((preset) => {
                        const entry = config.entries[preset.id];
                        const ready = preset.requiresApiKey
                          ? Boolean(entry?.apiKey?.trim() || entry?.hasApiKey)
                          : Boolean(entry?.baseUrl?.trim());
                        return (
                          <SelectItem key={preset.id} value={preset.id}>
                            <span className="flex items-center gap-2">
                              <span>{preset.label}</span>
                              {ready ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-1.5 py-0.5 text-[10px] font-medium text-success">
                                  Key saved
                                </span>
                              ) : null}
                            </span>
                          </SelectItem>
                        );
                      })}
                    {customProviders.map((item) => (
                      <SelectItem key={item.id} value={`custom:${item.id}`}>
                        <span className="flex items-center gap-2">
                          <span>{item.name}</span>
                          <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Custom
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                    <SelectItem value="__add_custom__">
                      <span className="flex items-center gap-1.5 font-medium text-primary">
                        <Plus className="h-3.5 w-3.5" />
                        Add custom provider
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
                {activePreset?.hint ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{activePreset.hint}</p>
                ) : null}
              </div>

              {activePreset?.supportsBaseUrl ? (
                <div className="space-y-2.5 border-t border-border/60 pt-3">
                  {customProviders.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {customProviders.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              activeCustomProviderId: item.id,
                              entries: {
                                ...prev.entries,
                                openai_compatible: {
                                  apiKey: item.apiKey,
                                  hasApiKey: item.hasApiKey,
                                  maskedApiKey: item.maskedApiKey,
                                  model: item.model,
                                  visionModel: item.visionModel,
                                  baseUrl: item.baseUrl,
                                },
                              },
                            }))
                          }
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                            activeCustomProvider?.id === item.id
                              ? 'border-primary bg-primary-soft text-primary-strong'
                              : 'border-border bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {item.name}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={handleAddCustomProvider}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] font-medium text-primary hover:border-primary"
                      >
                        <Plus className="h-3 w-3" />
                        Add
                      </button>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={compact ? 'ai-custom-name-drawer' : 'ai-custom-name'} className="text-[12px] font-medium">
                        Provider Name
                      </Label>
                      {activeCustomProvider ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomProvider(activeCustomProvider.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive hover:underline"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      ) : null}
                    </div>
                    <Input
                      id={compact ? 'ai-custom-name-drawer' : 'ai-custom-name'}
                      value={activeCustomProvider?.name ?? ''}
                      onChange={(e) => updateActiveEntry({ name: e.target.value })}
                      placeholder="e.g. Groq Fast, Home Ollama, DeepSeek"
                      className="h-9 rounded-xl bg-card text-[12px]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Label htmlFor={compact ? 'ai-base-url-drawer' : 'ai-base-url'} className="text-[12px] font-medium">
                      Base URL
                    </Label>
                    <div className="flex flex-wrap gap-1">
                      {CUSTOM_HOST_PRESETS.map((host) => (
                        <button
                          key={host.label}
                          type="button"
                          onClick={() => {
                            updateActiveEntry({ baseUrl: host.baseUrl });
                            void handleFetchModels(config.provider, activeEntry.apiKey, host.baseUrl, true);
                          }}
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors',
                            activeEntry.baseUrl.trim().replace(/\/+$/, '') === host.baseUrl
                              ? 'border-primary bg-primary-soft text-primary-strong'
                              : 'border-border bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {host.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Input
                    id={compact ? 'ai-base-url-drawer' : 'ai-base-url'}
                    value={activeEntry.baseUrl}
                    onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                    placeholder="https://api.groq.com/openai/v1"
                    className="h-9 rounded-xl bg-card font-mono text-[12px]"
                  />
                </div>
              ) : null}

              <div className="space-y-1.5 border-t border-border/60 pt-3">
                <Label htmlFor={compact ? 'ai-api-key-drawer' : 'ai-api-key'} className="text-[12px] font-medium text-foreground">
                  {activePreset?.shortLabel || activePreset?.label} API Key{' '}
                  {activePreset?.requiresApiKey ? '' : '(optional for local endpoints)'}
                </Label>
                <div className="relative flex items-center">
                  <Input
                    id={compact ? 'ai-api-key-drawer' : 'ai-api-key'}
                    type={showApiKey ? 'text' : 'password'}
                    hidePasswordToggle
                    value={activeEntry.apiKey}
                    onChange={(e) => updateActiveEntry({ apiKey: e.target.value })}
                    onBlur={() => {
                      if (activeEntry.apiKey.trim().length >= 8) {
                        void handleFetchModels(
                          config.provider,
                          activeEntry.apiKey,
                          activeEntry.baseUrl,
                          false,
                        );
                      }
                    }}
                    placeholder={
                      activeEntry.hasApiKey
                        ? `Saved (${activeEntry.maskedApiKey || 'encrypted'}) - paste new key to replace`
                        : 'Paste your provider API key'
                    }
                    className="h-10 rounded-xl bg-card pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((prev) => !prev)}
                    aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Dual Model Pickers: Text & Receipt/Image Vision */}
            <div className="space-y-3 rounded-2xl border border-border/80 bg-surface/50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <p className="text-[12.5px] font-semibold text-foreground">Model Routing</p>
                  <span className="inline-flex items-center rounded-full border border-border/80 bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {modelSource === 'live' ? `Live · ${catalogModels.length}` : 'Curated'}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 gap-1.5 rounded-full px-2.5 text-[11px]"
                  disabled={listModelsMutation.isPending}
                  onClick={() =>
                    void handleFetchModels(config.provider, activeEntry.apiKey, activeEntry.baseUrl, true)
                  }
                >
                  {listModelsMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  Fetch models
                </Button>
              </div>

              <div className={cn('grid gap-2.5', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
                <div className="space-y-1.5 rounded-xl border border-border/75 bg-card/75 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor={compact ? 'ai-model-drawer' : 'ai-model'}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium text-foreground"
                    >
                      <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                      Text &amp; Tools
                    </Label>
                    <button
                      type="button"
                      onClick={() => {
                        setModelFilter('ALL');
                        setQuickPickTarget('text');
                        setModelPickerTarget((prev) => (prev === 'text' ? null : 'text'));
                      }}
                      className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold text-primary-strong transition-colors hover:bg-primary/15"
                    >
                      {modelPickerTarget === 'text' ? 'Done' : 'Browse'}
                    </button>
                  </div>
                  <Input
                    id={compact ? 'ai-model-drawer' : 'ai-model'}
                    value={activeEntry.model}
                    onFocus={() => setQuickPickTarget('text')}
                    onChange={(e) => updateActiveEntry({ model: e.target.value })}
                    placeholder={activePreset?.defaultModel}
                    className="h-9 rounded-lg bg-surface/60 font-mono text-[12px]"
                  />
                </div>

                <div className="space-y-1.5 rounded-xl border border-border/75 bg-card/75 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor={compact ? 'ai-vision-model-drawer' : 'ai-vision-model'}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium text-foreground"
                    >
                      <ScanLine className="h-3.5 w-3.5 text-primary" />
                      Receipt / Vision
                    </Label>
                    <button
                      type="button"
                      onClick={() => {
                        setModelFilter('VISION');
                        setQuickPickTarget('vision');
                        setModelPickerTarget((prev) => (prev === 'vision' ? null : 'vision'));
                      }}
                      className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold text-primary-strong transition-colors hover:bg-primary/15"
                    >
                      {modelPickerTarget === 'vision' ? 'Done' : 'Browse'}
                    </button>
                  </div>
                  <Input
                    id={compact ? 'ai-vision-model-drawer' : 'ai-vision-model'}
                    value={activeEntry.visionModel || ''}
                    onFocus={() => setQuickPickTarget('vision')}
                    onChange={(e) => updateActiveEntry({ visionModel: e.target.value })}
                    placeholder={activePreset?.defaultVisionModel || activePreset?.defaultModel}
                    className="h-9 rounded-lg bg-surface/60 font-mono text-[12px]"
                  />
                </div>
              </div>

              {/* Quick Suggested Pills */}
              {activePreset?.suggestedModels.length ? (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-medium text-muted-foreground">
                      Quick picks
                    </span>
                    <div className="inline-flex rounded-full border border-border/80 bg-card p-0.5 text-[10px]">
                      {(['text', 'vision'] as const).map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setQuickPickTarget(slot)}
                          className={cn(
                            'rounded-full px-2 py-0.5 font-medium transition-colors',
                            (modelPickerTarget ?? quickPickTarget) === slot
                              ? 'bg-primary-soft text-primary-strong font-semibold'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {slot === 'text' ? 'For Text' : 'For Vision'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePreset.suggestedModels.slice(0, 4).map((candidate) => {
                      const target = modelPickerTarget ?? quickPickTarget;
                      const selected =
                        (target === 'vision' ? activeEntry.visionModel : activeEntry.model) === candidate;
                      return (
                        <button
                          key={candidate}
                          type="button"
                          onClick={() =>
                            updateActiveEntry(
                              target === 'vision' ? { visionModel: candidate } : { model: candidate },
                            )
                          }
                          className={cn(
                            'rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors',
                            selected
                              ? 'border-primary/60 bg-primary-soft text-primary-strong font-semibold'
                              : 'border-border/80 bg-card text-muted-foreground hover:border-border hover:text-foreground',
                          )}
                        >
                          {candidate}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Interactive Searchable Live Model Picker */}
              {modelPickerTarget ? (
                <div className="space-y-2 rounded-xl border border-border bg-card p-2.5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-foreground">
                      Select {modelPickerTarget === 'vision' ? 'Receipt / Vision' : 'Text & Tools'} model
                    </span>
                    <div className="flex gap-1">
                      {(['ALL', 'VISION', 'FREE'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setModelFilter(f)}
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-medium',
                            modelFilter === f
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-surface text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {f === 'ALL' ? 'All' : f === 'VISION' ? 'Vision' : 'Free'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="Search model ID or name…"
                      className="h-8 rounded-lg pl-8 text-[12px]"
                    />
                  </div>

                  <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                    {filteredCatalogModels.slice(0, 80).map((m) => {
                      const activeId =
                        modelPickerTarget === 'vision' ? activeEntry.visionModel : activeEntry.model;
                      const picked = activeId === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            if (modelPickerTarget === 'vision') {
                              updateActiveEntry({ visionModel: m.id });
                            } else {
                              updateActiveEntry({
                                model: m.id,
                                ...(m.supportsImage && !activeEntry.visionModel
                                  ? { visionModel: m.id }
                                  : {}),
                              });
                            }
                            setModelPickerTarget(null);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                            picked
                              ? 'bg-primary-soft/75 text-primary-strong'
                              : 'hover:bg-surface',
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-medium text-foreground">
                              {m.label}
                            </p>
                            {m.description ? (
                              <p className="truncate font-mono text-[10px] text-muted-foreground">
                                {m.description}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {m.supportsImage ? (
                              <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[9.5px] font-medium text-primary">
                                Vision
                              </span>
                            ) : null}
                            {m.isFree ? (
                              <span className="rounded bg-success/15 px-1.5 py-0.5 text-[9.5px] font-medium text-success">
                                Free
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                    {filteredCatalogModels.length === 0 ? (
                      <p className="py-3 text-center text-[11.5px] text-muted-foreground">
                        No models matched "{modelSearch}".
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-3 rounded-2xl border border-border/80 bg-surface/50 p-3.5">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <span>Write Safety</span>
              </div>
              <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-muted-foreground">Approval</Label>
                  <Select
                    value={config.writePolicy}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writePolicy: value as AiWritePolicy }))
                    }
                  >
                    <SelectTrigger className="h-9 rounded-xl bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CONFIRM">Ask before writing</SelectItem>
                      <SelectItem value="AUTO">Run automatically</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11.5px] text-muted-foreground">Entry Status</Label>
                  <Select
                    value={config.writeMode}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writeMode: value as AiWriteMode }))
                    }
                  >
                    <SelectTrigger className="h-9 rounded-xl bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DRAFT">Save as Draft</SelectItem>
                      <SelectItem value="DIRECT">Post directly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                className="h-10 gap-2 rounded-xl px-4"
                disabled={testProvider.isPending || !isConfigured}
                onClick={() => void handleTest()}
              >
                {testProvider.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Test
              </Button>
              <Button
                type="button"
                className="h-10 flex-1 gap-1.5 rounded-xl"
                disabled={!isConfigured}
                onClick={handleDoneSetup}
              >
                <Check className="h-4 w-4" />
                Save &amp; chat
              </Button>
            </div>
            {lastTest && (
              <p role="status" className={cn('text-[11.5px] leading-relaxed', lastTest.ok ? 'text-success' : 'text-destructive')}>
                {lastTest.ok
                  ? `Connected to ${lastTest.provider} (${lastTest.model}) — verified ${new Date(lastTest.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.`
                  : `Connection failed: ${lastTest.message}`}
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-5">
            {messages.length === 1 ? (
              <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center py-4 text-center">
                <div className="relative flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-5 rounded-full bg-primary/15 blur-xl"
                  />
                  <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/12 text-primary-strong shadow-xs">
                    <AiAssistantMark className="h-6 w-6" />
                  </span>
                </div>
                <h2 className="mt-4 text-[17px] font-bold tracking-tight text-foreground">
                  How can I help with your ledger?
                </h2>
                <p className="mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
                  Record expenses in plain words, scan a receipt, or inspect your balances.
                </p>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={isAiPending}
                  className="mt-4 inline-flex items-center gap-2 rounded-full border border-dashed border-primary/45 bg-primary/8 px-3.5 py-1.5 text-[12px] font-semibold text-primary-strong transition-all hover:border-primary hover:bg-primary/12 disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Scan or upload a receipt photo
                </button>

                <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK_PROMPTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.prompt}
                        type="button"
                        onClick={() => void handleSend(item.prompt)}
                        disabled={isAiPending}
                        className="group flex items-start gap-2.5 rounded-2xl border border-border/80 bg-card/85 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/45 hover:bg-surface disabled:opacity-50"
                      >
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-strong transition-colors group-hover:bg-primary/15">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-medium leading-snug text-foreground">
                            {item.title}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            {item.hint}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {messages
              .filter((item) => item.id !== 'welcome')
              .map((item) => {
              const isUser = item.role === 'user';
              const copied = copiedMsgId === item.id;
              return (
                <div key={item.id} className={cn('group/msg flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'space-y-2.5 text-[13.5px] leading-relaxed',
                      isUser
                        ? 'max-w-[82%] rounded-[20px] rounded-br-[6px] border border-border/80 bg-surface-strong px-4 py-2.5 text-foreground'
                        : 'w-full text-foreground',
                    )}
                  >
                    {!isUser && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-[11.5px] font-semibold text-muted-foreground">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary-strong">
                            <AiAssistantMark className="h-3.5 w-3.5" />
                          </span>
                          fynd.money AI
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(item.id, item.content)}
                          aria-label="Copy response"
                          title="Copy response"
                          className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:bg-surface-strong hover:text-foreground group-hover/msg:opacity-100 focus-visible:opacity-100"
                        >
                          {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
                          {copied ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    <div className={!isUser ? 'pl-8' : undefined}>
                      {item.images && item.images.length > 0 ? (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {item.images.map((img, i) =>
                            img.dataUrl || img.base64 ? (
                              <img
                                key={i}
                                src={img.dataUrl || `data:${img.mimeType};base64,${img.base64}`}
                                alt={img.name || 'Receipt upload'}
                                className="h-24 w-24 rounded-xl border border-border/80 object-cover"
                              />
                            ) : (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground"
                              >
                                <ImagePlus className="h-3 w-3" />
                                {img.name || 'Receipt image'}
                              </span>
                            ),
                          )}
                        </div>
                      ) : null}
                      <ChatMarkdown content={item.content} />
                    </div>

                    {item.executedTools && item.executedTools.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.executedTools.map((tool, index) => {
                          const toolTxId = getToolTransactionId(tool);
                          if (toolTxId) {
                            return (
                              <button
                                key={`${tool.id}-${index}`}
                                type="button"
                                disabled={loadingEditTxId === toolTxId}
                                onClick={() => void handleOpenTransaction(toolTxId)}
                                title="Click to view or edit entry"
                                className="inline-flex items-center gap-1 rounded-full border border-success/35 bg-success/10 px-2 py-0.5 text-[11px] text-success transition-colors hover:border-success/60 hover:bg-success/20 disabled:opacity-60"
                              >
                                {loadingEditTxId === toolTxId ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                {tool.label || tool.tool}
                                <Pencil className="h-2.5 w-2.5 opacity-80" />
                              </button>
                            );
                          }
                          return (
                            <span
                              key={`${tool.id}-${index}`}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                                tool.isError
                                  ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                  : 'border-success/30 bg-success/10 text-success',
                              )}
                            >
                              {tool.isError ? (
                                <AlertCircle className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              {tool.label || tool.tool}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    {extractSavedTransactions(item.executedTools).map((savedTx) => {
                      const posted =
                        savedTx.status === 'COMPLETED' ||
                        Boolean(item.postedDraftIds?.includes(savedTx.id));
                      return (
                        <div
                          key={`tx-${savedTx.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => void handleOpenTransaction(savedTx.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void handleOpenTransaction(savedTx.id);
                            }
                          }}
                          className={cn(
                            'flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            posted
                              ? 'border-border/80 bg-surface/60 hover:border-primary/45 hover:bg-surface'
                              : 'border-primary/25 bg-primary-soft/20 hover:border-primary/50 hover:bg-primary-soft/35',
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium text-foreground">
                                {savedTx.description}
                              </span>
                              <Pencil className="h-3 w-3 shrink-0 text-muted-foreground" />
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {posted
                                ? 'Posted to ledger · Click to edit'
                                : 'Saved in Drafts · Click to edit or post'}
                            </div>
                          </div>
                          {posted ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-[11px] font-medium text-success">
                              {loadingEditTxId === savedTx.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              Posted
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 shrink-0 gap-1 px-2.5 text-[11px]"
                              disabled={postingDraftId === savedTx.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handlePostDraft(item.id, savedTx.id);
                              }}
                            >
                              {postingDraftId === savedTx.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              Post to Ledger
                            </Button>
                          )}
                        </div>
                      );
                    })}

                    {item.pendingActions?.map((action) => {
                      const savedMatches = extractSavedTransactions(item.executedTools);
                      const matchedSaved = item.resolvedIds?.includes(action.id)
                        ? savedMatches.find(
                            (t) =>
                              t.toolName === action.tool &&
                              (!action.arguments?.description ||
                                t.description.toLowerCase() ===
                                  String(action.arguments.description).toLowerCase()),
                          ) ??
                          savedMatches.find((t) => t.toolName === action.tool) ??
                          savedMatches[savedMatches.length - 1]
                        : undefined;
                      return action.tool === 'suggest_create_account' ? (
                        <SuggestedAccountsCard
                          key={action.id}
                          action={action}
                          existingAccountNames={existingAccountNames}
                          dynamicCategories={categoriesQuery.data ?? []}
                          writeMode={config.writeMode}
                          paymentAccounts={paymentAccounts}
                          expenseAccounts={expenseAccounts}
                          resolved={item.resolvedIds?.includes(action.id)}
                          skipped={item.skippedIds?.includes(action.id)}
                          busy={runningActionId === action.id}
                          onCreateCategory={handleCreateCategory}
                          onCreateAccount={handleCreateSuggestedAccount}
                          onRunFollowUp={async (followUp, editedArgs, rememberDefaultAccount) =>
                            handleApproveAction(
                              item.id,
                              { ...action, tool: followUp.tool, arguments: followUp.arguments },
                              editedArgs,
                              rememberDefaultAccount,
                            )
                          }
                          onSkip={() => handleSkipAction(item.id, action.id)}
                        />
                      ) : (
                        <ActionApprovalCard
                          key={action.id}
                          action={action}
                          writeMode={config.writeMode}
                          paymentAccounts={paymentAccounts}
                          expenseAccounts={expenseAccounts}
                          resolved={item.resolvedIds?.includes(action.id)}
                          skipped={item.skippedIds?.includes(action.id)}
                          busy={runningActionId === action.id}
                          savedTxId={matchedSaved?.id ?? null}
                          onOpenTx={(id) => void handleOpenTransaction(id)}
                          onQuickCreateAccount={handleCreateSuggestedAccount}
                          onApprove={(editedArgs, rememberDefaultAccount) =>
                            void handleApproveAction(item.id, action, editedArgs, rememberDefaultAccount)
                          }
                          onSkip={() => handleSkipAction(item.id, action.id)}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {isAiPending ? (
              <div className="flex items-center gap-2.5 py-1 text-[13px] text-muted-foreground">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary-strong">
                  <AiAssistantMark className="h-3.5 w-3.5 animate-pulse" />
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.25s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.12s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                </span>
                <span>{liveStatus}</span>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-border/75 bg-card/80 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5">
            {setupNotice ? (
              <div
                role="alert"
                className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-warning/45 bg-warning/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-foreground"
              >
                <KeyRound className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                <span className="min-w-0 flex-1">{setupNotice}</span>
                <Button type="button" size="sm" className="h-8 shrink-0 rounded-full px-3" onClick={() => setView('setup')}>
                  Open AI setup
                </Button>
                <button
                  type="button"
                  aria-label="Dismiss AI setup notice"
                  onClick={() => setSetupNotice(null)}
                  className="shrink-0 rounded-full p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
            {pendingImages.length > 0 ? (
              <div className="mb-2 flex flex-wrap gap-2">
                {pendingImages.map((img, idx) => (
                  <div
                    key={`${img.name ?? 'img'}-${idx}`}
                    className="relative flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5 pr-7"
                  >
                    {img.dataUrl ? (
                      <img
                        src={img.dataUrl}
                        alt={img.name || 'Attachment'}
                        className="h-10 w-10 rounded-lg object-cover"
                      />
                    ) : null}
                    <span className="max-w-[120px] truncate text-[11px] text-foreground">
                      {img.name || 'Receipt photo'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove attachment"
                      className="absolute right-1.5 top-1.5 rounded-full bg-surface-strong p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void handlePickImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="overflow-hidden rounded-[20px] border border-border/85 bg-card/95 shadow-xs transition-all focus-within:border-primary/55 focus-within:ring-2 focus-within:ring-ring/20"
            >
              <textarea
                ref={composerRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && Array.from(files).some((f) => f.type.startsWith('image/'))) {
                    void handlePickImageFiles(files);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if ((draft.trim() || pendingImages.length > 0) && !isAiPending) {
                      void handleSend();
                    }
                  }
                }}
                placeholder="Ask anything, log an expense, or paste a receipt…"
                disabled={isAiPending}
                className="min-h-[42px] max-h-[140px] w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-[13.5px] leading-[1.45] text-foreground outline-none placeholder:text-muted-foreground/65 disabled:opacity-50"
              />
              <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Upload receipt or bill image"
                    title="Upload receipt or bill image"
                    disabled={isAiPending || pendingImages.length >= 3}
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-surface/80 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>Receipt</span>
                    {pendingImages.length > 0 ? (
                      <span className="rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                        {pendingImages.length}/3
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('setup')}
                    title="Configure write approval and model routing"
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border/70 bg-surface/50 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/35 hover:text-foreground"
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        config.writeMode === 'DIRECT' ? 'bg-amber-400' : 'bg-emerald-400',
                      )}
                      aria-hidden="true"
                    />
                    <span>{config.writeMode === 'DIRECT' ? 'Auto-post' : 'Draft mode'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {!compact && (
                    <span className="hidden text-[10.5px] text-muted-foreground sm:inline">
                      <kbd className="font-mono">Enter</kbd> to send
                    </span>
                  )}
                  <Button
                    type="submit"
                    size="icon"
                    variant="cta"
                    aria-label="Send message"
                    disabled={(!draft.trim() && pendingImages.length === 0) || isAiPending}
                    className="h-8 w-8 shrink-0 rounded-full shadow-xs"
                  >
                    {isAiPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </>
      )}

      <TransactionDialog
        open={Boolean(editingTx)}
        onOpenChange={(open) => {
          if (!open) setEditingTx(null);
        }}
        transaction={editingTx}
        onSuccess={() => {
          setEditingTx(null);
          invalidateLedgerCaches(queryClient);
        }}
      />
    </section>
  );
}

export function AiAgentTab() {
  const { user } = useAuth();
  const toolsQuery = useAiTools();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">fynd.money AI</h1>
            <PageHelpButton pageKey="ai-agent" />
          </div>
          <p className="text-[13px] text-muted-foreground">
            Record entries, save account defaults as memories, and query your books with any AI key.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground" role="status">
          <Wrench className="h-3.5 w-3.5 text-primary" />
          {toolsQuery.isLoading ? (
            <span>Loading tools…</span>
          ) : toolsQuery.isError ? (
            <button type="button" className="font-medium text-destructive hover:underline" onClick={() => void toolsQuery.refetch()}>
              Tools unavailable — retry
            </button>
          ) : (
            <span>{toolsQuery.data?.length ?? 0} tools ready</span>
          )}
        </div>
      </div>

      <AiAgentWorkspace key={user?.id ?? 'anon'} />
    </div>
  );
}
