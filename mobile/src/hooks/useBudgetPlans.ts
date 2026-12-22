import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';
import { majorToMinor } from '../lib/money';
import { errorCode } from '../lib/notify';

/**
 * On a budget-plan VERSION_CONFLICT the local copy is stale: refetch the
 * plans so the next save carries the current version instead of failing
 * identically forever. The user-facing wording lives in errorMessage().
 */
function refreshOnVersionConflict(queryClient: ReturnType<typeof useQueryClient>) {
  return (error: unknown) => {
    if (errorCode(error) === 'VERSION_CONFLICT') {
      void queryClient.invalidateQueries({ queryKey: ['budget-plans'], refetchType: 'all' });
    }
  };
}

export type PlanPeriod = 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type PlanMode = 'PERCENT' | 'FIXED' | 'HYBRID';
export type PlanPace = 'ON_TRACK' | 'WATCH' | 'OVER';
export type WarningLevel = 'NONE' | 'SOFT' | 'WATCH' | 'HARD';

export interface PlanLineStatus {
  id: string;
  parentId: string | null;
  accountIds: number[];
  accountNames: string[];
  categoryKeys?: string[];
  categoryNames?: string[];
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
  pace: PlanPace;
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

export interface EditableBudgetLine {
  key: string;
  id?: string;
  parentId: string | null;
  accountIds: number[];
  categoryKeys?: string[];
  label: string;
  percent: string;
  target: string;
  rollover: boolean;
  cap: string;
}

const toPaiseString = (value: string, currency = 'INR') => {
  const minorUnits = majorToMinor(value.replace(/,/g, ''), currency);
  return minorUnits.toString();
};

export function rootPercentTotal(lines: EditableBudgetLine[]): number {
  return lines
    .filter((line) => !line.parentId)
    .reduce((sum, line) => sum + (Number.parseFloat(line.percent) || 0), 0);
}

export function toPlanLinesPayload(
  lines: EditableBudgetLine[],
  mode: PlanMode,
  currency = 'INR',
): PlanLinePayload[] {
  return lines
    .filter((line) => line.accountIds.length > 0 || (line.categoryKeys?.length ?? 0) > 0 || line.label.trim())
    .map((line, index) => ({
      id: line.id,
      parentId: line.parentId,
      accountIds: line.accountIds,
      categoryKeys: line.categoryKeys ?? [],
      label: line.label.trim() || null,
      percent: mode !== 'FIXED' && line.percent ? Number(line.percent) : null,
      targetPaise: line.target ? toPaiseString(line.target, currency) : '0',
      rollover: line.rollover,
      rolloverCapPaise: line.cap ? toPaiseString(line.cap, currency) : null,
      order: index,
    }));
}

const invalidate = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['budget-plans'] });
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['goals'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['notifications'] });
};

export function useBudgetPlans(month?: string) {
  return useQuery<PlanStatus[]>({
    queryKey: ['budget-plans', month ?? 'current'],
    queryFn: async () =>
      ((await api.get('/budget-plans', { params: month ? { month } : undefined })).data.plans ?? []) as PlanStatus[],
  });
}

export function usePlanCategories() {
  return useQuery<PlanCategory[]>({
    queryKey: ['budget-plans', 'categories'],
    queryFn: async () => ((await api.get('/budget-plans/categories')).data.categories ?? []) as PlanCategory[],
  });
}

export function usePlanWeeks(planId: string | null, month?: string) {
  return useQuery<PlanWeekEntry[]>({
    queryKey: ['budget-plans', 'weeks', planId, month ?? 'current'],
    enabled: Boolean(planId),
    queryFn: async () =>
      ((await api.get(`/budget-plans/${planId}/weekly`, { params: month ? { month } : undefined })).data
        .weeks ?? []) as PlanWeekEntry[],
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
    onError: refreshOnVersionConflict(queryClient),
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
    onError: refreshOnVersionConflict(queryClient),
  });
}

export function useSaveWeeks(planId: string | null, month?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (weeks: { weekIndex: number; weekStart: string; incomePaise: string }[]) =>
      (await api.put(`/budget-plans/${planId}/weekly/${month}`, { weeks })).data,
    onSuccess: () => invalidate(queryClient),
    onError: refreshOnVersionConflict(queryClient),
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
