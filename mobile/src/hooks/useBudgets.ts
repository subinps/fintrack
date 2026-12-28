import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';

export type Pace = 'ON_TRACK' | 'WATCH' | 'OVER';
export type BudgetPeriod = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM';
export type BudgetType = 'FIXED' | 'PERCENT_INCOME' | 'ZERO_BASED' | 'ENVELOPE';

export interface BudgetItemStatus {
  id: string;
  name: string;
  accountId: number | null;
  accountName: string | null;
  accountIds?: number[];
  accountNames?: string[];
  categoryKeys?: string[];
  categoryNames?: string[];
  tag: string | null;
  amountPaise: string;
  percent: number | null;
  limitPaise: string;
  spentPaise: string;
  rolloverPaise: string;
  remainingPaise: string;
  percentUsed: number;
  dailyAllowancePaise: string;
  projectedSpendPaise: string;
  upcomingPaise: string;
  pace: Pace;
  alertAt: number[];
  parentId: string | null;
  children: BudgetItemStatus[];
}

export interface BudgetStatus {
  id: string;
  name: string;
  period: BudgetPeriod;
  type: BudgetType;
  rollover: boolean;
  rolloverCapPaise: string | null;
  startDate: string;
  endDate: string | null;
  periodStart: string;
  periodEnd: string;
  daysLeft: number;
  totalLimitPaise: string;
  totalSpentPaise: string;
  totalRemainingPaise: string;
  percentUsed: number;
  rolloverPaise: string;
  incomePaise: string;
  unallocatedPaise: string | null;
  projectedOverspendPaise: string;
  pace: Pace;
  items: BudgetItemStatus[];
}

export interface SafeToSpend {
  liquidPaise: string;
  reservedBudgetPaise: string;
  upcomingBillsPaise: string;
  debtDuesPaise: string;
  safeToSpendPaise: string;
  horizonDays: number;
}

export interface BudgetSummary {
  month: string;
  incomePaise: string;
  expensePaise: string;
  savingsPaise: string;
  savingsRate: number;
  previousExpensePaise: string;
  expenseChangePercent: number | null;
  topCategories: { name: string; accountId: number; spentPaise: string }[];
  unbudgeted: { name: string; accountId: number; spentPaise: string }[];
}

export interface BudgetAlertEntry {
  id: string;
  itemId: string;
  itemName: string | null;
  budgetName: string;
  threshold: number;
  periodStart: string;
  createdAt: string;
}

export interface GoalMember {
  id: string;
  email: string;
  name: string | null;
  userId: string | null;
  role: 'OWNER' | 'MEMBER';
  status: 'INVITED' | 'ACTIVE' | 'DECLINED';
  isMe: boolean;
  contributedPaise: string;
  sharePercent: number;
}

export interface GoalInvite {
  memberId: string;
  goalId: string;
  goalName: string;
  targetAmount: string;
  targetDate: string | null;
  ownerName: string;
  ownerEmail: string;
  invitedAt: string;
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: string;
  targetDate: string | null;
  linkedAccountId: number | null;
  linkedAccountName: string | null;
  recurringRuleId: string | null;
  savedPaise: string;
  progressPaise: string;
  remainingPaise: string;
  percentComplete: number;
  monthsLeft: number | null;
  requiredMonthlyPaise: string | null;
  status: 'ON_TRACK' | 'BEHIND' | 'DONE';
  notes: string | null;
  createdAt: string;
  isShared?: boolean;
  isOwner?: boolean;
  memberCount?: number;
  members?: GoalMember[];
}

export interface GoalHistoryEntry {
  date: string;
  amountPaise: string;
  source: 'ledger' | 'manual' | 'opening' | 'shared';
  label: string;
  contributorName?: string | null;
  isMe?: boolean;
}

export interface GoalDetail extends Goal {
  history: GoalHistoryEntry[];
  series: { month: string; label: string; cumulativePaise: string }[];
  untrackedPaise: string;
  pacePaise?: string;
  projectedDate?: string | null;
}

export interface BudgetTemplate {
  id: string;
  name: string;
  description: string;
  type: BudgetType;
  items: { name: string; percent: number }[];
}

export type BudgetItemPayload = {
  name?: string | null;
  accountId?: number | null;
  accountIds?: number[];
  categoryKeys?: string[];
  tag?: string | null;
  amountPaise?: string;
  percent?: number | null;
  parentId?: string | null;
  alertAt?: number[];
};

export type BudgetPayload = {
  name: string;
  period: BudgetPeriod;
  type: BudgetType;
  startDate: string;
  endDate?: string | null;
  rollover?: boolean;
  rolloverCapPaise?: string | null;
  notes?: string | null;
  items?: BudgetItemPayload[];
};

const invalidate = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['goals'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['notifications'] });
};

export function useBudgets() {
  return useQuery<BudgetStatus[]>({
    queryKey: ['budgets'],
    // Local mode answers with no body; an empty list keeps the screen on its empty state
    // instead of surfacing React Query's "data cannot be undefined" error.
    queryFn: async () => ((await api.get('/budgets')).data.data ?? []) as BudgetStatus[],
  });
}

export function useBudgetSummary() {
  return useQuery<BudgetSummary>({
    queryKey: ['budgets', 'summary'],
    queryFn: async () => (await api.get('/budgets/summary')).data.data as BudgetSummary,
  });
}

export function useSafeToSpend(days = 30) {
  return useQuery<SafeToSpend>({
    queryKey: ['budgets', 'safe-to-spend', days],
    queryFn: async () =>
      ((await api.get('/budgets/safe-to-spend', { params: { days } })).data.data ?? {
        liquidPaise: '0',
        reservedBudgetPaise: '0',
        upcomingBillsPaise: '0',
        debtDuesPaise: '0',
        safeToSpendPaise: '0',
        horizonDays: days,
      }) as SafeToSpend,
  });
}

export function useBudgetAlerts() {
  return useQuery<BudgetAlertEntry[]>({
    queryKey: ['budgets', 'alerts'],
    queryFn: async () => (await api.get('/budgets/alerts')).data.data as BudgetAlertEntry[],
  });
}

export function useBudgetTemplates() {
  return useQuery<BudgetTemplate[]>({
    queryKey: ['budgets', 'templates'],
    queryFn: async () => (await api.get('/budgets/templates')).data.data as BudgetTemplate[],
    staleTime: 60 * 60 * 1000,
  });
}

export function useGoals() {
  return useQuery<Goal[]>({
    queryKey: ['goals'],
    queryFn: async () => ((await api.get('/goals')).data.data ?? []) as Goal[],
  });
}

export function useGoalDetail(goalId: string | null) {
  return useQuery<GoalDetail>({
    queryKey: ['goals', 'detail', goalId],
    enabled: Boolean(goalId),
    queryFn: async () => (await api.get(`/goals/${goalId}`)).data.data as GoalDetail,
  });
}

export function useCreateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: BudgetPayload) => (await api.post('/budgets', payload)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useUpdateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: Partial<BudgetPayload> & { id: string }) =>
      (await api.patch(`/budgets/${id}`, payload)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useDeleteBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/budgets/${id}`)).data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useBudgetItems(budgetId: string) {
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: async (payload: BudgetItemPayload) => (await api.post(`/budgets/${budgetId}/items`, payload)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
  const update = useMutation({
    mutationFn: async ({ itemId, ...payload }: BudgetItemPayload & { itemId: string }) =>
      (await api.patch(`/budgets/${budgetId}/items/${itemId}`, payload)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
  const remove = useMutation({
    mutationFn: async (itemId: string) => (await api.delete(`/budgets/${budgetId}/items/${itemId}`)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
  return { add, update, remove };
}

export function useCopyBudgetItems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ targetId, fromBudgetId }: { targetId: string; fromBudgetId: string }) =>
      (await api.post(`/budgets/${targetId}/items/copy`, { fromBudgetId })).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useBudgetFromTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { templateId: string; name?: string; startDate?: string }) =>
      (await api.post('/budgets/from-template', payload)).data.data as BudgetStatus,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useCreateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      name: string;
      targetAmountPaise: string;
      openingSavedPaise?: string;
      targetDate?: string | null;
      linkedAccountId?: number | null;
    }) => (await api.post('/goals', payload)).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useUpdateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: Record<string, unknown> & { id: string }) =>
      (await api.patch(`/goals/${id}`, payload)).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useDeleteGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/goals/${id}`)).data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useContributeToGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      amountPaise,
      fromAccountId,
      confirmOverdraft,
      confirmLargeAmount,
    }: {
      id: string;
      amountPaise: string;
      fromAccountId?: number;
      confirmOverdraft?: boolean;
      confirmLargeAmount?: boolean;
    }) =>
      (
        await api.post(`/goals/${id}/contribute`, {
          amountPaise,
          fromAccountId,
          ...(confirmOverdraft ? { confirmOverdraft: true } : {}),
          ...(confirmLargeAmount ? { confirmLargeAmount: true } : {}),
        })
      ).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useAutoContribute() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      amountPaise,
      dayOfMonth,
      fromAccountId,
    }: {
      id: string;
      amountPaise: string;
      dayOfMonth: number;
      fromAccountId: number;
    }) => (await api.post(`/goals/${id}/auto-contribute`, { amountPaise, dayOfMonth, fromAccountId })).data.data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useGoalInvites() {
  return useQuery<GoalInvite[]>({
    queryKey: ['goals', 'invites'],
    queryFn: async () => ((await api.get('/goals/invites')).data.data ?? []) as GoalInvite[],
  });
}

export function useRespondGoalInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, accept }: { memberId: string; accept: boolean }) =>
      (await api.post(`/goals/invites/${memberId}/respond`, { accept })).data.data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useInviteGoalMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ goalId, email }: { goalId: string; email: string }) =>
      (await api.post(`/goals/${goalId}/members`, { email })).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useRemoveGoalMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ goalId, memberId }: { goalId: string; memberId: string }) =>
      (await api.delete(`/goals/${goalId}/members/${memberId}`)).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useLeaveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (goalId: string) => (await api.post(`/goals/${goalId}/leave`)).data.data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useUpdateMyGoalAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ goalId, linkedAccountId }: { goalId: string; linkedAccountId: number | null }) =>
      (await api.patch(`/goals/${goalId}/my-account`, { linkedAccountId })).data.data as Goal,
    onSuccess: () => invalidate(queryClient),
  });
}
