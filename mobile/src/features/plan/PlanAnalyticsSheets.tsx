import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  ChartDonut,
  ChartLegend,
  ChartPillHistogram,
  Chip,
  ChipRow,
  Dialog,
  EmptyState,
  ListItem,
  LocalPrivacyScope,
  Money,
  ProgressBar,
  SegmentedControl,
  Sheet,
  Text,
  TextField,
  effectiveFontScale,
  paceColor,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { alpha, radius, space } from '../../design-system/tokens';
import {
  type EditableBudgetLine,
  type PlanCategory,
  type PlanLineStatus,
  type PlanStatus,
  rootPercentTotal,
  toPlanLinesPayload,
  useSavePlanLines,
} from '../../hooks/useBudgetPlans';
import {
  transactionAmount,
  transactionKind,
  type Account,
  type Transaction,
} from '../../hooks/useQueries';
import { SourceBadge } from '../../components/SourceBadge';
import {
  currencySymbol,
  formatPaise,
  formatPercent,
  minor,
  minorToDecimal,
  sanitizeAmountInput,
  type Paise,
} from '../../lib/money';
import { formatMonthKey, relativeDay } from '../../lib/format';
import { categoryLabel, defaultCategoryRows, slugify } from '../../lib/categories';
import { errorMessage, notifyError } from '../../lib/notify';
import { selectionHaptic } from '../../lib/haptics';

const cleanDecimal = (paiseStr: string, currency: string) => {
  const val = minor(paiseStr);
  if (val === 0n) return '';
  const text = minorToDecimal(val, currency);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

const PACE_LABEL: Record<string, string> = {
  ON_TRACK: 'On track',
  WATCH: 'Watch pace',
  OVER: 'Over budget',
};

const subTypeKeyOf = (account: Account) => (account.subType ? slugify(account.subType) : '');

export function planLineTitle(line: PlanLineStatus): string {
  const categoryNames = line.categoryNames ?? [];
  return (
    line.label ??
    (categoryNames.length > 0 ? categoryNames.join(', ') : line.accountNames.join(', ') || 'Budget line')
  );
}

/** Flatten a nested plan-line tree in display order without dropping children. */
export function flattenPlanLines(lines: PlanLineStatus[]): PlanLineStatus[] {
  return lines.flatMap((line) => [line, ...flattenPlanLines(line.children ?? [])]);
}

/** Collect a line id plus every nested child id beneath it. */
export function collectDescendantIds(lines: PlanLineStatus[], targetId: string): Set<string> {
  const all = flattenPlanLines(lines);
  const removed = new Set<string>([targetId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const entry of all) {
      if (entry.parentId && removed.has(entry.parentId) && !removed.has(entry.id)) {
        removed.add(entry.id);
        grew = true;
      }
    }
  }
  return removed;
}

/** Collect all transactions touching a set of account IDs inside the plan window. */
export function filterTransactionsForAccounts(
  transactions: Transaction[],
  accountIds: Set<number>,
  windowStart: string,
  windowEnd: string,
): Transaction[] {
  if (accountIds.size === 0) return [];
  const start = new Date(`${windowStart.slice(0, 10)}T00:00:00`).getTime();
  const end = new Date(`${windowEnd.slice(0, 10)}T23:59:59.999`).getTime();
  return transactions
    .filter((tx) => {
      const t = new Date(tx.date).getTime();
      if (Number.isNaN(t) || t < start || t > end) return false;
      return tx.splits.some((s) => accountIds.has(s.accountId));
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/** Resolve all accounts matched by a line AND any sub-lines nested under it. */
function resolveLineAccountIds(line: PlanLineStatus, accounts: Account[]): Set<number> {
  const ids = new Set<number>();
  const walk = (node: PlanLineStatus) => {
    for (const id of node.accountIds ?? []) ids.add(id);
    const catKeys = new Set((node.categoryKeys ?? []).map((k) => k.trim().toLowerCase()));
    if (catKeys.size > 0) {
      for (const acc of accounts) {
        if (acc.type === 'EXPENSE' && catKeys.has(subTypeKeyOf(acc))) {
          ids.add(acc.id);
        }
      }
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(line);
  return ids;
}

// ---------------------------------------------------------------------------
// 1. Plan Line Analytics Sheet (transactions + ledger breakdown + charts)
// ---------------------------------------------------------------------------

export function PlanLineAnalyticsSheet({
  visible,
  plan,
  line,
  accounts,
  transactions,
  onClose,
  onEditLine,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  line: PlanLineStatus | null;
  accounts: Account[];
  transactions: Transaction[];
  onClose: () => void;
  onEditLine: (line: PlanLineStatus) => void;
}) {
  const router = useRouter();
  const { colors, currency, locale, privacy, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const [selectedLedgerId, setSelectedLedgerId] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedLedgerId(null);
      setRevealed(false);
    }
  }, [visible, line?.id]);

  const matchedIds = useMemo(
    () => (line ? resolveLineAccountIds(line, accounts) : new Set<number>()),
    [line, accounts],
  );

  const lineTx = useMemo(() => {
    if (!plan || !line) return [];
    return filterTransactionsForAccounts(transactions, matchedIds, plan.windowStart, plan.windowEnd);
  }, [plan, line, matchedIds, transactions]);

  const ledgerBreakdown = useMemo(() => {
    if (!line) return [];
    const totals = new Map<number, { accountId: number; name: string; total: Paise; count: number }>();
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    for (const tx of lineTx) {
      const seen = new Set<number>();
      for (const split of tx.splits) {
        if (!matchedIds.has(split.accountId)) continue;
        const amt = minor(split.amount);
        const signed = amt < 0n ? -amt : amt;
        const name = split.account?.name ?? accMap.get(split.accountId)?.name ?? `Ledger #${split.accountId}`;
        const cur = totals.get(split.accountId);
        if (cur) {
          cur.total += signed;
          if (!seen.has(split.accountId)) cur.count += 1;
        } else {
          totals.set(split.accountId, { accountId: split.accountId, name, total: signed, count: 1 });
        }
        seen.add(split.accountId);
      }
    }
    const rows = [...totals.values()].sort((a, b) => Number(b.total - a.total));
    const sum = rows.reduce((s, r) => s + r.total, 0n);
    return rows.map((r, idx) => ({
      ...r,
      share: sum > 0n ? (Number(r.total) / Number(sum)) * 100 : 0,
      color: colors.categories[idx % colors.categories.length],
    }));
  }, [line, lineTx, matchedIds, accounts, colors.categories]);

  const visibleTx = useMemo(() => {
    if (selectedLedgerId === null) return lineTx;
    return lineTx.filter((tx) => tx.splits.some((s) => s.accountId === selectedLedgerId));
  }, [lineTx, selectedLedgerId]);

  if (!plan || !line) return null;

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });
  const target = minor(line.effectiveTargetPaise);
  const spent = minor(line.spentPaise);
  const remaining = minor(line.remainingPaise);
  const rolloverCarry = minor(line.rolloverCarryPaise);
  const limitWithCarry = target + rolloverCarry;
  const tone = paceColor(colors, line.pace);
  const pct = limitWithCarry > 0n ? Math.min(1, Number(spent) / Number(limitWithCarry)) : 0;
  const dailySafe = plan.daysLeft > 0 ? (remaining > 0n ? remaining / BigInt(plan.daysLeft) : 0n) : 0n;
  const isDynamic = (line.categoryKeys?.length ?? 0) > 0;
  const hasChildren = (line.children?.length ?? 0) > 0;
  const title = planLineTitle(line);
  const singleAccountId = !hasChildren && matchedIds.size === 1 ? [...matchedIds][0] : null;
  const monthLabel = formatMonthKey(plan.monthKey, locale);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      description={
        hasChildren
          ? `Group · ${line.children.length} ${line.children.length === 1 ? 'sub-line' : 'sub-lines'} · ${matchedIds.size} ${matchedIds.size === 1 ? 'account' : 'accounts'} · ${monthLabel}`
          : isDynamic
            ? `Dynamic category · ${matchedIds.size} ${matchedIds.size === 1 ? 'account' : 'accounts'} · ${monthLabel}`
            : `${line.accountNames.length} ${line.accountNames.length === 1 ? 'account' : 'accounts'} · ${monthLabel}`
      }
      height="86%"
      footer={
        <View style={styles.footerRow}>
          {singleAccountId !== null ? (
            <Button
              label="Open ledger"
              variant="outline"
              icon="book-outline"
              style={styles.flex}
              onPress={() => {
                onClose();
                router.push({ pathname: '/ledger/[id]', params: { id: singleAccountId } });
              }}
            />
          ) : null}
          <Button
            label="Edit this line"
            icon="create-outline"
            style={styles.flex}
            onPress={() => onEditLine(line)}
          />
        </View>
      }
    >
      <View style={styles.sheetGap}>
        {privacy ? (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Chip
              label={revealed ? 'Hide balances' : 'Tap to reveal'}
              icon={revealed ? 'eye-off-outline' : 'eye-outline'}
              compact
              selected={revealed}
              onPress={() => setRevealed((v) => !v)}
            />
          </View>
        ) : null}
        <LocalPrivacyScope revealed={revealed}>
        {/* Hero Spent vs Target */}
        <Card padding={space.lg} style={{ gap: space.sm, borderColor: alpha(tone, 0.3) }}>
          <View style={styles.rowBetween}>
            <Text variant="eyebrow" tone="muted">
              {PACE_LABEL[line.pace] ?? 'Status'}
            </Text>
            <Chip label={`${Math.round(line.percentUsed)}% used`} tone={tone} compact />
          </View>
          <View style={styles.heroAmountRow}>
            <Money value={spent} size="h1" color={line.pace === 'OVER' ? colors.expense : colors.foreground} />
            <Text variant="label" tone="muted" style={{ paddingBottom: 3 }}>
              of {fmt(target)}
            </Text>
          </View>
          <ProgressBar value={pct} tone={tone} height={10} />
          <View style={styles.metricRow}>
            <View style={[styles.metricTile, { backgroundColor: alpha(remaining < 0n ? colors.expense : colors.income, 0.08) }]}>
              <Text variant="caption" tone="muted">
                {remaining < 0n ? 'Over by' : 'Remaining'}
              </Text>
              <Money
                value={remaining < 0n ? -remaining : remaining}
                size="body"
                color={remaining < 0n ? colors.expense : colors.income}
              />
            </View>
            <View style={[styles.metricTile, { backgroundColor: colors.surfaceStrong }]}>
              <Text variant="caption" tone="muted">
                Daily safe
              </Text>
              <Money value={dailySafe} size="body" />
            </View>
            <View style={[styles.metricTile, { backgroundColor: colors.surfaceStrong }]}>
              <Text variant="caption" tone="muted">
                {line.percentOfIncome !== null ? 'Of income' : rolloverCarry !== 0n ? 'Rollover' : 'Entries'}
              </Text>
              {line.percentOfIncome !== null ? (
                <Text variant="body" weight="600" tabular>
                  {formatPercent(line.percentOfIncome)}
                </Text>
              ) : rolloverCarry !== 0n ? (
                <Money value={rolloverCarry} size="body" />
              ) : (
                <Text variant="body" weight="600" tabular>
                  {lineTx.length}
                </Text>
              )}
            </View>
          </View>
        </Card>

        {/* Sub-lines inside this group */}
        {hasChildren ? (
          <Card padding={space.lg} style={{ gap: space.sm }}>
            <View style={styles.rowBetween}>
              <Text variant="title">Sub-lines in this group</Text>
              <Text variant="caption" tone="muted">
                {line.baseTargetPaise === '0' ? 'Auto-summed' : 'Rolls up'}
              </Text>
            </View>
            <Text variant="caption" tone="muted">
              {line.baseTargetPaise === '0'
                ? 'This group has no fixed limit of its own, so its cap is the sum of the sub-lines below. Spending never double-counts.'
                : 'This group adds up all sub-lines below plus any direct ledgers on the group itself. Spending never double-counts.'}
            </Text>
            <View style={{ gap: space.xs }}>
              {line.children.map((child) => {
                const cSpent = minor(child.spentPaise);
                const cTarget = minor(child.effectiveTargetPaise) + minor(child.rolloverCarryPaise);
                const cRatio = cTarget > 0n ? Math.min(1, Number(cSpent) / Number(cTarget)) : 0;
                const cTone = paceColor(colors, child.pace);
                return (
                  <View
                    key={child.id}
                    style={[
                      styles.breakdownRow,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderLeftWidth: 3,
                        borderLeftColor: alpha(cTone, 0.7),
                      },
                    ]}
                  >
                    <View style={[styles.flex, { gap: 6 }]}>
                      <View style={styles.rowBetween}>
                        <Text variant="label" numberOfLines={1} style={styles.flex}>
                          {planLineTitle(child)}
                        </Text>
                        <Text variant="caption" tone="muted" tabular>
                          {fmt(cSpent)} / {fmt(cTarget)}
                        </Text>
                      </View>
                      <ProgressBar value={cRatio} tone={cTone} height={5} />
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${planLineTitle(child)}`}
                      hitSlop={14}
                      onPress={() => onEditLine(child)}
                      style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Ionicons name="create-outline" size={16} color={colors.mutedForeground} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </Card>
        ) : null}

        {/* Ledger Breakdown Chart */}
        {ledgerBreakdown.length > 0 ? (
          <Card padding={space.lg} style={{ gap: space.md }}>
            <View style={styles.rowBetween}>
              <Text variant="title">Breakdown by ledger</Text>
              {selectedLedgerId !== null ? (
                <Chip label="Show all" compact onPress={() => setSelectedLedgerId(null)} />
              ) : (
                <Text variant="caption" tone="muted">
                  Tap to filter
                </Text>
              )}
            </View>
            {ledgerBreakdown.length > 1 ? (
              <>
                <View style={styles.donutRow}>
                  <ChartDonut
                    size={108}
                    thickness={12}
                    segments={ledgerBreakdown.slice(0, 5).map((item) => ({
                      label: item.name,
                      value: Number(item.total) / 100,
                      color: item.color,
                    }))}
                    centerLabel="Ledgers"
                    centerValue={String(ledgerBreakdown.length)}
                  />
                  <View style={styles.flex}>
                    <ChartLegend
                      items={ledgerBreakdown.slice(0, 5).map((item) => ({
                        label: item.name,
                        color: item.color,
                        value: formatPercent(item.share),
                        onPress: () =>
                          setSelectedLedgerId((cur) => (cur === item.accountId ? null : item.accountId)),
                      }))}
                    />
                  </View>
                </View>
                <ChartPillHistogram
                  data={ledgerBreakdown.slice(0, 6).map((item) => ({
                    label: item.name.slice(0, 8),
                    value: Number(item.total) / 100,
                  }))}
                  color={tone}
                  height={50}
                  showLabels
                  onSelect={(_point, idx) => {
                    const row = ledgerBreakdown[idx];
                    if (row) setSelectedLedgerId((cur) => (cur === row.accountId ? null : row.accountId));
                  }}
                />
              </>
            ) : null}

            <View style={{ gap: space.xs }}>
              {ledgerBreakdown.map((item) => {
                const active = selectedLedgerId === item.accountId;
                return (
                  <Pressable
                    key={item.accountId}
                    accessibilityRole="button"
                    onPress={() => {
                      void selectionHaptic();
                      setSelectedLedgerId((cur) => (cur === item.accountId ? null : item.accountId));
                    }}
                    style={({ pressed }) => [
                      styles.breakdownRow,
                      {
                        backgroundColor: active ? alpha(item.color, 0.12) : colors.surface,
                        borderColor: active ? alpha(item.color, 0.45) : colors.border,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.dot, { backgroundColor: item.color }]} />
                    <View style={styles.flex}>
                      <Text variant="label" numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text variant="caption" tone="muted" tabular>
                        {item.count} {item.count === 1 ? 'entry' : 'entries'} · {formatPercent(item.share)}
                      </Text>
                    </View>
                    <Money value={item.total} size="body" />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${item.name} ledger`}
                      hitSlop={8}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onClose();
                        router.push({ pathname: '/ledger/[id]', params: { id: item.accountId } });
                      }}
                    >
                      <Ionicons name="open-outline" size={16} color={colors.mutedForeground} />
                    </Pressable>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ) : null}

        {/* Transactions list */}
        <View style={{ gap: space.sm }}>
          <View style={styles.rowBetween}>
            <Text variant="title">
              {selectedLedgerId !== null
                ? `${ledgerBreakdown.find((l) => l.accountId === selectedLedgerId)?.name ?? 'Ledger'} entries`
                : 'Transactions in this line'}
            </Text>
            <Text variant="caption" tone="muted" tabular>
              {visibleTx.length} {visibleTx.length === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
          {visibleTx.length === 0 ? (
            <EmptyState
              compact
              icon="receipt-outline"
              title="No spending recorded yet"
              body="Transactions posted to this line's ledgers during this period will appear here."
            />
          ) : (
            <Card padding={0}>
              {visibleTx.map((tx, idx) => {
                const kind = transactionKind(tx);
                const amount = transactionAmount(tx);
                const accNames = tx.splits
                  .filter((s) => matchedIds.has(s.accountId))
                  .map((s) => s.account?.name)
                  .filter(Boolean)
                  .join(', ');
                return (
                  <ListItem
                    key={tx.id}
                    title={tx.description || accNames || 'Transaction'}
                    subtitle={[accNames, relativeDay(tx.date, locale)].filter(Boolean).join(' · ')}
                    icon={kind === 'INCOME' ? 'arrow-down' : kind === 'EXPENSE' ? 'arrow-up' : 'swap-horizontal'}
                    iconTone={kind === 'INCOME' ? colors.income : kind === 'EXPENSE' ? colors.expense : colors.primary}
                    divider={idx < visibleTx.length - 1}
                    chevron
                    trailing={
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Money
                          value={kind === 'EXPENSE' ? -amount : amount}
                          signed
                          size="body"
                          tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'}
                        />
                        <SourceBadge source={tx.source} />
                      </View>
                    }
                    onPress={() => {
                      onClose();
                      router.push(`/edit-transaction/${tx.id}`);
                    }}
                  />
                );
              })}
            </Card>
          )}
        </View>
        </LocalPrivacyScope>
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 2. Single Plan Line Editor Sheet (edit one budget line cleanly)
// ---------------------------------------------------------------------------

export function EditPlanLineSheet({
  visible,
  plan,
  line,
  accounts,
  onClose,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  line: PlanLineStatus | null;
  accounts: Account[];
  onClose: () => void;
}) {
  const { colors, currency, locale, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();
  const saveLines = useSavePlanLines(plan?.id ?? null);

  const [label, setLabel] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [percent, setPercent] = useState('');
  const [target, setTarget] = useState('');
  const [rollover, setRollover] = useState(false);
  const [cap, setCap] = useState('');
  const [trackMode, setTrackMode] = useState<'CATEGORIES' | 'ACCOUNTS'>('ACCOUNTS');
  const [categoryKeys, setCategoryKeys] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<number[]>([]);
  const [step, setStep] = useState<'form' | 'pickCategories' | 'pickAccounts'>('form');
  const [search, setSearch] = useState('');
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const expenseAccounts = useMemo(() => accounts.filter((a) => a.type === 'EXPENSE'), [accounts]);
  const expenseCategories = useMemo(() => {
    const map = new Map<string, { key: string; name: string; count: number }>();
    for (const row of defaultCategoryRows()) {
      if (row.type !== 'EXPENSE') continue;
      map.set(row.key, { key: row.key, name: row.name, count: 0 });
    }
    for (const acc of expenseAccounts) {
      const key = subTypeKeyOf(acc);
      if (!key) continue;
      const cur = map.get(key);
      if (cur) cur.count += 1;
      else map.set(key, { key, name: categoryLabel(acc.subType), count: 1 });
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [expenseAccounts]);

  useEffect(() => {
    if (!visible || !line) return;
    setStep('form');
    setSearch('');
    setShowAllAccounts(false);
    setConfirmDelete(false);
    setLabel(line.label ?? '');
    setParentId(line.parentId ?? null);
    setPercent(line.percent != null ? String(line.percent) : '');
    setTarget(cleanDecimal(line.targetPaise || line.baseTargetPaise, currency));
    setRollover(line.rollover);
    setCap('');
    const cats = line.categoryKeys ?? [];
    setCategoryKeys(cats);
    setAccountIds(line.accountIds ?? []);
    setTrackMode(cats.length > 0 ? 'CATEGORIES' : 'ACCOUNTS');
  }, [visible, line, currency]);

  const availableGroups = useMemo(
    () => (plan?.lines ?? []).filter((entry) => entry.id !== line?.id),
    [plan?.lines, line?.id],
  );
  const parentLine = useMemo(
    () =>
      parentId && plan?.lines
        ? flattenPlanLines(plan.lines).find((entry) => entry.id === parentId) ?? null
        : null,
    [parentId, plan?.lines],
  );
  const parentMatchedIds = useMemo(() => {
    const ids = new Set<number>();
    if (!parentLine) return ids;
    for (const id of parentLine.accountIds ?? []) ids.add(id);
    const parentCats = parentLine.categoryKeys ?? [];
    if (parentCats.length > 0) {
      for (const acc of expenseAccounts) {
        if (parentCats.includes(subTypeKeyOf(acc))) ids.add(acc.id);
      }
    }
    return ids;
  }, [parentLine, expenseAccounts]);

  if (!plan || !line) return null;

  const isPercentMode = plan.mode !== 'FIXED';
  const incomePaise = minor(plan.incomePaise);
  const previewPaise =
    isPercentMode && percent
      ? (incomePaise * BigInt(Math.round((Number(percent) || 0) * 100))) / 10000n
      : null;

  const toEditable = (src: PlanLineStatus): EditableBudgetLine => ({
    key: src.id,
    id: src.id,
    parentId: src.parentId,
    accountIds: src.accountIds ?? [],
    categoryKeys: src.categoryKeys ?? [],
    label: src.label ?? '',
    percent: src.percent != null ? String(src.percent) : '',
    target: cleanDecimal(src.targetPaise || src.baseTargetPaise, currency),
    rollover: src.rollover,
    cap: '',
  });

  const handleSave = async () => {
    Keyboard.dismiss();
    const updatedLine: EditableBudgetLine = {
      key: line.id,
      id: line.id,
      parentId: (line.children?.length ?? 0) > 0 ? null : parentId,
      accountIds: trackMode === 'ACCOUNTS' ? accountIds : [],
      categoryKeys: trackMode === 'CATEGORIES' ? categoryKeys : [],
      label: label.trim(),
      percent,
      target,
      rollover,
      cap,
    };
    if (
      updatedLine.accountIds.length === 0 &&
      (updatedLine.categoryKeys?.length ?? 0) === 0 &&
      !updatedLine.label
    ) {
      notifyError('Give this line a name or link at least one category or account.');
      return;
    }

    const allLines = flattenPlanLines(plan.lines);
    const nextLines = allLines.map((entry) => (entry.id === line.id ? updatedLine : toEditable(entry)));
    try {
      await saveLines.mutateAsync({
        version: plan.version,
        lines: toPlanLinesPayload(nextLines, plan.mode, currency),
      });
      snackbar.show({ message: `${updatedLine.label || 'Budget line'} updated`, tone: 'income' });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not update that budget line'));
    }
  };

  const handleDelete = async () => {
    const removedIds = collectDescendantIds(plan.lines, line.id);
    const remaining = flattenPlanLines(plan.lines)
      .filter((entry) => !removedIds.has(entry.id))
      .map(toEditable);
    try {
      await saveLines.mutateAsync({
        version: plan.version,
        lines: toPlanLinesPayload(remaining, plan.mode, currency),
      });
      setConfirmDelete(false);
      snackbar.show({ message: `${planLineTitle(line)} removed` });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not remove that budget line'));
    }
  };

  const childCount = line.children?.length ?? 0;
  const subLineSumPaise = (line.children ?? []).reduce(
    (sum, child) => sum + minor(child.effectiveTargetPaise),
    0n,
  );

  const filteredCats = expenseCategories.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()));
  const isParentScoped = childCount === 0 && parentMatchedIds.size > 0;
  const filteredAccounts = expenseAccounts.filter((a) => {
    if (isParentScoped && !showAllAccounts && !parentMatchedIds.has(a.id) && !accountIds.includes(a.id)) {
      return false;
    }
    return `${a.name} ${a.subType ?? ''}`.toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <>
      <Sheet
        visible={visible}
        onClose={() => {
          if (step !== 'form') {
            setStep('form');
            return;
          }
          onClose();
        }}
        title={
          step === 'pickCategories'
            ? 'Choose categories'
            : step === 'pickAccounts'
              ? 'Choose ledgers'
              : `Edit ${planLineTitle(line)}`
        }
        description={
          step === 'form'
            ? `Changes apply only to this line inside ${plan.name}.`
            : undefined
        }
        height={step !== 'form' ? '82%' : undefined}
        scroll={step === 'form'}
        footer={
          step === 'form' ? (
            <View style={{ gap: space.sm }}>
              <Button
                label={saveLines.isPending ? 'Saving…' : 'Save line'}
                icon="checkmark"
                loading={saveLines.isPending}
                disabled={saveLines.isPending}
                size="lg"
                fullWidth
                onPress={() => void handleSave()}
              />
              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.xs }}>
                <Button
                  label="Remove line"
                  variant="ghost"
                  icon="trash-outline"
                  accent={colors.expense}
                  fullWidth
                  onPress={() => setConfirmDelete(true)}
                />
              </View>
            </View>
          ) : (
            <Button label="Done" size="lg" fullWidth onPress={() => setStep('form')} />
          )
        }
      >
        {step === 'pickCategories' ? (
          <View style={styles.pickerBody}>
            <TextField
              placeholder="Search expense categories…"
              value={search}
              onChangeText={setSearch}
              icon="search-outline"
              autoCorrect={false}
            />
            <ScrollView style={styles.flex} keyboardShouldPersistTaps="always">
              <Card padding={0}>
                {filteredCats.map((cat, idx) => {
                  const selected = categoryKeys.includes(cat.key);
                  return (
                    <ListItem
                      key={cat.key}
                      title={cat.name}
                      subtitle={
                        cat.count > 0
                          ? `Dynamic · tracks ${cat.count} ${cat.count === 1 ? 'ledger' : 'ledgers'}`
                          : 'Dynamic · tracks future ledgers automatically'
                      }
                      icon={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      iconTone={selected ? colors.primary : colors.mutedForeground}
                      divider={idx < filteredCats.length - 1}
                      onPress={() =>
                        setCategoryKeys((cur) =>
                          cur.includes(cat.key) ? cur.filter((k) => k !== cat.key) : [...cur, cat.key],
                        )
                      }
                    />
                  );
                })}
              </Card>
            </ScrollView>
          </View>
        ) : step === 'pickAccounts' ? (
          <View style={styles.pickerBody}>
            <TextField
              placeholder="Search expense ledgers…"
              value={search}
              onChangeText={setSearch}
              icon="search-outline"
              autoCorrect={false}
            />
            {isParentScoped ? (
              <View style={styles.rowBetween}>
                <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
                  {showAllAccounts
                    ? 'Showing all expense ledgers'
                    : `Showing ledgers in ${parentLine ? planLineTitle(parentLine) : 'parent group'}`}
                </Text>
                <Chip
                  label={showAllAccounts ? 'Parent only' : 'Show all'}
                  compact
                  onPress={() => setShowAllAccounts((cur) => !cur)}
                />
              </View>
            ) : null}
            <ScrollView style={styles.flex} keyboardShouldPersistTaps="always">
              <Card padding={0}>
                {filteredAccounts.map((acc, idx) => {
                  const selected = accountIds.includes(acc.id);
                  return (
                    <ListItem
                      key={acc.id}
                      title={acc.name}
                      subtitle={acc.subType ?? 'Expense'}
                      icon={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      iconTone={selected ? colors.primary : colors.mutedForeground}
                      divider={idx < filteredAccounts.length - 1}
                      onPress={() =>
                        setAccountIds((cur) =>
                          cur.includes(acc.id) ? cur.filter((id) => id !== acc.id) : [...cur, acc.id],
                        )
                      }
                    />
                  );
                })}
              </Card>
            </ScrollView>
          </View>
        ) : (
          <View style={styles.sheetGap}>
            {childCount > 0 ? (
              <Card padding={space.md} style={{ backgroundColor: colors.primarySoft, borderColor: alpha(colors.primary, 0.3), gap: 4 }}>
                <Text variant="caption" weight="600" color={colors.foreground}>
                  Group · {childCount} {childCount === 1 ? 'sub-line' : 'sub-lines'}
                </Text>
                <Text variant="caption" color={colors.mutedForeground}>
                  Sub-lines total {formatPaise(subLineSumPaise, { currency, locale, decimals: 0 })}. Spending rolls up automatically with no double-counting. Leave the limit at 0 to auto-sum from sub-lines.
                </Text>
              </Card>
            ) : parentLine ? (
              <Card padding={space.md} style={{ backgroundColor: colors.surfaceStrong }}>
                <Text variant="caption" tone="muted">
                  Sub-line of <Text variant="caption" weight="600">{planLineTitle(parentLine)}</Text> - counts inside that group&apos;s budget instead of adding separately to 100%.
                </Text>
              </Card>
            ) : null}
            <TextField label="Line name" placeholder="e.g. Food & Dining" value={label} onChangeText={setLabel} />

            {childCount === 0 && availableGroups.length > 0 ? (
              <View style={styles.fieldGap}>
                <Text variant="eyebrow" tone="muted">
                  GROUP (OPTIONAL)
                </Text>
                <ChipRow fadeColor={colors.popover} contentContainerStyle={{ gap: space.xs }}>
                  <Chip
                    label="Top level"
                    compact
                    selected={parentId === null}
                    onPress={() => setParentId(null)}
                  />
                  {availableGroups.map((group) => (
                    <Chip
                      key={group.id}
                      label={planLineTitle(group)}
                      compact
                      selected={parentId === group.id}
                      onPress={() => setParentId(group.id)}
                    />
                  ))}
                </ChipRow>
                <Text variant="caption" tone="muted">
                  {parentId === null
                    ? 'Standalone budget line counted directly in your plan total.'
                    : 'Nests this line inside the chosen group - spends its share without double-counting.'}
                </Text>
              </View>
            ) : null}

            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                TRACK BY
              </Text>
              <SegmentedControl<'CATEGORIES' | 'ACCOUNTS'>
                dense
                value={trackMode}
                onChange={setTrackMode}
                options={[
                  { value: 'CATEGORIES', label: 'Categories (dynamic)' },
                  { value: 'ACCOUNTS', label: 'Specific ledgers' },
                ]}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                Keyboard.dismiss();
                setSearch('');
                setStep(trackMode === 'CATEGORIES' ? 'pickCategories' : 'pickAccounts');
              }}
              style={({ pressed }) => [
                styles.pickerTrigger,
                {
                  backgroundColor: colors.surfaceStrong,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Ionicons
                name={trackMode === 'CATEGORIES' ? 'layers-outline' : 'wallet-outline'}
                size={18}
                color={colors.primary}
              />
              <Text variant="label" style={styles.flex} numberOfLines={2}>
                {trackMode === 'CATEGORIES'
                  ? categoryKeys.length > 0
                    ? `${categoryKeys.length} ${categoryKeys.length === 1 ? 'category' : 'categories'} selected`
                    : 'Choose expense categories…'
                  : accountIds.length > 0
                    ? `${accountIds.length} ${accountIds.length === 1 ? 'ledger' : 'ledgers'} selected`
                    : 'Choose expense ledgers…'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>

            {isPercentMode && !parentLine ? (
              <View style={{ gap: space.xs }}>
                <TextField
                  label="Target (% of income)"
                  placeholder="20"
                  suffix="%"
                  keyboardType="decimal-pad"
                  value={percent}
                  onChangeText={(t) => setPercent(sanitizeAmountInput(t))}
                />
                {previewPaise !== null && incomePaise > 0n ? (
                  <Text variant="caption" tone="muted">
                    Equals about {formatPaise(previewPaise, { currency, locale, decimals: 0 })} of this period’s income.
                  </Text>
                ) : null}
              </View>
            ) : null}

            {plan.mode !== 'PERCENT' || Boolean(parentLine) ? (
              <TextField
                label={
                  parentLine
                    ? 'Sub-limit (optional)'
                    : plan.mode === 'HYBRID'
                      ? 'Fixed target (optional)'
                      : 'Monthly target'
                }
                placeholder="0"
                prefix={symbol}
                keyboardType="decimal-pad"
                amount
                value={target}
                onChangeText={(t) => setTarget(sanitizeAmountInput(t))}
              />
            ) : null}

            <View style={styles.switchRow}>
              <View style={styles.flex}>
                <Text variant="label">Roll over unspent balance</Text>
                <Text variant="caption" tone="muted">
                  Carry leftover funds into next period automatically.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Roll over unspent balance"
                value={rollover}
                onValueChange={setRollover}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            </View>

            {rollover ? (
              <TextField
                label="Rollover cap (optional)"
                placeholder="No cap"
                prefix={symbol}
                keyboardType="decimal-pad"
                amount
                value={cap}
                onChangeText={(t) => setCap(sanitizeAmountInput(t))}
              />
            ) : null}
          </View>
        )}
      </Sheet>

      <Dialog
        visible={confirmDelete}
        title={`Remove ${planLineTitle(line)}?`}
        message={
          childCount > 0
            ? `This also removes ${childCount} ${childCount === 1 ? 'sub-line' : 'sub-lines'} inside this group. Your transactions and ledgers are not affected.`
            : 'This removes the budget line from this plan. Your transactions and ledgers are not affected.'
        }
        icon="trash-outline"
        iconColor={colors.expense}
        onClose={() => setConfirmDelete(false)}
        actions={[
          { label: 'Cancel', variant: 'outline', onPress: () => setConfirmDelete(false) },
          {
            label: 'Remove line',
            variant: 'danger',
            loading: saveLines.isPending,
            onPress: () => void handleDelete(),
          },
        ]}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// 3. Plan Overview / Allocation / Income Insights Sheet
// ---------------------------------------------------------------------------

export function PlanOverviewAnalyticsSheet({
  visible,
  plan,
  mode,
  accounts,
  transactions,
  onClose,
  onSelectLine,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  mode: 'overview' | 'income' | 'allocation';
  accounts: Account[];
  transactions: Transaction[];
  onClose: () => void;
  onSelectLine: (line: PlanLineStatus) => void;
}) {
  const router = useRouter();
  const { colors, currency, locale, privacy, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const [overviewRevealed, setOverviewRevealed] = useState(false);

  useEffect(() => {
    if (visible) setOverviewRevealed(false);
  }, [visible, mode]);

  const relevantTx = useMemo(() => {
    if (!plan) return [];
    const start = new Date(`${plan.windowStart.slice(0, 10)}T00:00:00`).getTime();
    const end = new Date(`${plan.windowEnd.slice(0, 10)}T23:59:59.999`).getTime();
    if (mode === 'income') {
      return transactions
        .filter((tx) => {
          const t = new Date(tx.date).getTime();
          if (Number.isNaN(t) || t < start || t > end) return false;
          return transactionKind(tx) === 'INCOME';
        })
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }

    const lineAccountIds = new Set<number>();
    const lineCategoryKeys = new Set<string>();
    const collectLine = (line: PlanLineStatus) => {
      for (const id of line.accountIds ?? []) lineAccountIds.add(id);
      for (const key of line.categoryKeys ?? []) lineCategoryKeys.add(String(key).trim().toLowerCase());
      for (const child of line.children ?? []) collectLine(child);
    };
    for (const line of plan.lines ?? []) collectLine(line);

    if (lineAccountIds.size === 0 && lineCategoryKeys.size === 0) return [];

    const accountById = new Map(accounts.map((a) => [a.id, a]));
    return transactions
      .filter((tx) => {
        const t = new Date(tx.date).getTime();
        if (Number.isNaN(t) || t < start || t > end) return false;
        if (transactionKind(tx) !== 'EXPENSE') return false;
        return tx.splits.some((split) => {
          if (lineAccountIds.has(split.accountId)) return true;
          const acc = accountById.get(split.accountId);
          const sub = String(acc?.subType ?? '').trim().toLowerCase();
          return sub !== '' && lineCategoryKeys.has(sub);
        });
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [plan, accounts, transactions, mode]);

  if (!plan) return null;

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });
  const totalSpent = minor(plan.totalSpentPaise);
  const totalTarget = minor(plan.totalTargetPaise);
  const totalRemaining = minor(plan.totalRemainingPaise);
  const income = minor(plan.incomePaise);
  const unallocated = minor(plan.unallocatedPaise);
  const dailySafe = plan.daysLeft > 0 ? (totalRemaining > 0n ? totalRemaining / BigInt(plan.daysLeft) : 0n) : 0n;
  const overLines = plan.lines.filter((l) => l.pace === 'OVER');
  const watchLines = plan.lines.filter((l) => l.pace === 'WATCH');
  const spentPct = totalTarget > 0n ? Math.min(100, Math.round((Number(totalSpent) / Number(totalTarget)) * 100)) : 0;

  const title =
    mode === 'income'
      ? `Income · ${formatMonthKey(plan.monthKey, locale)}`
      : mode === 'allocation'
        ? 'Plan allocation'
        : `${plan.name} insights`;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      description={
        mode === 'income'
          ? 'All income entries feeding this plan'
          : mode === 'allocation'
            ? 'How your income is distributed across lines'
            : `${plan.daysLeft} days left · ${spentPct}% of budget used`
      }
      height="84%"
    >
      <View style={styles.sheetGap}>
        {privacy ? (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Chip
              label={overviewRevealed ? 'Hide balances' : 'Tap to reveal'}
              icon={overviewRevealed ? 'eye-off-outline' : 'eye-outline'}
              compact
              selected={overviewRevealed}
              onPress={() => setOverviewRevealed((v) => !v)}
            />
          </View>
        ) : null}
        <LocalPrivacyScope revealed={overviewRevealed}>
        {mode === 'income' ? (
          <>
            <Card padding={space.lg} style={{ gap: space.xs, borderColor: alpha(colors.income, 0.3) }}>
              <Text variant="eyebrow" tone="muted">
                TOTAL INCOME
              </Text>
              <Money value={income} size="display" color={colors.income} />
              <Text variant="caption" tone="muted">
                {plan.percentOfIncomeUsed > 0
                  ? `${Math.round(plan.percentOfIncomeUsed)}% allocated to spending so far`
                  : `${relevantTx.length} income entries this period`}
              </Text>
            </Card>
            {relevantTx.length === 0 ? (
              <EmptyState compact icon="cash-outline" title="No income logged" body="Income entries in this plan window will appear here." />
            ) : (
              <Card padding={0}>
                {relevantTx.map((tx, idx) => (
                  <ListItem
                    key={tx.id}
                    title={tx.description || 'Income'}
                    subtitle={relativeDay(tx.date, locale)}
                    icon="arrow-down"
                    iconTone={colors.income}
                    divider={idx < relevantTx.length - 1}
                    chevron
                    trailing={<Money value={transactionAmount(tx)} size="body" tone="income" />}
                    onPress={() => {
                      onClose();
                      router.push(`/edit-transaction/${tx.id}`);
                    }}
                  />
                ))}
              </Card>
            )}
          </>
        ) : (
          <>
            <Card padding={space.lg} style={{ gap: space.sm }}>
              <View style={[styles.metricRow, largeFont ? { flexDirection: 'column' } : null]}>
                <View style={[styles.metricTile, { backgroundColor: colors.surfaceStrong }]}>
                  <Text variant="caption" tone="muted">
                    Spent
                  </Text>
                  <Money value={totalSpent} size="body" color={totalSpent > totalTarget ? colors.expense : colors.foreground} />
                </View>
                <View style={[styles.metricTile, { backgroundColor: alpha(totalRemaining < 0n ? colors.expense : colors.income, 0.08) }]}>
                  <Text variant="caption" tone="muted">
                    Remaining
                  </Text>
                  <Money value={totalRemaining} size="body" color={totalRemaining < 0n ? colors.expense : colors.income} />
                </View>
                <View style={[styles.metricTile, { backgroundColor: colors.surfaceStrong }]}>
                  <Text variant="caption" tone="muted">
                    Daily safe
                  </Text>
                  <Money value={dailySafe} size="body" />
                </View>
              </View>
              {plan.lines.length === 0 ? (
                <Text variant="caption" tone="muted">
                  No budget lines added yet. Add lines so matching expenses are tracked inside this plan.
                </Text>
              ) : mode === 'allocation' ? (
                <Text variant="caption" tone="muted">
                  Unallocated buffer: {fmt(unallocated)} ({plan.unallocatedPercent}%)
                </Text>
              ) : overLines.length > 0 ? (
                <Text variant="caption" color={colors.expense}>
                  {overLines.length} {overLines.length === 1 ? 'line is' : 'lines are'} over budget:{' '}
                  {overLines.map(planLineTitle).join(', ')}.
                </Text>
              ) : watchLines.length > 0 ? (
                <Text variant="caption" color={colors.warning}>
                  Keep an eye on {watchLines.map(planLineTitle).join(', ')}.
                </Text>
              ) : (
                <Text variant="caption" color={colors.income}>
                  Every budget line is on track right now.
                </Text>
              )}
            </Card>

            {plan.lines.length > 0 ? (
              <Card padding={space.lg} style={{ gap: space.md }}>
                <Text variant="title">
                  {mode === 'allocation' ? 'Allocation split' : 'Spending share'}
                </Text>
                <View style={styles.donutRow}>
                  <ChartDonut
                    size={112}
                    thickness={13}
                    segments={plan.lines.slice(0, 6).map((l, i) => ({
                      label: planLineTitle(l),
                      value: Math.max(
                        0,
                        Number(minor(mode === 'allocation' ? l.effectiveTargetPaise : l.spentPaise)) / 100,
                      ),
                      color: colors.categories[i % colors.categories.length],
                    }))}
                    centerLabel={mode === 'allocation' ? 'Split' : 'Used'}
                    centerValue={mode === 'allocation' ? `${plan.totalPercent}%` : `${spentPct}%`}
                  />
                  <View style={styles.flex}>
                    <ChartLegend
                      items={plan.lines.slice(0, 6).map((l, i) => {
                        const raw = minor(mode === 'allocation' ? l.effectiveTargetPaise : l.spentPaise);
                        return {
                          label: planLineTitle(l),
                          color: colors.categories[i % colors.categories.length],
                          value: fmt(raw),
                          onPress: () => onSelectLine(l),
                        };
                      })}
                    />
                  </View>
                </View>
              </Card>
            ) : null}

            {mode === 'overview' && relevantTx.length > 0 ? (
              <View style={{ gap: space.sm }}>
                <Text variant="title">Recent plan spending</Text>
                <Card padding={0}>
                  {relevantTx.slice(0, 15).map((tx, idx, arr) => (
                    <ListItem
                      key={tx.id}
                      title={tx.description || 'Expense'}
                      subtitle={relativeDay(tx.date, locale)}
                      icon="arrow-up"
                      iconTone={colors.expense}
                      divider={idx < arr.length - 1}
                      chevron
                      trailing={<Money value={-transactionAmount(tx)} signed size="body" tone="expense" />}
                      onPress={() => {
                        onClose();
                        router.push(`/edit-transaction/${tx.id}`);
                      }}
                    />
                  ))}
                </Card>
              </View>
            ) : null}
          </>
        )}
        </LocalPrivacyScope>
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 4. Unbudgeted Accounts Sheet (inspect all unbudgeted spend & add to plan)
// ---------------------------------------------------------------------------

export function UnbudgetedAccountsSheet({
  visible,
  plan,
  unbudgeted,
  accounts,
  onClose,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  unbudgeted: PlanCategory[];
  accounts: Account[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { colors, currency, locale, textScale, screenWidth } = useTheme();
  const largeFont = effectiveFontScale(textScale) >= 1.5 || screenWidth < 340;
  const symbol = currencySymbol(currency, locale);
  const snackbar = useSnackbar();
  const saveLines = useSavePlanLines(plan?.id ?? null);

  const [step, setStep] = useState<'list' | 'create'>('list');
  const [search, setSearch] = useState('');
  const [targetAccount, setTargetAccount] = useState<PlanCategory | null>(null);
  const [trackMode, setTrackMode] = useState<'ACCOUNT' | 'CATEGORY'>('ACCOUNT');
  const [label, setLabel] = useState('');
  const [percent, setPercent] = useState('');
  const [fixedTarget, setFixedTarget] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [rollover, setRollover] = useState(false);

  useEffect(() => {
    if (visible) {
      setStep('list');
      setSearch('');
      setTargetAccount(null);
    }
  }, [visible]);

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const ranked = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...unbudgeted]
      .sort((a, b) => Number(minor(b.spentPaise) - minor(a.spentPaise)))
      .filter((row) => {
        if (!q) return true;
        const acc = accById.get(row.accountId);
        return `${row.name} ${acc?.subType ?? ''}`.toLowerCase().includes(q);
      });
  }, [unbudgeted, search, accById]);

  if (!plan) return null;

  const fmt = (paise: bigint) => formatPaise(paise, { currency, locale, decimals: 0 });
  const totalUnbudgeted = unbudgeted.reduce((sum, row) => sum + minor(row.spentPaise), 0n);
  const incomePaise = minor(plan.incomePaise);
  const allLines = flattenPlanLines(plan.lines);
  const rootGroups = plan.lines;
  const remainingPercent = Math.max(0, Math.round((100 - (plan.totalPercent ?? 0)) * 100) / 100);

  const selectedAcc = targetAccount ? accById.get(targetAccount.accountId) ?? null : null;
  const selectedCatKey = selectedAcc ? subTypeKeyOf(selectedAcc) : '';
  const canTrackCategory = Boolean(selectedCatKey);
  const categoryLiveCount = canTrackCategory
    ? accounts.filter((a) => a.type === 'EXPENSE' && subTypeKeyOf(a) === selectedCatKey).length
    : 0;

  const openCreate = (row: PlanCategory) => {
    const acc = accById.get(row.accountId);
    const catKey = acc ? subTypeKeyOf(acc) : '';
    const spent = minor(row.spentPaise);
    const suggestedRupees = spent > 0n ? Math.ceil(Number(spent) / 100 / 100) * 100 : 0;
    const suggestedPct =
      incomePaise > 0n && spent > 0n
        ? Math.min(remainingPercent, Math.max(1, Math.round((Number(spent) / Number(incomePaise)) * 100)))
        : 0;
    setTargetAccount(row);
    setTrackMode('ACCOUNT');
    setLabel(row.name);
    setParentId(null);
    setRollover(plan.rolloverDefault);
    setPercent(plan.mode !== 'FIXED' && suggestedPct > 0 ? String(suggestedPct) : '');
    setFixedTarget(plan.mode !== 'PERCENT' && suggestedRupees > 0 ? String(suggestedRupees) : '');
    setStep('create');
  };

  const toEditable = (src: PlanLineStatus): EditableBudgetLine => ({
    key: src.id,
    id: src.id,
    parentId: src.parentId,
    accountIds: src.accountIds ?? [],
    categoryKeys: src.categoryKeys ?? [],
    label: src.label ?? '',
    percent: src.percent != null ? String(src.percent) : '',
    target: cleanDecimal(src.baseTargetPaise || src.targetPaise, currency),
    rollover: src.rollover,
    cap: '',
  });

  const handleCreateLine = async () => {
    if (!targetAccount) return;
    Keyboard.dismiss();
    const isDynamic = trackMode === 'CATEGORY' && canTrackCategory;
    const newLine: EditableBudgetLine = {
      key: `new-${Date.now()}`,
      parentId,
      accountIds: isDynamic ? [] : [targetAccount.accountId],
      categoryKeys: isDynamic ? [selectedCatKey] : [],
      label: label.trim() || (isDynamic ? categoryLabel(selectedCatKey) : targetAccount.name),
      percent: parentId ? '' : percent,
      target: fixedTarget,
      rollover,
      cap: '',
    };
    const nextLines = [...allLines.map(toEditable), newLine];
    const nextPct = rootPercentTotal(nextLines);
    if (plan.mode !== 'FIXED' && nextPct > 100) {
      notifyError(`Total allocation would be ${Math.round(nextPct * 10) / 10}%. Lower the % or nest under a group.`);
      return;
    }
    try {
      await saveLines.mutateAsync({
        version: plan.version,
        lines: toPlanLinesPayload(nextLines, plan.mode, currency),
      });
      snackbar.show({ message: `Added ${newLine.label} to ${plan.name}`, tone: 'income' });
      setStep('list');
      setTargetAccount(null);
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not add that budget line'));
    }
  };

  const handleAttachToExisting = async (line: PlanLineStatus) => {
    if (!targetAccount) return;
    const nextLines = allLines.map((entry) => {
      const editable = toEditable(entry);
      if (entry.id !== line.id) return editable;
      return {
        ...editable,
        accountIds: Array.from(new Set([...editable.accountIds, targetAccount.accountId])),
      };
    });
    try {
      await saveLines.mutateAsync({
        version: plan.version,
        lines: toPlanLinesPayload(nextLines, plan.mode, currency),
      });
      snackbar.show({
        message: `Added ${targetAccount.name} to ${planLineTitle(line)}`,
        tone: 'income',
      });
      setStep('list');
      setTargetAccount(null);
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not attach to that line'));
    }
  };

  const existingAccountLines = allLines.filter((l) => (l.categoryKeys?.length ?? 0) === 0);
  const previewPaise =
    plan.mode !== 'FIXED' && !parentId && percent
      ? (incomePaise * BigInt(Math.round((Number(percent) || 0) * 100))) / 10000n
      : null;

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        if (step === 'create') {
          setStep('list');
          setTargetAccount(null);
          return;
        }
        onClose();
      }}
      title={step === 'create' && targetAccount ? `Budget ${targetAccount.name}` : 'Unbudgeted spending'}
      description={
        step === 'create' && targetAccount
          ? `Spent ${fmt(minor(targetAccount.spentPaise))} this period · add to ${plan.name}`
          : `${unbudgeted.length} ${unbudgeted.length === 1 ? 'account' : 'accounts'} not covered by ${plan.name}`
      }
      height="86%"
      scroll={step === 'create'}
      footer={
        step === 'create' ? (
          <View style={styles.footerRow}>
            <Button
              label="Back"
              variant="outline"
              onPress={() => {
                setStep('list');
                setTargetAccount(null);
              }}
            />
            <Button
              label={saveLines.isPending ? 'Adding…' : 'Add budget line'}
              icon="checkmark"
              loading={saveLines.isPending}
              disabled={saveLines.isPending}
              style={styles.flex}
              onPress={() => void handleCreateLine()}
            />
          </View>
        ) : (
          <Button label="Done" variant="tonal" fullWidth onPress={onClose} />
        )
      }
    >
      {step === 'list' ? (
        <View style={styles.pickerBody}>
          <Card padding={space.md} style={{ gap: space.xs, borderColor: alpha(colors.warning, 0.35) }}>
            <Text variant="eyebrow" tone="muted">
              TOTAL UNBUDGETED SPEND
            </Text>
            <Money value={totalUnbudgeted} size="h2" color={colors.warning} />
            <Text variant="caption" tone="muted">
              Tap + Budget on any account to create a new line or group it under an existing one.
            </Text>
          </Card>

          {unbudgeted.length > 4 ? (
            <TextField
              placeholder="Filter unbudgeted accounts…"
              value={search}
              onChangeText={setSearch}
              icon="search-outline"
              autoCorrect={false}
            />
          ) : null}

          <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled">
            <View style={{ gap: space.sm, paddingBottom: space.xl }}>
              {ranked.length === 0 ? (
                <EmptyState
                  compact
                  icon="checkmark-circle-outline"
                  title={unbudgeted.length === 0 ? 'Everything is budgeted' : 'No matching accounts'}
                  body={
                    unbudgeted.length === 0
                      ? 'Every active expense account with spending is now tracked in your plan.'
                      : 'Try clearing your search filter.'
                  }
                />
              ) : (
                ranked.map((row) => {
                  const spent = minor(row.spentPaise);
                  const share = totalUnbudgeted > 0n ? Number(spent) / Number(totalUnbudgeted) : 0;
                  const acc = accById.get(row.accountId);
                  return (
                    <Card key={row.accountId} padding={space.md} style={{ gap: space.sm }}>
                      <View style={styles.rowBetween}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${row.name} ledger`}
                          style={({ pressed }) => [styles.flex, { gap: 2, opacity: pressed ? 0.72 : 1 }]}
                          onPress={() => {
                            onClose();
                            router.push({ pathname: '/ledger/[id]', params: { id: row.accountId } });
                          }}
                        >
                          <Text variant="label" numberOfLines={1}>
                            {row.name}
                          </Text>
                          <Text variant="caption" tone="muted">
                            {acc?.subType ? categoryLabel(acc.subType) : 'Expense'} · {Math.round(share * 100)}% of unbudgeted
                          </Text>
                        </Pressable>
                        <Money value={spent} size="body" color={colors.expense} />
                      </View>
                      <ProgressBar value={share} tone={colors.warning} height={6} />
                      <View style={styles.rowBetween}>
                        <Pressable
                          hitSlop={6}
                          onPress={() => {
                            onClose();
                            router.push({ pathname: '/ledger/[id]', params: { id: row.accountId } });
                          }}
                        >
                          <Text variant="caption" tone="primary">
                            View ledger →
                          </Text>
                        </Pressable>
                        <Button
                          label="Budget this"
                          size="sm"
                          variant="tonal"
                          icon="add-circle-outline"
                          onPress={() => {
                            void selectionHaptic();
                            openCreate(row);
                          }}
                        />
                      </View>
                    </Card>
                  );
                })
              )}
            </View>
          </ScrollView>
        </View>
      ) : targetAccount ? (
        <View style={styles.sheetGap}>
          {canTrackCategory ? (
            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                WHAT TO TRACK
              </Text>
              <SegmentedControl<'ACCOUNT' | 'CATEGORY'>
                dense
                value={trackMode}
                onChange={(next) => {
                  setTrackMode(next);
                  if (next === 'CATEGORY') {
                    setLabel(categoryLabel(selectedCatKey));
                  } else {
                    setLabel(targetAccount.name);
                  }
                }}
                options={[
                  { value: 'ACCOUNT', label: 'This account' },
                  { value: 'CATEGORY', label: `All ${categoryLabel(selectedCatKey)} (${categoryLiveCount})` },
                ]}
              />
              <Text variant="caption" tone="muted">
                {trackMode === 'CATEGORY'
                  ? `Dynamic: tracks ${categoryLiveCount} existing and any future ${categoryLabel(selectedCatKey)} accounts automatically.`
                  : `Tracks only the "${targetAccount.name}" ledger.`}
              </Text>
            </View>
          ) : null}

          <TextField label="Line name" value={label} onChangeText={setLabel} placeholder={targetAccount.name} />

          {rootGroups.length > 0 ? (
            <View style={styles.fieldGap}>
              <Text variant="eyebrow" tone="muted">
                PLACE IN PLAN
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Chip
                  label="Top-level line"
                  compact
                  selected={parentId === null}
                  onPress={() => setParentId(null)}
                />
                {rootGroups.map((group) => (
                  <Chip
                    key={group.id}
                    label={`Under ${planLineTitle(group)}`}
                    compact
                    selected={parentId === group.id}
                    onPress={() => setParentId(group.id)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {plan.mode !== 'FIXED' && parentId === null ? (
            <View style={{ gap: space.xs }}>
              <TextField
                label={`Target (% of income · ${remainingPercent}% left)`}
                placeholder="10"
                suffix="%"
                keyboardType="decimal-pad"
                value={percent}
                onChangeText={(t) => setPercent(sanitizeAmountInput(t))}
              />
              {previewPaise !== null && incomePaise > 0n ? (
                <Text variant="caption" tone="muted">
                  About {formatPaise(previewPaise, { currency, locale, decimals: 0 })} of this period&apos;s income.
                </Text>
              ) : null}
            </View>
          ) : null}

          {plan.mode !== 'PERCENT' || parentId !== null ? (
            <TextField
              label={parentId !== null ? 'Sub-limit (optional)' : 'Target limit'}
              placeholder="0"
              prefix={symbol}
              keyboardType="decimal-pad"
              amount
              value={fixedTarget}
              onChangeText={(t) => setFixedTarget(sanitizeAmountInput(t))}
            />
          ) : null}

          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text variant="label">Roll over unspent balance</Text>
              <Text variant="caption" tone="muted">
                Carry leftover funds into next period automatically.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Roll over unspent balance for new budget line"
              value={rollover}
              onValueChange={setRollover}
              trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
              thumbColor={colors.onPrimary}
            />
          </View>

          {existingAccountLines.length > 0 && trackMode === 'ACCOUNT' ? (
            <View style={{ gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.md }}>
              <Text variant="eyebrow" tone="muted">
                OR ADD TO AN EXISTING LINE
              </Text>
              <Text variant="caption" tone="muted">
                Track &quot;{targetAccount.name}&quot; inside a line you already created:
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: 4 }}>
                {existingAccountLines.map((line) => (
                  <Chip
                    key={line.id}
                    label={`+ ${planLineTitle(line)}`}
                    compact
                    onPress={() => void handleAttachToExisting(line)}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheetGap: { gap: space.md, paddingBottom: space.xl },
  fieldGap: { gap: space.xs },
  flex: { flex: 1, minWidth: 0 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  heroAmountRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  metricRow: { flexDirection: 'row', gap: space.xs + 2 },
  metricTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm + 2,
    paddingVertical: space.sm,
    gap: 2,
  },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  footerRow: { flexDirection: 'row', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  pickerBody: { flex: 1, minHeight: 0, gap: space.sm },
  pickerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: space.md,
  },
});
