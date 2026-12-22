import type { PlanLinePayload } from '../hooks/useBudgetPlans';
import { parseRupeesToPaiseDetailed, parseRupeesToPaiseString, PARSE_RUPEES_MESSAGES } from './money';

/** The editable shape of one budget line row in the plan editor. */
export interface EditableBudgetLine {
  id?: string;
  parentId: string | null;
  accountIds: number[];
  /** Canonical category keys (Account.subType) tracked dynamically. */
  categoryKeys?: string[];
  label: string;
  percent: string;
  target: string;
  rollover: boolean;
  cap: string;
}

const toPaise = (value: string) => parseRupeesToPaiseString(value) ?? '0';

export interface PlanLineIssue {
  index: number;
  field: 'percent' | 'target' | 'cap';
  message: string;
}

/** Save-time validation (M53): unparseable amounts block the save with a reason. */
export function planLineIssues(lines: EditableBudgetLine[]): PlanLineIssue[] {
  const issues: PlanLineIssue[] = [];
  lines.forEach((line, index) => {
    if (line.percent.trim()) {
      const percent = Number(line.percent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        issues.push({ index, field: 'percent', message: 'Percent shares need a share between 0 and 100.' });
      }
    }
    if (line.target.trim()) {
      const parsed = parseRupeesToPaiseDetailed(line.target, { allowZero: true });
      if (!parsed.ok) issues.push({ index, field: 'target', message: PARSE_RUPEES_MESSAGES[parsed.reason] });
    }
    if (line.cap.trim()) {
      const parsed = parseRupeesToPaiseDetailed(line.cap, { allowZero: true });
      if (!parsed.ok) issues.push({ index, field: 'cap', message: PARSE_RUPEES_MESSAGES[parsed.reason] });
    }
  });
  return issues;
}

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
    .filter((line) => line.accountIds.length > 0 || (line.categoryKeys?.length ?? 0) > 0 || line.label.trim())
    .map((line, index) => ({
      id: line.id,
      parentId: line.parentId,
      accountIds: line.accountIds,
      categoryKeys: line.categoryKeys ?? [],
      label: line.label.trim() || null,
      percent: mode !== 'FIXED' && line.percent ? Number(line.percent) : null,
      targetPaise: line.target ? toPaise(line.target) : '0',
      rollover: line.rollover,
      rolloverCapPaise: line.cap ? toPaise(line.cap) : null,
      order: index,
    }));
}
