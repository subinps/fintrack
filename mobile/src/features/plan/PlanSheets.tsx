import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Keyboard, Pressable, StyleSheet, Switch, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Dialog,
  ListItem,
  SegmentedControl,
  Sheet,
  Text,
  TextField,
  parseLocalIsoDate,
  toLocalIsoDate,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { alpha, radius, space } from '../../design-system/tokens';
import { useAddAccount, type Account } from '../../hooks/useQueries';
import { useOptionalAuth } from '../../context/AuthContext';
import api from '../../lib/api';
import {
  type BudgetPeriod,
  type BudgetStatus,
  type BudgetTemplate,
  type BudgetType,
  type Goal,
  useAutoContribute,
  useBudgetFromTemplate,
  useContributeToGoal,
  useCreateBudget,
  useCreateGoal,
  useInviteGoalMember,
  useUpdateBudget,
  useUpdateGoal,
} from '../../hooks/useBudgets';
import {
  type EditableBudgetLine,
  type PlanMode,
  type PlanPeriod,
  type PlanStatus,
  rootPercentTotal,
  toPlanLinesPayload,
  useCreatePlan,
  usePlanWeeks,
  useSavePlanLines,
  useSaveWeeks,
  useUpdatePlan,
} from '../../hooks/useBudgetPlans';
import { currencySymbol, formatPaise, majorToMinor, minor, minorToDecimal, sanitizeAmountInput } from '../../lib/money';
import { errorCode, errorMessage, notifyError } from '../../lib/notify';
import { categoryLabel, defaultCategoryRows, slugify } from '../../lib/categories';

const cleanDecimal = (paiseStr: string, currency: string) => {
  const val = minor(paiseStr);
  if (val === 0n) return '';
  const text = minorToDecimal(val, currency);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

let draftSeq = 0;
const newLineDraft = (): EditableBudgetLine => ({
  key: `pl-${++draftSeq}`,
  parentId: null,
  accountIds: [],
  categoryKeys: [],
  label: '',
  percent: '',
  target: '',
  rollover: false,
  cap: '',
});

const categoryOf = (account: Account) => (account.subType ?? '').trim() || 'Other';
const subTypeKeyOf = (account: Account) => (account.subType ? slugify(account.subType) : '');

// ---------------------------------------------------------------------------
// 1. New Income Budget Plan Sheet
// ---------------------------------------------------------------------------

const INCOME_PLAN_TEMPLATES = [
  {
    id: '50-30-20',
    label: '50 / 30 / 20',
    subtitle: 'Needs 50%, Wants 30%, Savings 20%',
    lines: [
      { label: 'Needs', percent: 50 },
      { label: 'Wants', percent: 30 },
      { label: 'Savings', percent: 20 },
    ],
  },
  {
    id: 'zero-based',
    label: 'Essentials / Lifestyle',
    subtitle: 'Housing 40%, Food 25%, Wants 15%, Savings 20%',
    lines: [
      { label: 'Housing & Bills', percent: 40 },
      { label: 'Food & Transport', percent: 25 },
      { label: 'Fun & Wants', percent: 15 },
      { label: 'Savings', percent: 20 },
    ],
  },
  {
    id: 'blank',
    label: 'Start blank',
    subtitle: 'Add your own lines manually',
    lines: [],
  },
] as const;

export function NewPlanSheet({
  visible,
  monthKey,
  plan,
  onCreated,
  onClose,
}: {
  visible: boolean;
  monthKey: string;
  plan?: PlanStatus | null;
  onCreated?: (planId: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const isLocalMode = useOptionalAuth()?.isLocalMode ?? false;
  const snackbar = useSnackbar();
  const createPlan = useCreatePlan();
  const updatePlan = useUpdatePlan();
  const isEdit = Boolean(plan);

  const [name, setName] = useState('Monthly plan');
  const [period, setPeriod] = useState<PlanPeriod>('MONTHLY');
  const [mode, setMode] = useState<PlanMode>('PERCENT');
  const [rolloverDefault, setRolloverDefault] = useState(false);
  const [templateId, setTemplateId] = useState<'50-30-20' | 'zero-based' | 'blank'>('50-30-20');

  useEffect(() => {
    if (!visible) return;
    if (plan) {
      setName(plan.name);
      setPeriod(plan.period);
      setMode(plan.mode);
      setRolloverDefault(plan.rolloverDefault);
    } else {
      setName('Monthly plan');
      setPeriod('MONTHLY');
      setMode('PERCENT');
      setRolloverDefault(false);
      setTemplateId('50-30-20');
    }
  }, [visible, plan]);

  const submit = async () => {
    Keyboard.dismiss();
    const cleanName = name.trim();
    if (!cleanName) {
      notifyError('Give the plan a name');
      return;
    }
    try {
      if (plan) {
        await updatePlan.mutateAsync({
          id: plan.id,
          name: cleanName,
          period,
          mode,
          rolloverDefault,
          version: plan.version,
        });
        snackbar.show({ message: 'Plan settings updated', tone: 'income' });
      } else {
        const created = await createPlan.mutateAsync({
          name: cleanName,
          period,
          mode,
          rolloverDefault,
          anchorMonth: monthKey,
        });
        const tpl = INCOME_PLAN_TEMPLATES.find((t) => t.id === templateId);
        if (created?.id && tpl && tpl.lines.length > 0 && mode !== 'FIXED') {
          await api.put(`/budget-plans/${created.id}/lines`, {
            version: created.version ?? 1,
            lines: tpl.lines.map((line, index) => ({
              label: line.label,
              percent: line.percent,
              accountIds: [],
              categoryKeys: [],
              order: index,
              rollover: rolloverDefault,
            })),
          });
          await queryClient.invalidateQueries({ queryKey: ['budget-plans'] });
        }
        if (created?.id) onCreated?.(String(created.id));
        if (!tpl || tpl.lines.length === 0) {
          snackbar.show({ message: 'Plan created. Now add your budget lines.', tone: 'income' });
        }
      }
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, isEdit ? 'Could not update that plan' : 'Could not create that plan'));
    }
  };

  const busy = createPlan.isPending || updatePlan.isPending;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={isEdit ? 'Edit income plan' : 'Step 1 of 2 · New income plan'}
      description={
        isEdit
          ? 'Rename this income plan or change its period and rollover rules.'
          : 'Like slicing a pizza: divide your monthly income (50% Needs, 30% Wants, 20% Savings). Next, you will pick which categories go into each slice.'
      }
      footer={
        <Button
          label={
            busy
              ? isEdit
                ? 'Saving…'
                : 'Preparing lines…'
              : isEdit
                ? 'Save settings'
                : 'Next: Set up lines'
          }
          iconRight={isEdit ? undefined : 'arrow-forward'}
          loading={busy}
          disabled={busy}
          onPress={() => void submit()}
          size="lg"
        />
      }
    >
      <View style={styles.sheetGap}>
        <TextField label="Plan name" placeholder="Monthly plan" value={name} onChangeText={setName} />

        {!isEdit && mode !== 'FIXED' ? (
          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              STARTER TEMPLATE
            </Text>
            <View style={{ gap: space.xs }}>
              {INCOME_PLAN_TEMPLATES.map((tpl) => {
                const selected = templateId === tpl.id;
                return (
                  <Pressable
                    key={tpl.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setTemplateId(tpl.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: space.sm,
                      paddingHorizontal: space.md,
                      paddingVertical: space.sm + 2,
                      borderRadius: radius.sm,
                      backgroundColor: selected ? colors.primarySoft : colors.surfaceStrong,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                        {tpl.label}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {tpl.subtitle}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={18}
                      color={selected ? colors.primary : colors.mutedForeground}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.fieldGap}>
          <Text variant="eyebrow" tone="muted">
            PERIOD
          </Text>
          <SegmentedControl<PlanPeriod>
            dense
            value={period}
            onChange={setPeriod}
            options={[
              { value: 'MONTHLY', label: 'Monthly' },
              { value: 'WEEKLY', label: 'Weekly' },
              { value: 'YEARLY', label: 'Yearly' },
            ]}
          />
        </View>

        <View style={styles.fieldGap}>
          <Text variant="eyebrow" tone="muted">
            LINE STYLE
          </Text>
          <SegmentedControl<PlanMode>
            dense
            value={mode}
            onChange={setMode}
            options={[
              { value: 'PERCENT', label: '% Income' },
              { value: 'FIXED', label: 'Fixed' },
              { value: 'HYBRID', label: 'Mixed' },
            ]}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text variant="label">Roll over unspent amounts</Text>
            <Text variant="caption" tone="muted">
              Carry leftover money into the next period by default.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Roll over unspent amounts by default"
            value={rolloverDefault}
            onValueChange={setRolloverDefault}
            trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
            thumbColor={colors.onPrimary}
          />
        </View>
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 2. Plan Lines Editor Sheet (with inline multi-account picker, zero nested modals)
// ---------------------------------------------------------------------------

export function PlanLinesSheet({
  visible,
  plan,
  accounts,
  initialNewAccountId,
  onClose,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  accounts: Account[];
  initialNewAccountId?: number | null;
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);
  const saveLines = useSavePlanLines(plan?.id ?? null);
  const addAccount = useAddAccount();

  const [drafts, setDrafts] = useState<EditableBudgetLine[]>([]);
  const [trackModes, setTrackModes] = useState<Record<string, 'ACCOUNTS' | 'CATEGORIES'>>({});
  const [step, setStep] = useState<'lines' | 'pickAccounts' | 'pickCategories'>('lines');
  const [showGroupGuide, setShowGroupGuide] = useState(false);
  const [showAllInScopedPicker, setShowAllInScopedPicker] = useState(false);
  const [pickingKey, setPickingKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [createdAccounts, setCreatedAccounts] = useState<Account[]>([]);

  const allActiveAccounts = useMemo(() => {
    const merged = new Map<number, Account>();
    for (const acc of accounts) merged.set(acc.id, acc);
    for (const acc of createdAccounts) {
      if (!merged.has(acc.id)) merged.set(acc.id, acc);
    }
    return [...merged.values()];
  }, [accounts, createdAccounts]);

  const expenseAccounts = useMemo(() => {
    const merged = new Map<number, Account>();
    for (const acc of accounts) {
      if (acc.type === 'EXPENSE') merged.set(acc.id, acc);
    }
    for (const acc of createdAccounts) {
      if (acc.type === 'EXPENSE' && !merged.has(acc.id)) merged.set(acc.id, acc);
    }
    return [...merged.values()];
  }, [accounts, createdAccounts]);
  const accountById = useMemo(() => new Map(expenseAccounts.map((a) => [a.id, a])), [expenseAccounts]);

  const planRef = useRef(plan);
  planRef.current = plan;
  const expenseAccountsRef = useRef(expenseAccounts);
  expenseAccountsRef.current = expenseAccounts;
  const currencyRef = useRef(currency);
  currencyRef.current = currency;

  const planId = plan?.id ?? null;

  useEffect(() => {
    const currentPlan = planRef.current;
    if (!visible || !currentPlan) return;
    setStep('lines');
    setPickingKey(null);
    setSearch('');

    const flattened: EditableBudgetLine[] = [];
    const nextModes: Record<string, 'ACCOUNTS' | 'CATEGORIES'> = {};
    const walk = (lines: PlanStatus['lines']) => {
      for (const line of lines) {
        const key = `pl-${++draftSeq}`;
        const categoryKeys = line.categoryKeys ?? [];
        flattened.push({
          key,
          id: line.id,
          parentId: line.parentId,
          accountIds: line.accountIds ?? [],
          categoryKeys,
          label: line.label ?? '',
          percent: line.percent != null ? String(Math.round(line.percent * 100) / 100) : '',
          target: cleanDecimal(line.baseTargetPaise, currencyRef.current),
          rollover: line.rollover,
          cap: '',
        });
        nextModes[key] = categoryKeys.length > 0 ? 'CATEGORIES' : 'ACCOUNTS';
        if (line.children?.length) walk(line.children);
      }
    };
    walk(currentPlan.lines ?? []);

    if (initialNewAccountId) {
      const acc = expenseAccountsRef.current.find((a) => a.id === initialNewAccountId);
      const nextDraft = {
        ...newLineDraft(),
        accountIds: [initialNewAccountId],
        label: acc?.name ?? '',
        rollover: currentPlan.rolloverDefault,
      };
      flattened.push(nextDraft);
      nextModes[nextDraft.key] = 'ACCOUNTS';
    } else if (flattened.length === 0) {
      const nextDraft = { ...newLineDraft(), rollover: currentPlan.rolloverDefault };
      flattened.push(nextDraft);
      nextModes[nextDraft.key] = 'ACCOUNTS';
    }
    setDrafts(flattened);
    setTrackModes(nextModes);
  }, [visible, planId, initialNewAccountId]);

  const percentTotal = rootPercentTotal(drafts);
  const overHundred = plan ? plan.mode !== 'FIXED' && percentTotal > 100 : false;

  const groupedAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, Account[]>();
    for (const acc of expenseAccounts) {
      const cat = categoryOf(acc);
      if (q && !acc.name.toLowerCase().includes(q) && !cat.toLowerCase().includes(q)) continue;
      map.set(cat, [...(map.get(cat) ?? []), acc]);
    }
    return [...map.entries()]
      .map(([category, rows]) => ({
        category,
        rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => a.category.localeCompare(b.category));
  }, [expenseAccounts, search]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; type: string; count: number; accountNames: string[] }>();
    for (const row of defaultCategoryRows()) {
      if (row.type !== 'EXPENSE') continue;
      map.set(row.key, { key: row.key, label: row.name, type: row.type, count: 0, accountNames: [] });
    }
    for (const acc of allActiveAccounts) {
      const key = subTypeKeyOf(acc);
      if (!key || key === 'category') continue;
      const existing = map.get(key) ?? {
        key,
        label: categoryLabel(key),
        type: acc.type,
        count: 0,
        accountNames: [],
      };
      existing.count += 1;
      existing.accountNames.push(acc.name);
      map.set(key, existing);
    }
    const q = search.trim().toLowerCase();
    const rank = (type: string) =>
      type === 'EXPENSE' ? 0 : type === 'ASSET' ? 1 : type === 'LIABILITY' ? 2 : type === 'INCOME' ? 3 : 4;
    return [...map.values()]
      .filter((item) => !q || item.label.toLowerCase().includes(q) || item.key.includes(q))
      .sort((a, b) => rank(a.type) - rank(b.type) || b.count - a.count || a.label.localeCompare(b.label));
  }, [allActiveAccounts, search]);

  const activeDraft = drafts.find((d) => d.key === pickingKey) ?? null;

  const usedByOtherSibling = useMemo(() => {
    const accountsMap = new Map<number, string>();
    const categoriesMap = new Map<string, string>();
    if (!activeDraft) return { accountsMap, categoriesMap };
    for (const d of drafts) {
      if (d.key === activeDraft.key) continue;
      if ((d.parentId ?? null) !== (activeDraft.parentId ?? null)) continue;
      const owner = d.label.trim() || 'another line';
      for (const id of d.accountIds) {
        if (!accountsMap.has(id)) accountsMap.set(id, owner);
      }
      for (const key of d.categoryKeys ?? []) {
        if (!categoriesMap.has(key)) categoriesMap.set(key, owner);
      }
    }
    return { accountsMap, categoriesMap };
  }, [drafts, activeDraft]);

  const activeParentDraft = useMemo(() => {
    if (!activeDraft?.parentId) return null;
    return drafts.find((d) => d.id === activeDraft.parentId) ?? null;
  }, [activeDraft, drafts]);

  const activeParentMatchedIds = useMemo(() => {
    if (!activeParentDraft) return new Set<number>();
    const ids = new Set<number>();
    for (const id of activeParentDraft.accountIds ?? []) ids.add(id);
    const parentCats = activeParentDraft.categoryKeys ?? [];
    if (parentCats.length > 0) {
      for (const acc of expenseAccounts) {
        if (parentCats.includes(subTypeKeyOf(acc))) ids.add(acc.id);
      }
    }
    return ids;
  }, [activeParentDraft, expenseAccounts]);

  const isParentScoped = activeParentMatchedIds.size > 0;
  const scopedGroupedAccounts = useMemo(() => {
    if (!isParentScoped || showAllInScopedPicker) return groupedAccounts;
    const selectedSet = new Set(activeDraft?.accountIds ?? []);
    return groupedAccounts
      .map((group) => ({
        ...group,
        rows: group.rows.filter(
          (acc) => activeParentMatchedIds.has(acc.id) || selectedSet.has(acc.id),
        ),
      }))
      .filter((group) => group.rows.length > 0);
  }, [activeDraft, activeParentMatchedIds, groupedAccounts, isParentScoped, showAllInScopedPicker]);

  const makeLineUuid = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  };

  const addSubLineToDraft = (parentKey: string) => {
    let newKey = '';
    setDrafts((cur) => {
      const parentIdx = cur.findIndex((d) => d.key === parentKey);
      if (parentIdx === -1) return cur;
      const parent = cur[parentIdx];
      const ensuredParentId = parent.id ?? makeLineUuid();
      const updated = parent.id
        ? [...cur]
        : cur.map((d) => (d.key === parentKey ? { ...d, id: ensuredParentId } : d));
      let insertAt = parentIdx + 1;
      while (insertAt < updated.length && updated[insertAt].parentId === ensuredParentId) {
        insertAt += 1;
      }
      const nextDraft: EditableBudgetLine = {
        ...newLineDraft(),
        id: makeLineUuid(),
        parentId: ensuredParentId,
        rollover: parent.rollover,
      };
      newKey = nextDraft.key;
      updated.splice(insertAt, 0, nextDraft);
      return updated;
    });
    if (newKey) {
      setTrackModes((cur) => ({ ...cur, [newKey]: 'ACCOUNTS' }));
    }
  };

  const updateDraft = (key: string, patch: Partial<EditableBudgetLine>) => {
    setDrafts((cur) => cur.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const toggleCategoryOnPicking = (catKey: string) => {
    if (!pickingKey || !activeDraft) return;
    const current = activeDraft.categoryKeys ?? [];
    const next = current.includes(catKey)
      ? current.filter((item) => item !== catKey)
      : [...current, catKey];
    const autoLabel =
      !activeDraft.label.trim() && next.length === 1 ? categoryLabel(next[0]) : activeDraft.label;
    updateDraft(pickingKey, { categoryKeys: next, label: autoLabel });
  };

  const toggleAccountOnPicking = (id: number, labelFallback?: string) => {
    if (!pickingKey || !activeDraft) return;
    const next = activeDraft.accountIds.includes(id)
      ? activeDraft.accountIds.filter((item) => item !== id)
      : [...activeDraft.accountIds, id];
    const autoLabel =
      !activeDraft.label && next.length === 1
        ? accountById.get(next[0])?.name ?? labelFallback ?? ''
        : activeDraft.label;
    updateDraft(pickingKey, { accountIds: next, label: autoLabel });
  };

  const trimmedSearch = search.trim();
  const hasExactMatch = useMemo(
    () =>
      trimmedSearch.length > 0 &&
      expenseAccounts.some((acc) => acc.name.toLowerCase() === trimmedSearch.toLowerCase()),
    [expenseAccounts, trimmedSearch],
  );

  const createAndSelectExpenseAccount = async () => {
    if (!trimmedSearch || addAccount.isPending) return;
    try {
      const created = await addAccount.mutateAsync({ name: trimmedSearch, type: 'EXPENSE' });
      setCreatedAccounts((cur) => [...cur, created]);
      toggleAccountOnPicking(created.id, created.name);
      setSearch('');
      snackbar.show({ message: `Created "${created.name}"`, tone: 'income' });
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not create expense category'));
    }
  };

  const save = async () => {
    if (!plan) return;
    if (overHundred) {
      notifyError('Percentages add up to more than 100%');
      return;
    }
    const parentIds = new Set(drafts.map((d) => d.parentId).filter((id): id is string => Boolean(id)));
    const unlinked = drafts.find(
      (d) =>
        !(d.id && parentIds.has(d.id)) &&
        d.accountIds.length === 0 &&
        (d.categoryKeys?.length ?? 0) === 0,
    );
    if (unlinked) {
      notifyError(
        `Link at least one expense category or account for "${unlinked.label.trim() || 'your budget line'}" so spending is tracked.`,
      );
      return;
    }
    Keyboard.dismiss();
    try {
      const payload = toPlanLinesPayload(drafts, plan.mode, currency);
      await saveLines.mutateAsync({ version: plan.version, lines: payload });
      snackbar.show({ message: 'Plan lines saved', tone: 'income' });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not save the plan lines'));
      // VERSION_CONFLICT: the drafts in this sheet are based on a stale plan
      // version. Close so reopening shows the refreshed plan instead of
      // letting the user retry the same doomed save.
      if (errorCode(cause) === 'VERSION_CONFLICT') onClose();
    }
  };

  const planMode = plan?.mode ?? 'FIXED';

  return (
    <Sheet
      visible={visible && Boolean(plan)}
      onClose={() => {
        if (step === 'pickAccounts' || step === 'pickCategories') {
          setStep('lines');
          return;
        }
        onClose();
      }}
      height={step !== 'lines' ? '82%' : '85%'}
      scroll={step === 'lines'}
      title={
        step === 'pickCategories'
          ? 'Track categories dynamically'
          : step === 'pickAccounts'
            ? 'Group expense accounts'
            : `Edit ${plan?.name ?? 'plan'}`
      }
      description={
        step === 'pickCategories'
          ? 'New accounts added under selected categories are tracked automatically.'
          : step === 'pickAccounts'
            ? 'Pick one or more expense accounts tracked by this budget line.'
            : `${planMode !== 'FIXED' ? `${Math.round(percentTotal * 100) / 100}% of 100% allocated` : `${drafts.length} lines`}`
      }
      footer={
        step !== 'lines' ? (
          <Button label="Done selecting" onPress={() => setStep('lines')} size="lg" />
        ) : (
          <Button
            label={saveLines.isPending ? 'Saving…' : 'Save plan'}
            onPress={() => void save()}
            disabled={saveLines.isPending || overHundred || !plan}
            loading={saveLines.isPending}
            size="lg"
          />
        )
      }
    >
      {step === 'pickCategories' ? (
        <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
          <TextField
            placeholder="Search categories…"
            value={search}
            onChangeText={setSearch}
            icon="search-outline"
            autoCorrect={false}
          />
          <ScrollView
            style={{ flex: 1, minHeight: 0 }}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
          >
            <View style={{ gap: space.sm, paddingBottom: space.md }}>
              {categoryOptions.length === 0 ? (
                <Text variant="body" tone="muted" align="center" style={{ paddingVertical: space.lg }}>
                  No matching categories.
                </Text>
              ) : (
                <Card padding={0}>
                  {categoryOptions.map((item, idx) => {
                    const checked = activeDraft?.categoryKeys?.includes(item.key) ?? false;
                    const usedIn = !checked ? usedByOtherSibling.categoriesMap.get(item.key) : undefined;
                    const subtitle = usedIn
                      ? `Already in ${usedIn} (cannot double-count)`
                      : item.count === 0
                        ? '0 accounts yet · auto-tracks new ones'
                        : `${item.count} account${item.count === 1 ? '' : 's'} · ${item.accountNames.slice(0, 3).join(', ')}${item.accountNames.length > 3 ? '…' : ''}`;
                    return (
                      <ListItem
                        key={item.key}
                        title={item.label}
                        subtitle={subtitle}
                        icon={checked ? 'checkmark-circle' : usedIn ? 'lock-closed-outline' : 'ellipse-outline'}
                        iconTone={checked ? colors.primary : colors.mutedForeground}
                        divider={idx < categoryOptions.length - 1}
                        onPress={usedIn ? undefined : () => toggleCategoryOnPicking(item.key)}
                      />
                    );
                  })}
                </Card>
              )}
            </View>
          </ScrollView>
        </View>
      ) : step === 'pickAccounts' ? (
        <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
          <TextField
            placeholder="Search or type new category…"
            value={search}
            onChangeText={setSearch}
            icon="search-outline"
            autoCorrect={false}
          />
          {isParentScoped ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
              <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
                {showAllInScopedPicker
                  ? 'Showing all expense accounts'
                  : `Showing accounts in ${activeParentDraft?.label.trim() || 'parent group'}`}
              </Text>
              <Chip
                label={showAllInScopedPicker ? 'Parent only' : 'Show all'}
                compact
                onPress={() => setShowAllInScopedPicker((cur) => !cur)}
              />
            </View>
          ) : null}
          <ScrollView
            style={{ flex: 1, minHeight: 0 }}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
          >
            <View style={{ gap: space.md, paddingBottom: space.md }}>
              {trimmedSearch && !hasExactMatch ? (
                <Card padding={0}>
                  <ListItem
                    title={addAccount.isPending ? `Creating “${trimmedSearch}”…` : `Create “${trimmedSearch}” expense category`}
                    subtitle="Adds a new expense category and selects it for this line"
                    icon="add-circle"
                    iconTone={colors.primaryStrong}
                    onPress={() => void createAndSelectExpenseAccount()}
                  />
                </Card>
              ) : null}
              {scopedGroupedAccounts.length === 0 ? (
                <Text variant="body" tone="muted" align="center" style={{ paddingVertical: space.lg }}>
                  {trimmedSearch
                    ? 'No matching expense categories yet. Tap above to create it.'
                    : 'No expense categories yet. Type a name above to create one.'}
                </Text>
              ) : (
                scopedGroupedAccounts.map((group) => (
                  <View key={group.category} style={{ gap: space.xs }}>
                    <Text variant="eyebrow" tone="muted">
                      {group.category.toUpperCase()}
                    </Text>
                    <Card padding={0}>
                      {group.rows.map((acc, idx) => {
                        const checked = activeDraft?.accountIds.includes(acc.id) ?? false;
                        const usedIn = !checked ? usedByOtherSibling.accountsMap.get(acc.id) : undefined;
                        return (
                          <ListItem
                            key={acc.id}
                            title={acc.name}
                            subtitle={usedIn ? `Already in ${usedIn} (cannot double-count)` : undefined}
                            icon={checked ? 'checkmark-circle' : usedIn ? 'lock-closed-outline' : 'ellipse-outline'}
                            iconTone={checked ? colors.primary : colors.mutedForeground}
                            divider={idx < group.rows.length - 1}
                            onPress={usedIn ? undefined : () => toggleAccountOnPicking(acc.id)}
                          />
                        );
                      })}
                    </Card>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        </View>
      ) : (
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          {/* Collapsible visual guide explaining groups & sub-lines clearly */}
          <Card padding={0}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showGroupGuide }}
              onPress={() => setShowGroupGuide((cur) => !cur)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: space.md,
                paddingVertical: space.sm + 2,
                gap: space.sm,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, flex: 1 }}>
                <Ionicons name="layers-outline" size={16} color={colors.primary} />
                <Text variant="label">How groups &amp; sub-lines work</Text>
              </View>
              <Ionicons
                name={showGroupGuide ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.mutedForeground}
              />
            </Pressable>
            {showGroupGuide ? (
              <View
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                  padding: space.md,
                  gap: space.sm,
                }}
              >
                <Text variant="caption" tone="muted">
                  Split one big budget into smaller caps without double-counting:
                </Text>
                <View
                  style={{
                    backgroundColor: colors.surface,
                    borderRadius: radius.sm,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.border,
                    padding: space.sm + 2,
                    gap: 4,
                  }}
                >
                  <Text variant="caption" weight="600">
                    Food &amp; Dining · {symbol}15,000{' '}
                    <Text variant="caption" tone="muted">
                      (or {symbol}0 to auto-sum)
                    </Text>
                  </Text>
                  <View
                    style={{
                      marginLeft: space.md,
                      paddingLeft: space.sm,
                      borderLeftWidth: 2,
                      borderLeftColor: alpha(colors.primary, 0.4),
                      gap: 2,
                    }}
                  >
                    <Text variant="caption" tone="muted">
                      Groceries · {symbol}9,000
                    </Text>
                    <Text variant="caption" tone="muted">
                      Dining Out · {symbol}6,000
                    </Text>
                  </View>
                </View>
                <Text variant="caption" tone="muted">
                  Spending rolls up automatically. Only top-level lines count toward 100% of income.
                </Text>
              </View>
            ) : null}
          </Card>

          {overHundred ? (
            <Text variant="caption" tone="expense">
              Total percentage exceeds 100% ({Math.round(percentTotal * 10) / 10}%). Reduce a line before saving.
            </Text>
          ) : null}

          {drafts.map((draft, idx) => {
            const catKeys = draft.categoryKeys ?? [];
            const mode = trackModes[draft.key] ?? (catKeys.length > 0 ? 'CATEGORIES' : 'ACCOUNTS');
            const names = draft.accountIds.map((id) => accountById.get(id)?.name).filter(Boolean);
            const catNames = catKeys.map((key) => categoryLabel(key));
            const liveCount =
              catKeys.length > 0
                ? allActiveAccounts.filter((acc) => catKeys.includes(subTypeKeyOf(acc))).length
                : 0;
            const childDrafts = draft.id ? drafts.filter((d) => d.parentId === draft.id) : [];
            const childCount = childDrafts.length;
            const childTargetSum = childDrafts.reduce((sum, entry) => {
              const parsed = Number.parseFloat(entry.target);
              return sum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
            }, 0);
            const ownTarget = Number.parseFloat(draft.target);
            const hasOwnTarget = Number.isFinite(ownTarget) && ownTarget > 0;
            const subLinesExceed = hasOwnTarget && childTargetSum > ownTarget;
            const parentDraft = draft.parentId ? drafts.find((d) => d.id === draft.parentId) ?? null : null;
            const parentName = parentDraft
              ? parentDraft.label.trim() ||
                (parentDraft.categoryKeys ?? []).map((key) => categoryLabel(key)).join(', ') ||
                'Group'
              : null;
            const removeDraft = () => {
              const removedIds = new Set<string>();
              if (draft.id) removedIds.add(draft.id);
              let grew = removedIds.size > 0;
              while (grew) {
                grew = false;
                for (const entry of drafts) {
                  if (entry.id && entry.parentId && removedIds.has(entry.parentId) && !removedIds.has(entry.id)) {
                    removedIds.add(entry.id);
                    grew = true;
                  }
                }
              }
              setDrafts((cur) => cur.filter((d) => d.key !== draft.key && !(d.id && removedIds.has(d.id))));
            };
            return (
              <Card
                key={draft.key}
                padding={space.md}
                style={[
                  { gap: space.sm },
                  parentDraft
                    ? {
                        marginLeft: space.md,
                        borderLeftWidth: 3,
                        borderLeftColor: colors.primary,
                      }
                    : childCount > 0
                      ? {
                          borderColor: alpha(colors.primary, 0.35),
                        }
                      : null,
                ]}
              >
                <View style={styles.lineTopRow}>
                  <Text variant="eyebrow" tone={childCount > 0 ? 'primary' : 'muted'} style={{ flex: 1 }}>
                    {parentName
                      ? `SUB-LINE OF ${parentName.toUpperCase()}`
                      : childCount > 0
                        ? `GROUP ${idx + 1} · ${childCount} ${childCount === 1 ? 'SUB-LINE' : 'SUB-LINES'}`
                        : `LINE ${idx + 1}`}
                  </Text>
                  {parentDraft ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move line ${idx + 1} to top level`}
                      onPress={() => updateDraft(draft.key, { parentId: null })}
                      hitSlop={8}
                      style={{ marginRight: space.sm }}
                    >
                      <Text variant="caption" color={colors.primaryStrong}>
                        Top level
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove line ${idx + 1}`}
                    onPress={removeDraft}
                    hitSlop={14}
                    style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.expense} />
                  </Pressable>
                </View>
                {childCount > 0 ? (
                  <View
                    style={{
                      paddingHorizontal: space.sm,
                      paddingVertical: space.xs + 2,
                      borderRadius: radius.xs,
                      backgroundColor: subLinesExceed ? alpha(colors.warning, 0.14) : alpha(colors.primary, 0.08),
                    }}
                  >
                    <Text variant="caption" color={subLinesExceed ? colors.warning : colors.foreground}>
                      {hasOwnTarget
                        ? `Sub-lines sum to ${symbol}${childTargetSum.toLocaleString(locale)} of ${symbol}${ownTarget.toLocaleString(locale)}${subLinesExceed ? ' (exceeds limit)' : ''}`
                        : childTargetSum > 0
                          ? `Group limit auto-sums from sub-lines: ${symbol}${childTargetSum.toLocaleString(locale)}`
                          : 'Leave limit at 0 to auto-sum from sub-lines. Direct ledgers below are optional.'}
                    </Text>
                  </View>
                ) : parentName ? (
                  <Text variant="caption" tone="muted">
                    Counts inside {parentName}&apos;s budget (does not add separately to 100%).
                  </Text>
                ) : null}

                <SegmentedControl
                  value={mode}
                  onChange={(nextMode) => {
                    setTrackModes((cur) => ({ ...cur, [draft.key]: nextMode }));
                    if (nextMode === 'CATEGORIES') {
                      updateDraft(draft.key, { accountIds: [] });
                    } else {
                      updateDraft(draft.key, { categoryKeys: [] });
                    }
                  }}
                  options={[
                    { value: 'ACCOUNTS', label: 'Accounts' },
                    { value: 'CATEGORIES', label: 'Categories' },
                  ]}
                />

                {mode === 'CATEGORIES' ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Pick categories to track dynamically"
                    onPress={() => {
                      Keyboard.dismiss();
                      setPickingKey(draft.key);
                      setSearch('');
                      setStep('pickCategories');
                    }}
                    style={({ pressed }) => [
                      styles.accountBtn,
                      { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons name="sparkles-outline" size={16} color={catNames.length ? colors.primaryStrong : colors.mutedForeground} />
                    <Text
                      variant="label"
                      numberOfLines={1}
                      color={catNames.length ? colors.foreground : colors.mutedForeground}
                      style={styles.flex}
                    >
                      {catNames.length === 0
                        ? 'Pick categories (dynamic)…'
                        : `${catNames[0]}${catNames.length > 1 ? ` +${catNames.length - 1}` : ''} · ${liveCount} live account${liveCount === 1 ? '' : 's'}`}
                    </Text>
                    <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Pick expense accounts for this line"
                    onPress={() => {
                      Keyboard.dismiss();
                      setPickingKey(draft.key);
                      setSearch('');
                      setShowAllInScopedPicker(false);
                      setStep('pickAccounts');
                    }}
                    style={({ pressed }) => [
                      styles.accountBtn,
                      { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons name="layers-outline" size={16} color={names.length ? colors.primaryStrong : colors.mutedForeground} />
                    <Text
                      variant="label"
                      numberOfLines={1}
                      color={names.length ? colors.foreground : colors.mutedForeground}
                      style={styles.flex}
                    >
                      {names.length === 0
                        ? 'Pick expense accounts…'
                        : names.length === 1
                          ? names[0]
                          : `${names[0]} +${names.length - 1} more`}
                    </Text>
                    <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
                  </Pressable>
                )}

                <TextField
                  label="Line name"
                  placeholder="e.g. Food & Dining"
                  value={draft.label}
                  onChangeText={(text) => updateDraft(draft.key, { label: text })}
                />

                <View style={styles.cellsRow}>
                  {planMode !== 'FIXED' && !parentDraft ? (
                    <View style={styles.flex}>
                      <TextField
                        label="% of income"
                        placeholder="20"
                        suffix="%"
                        keyboardType="decimal-pad"
                        value={draft.percent}
                        onChangeText={(text) => updateDraft(draft.key, { percent: sanitizeAmountInput(text) })}
                      />
                    </View>
                  ) : null}
                  <View style={styles.flex}>
                    <TextField
                      label={planMode === 'PERCENT' ? (parentDraft ? 'Sub-limit ₹ (optional)' : 'Fallback ₹ (optional)') : 'Target limit'}
                      prefix={symbol}
                      placeholder="0"
                      keyboardType="decimal-pad"
                      value={draft.target}
                      onChangeText={(text) => updateDraft(draft.key, { target: sanitizeAmountInput(text) })}
                    />
                  </View>
                </View>

                <View style={styles.switchRow}>
                  <Text variant="caption" tone="muted">
                    Roll over unspent
                  </Text>
                  <Switch
                    accessibilityLabel={`Roll over unspent for line ${idx + 1}`}
                    value={draft.rollover}
                    onValueChange={(val) => updateDraft(draft.key, { rollover: val })}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                </View>

                {!parentDraft ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Add sub-line under ${draft.label.trim() || `line ${idx + 1}`}`}
                    onPress={() => addSubLineToDraft(draft.key)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: space.xs,
                      paddingVertical: space.xs + 2,
                      borderRadius: radius.sm,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: alpha(colors.primary, 0.35),
                      backgroundColor: alpha(colors.primary, 0.06),
                      opacity: pressed ? 0.72 : 1,
                    })}
                  >
                    <Ionicons name="add-circle-outline" size={15} color={colors.primaryStrong} />
                    <Text variant="caption" weight="600" color={colors.primaryStrong}>
                      Add sub-line
                    </Text>
                  </Pressable>
                ) : null}
              </Card>
            );
          })}

          <Button
            label="Add budget line"
            variant="outline"
            icon="add-circle-outline"
            onPress={() => {
              const nextDraft = { ...newLineDraft(), rollover: plan?.rolloverDefault ?? false };
              setDrafts((cur) => [...cur, nextDraft]);
              setTrackModes((cur) => ({ ...cur, [nextDraft.key]: 'ACCOUNTS' }));
            }}
          />
        </View>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 3. Weekly Income Sheet
// ---------------------------------------------------------------------------

export function WeeklyIncomeSheet({
  visible,
  plan,
  onClose,
}: {
  visible: boolean;
  plan: PlanStatus | null;
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);
  const weeksQuery = usePlanWeeks(visible && plan ? plan.id : null, plan?.monthKey);
  const saveWeeks = useSaveWeeks(plan?.id ?? null, plan?.monthKey);

  const [rows, setRows] = useState<{ weekIndex: number; weekStart: string; amount: string }[]>([]);

  useEffect(() => {
    if (!visible) return;
    const loaded = (weeksQuery.data ?? []).map((w) => ({
      weekIndex: w.weekIndex,
      weekStart: w.weekStart.slice(0, 10),
      amount: cleanDecimal(w.incomePaise, currency),
    }));
    setRows(loaded.length > 0 ? loaded : [{ weekIndex: 1, weekStart: toLocalIsoDate(new Date()), amount: '' }]);
  }, [visible, weeksQuery.data, currency]);

  const submit = async () => {
    if (!plan) return;
    Keyboard.dismiss();
    try {
      await saveWeeks.mutateAsync(
        rows
          .filter((r) => r.amount.trim() !== '')
          .map((r, i) => ({
            weekIndex: i + 1,
            weekStart: r.weekStart || toLocalIsoDate(new Date()),
            incomePaise: majorToMinor(r.amount, currency).toString(),
          })),
      );
      snackbar.show({ message: 'Weekly income updated', tone: 'income' });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not save weekly income'));
    }
  };

  if (!plan) return null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`Weekly income · ${plan.monthKey}`}
      description="Enter weekly take-home pay to drive percentage lines cleanly."
      footer={
        <Button
          label={saveWeeks.isPending ? 'Saving…' : 'Save weekly income'}
          loading={saveWeeks.isPending}
          disabled={saveWeeks.isPending}
          onPress={() => void submit()}
          size="lg"
        />
      }
    >
      <View style={styles.sheetGap}>
        {rows.map((row, idx) => (
          <View key={`wk-${row.weekIndex}-${idx}`} style={styles.cellsRow}>
            <View style={{ justifyContent: 'center', minWidth: 32 }}>
              <Text variant="label" tone="muted">
                W{idx + 1}
              </Text>
            </View>
            <View style={styles.flex}>
              <TextField
                label="Week income"
                prefix={symbol}
                placeholder="0"
                keyboardType="decimal-pad"
                value={row.amount}
                onChangeText={(text) =>
                  setRows((cur) => cur.map((r, i) => (i === idx ? { ...r, amount: sanitizeAmountInput(text) } : r)))
                }
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove week ${idx + 1}`}
              onPress={() => setRows((cur) => cur.filter((_, i) => i !== idx))}
              style={{ justifyContent: 'center', paddingHorizontal: space.xs }}
            >
              <Ionicons name="close-circle-outline" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>
        ))}

        {rows.length < 6 ? (
          <Button
            label="Add week"
            variant="outline"
            icon="add"
            size="sm"
            onPress={() =>
              setRows((cur) => [
                ...cur,
                { weekIndex: cur.length + 1, weekStart: toLocalIsoDate(new Date()), amount: '' },
              ])
            }
          />
        ) : null}
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 4. Envelope Budget / Template Creation Sheet (with real expense account linking)
// ---------------------------------------------------------------------------

export function BudgetFormSheet({
  visible,
  budget,
  accounts,
  templates,
  onClose,
}: {
  visible: boolean;
  budget?: BudgetStatus | null;
  accounts: Account[];
  templates: BudgetTemplate[];
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);
  const createBudget = useCreateBudget();
  const updateBudget = useUpdateBudget();
  const fromTemplate = useBudgetFromTemplate();
  const isEdit = Boolean(budget);

  const [mode, setMode] = useState<'custom' | 'template'>('custom');
  const [step, setStep] = useState<'form' | 'pickAccounts' | 'pickCategories'>('form');
  const [trackMode, setTrackMode] = useState<'CATEGORIES' | 'ACCOUNTS'>('CATEGORIES');
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [period, setPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [type, setType] = useState<BudgetType>('ENVELOPE');
  const [rollover, setRollover] = useState(true);
  const [rolloverCap, setRolloverCap] = useState('');
  const [accountIds, setAccountIds] = useState<number[]>([]);
  const [categoryKeys, setCategoryKeys] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const [search, setSearch] = useState('');

  const activeAccounts = useMemo(() => accounts, [accounts]);
  const selectedAccounts = useMemo(
    () => activeAccounts.filter((a) => accountIds.includes(a.id)),
    [activeAccounts, accountIds],
  );
  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? activeAccounts.filter(
          (a) => a.name.toLowerCase().includes(q) || (a.subType ?? '').toLowerCase().includes(q),
        )
      : activeAccounts;
    return [...list].sort((a, b) => {
      if (a.type === 'EXPENSE' && b.type !== 'EXPENSE') return -1;
      if (a.type !== 'EXPENSE' && b.type === 'EXPENSE') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [activeAccounts, search]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; type: string; count: number; accountNames: string[] }>();
    for (const row of defaultCategoryRows()) {
      if (row.type !== 'EXPENSE') continue;
      map.set(row.key, { key: row.key, label: row.name, type: 'EXPENSE', count: 0, accountNames: [] });
    }
    for (const acc of activeAccounts) {
      const k = subTypeKeyOf(acc);
      if (!k || k === 'category') continue;
      const existing = map.get(k) ?? { key: k, label: categoryLabel(acc.subType), type: acc.type, count: 0, accountNames: [] };
      existing.count += 1;
      existing.accountNames.push(acc.name);
      map.set(k, existing);
    }
    const q = search.trim().toLowerCase();
    return [...map.values()]
      .filter((item) => !q || item.label.toLowerCase().includes(q) || item.key.includes(q))
      .sort((a, b) => (a.type === 'EXPENSE' && b.type !== 'EXPENSE' ? -1 : a.type !== 'EXPENSE' && b.type === 'EXPENSE' ? 1 : b.count - a.count || a.label.localeCompare(b.label)));
  }, [activeAccounts, search]);

  useEffect(() => {
    if (!visible) return;
    setMode('custom');
    setStep('form');
    setSearch('');
    if (budget) {
      setName(budget.name);
      setPeriod(budget.period);
      setType(budget.type);
      setRollover(budget.rollover);
      setRolloverCap(budget.rolloverCapPaise ? cleanDecimal(budget.rolloverCapPaise, currency) : '');
      setLimit('');
      setAccountIds([]);
      setCategoryKeys([]);
      setTag('');
    } else {
      setTrackMode('CATEGORIES');
      setName('');
      setLimit('');
      setPeriod('MONTHLY');
      setType('ENVELOPE');
      setRollover(true);
      setRolloverCap('');
      setAccountIds([]);
      setCategoryKeys([]);
      setTag('');
    }
  }, [visible, budget, currency]);

  const toggleAccount = (id: number) => {
    setAccountIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleCategory = (key: string) => {
    setCategoryKeys((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]));
  };

  const submitCustom = async () => {
    Keyboard.dismiss();
    const defaultLabel =
      categoryKeys.length > 0
        ? categoryKeys.map((k) => categoryLabel(k)).join(', ')
        : selectedAccounts.length > 0
          ? selectedAccounts.map((a) => a.name).join(', ')
          : '';
    const trimmed = name.trim() || defaultLabel;
    if (budget) {
      if (!trimmed) {
        notifyError('Give this budget a name');
        return;
      }
      try {
        await updateBudget.mutateAsync({
          id: budget.id,
          name: trimmed,
          period,
          type: rollover ? 'ENVELOPE' : 'FIXED',
          rollover,
          rolloverCapPaise: rollover && rolloverCap.trim() ? majorToMinor(rolloverCap, currency).toString() : null,
        });
        snackbar.show({ message: `${trimmed} updated`, tone: 'income' });
        onClose();
      } catch (cause) {
        notifyError(errorMessage(cause, 'Could not update that budget'));
      }
      return;
    }

    const amount = Number(limit);
    if (!trimmed || !Number.isFinite(amount) || amount <= 0) {
      notifyError('Give the budget a name and a limit above zero');
      return;
    }
    if (accountIds.length === 0 && categoryKeys.length === 0 && !tag.trim()) {
      notifyError('Select at least one category, account, or #tag so spending is tracked');
      return;
    }
    try {
      await createBudget.mutateAsync({
        name: trimmed,
        period,
        type: rollover ? 'ENVELOPE' : 'FIXED',
        rollover,
        rolloverCapPaise: rollover && rolloverCap.trim() ? majorToMinor(rolloverCap, currency).toString() : null,
        startDate: toLocalIsoDate(new Date()),
        items: [
          {
            name: defaultLabel || trimmed,
            accountIds,
            categoryKeys,
            tag: tag.trim() || null,
            amountPaise: majorToMinor(limit, currency).toString(),
          },
        ],
      });
      snackbar.show({ message: `${trimmed} budget created`, tone: 'income' });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not create that budget'));
    }
  };

  const applyTemplate = async (templateId: string) => {
    Keyboard.dismiss();
    try {
      const created = await fromTemplate.mutateAsync({
        templateId,
        startDate: toLocalIsoDate(new Date()),
      });
      snackbar.show({ message: `${created.name} created from template`, tone: 'income' });
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not apply that template'));
    }
  };

  const busy = createBudget.isPending || updateBudget.isPending || fromTemplate.isPending;

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        if (step !== 'form') {
          setStep('form');
          return;
        }
        onClose();
      }}
      height={step !== 'form' ? '82%' : undefined}
      scroll={step === 'form'}
      title={
        step === 'pickAccounts'
          ? 'Accounts to track'
          : step === 'pickCategories'
            ? 'Categories to track'
            : isEdit
              ? 'Edit envelope settings'
              : 'New spending jar (envelope)'
      }
      description={
        step === 'pickAccounts'
          ? 'Pick one or multiple accounts tracked under this envelope.'
          : step === 'pickCategories'
            ? 'Dynamic: any new account added under selected categories tracks automatically.'
            : isEdit
              ? 'Rename this envelope budget or change its period and rollover rules.'
              : 'Like a physical cash envelope: put a fixed amount (say ₹5,000) into a jar for Dining or Travel. When it hits ₹0, stop spending. If ₹1,000 is left at month end, it stays in the jar for next month automatically.'
      }
      footer={
        step !== 'form' ? (
          <Button label="Done" onPress={() => setStep('form')} size="lg" />
        ) : mode === 'custom' ? (
          <Button
            label={busy ? (isEdit ? 'Saving…' : 'Creating…') : isEdit ? 'Save settings' : 'Create budget'}
            loading={busy}
            disabled={busy}
            onPress={() => void submitCustom()}
            size="lg"
          />
        ) : undefined
      }
    >
      {step === 'pickCategories' ? (
        <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
          <TextField
            placeholder="Search categories…"
            value={search}
            onChangeText={setSearch}
            icon="search-outline"
            autoCorrect={false}
          />
          <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="always" removeClippedSubviews={false}>
            <Card padding={0}>
              {categoryOptions.map((item, idx) => {
                const picked = categoryKeys.includes(item.key);
                return (
                  <ListItem
                    key={item.key}
                    title={item.label}
                    subtitle={item.count === 0 ? '0 accounts yet (dynamic)' : `${item.count} account${item.count === 1 ? '' : 's'} · ${item.accountNames.slice(0, 2).join(', ')}`}
                    icon={picked ? 'checkmark-circle' : 'sparkles-outline'}
                    iconTone={picked ? colors.primary : colors.mutedForeground}
                    divider={idx < categoryOptions.length - 1}
                    onPress={() => toggleCategory(item.key)}
                  />
                );
              })}
            </Card>
          </ScrollView>
        </View>
      ) : step === 'pickAccounts' ? (
        <View style={{ flex: 1, minHeight: 0, gap: space.sm }}>
          <TextField
            placeholder="Search accounts…"
            value={search}
            onChangeText={setSearch}
            icon="search-outline"
            autoCorrect={false}
          />
          <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="always" removeClippedSubviews={false}>
            <Card padding={0}>
              {filteredAccounts.map((acc, idx) => {
                const picked = accountIds.includes(acc.id);
                return (
                  <ListItem
                    key={acc.id}
                    title={acc.name}
                    subtitle={`${acc.type.toLowerCase()} · ${acc.subType ?? 'Other'}`}
                    icon={picked ? 'checkmark-circle' : 'pricetag-outline'}
                    iconTone={picked ? colors.primary : colors.expense}
                    divider={idx < filteredAccounts.length - 1}
                    onPress={() => toggleAccount(acc.id)}
                  />
                );
              })}
            </Card>
          </ScrollView>
        </View>
      ) : (
        <View style={styles.sheetGap}>
          {!isEdit ? (
            <SegmentedControl
              dense
              value={mode}
              onChange={setMode}
              options={[
                { value: 'custom', label: 'Custom budget' },
                { value: 'template', label: 'Templates' },
              ]}
            />
          ) : null}

          {!isEdit && mode === 'template' ? (
            <View style={{ gap: space.sm }}>
              {templates.length === 0 ? (
                <Text variant="body" tone="muted">
                  No templates available. Switch to Custom budget to create one.
                </Text>
              ) : (
                templates
                  .filter((tpl) => {
                    const lower = `${tpl.id} ${tpl.name}`.toLowerCase();
                    return !lower.includes('50') && !lower.includes('zero');
                  })
                  .map((tpl) => (
                  <Card
                    key={tpl.id}
                    padding={space.md}
                    onPress={() => void applyTemplate(tpl.id)}
                    style={{ gap: space.xs }}
                  >
                    <View style={styles.lineTopRow}>
                      <Text variant="title">{tpl.name}</Text>
                      <Ionicons name="add-circle-outline" size={20} color={colors.primaryStrong} />
                    </View>
                    <Text variant="caption" tone="muted">
                      {tpl.description}
                    </Text>
                  </Card>
                ))
              )}
            </View>
          ) : (
            <>
              <TextField label="Budget name" placeholder="Groceries" value={name} onChangeText={setName} />

              {!isEdit ? (
                <>
                  <View style={styles.fieldGap}>
                    <Text variant="eyebrow" tone="muted">
                      TRACKING MODE
                    </Text>
                    <SegmentedControl<'CATEGORIES' | 'ACCOUNTS'>
                      dense
                      value={trackMode}
                      onChange={setTrackMode}
                      options={[
                        { value: 'CATEGORIES', label: 'Categories (dynamic)' },
                        { value: 'ACCOUNTS', label: 'Specific accounts' },
                      ]}
                    />
                  </View>

                  <View style={styles.fieldGap}>
                    <Text variant="eyebrow" tone="muted">
                      {trackMode === 'CATEGORIES' ? 'CATEGORIES TO TRACK' : 'ACCOUNTS TO TRACK'}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        Keyboard.dismiss();
                        setSearch('');
                        setStep(trackMode === 'CATEGORIES' ? 'pickCategories' : 'pickAccounts');
                      }}
                      style={({ pressed }) => [
                        styles.accountBtn,
                        {
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceStrong,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name={trackMode === 'CATEGORIES' ? 'sparkles-outline' : 'pricetag-outline'}
                        size={16}
                        color={
                          (trackMode === 'CATEGORIES' ? categoryKeys.length : selectedAccounts.length) > 0
                            ? colors.primary
                            : colors.mutedForeground
                        }
                      />
                      <Text
                        variant="label"
                        color={
                          (trackMode === 'CATEGORIES' ? categoryKeys.length : selectedAccounts.length) > 0
                            ? colors.foreground
                            : colors.mutedForeground
                        }
                        style={styles.flex}
                        numberOfLines={1}
                      >
                        {trackMode === 'CATEGORIES'
                          ? categoryKeys.length > 0
                            ? categoryKeys.map((k) => categoryLabel(k)).join(', ')
                            : 'Select one or more categories…'
                          : selectedAccounts.length > 0
                            ? selectedAccounts.map((a) => a.name).join(', ')
                            : 'Select one or more accounts…'}
                      </Text>
                      <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
                    </Pressable>
                  </View>

                  <TextField
                    label="Limit"
                    placeholder="0"
                    keyboardType="decimal-pad"
                    value={limit}
                    onChangeText={(text) => setLimit(sanitizeAmountInput(text))}
                    amount
                    prefix={symbol}
                  />

                  <TextField
                    label="Or filter by #tag (optional)"
                    placeholder="e.g. groceries"
                    value={tag}
                    onChangeText={(t) => setTag(t.replace(/^#/, ''))}
                  />
                </>
              ) : null}

              <View style={styles.fieldGap}>
                <Text variant="eyebrow" tone="muted">
                  PERIOD
                </Text>
                <SegmentedControl<BudgetPeriod>
                  dense
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: 'WEEKLY', label: 'Weekly' },
                    { value: 'MONTHLY', label: 'Monthly' },
                    { value: 'QUARTERLY', label: 'Quarterly' },
                    { value: 'YEARLY', label: 'Yearly' },
                  ]}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={styles.flex}>
                  <Text variant="label">Roll over unspent balance (Envelope)</Text>
                  <Text variant="caption" tone="muted">
                    Like a cash envelope: any unspent budget carries into the next period instead of resetting to zero.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Roll over unspent balance as envelope"
                  value={rollover}
                  onValueChange={(next) => {
                    setRollover(next);
                    setType(next ? 'ENVELOPE' : 'FIXED');
                  }}
                  trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                  thumbColor={colors.onPrimary}
                />
              </View>

              {rollover ? (
                <TextField
                  label="Rollover cap (optional)"
                  placeholder="No cap"
                  keyboardType="decimal-pad"
                  value={rolloverCap}
                  onChangeText={(text) => setRolloverCap(sanitizeAmountInput(text))}
                  amount
                  prefix={symbol}
                />
              ) : null}
            </>
          )}
        </View>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 5. Goal Create / Edit Sheet (matches web GoalEditor: date + linked account)
// ---------------------------------------------------------------------------

export function GoalFormSheet({
  visible,
  goal,
  accounts,
  onClose,
}: {
  visible: boolean;
  goal?: Goal | null;
  accounts: Account[];
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);
  const createGoal = useCreateGoal();
  const updateGoal = useUpdateGoal();
  const inviteGoalMember = useInviteGoalMember();

  const [step, setStep] = useState<'form' | 'pickAccount'>('form');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [openingSaved, setOpeningSaved] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState<number | null>(null);
  const [shareGoal, setShareGoal] = useState(false);
  const [inviteEmails, setInviteEmails] = useState('');

  const assetAccounts = useMemo(() => accounts.filter((a) => a.type === 'ASSET'), [accounts]);
  const linkedAccount = useMemo(
    () => assetAccounts.find((a) => a.id === linkedAccountId) ?? null,
    [assetAccounts, linkedAccountId],
  );

  useEffect(() => {
    if (!visible) return;
    setStep('form');
    if (goal) {
      setName(goal.name);
      setTarget(cleanDecimal(goal.targetAmount, currency));
      setOpeningSaved(cleanDecimal(goal.progressPaise ?? goal.savedPaise ?? '0', currency));
      setTargetDate(goal.targetDate ? goal.targetDate.slice(0, 10) : '');
      setLinkedAccountId(goal.linkedAccountId ?? null);
    } else {
      setName('');
      setTarget('');
      setOpeningSaved('');
      setTargetDate('');
      setLinkedAccountId(null);
      setShareGoal(false);
      setInviteEmails('');
    }
  }, [visible, goal, currency]);

  const setMonthsOut = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    setTargetDate(toLocalIsoDate(d));
  };

  const submit = async () => {
    Keyboard.dismiss();
    const trimmed = name.trim();
    const val = Number(target);
    if (!trimmed || !Number.isFinite(val) || val <= 0) {
      notifyError('Give the goal a name and a target amount');
      return;
    }
    const cleanDate = targetDate.trim();
    if (cleanDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      notifyError('Use YYYY-MM-DD for target date or tap a preset');
      return;
    }
    const parsedEmails = !goal && shareGoal
      ? [...new Set(inviteEmails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))]
      : [];
    const invalidEmail = parsedEmails.find((e) => !e.includes('@') || !e.includes('.'));
    if (invalidEmail) {
      notifyError(`"${invalidEmail}" does not look like a valid email address`);
      return;
    }
    const openingNum = openingSaved.trim() ? Number(openingSaved) : 0;
    if (openingSaved.trim() && (!Number.isFinite(openingNum) || openingNum < 0)) {
      notifyError('Opening value must be zero or a positive amount');
      return;
    }
    const initialSavedStr = goal ? cleanDecimal(goal.progressPaise ?? goal.savedPaise ?? '0', currency) : '';
    const openingChanged = !goal ? openingNum > 0 : openingSaved.trim() !== initialSavedStr;
    const payload = {
      name: trimmed,
      targetAmountPaise: majorToMinor(target, currency).toString(),
      ...(openingChanged ? { openingSavedPaise: openingSaved.trim() ? majorToMinor(openingSaved, currency).toString() : '0' } : {}),
      targetDate: cleanDate ? parseLocalIsoDate(cleanDate).toISOString() : null,
      linkedAccountId,
    };
    try {
      if (goal) {
        await updateGoal.mutateAsync({ id: goal.id, ...payload });
        snackbar.show({ message: `${trimmed} updated`, tone: 'income' });
      } else {
        const created = await createGoal.mutateAsync(payload);
        if (created?.id && parsedEmails.length > 0) {
          const results = await Promise.allSettled(
            parsedEmails.map((email) => inviteGoalMember.mutateAsync({ goalId: created.id, email })),
          );
          const failed = results.filter((r) => r.status === 'rejected').length;
          if (failed === 0) {
            snackbar.show({
              message: `${trimmed} shared · ${parsedEmails.length} ${parsedEmails.length === 1 ? 'invite' : 'invites'} sent`,
              tone: 'income',
            });
          } else {
            snackbar.show({
              message: `${trimmed} created (${failed} invite${failed === 1 ? '' : 's'} failed, retry in goal details)`,
              tone: 'default',
            });
          }
        } else {
          snackbar.show({ message: `${trimmed} added to goals`, tone: 'income' });
        }
      }
      onClose();
    } catch (cause) {
      notifyError(errorMessage(cause, 'Could not save that goal'));
    }
  };

  const busy = createGoal.isPending || updateGoal.isPending || inviteGoalMember.isPending;

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        if (step === 'pickAccount') {
          setStep('form');
          return;
        }
        onClose();
      }}
      height={step === 'pickAccount' ? '75%' : undefined}
      scroll={step === 'form'}
      title={step === 'pickAccount' ? 'Track an account' : goal ? `Edit ${goal.name}` : 'New goal'}
      description={
        step === 'pickAccount'
          ? 'Progress automatically follows the balance of the selected savings or bank account.'
          : 'Link a savings account so progress follows its real balance, or track manually.'
      }
      footer={
        step === 'form' ? (
          <Button
            label={busy ? 'Saving…' : goal ? 'Save changes' : 'Create goal'}
            loading={busy}
            disabled={busy}
            onPress={() => void submit()}
            size="lg"
          />
        ) : undefined
      }
    >
      {step === 'pickAccount' ? (
        <ScrollView
          style={{ flex: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="always"
          removeClippedSubviews={false}
        >
          <Card padding={0}>
            <ListItem
              title="Track contributions manually"
              subtitle="No linked account"
              icon={linkedAccountId === null ? 'checkmark-circle' : 'create-outline'}
              iconTone={linkedAccountId === null ? colors.primary : colors.mutedForeground}
              divider={assetAccounts.length > 0}
              onPress={() => {
                setLinkedAccountId(null);
                setStep('form');
              }}
            />
            {assetAccounts.map((acc, idx) => (
              <ListItem
                key={acc.id}
                title={acc.name}
                subtitle={acc.subType ?? 'Asset'}
                icon={linkedAccountId === acc.id ? 'checkmark-circle' : 'wallet-outline'}
                iconTone={linkedAccountId === acc.id ? colors.primary : colors.assets}
                divider={idx < assetAccounts.length - 1}
                onPress={() => {
                  setLinkedAccountId(acc.id);
                  setStep('form');
                }}
              />
            ))}
          </Card>
        </ScrollView>
      ) : (
        <View style={styles.sheetGap}>
          <TextField label="What are you saving for?" placeholder="Emergency fund" value={name} onChangeText={setName} />

          <TextField
            label="Target amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={target}
            onChangeText={(text) => setTarget(sanitizeAmountInput(text))}
            amount
            prefix={symbol}
          />

          <View style={{ gap: 4 }}>
            <TextField
              label={goal ? 'Saved so far / opening value' : 'Already saved (opening value, optional)'}
              placeholder="0"
              keyboardType="decimal-pad"
              value={openingSaved}
              onChangeText={(text) => setOpeningSaved(sanitizeAmountInput(text))}
              prefix={symbol}
            />
            <Text variant="caption" tone="muted">
              {linkedAccount
                ? goal
                  ? `Changing this resets the goal baseline inside ${linkedAccount.name} so progress matches this amount.`
                  : `Starts progress at this amount inside ${linkedAccount.name}. New deposits add on top of it.`
                : 'Sets your manual goal tracker balance without moving any account.'}
            </Text>
          </View>

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              TARGET DATE (OPTIONAL)
            </Text>
            <ChipRow fadeColor={colors.popover} contentContainerStyle={styles.chipRow}>
              <Chip label="3 months" compact onPress={() => setMonthsOut(3)} />
              <Chip label="6 months" compact onPress={() => setMonthsOut(6)} />
              <Chip label="1 year" compact onPress={() => setMonthsOut(12)} />
              <Chip label="3 years" compact onPress={() => setMonthsOut(36)} />
              <Chip label="Clear" icon="close" compact disabled={!targetDate} onPress={() => setTargetDate('')} />
            </ChipRow>
            <TextField
              placeholder="YYYY-MM-DD"
              value={targetDate}
              onChangeText={setTargetDate}
              icon="calendar-outline"
            />
          </View>

          <View style={styles.fieldGap}>
            <Text variant="eyebrow" tone="muted">
              TRACKED ACCOUNT
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                Keyboard.dismiss();
                setStep('pickAccount');
              }}
              style={({ pressed }) => [
                styles.accountBtn,
                { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Ionicons
                name="wallet-outline"
                size={16}
                color={linkedAccount ? colors.assets : colors.mutedForeground}
              />
              <Text variant="label" style={styles.flex}>
                {linkedAccount ? linkedAccount.name : 'Track contributions manually'}
              </Text>
              <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
            </Pressable>
          </View>

          {!goal ? (
            <Card padding={space.md} style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="label">Share this goal</Text>
                  <Text variant="caption" tone="muted">
                    Save together with a partner or family. Accounts stay private.
                  </Text>
                </View>
                <Switch
                  value={shareGoal}
                  onValueChange={setShareGoal}
                  accessibilityLabel="Make this a shared goal"
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
              {shareGoal ? (
                <View style={{ gap: 4 }}>
                  <TextField
                    label="Invite by fynd.money email"
                    placeholder="partner@example.com, family@example.com"
                    value={inviteEmails}
                    onChangeText={setInviteEmails}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Text variant="caption" tone="muted">
                    Separate multiple emails with commas.
                  </Text>
                </View>
              ) : null}
            </Card>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// 6. Goal Contribution + Auto-Contribute Sheet (fixes linkedAccountId fromAccountId bug)
// ---------------------------------------------------------------------------

export function ContributeGoalSheet({
  goal,
  accounts,
  onClose,
}: {
  goal: Goal | null;
  accounts: Account[];
  onClose: () => void;
}) {
  const { colors, currency, locale } = useTheme();
  const snackbar = useSnackbar();
  const symbol = currencySymbol(currency, locale);
  const contribute = useContributeToGoal();
  const autoContribute = useAutoContribute();

  const [step, setStep] = useState<'form' | 'pickFrom'>('form');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'once' | 'auto'>('once');
  const [day, setDay] = useState('5');
  const [overdraftMessage, setOverdraftMessage] = useState<string | null>(null);
  const [largeAmountMessage, setLargeAmountMessage] = useState<string | null>(null);
  const [confirmedFlags, setConfirmedFlags] = useState<{ overdraft?: boolean; large?: boolean }>({});
  const [fromAccountId, setFromAccountId] = useState<number | null>(null);

  const sourceAccounts = useMemo(
    () => accounts.filter((a) => a.type === 'ASSET' && a.id !== goal?.linkedAccountId),
    [accounts, goal?.linkedAccountId],
  );
  const selectedFrom = useMemo(
    () => sourceAccounts.find((a) => a.id === fromAccountId) ?? null,
    [sourceAccounts, fromAccountId],
  );

  const sourceAccountsRef = useRef(sourceAccounts);
  sourceAccountsRef.current = sourceAccounts;
  const goalId = goal?.id ?? null;

  useEffect(() => {
    if (goalId === null) return;
    setStep('form');
    setAmount('');
    setMode('once');
    setDay('5');
    setOverdraftMessage(null);
    setLargeAmountMessage(null);
    setConfirmedFlags({});
    setFromAccountId(sourceAccountsRef.current[0]?.id ?? null);
  }, [goalId]);

  const submit = async (flags?: { overdraft?: boolean; large?: boolean }) => {
    if (!goal) return;
    Keyboard.dismiss();
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      notifyError('Enter how much to put away');
      return;
    }
    if (goal.linkedAccountId && !fromAccountId) {
      notifyError('Choose the account the money comes from');
      return;
    }
    const nextFlags = flags ?? confirmedFlags;
    const amountPaise = majorToMinor(amount, currency).toString();
    try {
      if (mode === 'auto' && goal.linkedAccountId && fromAccountId) {
        const clampedDay = Math.min(28, Math.max(1, Number(day) || 5));
        await autoContribute.mutateAsync({
          id: goal.id,
          amountPaise,
          dayOfMonth: clampedDay,
          fromAccountId,
        });
        snackbar.show({ message: `Monthly save scheduled on day ${clampedDay}`, tone: 'income' });
      } else {
        await contribute.mutateAsync({
          id: goal.id,
          amountPaise,
          fromAccountId: goal.linkedAccountId ? fromAccountId ?? undefined : undefined,
          confirmOverdraft: Boolean(nextFlags.overdraft),
          confirmLargeAmount: Boolean(nextFlags.large),
        });
        snackbar.show({ message: `Added to ${goal.name}`, tone: 'income' });
      }
      onClose();
    } catch (cause) {
      const code = errorCode(cause);
      if (code === 'OVERDRAFT_CONFIRMATION_REQUIRED') {
        const warnings = (
          cause as { response?: { data?: { warnings?: { accountName?: string; balanceAfterPaise?: string }[] } } }
        )?.response?.data?.warnings;
        const first = warnings?.[0];
        setOverdraftMessage(
          first?.accountName && first.balanceAfterPaise
            ? `${first.accountName} will go to ${formatPaise(BigInt(first.balanceAfterPaise), { currency, locale })} after this transfer. Add money anyway?`
            : 'This transfer would take a cash or bank account below zero. Add money anyway?',
        );
        return;
      }
      if (code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED') {
        setLargeAmountMessage(
          errorMessage(cause, 'This transfer moves ₹10 lakh or more. Add money anyway?'),
        );
        return;
      }
      notifyError(errorMessage(cause, 'Could not add to that goal'));
    }
  };

  const busy = contribute.isPending || autoContribute.isPending;

  return (
    <>
    <Sheet
      visible={goal !== null}
      onClose={() => {
        if (step === 'pickFrom') {
          setStep('form');
          return;
        }
        onClose();
      }}
      height={step === 'pickFrom' ? '70%' : undefined}
      scroll={step === 'form'}
      title={step === 'pickFrom' ? 'From account' : goal ? `Add to ${goal.name}` : 'Add to goal'}
      description={
        goal?.linkedAccountId
          ? `Posts a real transfer into ${goal.linkedAccountName ?? 'the linked account'}.`
          : 'Tracking only. No account is linked, so this does not move real money or change safe-to-spend.'
      }
      footer={
        step === 'form' ? (
          <Button
            label={busy ? 'Saving…' : mode === 'auto' ? 'Schedule monthly save' : 'Add money'}
            loading={busy}
            disabled={busy}
            onPress={() => void submit()}
            size="lg"
          />
        ) : undefined
      }
    >
      {step === 'pickFrom' ? (
        <ScrollView
          style={{ flex: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="always"
          removeClippedSubviews={false}
        >
          <Card padding={0}>
            {sourceAccounts.map((acc, idx) => (
              <ListItem
                key={acc.id}
                title={acc.name}
                subtitle={acc.subType ?? 'Asset'}
                icon={fromAccountId === acc.id ? 'checkmark-circle' : 'wallet-outline'}
                iconTone={fromAccountId === acc.id ? colors.primary : colors.assets}
                divider={idx < sourceAccounts.length - 1}
                onPress={() => {
                  setFromAccountId(acc.id);
                  setStep('form');
                }}
              />
            ))}
          </Card>
        </ScrollView>
      ) : (
        <View style={styles.sheetGap}>
          <TextField
            label="Amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(text) => setAmount(sanitizeAmountInput(text))}
            amount
            prefix={symbol}
          />

          {goal?.linkedAccountId ? (
            <>
              <View style={styles.fieldGap}>
                <Text variant="eyebrow" tone="muted">
                  FROM ACCOUNT
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    Keyboard.dismiss();
                    setStep('pickFrom');
                  }}
                  style={({ pressed }) => [
                    styles.accountBtn,
                    { borderColor: colors.border, backgroundColor: colors.surfaceStrong, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Ionicons
                    name="wallet-outline"
                    size={16}
                    color={selectedFrom ? colors.assets : colors.mutedForeground}
                  />
                  <Text
                    variant="label"
                    color={selectedFrom ? colors.foreground : colors.mutedForeground}
                    style={styles.flex}
                  >
                    {selectedFrom ? selectedFrom.name : 'Choose source account…'}
                  </Text>
                  <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
                </Pressable>
              </View>

              <SegmentedControl<'once' | 'auto'>
                dense
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'once', label: 'One time' },
                  { value: 'auto', label: 'Every month' },
                ]}
              />

              {mode === 'auto' ? (
                <TextField
                  label="Day of month (1–28)"
                  keyboardType="number-pad"
                  value={day}
                  onChangeText={(t) => setDay(t.replace(/\D/g, '').slice(0, 2))}
                />
              ) : null}
            </>
          ) : null}

          {goal?.requiredMonthlyPaise ? (
            <Text variant="caption" tone="muted">
              {formatPaise(minor(goal.requiredMonthlyPaise), { currency, locale })} a month keeps this goal on schedule.
            </Text>
          ) : null}
        </View>
      )}
    </Sheet>

    <Dialog
      visible={overdraftMessage !== null}
      title="Account will go below zero"
      message={overdraftMessage ?? ''}
      icon="alert-circle-outline"
      iconColor={colors.warning}
      onClose={() => setOverdraftMessage(null)}
      actions={[
        { label: 'Go back', variant: 'outline', onPress: () => setOverdraftMessage(null) },
        {
          label: 'Proceed anyway',
          onPress: () => {
            const next = { ...confirmedFlags, overdraft: true };
            setConfirmedFlags(next);
            setOverdraftMessage(null);
            void submit(next);
          },
        },
      ]}
    />

    <Dialog
      visible={largeAmountMessage !== null}
      title="Confirm large amount"
      message={largeAmountMessage ?? ''}
      icon="alert-circle-outline"
      iconColor={colors.warning}
      onClose={() => setLargeAmountMessage(null)}
      actions={[
        { label: 'Check amount', variant: 'outline', onPress: () => setLargeAmountMessage(null) },
        {
          label: 'Proceed anyway',
          onPress: () => {
            const next = { ...confirmedFlags, large: true };
            setConfirmedFlags(next);
            setLargeAmountMessage(null);
            void submit(next);
          },
        },
      ]}
    />
    </>
  );
}

const styles = StyleSheet.create({
  sheetGap: { gap: space.md, paddingBottom: space.xl },
  fieldGap: { gap: space.xs },
  flex: { flex: 1, minWidth: 0 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  lineTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cellsRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chipRow: { flexDirection: 'row', gap: space.xs },
  accountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: space.md,
  },
});
