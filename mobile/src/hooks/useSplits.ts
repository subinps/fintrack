import { Alert } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { showGlobalAlert } from '../context/AlertContext';
import api from '../lib/api';
import { formatPaise } from '../lib/money';
import { errorCode, errorMessage, notify, notifyError } from '../lib/notify';

const CANCELLED_CONFIRM = Symbol('cancelled_confirm');

function makeCancelledError() {
  return Object.assign(new Error('Cancelled'), { [CANCELLED_CONFIRM]: true });
}

function isCancelledError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as Record<symbol, unknown>)[CANCELLED_CONFIRM]);
}

function confirmLedgerPrompt(title: string, message: string, confirmLabel = 'Proceed anyway'): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const buttons = [
      { text: 'Go back', style: 'cancel' as const, onPress: () => finish(false) },
      { text: confirmLabel, style: 'default' as const, onPress: () => finish(true) },
    ];
    if (!showGlobalAlert(title, message, buttons)) {
      Alert.alert(title, message, buttons, {
        cancelable: true,
        onDismiss: () => finish(false),
      });
    }
  });
}

function formatOverdraftMessage(error: unknown): string {
  const warnings = (
    error as { response?: { data?: { warnings?: { accountName?: string; balanceAfterPaise?: string }[] } } }
  )?.response?.data?.warnings;
  const first = warnings?.[0];
  if (first?.accountName && first.balanceAfterPaise) {
    try {
      return `${first.accountName} will go to ${formatPaise(BigInt(first.balanceAfterPaise))} after this entry. Post anyway?`;
    } catch {
      // fall through to generic server message
    }
  }
  return errorMessage(error, 'This entry would take a cash or bank account below zero. Post anyway?');
}

async function postWithLedgerConfirm<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const flags: { confirmOverdraft?: boolean; confirmLargeAmount?: boolean } = {};
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await api.post(url, { ...body, ...flags });
      return res.data.data as T;
    } catch (error) {
      const code = errorCode(error);
      if (code === 'OVERDRAFT_CONFIRMATION_REQUIRED' && !flags.confirmOverdraft) {
        const ok = await confirmLedgerPrompt('Account will go below zero', formatOverdraftMessage(error));
        if (!ok) throw makeCancelledError();
        flags.confirmOverdraft = true;
        continue;
      }
      if (code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED' && !flags.confirmLargeAmount) {
        const ok = await confirmLedgerPrompt(
          'Confirm large amount',
          errorMessage(error, 'This entry moves ₹10 lakh or more. Post anyway?'),
        );
        if (!ok) throw makeCancelledError();
        flags.confirmLargeAmount = true;
        continue;
      }
      throw error;
    }
  }
  throw new Error('Could not complete request after confirmation');
}

export type SplitPostingMode = 'DRAFT' | 'AUTO' | 'APPROVE';
export type SplitEntryType = 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'INCOME';

export interface SplitInvite {
  memberId: string;
  groupId: string;
  groupName: string;
  emoji: string | null;
  invitedByName: string;
  invitedAt: string;
}

export interface SplitMemberBalance {
  id: string;
  name: string;
  email: string | null;
  isMe: boolean;
  userId?: string | null;
  status?: 'ACTIVE' | 'INVITED' | 'DECLINED';
  invitedAt?: string | null;
  postAccountId?: number | null;
  accountId: number | null;
  myCounterAccountId?: number | null;
  paidPaise: string;
  owedPaise: string;
  settledPaise: string;
  netPaise: string;
}

export interface SplitTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amountPaise: string;
}

export interface SplitGroupSummary {
  id: string;
  name: string;
  emoji: string | null;
  postingMode?: SplitPostingMode;
  isOwner?: boolean;
  memberCount: number;
  expenseCount: number;
  totalPaise: string;
  myNetPaise: string;
  updatedAt: string;
}

export interface SplitExpenseAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
  uploadedByMe: boolean;
}

export interface SplitExpense {
  id: string;
  entryType?: SplitEntryType;
  description: string;
  amountPaise: string;
  date: string;
  category: string | null;
  accountId?: number | null;
  categoryAccountId?: number | null;
  paidById: string;
  paidByName: string;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  transactionId: number | null;
  myShareTransactionId?: number | null;
  mySharePaise?: string | null;
  myShareSharedForBooks?: boolean;
  attachments?: SplitExpenseAttachment[];
  approvals?: { memberId: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' }[];
  shares: { memberId: string; amountPaise: string; transactionId?: number | null; shareForBooks?: boolean }[];
}

export interface CrossNetHop {
  fromId: string;
  fromName: string;
  viaId: string;
  viaName: string;
  toId: string;
  toName: string;
  amountPaise: string;
}

export interface CrossNetAdjustmentLine {
  counterMemberId: string;
  counterMemberName: string;
  deltaPaise: string;
}

export interface SplitAppliedAdjustment {
  id: string;
  date: string;
  note: string;
  explanation: string;
  hops: CrossNetHop[];
  myLines: CrossNetAdjustmentLine[];
  myTransactionId: number | null;
  canPostToBooks: boolean;
}

export interface SplitCrossNetInfo {
  enabled: boolean;
  needsAdjustment: boolean;
  directTransfers: SplitTransfer[];
  netTransfers: SplitTransfer[];
  memberNets: { memberId: string; name: string; netPaise: string; breakdown: string }[];
  hops: CrossNetHop[];
  explanation: string[];
  myAdjustmentLines: CrossNetAdjustmentLine[];
  appliedAdjustments: SplitAppliedAdjustment[];
}

export interface SplitGroupDetail {
  id: string;
  name: string;
  emoji: string | null;
  postingMode?: SplitPostingMode;
  crossNetEnabled?: boolean;
  isOwner?: boolean;
  myMemberId?: string;
  myPostAccountId?: number | null;
  members: SplitMemberBalance[];
  invited?: { id: string; name: string; email: string | null }[];
  transfers: SplitTransfer[];
  totalPaise: string;
  expenses: SplitExpense[];
  settlements: {
    id: string;
    fromId: string;
    toId: string;
    amountPaise: string;
    date: string;
    note: string | null;
    accountId?: number | null;
    transactionId?: number | null;
    myTransactionId?: number | null;
    canPostToBooks?: boolean;
  }[];
  crossNet?: SplitCrossNetInfo | null;
}

export interface SplitPerson {
  accountId: number;
  memberId: string;
  myMemberId?: string | null;
  name: string;
  email: string | null;
  groupId: string;
  groupName: string;
  balancePaise: string;
  nature: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED';
  transactionCount: number;
}

const invalidate = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['splits'] });
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['netWorth'] });
};

export function useSplitGroups() {
  return useQuery<SplitGroupSummary[]>({
    queryKey: ['splits', 'groups'],
    queryFn: async () => {
      const res = await api.get('/splits/groups');
      return res.data.data ?? [];
    },
  });
}

export function useSplitGroup(id: string | null) {
  return useQuery<SplitGroupDetail>({
    queryKey: ['splits', 'group', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await api.get(`/splits/groups/${id}`);
      return res.data.data;
    },
  });
}

export function useSplitPeople(enabled = true) {
  return useQuery<SplitPerson[]>({
    queryKey: ['splits', 'people'],
    enabled,
    queryFn: async () => {
      const res = await api.get('/splits/people');
      return res.data.data ?? [];
    },
  });
}

export function useCreateSplitGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      name: string;
      emoji?: string;
      postingMode?: SplitPostingMode;
      members: { name?: string; email?: string | null; accountId?: number | null; createAccount?: boolean }[];
    }) => {
      const res = await api.post('/splits/groups', payload);
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: () => notifyError('Could not create that group'),
  });
}

export function useAddSplitMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      name,
      email,
      accountId,
      createAccount,
    }: {
      groupId: string;
      name: string;
      email?: string | null;
      accountId?: number | null;
      createAccount?: boolean;
    }) => {
      const res = await api.post(`/splits/groups/${groupId}/members`, { name, email, accountId, createAccount });
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (error: any) =>
      notifyError(error?.response?.data?.error ?? 'Could not add that person'),
  });
}

export function useSetMemberAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      memberId,
      accountId,
    }: {
      groupId: string;
      memberId: string;
      accountId?: number | null;
    }) => {
      const res = await api.post(`/splits/groups/${groupId}/members/${memberId}/account`, {
        accountId: accountId ?? null,
        createAccount: accountId == null,
      });
      return res.data.data as { accountId: number | null };
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not link that account'),
  });
}

export function useSplitInvites(enabled = true) {
  return useQuery<SplitInvite[]>({
    queryKey: ['splits', 'invites'],
    enabled,
    queryFn: async () => {
      const res = await api.get('/splits/invites');
      return res.data.data ?? [];
    },
  });
}

export function useRespondToInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, accept }: { groupId: string; accept: boolean }) => {
      const res = await api.post(`/splits/invites/${groupId}/respond`, { accept });
      return res.data.data as { joined: boolean; unpostedSharedCount?: number };
    },
    onSuccess: (data) => {
      invalidate(queryClient);
      if (!data.joined) {
        notify('Invitation declined');
        return;
      }
      const unposted = data.unpostedSharedCount ?? 0;
      notify(
        unposted > 0
          ? `Joined group - ${unposted} existing shared ${unposted === 1 ? 'expense' : 'expenses'} ready to post`
          : 'Joined the group',
      );
    },
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not answer that invitation'),
  });
}

export function useUpdateSplitGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      ...payload
    }: { groupId: string; name?: string; emoji?: string | null; postingMode?: SplitPostingMode; crossNetEnabled?: boolean }) => {
      const res = await api.patch(`/splits/groups/${groupId}`, payload);
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not update group settings'),
  });
}

export function useUpdateSplitMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      memberId,
      name,
      email,
      shareExpenseIds,
    }: {
      groupId: string;
      memberId: string;
      name?: string;
      email?: string | null;
      shareExpenseIds?: string[];
    }) => {
      const res = await api.patch(`/splits/groups/${groupId}/members/${memberId}`, {
        ...(name !== undefined ? { name } : {}),
        ...(email !== undefined ? { email } : {}),
        ...(shareExpenseIds !== undefined ? { shareExpenseIds } : {}),
      });
      return res.data.data as SplitGroupDetail & {
        linkedUserFound?: boolean;
        joinInviteSent?: boolean;
        invitedEmail?: string | null;
      };
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not update that member'),
  });
}

export function useRemoveSplitMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, memberId }: { groupId: string; memberId: string }) => {
      const res = await api.delete(`/splits/groups/${groupId}/members/${memberId}`);
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) =>
      notifyError(error?.response?.data?.error ?? 'Could not remove that person'),
  });
}

export function useAddSplitExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      ...payload
    }: {
      groupId: string;
      entryType?: SplitEntryType;
      description: string;
      amountPaise: string;
      paidById: string;
      memberIds?: string[];
      shares?: { memberId: string; amountPaise: string }[];
      date?: string;
      category?: string;
      accountId?: number | null;
      categoryAccountId?: number | null;
      postMine?: boolean;
      attachmentIds?: string[];
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/expenses`, payload);
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not add that expense');
    },
  });
}

export function useAttachExpenseReceipts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      expenseId,
      attachmentIds,
    }: {
      groupId: string;
      expenseId: string;
      attachmentIds: string[];
    }) => {
      const res = await api.post(`/splits/groups/${groupId}/expenses/${expenseId}/attachments`, {
        attachmentIds,
      });
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not attach receipt'),
  });
}

export function useRemoveExpenseReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      expenseId,
      attachmentId,
    }: {
      groupId: string;
      expenseId: string;
      attachmentId: string;
    }) => {
      const res = await api.delete(`/splits/groups/${groupId}/expenses/${expenseId}/attachments/${attachmentId}`);
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not remove receipt'),
  });
}

export function useDeleteSplitExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, expenseId }: { groupId: string; expenseId: string }) => {
      const res = await api.delete(`/splits/groups/${groupId}/expenses/${expenseId}`);
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => notifyError(error?.response?.data?.error ?? 'Could not delete that expense'),
  });
}

export function useAddSplitSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      ...payload
    }: {
      groupId: string;
      fromId: string;
      toId: string;
      amountPaise: string;
      note?: string;
      post?: boolean;
      accountId?: number | null;
      applyCrossNet?: boolean;
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/settlements`, payload);
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not record that payment');
    },
  });
}

export function useApplyCrossNetSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, postToBooks = true }: { groupId: string; postToBooks?: boolean }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/cross-net/apply`, { postToBooks });
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not apply cross-net adjustment');
    },
  });
}

export function usePostAdjustmentToBooks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, adjustmentId }: { groupId: string; adjustmentId: string }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/adjustments/${adjustmentId}/post`, {});
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not post cross-net adjustment');
    },
  });
}

export function usePostSplitSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      settlementId,
      accountId,
    }: {
      groupId: string;
      settlementId: string;
      accountId?: number;
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(
        `/splits/groups/${groupId}/settlements/${settlementId}/post`,
        accountId !== undefined ? { accountId } : {},
      );
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not post that payment');
    },
  });
}

export function useRespondToExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      expenseId,
      decision,
    }: {
      groupId: string;
      expenseId: string;
      decision: 'APPROVE' | 'REJECT';
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/expenses/${expenseId}/respond`, { decision });
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not record response');
    },
  });
}

export function usePostSplitShare() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      groupId,
      expenseId,
      accountId,
      categoryAccountId,
      counterAccountId,
      description,
      date,
    }: {
      groupId: string;
      expenseId: string;
      accountId?: number;
      categoryAccountId?: number;
      counterAccountId?: number;
      description?: string;
      date?: string;
    }) => {
      const payload: Record<string, unknown> = {};
      if (accountId !== undefined) payload.accountId = accountId;
      if (categoryAccountId !== undefined) payload.categoryAccountId = categoryAccountId;
      if (counterAccountId !== undefined) payload.counterAccountId = counterAccountId;
      if (description) payload.description = description;
      if (date) payload.date = date;
      return postWithLedgerConfirm<{ transactionId: number; amountPaise: string }>(
        `/splits/groups/${groupId}/expenses/${expenseId}/post`,
        payload,
      );
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      notifyError(error?.response?.data?.error ?? 'Could not post that share');
    },
  });
}

export function useDeleteSplitGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (groupId: string) => {
      await api.delete(`/splits/groups/${groupId}`);
    },
    onSuccess: () => invalidate(queryClient),
    onError: () => notifyError('Could not delete that group'),
  });
}
