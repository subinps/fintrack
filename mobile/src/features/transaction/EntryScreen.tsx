import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppBar,
  AppBarAction,
  Button,
  CalendarSheet,
  Card,
  Chip,
  ChipRow,
  Dialog,
  ErrorState,
  IconButton,
  InfoButton,
  KeyboardScrollProvider,
  ListItem,
  Money,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  Text,
  TextField,
  parseLocalIsoDate,
  toLocalIsoDate,
  useKeyboardScrollHost,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { alpha, radius, space } from '../../design-system/tokens';
import { useNativeBackHandler } from '../../lib/navigationBack';
import {
  useAddAccount,
  useAddTransaction,
  useApproveTransaction,
  useDeleteTransaction,
  useEditTransaction,
  useGetAccounts,
  useGetTransaction,
  useGetTransactionHistory,
  useRestoreTransaction,
  useTransactionTags,
  useUpdateAttachment,
  useUploadAttachment,
  type Account,
  type MobilePickedFile,
} from '../../hooks/useQueries';
import {
  entryAmount,
  isInvestmentAccount,
  journalFromSplits,
  REALIZED_GAIN_ACCOUNT,
  REALIZED_GAIN_PREVIEW_ID,
  simpleLegs,
} from '../../lib/journal';
import {
  currencySymbol,
  formatPaise,
  minor,
  minorToDecimal,
  sanitizeAmountInput,
  type Paise,
} from '../../lib/money';
import { errorCode, errorMessage, notify, notifyError, notifySuccess } from '../../lib/notify';
import { generateIdempotencyKey } from '../../lib/idempotency';
import { useIsOnline } from '../../services/connectivity';
import { listOutbox, subscribeOutbox } from '../../services/outbox';
import { persistentKv } from '../../services/persistentKv';
import * as SecureStore from '../../lib/secureStore';
import { selectionHaptic } from '../../lib/haptics';
import { formatHistoryChanges, historyActionLabel, historyActorLabel } from '../../lib/transactionHistory';
import { normalizeTransactionSource, transactionSourceDetail } from '../../lib/transactionSources';
import {
  AccountPickerSheet,
  iconForAccount,
  isExpensePaymentAccount,
  isIncomeDepositAccount,
} from '../../components/AccountPickerSheet';
import { SourceBadge } from '../../components/SourceBadge';
import { JournalView } from './JournalView';
import {
  TransactionAttachmentsSection,
  type PendingLocalAttachment,
} from './TransactionAttachmentsSection';

export interface EntryScreenProps {
  mode: 'create' | 'edit';
  transactionId?: number;
  duplicateId?: number;
  /** Opens straight on the splits tab. */
  initialTab?: 'simple' | 'advanced';
  /** Pre-linked receipt ID when opening from Receipts vault. */
  initialAttachmentId?: string;
  initialDescription?: string;
}

type Tab = 'simple' | 'advanced';
type EntryIntent = 'EXPENSE' | 'INCOME' | 'TRANSFER';

interface Row {
  key: string;
  accountId: number | null;
  debit: string;
  credit: string;
  units: string;
}

const TYPE_LABEL: Record<string, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  INCOME: 'Income',
  EXPENSE: 'Expense',
  EQUITY: 'Equity',
};

const QUICK_AMOUNTS = [100, 500, 1000, 5000] as const;
const RECENT_FROM_KEY = 'tx_recent_from';
const RECENT_TO_KEY = 'tx_recent_to';
/** On-device entry draft: survives the app being killed mid-entry. */
const ENTRY_DRAFT_KEY = 'fynd.entryDraft.v1';
/** ₹10 lakh in paise, the H1 confirmation threshold mirrored from the ledger. */
const LARGE_AMOUNT_THRESHOLD_PAISE = 100_000_000n;

interface EntryDraft {
  tab: Tab;
  intent: EntryIntent;
  fromId: number | null;
  toId: number | null;
  amount: string;
  units: string;
  rows: Row[];
  description: string;
  date: string;
  tagList: string[];
  savedAt: string;
}
const EMPTY_IDS: number[] = [];

let rowSeq = 0;
const newRow = (): Row => ({ key: `row-${++rowSeq}`, accountId: null, debit: '', credit: '', units: '' });

const todayIso = () => toLocalIsoDate(new Date());
const yesterdayIso = () => toLocalIsoDate(new Date(Date.now() - 86_400_000));
const abs = (value: Paise): Paise => (value < 0n ? -value : value);

function formatDisplayDate(iso: string, locale: string) {
  const parsed = parseLocalIsoDate(iso);
  try {
    return parsed.toLocaleDateString(locale || 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  } catch {
    return toLocalIsoDate(parsed);
  }
}

function cleanDecimalDisplay(value: Paise, currency: string): string {
  const text = minorToDecimal(value, currency);
  return text.endsWith('.00') ? text.slice(0, -3) : text;
}

/**
 * Double-entry transaction editor mirroring the web `TransactionDialog`:
 * - Simple transfer (`From (credit) -> To (debit)`) with native decimal virtual keyboard, quick
 *   amount chips, swap button, remembered recent accounts, and investment units / realized gain.
 * - Advanced splits (multi-line postings with DR/CR inputs, "Balance it" auto-remainder, and
 *   unlimited lines).
 * - Custom themed CalendarSheet date picker, interactive tag editor with suggestions, live journal
 *   preview, "Save & another", Duplicate, and Edit History.
 */
export function EntryScreen({
  mode,
  transactionId,
  duplicateId,
  initialTab,
  initialAttachmentId,
  initialDescription,
}: EntryScreenProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const allowExitRef = useRef(false);
  const insets = useSafeAreaInsets();
  const { colors, currency, locale, reduceMotion } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);

  const accountsQuery = useGetAccounts();
  const tagsQuery = useTransactionTags();
  const addAccount = useAddAccount();
  const addTransaction = useAddTransaction();
  const editTransaction = useEditTransaction();
  const approveTransaction = useApproveTransaction();
  const deleteTransaction = useDeleteTransaction();
  const restoreTransaction = useRestoreTransaction();
  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();

  const sourceId = mode === 'edit' ? transactionId ?? 0 : duplicateId ?? 0;
  const loaded = useGetTransaction(sourceId);
  const historyQuery = useGetTransactionHistory(mode === 'edit' ? transactionId ?? 0 : 0);

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const accountNames = useMemo(() => new Map(accounts.map((account) => [account.id, account.name])), [accounts]);
  const nameOf = (id: number | null) =>
    id === null
      ? '-'
      : id === REALIZED_GAIN_PREVIEW_ID
        ? REALIZED_GAIN_ACCOUNT
        : accountById.get(id)?.name ?? `Account ${id}`;

  const [tab, setTab] = useState<Tab>(
    mode === 'edit' || duplicateId ? 'advanced' : initialTab ?? 'simple',
  );
  const [intent, setIntent] = useState<EntryIntent>('EXPENSE');
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [units, setUnits] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow()]);
  const [description, setDescription] = useState(initialDescription ?? '');
  const [date, setDate] = useState(todayIso);
  const [tagList, setTagList] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [showTags, setShowTags] = useState(false);
  const [showJournal, setShowJournal] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingLocalAttachment[]>([]);
  const [pendingLinkedIds, setPendingLinkedIds] = useState<string[]>(
    initialAttachmentId ? [initialAttachmentId] : [],
  );

  const [recentFromIds, setRecentFromIds] = useState<number[]>([]);
  const [recentToIds, setRecentToIds] = useState<number[]>([]);
  const [recentsLoaded, setRecentsLoaded] = useState(false);
  const [picker, setPicker] = useState<null | { target: 'from' | 'to' | string }>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [seeded, setSeeded] = useState(mode === 'create' && !duplicateId);
  const lastSourceIdRef = useRef(sourceId);
  useEffect(() => {
    if (lastSourceIdRef.current !== sourceId) {
      lastSourceIdRef.current = sourceId;
      if (sourceId > 0) setSeeded(false);
    }
  }, [sourceId]);
  // H1/P2-6 confirmations + H13 offline state.
  const [largeConfirmAmount, setLargeConfirmAmount] = useState<string | null>(null);
  const [overdraftWarning, setOverdraftWarning] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [pendingOutbox, setPendingOutbox] = useState(0);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const savingLockRef = useRef(false);
  const isOnlineNow = useIsOnline();
  const pendingSaveRef = useRef<{
    repeat: boolean;
    approveAfterSave: boolean;
    idempotencyKey: string;
    confirmLargeAmount: boolean;
    overdraftConfirmed: boolean;
  } | null>(null);
  const draftRestoreDoneRef = useRef(false);

  useEffect(() => {
    const refresh = () => {
      void listOutbox().then((entries) =>
        setPendingOutbox(entries.filter((entry) => entry.status === 'pending').length),
      );
    };
    refresh();
    return subscribeOutbox(refresh);
  }, []);

  const amountInputRef = useRef<TextInput>(null);
  const mainScrollRef = useRef<ScrollView>(null);
  const { viewportRef, extraPaddingBottom, onScrollTrack, contextValue } = useKeyboardScrollHost({
    scrollRef: mainScrollRef,
  });

  const isTestEnv = typeof jest !== 'undefined' || process.env.NODE_ENV === 'test';
  const liveAmountRef = useRef(amount);
  const liveUnitsRef = useRef(units);
  const liveRowsRef = useRef<Row[]>(rows);
  const amountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unitsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (amountTimerRef.current) clearTimeout(amountTimerRef.current);
      if (unitsTimerRef.current) clearTimeout(unitsTimerRef.current);
      if (rowsTimerRef.current) clearTimeout(rowsTimerRef.current);
    },
    [],
  );

  const commitRowsNow = useCallback((nextRows: Row[]) => {
    if (rowsTimerRef.current) {
      clearTimeout(rowsTimerRef.current);
      rowsTimerRef.current = null;
    }
    liveRowsRef.current = nextRows;
    setRows(nextRows);
  }, []);

  const commitAmountNow = useCallback((nextAmount: string) => {
    if (amountTimerRef.current) {
      clearTimeout(amountTimerRef.current);
      amountTimerRef.current = null;
    }
    liveAmountRef.current = nextAmount;
    setAmount(nextAmount);
  }, []);

  const commitUnitsNow = useCallback((nextUnits: string) => {
    if (unitsTimerRef.current) {
      clearTimeout(unitsTimerRef.current);
      unitsTimerRef.current = null;
    }
    liveUnitsRef.current = nextUnits;
    setUnits(nextUnits);
  }, []);

  const flushPendingNumericEdits = useCallback(() => {
    if (amountTimerRef.current) {
      clearTimeout(amountTimerRef.current);
      amountTimerRef.current = null;
      setAmount(liveAmountRef.current);
    }
    if (unitsTimerRef.current) {
      clearTimeout(unitsTimerRef.current);
      unitsTimerRef.current = null;
      setUnits(liveUnitsRef.current);
    }
    if (rowsTimerRef.current) {
      clearTimeout(rowsTimerRef.current);
      rowsTimerRef.current = null;
      setRows(liveRowsRef.current);
    }
  }, []);

  // Restore an on-device draft left by a killed app session (create mode only;
  // share-intent prefills win over a stale draft).
  useEffect(() => {
    if (draftRestoreDoneRef.current) return;
    draftRestoreDoneRef.current = true;
    if (mode !== 'create' || duplicateId || initialDescription || initialAttachmentId) return;
    void (async () => {
      try {
        const raw = await persistentKv().getItem(ENTRY_DRAFT_KEY);
        if (!raw) return;
        const draft = JSON.parse(raw) as EntryDraft;
        if (!draft.amount && !draft.description && draft.fromId === null && draft.toId === null) return;
        setTab(draft.tab === 'advanced' ? 'advanced' : 'simple');
        setIntent(draft.intent ?? 'EXPENSE');
        setFromId(draft.fromId ?? null);
        setToId(draft.toId ?? null);
        commitAmountNow(draft.amount ?? '');
        commitUnitsNow(draft.units ?? '');
        if (Array.isArray(draft.rows) && draft.rows.length >= 2) commitRowsNow(draft.rows);
        setDescription(draft.description ?? '');
        if (typeof draft.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(draft.date)) {
          setDate(draft.date.slice(0, 10));
        }
        setTagList(Array.isArray(draft.tagList) ? draft.tagList : []);
        setDraftRestored(true);
      } catch {
        // A malformed draft is not worth blocking entry over.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the draft as the user types (debounced); clear it when the form
  // is pristine so an empty draft never resurrects.
  useEffect(() => {
    if (mode !== 'create' || duplicateId) return;
    const pristine =
      !amount &&
      !description &&
      fromId === null &&
      toId === null &&
      tagList.length === 0 &&
      rows.every((row) => row.accountId === null && !row.debit && !row.credit);
    const timer = setTimeout(() => {
      if (pristine) {
        void persistentKv().removeItem(ENTRY_DRAFT_KEY);
        return;
      }
      const draft: EntryDraft = {
        tab,
        intent,
        fromId,
        toId,
        amount,
        units,
        rows,
        description,
        date,
        tagList,
        savedAt: new Date().toISOString(),
      };
      void persistentKv().setItem(ENTRY_DRAFT_KEY, JSON.stringify(draft)).catch(() => undefined);
    }, 500);
    return () => clearTimeout(timer);
  }, [mode, duplicateId, tab, intent, fromId, toId, amount, units, rows, description, date, tagList]);

  const clearEntryDraft = useCallback(() => {
    setDraftRestored(false);
    void persistentKv().removeItem(ENTRY_DRAFT_KEY).catch(() => undefined);
  }, []);


  useEffect(() => {
    void (async () => {
      const [rf, rt] = await Promise.all([
        SecureStore.getItemAsync(RECENT_FROM_KEY),
        SecureStore.getItemAsync(RECENT_TO_KEY),
      ]);
      const parseList = (raw: string | null) =>
        (raw ?? '')
          .split(',')
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0);
      setRecentFromIds(parseList(rf));
      setRecentToIds(parseList(rt));
      setRecentsLoaded(true);
    })();
  }, []);

  // Pre-select the last-used funding account in Simple mode (preferring funded liquid accounts) when creating.
  useEffect(() => {
    if (mode !== 'create' || duplicateId || !recentsLoaded || accounts.length === 0) return;
    const isFundingCandidate = (account: Account | undefined): account is Account =>
      Boolean(account && (account.type === 'ASSET' || (account.type === 'LIABILITY' && (account.subType ?? '').toLowerCase() === 'credit-card')));
    const recentValid = recentFromIds.map((id) => accountById.get(id)).find(isFundingCandidate);
    if (recentValid) {
      setFromId((cur) => cur ?? recentValid.id);
    } else {
      const liquidSubtypes = new Set(['bank', 'bank-account', 'savings', 'savings-account', 'current', 'current-account', 'checking', 'wallet', 'cash']);
      const isLiquid = (account: Account) =>
        account.type === 'ASSET' && liquidSubtypes.has((account.subType ?? '').trim().toLowerCase().replace(/\s+/g, '-'));
      const fundedLiquid = accounts.find((account) => isLiquid(account) && minor(account.balance) > 0n);
      const firstLiquid = fundedLiquid ?? accounts.find(isLiquid);
      if (firstLiquid) setFromId((cur) => cur ?? firstLiquid.id);
    }
    if (recentToIds[0] && accountById.get(recentToIds[0])?.type === 'EXPENSE') {
      setToId((cur) => cur ?? recentToIds[0]);
    }
  }, [mode, duplicateId, recentsLoaded, accounts, accountById, recentFromIds, recentToIds]);

  // Seed from existing transaction (for edit or duplicate).
  useEffect(() => {
    const transaction = loaded.data;
    if (seeded || !transaction) return;
    const txSplits = Array.isArray(transaction.splits) ? transaction.splits : [];
    if (accountsQuery.isLoading && !txSplits.every((s) => Boolean(s.account?.type))) {
      return;
    }
    setDescription(transaction.description ?? '');
    const rawDate = typeof transaction.date === 'string' ? transaction.date : '';
    setDate(mode === 'edit' && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : todayIso());
    const loadedTags = Array.isArray(transaction.tags) ? transaction.tags.filter(Boolean) : [];
    setTagList(loadedTags);
    if (loadedTags.length > 0) setShowTags(true);
    const seededRows: Row[] = txSplits.map((split) => {
      const value = minor(split.amount);
      const row = newRow();
      return {
        ...row,
        accountId: split.accountId,
        debit: value > 0n ? cleanDecimalDisplay(value, currency) : '',
        credit: value < 0n ? cleanDecimalDisplay(-value, currency) : '',
        units: split.units ? String(Math.abs(Number(split.units))) : '',
      };
    });
    while (seededRows.length < 2) seededRows.push(newRow());
    commitRowsNow(seededRows);

    let openSimple = false;
    if (txSplits.length === 2) {
      const drSplit = txSplits.find((s) => minor(s.amount) > 0n);
      const crSplit = txSplits.find((s) => minor(s.amount) < 0n);
      if (drSplit && crSplit && minor(drSplit.amount) === -minor(crSplit.amount)) {
        const drType = drSplit.account?.type ?? accountById.get(drSplit.accountId)?.type;
        const crType = crSplit.account?.type ?? accountById.get(crSplit.accountId)?.type;
        setIntent(crType === 'INCOME' ? 'INCOME' : drType === 'EXPENSE' ? 'EXPENSE' : 'TRANSFER');
        setFromId(crSplit.accountId);
        setToId(drSplit.accountId);
        commitAmountNow(cleanDecimalDisplay(minor(drSplit.amount), currency));
        const u = drSplit.units || crSplit.units;
        commitUnitsNow(u ? String(Math.abs(Number(u))) : '');
        openSimple = true;
      }
    }

    setTab(openSimple ? 'simple' : 'advanced');
    setSeeded(true);
  }, [
    loaded.data,
    seeded,
    currency,
    mode,
    commitRowsNow,
    commitAmountNow,
    commitUnitsNow,
    accountById,
    accountsQuery.isLoading,
  ]);

  const createAccount = useCallback(
    async (input: { name: string; type: string; subType?: string }) => {
      try {
        return await addAccount.mutateAsync({
          name: input.name,
          type: input.type,
          subType: input.subType ?? (input.type === 'ASSET' ? 'bank' : 'category'),
        });
      } catch (error) {
        notifyError(errorMessage(error, 'Could not create that account'));
        return null;
      }
    },
    [addAccount],
  );

  const amountValue = entryAmount(amount, currency);
  const unitsValue = units === '' ? undefined : Math.abs(Number(units));

  const quickChips = useMemo(
    () => QUICK_AMOUNTS.map((val) => ({ value: val, label: `+${symbol}${val.toLocaleString(locale)}` })),
    [symbol, locale],
  );

  const gainAccount = useMemo(
    () => accounts.find((account) => account.name === REALIZED_GAIN_ACCOUNT) ?? null,
    [accounts],
  );

  const buildSplits = useCallback(
    (rawAmountValue: Paise, rawUnitsValue: number | undefined, rawRows: Row[]) => {
      if (tab === 'simple') {
        if (rawAmountValue <= 0n || fromId === null || toId === null) return [];
        return simpleLegs({
          fromId,
          toId,
          amount: rawAmountValue,
          units: rawUnitsValue,
          fromAccount: accountById.get(fromId),
          toAccount: accountById.get(toId),
          gainAccountId: gainAccount?.id ?? REALIZED_GAIN_PREVIEW_ID,
        });
      }
      return rawRows
        .filter((row) => row.accountId !== null && (row.debit !== '' || row.credit !== '' || row.units !== ''))
        .map((row) => {
          const debitMinor = entryAmount(row.debit, currency);
          const creditMinor = entryAmount(row.credit, currency);
          const net = debitMinor - creditMinor;
          let parsedUnits = row.units === '' ? undefined : Math.abs(Number(row.units));
          if (
            parsedUnits !== undefined &&
            Number.isFinite(parsedUnits) &&
            isInvestmentAccount(accountById.get(row.accountId!)) &&
            net !== 0n
          ) {
            parsedUnits = net < 0n ? -parsedUnits : parsedUnits;
          }
          return {
            accountId: row.accountId as number,
            amount: net,
            units: parsedUnits,
          };
        });
    },
    [tab, fromId, toId, currency, accountById, gainAccount],
  );

  const previewSplits = useMemo(
    () => buildSplits(amountValue, unitsValue, rows),
    [buildSplits, amountValue, unitsValue, rows],
  );

  const journal = useMemo(
    () => journalFromSplits(previewSplits.filter((split) => split.amount !== 0n)),
    [previewSplits],
  );

  const canUseSimple = rows.length <= 2;

  const switchMode = (next: Tab) => {
    if (next === tab) return;
    flushPendingNumericEdits();
    const curAmount = entryAmount(liveAmountRef.current, currency);
    const curUnits = liveUnitsRef.current;
    const curRows = liveRowsRef.current;
    setAttempted(false);
    if (next === 'advanced') {
      if (fromId !== null || toId !== null || curAmount > 0n) {
        const amtText = curAmount > 0n ? cleanDecimalDisplay(curAmount, currency) : '';
        const creditRow = { ...newRow(), accountId: fromId, debit: '', credit: amtText, units: '' };
        const debitRow = { ...newRow(), accountId: toId, debit: amtText, credit: '', units: curUnits };
        commitRowsNow([debitRow, creditRow]);
      }
    } else if (curRows.length <= 2) {
      const dr = curRows.find((r) => entryAmount(r.debit, currency) > 0n);
      const cr = curRows.find((r) => entryAmount(r.credit, currency) > 0n);
      if (dr && cr && entryAmount(dr.debit, currency) === entryAmount(cr.credit, currency)) {
        const drAcc = dr.accountId !== null ? accountById.get(dr.accountId) : undefined;
        const crAcc = cr.accountId !== null ? accountById.get(cr.accountId) : undefined;
        setToId(dr.accountId);
        setFromId(cr.accountId);
        setIntent(crAcc?.type === 'INCOME' ? 'INCOME' : drAcc?.type === 'EXPENSE' ? 'EXPENSE' : 'TRANSFER');
        commitAmountNow(dr.debit);
        commitUnitsNow(dr.units || cr.units);
      }
    }
    setTab(next);
  };

  const quickAccountsFor = useCallback(
    (
      allowedTypes: string[],
      recentIds: number[],
      excludeId: number | null,
      limit = 4,
      preferredFilter?: (account: Account) => boolean,
    ) => {
      const base = accounts.filter((a) => allowedTypes.includes(a.type) && a.id !== excludeId);
      const preferred = preferredFilter ? base.filter(preferredFilter) : base;
      const candidates = preferred.length > 0 ? preferred : base;
      const byId = new Map(candidates.map((a) => [a.id, a]));
      const ordered: Account[] = [];
      for (const id of recentIds) {
        const match = byId.get(id);
        if (match && !ordered.some((x) => x.id === match.id)) ordered.push(match);
      }
      for (const a of candidates) {
        if (!ordered.some((x) => x.id === a.id)) ordered.push(a);
      }
      return ordered.slice(0, limit);
    },
    [accounts],
  );

  const switchIntent = useCallback(
    (next: EntryIntent) => {
      if (next === intent) return;
      void selectionHaptic();
      setIntent(next);
      setAttempted(false);

      const curFrom = fromId !== null ? accountById.get(fromId) : undefined;
      const curTo = toId !== null ? accountById.get(toId) : undefined;
      const liquidList = quickAccountsFor(['ASSET', 'LIABILITY'], recentFromIds, null, 2);
      const primaryAsset = liquidList[0] ?? null;

      if (next === 'EXPENSE') {
        const nextFrom =
          curFrom && (curFrom.type === 'ASSET' || curFrom.type === 'LIABILITY')
            ? curFrom.id
            : curTo && (curTo.type === 'ASSET' || curTo.type === 'LIABILITY')
              ? curTo.id
              : primaryAsset?.id ?? null;
        const nextTo =
          curTo && curTo.type === 'EXPENSE'
            ? curTo.id
            : quickAccountsFor(['EXPENSE'], recentToIds, nextFrom, 1)[0]?.id ?? null;
        setFromId(nextFrom);
        setToId(nextTo);
      } else if (next === 'INCOME') {
        const nextTo =
          curTo && (curTo.type === 'ASSET' || curTo.type === 'LIABILITY')
            ? curTo.id
            : curFrom && (curFrom.type === 'ASSET' || curFrom.type === 'LIABILITY')
              ? curFrom.id
              : primaryAsset?.id ?? null;
        const nextFrom =
          curFrom && curFrom.type === 'INCOME'
            ? curFrom.id
            : quickAccountsFor(['INCOME'], recentFromIds, nextTo, 1)[0]?.id ?? null;
        setFromId(nextFrom);
        setToId(nextTo);
      } else {
        const nextFrom = curFrom?.id ?? primaryAsset?.id ?? accounts[0]?.id ?? null;
        const nextTo =
          curTo && curTo.id !== nextFrom && curTo.type !== 'EXPENSE' && curTo.type !== 'INCOME'
            ? curTo.id
            : quickAccountsFor(['ASSET', 'LIABILITY', 'EQUITY'], recentToIds, nextFrom, 1)[0]?.id ??
              accounts.find((a) => a.id !== nextFrom)?.id ??
              null;
        setFromId(nextFrom);
        setToId(nextTo);
      }
    },
    [intent, fromId, toId, accounts, accountById, quickAccountsFor, recentFromIds, recentToIds],
  );

  // Matches web `applyRemainder`: finds a posting without an amount (or last opposite row) and fills the gap.
  const balanceRemainderInfo = useMemo(() => {
    if (journal.difference === 0n) return null;
    const diff = journal.difference; // positive means debits > credits -> need credit; negative -> need debit
    const emptyIdx = rows.findIndex((r) => !r.debit && !r.credit);
    if (emptyIdx === -1) return null;
    return {
      index: emptyIdx,
      side: (diff > 0n ? 'credit' : 'debit') as 'debit' | 'credit',
      paise: abs(diff),
    };
  }, [journal.difference, rows]);

  const applyBalanceRemainder = () => {
    if (!balanceRemainderInfo) return;
    void selectionHaptic();
    const text = cleanDecimalDisplay(balanceRemainderInfo.paise, currency);
    commitRowsNow(
      liveRowsRef.current.map((row, idx) =>
        idx === balanceRemainderInfo.index
          ? {
              ...row,
              debit: balanceRemainderInfo.side === 'debit' ? text : '',
              credit: balanceRemainderInfo.side === 'credit' ? text : '',
            }
          : row,
      ),
    );
  };

  const validateLive = () => {
    const liveAmountValue = entryAmount(liveAmountRef.current, currency);
    const liveUnitsValue = liveUnitsRef.current === '' ? undefined : Math.abs(Number(liveUnitsRef.current));
    const liveRows = liveRowsRef.current;

    if (tab === 'simple') {
      if (liveAmountValue <= 0n) return 'Enter an amount above zero';
      if (fromId === null) {
        return intent === 'INCOME'
          ? 'Pick the income ledger'
          : intent === 'TRANSFER'
            ? 'Pick the source ledger'
            : 'Pick which account paid';
      }
      if (toId === null) {
        return intent === 'EXPENSE'
          ? 'Pick an expense ledger'
          : intent === 'TRANSFER'
            ? 'Pick the destination ledger'
            : 'Pick which account received it';
      }
      if (fromId === toId) return 'Both ledgers must be different';
      return { problem: null as string | null, liveSplits: buildSplits(liveAmountValue, liveUnitsValue, liveRows) };
    }
    const activeRows = liveRows.filter((row) => row.accountId !== null || row.debit !== '' || row.credit !== '');
    if (activeRows.length < 2) return 'A double entry needs at least two postings';
    if (liveRows.some((row) => (row.debit !== '' || row.credit !== '' || row.units !== '') && row.accountId === null)) {
      return 'Every posting needs an account';
    }
    const liveSplits = buildSplits(liveAmountValue, liveUnitsValue, liveRows);
    const liveJournal = journalFromSplits(liveSplits.filter((split) => split.amount !== 0n));
    if (liveJournal.debitTotal === 0n) return 'Enter a debit and a credit';
    if (!liveJournal.balanced) {
      return `Debits and credits are off by ${formatPaise(abs(liveJournal.difference), { currency, locale })}`;
    }
    return { problem: null as string | null, liveSplits };
  };

  const problem = useMemo(() => {
    if (!attempted) return null;
    if (tab === 'simple') {
      if (amountValue <= 0n) return 'Enter an amount above zero';
      if (fromId === null) {
        return intent === 'INCOME'
          ? 'Pick the income ledger'
          : intent === 'TRANSFER'
            ? 'Pick the source ledger'
            : 'Pick which account paid';
      }
      if (toId === null) {
        return intent === 'EXPENSE'
          ? 'Pick an expense ledger'
          : intent === 'TRANSFER'
            ? 'Pick the destination ledger'
            : 'Pick which account received it';
      }
      if (fromId === toId) return 'Both ledgers must be different';
      return null;
    }
    const activeRows = rows.filter((row) => row.accountId !== null || row.debit !== '' || row.credit !== '');
    if (activeRows.length < 2) return 'A double entry needs at least two postings';
    if (rows.some((row) => (row.debit !== '' || row.credit !== '' || row.units !== '') && row.accountId === null)) {
      return 'Every posting needs an account';
    }
    if (journal.debitTotal === 0n) return 'Enter a debit and a credit';
    if (!journal.balanced) {
      return `Debits and credits are off by ${formatPaise(abs(journal.difference), { currency, locale })}`;
    }
    return null;
  }, [attempted, tab, intent, fromId, toId, amountValue, rows, journal, currency, locale]);

  const saving =
    addTransaction.isPending ||
    editTransaction.isPending ||
    uploadAttachment.isPending ||
    updateAttachment.isPending ||
    saveStatus !== null;
  const controlsBusy = saving || attachmentUploading;

  const rememberRecent = async (key: string, current: number[], id: number) => {
    const next = [id, ...current.filter((item) => item !== id)].slice(0, 4);
    await SecureStore.setItemAsync(key, next.join(','));
    if (key === RECENT_FROM_KEY) setRecentFromIds(next);
    else setRecentToIds(next);
  };

  const commitDraftTag = (raw: string) => {
    const incoming = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    setTagList((prev) => Array.from(new Set([...prev, ...incoming])));
    setTagDraft('');
  };

  const save = async (
    repeat = false,
    approveAfterSave = false,
    opts: { confirmLargeAmount?: boolean; overdraftConfirmed?: boolean; idempotencyKey?: string } = {},
  ) => {
    if (savingLockRef.current || attachmentUploading) return;
    flushPendingNumericEdits();
    setAttempted(true);
    // One idempotency key per submission chain: confirm-resends and
    // outbox replays reuse it, so a retry can never double-post.
    const idempotencyKey = opts.idempotencyKey ?? generateIdempotencyKey('tx');
    pendingSaveRef.current = {
      repeat,
      approveAfterSave,
      idempotencyKey,
      confirmLargeAmount: Boolean(opts.confirmLargeAmount),
      overdraftConfirmed: Boolean(opts.overdraftConfirmed),
    };
    const validated = validateLive();
    if (typeof validated === 'string') {
      notifyError(validated);
      if (tab === 'simple' && entryAmount(liveAmountRef.current, currency) > 0n) {
        if (fromId === null) openPicker('from');
        else if (toId === null) openPicker('to');
      }
      return;
    }
    const finalTags = tagDraft.trim()
      ? Array.from(new Set([...tagList, tagDraft.trim()]))
      : tagList;

    let posted = validated.liveSplits;
    const gainLeg = posted.find((split) => split.accountId === REALIZED_GAIN_PREVIEW_ID);
    if (gainLeg) {
      try {
        const created = await addAccount.mutateAsync({
          name: REALIZED_GAIN_ACCOUNT,
          type: gainLeg.amount < 0n ? 'INCOME' : 'EXPENSE',
          subType: 'Investment',
        });
        posted = posted.map((split) =>
          split.accountId === REALIZED_GAIN_PREVIEW_ID ? { ...split, accountId: created.id } : split,
        );
      } catch (error) {
        notifyError(errorMessage(error, 'Could not open the Realized Gain/Loss account'));
        return;
      }
    }

    const fallbackDesc =
      tab === 'simple'
        ? intent === 'EXPENSE'
          ? toAccount?.name || 'Expense'
          : intent === 'INCOME'
            ? fromAccount?.name || 'Income'
            : fromAccount && toAccount
              ? `${fromAccount.name} to ${toAccount.name}`
              : toAccount?.name || fromAccount?.name || 'Transfer'
        : 'Transaction';

    // pre-check: confirm ₹10 lakh+ entries before they are sent (the
    // ledger also enforces this with a 409, handled in the catch below).
    const maxAbsSplit = posted.reduce((max, split) => (abs(split.amount) > max ? abs(split.amount) : max), 0n);
    if (maxAbsSplit >= LARGE_AMOUNT_THRESHOLD_PAISE && !opts.confirmLargeAmount) {
      setLargeConfirmAmount(maxAbsSplit.toString());
      return;
    }

    // P2-6 overdraft warning: an ASSET account driven below zero gets an
    // explicit confirmation naming the account and the resulting balance.
    if (!opts.overdraftConfirmed) {
      const netByAccount = new Map<number, bigint>();
      for (const split of posted) {
        netByAccount.set(split.accountId, (netByAccount.get(split.accountId) ?? 0n) + split.amount);
      }
      for (const [accountId, net] of netByAccount) {
        const account = accountById.get(accountId);
        if (!account || account.type !== 'ASSET' || net >= 0n) continue;
        const projected = minor(account.balance) + net;
        if (projected < 0n) {
          setOverdraftWarning(
            `${account.name} has ${formatPaise(minor(account.balance), { currency, locale })} and this entry takes it to ${formatPaise(projected, { currency, locale })}. Record it anyway?`,
          );
          return;
        }
      }
    }

    const body = {
      description: description.trim() || fallbackDesc,
      date,
      tags: finalTags,
      idempotencyKey,
      ...(opts.confirmLargeAmount ? { confirmLargeAmount: true } : {}),
      ...(opts.overdraftConfirmed ? { confirmOverdraft: true } : {}),
      splits: posted.map((split) => ({
        accountId: split.accountId,
        amount: split.amount.toString(),
        ...(split.units !== undefined && Number.isFinite(split.units) ? { units: String(split.units) } : {}),
      })),
    };

    savingLockRef.current = true;
    setSaveStatus(approveAfterSave ? 'Posting…' : 'Saving…');
    try {
      if (mode === 'edit' && transactionId) {
        const previousSnapshot = loaded.data
          ? {
              description: loaded.data.description,
              date: loaded.data.date,
              tags: loaded.data.tags,
              splits: loaded.data.splits.map((s) => ({
                accountId: s.accountId,
                amount: String(s.amount),
                ...(s.units !== undefined && s.units !== null ? { units: String(s.units) } : {}),
              })),
            }
          : null;
        const edited = (await editTransaction.mutateAsync({ id: transactionId, ...body })) as
          | { queued?: boolean }
          | undefined;
        if (edited?.queued) {
          snackbar.show({ message: 'Saved on this phone. It will send when you are back online.', tone: 'income' });
          allowExitRef.current = true;
          router.back();
          return;
        }
        const restoreEdit = previousSnapshot
          ? () => {
              void editTransaction.mutateAsync({ id: transactionId, ...previousSnapshot }).then(() => {
                snackbar.show({ message: 'Changes undone', tone: 'income' });
              });
            }
          : undefined;
        if (approveAfterSave) {
          setSaveStatus('Posting…');
          await approveTransaction.mutateAsync(transactionId);
          snackbar.show({
            message: 'Saved and posted',
            tone: 'income',
            icon: 'checkmark-circle-outline',
            actionLabel: restoreEdit ? 'Undo' : undefined,
            onAction: restoreEdit,
          });
        } else {
          snackbar.show({
            message: 'Changes saved',
            tone: 'income',
            icon: 'checkmark-circle-outline',
            actionLabel: restoreEdit ? 'Undo' : undefined,
            onAction: restoreEdit,
          });
        }
        allowExitRef.current = true;
        router.back();
        return;
      }
      const created = (await addTransaction.mutateAsync(body)) as
        | { id?: number; queued?: boolean; warnings?: { code?: string; message?: string }[] }
        | undefined;
      if (created?.queued) {
        // offline in server mode: the entry is safely in the outbox.
        clearEntryDraft();
        snackbar.show({ message: 'Saved on this phone. It will send when you are back online.', tone: 'income' });
        if (repeat) {
          setAttempted(false);
          commitAmountNow('');
          commitUnitsNow('');
          setDescription('');
          setTagDraft('');
          setPendingFiles([]);
          setPendingLinkedIds([]);
          if (tab === 'advanced') commitRowsNow([newRow(), newRow()]);
          return;
        }
        router.back();
        return;
      }
      // Server-side warnings (e.g. overdraft) ride along on a successful post.
      for (const warning of created?.warnings ?? []) {
        if (warning?.message) notify(warning.message, 'info');
      }
      if (tab === 'simple' && intent === 'EXPENSE') {
        if (fromId !== null) void rememberRecent(RECENT_FROM_KEY, recentFromIds, fromId);
        if (toId !== null) void rememberRecent(RECENT_TO_KEY, recentToIds, toId);
      }

      if (created?.id && (pendingFiles.length > 0 || pendingLinkedIds.length > 0)) {
        const attachmentErrors: string[] = [];
        for (let i = 0; i < pendingFiles.length; i += 1) {
          const item = pendingFiles[i];
          setSaveStatus(
            pendingFiles.length > 1
              ? `Uploading receipt (${i + 1}/${pendingFiles.length})…`
              : 'Uploading receipt…',
          );
          try {
            await uploadAttachment.mutateAsync({ file: item.file, transactionId: created.id });
          } catch (err) {
            attachmentErrors.push(errorMessage(err, `Failed to upload ${item.file.name}`));
          }
        }
        for (let i = 0; i < pendingLinkedIds.length; i += 1) {
          const attId = pendingLinkedIds[i];
          setSaveStatus(
            pendingLinkedIds.length > 1
              ? `Linking receipt (${i + 1}/${pendingLinkedIds.length})…`
              : 'Linking receipt…',
          );
          try {
            await updateAttachment.mutateAsync({ id: attId, transactionId: created.id });
          } catch (err) {
            attachmentErrors.push(errorMessage(err, 'Failed to link receipt'));
          }
        }
        if (attachmentErrors.length > 0) {
          notifyError(`Saved transaction, but ${attachmentErrors[0]}`);
        }
      }

      clearEntryDraft();
      const savedId = created?.id;
      snackbar.show({
        message: 'Entry saved',
        tone: 'income',
        icon: 'checkmark-circle-outline',
        actionLabel: savedId ? 'Undo' : undefined,
        onAction: savedId
          ? () => {
              void deleteTransaction.mutateAsync(savedId).then(() => {
                snackbar.show({ message: 'Moved to trash', icon: 'trash-outline' });
              });
            }
          : undefined,
      });
      if (repeat) {
        setAttempted(false);
        commitAmountNow('');
        commitUnitsNow('');
        setDescription('');
        setTagDraft('');
        setPendingFiles([]);
        setPendingLinkedIds([]);
        if (tab === 'advanced') {
          commitRowsNow([newRow(), newRow()]);
        } else {
          setTimeout(() => amountInputRef.current?.focus(), 60);
        }
        return;
      }
      router.back();
    } catch (error) {
      // the ledger held a ₹10 lakh+ entry for confirmation. Show the
      // confirm dialog naming the amount; resending reuses the same
      // idempotency key so the confirmed post happens exactly once.
      if (errorCode(error) === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED') {
        const serverAmount = (
          error as { response?: { data?: { amountPaise?: string } } }
        )?.response?.data?.amountPaise;
        setLargeConfirmAmount(serverAmount ?? maxAbsSplit.toString());
        return;
      }
      if (errorCode(error) === 'OVERDRAFT_CONFIRMATION_REQUIRED') {
        const warnings = (
          error as {
            response?: {
              data?: {
                warnings?: { accountName?: string; balanceAfterPaise?: string }[];
              };
            };
          }
        )?.response?.data?.warnings;
        const first = warnings?.[0];
        if (first?.accountName && first.balanceAfterPaise) {
          setOverdraftWarning(
            `${first.accountName} will go to ${formatPaise(BigInt(first.balanceAfterPaise), { currency, locale })} after this entry. Record it anyway?`,
          );
        } else {
          setOverdraftWarning(
            'This entry would take a cash or bank account below zero. Record it anyway?',
          );
        }
        return;
      }
      notifyError(errorMessage(error, 'Could not save that transaction'));
    } finally {
      savingLockRef.current = false;
      setSaveStatus(null);
    }
  };

  const remove = async () => {
    if (!transactionId) return;
    const deletedId = transactionId;
    try {
      await deleteTransaction.mutateAsync(deletedId);
      setDeleteOpen(false);
      snackbar.show({
        message: 'Moved to trash',
        tone: 'expense',
        icon: 'trash-outline',
        actionLabel: 'Undo',
        onAction: () => {
          void restoreTransaction.mutateAsync(deletedId).then(() => {
            snackbar.show({ message: 'Entry restored', tone: 'income' });
          });
        },
      });
      allowExitRef.current = true;
      router.back();
    } catch (error) {
      notifyError(errorMessage(error, 'Could not delete that transaction'));
    }
  };

  const suggestedTags = useMemo(
    () => (tagsQuery.data ?? []).map((t) => t.name).filter((name) => !tagList.includes(name)).slice(0, 8),
    [tagsQuery.data, tagList],
  );

  const pickerTargetRef = useRef<string | null>(null);
  pickerTargetRef.current = picker?.target ?? null;

  const openPicker = (target: 'from' | 'to' | string) => {
    Keyboard.dismiss();
    setPicker({ target });
  };

  const openDatePicker = () => {
    Keyboard.dismiss();
    setDateOpen(true);
  };

  const pickerExcludeIds = useMemo(() => {
    if (picker?.target === 'from' && toId !== null) return [toId];
    if (picker?.target === 'to' && fromId !== null) return [fromId];
    return EMPTY_IDS;
  }, [picker?.target, fromId, toId]);

  const pickerRecentIds = useMemo(() => {
    if (!picker) return EMPTY_IDS;
    if (picker.target === 'from') return recentFromIds;
    if (picker.target === 'to') return recentToIds;
    return [...recentFromIds, ...recentToIds];
  }, [picker, recentFromIds, recentToIds]);

  const closePicker = useCallback(() => setPicker(null), []);
  const handlePickAccount = useCallback((account: Account) => {
    const target = pickerTargetRef.current;
    if (target === 'from') setFromId(account.id);
    else if (target === 'to') setToId(account.id);
    else if (target?.startsWith('row:')) {
      const rowKey = target.slice(4);
      commitRowsNow(liveRowsRef.current.map((row) => (row.key === rowKey ? { ...row, accountId: account.id } : row)));
    }
    setPicker(null);
  }, []);
  const handleCreateAccount = createAccount;

  const errorText = attempted ? problem : null;
  const loading = accountsQuery.isLoading || (sourceId > 0 && loaded.isLoading);
  const fromAccount = accountById.get(fromId ?? -1);
  const toAccount = accountById.get(toId ?? -1);
  const showSimpleUnits = isInvestmentAccount(fromAccount) || isInvestmentAccount(toAccount);

  const simpleFromMeta = useMemo(() => {
    if (intent === 'INCOME') {
      return {
        eyebrow: 'RECEIVED FROM',
        placeholder: 'Salary, freelance, refund…',
        pickerTitle: 'Income ledger',
        defaultFilter: 'INCOME',
        types: ['INCOME'],
        quick: quickAccountsFor(['INCOME'], recentFromIds, toId, 4),
      };
    }
    if (intent === 'TRANSFER') {
      return {
        eyebrow: 'FROM LEDGER',
        placeholder: 'Bank, card, investment, liability…',
        pickerTitle: 'From ledger',
        defaultFilter: 'ALL',
        types: ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'],
        quick: quickAccountsFor(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'], recentFromIds, toId, 4),
      };
    }
    return {
      eyebrow: 'PAID WITH',
      placeholder: 'Bank, cash or card',
      pickerTitle: 'Paid from ledger',
      defaultFilter: 'ASSET',
      types: ['ASSET', 'LIABILITY'],
      quick: quickAccountsFor(['ASSET', 'LIABILITY'], recentFromIds, toId, 4, isExpensePaymentAccount),
    };
  }, [intent, quickAccountsFor, recentFromIds, toId]);

  const simpleToMeta = useMemo(() => {
    if (intent === 'INCOME') {
      return {
        eyebrow: 'INTO LEDGER',
        placeholder: 'Bank, cash or wallet',
        pickerTitle: 'Deposit into ledger',
        defaultFilter: 'ASSET',
        types: ['ASSET', 'LIABILITY'],
        quick: quickAccountsFor(['ASSET', 'LIABILITY'], recentToIds, fromId, 4, isIncomeDepositAccount),
      };
    }
    if (intent === 'TRANSFER') {
      return {
        eyebrow: 'TO LEDGER',
        placeholder: 'Investment, loan, card, bank…',
        pickerTitle: 'To ledger',
        defaultFilter: 'ALL',
        types: ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'],
        quick: quickAccountsFor(['ASSET', 'LIABILITY', 'EQUITY', 'EXPENSE', 'INCOME'], recentToIds, fromId, 4),
      };
    }
    return {
      eyebrow: 'EXPENSE LEDGER',
      placeholder: 'Food, rent, groceries…',
      pickerTitle: 'Expense ledger',
      defaultFilter: 'EXPENSE',
      types: ['EXPENSE'],
      quick: quickAccountsFor(['EXPENSE'], recentToIds, fromId, 5),
    };
  }, [intent, quickAccountsFor, recentToIds, fromId]);

  useNativeBackHandler(!router.canGoBack(), () => {
    router.replace('/(tabs)');
    return true;
  });

  const editBlocked = mode === 'edit' && (loading || loaded.isError || !loaded.data);
  const editDirty = useMemo(() => {
    if (mode !== 'edit' || !seeded || !loaded.data) return false;
    const origDesc = loaded.data.description ?? '';
    const origDate = /^\d{4}-\d{2}-\d{2}/.test(loaded.data.date ?? '') ? loaded.data.date.slice(0, 10) : origDesc;
    const origTags = (loaded.data.tags ?? []).filter(Boolean).join(',');
    const curTags = tagList.filter(Boolean).join(',');
    return (
      description !== origDesc ||
      (/^\d{4}-\d{2}-\d{2}/.test(loaded.data.date ?? '') && date !== origDate) ||
      curTags !== origTags
    );
  }, [mode, seeded, loaded.data, description, date, tagList]);

  useEffect(() => {
    if (mode !== 'edit') return;
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (allowExitRef.current || !editDirty || saving) return;
      e.preventDefault();
      Alert.alert(
        'Discard changes?',
        'You have unsaved edits to this entry.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              allowExitRef.current = true;
              navigation.dispatch(e.data.action);
            },
          },
        ],
      );
    });
    return sub;
  }, [navigation, mode, editDirty, saving]);
  const loadedSource = loaded.data ? normalizeTransactionSource(loaded.data.source) : 'MANUAL';
  const isSystemGenerated =
    mode === 'edit' &&
    Boolean(loaded.data && (loadedSource === 'OPENING' || loadedSource === 'RECURRING'));

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <AppBar
        title={mode === 'edit' ? 'Edit transaction' : duplicateId ? 'Duplicate entry' : 'New transaction'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        border
        actions={
          mode === 'edit' && transactionId ? (
            <AppBarAction
              icon="ellipsis-vertical"
              label="More actions"
              disabled={editBlocked}
              onPress={() => setMoreOpen(true)}
            />
          ) : (
            <AppBarAction
              icon="sparkles-outline"
              label="Record with fynd.money AI"
              onPress={() => router.replace('/ai-agent')}
            />
          )
        }
      />

      <View ref={viewportRef} collapsable={false} style={styles.flex}>
        <KeyboardScrollProvider value={contextValue}>
          <ScrollView
            ref={mainScrollRef}
            onScroll={onScrollTrack}
            scrollEventThrottle={16}
            contentContainerStyle={[
              styles.content,
              { paddingBottom: space.giant + extraPaddingBottom },
            ]}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={false}
          >
        {loading ? (
          <>
            <SkeletonCard height={92} />
            <SkeletonCard height={180} />
          </>
        ) : mode === 'edit' && (!transactionId || transactionId <= 0) ? (
          <ErrorState
            title="Transaction not found"
            message="This ledger entry does not have a valid transaction link."
            onRetry={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          />
        ) : sourceId > 0 && loaded.isError ? (
          <ErrorState
            title="Could not load this transaction"
            message={errorMessage(loaded.error, 'Try again in a moment.')}
            onRetry={() => void loaded.refetch()}
          />
        ) : accountsQuery.isError ? (
          <ErrorState
            title="Could not load your accounts"
            message="The accounts list is needed before anything can be posted."
            onRetry={() => void accountsQuery.refetch()}
          />
        ) : (
          <>
            {mode === 'edit' && loaded.data ? (
              <Card
                padding={space.md}
                variant="outline"
                style={{
                  gap: space.xs,
                  ...(isSystemGenerated ? { borderColor: colors.warning } : null),
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
                  <SourceBadge source={loaded.data.source} showManual />
                  {isSystemGenerated ? (
                    <View
                      style={{
                        backgroundColor: alpha(colors.warning, 0.14),
                        borderRadius: radius.xs,
                        paddingHorizontal: space.sm,
                        paddingVertical: 3,
                      }}
                    >
                      <Text variant="caption" color={colors.warning} weight="600">
                        Auto-created
                      </Text>
                    </View>
                  ) : null}
                  {loaded.data.status === 'DRAFT' ? (
                    <View
                      style={{
                        backgroundColor: alpha(colors.warning, 0.14),
                        borderRadius: radius.xs,
                        paddingHorizontal: space.sm,
                        paddingVertical: 3,
                      }}
                    >
                      <Text variant="caption" color={colors.warning} weight="600">
                        Draft · awaiting approval
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text variant="caption" tone="muted">
                  {transactionSourceDetail(loaded.data.source)}
                </Text>
                {isSystemGenerated ? (
                  <Text variant="caption" tone="warning">
                    {loadedSource === 'OPENING'
                      ? 'Changing the amount or date shifts the starting balance for this account.'
                      : 'Changing the amount or date only updates this occurrence, not future recurring entries.'}
                  </Text>
                ) : null}
              </Card>
            ) : null}

            {!isOnlineNow ? (
              <Card padding={space.md} variant="outline" style={{ gap: space.xs, borderColor: colors.warning }}>
                <Text variant="label" tone="warning">
                  You're offline
                </Text>
                <Text variant="caption" tone="muted">
                  Entries are saved on this phone and sent automatically when the connection returns.
                </Text>
              </Card>
            ) : pendingOutbox > 0 ? (
              <Card padding={space.md} variant="outline" style={{ gap: space.xs }}>
                <Text variant="caption" tone="muted">
                  {pendingOutbox} {pendingOutbox === 1 ? 'entry' : 'entries'} waiting to send…
                </Text>
              </Card>
            ) : null}

            {draftRestored ? (
              <Card padding={space.md} variant="outline" style={{ gap: space.xs }}>
                <Text variant="label">Draft restored</Text>
                <Text variant="caption" tone="muted">
                  Picked up where you left off. Discard it to start over.
                </Text>
                <Button
                  label="Discard draft"
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    clearEntryDraft();
                    commitAmountNow('');
                    commitUnitsNow('');
                    setDescription('');
                    setTagList([]);
                    setFromId(null);
                    setToId(null);
                    commitRowsNow([newRow(), newRow()]);
                  }}
                />
              </Card>
            ) : null}

            <View style={{ gap: space.xs }}>
              <SegmentedControl
                options={[
                  { value: 'simple', label: 'Quick entry', icon: 'flash-outline' },
                  { value: 'advanced', label: 'Journal', icon: 'git-compare-outline' },
                ]}
                value={tab}
                onChange={(next) => {
                  if (next === 'simple' && !canUseSimple) {
                    notifyError('This entry has more than two postings - keep it in Journal mode.');
                    return;
                  }
                  switchMode(next);
                }}
                accessibilityLabel="Entry mode"
              />
              {!canUseSimple ? (
                <Text variant="caption" tone="warning">
                  Three or more postings - Journal mode only.
                </Text>
              ) : null}
            </View>

            {tab === 'simple' ? (
              <Animated.View key="simple-panel" entering={reduceMotion ? undefined : FadeInDown.duration(180)}>
                <Card
                  padding={space.lg}
                  style={[
                    styles.sectionCard,
                    {
                      overflow: 'hidden',
                      borderColor: alpha(intent === 'INCOME' ? colors.income : colors.expense, 0.24),
                    },
                  ]}
                >
                  <LinearGradient
                    colors={[
                      alpha(
                        intent === 'INCOME'
                          ? colors.income
                          : intent === 'TRANSFER'
                            ? colors.primary
                            : colors.expense,
                        0.14,
                      ),
                      alpha(colors.primary, 0.04),
                      'transparent',
                    ]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    pointerEvents="none"
                    style={StyleSheet.absoluteFill}
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    <View style={{ flex: 1 }}>
                      <SegmentedControl<EntryIntent>
                        dense
                        options={[
                          { value: 'EXPENSE', label: 'Expense', icon: 'arrow-up-circle-outline' },
                          { value: 'INCOME', label: 'Income', icon: 'arrow-down-circle-outline' },
                          { value: 'TRANSFER', label: 'Transfer', icon: 'swap-horizontal-outline' },
                        ]}
                        value={intent}
                        onChange={switchIntent}
                        accessibilityLabel="Transaction type"
                      />
                    </View>
                    <InfoButton topic="entryKinds" size="xs" />
                  </View>

                  <TextField
                    ref={amountInputRef}
                    label="Amount"
                    prefix={symbol}
                    placeholder="0.00"
                    value={amount}
                    onChangeText={(text) => {
                      const clean = sanitizeAmountInput(text);
                      liveAmountRef.current = clean;
                      if (isTestEnv) {
                        setAttempted(false);
                        setAmount(clean);
                        return;
                      }
                      if (attempted) setAttempted(false);
                      if (amountTimerRef.current) clearTimeout(amountTimerRef.current);
                      amountTimerRef.current = setTimeout(() => {
                        amountTimerRef.current = null;
                        setAmount(liveAmountRef.current);
                      }, 450);
                    }}
                    onBlur={flushPendingNumericEdits}
                    keyboardType="decimal-pad"
                    returnKeyType="next"
                    amount
                    error={attempted && amountValue <= 0n ? 'Enter an amount above zero' : undefined}
                    selectTextOnFocus={mode === 'edit'}
                    autoFocus={mode === 'create' && !duplicateId}
                  />

                  <View style={styles.chipWrap}>
                    {quickChips.map((chip) => (
                      <Chip
                        key={chip.value}
                        label={chip.label}
                        compact
                        onPress={() => {
                          setAttempted(false);
                          const current = Number(liveAmountRef.current || '0');
                          const sum = Number.isFinite(current) ? current + chip.value : chip.value;
                          const rounded = Math.round(sum * 100) / 100;
                          commitAmountNow(String(rounded));
                        }}
                      />
                    ))}
                    <Chip
                      label="Clear"
                      icon="close"
                      compact
                      disabled={!amount}
                      onPress={() => {
                        setAttempted(false);
                        commitAmountNow('');
                      }}
                    />
                  </View>

                  <View style={styles.transferStack}>
                    <AccountTrigger
                      eyebrow={simpleFromMeta.eyebrow}
                      account={fromAccount}
                      placeholder={simpleFromMeta.placeholder}
                      icon={
                        intent === 'INCOME'
                          ? 'trending-up-outline'
                          : intent === 'TRANSFER'
                            ? 'arrow-up-circle-outline'
                            : 'wallet-outline'
                      }
                      accent={
                        intent === 'INCOME'
                          ? colors.income
                          : intent === 'TRANSFER'
                            ? colors.primary
                            : colors.expense
                      }
                      error={attempted && fromId === null}
                      onPress={() => openPicker('from')}
                    />
                    {simpleFromMeta.quick.length > 0 ? (
                      <View style={styles.chipWrap}>
                        {simpleFromMeta.quick.map((acc) => (
                          <Chip
                            key={`qf-${acc.id}`}
                            label={acc.name}
                            compact
                            selected={fromId === acc.id}
                            onPress={() => {
                              void selectionHaptic();
                              setAttempted(false);
                              setFromId(acc.id);
                            }}
                          />
                        ))}
                      </View>
                    ) : null}

                    {intent === 'TRANSFER' ? (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Button
                          label="Swap"
                          icon="swap-vertical-outline"
                          variant="ghost"
                          size="sm"
                          onPress={() => {
                            void selectionHaptic();
                            setFromId(toId);
                            setToId(fromId);
                          }}
                        />
                      </View>
                    ) : null}

                    <AccountTrigger
                      eyebrow={simpleToMeta.eyebrow}
                      account={toAccount}
                      placeholder={simpleToMeta.placeholder}
                      icon={
                        intent === 'EXPENSE'
                          ? 'pricetag-outline'
                          : intent === 'TRANSFER'
                            ? 'trending-up-outline'
                            : 'arrow-down-circle-outline'
                      }
                      accent={
                        intent === 'EXPENSE'
                          ? colors.expense
                          : intent === 'TRANSFER'
                            ? colors.investments
                            : colors.income
                      }
                      error={attempted && toId === null}
                      onPress={() => openPicker('to')}
                    />
                    {simpleToMeta.quick.length > 0 ? (
                      <View style={styles.chipWrap}>
                        {simpleToMeta.quick.map((acc) => (
                          <Chip
                            key={`qt-${acc.id}`}
                            label={acc.name}
                            compact
                            selected={toId === acc.id}
                            onPress={() => {
                              void selectionHaptic();
                              setAttempted(false);
                              setToId(acc.id);
                            }}
                          />
                        ))}
                      </View>
                    ) : null}
                  </View>

                  {showSimpleUnits ? (
                    <View style={{ gap: space.sm }}>
                      <TextField
                        label="Quantity (units bought or sold)"
                        placeholder="0.0000"
                        value={units}
                        onChangeText={(t) => {
                          const clean = t.replace(/[^\d.]/g, '');
                          liveUnitsRef.current = clean;
                          if (isTestEnv) {
                            setUnits(clean);
                            return;
                          }
                          if (unitsTimerRef.current) clearTimeout(unitsTimerRef.current);
                          unitsTimerRef.current = setTimeout(() => {
                            unitsTimerRef.current = null;
                            setUnits(liveUnitsRef.current);
                          }, 450);
                        }}
                        onBlur={flushPendingNumericEdits}
                        keyboardType="decimal-pad"
                        hint={(() => {
                          const qty = unitsValue ?? 0;
                          const amtPaise = Number(amountValue);
                          if (!(qty > 0 && amtPaise > 0)) {
                            return 'Updates average purchase price and calculates realised gain or loss.';
                          }
                          const tradePrice = amtPaise / 100 / qty;
                          if (isInvestmentAccount(toAccount) && !isInvestmentAccount(fromAccount)) {
                            const prevUnits = Number(toAccount?.units ?? 0);
                            const prevAvgPaise = Number(toAccount?.averageBuyPrice ?? 0);
                            const prevCostPaise =
                              prevUnits > 0 && prevAvgPaise > 0
                                ? prevUnits * prevAvgPaise
                                : prevUnits > 0 && Number(toAccount?.balance ?? 0) > 0
                                  ? Number(toAccount?.balance)
                                  : 0;
                            const nextUnits = prevUnits + qty;
                            const nextAvg = nextUnits > 0 ? (prevCostPaise + amtPaise) / 100 / nextUnits : tradePrice;
                            return `Trade price: ${symbol}${tradePrice.toFixed(2)}/unit · New avg purchase price: ${symbol}${nextAvg.toFixed(2)}/unit`;
                          }
                          return `Trade price: ${symbol}${tradePrice.toFixed(2)}/unit`;
                        })()}
                        icon="layers-outline"
                      />
                    </View>
                  ) : null}
                </Card>
              </Animated.View>
            ) : (
              <Animated.View
                key="advanced-panel"
                entering={reduceMotion ? undefined : FadeInDown.duration(180)}
                style={styles.fields}
              >
                <View style={styles.linesHeader}>
                  <Text variant="eyebrow" tone="muted">
                    POSTINGS · {rows.length}
                  </Text>
                  <View
                    style={[
                      styles.balancePill,
                      {
                        backgroundColor: journal.balanced ? `${colors.income}1F` : `${colors.warning}1F`,
                        borderColor: journal.balanced ? colors.income : colors.warning,
                      },
                    ]}
                  >
                    <Text
                      variant="caption"
                      color={journal.balanced ? colors.income : colors.warning}
                    >
                      {journal.balanced
                        ? 'Balanced'
                        : journal.debitTotal === 0n && journal.creditTotal === 0n
                          ? 'Enter DR & CR'
                          : `Off by ${formatPaise(abs(journal.difference), { currency, locale })}`}
                    </Text>
                  </View>
                </View>

                {rows.map((row, index) => {
                  const account = row.accountId !== null ? accountById.get(row.accountId) : undefined;
                  return (
                    <Animated.View
                      key={row.key}
                      entering={reduceMotion ? undefined : FadeInDown.duration(180)}
                      exiting={reduceMotion ? undefined : FadeOutUp.duration(130)}
                    >
                      <Card padding={space.md} style={styles.lineCard}>
                      <View style={styles.lineTop}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Account for posting ${index + 1}`}
                          android_ripple={{ color: colors.borderStrong }}
                          onPress={() => openPicker(`row:${row.key}`)}
                          style={({ pressed }) => [
                            styles.lineAccountBtn,
                            {
                              borderColor: attempted && !row.accountId ? colors.expense : colors.border,
                              backgroundColor: colors.surfaceStrong,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={account ? iconForAccount(account) : 'add-circle-outline'}
                            size={17}
                            color={
                              attempted && !row.accountId
                                ? colors.expense
                                : account
                                  ? colors.primaryStrong
                                  : colors.mutedForeground
                            }
                          />
                          <View style={styles.flex}>
                            <Text
                              variant="label"
                              numberOfLines={1}
                              color={
                                attempted && !row.accountId
                                  ? colors.expense
                                  : account
                                    ? colors.foreground
                                    : colors.mutedForeground
                              }
                            >
                              {account ? account.name : `Pick account (${index + 1})`}
                            </Text>
                            {account ? (
                              <Text variant="caption" tone="muted" numberOfLines={1}>
                                {account.subType ?? TYPE_LABEL[account.type] ?? account.type}
                              </Text>
                            ) : attempted ? (
                              <Text variant="caption" color={colors.expense} numberOfLines={1}>
                                Required. Tap to pick a ledger.
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons name="chevron-down" size={15} color={colors.mutedForeground} />
                        </Pressable>
                        <IconButton
                          icon="trash-outline"
                          label={`Remove posting ${index + 1}`}
                          variant="ghost"
                          size={40}
                          disabled={rows.length <= 2}
                          color={rows.length <= 2 ? colors.mutedForeground : colors.expense}
                          onPress={() => commitRowsNow(liveRowsRef.current.filter((item) => item.key !== row.key))}
                        />
                      </View>

                      <View style={styles.cells}>
                        <View style={styles.flex}>
                          <TextField
                            label="Debit (in)"
                            prefix={symbol}
                            placeholder="0.00"
                            value={row.debit}
                            selectTextOnFocus={mode === 'edit'}
                            onChangeText={(text) => {
                              const clean = sanitizeAmountInput(text);
                              liveRowsRef.current = liveRowsRef.current.map((item) =>
                                item.key === row.key
                                  ? { ...item, debit: clean, credit: clean ? '' : item.credit }
                                  : item,
                              );
                              if (isTestEnv) {
                                setAttempted(false);
                                setRows(liveRowsRef.current);
                                return;
                              }
                              if (attempted) setAttempted(false);
                              if (rowsTimerRef.current) clearTimeout(rowsTimerRef.current);
                              rowsTimerRef.current = setTimeout(() => {
                                rowsTimerRef.current = null;
                                setRows(liveRowsRef.current);
                              }, 450);
                            }}
                            onBlur={flushPendingNumericEdits}
                            keyboardType="decimal-pad"
                          />
                        </View>
                        <View style={styles.flex}>
                          <TextField
                            label="Credit (out)"
                            prefix={symbol}
                            placeholder="0.00"
                            value={row.credit}
                            selectTextOnFocus={mode === 'edit'}
                            onChangeText={(text) => {
                              const clean = sanitizeAmountInput(text);
                              liveRowsRef.current = liveRowsRef.current.map((item) =>
                                item.key === row.key
                                  ? { ...item, credit: clean, debit: clean ? '' : item.debit }
                                  : item,
                              );
                              if (isTestEnv) {
                                setAttempted(false);
                                setRows(liveRowsRef.current);
                                return;
                              }
                              if (attempted) setAttempted(false);
                              if (rowsTimerRef.current) clearTimeout(rowsTimerRef.current);
                              rowsTimerRef.current = setTimeout(() => {
                                rowsTimerRef.current = null;
                                setRows(liveRowsRef.current);
                              }, 450);
                            }}
                            onBlur={flushPendingNumericEdits}
                            keyboardType="decimal-pad"
                          />
                        </View>
                      </View>

                      {isInvestmentAccount(account) || row.units !== '' ? (
                        <TextField
                          label="Units"
                          placeholder="0.0000"
                          value={row.units}
                          onChangeText={(text) => {
                            const clean = text.replace(/[^\d.]/g, '');
                            liveRowsRef.current = liveRowsRef.current.map((item) =>
                              item.key === row.key ? { ...item, units: clean } : item,
                            );
                            if (isTestEnv) {
                              setRows(liveRowsRef.current);
                              return;
                            }
                            if (rowsTimerRef.current) clearTimeout(rowsTimerRef.current);
                            rowsTimerRef.current = setTimeout(() => {
                              rowsTimerRef.current = null;
                              setRows(liveRowsRef.current);
                            }, 450);
                          }}
                          onBlur={flushPendingNumericEdits}
                          keyboardType="decimal-pad"
                          icon="layers-outline"
                        />
                      ) : null}
                      </Card>
                    </Animated.View>
                  );
                })}

                <View style={styles.splitActions}>
                  <Button
                    label="Add posting"
                    variant="outline"
                    size="sm"
                    icon="add-circle-outline"
                    onPress={() => commitRowsNow([...liveRowsRef.current, newRow()])}
                    style={{ flex: 1, minWidth: 130 }}
                  />
                  {balanceRemainderInfo ? (
                    <Button
                      label={`Balance (${formatPaise(balanceRemainderInfo.paise, { currency, locale, bare: true })})`}
                      variant="tonal"
                      size="sm"
                      icon="checkmark-done-outline"
                      onPress={applyBalanceRemainder}
                    />
                  ) : null}
                </View>
              </Animated.View>
            )}

            <Card padding={space.lg} style={styles.sectionCard}>
              <View style={styles.dateBlock}>
                <Text variant="eyebrow" tone="muted">
                  DATE
                </Text>
                <ChipRow fadeColor={colors.card} contentContainerStyle={styles.chipRow}>
                  <Chip
                    label="Today"
                    compact
                    selected={date === todayIso()}
                    onPress={() => setDate(todayIso())}
                  />
                  <Chip
                    label="Yesterday"
                    compact
                    selected={date === yesterdayIso()}
                    onPress={() => setDate(yesterdayIso())}
                  />
                  <Chip
                    label={formatDisplayDate(date, locale)}
                    icon="calendar-outline"
                    compact
                    selected={date !== todayIso() && date !== yesterdayIso()}
                    onPress={openDatePicker}
                  />
                </ChipRow>
              </View>

              <TextField
                label="Note (optional)"
                placeholder="Coffee, groceries, rent…"
                value={description}
                onChangeText={setDescription}
                selectTextOnFocus={mode === 'edit'}
                icon="create-outline"
                returnKeyType="done"
              />

              <ChipRow fadeColor={colors.card} contentContainerStyle={styles.chipRow}>
                <Chip
                  label={tagList.length > 0 ? `Tags (${tagList.length})` : '+ Tags'}
                  icon="pricetags-outline"
                  compact
                  selected={showTags || tagList.length > 0}
                  onPress={() => setShowTags((v) => !v)}
                />
                {tab === 'simple' ? (
                  <Chip
                    label={showJournal ? 'Hide journal' : 'Journal preview'}
                    icon="book-outline"
                    compact
                    selected={showJournal}
                    onPress={() => setShowJournal((v) => !v)}
                  />
                ) : null}
              </ChipRow>

              {showTags || tagList.length > 0 ? (
                <View style={styles.tagSection}>
                  <TextField
                    label="Tags"
                    placeholder="Add a tag (e.g. rent, travel)"
                    value={tagDraft}
                    onChangeText={(text) => {
                      if (text.includes(',')) {
                        commitDraftTag(text);
                      } else {
                        setTagDraft(text);
                      }
                    }}
                    onSubmitEditing={() => commitDraftTag(tagDraft)}
                    returnKeyType="done"
                    icon="pricetags-outline"
                    trailing={
                      tagDraft.trim() ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Add tag"
                          onPress={() => commitDraftTag(tagDraft)}
                          hitSlop={8}
                        >
                          <Ionicons name="add-circle" size={22} color={colors.primaryStrong} />
                        </Pressable>
                      ) : null
                    }
                  />

                  {tagList.length > 0 ? (
                    <View style={styles.tagWrap}>
                      {tagList.map((tag) => (
                        <Chip
                          key={tag}
                          label={tag}
                          icon="close"
                          compact
                          selected
                          onPress={() => setTagList((list) => list.filter((t) => t !== tag))}
                        />
                      ))}
                    </View>
                  ) : null}

                  {suggestedTags.length > 0 ? (
                    <ChipRow fadeColor={colors.card} contentContainerStyle={styles.chipRow}>
                      {suggestedTags.map((tag) => (
                        <Chip
                          key={`sug-${tag}`}
                          label={`+ ${tag}`}
                          compact
                          onPress={() => setTagList((list) => (list.includes(tag) ? list : [...list, tag]))}
                        />
                      ))}
                    </ChipRow>
                  ) : null}
                </View>
              ) : null}
            </Card>

            <TransactionAttachmentsSection
              mode={mode}
              transactionId={transactionId}
              pendingFiles={pendingFiles}
              onAddPendingFiles={(files: MobilePickedFile[]) => {
                setPendingFiles((prev) => [
                  ...prev,
                  ...files.map((file, idx) => ({
                    localId: `pending-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
                    file,
                  })),
                ]);
              }}
              onRemovePendingFile={(localId: string) => {
                setPendingFiles((prev) => prev.filter((item) => item.localId !== localId));
              }}
              pendingLinkedIds={pendingLinkedIds}
              onTogglePendingLinkedId={(attId: string) => {
                setPendingLinkedIds((prev) =>
                  prev.includes(attId) ? prev.filter((id) => id !== attId) : [...prev, attId],
                );
              }}
              onUploadingChange={setAttachmentUploading}
            />

            {tab === 'advanced' || showJournal ? (
              <Card padding={0} variant="outline" style={{ overflow: 'hidden' }}>
                <JournalView
                  journal={journal}
                  nameOf={nameOf}
                  currency={currency}
                  locale={locale}
                  emptyLabel="Enter an amount and accounts to preview the double-entry journal"
                />
              </Card>
            ) : null}

          </>
        )}
      </ScrollView>
        </KeyboardScrollProvider>
      </View>

      <View
        style={[
          styles.footerWrap,
          {
            borderTopColor: colors.border,
            backgroundColor: colors.surface,
            paddingBottom: Math.max(insets.bottom, space.sm),
          },
        ]}
      >
        {errorText ? (
          <View style={styles.footerErrorRow}>
            <Ionicons name="alert-circle" size={16} color={colors.expense} />
            <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite" style={styles.flex}>
              {errorText}
            </Text>
          </View>
        ) : null}
        <View style={styles.footerButtons}>
        {mode === 'create' ? (
          <Button
            label="Save & another"
            variant="outline"
            size="md"
            disabled={controlsBusy || loading}
            onPress={() => void save(true)}
          />
        ) : loaded.data?.status === 'DRAFT' && transactionId ? (
          <>
            <Button
              label={saveStatus ?? (attachmentUploading ? 'Uploading receipt…' : 'Save draft')}
              variant="outline"
              size="md"
              loading={controlsBusy && !approveTransaction.isPending}
              disabled={controlsBusy || loading || editBlocked || approveTransaction.isPending}
              onPress={() => void save(false, false)}
            />
            <Button
              label={approveTransaction.isPending ? 'Posting…' : saveStatus ?? (attachmentUploading ? 'Uploading receipt…' : 'Save & post')}
              size="md"
              icon="checkmark-done-outline"
              loading={approveTransaction.isPending || controlsBusy}
              disabled={controlsBusy || loading || editBlocked || approveTransaction.isPending}
              onPress={() => void save(false, true)}
              style={styles.flex}
            />
          </>
        ) : null}
        {!(mode === 'edit' && loaded.data?.status === 'DRAFT' && transactionId) ? (
          <Button
            label={
              saveStatus ??
              (attachmentUploading
                ? 'Uploading receipt…'
                : mode === 'edit'
                  ? 'Save changes'
                  : 'Record entry')
            }
            size="md"
            icon="checkmark"
            loading={controlsBusy}
            disabled={controlsBusy || loading || editBlocked}
            onPress={() => void save(false)}
            style={styles.flex}
          />
        ) : null}
        </View>
      </View>

      <AccountPickerSheet
        visible={picker !== null}
        accounts={accounts}
        title={
          picker?.target === 'from'
            ? simpleFromMeta.pickerTitle
            : picker?.target === 'to'
              ? simpleToMeta.pickerTitle
              : 'Posting account'
        }
        defaultFilter={
          picker?.target === 'from'
            ? simpleFromMeta.defaultFilter
            : picker?.target === 'to'
              ? simpleToMeta.defaultFilter
              : 'ALL'
        }
        selectedId={
          picker?.target === 'from'
            ? fromId
            : picker?.target === 'to'
              ? toId
              : picker?.target?.startsWith('row:')
                ? rows.find((r) => r.key === picker.target.slice(4))?.accountId ?? null
                : null
        }
        types={
          picker?.target === 'from'
            ? simpleFromMeta.types
            : picker?.target === 'to'
              ? simpleToMeta.types
              : undefined
        }
        preferredFilter={
          picker?.target === 'from' && intent === 'EXPENSE'
            ? isExpensePaymentAccount
            : picker?.target === 'to' && intent === 'INCOME'
              ? isIncomeDepositAccount
              : undefined
        }
        preferredLabel="Bank & cash"
        excludeIds={pickerExcludeIds}
        recentIds={pickerRecentIds}
        onClose={closePicker}
        onPick={handlePickAccount}
        onCreate={handleCreateAccount}
      />

      <CalendarSheet
        visible={dateOpen}
        value={date}
        title="Entry date"
        onSelect={(nextIso) => setDate(nextIso)}
        onClose={() => setDateOpen(false)}
      />

      <Sheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Entry history"
        description="Audit trail of every edit made to this transaction"
      >
        {historyQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : historyQuery.isError ? (
          <ErrorState
            title="Could not load history"
            message="Try again in a moment."
            onRetry={() => void historyQuery.refetch()}
          />
        ) : (historyQuery.data ?? []).length === 0 ? (
          <Text variant="body" tone="muted">
            No history recorded yet.
          </Text>
        ) : (
          <View style={{ gap: space.md }}>
            {(historyQuery.data ?? []).map((entry) => {
              const changes = formatHistoryChanges(entry, accountNames, { currency, locale });
              const actor = historyActorLabel(entry);
              const actionText = historyActionLabel(entry.action);
              return (
                <Card key={entry.id} padding={space.md} style={{ gap: space.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <Ionicons name="time-outline" size={16} color={colors.primaryStrong} />
                      <Text variant="label" weight="600">
                        {actionText}
                      </Text>
                    </View>
                    {actor ? (
                      <Text variant="caption" tone="muted">
                        {actor}
                      </Text>
                    ) : null}
                  </View>
                  <Text variant="caption" tone="muted">
                    {new Date(entry.createdAt).toLocaleString(locale)}
                  </Text>
                  {changes.length > 0 ? (
                    <View
                      style={{
                        gap: space.sm,
                        paddingTop: space.xs,
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      }}
                    >
                      {changes.map((change) => (
                        <View key={change.field} style={{ gap: 2 }}>
                          <Text variant="eyebrow" tone="muted">
                            {change.field.toUpperCase()}
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.xs }}>
                            <View
                              style={{
                                borderRadius: radius.sm,
                                backgroundColor: alpha(colors.expense, 0.1),
                                paddingHorizontal: space.xs + 2,
                                paddingVertical: 2,
                                maxWidth: '100%',
                              }}
                            >
                              <Text variant="caption" color={colors.expense}>
                                {change.before}
                              </Text>
                            </View>
                            <Ionicons name="arrow-forward" size={12} color={colors.mutedForeground} style={{ marginTop: 3 }} />
                            <View
                              style={{
                                borderRadius: radius.sm,
                                backgroundColor: alpha(colors.income, 0.12),
                                paddingHorizontal: space.xs + 2,
                                paddingVertical: 2,
                                maxWidth: '100%',
                              }}
                            >
                              <Text variant="caption" color={colors.income}>
                                {change.after}
                              </Text>
                            </View>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text variant="caption" tone="muted">
                      {actionText === 'Created' ? 'Initial entry recorded.' : 'No field-level diff recorded.'}
                    </Text>
                  )}
                </Card>
              );
            })}
          </View>
        )}
      </Sheet>

      <Dialog
        visible={largeConfirmAmount !== null}
        title="Confirm large amount"
        message={
          largeConfirmAmount
            ? `This entry moves ${formatPaise(BigInt(largeConfirmAmount), { currency, locale })} (₹10 lakh or more). Record it exactly as entered?`
            : ''
        }
        icon="alert-circle-outline"
        iconColor={colors.warning}
        onClose={() => setLargeConfirmAmount(null)}
        actions={[
          { label: 'Check the amount', onPress: () => setLargeConfirmAmount(null), variant: 'outline' },
          {
            label: 'Record it',
            onPress: () => {
              const pending = pendingSaveRef.current;
              setLargeConfirmAmount(null);
              void save(pending?.repeat ?? false, pending?.approveAfterSave ?? false, {
                confirmLargeAmount: true,
                overdraftConfirmed: pending?.overdraftConfirmed ?? false,
                idempotencyKey: pending?.idempotencyKey,
              });
            },
          },
        ]}
      />

      <Sheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Entry actions"
      >
        <View style={{ gap: space.sm }}>
          <Card padding={0}>
            <ListItem
              title="Duplicate entry"
              subtitle="Start a new entry with these same details"
              icon="copy-outline"
              iconTone={colors.primary}
              divider
              onPress={() => {
                setMoreOpen(false);
                if (transactionId) router.replace(`/add-transaction?duplicateId=${transactionId}`);
              }}
            />
            <ListItem
              title="Edit history"
              subtitle="See every change made to this entry"
              icon="time-outline"
              iconTone={colors.mutedForeground}
              onPress={() => {
                setMoreOpen(false);
                setHistoryOpen(true);
              }}
            />
          </Card>
          <View
            style={{
              height: StyleSheet.hairlineWidth,
              backgroundColor: colors.border,
              marginVertical: space.xs,
            }}
          />
          <Card padding={0}>
            <ListItem
              title="Delete entry"
              subtitle="Moves to Trash so you can undo later"
              icon="trash-outline"
              iconTone={colors.expense}
              titleStyle={{ color: colors.expense }}
              onPress={() => {
                setMoreOpen(false);
                setDeleteOpen(true);
              }}
            />
          </Card>
        </View>
      </Sheet>

      <Dialog
        visible={overdraftWarning !== null}
        title="Account will go below zero"
        message={overdraftWarning ?? ''}
        icon="alert-circle-outline"
        iconColor={colors.warning}
        onClose={() => setOverdraftWarning(null)}
        actions={[
          { label: 'Go back', onPress: () => setOverdraftWarning(null), variant: 'outline' },
          {
            label: 'Record anyway',
            onPress: () => {
              const pending = pendingSaveRef.current;
              setOverdraftWarning(null);
              void save(pending?.repeat ?? false, pending?.approveAfterSave ?? false, {
                confirmLargeAmount: pending?.confirmLargeAmount ?? false,
                overdraftConfirmed: true,
                idempotencyKey: pending?.idempotencyKey,
              });
            },
          },
        ]}
      />

      <Dialog
        visible={deleteOpen}
        title="Delete this transaction?"
        message="The whole journal is moved to trash and account balances are restored."
        icon="trash-outline"
        iconColor={colors.expense}
        onClose={() => setDeleteOpen(false)}
        actions={[
          { label: 'Keep it', onPress: () => setDeleteOpen(false), variant: 'outline' },
          { label: 'Delete', onPress: () => void remove(), variant: 'danger', loading: deleteTransaction.isPending },
        ]}
      />
    </KeyboardAvoidingView>
  );
}

const AccountTrigger = React.memo(function AccountTrigger({
  eyebrow,
  account,
  placeholder,
  icon,
  accent,
  error,
  onPress,
}: {
  eyebrow: string;
  account?: Account;
  placeholder: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  error?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.accountCol}>
      <Text variant="eyebrow" tone="muted" numberOfLines={1}>
        {eyebrow}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${eyebrow}: ${account ? account.name : placeholder}${error ? ', required' : ''}`}
        android_ripple={{ color: colors.borderStrong }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.surfaceStrong,
            borderColor: error ? colors.expense : alpha(colors.foreground, account ? 0.14 : 0.08),
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <View style={[styles.triggerIcon, { backgroundColor: account ? `${accent}1F` : colors.card }]}>
          <Ionicons name={account ? iconForAccount(account) : icon} size={18} color={account ? accent : colors.mutedForeground} />
        </View>
        <View style={styles.flex}>
          <Text
            variant="title"
            numberOfLines={2}
            color={account ? colors.foreground : colors.mutedForeground}
          >
            {account ? account.name : placeholder}
          </Text>
          {account ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {account.subType ?? TYPE_LABEL[account.type] ?? account.type}
            </Text>
          ) : null}
        </View>
        {account ? <Money value={minor(account.balance)} size="caption" compact tone="muted" /> : null}
        <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />
      </Pressable>
      {error ? (
        <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
          Required. Tap to pick or create a ledger.
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md, paddingBottom: space.xl },
  sectionCard: { gap: space.md },
  fields: { gap: space.sm },
  flex: { flex: 1, minWidth: 0 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingRight: space.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  transferStack: { gap: space.sm },
  swapRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginVertical: space.xxs },
  swapLine: { flex: 1, height: StyleSheet.hairlineWidth },
  swapPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  accountCol: { gap: 6 },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 56,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  triggerIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.xs },
  balancePill: {
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  lineCard: { gap: space.sm },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  lineAccountBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  cells: { flexDirection: 'row', gap: space.sm },
  splitActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  dateBlock: { gap: 6 },
  tagSection: { gap: space.sm },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  footerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    gap: space.xs + 2,
  },
  footerErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
});
