import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateLedgerCaches } from '../lib/query-keys';
import api from '../lib/api';
import { toast } from 'sonner';

const CANCELLED_CONFIRM = Symbol('cancelled_confirm');

function makeCancelledError() {
  return Object.assign(new Error('Cancelled'), { [CANCELLED_CONFIRM]: true });
}

function isCancelledError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as Record<symbol, unknown>)[CANCELLED_CONFIRM]);
}

function formatOverdraftMessage(error: unknown): string {
  const data = (
    error as {
      response?: {
        data?: {
          error?: string;
          message?: string;
          warnings?: { accountName?: string; balanceAfterPaise?: string }[];
        };
      };
    }
  )?.response?.data;
  const first = data?.warnings?.[0];
  if (first?.accountName && first.balanceAfterPaise) {
    const formatted = (Number(first.balanceAfterPaise) / 100).toLocaleString('en-IN', {
      style: 'currency',
      currency: 'INR',
    });
    return `${first.accountName} will go to ${formatted} after this entry. Post anyway?`;
  }
  return data?.error ?? data?.message ?? 'This entry would take a cash or bank account below zero. Post anyway?';
}

async function postWithLedgerConfirm<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const flags: { confirmOverdraft?: boolean; confirmLargeAmount?: boolean } = {};
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await api.post(url, { ...body, ...flags });
      return res.data.data as T;
    } catch (error) {
      const data = (error as { response?: { data?: { code?: string; error?: string; message?: string } } })?.response
        ?.data;
      if (data?.code === 'OVERDRAFT_CONFIRMATION_REQUIRED' && !flags.confirmOverdraft) {
        const ok = window.confirm(`Account will go below zero\n\n${formatOverdraftMessage(error)}`);
        if (!ok) throw makeCancelledError();
        flags.confirmOverdraft = true;
        continue;
      }
      if (data?.code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED' && !flags.confirmLargeAmount) {
        const msg = data.error ?? data.message ?? 'This entry moves ₹10 lakh or more. Post anyway?';
        const ok = window.confirm(`Confirm large amount\n\n${msg}`);
        if (!ok) throw makeCancelledError();
        flags.confirmLargeAmount = true;
        continue;
      }
      throw error;
    }
  }
  throw new Error('Could not complete request after confirmation');
}

export type SplitPostingMode = 'AUTO' | 'DRAFT' | 'APPROVE';
export type SplitEntryType = 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'INCOME';

export interface SplitMemberBalance {
  id: string;
  name: string;
  email: string | null;
  isMe: boolean;
  userId: string | null;
  status: 'ACTIVE' | 'INVITED' | 'DECLINED';
  invitedAt?: string | null;
  postAccountId: number | null;
  /// The account in the owner's books that tracks this person.
  accountId: number | null;
  /// The account in the current viewer's books that tracks this person.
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
  postingMode: SplitPostingMode;
  isOwner: boolean;
  memberCount: number;
  expenseCount: number;
  totalPaise: string;
  myNetPaise: string;
  updatedAt: string;
}

export interface SplitInvite {
  memberId: string;
  groupId: string;
  groupName: string;
  emoji: string | null;
  invitedByName: string;
  invitedAt: string;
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
  accountId: number | null;
  categoryAccountId: number | null;
  paidById: string;
  paidByName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  transactionId: number | null;
  myShareTransactionId: number | null;
  mySharePaise: string | null;
  myShareSharedForBooks?: boolean;
  attachments?: SplitExpenseAttachment[];
  approvals: { memberId: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' }[];
  shares: { memberId: string; amountPaise: string; transactionId: number | null; shareForBooks?: boolean }[];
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
  postingMode: SplitPostingMode;
  crossNetEnabled?: boolean;
  isOwner: boolean;
  myMemberId: string | null;
  myPostAccountId: number | null;
  members: SplitMemberBalance[];
  invited: { id: string; name: string; email: string | null }[];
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
    accountId: number | null;
    transactionId: number | null;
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
  invalidateLedgerCaches(queryClient);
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
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not create that group'),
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
        toast.success('Invitation declined');
        return;
      }
      const unposted = data.unpostedSharedCount ?? 0;
      toast.success(
        unposted > 0
          ? `Joined the group - ${unposted} existing shared ${unposted === 1 ? 'expense is' : 'expenses are'} ready to post to your books`
          : 'Joined the group'
      );
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not answer that invitation'),
  });
}

export function useInviteByEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, email }: { groupId: string; email: string }) => {
      const res = await api.post(`/splits/groups/${groupId}/invites`, { email });
      return res.data.data as SplitGroupDetail & {
        inviteStatus?: 'group_invite_sent' | 'fynd_invite_sent';
        invitedEmail?: string;
      };
    },
    onSuccess: (data) => {
      invalidate(queryClient);
      if (data.inviteStatus === 'fynd_invite_sent') {
        toast.success(`Invited ${data.invitedEmail ?? 'them'} to join fynd.money first - group invite sends automatically once they join.`);
      } else {
        toast.success(`Invitation sent to ${data.invitedEmail ?? 'member'}`);
      }
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not send that invitation'),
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
    onSuccess: () => {
      invalidate(queryClient);
      toast.success('Group updated');
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not update that group'),
  });
}

export function useSetSplitPostAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, accountId }: { groupId: string; accountId: number }) => {
      const res = await api.post(`/splits/groups/${groupId}/post-account`, { accountId });
      return res.data.data as SplitGroupDetail;
    },
    onSuccess: () => {
      invalidate(queryClient);
      toast.success('Posting account saved');
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not save that account'),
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
    onSuccess: (data, variables) => {
      invalidate(queryClient);
      toast.success(variables.decision === 'APPROVE' ? 'Expense approved' : 'Expense rejected');
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      return data;
    },
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      toast.error(error?.response?.data?.error ?? 'Could not record that answer');
    },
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
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) =>
      toast.error(error?.response?.data?.error ?? 'Could not add that person'),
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
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not link that account'),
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
    onSuccess: (data) => {
      invalidate(queryClient);
      if (data.linkedUserFound && data.invitedEmail) {
        toast.success(`Saved & sent group invite to ${data.invitedEmail}`);
      } else if (data.joinInviteSent && data.invitedEmail) {
        toast.success(`Saved & invited ${data.invitedEmail} to join fynd.money first`);
      } else {
        toast.success('Member updated');
      }
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not update that member'),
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
      toast.error(error?.response?.data?.error ?? 'Could not remove that person'),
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
      /// The account the bill was paid from, in the owner's books.
      accountId?: number | null;
      /// The expense account the owner's own share debits.
      categoryAccountId?: number | null;
      /// Immediately post the creator's own entry in DRAFT mode.
      postMine?: boolean;
      /// Uploaded receipt Attachment IDs to attach to this shared entry.
      attachmentIds?: string[];
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/expenses`, payload);
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      toast.error(error?.response?.data?.error ?? 'Could not add that expense');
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
      toast.success('Receipt attached to shared expense');
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not attach receipt'),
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
      toast.success('Receipt removed from shared expense');
    },
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not remove receipt'),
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
    onError: (error: any) => toast.error(error?.response?.data?.error ?? 'Could not delete that expense'),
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
      /** Enter the payment in the books instead of only settling the group. */
      post?: boolean;
      accountId?: number | null;
      applyCrossNet?: boolean;
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(`/splits/groups/${groupId}/settlements`, payload);
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      toast.error(error?.response?.data?.error ?? 'Could not record that payment');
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
      toast.error(error?.response?.data?.error ?? 'Could not apply cross-net adjustment');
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
      toast.error(error?.response?.data?.error ?? 'Could not post cross-net adjustment');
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
      accountId?: number | null;
    }) => {
      return postWithLedgerConfirm<SplitGroupDetail>(
        `/splits/groups/${groupId}/settlements/${settlementId}/post`,
        accountId ? { accountId } : {}
      );
    },
    onSuccess: () => invalidate(queryClient),
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      toast.error(error?.response?.data?.error ?? 'Could not add that payment to your books');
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
      /** Only needed when you paid: a share someone else fronted credits them instead. */
      accountId?: number | null;
      /** Expense category account in the caller's own books. */
      categoryAccountId?: number | null;
      /** Person/counterparty account in the caller's own books (for non-payers). */
      counterAccountId?: number | null;
      description?: string;
      date?: string;
    }) => {
      const payload: Record<string, unknown> = {};
      if (accountId != null) payload.accountId = accountId;
      if (categoryAccountId != null) payload.categoryAccountId = categoryAccountId;
      if (counterAccountId != null) payload.counterAccountId = counterAccountId;
      if (description) payload.description = description;
      if (date) payload.date = date;
      return postWithLedgerConfirm<{ transactionId: number; amountPaise: string }>(
        `/splits/groups/${groupId}/expenses/${expenseId}/post`,
        payload
      );
    },
    onSuccess: () => {
      invalidate(queryClient);
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (error: any) => {
      if (isCancelledError(error)) return;
      toast.error(error?.response?.data?.error ?? 'Could not post that share');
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
    onError: () => toast.error('Could not delete that group'),
  });
}
