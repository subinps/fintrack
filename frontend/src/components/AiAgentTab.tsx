import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wrench,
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
import {
  useAddAccount,
  useAddCategory,
  useApproveTransaction,
  useGetAccounts,
  useGetCategories,
  type AccountInputPayload,
  type Category,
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
  INITIAL_AI_MESSAGES,
  loadAiThread,
  loadStoredAiConfig,
  loadStoredMemories,
  saveAiThread,
  saveStoredAiConfig,
  saveStoredMemories,
  useAiProviders,
  useAiTools,
  useExecuteAiTool,
  useRunAiAgent,
  useSaveSyncedAiSettings,
  useSyncedAiSettings,
  useTestAiProvider,
  type AiChatItem,
  type AiWriteMode,
  type AiWritePolicy,
  type ExecutedToolTrace,
  type PendingWriteAction,
  type StoredAiAgentConfig,
  type SuggestedAccountSpec,
  type WebLlmProviderId,
} from '../hooks/useAiAgent';

const QUICK_PROMPTS = [
  'Record ₹240 coffee expense',
  'What is my net worth breakdown?',
  'How much is safe to spend?',
  'Show my last 5 transactions',
] as const;

type WorkspaceView = 'chat' | 'setup' | 'memories';

interface DraftedTxInfo {
  id: number;
  description: string;
}

function extractDraftTransactions(tools?: ExecutedToolTrace[]): DraftedTxInfo[] {
  if (!tools?.length) return [];
  const out: DraftedTxInfo[] = [];
  const seen = new Set<number>();
  for (const tool of tools) {
    if (tool.isError || tool.access !== 'write:transactions' || !tool.result || typeof tool.result !== 'object') {
      continue;
    }
    const res = tool.result as Record<string, unknown>;
    const createdObj =
      res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
    const status = String(res.status ?? createdObj?.status ?? '').toUpperCase();
    const rawId = Number(res.id ?? createdObj?.id);
    if (status !== 'DRAFT' || !Number.isFinite(rawId) || rawId <= 0 || seen.has(rawId)) continue;
    seen.add(rawId);
    const description = String(
      res.description ?? createdObj?.description ?? tool.arguments?.description ?? tool.label ?? 'Draft entry',
    );
    out.push({ id: rawId, description });
  }
  return out;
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
                    Category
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
                      <SelectValue placeholder="Choose category" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCategories.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                      <SelectItem value="__create_new__">+ Create new category…</SelectItem>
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
                    placeholder={`New ${spec.type.toLowerCase()} category name…`}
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
                    Save category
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

function ActionApprovalCard({
  action,
  writeMode,
  paymentAccounts,
  expenseAccounts,
  resolved,
  skipped,
  busy,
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

  return (
    <div className="space-y-2.5 rounded-xl border border-primary/30 bg-primary-soft/25 p-3 text-[12px]">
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
                  {missingCategory ? 'Choose expense category' : 'Change category'}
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
                  <SelectValue placeholder="Choose category…" />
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
                  Create “{initialCategory}” expense category
                </Button>
              ) : null}
            </div>
          ) : selectedCategory ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-muted-foreground">
                Category: <strong className="font-medium text-foreground">{selectedCategory}</strong>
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

      {resolved ? (
        <span className="inline-flex items-center gap-1 text-success">
          <Check className="h-3.5 w-3.5" />
          {selectedAccount ? `Saved using ${selectedAccount}` : 'Saved to FinTrack'}
        </span>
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
              const nextArgs = isQuickExpense
                ? {
                    ...action.arguments,
                    paid_from: selectedAccount,
                    ...(selectedCategory ? { category: selectedCategory } : {}),
                  }
                : action.arguments;
              onApprove(nextArgs, isQuickExpense && rememberAccount && selectedAccount ? selectedAccount : undefined);
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {writeMode === 'DIRECT' ? 'Post' : 'Save Draft'}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy} onClick={onSkip}>
            Skip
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
  const runAgent = useRunAiAgent();
  const executeTool = useExecuteAiTool();

  const [config, setConfig] = useState<StoredAiAgentConfig>(() => loadStoredAiConfig());
  const [memories, setMemories] = useState<string[]>(() => loadStoredMemories());
  const [newMemoryDraft, setNewMemoryDraft] = useState('');
  const [defaultMemAccount, setDefaultMemAccount] = useState('');
  const [messages, setMessages] = useState<AiChatItem[]>(() => loadAiThread());
  const [draft, setDraft] = useState('');
  const [liveStatus, setLiveStatus] = useState('Understanding your request…');
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [postingDraftId, setPostingDraftId] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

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

  const providers = providersQuery.data ?? [];
  const activePreset = useMemo(
    () => providers.find((item) => item.id === config.provider) ?? providers[0],
    [providers, config.provider],
  );
  const activeEntry = config.entries[config.provider];

  const isConfigured = activePreset?.requiresApiKey
    ? Boolean(activeEntry.apiKey.trim())
    : Boolean(activeEntry.baseUrl.trim());

  const [view, setView] = useState<WorkspaceView>(() => {
    const initial = loadStoredAiConfig();
    const entry = initial.entries[initial.provider];
    const configured = initial.provider === 'openai_compatible' ? Boolean(entry.baseUrl.trim()) : Boolean(entry.apiKey.trim());
    return configured ? 'chat' : 'setup';
  });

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
      const nextConfig: StoredAiAgentConfig = {
        provider: remote.provider,
        writePolicy: remote.writePolicy,
        writeMode: remote.writeMode,
        entries: {
          ...config.entries,
          ...remote.entries,
        },
      };
      setConfig(nextConfig);
      saveStoredAiConfig(nextConfig);
      const syncedMemories = saveStoredMemories(remote.memories ?? []);
      setMemories(syncedMemories);
      const entry = nextConfig.entries[nextConfig.provider];
      const hasReadyCreds =
        nextConfig.provider === 'openai_compatible'
          ? Boolean(entry?.baseUrl?.trim())
          : Boolean(entry?.apiKey?.trim());
      if (hasReadyCreds) {
        setView((prev) => (prev === 'setup' ? 'chat' : prev));
      }
      return;
    }

    // First-time migration: push existing local Web config/memories to encrypted server storage
    const hasLocalConfig =
      memories.length > 0 ||
      Object.values(config.entries).some((entry) => Boolean(entry.apiKey.trim()));
    if (hasLocalConfig) {
      saveSyncedSettings.mutate({ ...config, memories });
    }
  }, [config, memories, saveSyncedSettings, syncedSettingsQuery.data, syncedSettingsQuery.isLoading]);

  const syncSettingsToServer = (
    nextConfig: StoredAiAgentConfig = config,
    nextMemories: string[] = memories,
  ) => {
    saveSyncedSettings.mutate({
      ...nextConfig,
      memories: nextMemories,
    });
  };

  useEffect(() => {
    saveAiThread(messages);
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, runAgent.isPending, liveStatus, view]);

  const updateActiveEntry = (patch: Partial<typeof activeEntry>) => {
    setConfig((prev) => ({
      ...prev,
      entries: {
        ...prev.entries,
        [prev.provider]: {
          ...prev.entries[prev.provider],
          ...patch,
        },
      },
    }));
  };

  const handleTest = async () => {
    try {
      const res = await testProvider.mutateAsync({
        provider: config.provider,
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
      });
      toast.success(`Connected to ${res.provider} (${res.model})`);
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
        (error instanceof Error ? error.message : 'Connection failed');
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

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || runAgent.isPending) return;
    if (!isConfigured) {
      setView('setup');
      toast.error('Set up your AI API key first.');
      return;
    }

    const userItem: AiChatItem = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextThread = [...messages, userItem];
    setMessages(nextThread);
    if (!overrideText) setDraft('');
    setLiveStatus(`Asking ${activePreset?.label ?? 'AI'}…`);

    try {
      const result = await runAgent.mutateAsync({
        provider: config.provider,
        apiKey: activeEntry.apiKey,
        model: activeEntry.model,
        baseUrl: activeEntry.baseUrl,
        messages: nextThread
          .filter((item) => item.id !== 'welcome')
          .map((item) => ({ role: item.role, content: item.content })),
        memories,
        writePolicy: config.writePolicy,
        writeMode: config.writeMode,
        onStatus: (statusText) => setLiveStatus(statusText),
      });

      if (result.memoryOperations?.length) {
        const nextMemories = applyMemoryMutations(memories, result.memoryOperations);
        setMemories(nextMemories);
        syncSettingsToServer(config, nextMemories);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
          memoryOperations: result.memoryOperations,
          resolvedIds: [],
          skippedIds: [],
        },
      ]);
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
        (error instanceof Error ? error.message : 'AI request failed');
      toast.error(msg);
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'assistant', content: `Error: ${msg}` },
      ]);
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
        toast.error(`Could not save: ${JSON.stringify(executed.result)}`);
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
            : 'Saved to FinTrack',
        );
      }
      setMessages((prev) =>
        prev.map((item) =>
          item.id === msgId
            ? {
                ...item,
                executedTools: [...(item.executedTools ?? []), executed],
                resolvedIds: [...(item.resolvedIds ?? []), action.id],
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
        compact ? 'h-full bg-card' : 'ft-card h-[min(700px,calc(100vh-11rem))] min-h-[540px]',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2.5 border-b border-border/80 bg-surface/65 px-4 py-3 backdrop-blur-md',
          compact && 'pr-14',
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="ft-orb flex h-9 w-9 items-center justify-center text-white">
            <AiAssistantMark className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-bold tracking-tight text-foreground">
                {isConfigured ? activePreset?.label : 'FinTrack AI'}
              </span>
              {isConfigured && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-success">
                  <span className="ft-live-dot h-1.5 w-1.5" aria-hidden="true" />
                  Ready
                </span>
              )}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              {isConfigured
                ? `${activeEntry.model || activePreset?.defaultModel} · ${memories.length} ${memories.length === 1 ? 'memory' : 'memories'}`
                : 'Connect any API key to start chatting'}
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
              onClick={() => setMessages(INITIAL_AI_MESSAGES)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {compact && onExpandToTab ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Open full FinTrack AI view"
              title="Open full view"
              onClick={onExpandToTab}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          <div className="ml-1 inline-flex items-center rounded-full border border-border/80 bg-card/80 p-0.5 text-[11.5px] font-medium">
            <button
              type="button"
              onClick={() => setView('chat')}
              className={cn(
                'rounded-full px-2.5 py-1 transition-all',
                view === 'chat' ? 'bg-primary-soft text-primary-strong font-semibold' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setView('memories')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-all',
                view === 'memories' ? 'bg-primary-soft text-primary-strong font-semibold' : 'text-muted-foreground hover:text-foreground',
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
                view === 'setup' ? 'bg-primary-soft text-primary-strong font-semibold' : 'text-muted-foreground hover:text-foreground',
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
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-md space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-semibold text-foreground">AI Provider (BYOK)</h2>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3 w-3 text-primary" />
                Synced & encrypted
              </span>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-provider-drawer' : 'ai-provider'}>Provider</Label>
              <Select
                value={config.provider}
                onValueChange={(value) =>
                  setConfig((prev) => ({ ...prev, provider: value as WebLlmProviderId }))
                }
              >
                <SelectTrigger id={compact ? 'ai-provider-drawer' : 'ai-provider'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {preset.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activePreset ? (
                <p className="text-[12px] text-muted-foreground">{activePreset.hint}</p>
              ) : null}
            </div>

            {activePreset?.supportsBaseUrl ? (
              <div className="space-y-1.5">
                <Label htmlFor={compact ? 'ai-base-url-drawer' : 'ai-base-url'}>Base URL</Label>
                <Input
                  id={compact ? 'ai-base-url-drawer' : 'ai-base-url'}
                  value={activeEntry.baseUrl}
                  onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                  placeholder="https://openrouter.ai/api/v1"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-api-key-drawer' : 'ai-api-key'}>
                API Key {activePreset?.requiresApiKey ? '' : '(optional for local endpoints)'}
              </Label>
              <Input
                id={compact ? 'ai-api-key-drawer' : 'ai-api-key'}
                type="password"
                value={activeEntry.apiKey}
                onChange={(e) => updateActiveEntry({ apiKey: e.target.value })}
                placeholder="Paste your provider API key"
              />
              <p className="text-[11px] text-muted-foreground">
                Stored in this browser only and cleared when you sign out.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={compact ? 'ai-model-drawer' : 'ai-model'}>Model</Label>
              <Input
                id={compact ? 'ai-model-drawer' : 'ai-model'}
                value={activeEntry.model}
                onChange={(e) => updateActiveEntry({ model: e.target.value })}
                placeholder={activePreset?.defaultModel}
              />
              {activePreset?.suggestedModels.length ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activePreset.suggestedModels.map((candidate) => (
                    <button
                      key={candidate}
                      type="button"
                      onClick={() => updateActiveEntry({ model: candidate })}
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                        activeEntry.model === candidate
                          ? 'border-primary bg-primary-soft text-primary-strong'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {candidate}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center gap-2 text-[12px] font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <span>Write Safety</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Approval</Label>
                  <Select
                    value={config.writePolicy}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writePolicy: value as AiWritePolicy }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CONFIRM">Ask before writing</SelectItem>
                      <SelectItem value="AUTO">Run automatically</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select
                    value={config.writeMode}
                    onValueChange={(value) =>
                      setConfig((prev) => ({ ...prev, writeMode: value as AiWriteMode }))
                    }
                  >
                    <SelectTrigger>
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

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                className="gap-2"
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
                className="flex-1 gap-1.5"
                disabled={!isConfigured}
                onClick={handleDoneSetup}
              >
                <Check className="h-4 w-4" />
                Save & chat
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-5">
            {messages.length === 1 ? (
              <div className="rounded-[22px] border border-border/75 bg-gradient-to-br from-primary-soft/50 via-surface/70 to-card p-5">
                <div className="flex items-start gap-3.5">
                  <span className="ft-orb flex h-11 w-11 shrink-0 items-center justify-center text-white">
                    <AiAssistantMark className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-bold tracking-tight text-foreground">
                      What would you like to check or record?
                    </p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                      Type plain English to log expenses, inspect safe-to-spend, audit spending, or save account defaults.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => void handleSend(item)}
                      disabled={runAgent.isPending}
                      className="rounded-full border border-border/80 bg-card/90 px-3.5 py-1.5 text-[12px] font-medium text-foreground shadow-xs transition-all hover:border-primary/45 hover:bg-primary-soft/45 disabled:opacity-50"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((item) => {
              const isUser = item.role === 'user';
              const copied = copiedMsgId === item.id;
              return (
                <div key={item.id} className={cn('group/msg flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[88%] space-y-2.5 px-4 py-3 text-[13.5px] leading-relaxed',
                      isUser
                        ? 'rounded-[20px] rounded-br-[6px] bg-gradient-to-br from-primary-solid to-primary text-primary-foreground shadow-sm'
                        : 'rounded-[20px] rounded-tl-[6px] border border-border/80 bg-surface/90 text-foreground shadow-xs',
                    )}
                  >
                    {!isUser && (
                      <div className="flex items-center justify-between gap-2 pb-0.5">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                          <span className="ft-orb flex h-4 w-4 items-center justify-center text-white">
                            <AiAssistantMark className="h-2.5 w-2.5" />
                          </span>
                          FinTrack AI
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(item.id, item.content)}
                          aria-label="Copy response"
                          title="Copy response"
                          className="inline-flex h-6 items-center gap-1 rounded-full px-1.5 text-[10.5px] text-muted-foreground opacity-0 transition-opacity hover:bg-surface-strong hover:text-foreground group-hover/msg:opacity-100 focus-visible:opacity-100"
                        >
                          {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
                          {copied ? 'Copied' : null}
                        </button>
                      </div>
                    )}
                    <ChatMarkdown content={item.content} inverse={isUser} />

                    {item.executedTools && item.executedTools.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.executedTools.map((tool, index) => (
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
                        ))}
                      </div>
                    ) : null}

                    {extractDraftTransactions(item.executedTools).map((draftTx) => {
                      const posted = item.postedDraftIds?.includes(draftTx.id);
                      return (
                        <div
                          key={`draft-${draftTx.id}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft/20 px-3 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">
                              {draftTx.description}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {posted ? 'Moved from Drafts to main ledger' : 'Saved in Drafts — ready to post'}
                            </div>
                          </div>
                          {posted ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-[11px] font-medium text-success">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Posted
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 shrink-0 gap-1 px-2.5 text-[11px]"
                              disabled={postingDraftId === draftTx.id}
                              onClick={() => void handlePostDraft(item.id, draftTx.id)}
                            >
                              {postingDraftId === draftTx.id ? (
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

                    {item.pendingActions?.map((action) =>
                      action.tool === 'suggest_create_account' ? (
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
                          onQuickCreateAccount={handleCreateSuggestedAccount}
                          onApprove={(editedArgs, rememberDefaultAccount) =>
                            void handleApproveAction(item.id, action, editedArgs, rememberDefaultAccount)
                          }
                          onSkip={() => handleSkipAction(item.id, action.id)}
                        />
                      ),
                    )}
                  </div>
                </div>
              );
            })}

            {runAgent.isPending ? (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2.5 rounded-[20px] rounded-tl-[6px] border border-primary/25 bg-card/90 px-4 py-2.5 text-[13px] text-muted-foreground shadow-xs">
                  <span className="ft-orb flex h-5 w-5 items-center justify-center text-white">
                    <AiAssistantMark className="h-3 w-3 animate-pulse" />
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.25s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.12s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                  </span>
                  <span>{liveStatus}</span>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-border/80 bg-surface/55 p-3 backdrop-blur-md sm:px-4 sm:py-3.5">
            {messages.length > 1 && !runAgent.isPending && (
              <div className="scrollbar-hide mb-2.5 flex items-center gap-1.5 overflow-x-auto">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDraft(item)}
                    className="shrink-0 rounded-full border border-border/75 bg-card/85 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-end gap-2 rounded-[22px] border border-border/85 bg-card p-1.5 pl-3.5 shadow-xs transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/20"
            >
              <textarea
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (draft.trim() && !runAgent.isPending) void handleSend();
                  }
                }}
                placeholder="Record ₹350 lunch or ask about your money…"
                disabled={runAgent.isPending}
                className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[13.5px] leading-snug text-foreground outline-none placeholder:text-muted-foreground/70 disabled:opacity-50"
              />
              <Button
                type="submit"
                size="icon"
                variant="cta"
                aria-label="Send message"
                disabled={!draft.trim() || runAgent.isPending}
                className="h-9 w-9 shrink-0 rounded-full"
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
              </Button>
            </form>
            {!compact && (
              <p className="mt-1.5 px-1 text-[10.5px] text-muted-foreground">
                Press <kbd className="font-mono">Enter</kbd> to send · <kbd className="font-mono">Shift + Enter</kbd> for a new line
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function AiAgentTab() {
  const toolsQuery = useAiTools();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">FinTrack AI</h1>
            <PageHelpButton pageKey="ai-agent" />
          </div>
          <p className="text-[13px] text-muted-foreground">
            Record entries, save account defaults as memories, and query your books with any AI key.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">
          <Wrench className="h-3.5 w-3.5 text-primary" />
          <span>{toolsQuery.data?.length ?? 0} tools ready</span>
        </div>
      </div>

      <AiAgentWorkspace />
    </div>
  );
}
