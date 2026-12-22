import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateLedgerCaches } from '../lib/query-keys';
import api from '../lib/api';

export type PlanPeriod = 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type PlanMode = 'PERCENT' | 'FIXED' | 'HYBRID';
export type Pace = 'ON_TRACK' | 'WATCH' | 'OVER';
export type WarningLevel = 'NONE' | 'SOFT' | 'WATCH' | 'HARD';

export interface PlanLineStatus {
  id: string;
  parentId: string | null;
  /** Explicitly pinned account IDs stored on the line. */
  accountIds: number[];
  /** Names of all resolved accounts currently matched (pinned + dynamic category matches). */
  accountNames: string[];
  /** Canonical category keys (Account.subType) tracked dynamically. */
  categoryKeys?: string[];
  /** Human-readable category labels for categoryKeys. */
  categoryNames?: string[];
  /** Total active accounts matched by this line (pinned + dynamic). */
  matchedAccountCount?: number;
  label: string | null;
  percent: number | null;
  targetPaise: string;
  baseTargetPaise: string;
  effectiveTargetPaise: string;
  rollover: boolean;
  rolloverCarryPaise: string;
  spentPaise: string;
  remainingPaise: string;
  percentUsed: number;
  percentOfIncome: number | null;
  pace: Pace;
  warningLevel: WarningLevel;
  order: number;
  notes: string | null;
  children: PlanLineStatus[];
}

export interface PlanWarning {
  id: string;
  lineId: string | null;
  lineLabel: string | null;
  level: string;
  monthKey: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface PlanStatus {
  id: string;
  name: string;
  period: PlanPeriod;
  mode: PlanMode;
  anchorMonth: string;
  rolloverDefault: boolean;
  version: number;
  monthKey: string;
  windowStart: string;
  windowEnd: string;
  daysLeft: number;
  incomePaise: string;
  totalTargetPaise: string;
  totalSpentPaise: string;
  totalRemainingPaise: string;
  percentOfIncomeUsed: number;
  unallocatedPaise: string;
  unallocatedPercent: number;
  totalPercent: number;
  warnings: PlanWarning[];
  lines: PlanLineStatus[];
}

export interface PlanCategory {
  accountId: number;
  name: string;
  spentPaise: string;
  budgeted: boolean;
}

export interface PlanWeekEntry {
  weekIndex: number;
  weekStart: string;
  incomePaise: string;
}

export interface PlanLinePayload {
  id?: string;
  parentId?: string | null;
  accountIds?: number[];
  categoryKeys?: string[];
  label?: string | null;
  percent?: number | null;
  targetPaise?: string | null;
  rollover?: boolean;
  rolloverCapPaise?: string | null;
  order?: number;
  notes?: string | null;
}

export interface PlanCreatePayload {
  name: string;
  period: PlanPeriod;
  mode: PlanMode;
  rolloverDefault?: boolean;
  anchorMonth: string;
  customStart?: string | null;
  customEnd?: string | null;
}

const invalidate = (queryClient: ReturnType<typeof useQueryClient>) => {
  invalidateLedgerCaches(queryClient);
};

export function useBudgetPlans(month?: string) {
  return useQuery<PlanStatus[]>({
    queryKey: ['budget-plans', month ?? 'current'],
    queryFn: async () =>
      (await api.get('/budget-plans', { params: month ? { month } : undefined })).data.plans as PlanStatus[],
  });
}

export function useBudgetPlan(id: string | null) {
  return useQuery<PlanStatus>({
    queryKey: ['budget-plans', 'detail', id],
    enabled: Boolean(id),
    queryFn: async () => (await api.get(`/budget-plans/${id}`)).data.plan as PlanStatus,
  });
}

export function useBillingOverview() {
  return useQuery<PlanStatus | null>({
    queryKey: ['budget-plans', 'billing'],
    queryFn: async () => (await api.get('/budget-plans/billing/overview')).data.billing as PlanStatus | null,
  });
}

export function usePlanCategories() {
  return useQuery<PlanCategory[]>({
    queryKey: ['budget-plans', 'categories'],
    queryFn: async () => (await api.get('/budget-plans/categories')).data.categories as PlanCategory[],
  });
}

export function usePlanWeeks(planId: string | null, month?: string) {
  return useQuery<PlanWeekEntry[]>({
    queryKey: ['budget-plans', 'weeks', planId, month ?? 'current'],
    enabled: Boolean(planId),
    queryFn: async () =>
      (await api.get(`/budget-plans/${planId}/weekly`, { params: month ? { month } : undefined })).data
        .weeks as PlanWeekEntry[],
  });
}

export function useCreatePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: PlanCreatePayload) => (await api.post('/budget-plans', payload)).data.plan,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useUpdatePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: Partial<PlanCreatePayload> & { id: string; version: number }) =>
      (await api.patch(`/budget-plans/${id}`, payload)).data.plan,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useDeletePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/budget-plans/${id}`)).data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useSavePlanLines(planId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ version, lines }: { version: number; lines: PlanLinePayload[] }) =>
      (
        await api.put(`/budget-plans/${planId}/lines`, {
          version,
          lines: lines.map((line) => ({
            ...line,
            id: line.id && !line.id.startsWith('new-') ? line.id : undefined,
          })),
        })
      ).data.plan as PlanStatus,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useSaveWeeks(planId: string | null, month?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (weeks: { weekIndex: number; weekStart: string; incomePaise: string }[]) =>
      (await api.put(`/budget-plans/${planId}/weekly/${month}`, { weeks })).data,
    onSuccess: () => invalidate(queryClient),
  });
}

export function useAcknowledgeWarning(planId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (warningId: string) =>
      (await api.post(`/budget-plans/${planId}/warnings/${warningId}/acknowledge`)).data,
    onSuccess: () => invalidate(queryClient),
  });
}

export interface WebhookEntry {
  id: string;
  url: string;
  events: string[];
  enabled: boolean;
  lastStatus: number | null;
  lastErrorAt: string | null;
  createdAt: string;
}

export function useWebhooks() {
  return useQuery<WebhookEntry[]>({
    queryKey: ['webhooks'],
    queryFn: async () => (await api.get('/budget-plans/webhooks')).data.webhooks as WebhookEntry[],
  });
}

export function useCreateWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { url: string; events?: string[] }) =>
      (await api.post('/budget-plans/webhooks', payload)).data.webhook as WebhookEntry & { secret: string },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['webhooks'] }),
  });
}

export function useDeleteWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/budget-plans/webhooks/${id}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['webhooks'] }),
  });
}

export function useTestWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.post(`/budget-plans/webhooks/${id}/test`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['webhooks'] }),
  });
}
