import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  CalendarSheet,
  Card,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  InfoButton,
  ListItem,
  Money,
  MultiSelectField,
  Screen,
  SegmentedControl,
  SectionHeader,
  SelectField,
  Sheet,
  SkeletonList,
  SparkPulse,
  Text,
  TextField,
  effectiveFontScale,
  toLocalIsoDate,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import { AccountPickerSheet } from '../../src/components/AccountPickerSheet';
import { ReceiptPreviewModal } from '../../src/components/ReceiptPreviewModal';
import {
  useAddAccount,
  useGetAccounts,
  useUploadAttachment,
  type MobilePickedFile,
} from '../../src/hooks/useQueries';
import {
  type SplitEntryType,
  type SplitExpense,
  type SplitExpenseAttachment,
  type SplitGroupDetail,
  type SplitPostingMode,
  useAddSplitExpense,
  useAddSplitMember,
  useAddSplitSettlement,
  useApplyCrossNetSettlement,
  useAttachExpenseReceipts,
  useDeleteSplitExpense,
  useDeleteSplitGroup,
  usePostAdjustmentToBooks,
  usePostSplitSettlement,
  usePostSplitShare,
  useRemoveExpenseReceipt,
  useRemoveSplitMember,
  useRespondToExpense,
  useSetMemberAccount,
  useSplitGroup,
  useUpdateSplitGroup,
  useUpdateSplitMember,
} from '../../src/hooks/useSplits';
import {
  captureReceiptPhoto,
  consumePendingReceiptPhoto,
  downloadAttachmentToCache,
  formatFileBytes,
  isImageAttachment,
  pickReceiptFiles,
  shareOrOpenAttachment,
} from '../../src/lib/attachments';
import { currencySymbol, formatPaise, majorToMinor, minor, minorToDecimal } from '../../src/lib/money';
import { errorMessage, notify } from '../../src/lib/notify';
import { useAuth } from '../../src/context/AuthContext';

type PickerTarget =
  | null
  | { kind: 'expenseAccount' }
  | { kind: 'categoryAccount' }
  | { kind: 'postShareBank' }
  | { kind: 'postShareCategory' }
  | { kind: 'postShareCounter' }
  | { kind: 'postSettlement'; settlement: SplitGroupDetail['settlements'][number] }
  | { kind: 'memberAccount'; memberId: string; memberName: string }
  | { kind: 'newMemberAccount' }
  | { kind: 'settleAccount' };

interface SettleTarget {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  amountPaise: string;
}

type GroupViewTab = 'ENTRIES' | 'SETTLE' | 'BALANCES' | 'PEOPLE';
type EntryFilterTab = 'ALL' | 'ACTION' | 'POSTED';

export default function SplitGroupScreen() {
  const { id, add } = useLocalSearchParams<{ id: string; add?: string }>();
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const attachmentsBlocked = isLocalMode && Platform.OS === 'web';
  const { colors, locale, currency, screenWidth, textScale } = useTheme();
  const compact = screenWidth < 360 || effectiveFontScale(textScale) >= 1.5;
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();

  const group = useSplitGroup(id ?? null);
  const accountsQuery = useGetAccounts();
  const addAccount = useAddAccount();
  const deleteGroup = useDeleteSplitGroup();
  const updateGroup = useUpdateSplitGroup();
  const updateMember = useUpdateSplitMember();
  const addExpense = useAddSplitExpense();
  const deleteExpense = useDeleteSplitExpense();
  const uploadAttachment = useUploadAttachment();
  const attachReceipts = useAttachExpenseReceipts();
  const removeReceipt = useRemoveExpenseReceipt();
  const postShare = usePostSplitShare();
  const postSettlement = usePostSplitSettlement();
  const applyCrossNet = useApplyCrossNetSettlement();
  const postAdjustment = usePostAdjustmentToBooks();
  const respondToExpense = useRespondToExpense();
  const settle = useAddSplitSettlement();
  const addMember = useAddSplitMember();
  const removeMember = useRemoveSplitMember();
  const setMemberAccount = useSetMemberAccount();

  const [expenseSheet, setExpenseSheet] = useState(false);
  const autoOpenedRef = useRef(false);
  const [groupTab, setGroupTab] = useState<GroupViewTab>('ENTRIES');
  const [entryFilter, setEntryFilter] = useState<EntryFilterTab>('ALL');
  const [memberSheet, setMemberSheet] = useState(false);
  const [dateTarget, setDateTarget] = useState<null | 'expense' | 'postShare'>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<SplitExpense | null>(null);
  const [postShareTarget, setPostShareTarget] = useState<SplitExpense | null>(null);
  const [postShareDesc, setPostShareDesc] = useState('');
  const [postShareDate, setPostShareDate] = useState(() => toLocalIsoDate(new Date()));
  const [postShareCategoryId, setPostShareCategoryId] = useState<number | null>(null);
  const [postShareAccountId, setPostShareAccountId] = useState<number | null>(null);
  const [postShareCounterId, setPostShareCounterId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const [entryType, setEntryType] = useState<SplitEntryType>('EXPENSE');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseErrors, setExpenseErrors] = useState<{
    description?: string;
    amount?: string;
    form?: string;
  }>({});
  const [date, setDate] = useState(() => toLocalIsoDate(new Date()));
  const [paidById, setPaidById] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState<'EQUAL' | 'CUSTOM'>('EQUAL');
  const [included, setIncluded] = useState<string[]>([]);
  const [customShares, setCustomShares] = useState<Record<string, string>>({});
  const [accountId, setAccountId] = useState<number | null>(null);
  const [categoryAccountId, setCategoryAccountId] = useState<number | null>(null);
  const [postToMyBooks, setPostToMyBooks] = useState(true);
  const [pendingReceipts, setPendingReceipts] = useState<MobilePickedFile[]>([]);
  const [receiptsSheetExpenseId, setReceiptsSheetExpenseId] = useState<string | null>(null);
  const [previewReceiptImage, setPreviewReceiptImage] = useState<{ uri: string; title: string; attachment: SplitExpenseAttachment } | null>(null);
  const [openingReceiptId, setOpeningReceiptId] = useState<string | null>(null);

  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberErrors, setMemberErrors] = useState<{ name?: string; email?: string }>({});
  const [memberAccountMode, setMemberAccountMode] = useState<'new' | 'existing' | 'none'>('new');
  const [memberAccountId, setMemberAccountId] = useState<number | null>(null);
  const [groupSettingsSheet, setGroupSettingsSheet] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupEmoji, setEditGroupEmoji] = useState('');
  const [editGroupMode, setEditGroupMode] = useState<SplitPostingMode>('DRAFT');
  const [editGroupCrossNet, setEditGroupCrossNet] = useState(false);
  const [editMemberTarget, setEditMemberTarget] = useState<{
    id: string;
    name: string;
    email: string | null;
  } | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberEmail, setEditMemberEmail] = useState('');
  const [shareExisting, setShareExisting] = useState(false);
  const [selectedShareExpenseIds, setSelectedShareExpenseIds] = useState<string[]>([]);
  const [toRemove, setToRemove] = useState<{ id: string; name: string } | null>(null);
  const [settleTarget, setSettleTarget] = useState<SettleTarget | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settleMode, setSettleMode] = useState<'LEDGER' | 'MARK'>('MARK');
  const [settleAccountId, setSettleAccountId] = useState<number | null>(null);

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const paymentAccounts = useMemo(() => {
    const usable = accounts.filter((account) => account.type === 'ASSET' || account.type === 'LIABILITY');
    return [...usable.filter((account) => account.type === 'ASSET'), ...usable.filter((account) => account.type === 'LIABILITY')];
  }, [accounts]);
  const expenseAccounts = useMemo(
    () => accounts.filter((account) => account.type === 'EXPENSE'),
    [accounts],
  );
  const accountsByType = useMemo(
    () => ({
      EXPENSE: accounts.filter((a) => a.type === 'EXPENSE'),
      ASSET: accounts.filter((a) => a.type === 'ASSET'),
      LIABILITY: accounts.filter((a) => a.type === 'LIABILITY'),
      INCOME: accounts.filter((a) => a.type === 'INCOME'),
    }),
    [accounts],
  );
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const activeMembers = useMemo(
    () => (group.data?.members ?? []).filter((member) => member.status !== 'DECLINED'),
    [group.data],
  );
  const me = useMemo(
    () =>
      (group.data?.myMemberId
        ? activeMembers.find((member) => member.id === group.data?.myMemberId)
        : undefined) ?? activeMembers.find((member) => member.isMe),
    [activeMembers, group.data?.myMemberId],
  );

  useEffect(() => {
    if (add !== '1' || autoOpenedRef.current || !group.data) return;
    autoOpenedRef.current = true;
    resetExpenseForm();
    setExpenseSheet(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add, group.data]);
  const isOwner = group.data?.isOwner ?? false;
  const memberNameById = (memberId: string) =>
    (group.data?.members ?? []).find((member) => member.id === memberId)?.name ?? 'Someone';

  const totalPaise = Number(majorToMinor(amount || '0', currency));
  const payerId = paidById ?? me?.id ?? activeMembers[0]?.id ?? '';
  const equalMemberIds = useMemo(
    () => included.filter((mid) => activeMembers.some((m) => m.id === mid)),
    [included, activeMembers],
  );
  const customAllocated = useMemo(
    () =>
      activeMembers.reduce((sum, m) => sum + Number(majorToMinor(customShares[m.id] || '0', currency)), 0),
    [activeMembers, customShares, currency],
  );
  const customLeftover = totalPaise - customAllocated;

  function resetExpenseForm(nextType: SplitEntryType = 'EXPENSE') {
    setEntryType(nextType);
    setDescription('');
    setAmount('');
    setDate(toLocalIsoDate(new Date()));
    setPaidById(me?.id ?? activeMembers[0]?.id ?? null);
    setSplitMode('EQUAL');
    setIncluded(activeMembers.map((member) => member.id));
    setCustomShares({});
    setAccountId(paymentAccounts[0]?.id ?? null);
    setCategoryAccountId(accountsByType[nextType][0]?.id ?? null);
    setPostToMyBooks(true);
    setPendingReceipts([]);
  }

  function openPostShareSheet(exp: SplitExpense) {
    const iAmPayer = exp.paidById === me?.id;
    const expType: SplitEntryType = exp.entryType ?? 'EXPENSE';
    const matchingList = accountsByType[expType] ?? expenseAccounts;
    const payerMember = (group.data?.members ?? []).find((m) => m.id === exp.paidById);
    const matchingCat =
      (exp.categoryAccountId && accounts.find((a) => a.id === exp.categoryAccountId)?.id) ||
      (exp.category &&
        matchingList.find((a) => a.name.trim().toLowerCase() === exp.category!.trim().toLowerCase())?.id) ||
      null;
    const matchingBank =
      (exp.accountId && paymentAccounts.find((a) => a.id === exp.accountId)?.id) ||
      (group.data?.myPostAccountId && paymentAccounts.find((a) => a.id === group.data?.myPostAccountId)?.id) ||
      paymentAccounts[0]?.id ||
      null;
    const existingCounter =
      payerMember?.myCounterAccountId ?? (isOwner ? payerMember?.accountId ?? null : null);

    setPostShareDesc(exp.description);
    setPostShareDate(String(exp.date).slice(0, 10));
    setPostShareCategoryId(matchingCat);
    setPostShareAccountId(iAmPayer ? matchingBank : null);
    setPostShareCounterId(!iAmPayer ? existingCounter : null);
    setPostShareTarget(exp);
  }

  async function submitExpense() {
    if (!group.data) return;
    const trimmed = description.trim();
    const nextErrors: { description?: string; amount?: string; form?: string } = {};
    if (!trimmed) {
      nextErrors.description = 'Enter a description for this entry.';
    }
    if (totalPaise <= 0) {
      nextErrors.amount = 'Enter an amount above zero.';
    }
    if (nextErrors.description || nextErrors.amount) {
      setExpenseErrors(nextErrors);
      notify(nextErrors.description ?? nextErrors.amount ?? 'Fix the highlighted fields');
      return;
    }

    const postingMode = group.data.postingMode ?? 'DRAFT';
    const willPostMine = postingMode === 'DRAFT' && payerId === me?.id && postToMyBooks;
    if (payerId === me?.id && (postingMode === 'AUTO' || willPostMine) && !accountId) {
      const msg =
        entryType === 'INCOME'
          ? 'Pick the account that received the income.'
          : 'Pick the account you paid from.';
      setExpenseErrors({ form: msg });
      notify(msg);
      return;
    }

    if (splitMode === 'EQUAL' && equalMemberIds.length === 0) {
      const msg = 'Pick at least one person to share with.';
      setExpenseErrors({ form: msg });
      notify(msg);
      return;
    }
    const shareList = activeMembers
      .map((m) => ({ memberId: m.id, amountPaise: majorToMinor(customShares[m.id] || '0', currency).toString() }))
      .filter((s) => Number(s.amountPaise) > 0);
    if (splitMode === 'CUSTOM' && (shareList.length === 0 || customLeftover !== 0)) {
      const msg = customLeftover > 0 ? 'Assign the full amount across shares.' : 'Custom shares exceed the total.';
      setExpenseErrors({ form: msg });
      notify(msg);
      return;
    }
    setExpenseErrors({});

    setBusy(true);
    try {
      let attachmentIds: string[] | undefined;
      if (pendingReceipts.length > 0) {
        attachmentIds = [];
        for (const file of pendingReceipts) {
          const uploaded = await uploadAttachment.mutateAsync({ file });
          attachmentIds.push(uploaded.id);
        }
      }
      await addExpense.mutateAsync({
        groupId: group.data.id,
        entryType,
        description: trimmed,
        amountPaise: String(totalPaise),
        paidById: payerId,
        date,
        accountId: payerId === me?.id ? accountId : null,
        categoryAccountId,
        ...(postingMode === 'DRAFT' && payerId === me?.id ? { postMine: willPostMine } : {}),
        ...(attachmentIds?.length ? { attachmentIds } : {}),
        ...(splitMode === 'EQUAL' ? { memberIds: equalMemberIds } : { shares: shareList }),
      });
      setPendingReceipts([]);
      setExpenseSheet(false);
      snackbar.show({
        message: willPostMine ? `${trimmed} added and recorded in your books` : `${trimmed} added`,
        tone: 'income',
      });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add that expense'));
    } finally {
      setBusy(false);
    }
  }

  async function submitMember() {
    if (!group.data) return;
    const trimmed = memberName.trim();
    if (!trimmed) {
      setMemberErrors({ name: 'Enter a name' });
      return;
    }
    const emailTrimmed = isLocalMode ? '' : memberEmail.trim();
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setMemberErrors({ email: 'Enter a valid email address' });
      return;
    }
    setMemberErrors({});
    setBusy(true);
    try {
      await addMember.mutateAsync({
        groupId: group.data.id,
        name: trimmed,
        email: emailTrimmed || null,
        accountId: memberAccountMode === 'existing' ? memberAccountId : null,
        createAccount: memberAccountMode === 'new',
      });
      setMemberSheet(false);
      setMemberName('');
      setMemberEmail('');
      setMemberAccountMode('new');
      setMemberAccountId(null);
      snackbar.show({ message: 'Person added', tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add that person'));
    } finally {
      setBusy(false);
    }
  }

  async function recordSettlement(transfer: SettleTarget) {
    if (!group.data) return;
    const amountPaise = majorToMinor(settleAmount || '0', currency);
    if (Number(amountPaise) <= 0) {
      setSettleError('Enter an amount above zero');
      return;
    }
    const ledger = settleMode === 'LEDGER';
    const chosen = accounts.find((account) => account.id === settleAccountId) ?? null;
    if (ledger && !chosen) {
      setSettleError('Pick the account the payment went through');
      return;
    }
    setSettleError(null);
    try {
      await settle.mutateAsync({
        groupId: group.data.id,
        fromId: transfer.fromId,
        toId: transfer.toId,
        amountPaise: amountPaise.toString(),
        note: ledger ? 'Settle up' : 'Settle up · marked settled',
        post: ledger,
        accountId: ledger ? chosen?.id ?? null : null,
      });
      const iAmPayer = transfer.fromId === me?.id;
      snackbar.show({
        message: ledger && chosen
          ? `${minorToDecimal(amountPaise)} ${iAmPayer ? 'paid from' : 'received in'} ${chosen.name}`
          : `${minorToDecimal(amountPaise)} marked settled`,
        tone: 'income',
      });
      setSettleTarget(null);
    } catch (cause) {
      notify(errorMessage(cause, 'Could not record that payment'));
    }
  }

  function openGroupSettings() {
    if (!group.data) return;
    setEditGroupName(group.data.name);
    setEditGroupEmoji(group.data.emoji ?? '');
    setEditGroupMode(group.data.postingMode ?? 'DRAFT');
    setEditGroupCrossNet(Boolean(group.data.crossNetEnabled));
    setGroupSettingsSheet(true);
  }

  function openEditMember(member: { id: string; name: string; email: string | null }) {
    const initial = (group.data?.expenses ?? [])
      .filter((exp) => {
        const share = exp.shares.find((s) => s.memberId === member.id);
        return share && share.shareForBooks !== false;
      })
      .map((exp) => exp.id);
    setEditMemberTarget(member);
    setEditMemberName(member.name);
    setEditMemberEmail(member.email ?? '');
    setSelectedShareExpenseIds(initial);
    setShareExisting(initial.length > 0);
  }

  useEffect(() => {
    let active = true;
    void consumePendingReceiptPhoto().then(({ files, rejectedReason }) => {
      if (!active) return;
      if (rejectedReason) notify(rejectedReason);
      if (files.length > 0) {
        setPendingReceipts((prev) => [...prev, ...files].slice(0, 10));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function handlePickExpenseReceipts(targetExpenseId?: string, source: 'files' | 'camera' = 'files') {
    try {
      const { files, rejectedReason } =
        source === 'camera' ? await captureReceiptPhoto() : await pickReceiptFiles(true);
      if (rejectedReason) notify(rejectedReason);
      if (files.length === 0) return;

      if (targetExpenseId && group.data) {
        setBusy(true);
        try {
          const uploadedIds: string[] = [];
          for (const file of files.slice(0, 10)) {
            const uploaded = await uploadAttachment.mutateAsync({ file });
            uploadedIds.push(uploaded.id);
          }
          if (uploadedIds.length > 0) {
            await attachReceipts.mutateAsync({
              groupId: group.data.id,
              expenseId: targetExpenseId,
              attachmentIds: uploadedIds,
            });
            snackbar.show({ message: 'Receipt attached to shared expense', tone: 'income' });
          }
        } finally {
          setBusy(false);
        }
        return;
      }

      setPendingReceipts((prev) => [...prev, ...files].slice(0, 10));
    } catch (cause) {
      notify(errorMessage(cause, 'Could not pick receipt'));
    }
  }

  async function handleOpenSplitReceipt(att: SplitExpenseAttachment) {
    setOpeningReceiptId(att.id);
    try {
      if (isImageAttachment(att.mimeType, att.filename)) {
        const uri = await downloadAttachmentToCache(att);
        setPreviewReceiptImage({ uri, title: att.filename, attachment: att });
      } else {
        await shareOrOpenAttachment(att);
      }
    } catch (cause) {
      notify(errorMessage(cause, 'Could not open receipt'));
    } finally {
      setOpeningReceiptId(null);
    }
  }

  function openSettle(transfer: SettleTarget) {
    setSettleTarget(transfer);
    setSettleAmount(minorToDecimal(BigInt(transfer.amountPaise)));
    setSettleMode('MARK');
    setSettleAccountId((current) => current ?? paymentAccounts[0]?.id ?? null);
  }

  const title = group.data?.name ?? 'Split group';

  return (
    <Screen
      title={title}
      eyebrow={group.data ? `${group.data.members.length} people` : undefined}
      right={
        <>
          {isOwner && group.data ? (
            <IconButton icon="settings-outline" label="Group settings" onPress={openGroupSettings} />
          ) : null}
          <IconButton icon="person-add-outline" label="Add a person" onPress={() => setMemberSheet(true)} />
          <IconButton icon="add" label="Add an expense" variant="solid" onPress={() => {
            resetExpenseForm();
            setExpenseSheet(true);
          }} />
        </>
      }
      refreshing={group.isRefetching}
      onRefresh={() => void group.refetch()}
    >
      {group.error ? (
        <ErrorState message="That group did not load." onRetry={() => void group.refetch()} />
      ) : group.isLoading || !group.data ? (
        <SkeletonList rows={4} />
      ) : (() => {
        const myNet = me ? minor(me.netPaise) : 0n;
        const myTransfers = me
          ? group.data.transfers.filter((transfer) => transfer.fromId === me.id || transfer.toId === me.id)
          : group.data.transfers;
        const payableTransfers = me ? myTransfers.filter((t) => t.fromId === me.id) : [];
        const receivableTransfers = me ? myTransfers.filter((t) => t.toId === me.id) : myTransfers;
        const mySettlements = me
          ? group.data.settlements.filter((settlement) => settlement.fromId === me.id || settlement.toId === me.id)
          : group.data.settlements;

        const classifyEntry = (expense: SplitExpense) => {
          const inMyBooks = Boolean(expense.myShareTransactionId);
          const iAmPayer = expense.paidById === me?.id;
          const myShare = expense.shares.find((s) => s.memberId === me?.id);
          const myShareAmt = myShare ? Number(myShare.amountPaise) : 0;
          const needsApproval = expense.status === 'PENDING';
          const isRejected = expense.status === 'REJECTED';
          const canAddToBooks =
            !needsApproval &&
            !isRejected &&
            !inMyBooks &&
            expense.myShareSharedForBooks !== false &&
            (iAmPayer || myShareAmt > 0);
          return { inMyBooks, iAmPayer, myShareAmt, needsApproval, isRejected, canAddToBooks };
        };

        const actionEntries = group.data.expenses.filter((e) => {
          const c = classifyEntry(e);
          return c.needsApproval || c.canAddToBooks;
        });
        const postedEntries = group.data.expenses.filter((e) => classifyEntry(e).inMyBooks);
        const visibleEntries =
          entryFilter === 'ACTION'
            ? actionEntries
            : entryFilter === 'POSTED'
              ? postedEntries
              : group.data.expenses;

        const myTone = myNet > 0n ? colors.income : myNet < 0n ? colors.expense : colors.mutedForeground;

        return (
          <>
            {/* At-a-glance Summary Strip */}
            {compact ? (
              <View style={{ gap: space.sm }}>
                <Card
                  padding={space.md}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: space.sm,
                    borderColor: myNet !== 0n ? myTone : colors.border,
                  }}
                >
                  <View style={{ gap: 2 }}>
                    <Text variant="eyebrow" tone="muted">
                      YOUR POSITION
                    </Text>
                    <Text variant="caption" color={myTone}>
                      {myNet > 0n ? 'Owed to you' : myNet < 0n ? 'You owe' : 'All settled'}
                    </Text>
                  </View>
                  <Money value={myNet < 0n ? -myNet : myNet} size="h2" color={myTone} />
                </Card>

                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Pressable
                    onPress={() => setGroupTab('SETTLE')}
                    style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.8 : 1 }]}
                  >
                    <Card padding={space.md} style={{ flex: 1, gap: 2 }}>
                      <Text variant="eyebrow" tone="muted">
                        SETTLE UP
                      </Text>
                      <Text variant="title">{myTransfers.length}</Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {myTransfers.length === 0
                          ? 'Nothing pending'
                          : `${payableTransfers.length} pay · ${receivableTransfers.length} collect`}
                      </Text>
                    </Card>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setGroupTab('ENTRIES');
                      setEntryFilter(actionEntries.length > 0 ? 'ACTION' : 'ALL');
                    }}
                    style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.8 : 1 }]}
                  >
                    <Card
                      padding={space.md}
                      style={{
                        flex: 1,
                        gap: 2,
                        borderColor: actionEntries.length > 0 ? colors.primary : colors.border,
                      }}
                    >
                      <Text variant="eyebrow" tone="muted">
                        ACTIVITY SYNC
                      </Text>
                      <Text variant="title" color={actionEntries.length > 0 ? colors.primary : colors.foreground}>
                        {actionEntries.length}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {actionEntries.length === 0 ? 'Up to date' : 'Need action'}
                      </Text>
                    </Card>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Card
                  padding={space.md}
                  style={{ flex: 1, minWidth: 0, gap: 2, borderColor: myNet !== 0n ? myTone : colors.border }}
                >
                  <Text variant="eyebrow" tone="muted">
                    YOUR POSITION
                  </Text>
                  <Money value={myNet < 0n ? -myNet : myNet} size="title" color={myTone} />
                  <Text variant="caption" color={myTone} numberOfLines={2}>
                    {myNet > 0n ? 'Owed to you' : myNet < 0n ? 'You owe' : 'All settled'}
                  </Text>
                </Card>

                <Pressable
                  onPress={() => setGroupTab('SETTLE')}
                  style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.8 : 1 }]}
                >
                  <Card padding={space.md} style={{ flex: 1, gap: 2 }}>
                    <Text variant="eyebrow" tone="muted">
                      SETTLE UP
                    </Text>
                    <Text variant="title">{myTransfers.length}</Text>
                    <Text variant="caption" tone="muted" numberOfLines={2}>
                      {myTransfers.length === 0
                        ? 'Nothing pending'
                        : `${payableTransfers.length} pay · ${receivableTransfers.length} collect`}
                    </Text>
                  </Card>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setGroupTab('ENTRIES');
                    setEntryFilter(actionEntries.length > 0 ? 'ACTION' : 'ALL');
                  }}
                  style={({ pressed }) => [{ flex: 1, minWidth: 0, opacity: pressed ? 0.8 : 1 }]}
                >
                  <Card
                    padding={space.md}
                    style={{
                      flex: 1,
                      gap: 2,
                      borderColor: actionEntries.length > 0 ? colors.primary : colors.border,
                    }}
                  >
                    <Text variant="eyebrow" tone="muted">
                      ACTIVITY SYNC
                    </Text>
                    <Text variant="title" color={actionEntries.length > 0 ? colors.primary : colors.foreground}>
                      {actionEntries.length}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={2}>
                      {actionEntries.length === 0 ? 'Up to date' : 'Need action'}
                    </Text>
                  </Card>
                </Pressable>
              </View>
            )}

            {/* Primary Actions */}
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Button
                  label="Add shared entry"
                  icon="add-circle-outline"
                  size={compact ? 'sm' : 'md'}
                  fullWidth
                  onPress={() => {
                    resetExpenseForm();
                    setExpenseSheet(true);
                  }}
                />
              </View>
              <Button
                label="Add person"
                icon="person-add-outline"
                variant="outline"
                size={compact ? 'sm' : 'md'}
                onPress={() => setMemberSheet(true)}
              />
            </View>

            {/* Grouped Navigation */}
            <SegmentedControl<GroupViewTab>
              variant="tabs"
              value={groupTab}
              onChange={setGroupTab}
              dense
              accessibilityLabel="Group sections"
              options={[
                { value: 'ENTRIES', label: 'Entries', count: group.data.expenses.length },
                { value: 'SETTLE', label: 'Settle', count: myTransfers.length },
                { value: 'BALANCES', label: 'Balances' },
                { value: 'PEOPLE', label: 'People', count: group.data.members.length },
              ]}
            />

            {/* TAB 1: ENTRIES */}
            {groupTab === 'ENTRIES' ? (
              <View style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  <Chip
                    label={`All (${group.data.expenses.length})`}
                    compact
                    selected={entryFilter === 'ALL'}
                    onPress={() => setEntryFilter('ALL')}
                  />
                  <Chip
                    label={`Needs action (${actionEntries.length})`}
                    compact
                    selected={entryFilter === 'ACTION'}
                    onPress={() => setEntryFilter('ACTION')}
                  />
                  <Chip
                    label={`In books (${postedEntries.length})`}
                    compact
                    selected={entryFilter === 'POSTED'}
                    onPress={() => setEntryFilter('POSTED')}
                  />
                </View>

                {visibleEntries.length === 0 ? (
                  <EmptyState
                    icon="receipt-outline"
                    title={
                      entryFilter === 'ACTION'
                        ? 'Nothing needs your action'
                        : entryFilter === 'POSTED'
                          ? 'No entries in your books yet'
                          : 'No shared entries yet'
                    }
                    body={
                      entryFilter === 'ALL'
                        ? 'Add a shared expense, asset, liability payment, or income and the balances update.'
                        : 'Switch filter above to view all shared entries.'
                    }
                    actionLabel={entryFilter === 'ALL' ? 'Add the first entry' : 'Show all entries'}
                    onAction={() => {
                      if (entryFilter === 'ALL') {
                        resetExpenseForm();
                        setExpenseSheet(true);
                      } else {
                        setEntryFilter('ALL');
                      }
                    }}
                  />
                ) : (
                  <Card padding={0}>
                    {visibleEntries.map((expense, index) => {
                      const { inMyBooks, iAmPayer, myShareAmt, needsApproval, isRejected, canAddToBooks } =
                        classifyEntry(expense);
                      const isIncome = expense.entryType === 'INCOME';
                      const typeTag =
                        expense.entryType && expense.entryType !== 'EXPENSE'
                          ? ` · ${expense.entryType.charAt(0) + expense.entryType.slice(1).toLowerCase()}`
                          : '';
                      const statusTag = needsApproval
                        ? ' · Approval needed'
                        : isRejected
                          ? ' · Rejected'
                          : inMyBooks
                            ? ' · In your books'
                            : canAddToBooks
                              ? ' · Tap to add to books'
                              : '';
                      return (
                        <ListItem
                          key={expense.id}
                          icon={
                            needsApproval
                              ? 'time-outline'
                              : inMyBooks
                                ? 'checkmark-circle-outline'
                                : canAddToBooks
                                  ? 'book-outline'
                                  : 'receipt-outline'
                          }
                          iconTone={
                            inMyBooks
                              ? colors.income
                              : needsApproval || canAddToBooks
                                ? colors.primary
                                : colors.mutedForeground
                          }
                          title={expense.description}
                          subtitle={`${iAmPayer ? 'You' : expense.paidByName} ${isIncome ? 'received' : 'paid'} · ${new Date(
                            expense.date,
                          ).toLocaleDateString(locale, {
                            day: 'numeric',
                            month: 'short',
                          })}${typeTag}${expense.category ? ` · ${expense.category}` : ''}${
                            (expense.attachments?.length ?? 0) > 0
                              ? ` · 📎 ${expense.attachments!.length}`
                              : ''
                          }${
                            !iAmPayer && myShareAmt > 0
                              ? isIncome
                                ? ` · Gets back ${symbol}${minorToDecimal(BigInt(myShareAmt), currency)}`
                                : ` · Your share ${symbol}${minorToDecimal(BigInt(myShareAmt), currency)}`
                              : ''
                          }${statusTag}`}
                          divider={index < visibleEntries.length - 1}
                          trailing={<Money value={minor(expense.amountPaise)} size="title" />}
                          onPress={() => setSelectedExpense(expense)}
                        />
                      );
                    })}
                  </Card>
                )}
                <Text variant="caption" tone="muted" style={{ paddingHorizontal: space.xs }}>
                  Tap any entry to add your share to your books, view receipts, approve, or remove it.
                </Text>
              </View>
            ) : null}

            {/* TAB 2: SETTLE & PAYMENTS */}
            {groupTab === 'SETTLE' ? (
              <View style={{ gap: space.md }}>
                <SectionHeader
                  title="Payable · You owe"
                  hint={
                    payableTransfers.length === 0
                      ? 'Nothing you need to pay right now'
                      : `${payableTransfers.length} payment${payableTransfers.length === 1 ? '' : 's'} due`
                  }
                />
                {payableTransfers.length === 0 ? (
                  <Card padding={space.lg}>
                    <Text variant="body" tone="muted">
                      You have no pending payables in this group.
                    </Text>
                  </Card>
                ) : (
                  <View style={{ gap: space.sm }}>
                    {payableTransfers.map((transfer) => (
                      <Card
                        key={`pay-${transfer.fromId}-${transfer.toId}`}
                        padding={space.lg}
                        style={[styles.transfer, { borderColor: colors.expense }]}
                      >
                        <View style={{ flex: 1, minWidth: 150, gap: 2 }}>
                          <Text variant="eyebrow" color={colors.expense}>
                            YOU OWE
                          </Text>
                          <Text variant="body">Pay {transfer.toName}</Text>
                          <Money value={minor(transfer.amountPaise)} size="title" color={colors.expense} />
                        </View>
                        <Button label="Pay & settle" size="sm" onPress={() => openSettle(transfer)} />
                      </Card>
                    ))}
                  </View>
                )}

                <SectionHeader
                  title="Receivable · Owed to you"
                  hint={
                    receivableTransfers.length === 0
                      ? 'No one owes you right now'
                      : `${receivableTransfers.length} pending collection${receivableTransfers.length === 1 ? '' : 's'}`
                  }
                />
                {receivableTransfers.length === 0 ? (
                  <Card padding={space.lg}>
                    <Text variant="body" tone="muted">
                      No pending receivables from members right now.
                    </Text>
                  </Card>
                ) : (
                  <View style={{ gap: space.sm }}>
                    {receivableTransfers.map((transfer) => (
                      <Card
                        key={`recv-${transfer.fromId}-${transfer.toId}`}
                        padding={space.lg}
                        style={[styles.transfer, { borderColor: colors.income }]}
                      >
                        <View style={{ flex: 1, minWidth: 150, gap: 2 }}>
                          <Text variant="eyebrow" color={colors.income}>
                            OWED TO YOU
                          </Text>
                          <Text variant="body">From {transfer.fromName}</Text>
                          <Money value={minor(transfer.amountPaise)} size="title" color={colors.income} />
                        </View>
                        <Button
                          label="Record received"
                          variant="tonal"
                          size="sm"
                          onPress={() => openSettle(transfer)}
                        />
                      </Card>
                    ))}
                  </View>
                )}

                <SectionHeader title="Your payment history" hint="Recorded settle-ups involving you" />
                {mySettlements.length === 0 ? (
                  <Card padding={space.md}>
                    <Text variant="body" tone="muted">
                      No settle-up payments recorded for you yet.
                    </Text>
                  </Card>
                ) : (
                  <Card padding={0}>
                    {mySettlements.map((settlement, index) => {
                      const postedMine = Boolean(settlement.myTransactionId);
                      const canPostMine = Boolean(settlement.canPostToBooks && !postedMine);
                      const paidByMe = settlement.fromId === me?.id;
                      return (
                        <ListItem
                          key={settlement.id}
                          icon={postedMine || settlement.transactionId ? 'checkmark-circle-outline' : 'ellipse-outline'}
                          iconTone={postedMine ? colors.income : canPostMine ? colors.primary : colors.mutedForeground}
                          title={`${paidByMe ? 'You paid' : memberNameById(settlement.fromId) + ' paid'} → ${
                            settlement.toId === me?.id ? 'you' : memberNameById(settlement.toId)
                          }`}
                          subtitle={`${new Date(settlement.date).toLocaleDateString(locale, {
                            day: 'numeric',
                            month: 'short',
                          })} · ${postedMine ? 'In your books' : canPostMine ? 'Tap to add to books' : settlement.transactionId ? 'In ledger' : 'Group only'}`}
                          divider={index < mySettlements.length - 1}
                          trailing={<Money value={minor(settlement.amountPaise)} size="body" />}
                          onPress={canPostMine ? () => setPicker({ kind: 'postSettlement', settlement }) : undefined}
                        />
                      );
                    })}
                  </Card>
                )}

                {group.data.crossNetEnabled || (group.data.crossNet?.appliedAdjustments?.length ?? 0) > 0 ? (
                  <>
                    <SectionHeader
                      title="Cross-net settlement & adjustments"
                      info="crossNet"
                      hint={
                        group.data.crossNet?.needsAdjustment
                          ? 'Offset calculation & adjustment entries ready'
                          : 'Multi-person chain simplification enabled'
                      }
                    />
                    {group.data.crossNet?.needsAdjustment ? (
                      <Card padding={space.lg} style={{ gap: space.md, borderColor: colors.primary }}>
                        <View style={{ gap: space.xs }}>
                          <Text variant="eyebrow" color={colors.primary}>
                            HOW IT WAS CALCULATED
                          </Text>
                          {group.data.crossNet.explanation.map((line, idx) => (
                            <Text key={idx} variant="caption">
                              {line}
                            </Text>
                          ))}
                        </View>

                        <View style={{ gap: space.xs }}>
                          <Text variant="eyebrow" tone="muted">
                            BEFORE → SUGGESTED NET
                          </Text>
                          {group.data.crossNet.directTransfers.map((t) => (
                            <Text key={`mob-before-${t.fromId}-${t.toId}`} variant="caption" tone="muted">
                              Direct: {t.fromName} → {t.toName} {symbol}
                              {minorToDecimal(BigInt(t.amountPaise), currency)}
                            </Text>
                          ))}
                          {group.data.crossNet.netTransfers.map((t) => (
                            <Text key={`mob-after-${t.fromId}-${t.toId}`} variant="caption" color={colors.primary}>
                              Net: {t.fromName} → {t.toName} {symbol}
                              {minorToDecimal(BigInt(t.amountPaise), currency)}
                            </Text>
                          ))}
                        </View>

                        {group.data.crossNet.myAdjustmentLines.length > 0 ? (
                          <View style={{ gap: space.xs }}>
                            <Text variant="eyebrow" tone="muted">
                              YOUR ADJUSTMENT ENTRY (COUNTERPARTY GL OFFSET)
                            </Text>
                            {group.data.crossNet.myAdjustmentLines.map((line) => {
                              const amt = BigInt(line.deltaPaise);
                              return (
                                <Text
                                  key={line.counterMemberId}
                                  variant="caption"
                                  color={amt > 0n ? colors.income : colors.expense}
                                >
                                  • {line.counterMemberName} {amt > 0n ? 'Dr +' : 'Cr −'}
                                  {symbol}
                                  {minorToDecimal(amt < 0n ? -amt : amt, currency)}
                                </Text>
                              );
                            })}
                          </View>
                        ) : null}

                        <Button
                          label={applyCrossNet.isPending ? 'Posting…' : 'Apply & post adjustment to ledger'}
                          size="md"
                          loading={applyCrossNet.isPending}
                          disabled={applyCrossNet.isPending}
                          onPress={() => {
                            if (!group.data) return;
                            void applyCrossNet
                              .mutateAsync({ groupId: group.data.id, postToBooks: true })
                              .then(() => snackbar.show({ message: 'Cross-net adjustment posted to ledger', tone: 'income' }))
                              .catch((cause) => notify(errorMessage(cause, 'Could not apply adjustment')));
                          }}
                        />
                      </Card>
                    ) : null}

                    {(group.data.crossNet?.appliedAdjustments.length ?? 0) > 0 ? (
                      <View style={{ gap: space.sm }}>
                        {group.data.crossNet!.appliedAdjustments.map((adj) => (
                          <Card key={adj.id} padding={space.md} style={{ gap: space.xs }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                              <View style={{ flex: 1 }}>
                                <Text variant="label">{adj.note}</Text>
                                <Text variant="caption" tone="muted">
                                  {new Date(adj.date).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}
                                </Text>
                              </View>
                              {adj.myTransactionId ? (
                                <Chip label="In ledger" icon="checkmark-circle-outline" compact selected />
                              ) : adj.canPostToBooks ? (
                                <Button
                                  label="Post to books"
                                  size="sm"
                                  variant="tonal"
                                  onPress={() => {
                                    if (!group.data) return;
                                    void postAdjustment
                                      .mutateAsync({ groupId: group.data.id, adjustmentId: adj.id })
                                      .then(() => snackbar.show({ message: 'Adjustment posted to ledger', tone: 'income' }))
                                      .catch((cause) => notify(errorMessage(cause, 'Could not post adjustment')));
                                  }}
                                />
                              ) : null}
                            </View>
                            {adj.explanation ? (
                              <Text variant="caption" tone="muted">
                                {adj.explanation}
                              </Text>
                            ) : null}
                          </Card>
                        ))}
                      </View>
                    ) : !group.data.crossNet?.needsAdjustment ? (
                      <Card padding={space.md}>
                        <Text variant="body" tone="muted">
                          Cross-net settlement is enabled. Direct balances already match net payables.
                        </Text>
                      </Card>
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : null}

            {/* TAB 3: BALANCES */}
            {groupTab === 'BALANCES' ? (
              <View style={{ gap: space.md }}>
                <SectionHeader title="Member balances" hint="Total paid vs total share across group entries" />
                <Card padding={space.lg} style={{ gap: space.md }}>
                  {group.data.members.map((member) => {
                    const net = minor(member.netPaise);
                    const isSelfMember = member.id === me?.id;
                    const tone = net > 0n ? colors.income : net < 0n ? colors.expense : colors.mutedForeground;
                    return (
                      <View key={member.id} style={styles.memberRow}>
                        <View
                          style={[
                            styles.avatar,
                            { backgroundColor: isSelfMember ? colors.primarySoft : colors.surfaceStrong },
                          ]}
                        >
                          <Text variant="label" color={isSelfMember ? colors.primaryStrong : colors.foreground}>
                            {member.name.charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="body">
                            {member.name}
                            {isSelfMember ? ' (you)' : ''}
                          </Text>
                          <Text variant="caption" tone="muted">
                            paid{' '}
                            {formatPaise(minor(member.paidPaise), { currency, locale, decimals: 0 })}{' '}
                            · share{' '}
                            {formatPaise(minor(member.owedPaise), { currency, locale, decimals: 0 })}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 2 }}>
                          <Money value={net < 0n ? -net : net} size="title" color={tone} />
                          <Text variant="caption" color={tone}>
                            {net > 0n ? 'gets back' : net < 0n ? 'owes' : 'even'}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </Card>
              </View>
            ) : null}

            {/* TAB 4: PEOPLE & SETTINGS */}
            {groupTab === 'PEOPLE' ? (
              <View style={{ gap: space.md }}>
                <SectionHeader
                  title="Members & book accounts"
                  info="myPostingAccount"
                  hint="Link each member to an account in your personal ledger"
                />
                <Card padding={space.lg} style={{ gap: space.md }}>
                  {group.data.members.map((member) => {
                    const isSelfMember = member.id === me?.id;
                    const resolvedCounterId = member.myCounterAccountId ?? (isOwner ? member.accountId : null);
                    const linkedAccount = resolvedCounterId ? accountById.get(resolvedCounterId) : undefined;
                    return (
                      <View key={member.id} style={{ gap: space.xs }}>
                        <View style={styles.memberRow}>
                          <View
                            style={[
                              styles.avatar,
                              { backgroundColor: isSelfMember ? colors.primarySoft : colors.surfaceStrong },
                            ]}
                          >
                            <Text variant="label" color={isSelfMember ? colors.primaryStrong : colors.foreground}>
                              {member.name.charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                              <Text variant="body">
                                {member.name}
                                {isSelfMember ? ' (you)' : ''}
                              </Text>
                              {!isSelfMember && member.status === 'INVITED' ? (
                                <Text variant="eyebrow" color={colors.warning}>
                                  AWAITING ACCEPT
                                </Text>
                              ) : !isSelfMember && member.userId ? (
                                <Text variant="eyebrow" color={colors.primaryStrong}>
                                  LINKED
                                </Text>
                              ) : !isSelfMember && member.email ? (
                                <Text variant="eyebrow" color={colors.warning}>
                                  INVITE SENT
                                </Text>
                              ) : null}
                            </View>
                            {member.email && !isSelfMember ? (
                              <Text variant="caption" tone="muted" numberOfLines={2}>
                                {member.email}
                              </Text>
                            ) : null}
                          </View>
                          {isOwner && !isSelfMember ? (
                            <Pressable
                              onPress={() => openEditMember({ id: member.id, name: member.name, email: member.email })}
                              hitSlop={14}
                              accessibilityRole="button"
                              accessibilityLabel={`Edit ${member.name}`}
                              style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}
                            >
                              <Ionicons name="create-outline" size={16} color={colors.mutedForeground} />
                            </Pressable>
                          ) : null}
                          {isOwner && !isSelfMember ? (
                            <Pressable
                              onPress={() => setToRemove({ id: member.id, name: member.name })}
                              hitSlop={14}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${member.name} from the group`}
                              style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}
                              android_ripple={{ color: colors.borderStrong, borderless: true, radius: 22 }}
                            >
                              <Text variant="caption" tone="muted">
                                ×
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                        {!isSelfMember ? (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingLeft: 48 }}>
                            <Chip
                              label={linkedAccount ? `Books: ${linkedAccount.name}` : 'Link book account'}
                              icon="link-outline"
                              compact
                              selected={Boolean(linkedAccount)}
                              onPress={() =>
                                setPicker({ kind: 'memberAccount', memberId: member.id, memberName: member.name })
                              }
                            />
                            {!linkedAccount ? (
                              <Chip
                                label="View ledger"
                                icon="open-outline"
                                compact
                                onPress={() => {
                                  if (!group.data) return;
                                  void setMemberAccount
                                    .mutateAsync({ groupId: group.data.id, memberId: member.id, accountId: null })
                                    .then((res) => {
                                      if (res?.accountId) {
                                        router.push({ pathname: '/ledger/[id]', params: { id: res.accountId } });
                                      } else {
                                        snackbar.show({ message: `Created account for ${member.name}`, tone: 'income' });
                                      }
                                    })
                                    .catch((cause) => notify(errorMessage(cause, 'Could not open ledger')));
                                }}
                              />
                            ) : (
                              <Chip
                                label="View ledger"
                                icon="open-outline"
                                compact
                                onPress={() => router.push({ pathname: '/ledger/[id]', params: { id: linkedAccount.id } })}
                              />
                            )}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}

                  {(() => {
                    const visibleIds = new Set(group.data.members.map((m) => m.id));
                    const pureInvited = (group.data.invited ?? []).filter((entry) => !visibleIds.has(entry.id));
                    return pureInvited.length > 0 ? (
                      <View
                        style={{
                          gap: space.xs,
                          paddingTop: space.xs,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                        }}
                      >
                        <Text variant="eyebrow" tone="muted">
                          INVITED · WAITING
                        </Text>
                        {pureInvited.map((entry) => (
                          <View
                            key={entry.id}
                            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text variant="body" numberOfLines={1}>
                                {entry.name}
                              </Text>
                              {entry.email ? (
                                <Text variant="caption" tone="muted" numberOfLines={1}>
                                  {entry.email}
                                </Text>
                              ) : null}
                            </View>
                            {isOwner ? (
                              <Chip
                                label="Edit"
                                icon="create-outline"
                                compact
                                onPress={() => openEditMember(entry)}
                              />
                            ) : null}
                          </View>
                        ))}
                      </View>
                    ) : null;
                  })()}
                  {isOwner ? (
                    <Button
                      label="Add or invite person"
                      icon="person-add-outline"
                      variant="outline"
                      size="sm"
                      onPress={() => setMemberSheet(true)}
                    />
                  ) : null}
                </Card>

                {isOwner ? (
                  <Card padding={space.lg} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                        <Text variant="label">Group settings & posting</Text>
                        <InfoButton topic="splitGroupDeleteAndInvites" size="xs" />
                      </View>
                      <Text variant="caption" tone="muted">
                        {group.data.postingMode === 'AUTO' ? 'Auto-post' : group.data.postingMode === 'APPROVE' ? 'Approve first' : 'Draft'}
                        {!isLocalMode ? ` · ${group.data.crossNetEnabled ? 'Cross-net on' : 'Direct settle'}` : ''}
                      </Text>
                    </View>
                    <Button label="Configure" icon="settings-outline" variant="outline" size="sm" onPress={openGroupSettings} />
                  </Card>
                ) : (
                  <Card padding={space.lg} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="label">Leave group</Text>
                      <Text variant="caption" tone="muted">
                        Removes this group from your list; posted transactions stay in your ledger.
                      </Text>
                    </View>
                    <Button
                      label="Remove"
                      variant="outline"
                      size="sm"
                      accent={colors.expense}
                      onPress={() => setConfirmDeleteGroup(true)}
                    />
                  </Card>
                )}
              </View>
            ) : null}
          </>
        );
      })()}

      <Sheet
        visible={expenseSheet}
        onClose={() => setExpenseSheet(false)}
        title={
          entryType === 'ASSET'
            ? 'Add shared asset'
            : entryType === 'LIABILITY'
              ? 'Add liability payment'
              : entryType === 'INCOME'
                ? 'Add shared income'
                : 'Add shared expense'
        }
        description={
          entryType === 'INCOME'
            ? 'Choose who received it, how it splits, and which income & bank accounts it touches.'
            : 'Choose who paid, how it splits, and which Expense, Asset, or Liability account it touches.'
        }
        footer={
          <View style={{ gap: space.xs }}>
            {expenseErrors.form ? (
              <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
                {expenseErrors.form}
              </Text>
            ) : null}
            <Button
              label={busy ? 'Adding…' : `Add ${entryType.toLowerCase()}`}
              onPress={submitExpense}
              loading={busy}
              disabled={busy}
              size="lg"
            />
          </View>
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <View style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                ENTRY TYPE
              </Text>
              <InfoButton topic="splitEntryTypes" size="xs" />
            </View>
            <SegmentedControl<SplitEntryType>
              value={entryType}
              onChange={(next) => {
                setEntryType(next);
                setCategoryAccountId(accountsByType[next][0]?.id ?? null);
              }}
              dense
              options={[
                { value: 'EXPENSE', label: 'Expense' },
                { value: 'ASSET', label: 'Asset' },
                { value: 'LIABILITY', label: 'Liability' },
                { value: 'INCOME', label: 'Income' },
              ]}
            />
          </View>
          <TextField
            label="What was it"
            placeholder={
              entryType === 'ASSET'
                ? 'Shared sofa, laptop, gold…'
                : entryType === 'LIABILITY'
                  ? 'Loan EMI, credit card bill…'
                  : entryType === 'INCOME'
                    ? 'Freelance, rental income, refund…'
                    : 'Dinner'
            }
            value={description}
            onChangeText={(text) => {
              setDescription(text);
              if (expenseErrors.description) setExpenseErrors((prev) => ({ ...prev, description: undefined }));
            }}
            error={expenseErrors.description}
            autoFocus
          />
          <TextField
            label="Amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              if (expenseErrors.amount) setExpenseErrors((prev) => ({ ...prev, amount: undefined }));
            }}
            error={expenseErrors.amount}
            amount
            prefix={symbol}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            <Chip
              label={date}
              icon="calendar-outline"
              compact
              field
              onPress={() => {
                Keyboard.dismiss();
                setDateTarget('expense');
              }}
            />
            {payerId === me?.id ? (
              <Chip
                label={
                  accountId
                    ? `${entryType === 'INCOME' ? 'In' : 'From'}: ${accountById.get(accountId)?.name ?? 'Account'}`
                    : entryType === 'INCOME'
                      ? 'Received in account'
                      : 'Paid from account'
                }
                icon="wallet-outline"
                compact
                selected={accountId !== null}
                onPress={() => {
                  Keyboard.dismiss();
                  setPicker({ kind: 'expenseAccount' });
                }}
              />
            ) : null}
            <Chip
              label={
                categoryAccountId
                  ? `${entryType.charAt(0) + entryType.slice(1).toLowerCase()}: ${accountById.get(categoryAccountId)?.name ?? entryType}`
                  : `${entryType.charAt(0) + entryType.slice(1).toLowerCase()} account`
              }
              icon="pricetags-outline"
              compact
              selected={categoryAccountId !== null}
              onPress={() => {
                Keyboard.dismiss();
                setPicker({ kind: 'categoryAccount' });
              }}
            />
          </View>
          {payerId === me?.id ? null : (
            <Text variant="caption" color={colors.mutedForeground}>
              {entryType === 'INCOME'
                ? `${activeMembers.find((member) => member.id === payerId)?.name ?? 'They'} received it - they owe you your share.`
                : `${activeMembers.find((member) => member.id === payerId)?.name ?? 'They'} paid - your share is booked to your chosen account and they are credited what they fronted.`}
            </Text>
          )}
          <SelectField
            label={entryType === 'INCOME' ? 'Received by' : 'Paid by'}
            value={payerId ?? ''}
            options={activeMembers.map(
              (member): SelectOption => ({
                value: member.id,
                label:
                  member.id === me?.id
                    ? 'You'
                    : member.status === 'INVITED'
                      ? `${member.name} (invited)`
                      : member.name,
                icon: member.id === me?.id ? 'person-circle-outline' : 'person-outline',
              }),
            )}
            onChange={(val) => setPaidById(val)}
            placeholder="Select member"
            icon="person-outline"
            searchable={activeMembers.length > 5}
            sheetTitle={entryType === 'INCOME' ? 'Received by' : 'Paid by'}
          />
          <View style={{ gap: space.sm }}>
            <Text variant="label" tone="muted">
              Split method
            </Text>
            <SegmentedControl<'EQUAL' | 'CUSTOM'>
              value={splitMode}
              onChange={setSplitMode}
              dense
              accessibilityLabel="Split method"
              options={[
                { value: 'EQUAL', label: 'Equal' },
                { value: 'CUSTOM', label: 'Custom amounts' },
              ]}
            />
          </View>
          {splitMode === 'EQUAL' ? (
            <View style={{ gap: space.xs }}>
              <MultiSelectField
                label={`Included in split (${equalMemberIds.length})`}
                values={equalMemberIds}
                options={activeMembers.map(
                  (member): SelectOption => ({
                    value: member.id,
                    label:
                      member.id === me?.id
                        ? 'You'
                        : member.status === 'INVITED'
                          ? `${member.name} (invited)`
                          : member.name,
                    icon: member.id === me?.id ? 'person-circle-outline' : 'person-outline',
                  }),
                )}
                onChange={(next) => setIncluded(next)}
                placeholder="Select members"
                icon="people-outline"
                searchable={activeMembers.length > 5}
                sheetTitle="Included in split"
                sheetDescription="Choose who shares this expense equally."
                emptyApplyLabel="Done"
              />
              {totalPaise > 0 && equalMemberIds.length > 0 ? (
                <Text variant="caption" tone="muted">
                  ~{symbol}
                  {minorToDecimal(BigInt(Math.floor(totalPaise / equalMemberIds.length)), currency)} each across{' '}
                  {equalMemberIds.length}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text variant="label" tone="muted">
                  Custom shares
                </Text>
                <Text
                  variant="caption"
                  color={customLeftover === 0 && totalPaise > 0 ? colors.income : colors.warning}
                >
                  {totalPaise <= 0
                    ? 'Enter total above'
                    : customLeftover === 0
                      ? 'Balanced'
                      : customLeftover > 0
                        ? `${symbol}${minorToDecimal(BigInt(customLeftover), currency)} left`
                        : `${symbol}${minorToDecimal(BigInt(-customLeftover), currency)} over`}
                </Text>
              </View>
              {activeMembers.map((member) => (
                <TextField
                  key={member.id}
                  label={
                    member.id === me?.id
                      ? 'You'
                      : member.status === 'INVITED'
                        ? `${member.name} (invited)`
                        : member.name
                  }
                  prefix={symbol}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  value={customShares[member.id] ?? ''}
                  onChangeText={(text) => setCustomShares((prev) => ({ ...prev, [member.id]: text }))}
                />
              ))}
            </View>
          )}
          {!attachmentsBlocked ? (
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
                <Text variant="label" tone="muted">
                  {isLocalMode ? 'Receipts (saved on this device)' : 'Receipts (shared with group & books)'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Chip
                    label="Camera"
                    icon="camera-outline"
                    compact
                    onPress={() => void handlePickExpenseReceipts(undefined, 'camera')}
                  />
                  <Chip
                    label="Photo / PDF"
                    icon="attach-outline"
                    compact
                    onPress={() => void handlePickExpenseReceipts()}
                  />
                </View>
              </View>
              {pendingReceipts.length > 0 ? (
                <View style={styles.chips}>
                  {pendingReceipts.map((file, idx) => (
                    <Chip
                      key={`${file.name}-${idx}`}
                      label={`${file.name}${file.size ? ` (${formatFileBytes(file.size)})` : ''}`}
                      icon="close-circle-outline"
                      compact
                      selected
                      onPress={() => setPendingReceipts((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
          {(group.data?.postingMode ?? 'DRAFT') === 'DRAFT' && payerId === me?.id ? (
            <View style={{ gap: space.xs }}>
              <Chip
                label={postToMyBooks ? 'Record in my books now (on)' : 'Record in my books now (off)'}
                icon={postToMyBooks ? 'checkmark-circle-outline' : 'ellipse-outline'}
                selected={postToMyBooks}
                onPress={() => setPostToMyBooks((prev) => !prev)}
              />
              <Text variant="caption" tone="muted">
                {postToMyBooks
                  ? 'Books your share as expense + members owed from your bank; others still add to their own books.'
                  : 'Saves only to the group first; you can add to books later.'}
              </Text>
            </View>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={memberSheet}
        onClose={() => setMemberSheet(false)}
        title="Add a person"
        description={
          isLocalMode
            ? 'Track balances with this person offline on this device. They do not need a fynd.money account.'
            : group.data?.postingMode === 'APPROVE'
              ? 'Approve-first mode requires every member to already have a registered fynd.money account.'
              : 'fynd.money users get a group invite right away; new emails receive a fynd.money signup invite first, then receive the group invite.'
        }
        footer={
          <Button
            label={busy ? 'Adding…' : 'Add person'}
            onPress={submitMember}
            loading={busy}
            disabled={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Name"
            placeholder="Asha"
            value={memberName}
            onChangeText={(next) => {
              setMemberName(next);
              if (memberErrors.name && next.trim()) setMemberErrors((prev) => ({ ...prev, name: undefined }));
            }}
            error={memberErrors.name}
            autoFocus
          />
          {!isLocalMode ? (
            <TextField
              label={
                group.data?.postingMode === 'APPROVE'
                  ? 'Email (required for Approve-first mode)'
                  : 'Email (optional, to invite)'
              }
              placeholder="asha@example.com"
              value={memberEmail}
              onChangeText={(next) => {
                setMemberEmail(next);
                if (memberErrors.email) setMemberErrors((prev) => ({ ...prev, email: undefined }));
              }}
              error={memberErrors.email}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="email"
            />
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            <Chip
              label="New person account"
              compact
              selected={memberAccountMode === 'new'}
              onPress={() => {
                setMemberAccountMode('new');
                setMemberAccountId(null);
              }}
            />
            <Chip
              label={
                memberAccountId
                  ? `Use ${accountById.get(memberAccountId)?.name ?? 'Account'}`
                  : 'Pick account'
              }
              compact
              selected={memberAccountMode === 'existing'}
              onPress={() => {
                Keyboard.dismiss();
                setMemberAccountMode('existing');
                setPicker({ kind: 'newMemberAccount' });
              }}
            />
            <Chip
              label="Group only"
              compact
              selected={memberAccountMode === 'none'}
              onPress={() => {
                setMemberAccountMode('none');
                setMemberAccountId(null);
              }}
            />
          </View>
          {(group.data?.postingMode ?? 'DRAFT') === 'DRAFT' && payerId === me?.id ? (
            <View style={{ gap: space.xs }}>
              <Chip
                label={postToMyBooks ? 'Record in my books now (on)' : 'Record in my books now (off)'}
                icon={postToMyBooks ? 'checkmark-circle-outline' : 'ellipse-outline'}
                selected={postToMyBooks}
                onPress={() => setPostToMyBooks((prev) => !prev)}
              />
              <Text variant="caption" tone="muted">
                {postToMyBooks
                  ? 'Books your share as expense + members owed from your bank; others still add to their own books.'
                  : 'Saves only to the group first; you can add to books later.'}
              </Text>
            </View>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={settleTarget !== null}
        onClose={() => {
          setSettleTarget(null);
          setSettleError(null);
        }}
        title={
          settleTarget?.fromId === me?.id
            ? 'Pay someone back'
            : settleTarget?.toId === me?.id
              ? 'Money received'
              : 'Record a payment'
        }
        description={
          settleTarget
            ? `${settleTarget.fromName} pays ${settleTarget.toId === me?.id ? 'you' : settleTarget.toName}. Settles at group level by default, with optional ledger posting.`
            : undefined
        }
        footer={
          <View style={{ gap: space.xs }}>
            {settleError ? (
              <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
                {settleError}
              </Text>
            ) : null}
            <Button
              label={settleMode === 'LEDGER' ? 'Settle & post' : 'Settle in group'}
              onPress={() => settleTarget && recordSettlement(settleTarget)}
              loading={settle.isPending}
              disabled={settle.isPending}
              size="lg"
            />
          </View>
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <View style={{ gap: space.xs }}>
            <TextField
              label={settleTarget?.fromId === me?.id ? 'Amount paid' : 'Amount received'}
              value={settleAmount}
              onChangeText={(next) => {
                setSettleAmount(next);
                if (settleError) setSettleError(null);
              }}
              error={settleError ?? undefined}
              keyboardType="decimal-pad"
              autoFocus
            />
            {settleTarget ? (
              <Pressable
                onPress={() => setSettleAmount(minorToDecimal(BigInt(settleTarget.amountPaise)))}
                accessibilityRole="button"
                accessibilityLabel={`Use the full amount ${minorToDecimal(BigInt(settleTarget.amountPaise))}`}
                hitSlop={8}
              >
                <Text variant="caption" color={colors.accent}>
                  Full amount {symbol}
                  {minorToDecimal(BigInt(settleTarget.amountPaise))}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <SegmentedControl<'LEDGER' | 'MARK'>
            value={settleMode}
            onChange={setSettleMode}
            accessibilityLabel="How to record the payment"
            options={[
              { value: 'MARK', label: 'Group only' },
              { value: 'LEDGER', label: 'Post to books' },
            ]}
          />
          <Text variant="caption" color={colors.mutedForeground}>
            {settleMode === 'LEDGER'
              ? settleTarget?.fromId === me?.id
                ? 'Updates group balance AND lowers your chosen bank/cash account.'
                : 'Updates group balance AND raises your chosen bank/cash account.'
              : 'Updates this group’s balances only. You can post it to your ledger anytime from Payment history.'}
          </Text>

          {settleMode === 'LEDGER' ? (
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                setPicker({ kind: 'settleAccount' });
              }}
              accessibilityRole="button"
              accessibilityLabel={
                settleTarget?.fromId === me?.id ? 'Account paid from' : 'Account payment was received in'
              }
              style={[styles.pickerRow, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <View style={{ flex: 1 }}>
                <Text variant="caption" color={colors.mutedForeground}>
                  {settleTarget?.fromId === me?.id ? 'Paid from' : 'Received in'}
                </Text>
                <Text variant="body">
                  {accountById.get(settleAccountId ?? -1)?.name ??
                    (paymentAccounts.length > 0 ? 'Choose account' : 'Add a bank or cash account first')}
                </Text>
              </View>
            </Pressable>
          ) : null}
          {(group.data?.postingMode ?? 'DRAFT') === 'DRAFT' && payerId === me?.id ? (
            <View style={{ gap: space.xs }}>
              <Chip
                label={postToMyBooks ? 'Record in my books now (on)' : 'Record in my books now (off)'}
                icon={postToMyBooks ? 'checkmark-circle-outline' : 'ellipse-outline'}
                selected={postToMyBooks}
                onPress={() => setPostToMyBooks((prev) => !prev)}
              />
              <Text variant="caption" tone="muted">
                {postToMyBooks
                  ? 'Books your share as expense + members owed from your bank; others still add to their own books.'
                  : 'Saves only to the group first; you can add to books later.'}
              </Text>
            </View>
          ) : null}
        </View>
      </Sheet>

      <CalendarSheet
        visible={dateTarget !== null}
        value={dateTarget === 'postShare' ? postShareDate : date}
        onSelect={(iso) => {
          if (dateTarget === 'postShare') setPostShareDate(iso);
          else setDate(iso);
          setDateTarget(null);
        }}
        onClose={() => setDateTarget(null)}
      />

      <Sheet
        visible={postShareTarget !== null}
        onClose={() => setPostShareTarget(null)}
        title={
          postShareTarget?.entryType === 'ASSET'
            ? 'Add shared asset to your books'
            : postShareTarget?.entryType === 'LIABILITY'
              ? 'Add liability payment to your books'
              : postShareTarget?.entryType === 'INCOME'
                ? 'Add shared income to your books'
                : 'Add shared expense to your books'
        }
        description={
          postShareTarget
            ? (() => {
                const isInc = postShareTarget.entryType === 'INCOME';
                const totalStr = `${symbol}${minorToDecimal(BigInt(postShareTarget.amountPaise), currency)}`;
                const shareStr = `${symbol}${minorToDecimal(
                  BigInt(postShareTarget.shares.find((s) => s.memberId === me?.id)?.amountPaise ?? '0'),
                  currency,
                )}`;
                if (postShareTarget.paidById === me?.id) {
                  return isInc
                    ? `You received ${totalStr} for ${postShareTarget.description}.`
                    : `You paid ${totalStr} for ${postShareTarget.description}.`;
                }
                return isInc
                  ? `${postShareTarget.paidByName} received ${totalStr} · ${postShareTarget.paidByName} owes you ${shareStr}.`
                  : `${postShareTarget.paidByName} paid · You owe ${postShareTarget.paidByName} ${shareStr}.`;
              })()
            : undefined
        }
        footer={
          postShareTarget ? (
            <View style={{ gap: space.sm }}>
              <Button
                label={postShare.isPending ? 'Adding…' : 'Add to books'}
                size="lg"
                fullWidth
                loading={postShare.isPending}
                disabled={postShare.isPending}
                onPress={async () => {
                  if (!group.data || !postShareTarget) return;
                  const iAmPayer = postShareTarget.paidById === me?.id;
                  if (!postShareCategoryId) {
                    notify('Choose which Expense, Asset, Liability, or Income account to book this into');
                    return;
                  }
                  if (iAmPayer && !postShareAccountId) {
                    notify('Pick which account you paid from');
                    return;
                  }
                  try {
                    await postShare.mutateAsync({
                      groupId: group.data.id,
                      expenseId: postShareTarget.id,
                      ...(iAmPayer && postShareAccountId ? { accountId: postShareAccountId } : {}),
                      ...(postShareCategoryId ? { categoryAccountId: postShareCategoryId } : {}),
                      ...(!iAmPayer && postShareCounterId ? { counterAccountId: postShareCounterId } : {}),
                      ...(postShareDesc.trim() ? { description: postShareDesc.trim() } : {}),
                      ...(postShareDate ? { date: postShareDate } : {}),
                    });
                    setPostShareTarget(null);
                    snackbar.show({ message: 'Added to your books', tone: 'income' });
                  } catch (cause) {
                    notify(errorMessage(cause, 'Could not add to books'));
                  }
                }}
              />
              <Divider />
              <Button
                label="Remove"
                variant="ghost"
                icon="trash-outline"
                accent={colors.expense}
                fullWidth
                onPress={() => {
                  const exp = postShareTarget;
                  setPostShareTarget(null);
                  if (!group.data || !exp) return;
                  void deleteExpense
                    .mutateAsync({ groupId: group.data.id, expenseId: exp.id })
                    .then(() => snackbar.show({ message: `${exp.description} removed`, tone: 'default' }))
                    .catch((cause) => notify(errorMessage(cause, 'Could not remove that expense')));
                }}
              />
            </View>
          ) : undefined
        }
      >
        {postShareTarget ? (() => {
          const iAmPayer = postShareTarget.paidById === me?.id;
          const myShareAmt = postShareTarget.shares.find((s) => s.memberId === me?.id)?.amountPaise ?? '0';
          const catName =
            (postShareCategoryId && accountById.get(postShareCategoryId)?.name) ||
            'Choose Expense / Asset / Liability / Income';
          const bankName =
            (postShareAccountId && accountById.get(postShareAccountId)?.name) || 'Bank / Cash';
          const counterName =
            (postShareCounterId && accountById.get(postShareCounterId)?.name) || postShareTarget.paidByName;
          return (
            <View style={{ gap: space.md, paddingBottom: space.xl }}>
              <TextField
                label="Description in your books"
                value={postShareDesc}
                onChangeText={setPostShareDesc}
                placeholder={postShareTarget.description}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Chip
                  label={postShareDate}
                  icon="calendar-outline"
                  compact
                  field
                  onPress={() => {
                    Keyboard.dismiss();
                    setDateTarget('postShare');
                  }}
                />
                <Chip
                  label={postShareCategoryId ? `Account: ${catName}` : catName}
                  icon="pricetags-outline"
                  compact
                  selected={postShareCategoryId !== null}
                  onPress={() => {
                    Keyboard.dismiss();
                    setPicker({ kind: 'postShareCategory' });
                  }}
                />
                {iAmPayer ? (
                  <Chip
                    label={`${postShareTarget.entryType === 'INCOME' ? 'Received in' : 'Paid from'}: ${bankName}`}
                    icon="wallet-outline"
                    compact
                    selected={postShareAccountId !== null}
                    onPress={() => {
                      Keyboard.dismiss();
                      setPicker({ kind: 'postShareBank' });
                    }}
                  />
                ) : (
                  <Chip
                    label={
                      postShareCounterId
                        ? `${postShareTarget.paidByName}: ${counterName}`
                        : `${postShareTarget.paidByName} (auto person account)`
                    }
                    icon="person-outline"
                    compact
                    selected={postShareCounterId !== null}
                    onPress={() => {
                      Keyboard.dismiss();
                      setPicker({ kind: 'postShareCounter' });
                    }}
                  />
                )}
              </View>
              <Card padding={space.md} variant="outline" style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  WHAT HITS YOUR BOOKS
                </Text>
                {iAmPayer ? (
                  postShareTarget.entryType === 'INCOME' ? (
                    <>
                      <Text variant="caption">
                        • {bankName} Dr {symbol}
                        {minorToDecimal(BigInt(postShareTarget.amountPaise), currency)}
                      </Text>
                      {Number(myShareAmt) > 0 ? (
                        <Text variant="caption" color={colors.mutedForeground}>
                          • To {catName} Cr {symbol}
                          {minorToDecimal(BigInt(myShareAmt), currency)}
                        </Text>
                      ) : null}
                      {postShareTarget.shares
                        .filter((s) => s.memberId !== me?.id && Number(s.amountPaise) > 0)
                        .map((s) => (
                          <Text key={s.memberId} variant="caption" color={colors.mutedForeground}>
                            • To {memberNameById(s.memberId)} Cr {symbol}
                            {minorToDecimal(BigInt(s.amountPaise), currency)}
                          </Text>
                        ))}
                    </>
                  ) : (
                    <>
                      {Number(myShareAmt) > 0 ? (
                        <Text variant="caption">
                          • {catName} Dr {symbol}
                          {minorToDecimal(BigInt(myShareAmt), currency)}
                        </Text>
                      ) : null}
                      {postShareTarget.shares
                        .filter((s) => s.memberId !== me?.id && Number(s.amountPaise) > 0)
                        .map((s) => (
                          <Text key={s.memberId} variant="caption">
                            • {memberNameById(s.memberId)} Dr {symbol}
                            {minorToDecimal(BigInt(s.amountPaise), currency)}
                          </Text>
                        ))}
                      <Text variant="caption" color={colors.mutedForeground}>
                        • To {bankName} Cr {symbol}
                        {minorToDecimal(BigInt(postShareTarget.amountPaise), currency)}
                      </Text>
                    </>
                  )
                ) : postShareTarget.entryType === 'INCOME' ? (
                  <>
                    <Text variant="caption">
                      • {counterName} Dr {symbol}
                      {minorToDecimal(BigInt(myShareAmt), currency)}
                    </Text>
                    <Text variant="caption" color={colors.mutedForeground}>
                      • To {catName} Cr {symbol}
                      {minorToDecimal(BigInt(myShareAmt), currency)}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text variant="caption">
                      • {catName} Dr {symbol}
                      {minorToDecimal(BigInt(myShareAmt), currency)}
                    </Text>
                    <Text variant="caption" color={colors.mutedForeground}>
                      • To {counterName} Cr {symbol}
                      {minorToDecimal(BigInt(myShareAmt), currency)}
                    </Text>
                  </>
                )}
              </Card>
              <Card padding={space.md} variant="outline" style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text variant="eyebrow" tone="muted">
                    RECEIPTS ({postShareTarget.attachments?.length ?? 0})
                  </Text>
                  <Chip
                    label="Attach receipt"
                    icon="attach-outline"
                    compact
                    onPress={() => {
                      const expId = postShareTarget.id;
                      setPostShareTarget(null);
                      setReceiptsSheetExpenseId(expId);
                    }}
                  />
                </View>
                {postShareTarget.attachments && postShareTarget.attachments.length > 0 ? (
                  <>
                    <View style={styles.chips}>
                      {postShareTarget.attachments.map((att) => (
                        <Chip
                          key={att.id}
                          label={openingReceiptId === att.id ? 'Opening…' : att.filename}
                          icon="document-attach-outline"
                          compact
                          onPress={() => void handleOpenSplitReceipt(att)}
                        />
                      ))}
                    </View>
                    <Text variant="caption" tone="muted">
                      Automatically linked to this transaction in your books once added.
                    </Text>
                  </>
                ) : (
                  <Text variant="caption" tone="muted">
                    No receipt attached yet. Any receipt attached here is shared with the group and your books.
                  </Text>
                )}
              </Card>
            </View>
          );
        })() : null}
      </Sheet>

      <Sheet
        visible={groupSettingsSheet}
        onClose={() => setGroupSettingsSheet(false)}
        title="Group settings"
        description="Edit the group name, icon, or how expenses post to members' books."
        footer={
          <View style={{ gap: space.sm }}>
            <Button
              label={updateGroup.isPending ? 'Saving…' : 'Save settings'}
              size="lg"
              fullWidth
              loading={updateGroup.isPending}
              disabled={!editGroupName.trim() || updateGroup.isPending}
              onPress={async () => {
                if (!group.data || !editGroupName.trim()) return;
                try {
                  await updateGroup.mutateAsync({
                    groupId: group.data.id,
                    name: editGroupName.trim(),
                    emoji: editGroupEmoji.trim() || null,
                    postingMode: isLocalMode && editGroupMode === 'APPROVE' ? 'DRAFT' : editGroupMode,
                    crossNetEnabled: isLocalMode ? false : editGroupCrossNet,
                  });
                  setGroupSettingsSheet(false);
                  snackbar.show({ message: 'Group settings updated', tone: 'income' });
                } catch (cause) {
                  notify(errorMessage(cause, 'Could not update group settings'));
                }
              }}
            />
            <Divider />
            <Button
              label="Delete group"
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              fullWidth
              onPress={() => {
                if (!group.data) return;
                setGroupSettingsSheet(false);
                setConfirmDeleteGroup(true);
              }}
            />
          </View>
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Group name"
            value={editGroupName}
            onChangeText={setEditGroupName}
            placeholder="e.g. Flatmates"
            maxLength={80}
          />
          <TextField
            label="Emoji icon"
            value={editGroupEmoji}
            onChangeText={setEditGroupEmoji}
            placeholder="👥"
            maxLength={8}
          />
          <View style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Text variant="eyebrow" tone="muted">
                POSTING MODE
              </Text>
              <InfoButton topic="postingMode" size="xs" />
            </View>
            <SegmentedControl<SplitPostingMode>
              value={editGroupMode}
              onChange={setEditGroupMode}
              dense
              options={
                isLocalMode
                  ? [
                      { value: 'DRAFT', label: 'Draft' },
                      { value: 'AUTO', label: 'Auto post' },
                    ]
                  : [
                      { value: 'DRAFT', label: 'Draft' },
                      { value: 'AUTO', label: 'Auto post' },
                      { value: 'APPROVE', label: 'Approve' },
                    ]
              }
            />
            <Text variant="caption" tone="muted">
              {editGroupMode === 'DRAFT'
                ? 'Balances stay in the group until each member adds their share to their books.'
                : editGroupMode === 'AUTO'
                  ? 'Your entries post right away; entries added by others ask which Expense, Asset, Liability, or Income account to use.'
                  : 'Everyone must approve an expense before shares post to any books.'}
            </Text>
          </View>
          {!isLocalMode ? (
            <View style={{ gap: space.xs }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  CROSS-NET SETTLEMENT
                </Text>
                <InfoButton topic="crossNet" size="xs" />
              </View>
              <Chip
                label={editGroupCrossNet ? 'Cross-net enabled' : 'Enable cross-net settlement'}
                icon="git-compare-outline"
                selected={editGroupCrossNet}
                onPress={() => setEditGroupCrossNet((prev) => !prev)}
              />
            </View>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={editMemberTarget !== null}
        onClose={() => setEditMemberTarget(null)}
        title="Edit member details"
        description={
          isLocalMode
            ? 'Update how this person is named in your offline group.'
            : 'Update name or fix their email. If the email belongs to a fynd.money user, an invitation goes to them.'
        }
        footer={
          editMemberTarget ? (
            <Button
              label={updateMember.isPending ? 'Saving…' : 'Save member'}
              size="lg"
              fullWidth
              loading={updateMember.isPending}
              disabled={!editMemberName.trim() || updateMember.isPending}
              onPress={async () => {
                if (!group.data || !editMemberTarget) return;
                const cleanName = editMemberName.trim();
                const cleanEmail = isLocalMode ? '' : editMemberEmail.trim();
                if (!cleanName) {
                  notify('Name is required');
                  return;
                }
                if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                  notify('Enter a valid email address');
                  return;
                }
                const selectable = (group.data.expenses ?? []).filter((exp) => {
                  const hasShare = exp.shares.some((s) => s.memberId === editMemberTarget.id);
                  const anyPosted = exp.transactionId != null || exp.shares.some((s) => s.transactionId != null);
                  return hasShare || !anyPosted;
                });
                try {
                  const res = await updateMember.mutateAsync({
                    groupId: group.data.id,
                    memberId: editMemberTarget.id,
                    name: cleanName,
                    email: cleanEmail || null,
                    ...(cleanEmail && selectable.length > 0
                      ? { shareExpenseIds: shareExisting ? selectedShareExpenseIds : [] }
                      : {}),
                  });
                  setEditMemberTarget(null);
                  snackbar.show({
                    message:
                      res.linkedUserFound && res.invitedEmail
                        ? `Updated & invited ${res.invitedEmail}`
                        : 'Member updated',
                    tone: 'income',
                  });
                } catch (cause) {
                  notify(errorMessage(cause, 'Could not update member'));
                }
              }}
            />
          ) : undefined
        }
      >
        {editMemberTarget ? (() => {
          const cleanEmail = editMemberEmail.trim();
          const selectable = (group.data?.expenses ?? []).filter((exp) => {
            const hasShare = exp.shares.some((s) => s.memberId === editMemberTarget.id);
            const anyPosted = exp.transactionId != null || exp.shares.some((s) => s.transactionId != null);
            return hasShare || !anyPosted;
          });
          return (
            <View style={{ gap: space.md, paddingBottom: space.xl }}>
              <TextField
                label="Name"
                value={editMemberName}
                onChangeText={setEditMemberName}
                placeholder="Member name"
              />
              {!isLocalMode ? (
                <TextField
                  label="Email (fynd.money invite)"
                  value={editMemberEmail}
                  onChangeText={setEditMemberEmail}
                  placeholder="friend@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="email"
                />
              ) : null}
              {!isLocalMode && cleanEmail && selectable.length > 0 ? (
                <View style={{ gap: space.sm }}>
                  <Text variant="eyebrow" tone="muted">
                    SHARE EXISTING EXPENSES TO THEIR BOOKS?
                  </Text>
                  <View style={{ flexDirection: 'row', gap: space.xs }}>
                    <Chip
                      label="Choose expenses"
                      compact
                      selected={shareExisting}
                      onPress={() => {
                        setShareExisting(true);
                        if (selectedShareExpenseIds.length === 0) {
                          setSelectedShareExpenseIds(selectable.map((e) => e.id));
                        }
                      }}
                    />
                    <Chip
                      label="New expenses only"
                      compact
                      selected={!shareExisting}
                      onPress={() => setShareExisting(false)}
                    />
                  </View>
                  {shareExisting ? (
                    <View style={{ gap: space.xs }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text variant="caption" tone="muted">
                          {selectedShareExpenseIds.length} of {selectable.length} selected
                        </Text>
                        <View style={{ flexDirection: 'row', gap: space.sm }}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Select all shared expenses"
                            hitSlop={14}
                            onPress={() => setSelectedShareExpenseIds(selectable.map((e) => e.id))}
                            style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: space.xs }}
                          >
                            <Text variant="caption" color={colors.accent}>Select all</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Clear selected shared expenses"
                            hitSlop={14}
                            onPress={() => setSelectedShareExpenseIds([])}
                            style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: space.xs }}
                          >
                            <Text variant="caption" tone="muted">Clear</Text>
                          </Pressable>
                        </View>
                      </View>
                      <Card padding={0}>
                        {selectable.map((exp, idx) => {
                          const checked = selectedShareExpenseIds.includes(exp.id);
                          const share = exp.shares.find((s) => s.memberId === editMemberTarget.id);
                          return (
                            <ListItem
                              key={exp.id}
                              title={exp.description}
                              subtitle={`${new Date(exp.date).toLocaleDateString(locale, {
                                day: 'numeric',
                                month: 'short',
                              })} · ${exp.paidByName} paid ${symbol}${minorToDecimal(BigInt(exp.amountPaise), currency)}${
                                share
                                  ? ` · share ${symbol}${minorToDecimal(BigInt(share.amountPaise), currency)}`
                                  : ' · add to split'
                              }`}
                              icon={checked ? 'checkbox' : 'square-outline'}
                              iconTone={checked ? colors.primary : colors.mutedForeground}
                              divider={idx < selectable.length - 1}
                              onPress={() =>
                                setSelectedShareExpenseIds((prev) =>
                                  prev.includes(exp.id) ? prev.filter((eid) => eid !== exp.id) : [...prev, exp.id],
                                )
                              }
                            />
                          );
                        })}
                      </Card>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })() : null}
      </Sheet>

      <AccountPickerSheet
        visible={picker !== null}
        accounts={accounts}
        title={
          picker?.kind === 'categoryAccount'
            ? `${entryType.charAt(0) + entryType.slice(1).toLowerCase()} account`
            : picker?.kind === 'postShareCategory'
              ? 'Target account in your books'
              : picker?.kind === 'memberAccount'
                ? `Account for ${picker.memberName}`
                : picker?.kind === 'postShareCounter'
                  ? 'Counterparty person account'
                  : 'Choose account'
        }
        types={
          picker?.kind === 'categoryAccount'
            ? [entryType]
            : picker?.kind === 'postShareCategory'
              ? ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME']
              : ['ASSET', 'LIABILITY']
        }
        selectedId={
          picker?.kind === 'expenseAccount'
            ? accountId
            : picker?.kind === 'categoryAccount'
              ? categoryAccountId
              : picker?.kind === 'postShareBank'
                ? postShareAccountId
                : picker?.kind === 'postShareCategory'
                  ? postShareCategoryId
                  : picker?.kind === 'postShareCounter'
                    ? postShareCounterId
                    : picker?.kind === 'newMemberAccount'
                      ? memberAccountId
                      : picker?.kind === 'settleAccount'
                        ? settleAccountId
                        : null
        }
        onClose={() => setPicker(null)}
        onPick={(account) => {
          if (!picker) return;
          if (picker.kind === 'expenseAccount') setAccountId(account.id);
          else if (picker.kind === 'settleAccount') setSettleAccountId(account.id);
          else if (picker.kind === 'categoryAccount') setCategoryAccountId(account.id);
          else if (picker.kind === 'postShareBank') setPostShareAccountId(account.id);
          else if (picker.kind === 'postShareCategory') setPostShareCategoryId(account.id);
          else if (picker.kind === 'postShareCounter') setPostShareCounterId(account.id);
          else if (picker.kind === 'newMemberAccount') {
            setMemberAccountMode('existing');
            setMemberAccountId(account.id);
          } else if (picker.kind === 'memberAccount' && group.data) {
            void setMemberAccount
              .mutateAsync({ groupId: group.data.id, memberId: picker.memberId, accountId: account.id })
              .then(() => snackbar.show({ message: `Linked ${picker.memberName} to ${account.name}`, tone: 'income' }))
              .catch((cause) => notify(errorMessage(cause, 'Could not link account')));
          } else if (picker.kind === 'postSettlement' && group.data) {
            void postSettlement
              .mutateAsync({ groupId: group.data.id, settlementId: picker.settlement.id, accountId: account.id })
              .then(() => snackbar.show({ message: 'Settlement synced to your ledger', tone: 'income' }))
              .catch((cause) => notify(errorMessage(cause, 'Could not post settlement')));
          }
          setPicker(null);
        }}
        onCreate={async (input) => {
          try {
            return await addAccount.mutateAsync(input);
          } catch {
            return null;
          }
        }}
      />

      {(() => {
        const liveExpense = selectedExpense
          ? (group.data?.expenses.find((e) => e.id === selectedExpense.id) ?? selectedExpense)
          : null;
        if (!liveExpense) return null;
        const isIncome = liveExpense.entryType === 'INCOME';
        const iAmPayer = liveExpense.paidById === me?.id;
        const myShare = liveExpense.shares.find((s) => s.memberId === me?.id);
        const waitingOnMe =
          liveExpense.status === 'PENDING' &&
          liveExpense.approvals?.some((a) => a.memberId === me?.id && a.status === 'PENDING');
        const inMyBooks = Boolean(liveExpense.myShareTransactionId);
        const canAddToBooks =
          liveExpense.status !== 'PENDING' &&
          liveExpense.status !== 'REJECTED' &&
          !inMyBooks &&
          liveExpense.myShareSharedForBooks !== false &&
          (iAmPayer || (myShare ? Number(myShare.amountPaise) > 0 : false));
        const typeLabel = liveExpense.entryType
          ? liveExpense.entryType.charAt(0) + liveExpense.entryType.slice(1).toLowerCase()
          : 'Expense';
        const statusText = waitingOnMe
          ? 'Approval needed'
          : liveExpense.status === 'PENDING'
            ? 'Pending approval'
            : liveExpense.status === 'REJECTED'
              ? 'Rejected'
              : inMyBooks
                ? 'In your books'
                : canAddToBooks
                  ? 'Ready for books'
                  : 'History only';

        return (
          <Sheet
            visible={selectedExpense !== null}
            onClose={() => setSelectedExpense(null)}
            title={liveExpense.description}
            description={`${iAmPayer ? 'You' : liveExpense.paidByName} ${isIncome ? 'received' : 'paid'} · ${new Date(
              liveExpense.date,
            ).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}${
              liveExpense.category ? ` · ${liveExpense.category}` : ''
            }`}
            footer={
              <View style={{ gap: space.sm }}>
                {waitingOnMe ? (
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Reject"
                        variant="outline"
                        fullWidth
                        onPress={() => {
                          setSelectedExpense(null);
                          if (!group.data) return;
                          void respondToExpense
                            .mutateAsync({ groupId: group.data.id, expenseId: liveExpense.id, decision: 'REJECT' })
                            .then(() => snackbar.show({ message: 'Entry rejected', tone: 'default' }))
                            .catch((cause) => notify(errorMessage(cause, 'Could not reject')));
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Approve"
                        fullWidth
                        onPress={() => {
                          setSelectedExpense(null);
                          if (!group.data) return;
                          void respondToExpense
                            .mutateAsync({ groupId: group.data.id, expenseId: liveExpense.id, decision: 'APPROVE' })
                            .then(() => snackbar.show({ message: 'Entry approved', tone: 'income' }))
                            .catch((cause) => notify(errorMessage(cause, 'Could not approve')));
                        }}
                      />
                    </View>
                  </View>
                ) : canAddToBooks ? (
                  <Button
                    label="Add to books"
                    size="lg"
                    fullWidth
                    onPress={() => {
                      setSelectedExpense(null);
                      openPostShareSheet(liveExpense);
                    }}
                  />
                ) : null}
                <Button label="Close" variant="ghost" fullWidth onPress={() => setSelectedExpense(null)} />
                {liveExpense.status !== 'PENDING' ? (
                  <>
                    <Divider />
                    <Button
                      label="Remove"
                      variant="ghost"
                      icon="trash-outline"
                      accent={colors.expense}
                      fullWidth
                      onPress={() => {
                        setSelectedExpense(null);
                        if (!group.data) return;
                        void deleteExpense
                          .mutateAsync({ groupId: group.data.id, expenseId: liveExpense.id })
                          .then(() => snackbar.show({ message: `${liveExpense.description} removed`, tone: 'default' }))
                          .catch((cause) => notify(errorMessage(cause, 'Could not remove that entry')));
                      }}
                    />
                  </>
                ) : null}
              </View>
            }
          >
            <View style={{ gap: space.lg, paddingBottom: space.xl }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Chip label={typeLabel} compact />
                <Chip
                  label={statusText}
                  compact
                  selected={inMyBooks || canAddToBooks || waitingOnMe}
                />
              </View>

              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Card padding={space.md} style={{ flex: 1, gap: 2 }}>
                  <Text variant="eyebrow" tone="muted">
                    TOTAL AMOUNT
                  </Text>
                  <Money value={minor(liveExpense.amountPaise)} size="title" />
                </Card>
                <Card padding={space.md} style={{ flex: 1, gap: 2 }}>
                  <Text variant="eyebrow" tone="muted">
                    YOUR SHARE
                  </Text>
                  <Money value={minor(myShare?.amountPaise ?? '0')} size="title" />
                </Card>
              </View>

              <View style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted">
                  SPLIT BREAKDOWN ({liveExpense.shares.length})
                </Text>
                <Card padding={space.md} style={{ gap: space.sm }}>
                  {liveExpense.shares.map((share) => {
                    const member = group.data?.members.find((m) => m.id === share.memberId);
                    const isSelf = share.memberId === me?.id;
                    const isPayerRow = share.memberId === liveExpense.paidById;
                    return (
                      <View key={share.memberId} style={styles.memberRow}>
                        <View
                          style={[
                            styles.avatar,
                            { backgroundColor: isSelf ? colors.primarySoft : colors.surfaceStrong },
                          ]}
                        >
                          <Text variant="label" color={isSelf ? colors.primaryStrong : colors.foreground}>
                            {(member?.name ?? memberNameById(share.memberId)).charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text variant="body">
                            {member?.name ?? memberNameById(share.memberId)}
                            {isSelf ? ' (you)' : ''}
                          </Text>
                          <Text variant="caption" tone="muted">
                            {isPayerRow ? (isIncome ? 'Received' : 'Paid') : 'Share'}
                            {share.transactionId ? ' · In ledger' : share.shareForBooks === false ? ' · History only' : ''}
                          </Text>
                        </View>
                        <Money value={minor(share.amountPaise)} size="body" />
                      </View>
                    );
                  })}
                </Card>
              </View>

              {liveExpense.approvals && liveExpense.approvals.length > 0 ? (
                <View style={{ gap: space.xs }}>
                  <Text variant="eyebrow" tone="muted">
                    APPROVALS
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    {liveExpense.approvals.map((approval) => (
                      <Chip
                        key={approval.memberId}
                        label={`${approval.memberId === me?.id ? 'You' : memberNameById(approval.memberId)}: ${approval.status.toLowerCase()}`}
                        compact
                        selected={approval.status === 'APPROVED'}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.xs }}>
                  <Text variant="eyebrow" tone="muted">
                    RECEIPTS ({liveExpense.attachments?.length ?? 0})
                  </Text>
                  {(liveExpense.attachments?.length ?? 0) < 10 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <Chip
                        label="Camera"
                        icon="camera-outline"
                        compact
                        onPress={() => void handlePickExpenseReceipts(liveExpense.id, 'camera')}
                      />
                      <Chip
                        label="Attach"
                        icon="attach-outline"
                        compact
                        onPress={() => void handlePickExpenseReceipts(liveExpense.id)}
                      />
                    </View>
                  ) : null}
                </View>
                {(liveExpense.attachments?.length ?? 0) > 0 ? (
                  <View style={{ gap: space.xs }}>
                    {liveExpense.attachments!.map((att) => (
                      <Card key={att.id} padding={space.md}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                          <Pressable
                            onPress={() => void handleOpenSplitReceipt(att)}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}
                          >
                            <Ionicons name="document-attach-outline" size={18} color={colors.primary} />
                            <View style={{ flex: 1 }}>
                              <Text variant="body" numberOfLines={1}>
                                {att.filename}
                              </Text>
                              <Text variant="caption" tone="muted">
                                {formatFileBytes(att.sizeBytes)} · Tap to preview
                              </Text>
                            </View>
                          </Pressable>
                          {(att.uploadedByMe || isOwner) && group.data ? (
                            <IconButton
                              icon="trash-outline"
                              color={colors.expense}
                              label={`Remove ${att.filename}`}
                              onPress={() =>
                                void removeReceipt.mutateAsync({
                                  groupId: group.data!.id,
                                  expenseId: liveExpense.id,
                                  attachmentId: att.id,
                                })
                              }
                            />
                          ) : null}
                        </View>
                      </Card>
                    ))}
                  </View>
                ) : (
                  <Text variant="caption" tone="muted">
                    No receipts attached yet.
                  </Text>
                )}
              </View>
            </View>
          </Sheet>
        );
      })()}

      <Dialog
        visible={confirmDeleteGroup}
        onClose={() => setConfirmDeleteGroup(false)}
        title={
          isOwner
            ? `Delete ${group.data?.name ?? 'this group'}?`
            : `Remove ${group.data?.name ?? 'this group'}?`
        }
        message={
          isOwner
            ? 'Expenses, shares and settlements in this group are removed. Any transactions already posted to your ledger stay untouched in your books.'
            : 'Removes this group from your list. Any transactions already posted to your ledger stay untouched in your books.'
        }
        actions={[
          { label: 'Keep', onPress: () => setConfirmDeleteGroup(false) },
          {
            label: isOwner ? 'Delete' : 'Remove',
            variant: 'danger',
            onPress: async () => {
              if (!group.data) return;
              const name = group.data.name;
              try {
                await deleteGroup.mutateAsync(group.data.id);
                setConfirmDeleteGroup(false);
                snackbar.show({ message: `${name} removed`, tone: 'default' });
                router.back();
              } catch (cause) {
                setConfirmDeleteGroup(false);
                notify(errorMessage(cause, 'Could not remove that group'));
              }
            },
          },
        ]}
      />

      <Dialog
        visible={toRemove !== null}
        onClose={() => setToRemove(null)}
        title={`Remove ${toRemove?.name ?? 'this person'}?`}
        message="Their shares stay in the history but they drop out of future splits."
        actions={[
          { label: 'Keep', onPress: () => setToRemove(null) },
          {
            label: 'Remove',
            variant: 'danger',
            onPress: async () => {
              if (!group.data || !toRemove) return;
              try {
                await removeMember.mutateAsync({ groupId: group.data.id, memberId: toRemove.id });
                snackbar.show({ message: `${toRemove.name} removed`, tone: 'default' });
              } catch (cause) {
                notify(errorMessage(cause, 'Could not remove that person'));
              } finally {
                setToRemove(null);
              }
            },
          },
        ]}
      />

      {(() => {
        const sheetExpense = group.data?.expenses.find((e) => e.id === receiptsSheetExpenseId) ?? null;
        return (
          <Sheet
            visible={sheetExpense !== null}
            onClose={() => setReceiptsSheetExpenseId(null)}
            title={sheetExpense ? `Receipts · ${sheetExpense.description}` : 'Receipts'}
            description="Visible to everyone in the group and automatically linked to members' posted transactions."
            footer={
              !attachmentsBlocked && sheetExpense && (sheetExpense.attachments?.length ?? 0) < 10 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button
                    label="Take photo"
                    variant="outline"
                    icon="camera-outline"
                    disabled={busy || uploadAttachment.isPending || attachReceipts.isPending}
                    onPress={() => void handlePickExpenseReceipts(sheetExpense.id, 'camera')}
                    size="lg"
                    style={{ flex: 1, minWidth: 132 }}
                  />
                  <Button
                    label={busy || uploadAttachment.isPending || attachReceipts.isPending ? 'Uploading…' : 'Photo / PDF'}
                    icon="attach-outline"
                    loading={busy || uploadAttachment.isPending || attachReceipts.isPending}
                    onPress={() => void handlePickExpenseReceipts(sheetExpense.id)}
                    size="lg"
                    style={{ flex: 1, minWidth: 132 }}
                  />
                </View>
              ) : undefined
            }
          >
            <View style={{ gap: space.sm, paddingBottom: space.xl }}>
              {sheetExpense?.attachments && sheetExpense.attachments.length > 0 ? (
                sheetExpense.attachments.map((att) => (
                  <Card key={att.id} padding={space.md} variant="outline" style={{ gap: space.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                      <Pressable
                        onPress={() => void handleOpenSplitReceipt(att)}
                        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}
                      >
                        {openingReceiptId === att.id ? (
                          <SparkPulse size="sm" color={colors.primary} />
                        ) : (
                          <Ionicons name="document-attach-outline" size={20} color={colors.primary} />
                        )}
                        <View style={{ flex: 1 }}>
                          <Text variant="body" numberOfLines={1}>
                            {att.filename}
                          </Text>
                          <Text variant="caption" tone="muted">
                            {formatFileBytes(att.sizeBytes)} · Tap to preview
                          </Text>
                        </View>
                      </Pressable>
                      {(att.uploadedByMe || isOwner) && group.data ? (
                        <IconButton
                          icon="trash-outline"
                          label={`Remove ${att.filename}`}
                          onPress={() =>
                            void removeReceipt.mutateAsync({
                              groupId: group.data!.id,
                              expenseId: sheetExpense.id,
                              attachmentId: att.id,
                            })
                          }
                        />
                      ) : null}
                    </View>
                  </Card>
                ))
              ) : (
                <Text variant="body" tone="muted">
                  No receipts attached yet.
                </Text>
              )}
            </View>
          </Sheet>
        );
      })()}

      <ReceiptPreviewModal
        visible={previewReceiptImage !== null}
        uri={previewReceiptImage?.uri ?? null}
        title={previewReceiptImage?.attachment.filename ?? 'Receipt preview'}
        onShare={
          previewReceiptImage
            ? () => void shareOrOpenAttachment(previewReceiptImage.attachment)
            : undefined
        }
        onClose={() => setPreviewReceiptImage(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  remove: { paddingHorizontal: space.xs, paddingVertical: 4 },
  transfer: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
});
