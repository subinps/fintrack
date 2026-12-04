import type { PlanLinePayload } from '../hooks/useBudgetPlans';

/** The editable shape of one budget line row in the plan editor. */
export interface EditableBudgetLine {
  id?: string;
  parentId: string | null;
  accountIds: number[];
  label: string;
  percent: string;
  target: string;
  rollover: boolean;
  cap: string;
}

const toPaise = (value: string) => {
  const parsed = Number.parseFloat(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? Math.round(parsed * 100).toString() : '0';
};

/**
 * Children spend their parent's share of income, so only top-level lines count toward 100%.
 * The backend enforces the same rule at root level.
 */
export function rootPercentTotal(lines: EditableBudgetLine[]): number {
  return lines
    .filter((line) => !line.parentId)
    .reduce((sum, line) => sum + (Number.parseFloat(line.percent) || 0), 0);
}

/**
 * Build the save payload. `parentId` travels with every line: dropping it would turn grouped
 * lines into root lines, which both loses the grouping and breaks the 100% root check.
 */
export function toPlanLinesPayload(lines: EditableBudgetLine[], mode: string): PlanLinePayload[] {
  return lines
    .filter((line) => line.accountIds.length > 0 || line.label.trim())
    .map((line, index) => ({
      id: line.id,
      parentId: line.parentId,
      accountIds: line.accountIds,
      label: line.label.trim() || null,
      percent: mode !== 'FIXED' && line.percent ? Number(line.percent) : null,
      targetPaise: line.target ? toPaise(line.target) : '0',
      rollover: line.rollover,
      rolloverCapPaise: line.cap ? toPaise(line.cap) : null,
      order: index,
    }));
}
