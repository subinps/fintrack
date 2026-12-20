import * as FileSystem from 'expo-file-system';
import { majorToMinor } from '../lib/money';
import type { MobilePendingAction, MobileSuggestedAccountSpec } from './aiAgent';

const PROPOSALS_FILE = (FileSystem.documentDirectory ?? '') + 'account_proposals.json';
const MAX_PROPOSALS = 50;

export interface PendingDraftTxTemplate {
  kind: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  amount: number;
  description: string;
  date?: string;
  paidFrom?: string;
  category?: string;
  toAccount?: string;
}

export interface DraftAccountProposal {
  id: string;
  createdAt: string;
  accounts: MobileSuggestedAccountSpec[];
  question?: string;
  sourceApp?: string;
  notificationText?: string;
  sourceLogId?: string;
  pendingTransaction?: PendingDraftTxTemplate;
}

export interface MinimalLedgerAccount {
  id: number;
  name: string;
  type: string;
  subType?: string | null;
}

type ProposalListener = (proposals: DraftAccountProposal[]) => void;

const listeners = new Set<ProposalListener>();
let memoryFallback: DraftAccountProposal[] = [];

function emitChange(items: DraftAccountProposal[]) {
  for (const listener of listeners) {
    try {
      listener(items);
    } catch {
      // Ignore subscriber failures
    }
  }
}

async function readProposalsFile(): Promise<DraftAccountProposal[]> {
  if (!FileSystem.documentDirectory) {
    return memoryFallback;
  }
  try {
    const info = await FileSystem.getInfoAsync(PROPOSALS_FILE);
    if (!info.exists) return memoryFallback;
    const raw = await FileSystem.readAsStringAsync(PROPOSALS_FILE);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Drop malformed entries: the proposals UI maps over accounts and
      // would crash on a legacy/partial record without them.
      const valid = parsed.filter(
        (p): p is DraftAccountProposal =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as DraftAccountProposal).id === 'string' &&
          Array.isArray((p as DraftAccountProposal).accounts),
      );
      memoryFallback = valid;
      return valid;
    }
    return [];
  } catch {
    return memoryFallback;
  }
}

async function writeProposalsFile(items: DraftAccountProposal[]): Promise<void> {
  const trimmed = items.slice(0, MAX_PROPOSALS);
  memoryFallback = trimmed;
  if (FileSystem.documentDirectory) {
    try {
      await FileSystem.writeAsStringAsync(PROPOSALS_FILE, JSON.stringify(trimmed));
    } catch {
      // Fall back to in-memory copy when filesystem write fails in sandbox/tests
    }
  }
  emitChange(trimmed);
}

function proposalSignature(item: {
  accounts: MobileSuggestedAccountSpec[];
  pendingTransaction?: PendingDraftTxTemplate;
}): string {
  const accKey = item.accounts
    .map((a) => `${a.type}:${a.name.trim().toLowerCase()}`)
    .sort()
    .join('|');
  const txKey = item.pendingTransaction
    ? `${item.pendingTransaction.kind}:${item.pendingTransaction.amount}:${item.pendingTransaction.description.trim().toLowerCase()}`
    : '';
  return `${accKey}::${txKey}`;
}

function extractPendingTxTemplate(
  action: MobilePendingAction,
): PendingDraftTxTemplate | undefined {
  const args = action.arguments ?? {};
  const rawTx =
    (args.pendingTransaction && typeof args.pendingTransaction === 'object'
      ? (args.pendingTransaction as Record<string, unknown>)
      : null) ??
    (args.pendingExpense && typeof args.pendingExpense === 'object'
      ? (args.pendingExpense as Record<string, unknown>)
      : null) ??
    action.followUpAction?.arguments;

  if (!rawTx || typeof rawTx !== 'object') return undefined;
  const amount = Number(rawTx.amount);
  const description = String(rawTx.description ?? '').trim();
  if (!Number.isFinite(amount) || amount <= 0 || !description) return undefined;

  const rawKind = String(rawTx.kind ?? '').toUpperCase();
  const inferredKind: PendingDraftTxTemplate['kind'] =
    rawKind === 'INCOME' || rawKind === 'TRANSFER' || rawKind === 'EXPENSE'
      ? rawKind
      : action.suggestedAccounts?.some((a) => a.type === 'INCOME')
        ? 'INCOME'
        : 'EXPENSE';

  const str = (val: unknown) => (typeof val === 'string' && val.trim() ? val.trim() : undefined);

  return {
    kind: inferredKind,
    amount,
    description,
    date: str(rawTx.date),
    paidFrom: str(rawTx.paid_from ?? rawTx.paidFrom),
    category: str(rawTx.category),
    toAccount: str(rawTx.to_account ?? rawTx.toAccount),
  };
}

function matchNotificationContext(
  accounts: MobileSuggestedAccountSpec[],
  pendingTx: PendingDraftTxTemplate | undefined,
  notifications: Array<{ appName?: string; title?: string; text: string }>,
): { sourceApp?: string; notificationText?: string } {
  if (!notifications.length) return {};
  const terms = [
    ...accounts.map((a) => a.name.toLowerCase()),
    ...(pendingTx ? [pendingTx.description.toLowerCase(), String(pendingTx.amount)] : []),
  ].filter((t) => t.length >= 2);

  let best = notifications[0];
  let bestScore = -1;
  for (const n of notifications) {
    const hay = `${n.appName ?? ''} ${n.title ?? ''} ${n.text}`.toLowerCase();
    const score = terms.reduce((acc, term) => (hay.includes(term) ? acc + 1 : acc), 0);
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  const combinedText = [best.title?.trim(), best.text?.trim()].filter(Boolean).join(' - ');
  return {
    sourceApp: best.appName?.trim() || undefined,
    notificationText: combinedText || undefined,
  };
}

export const DraftAccountProposalStore = {
  async getProposals(): Promise<DraftAccountProposal[]> {
    return readProposalsFile();
  },

  async addProposals(
    entries: Array<Omit<DraftAccountProposal, 'id' | 'createdAt'>>,
  ): Promise<DraftAccountProposal[]> {
    if (!entries.length) return [];
    const existing = await readProposalsFile();
    const seen = new Set(existing.map((e) => proposalSignature(e)));
    const added: DraftAccountProposal[] = [];

    entries.forEach((entry, idx) => {
      if (!entry.accounts.length) return;
      const sig = proposalSignature(entry);
      if (seen.has(sig)) return;
      seen.add(sig);
      added.push({
        id: `acct_draft_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        ...entry,
      });
    });

    if (added.length > 0) {
      await writeProposalsFile([...added, ...existing]);
    }
    return added;
  },

  async addFromPendingActions(
    pendingActions: MobilePendingAction[],
    sourceNotifications: Array<{ appName?: string; title?: string; text: string }> = [],
  ): Promise<DraftAccountProposal[]> {
    const suggestions = pendingActions.filter(
      (a) => a.tool === 'suggest_create_account' && (a.suggestedAccounts?.length ?? 0) > 0,
    );
    if (!suggestions.length) return [];

    const entries = suggestions.map((action) => {
      const args = (action.arguments ?? {}) as Record<string, unknown>;
      const rawTxObj =
        args.pendingTransaction && typeof args.pendingTransaction === 'object'
          ? (args.pendingTransaction as Record<string, unknown>)
          : null;
      const accounts = action.suggestedAccounts ?? [];
      const pendingTransaction = extractPendingTxTemplate(action);
      const matched = matchNotificationContext(accounts, pendingTransaction, sourceNotifications);

      const sourceApp =
        (typeof rawTxObj?.sourceApp === 'string' && rawTxObj.sourceApp.trim()) ||
        matched.sourceApp;
      const notificationText =
        (typeof rawTxObj?.notificationText === 'string' && rawTxObj.notificationText.trim()) ||
        matched.notificationText;

      return {
        accounts,
        question: action.description,
        sourceApp,
        notificationText,
        pendingTransaction,
      };
    });

    return this.addProposals(entries);
  },

  async removeProposal(id: string): Promise<void> {
    const existing = await readProposalsFile();
    const filtered = existing.filter((item) => item.id !== id);
    await writeProposalsFile(filtered);
  },

  async attachLogId(proposalIds: string[], logId: string): Promise<void> {
    if (!proposalIds.length || !logId) return;
    const idSet = new Set(proposalIds);
    const existing = await readProposalsFile();
    let changed = false;
    const updated = existing.map((item) => {
      if (!idSet.has(item.id)) return item;
      changed = true;
      return { ...item, sourceLogId: logId };
    });
    if (changed) {
      await writeProposalsFile(updated);
    }
  },

  async clearAll(): Promise<void> {
    await writeProposalsFile([]);
  },

  subscribe(listener: ProposalListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

function findByNameOrType(
  accounts: MinimalLedgerAccount[],
  query: string | undefined,
  preferredTypes: string[],
): MinimalLedgerAccount | undefined {
  const clean = query?.trim().toLowerCase();
  if (clean) {
    const exact = accounts.find(
      (a) =>
        a.name.trim().toLowerCase() === clean &&
        (!preferredTypes.length || preferredTypes.includes(a.type)),
    );
    if (exact) return exact;
    const exactAny = accounts.find((a) => a.name.trim().toLowerCase() === clean);
    if (exactAny) return exactAny;
    const fuzzy = accounts.find(
      (a) =>
        preferredTypes.includes(a.type) &&
        (a.name.trim().toLowerCase().includes(clean) ||
          clean.includes(a.name.trim().toLowerCase())),
    );
    if (fuzzy) return fuzzy;
  }
  return undefined;
}

export interface DraftTransactionCreatePayload {
  description: string;
  date: string;
  status: 'DRAFT' | 'COMPLETED';
  source: 'MCP';
  splits: Array<{ accountId: number; amount: string }>;
}

export function buildDraftTxFromProposal(params: {
  proposal: DraftAccountProposal;
  resolvedAccounts: MinimalLedgerAccount[];
  allAccounts: MinimalLedgerAccount[];
  status?: 'DRAFT' | 'COMPLETED';
}): DraftTransactionCreatePayload | null {
  const tx = params.proposal.pendingTransaction;
  if (!tx || !Number.isFinite(tx.amount) || tx.amount <= 0 || !tx.description.trim()) {
    return null;
  }
  const txStatus: 'DRAFT' | 'COMPLETED' = params.status ?? 'DRAFT';

  const combined = [...params.resolvedAccounts, ...params.allAccounts];
  const deduped: MinimalLedgerAccount[] = [];
  const seenIds = new Set<number>();
  for (const acc of combined) {
    if (!seenIds.has(acc.id)) {
      seenIds.add(acc.id);
      deduped.push(acc);
    }
  }

  // Split amounts are integer-paise strings in both modes (M48). The old
  // rupee-decimal strings ("640.00") were silently rounded to 640 paise by
  // the lenient local parser and rejected outright by the server.
  const amountPaise = majorToMinor(tx.amount);
  const amtStr = amountPaise.toString();
  const negStr = (-amountPaise).toString();
  const resolvedDate =
    tx.date && !Number.isNaN(new Date(tx.date).getTime())
      ? new Date(tx.date).toISOString()
      : new Date().toISOString();

  if (tx.kind === 'EXPENSE') {
    const expenseAcc =
      params.resolvedAccounts.find((a) => a.type === 'EXPENSE') ??
      findByNameOrType(deduped, tx.category, ['EXPENSE']) ??
      deduped.find((a) => a.type === 'EXPENSE');

    const payAcc =
      params.resolvedAccounts.find((a) => a.type === 'ASSET' || a.type === 'LIABILITY') ??
      findByNameOrType(deduped, tx.paidFrom, ['ASSET', 'LIABILITY']) ??
      deduped.find((a) => a.type === 'ASSET');

    if (!expenseAcc || !payAcc || expenseAcc.id === payAcc.id) return null;
    return {
      description: tx.description.trim(),
      date: resolvedDate,
      status: txStatus,
      source: 'MCP',
      splits: [
        { accountId: expenseAcc.id, amount: amtStr },
        { accountId: payAcc.id, amount: negStr },
      ],
    };
  }

  if (tx.kind === 'INCOME') {
    const toAcc =
      params.resolvedAccounts.find((a) => a.type === 'ASSET' || a.type === 'LIABILITY') ??
      findByNameOrType(deduped, tx.toAccount ?? tx.paidFrom, ['ASSET', 'LIABILITY']) ??
      deduped.find((a) => a.type === 'ASSET');

    const incomeAcc =
      params.resolvedAccounts.find((a) => a.type === 'INCOME') ??
      findByNameOrType(deduped, tx.category, ['INCOME']) ??
      deduped.find((a) => a.type === 'INCOME');

    if (!toAcc || !incomeAcc || toAcc.id === incomeAcc.id) return null;
    return {
      description: tx.description.trim(),
      date: resolvedDate,
      status: txStatus,
      source: 'MCP',
      splits: [
        { accountId: toAcc.id, amount: amtStr },
        { accountId: incomeAcc.id, amount: negStr },
      ],
    };
  }

  // TRANSFER
  const fromAcc =
    findByNameOrType(deduped, tx.paidFrom, ['ASSET', 'LIABILITY']) ??
    deduped.find((a) => a.type === 'ASSET');
  const toAcc =
    params.resolvedAccounts.find((a) => a.id !== fromAcc?.id && (a.type === 'ASSET' || a.type === 'LIABILITY')) ??
    findByNameOrType(
      deduped.filter((a) => a.id !== fromAcc?.id),
      tx.toAccount ?? tx.category,
      ['ASSET', 'LIABILITY'],
    );

  if (!fromAcc || !toAcc || fromAcc.id === toAcc.id) return null;
  return {
    description: tx.description.trim(),
    date: resolvedDate,
    status: txStatus,
    source: 'MCP',
    splits: [
      { accountId: toAcc.id, amount: amtStr },
      { accountId: fromAcc.id, amount: negStr },
    ],
  };
}

export async function approveDraftAccountProposal(params: {
  proposal: DraftAccountProposal;
  editedAccounts?: MobileSuggestedAccountSpec[];
  extraPayloadByIdx?: Record<number, Record<string, unknown>>;
  existingAccounts: MinimalLedgerAccount[];
  transactionStatus?: 'DRAFT' | 'COMPLETED';
  createAccount: (payload: Record<string, unknown>) => Promise<MinimalLedgerAccount>;
  createDraftTransaction: (payload: DraftTransactionCreatePayload) => Promise<{ id?: number } | unknown>;
}): Promise<{
  createdAccounts: MinimalLedgerAccount[];
  draftedTransactionId: number | null;
}> {
  const specs = params.editedAccounts ?? params.proposal.accounts;
  const createdAccounts: MinimalLedgerAccount[] = [];
  const existingByName = new Map(
    params.existingAccounts.map((a) => [a.name.trim().toLowerCase(), a]),
  );

  for (let idx = 0; idx < specs.length; idx += 1) {
    const spec = specs[idx];
    const cleanName = spec.name.trim();
    if (!cleanName) continue;
    const already = existingByName.get(cleanName.toLowerCase());
    if (already) {
      createdAccounts.push(already);
      continue;
    }

    const extra = params.extraPayloadByIdx?.[idx] ?? {};
    const created = await params.createAccount({
      name: cleanName,
      type: spec.type,
      subType: spec.subType?.trim() || undefined,
      openingBalance:
        spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
          ? String(spec.openingBalance)
          : undefined,
      ...extra,
    });
    createdAccounts.push(created);
    existingByName.set(created.name.trim().toLowerCase(), created);
  }

  let draftedTransactionId: number | null = null;
  const txPayload = buildDraftTxFromProposal({
    proposal: params.proposal,
    resolvedAccounts: createdAccounts,
    allAccounts: params.existingAccounts,
    status: params.transactionStatus ?? 'DRAFT',
  });
  if (txPayload) {
    const res = (await params.createDraftTransaction(txPayload)) as { id?: number } | undefined;
    if (res && typeof res.id === 'number') {
      draftedTransactionId = res.id;
    }
  }

  await DraftAccountProposalStore.removeProposal(params.proposal.id);
  return { createdAccounts, draftedTransactionId };
}

export async function resolveDraftProposalWithExistingAccount(params: {
  proposal: DraftAccountProposal;
  selectedAccount: MinimalLedgerAccount;
  existingAccounts: MinimalLedgerAccount[];
  transactionStatus?: 'DRAFT' | 'COMPLETED';
  createDraftTransaction: (payload: DraftTransactionCreatePayload) => Promise<{ id?: number } | unknown>;
}): Promise<{ draftedTransactionId: number | null }> {
  let draftedTransactionId: number | null = null;
  const txPayload = buildDraftTxFromProposal({
    proposal: params.proposal,
    resolvedAccounts: [params.selectedAccount],
    allAccounts: params.existingAccounts,
    status: params.transactionStatus ?? 'DRAFT',
  });
  if (txPayload) {
    const res = (await params.createDraftTransaction(txPayload)) as { id?: number } | undefined;
    if (res && typeof res.id === 'number') {
      draftedTransactionId = res.id;
    }
  }
  await DraftAccountProposalStore.removeProposal(params.proposal.id);
  return { draftedTransactionId };
}
