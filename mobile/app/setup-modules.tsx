import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { useQueryClient } from '@tanstack/react-query';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text, useSnackbar, useTheme } from '../src/design-system';
import { alpha, motion, radius, space } from '../src/design-system/tokens';
import { selectionHaptic, successHaptic } from '../src/lib/haptics';
import { formatPaise } from '../src/lib/money';
import api from '../src/lib/api';
import {
  BANK_SUGGESTIONS,
  GOAL_PRESETS,
  MOBILE_BUDGET_PRESETS,
  ONBOARDING_PERSONAS,
  SUGGESTED_LEDGERS,
  writeLedgerOnboarded,
  type OnboardingBankDraft,
  type PersonaId,
} from '../src/features/onboarding/starterData';
import {
  MODULES_META,
  MODULE_IDS,
  countEnabledModules,
  type EnabledModules,
} from '../src/lib/modulesLayout';

const PERSONA_ICONS: Record<PersonaId, keyof typeof Ionicons.glyphMap> = {
  salaried: 'briefcase-outline',
  freelancer: 'sparkles-outline',
  household: 'home-outline',
  student: 'school-outline',
  blank: 'grid-outline',
};

const BANK_TYPE_LABELS: { value: OnboardingBankDraft['subType']; label: string }[] = [
  { value: 'savings', label: 'Bank' },
  { value: 'current', label: 'Current' },
  { value: 'wallet', label: 'UPI / Wallet' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit-card', label: 'Card' },
];

type Phase = 'wizard' | 'saving' | 'done';

interface ProgressRow {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done';
}

interface SetupSummary {
  accountsCreated: number;
  categoriesCreated: number;
  budgetCreated: boolean;
  goalCreated: boolean;
  modulesEnabled: number;
}

function parseRupees(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? Math.abs(num) : 0;
}

let keySeq = 1;
const nextKey = (prefix: string) => `${prefix}-${keySeq++}`;

export default function SetupModulesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { fromSettings } = useLocalSearchParams<{ fromSettings?: string }>();
  const isInitialSetup = fromSettings !== '1';
  const snackbar = useSnackbar();
  const {
    colors,
    dark,
    currency,
    locale,
    reduceMotion,
    enabledModules: storedModules,
    applyModulesSelection,
  } = useTheme();

  // Wizard phase & step
  const [phase, setPhase] = useState<Phase>('wizard');
  const [step, setStep] = useState(0); // 0: persona, 1: accounts, 2: categories & modules, 3: budget & goal
  const [firstName, setFirstName] = useState('');

  // Step 1: Persona
  const [personaId, setPersonaId] = useState<PersonaId>('salaried');

  // Step 2: Accounts
  const [banks, setBanks] = useState<OnboardingBankDraft[]>(() =>
    ONBOARDING_PERSONAS[0].accounts.map((acc) => ({ ...acc, key: nextKey('bank') })),
  );
  const [expandedCardKey, setExpandedCardKey] = useState<string | null>(null);
  const [showAddRow, setShowAddRow] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBankType, setNewBankType] = useState<OnboardingBankDraft['subType']>('savings');
  const [newBankBalance, setNewBankBalance] = useState('');

  // Step 3: Categories & Modules
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>(() => [
    ...ONBOARDING_PERSONAS[0].ledgerIds,
  ]);
  const [modules, setModules] = useState<EnabledModules>(() =>
    isInitialSetup ? { ...ONBOARDING_PERSONAS[0].modules } : { ...storedModules },
  );

  // Step 4: Budget & optional first goal
  const [wantBudget, setWantBudget] = useState(true);
  const [budgetMode, setBudgetMode] = useState<'all-expenses' | 'split' | 'category'>('all-expenses');
  const [budgetAmount, setBudgetAmount] = useState(ONBOARDING_PERSONAS[0].suggestedMonthlyBudget);
  const [monthlyIncome, setMonthlyIncome] = useState('75000');
  const [categoryLimits, setCategoryLimits] = useState<Record<string, string>>({});
  const [rollover, setRollover] = useState(false);
  const [wantGoal, setWantGoal] = useState(false);
  const [goalName, setGoalName] = useState(ONBOARDING_PERSONAS[0].defaultGoal?.name ?? 'Emergency Fund');
  const [goalTarget, setGoalTarget] = useState(ONBOARDING_PERSONAS[0].defaultGoal?.target ?? '200000');

  // Live saving & completion state
  const [progressRows, setProgressRows] = useState<ProgressRow[]>([]);
  const [summary, setSummary] = useState<SetupSummary | null>(null);

  const totalSteps = isInitialSetup ? 4 : 1;
  const isLast = step >= totalSteps - 1;

  const progress = useSharedValue((step + 1) / totalSteps);
  useEffect(() => {
    const target = phase === 'wizard' ? (step + 1) / totalSteps : 1;
    progress.value = reduceMotion ? target : withSpring(target, motion.navSpring);
  }, [step, totalSteps, phase, reduceMotion, progress]);

  const progressStyle = useAnimatedStyle(() => ({
    width: `${Math.round(progress.value * 100)}%`,
  }));

  useEffect(() => {
    void SecureStore.getItemAsync('user')
      .then((raw) => {
        const parsed = raw ? (JSON.parse(raw) as { name?: string }) : null;
        const first = (parsed?.name ?? '').trim().split(/\s+/)[0] ?? '';
        if (first) setFirstName(first);
      })
      .catch(() => undefined);
  }, []);

  const activePersona = useMemo(
    () => ONBOARDING_PERSONAS.find((p) => p.id === personaId) ?? ONBOARDING_PERSONAS[0],
    [personaId],
  );

  const enabledCount = useMemo(() => countEnabledModules(modules), [modules]);

  const applyPersona = useCallback((id: PersonaId) => {
    void selectionHaptic();
    setPersonaId(id);
    const p = ONBOARDING_PERSONAS.find((item) => item.id === id);
    if (!p) return;
    setBanks(p.accounts.map((acc) => ({ ...acc, key: nextKey('bank') })));
    setSelectedLedgerIds([...p.ledgerIds]);
    setModules({ ...p.modules });
    setBudgetAmount(p.suggestedMonthlyBudget);
    if (p.defaultGoal) {
      setGoalName(p.defaultGoal.name);
      setGoalTarget(p.defaultGoal.target);
    }
  }, []);

  const addQuickBank = (label: string, subType: OnboardingBankDraft['subType']) => {
    void selectionHaptic();
    if (banks.some((b) => b.name.trim().toLowerCase() === label.toLowerCase())) {
      snackbar.show({ message: `${label} is already added`, tone: 'default' });
      return;
    }
    const key = nextKey('bank');
    setBanks((prev) => [
      ...prev,
      { key, name: label, subType, balance: '', creditLimit: '', dueDay: '' },
    ]);
    if (subType === 'credit-card') setExpandedCardKey(key);
  };

  const addCustomBank = () => {
    const clean = newBankName.trim();
    if (!clean) {
      snackbar.show({ message: 'Enter an account name', tone: 'expense' });
      return;
    }
    void selectionHaptic();
    const key = nextKey('bank');
    setBanks((prev) => [
      ...prev,
      { key, name: clean, subType: newBankType, balance: newBankBalance.trim(), creditLimit: '', dueDay: '' },
    ]);
    setNewBankName('');
    setNewBankBalance('');
    setShowAddRow(false);
    if (newBankType === 'credit-card') setExpandedCardKey(key);
  };

  const toggleLedger = (id: string) => {
    void selectionHaptic();
    setSelectedLedgerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const markUserOnboarded = async () => {
    try {
      const raw = await SecureStore.getItemAsync('user');
      const parsed = raw ? (JSON.parse(raw) as { id?: string | number }) : null;
      if (parsed?.id != null) {
        await SecureStore.setItemAsync(`modules_onboarded_${parsed.id}`, '1');
      }
    } catch {
      // Non-fatal
    }
    if (isInitialSetup) {
      await writeLedgerOnboarded(true).catch(() => undefined);
    }
  };

  const updateRow = (id: string, status: ProgressRow['status']) => {
    setProgressRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  };

  const finishSettingsOnly = async () => {
    void selectionHaptic();
    applyModulesSelection(modules, true);
    await markUserOnboarded();
    snackbar.show({ message: 'Workspace updated', tone: 'income' });
    router.back();
  };

  const skipSetup = async () => {
    void selectionHaptic();
    applyModulesSelection(ONBOARDING_PERSONAS[0].modules, true);
    await markUserOnboarded();
    snackbar.show({
      message: 'Skipped setup. Using default tools. Change anytime in Settings.',
      tone: 'default',
    });
    router.replace('/(tabs)');
  };

  const runSetup = async () => {
    void selectionHaptic();
    const shouldBudget = wantBudget && modules.budgets && budgetAmount > 0;
    const goalTargetNum = parseRupees(goalTarget);
    const shouldGoal = wantGoal && goalName.trim().length > 0 && goalTargetNum > 0;

    setProgressRows([
      { id: 'accounts', label: 'Setting up your accounts & cards', status: 'active' },
      { id: 'categories', label: 'Adding income & spending categories', status: 'pending' },
      ...(shouldBudget || shouldGoal
        ? [{ id: 'plan', label: 'Preparing your budget & goal', status: 'pending' as const }]
        : []),
      { id: 'workspace', label: 'Tailoring your tabs & Hub', status: 'pending' },
    ]);
    setPhase('saving');

    let accountsCreated = 0;
    let categoriesCreated = 0;
    let budgetCreated = false;
    let goalCreated = false;

    try {
      const existingRes = await api.get('/accounts').catch(() => null);
      const existingList: { id?: number; name?: string; type?: string }[] = Array.isArray(existingRes?.data)
        ? existingRes.data
        : [];
      const seen = new Set(existingList.map((a) => `${(a.name ?? '').trim().toLowerCase()}|${a.type ?? ''}`));
      const expenseIds = new Set<number>(
        existingList
          .filter((a) => a.type === 'EXPENSE' && typeof a.id === 'number')
          .map((a) => a.id as number),
      );

      // 1. Create bank, cash, wallet, and credit card accounts using `openingBalance` in RUPEES
      for (const bank of banks) {
        const name = bank.name.trim();
        if (!name) continue;
        const type = bank.subType === 'credit-card' ? 'LIABILITY' : 'ASSET';
        const key = `${name.toLowerCase()}|${type}`;
        if (seen.has(key)) continue;

        const opening = parseRupees(bank.balance);
        const creditLimit = parseRupees(bank.creditLimit);
        const dueDayNum = Number.parseInt(bank.dueDay ?? '', 10);

        const payload: Record<string, unknown> = {
          name,
          type,
          subType: bank.subType,
          ...(opening > 0 ? { openingBalance: String(opening) } : {}),
          ...(bank.subType === 'credit-card' && creditLimit > 0
            ? { creditLimit: String(creditLimit) }
            : {}),
          ...(bank.subType === 'credit-card' && Number.isFinite(dueDayNum) && dueDayNum >= 1 && dueDayNum <= 31
            ? { dueDay: dueDayNum }
            : {}),
        };

        try {
          await api.post('/accounts', payload);
          seen.add(key);
          accountsCreated += 1;
        } catch {
          // Skip duplicates gracefully
        }
      }
      updateRow('accounts', 'done');

      // 2. Create canonical Income & Expense categories
      updateRow('categories', 'active');
      const chosenLedgers = SUGGESTED_LEDGERS.filter((l) => selectedLedgerIds.includes(l.id));
      for (const ledger of chosenLedgers) {
        const key = `${ledger.name.trim().toLowerCase()}|${ledger.type}`;
        if (seen.has(key)) continue;
        try {
          const res = await api.post('/accounts', {
            name: ledger.name.trim(),
            type: ledger.type,
            subType: ledger.subType,
          });
          seen.add(key);
          categoriesCreated += 1;
          const createdId = (res?.data as { id?: number } | undefined)?.id;
          if (ledger.type === 'EXPENSE' && typeof createdId === 'number') {
            expenseIds.add(createdId);
          }
        } catch {
          // Skip duplicates gracefully
        }
      }
      updateRow('categories', 'done');

      // 3. Optional monthly budget & first savings goal
      if (shouldBudget || shouldGoal) {
        updateRow('plan', 'active');
        if (shouldBudget) {
          try {
            const now = new Date();
            const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
            const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const monthName = now.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
            const chosenExpenseLedgers = chosenLedgers.filter((l) => l.type === 'EXPENSE');

            if (budgetMode === 'all-expenses') {
              await api.post('/budgets', {
                name: `${monthName} budget`,
                period: 'MONTHLY',
                type: 'FIXED',
                rollover,
                startDate,
                items: [
                  {
                    name: 'All expenses',
                    amountPaise: String(Math.round(budgetAmount * 100)),
                    categoryKeys: ['all-expenses'],
                  },
                ],
              });
              budgetCreated = true;
            } else if (budgetMode === 'split') {
              const planRes = await api.post('/budget-plans', {
                name: 'Monthly Plan',
                period: 'MONTHLY',
                mode: 'PERCENT',
                rolloverDefault: rollover,
                anchorMonth: monthKey,
              });
              const plan = planRes.data?.plan as { id?: string; version?: number } | undefined;
              if (plan?.id && typeof plan.version === 'number') {
                const needKeys = ['groceries', 'rent', 'utilities', 'transportation', 'health', 'insurance', 'education'];
                const wantKeys = ['food', 'shopping', 'subscriptions', 'entertainment', 'travel'];
                await api.put(`/budget-plans/${plan.id}/lines`, {
                  version: plan.version,
                  lines: [
                    {
                      label: 'Essentials & Bills',
                      categoryKeys: needKeys,
                      percent: 50,
                      rollover,
                      order: 0,
                    },
                    {
                      label: 'Lifestyle & Wants',
                      categoryKeys: wantKeys,
                      percent: 30,
                      rollover,
                      order: 1,
                    },
                    {
                      label: 'Savings & Future',
                      categoryKeys: [],
                      percent: 20,
                      rollover,
                      order: 2,
                    },
                  ],
                });
                budgetCreated = true;
              }
            } else {
              const items = chosenExpenseLedgers
                .map((ledger) => {
                  const rupees = parseRupees(categoryLimits[ledger.id]);
                  if (rupees <= 0) return null;
                  return {
                    name: ledger.name,
                    amountPaise: String(Math.round(rupees * 100)),
                    categoryKeys: [ledger.subType],
                  };
                })
                .filter((item): item is NonNullable<typeof item> => item !== null);
              if (items.length > 0) {
                await api.post('/budgets', {
                  name: `${monthName} budget`,
                  period: 'MONTHLY',
                  type: 'FIXED',
                  rollover,
                  startDate,
                  items,
                });
                budgetCreated = true;
              }
            }
          } catch {
            // Non-blocking
          }
        }

        if (shouldGoal) {
          try {
            await api.post('/goals', {
              name: goalName.trim(),
              targetAmountPaise: String(Math.round(goalTargetNum * 100)),
            });
            goalCreated = true;
          } catch {
            // Non-blocking
          }
        }
        updateRow('plan', 'done');
      }

      // 4. Apply tailored modules & refresh all ledger caches before routing
      updateRow('workspace', 'active');
      applyModulesSelection(modules, true);
      await markUserOnboarded();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['categories'] }),
        queryClient.invalidateQueries({ queryKey: ['budgets'] }),
        queryClient.invalidateQueries({ queryKey: ['budget-plans'] }),
        queryClient.invalidateQueries({ queryKey: ['goals'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['networth'] }),
      ]);
      updateRow('workspace', 'done');

      void successHaptic();
      setSummary({
        accountsCreated,
        categoriesCreated,
        budgetCreated,
        goalCreated,
        modulesEnabled: enabledCount,
      });
      setPhase('done');
    } catch {
      snackbar.show({
        message: 'Could not finish setup. Please check your connection and try again.',
        tone: 'expense',
      });
      setPhase('wizard');
    }
  };

  const handleNext = () => {
    if (!isInitialSetup) {
      void finishSettingsOnly();
      return;
    }
    void selectionHaptic();
    if (isLast) void runSetup();
    else setStep((s) => s + 1);
  };

  const handleBack = () => {
    void selectionHaptic();
    if (step > 0) setStep((s) => s - 1);
    else if (!isInitialSetup && router.canGoBack()) router.back();
  };

  const cardBg = colors.card;
  const mutedBg = dark ? colors.surfaceStrong : colors.surface;
  const currencySymbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top chrome */}
      {phase !== 'saving' ? (
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, space.md) + space.xs }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={handleBack}
            disabled={phase === 'done' || (isInitialSetup && step === 0)}
            hitSlop={8}
            style={[
              styles.iconBtn,
              { opacity: phase === 'done' || (isInitialSetup && step === 0) ? 0 : 1 },
            ]}
          >
            <Ionicons name="arrow-back" size={22} color={colors.foreground} />
          </Pressable>

          <View style={[styles.track, { backgroundColor: colors.surfaceStrong }]}>
            <Animated.View style={[styles.trackFill, { backgroundColor: colors.primarySolid }, progressStyle]} />
          </View>

          {isInitialSetup && phase === 'wizard' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip setup"
              onPress={() => void skipSetup()}
              hitSlop={8}
              style={styles.skipBtn}
            >
              <Text variant="label" tone="muted">
                Skip
              </Text>
            </Pressable>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scrollContent,
          phase === 'saving' && { justifyContent: 'center', paddingTop: insets.top + space.xl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {phase === 'wizard' && !isInitialSetup ? (
          <Animated.View
            entering={reduceMotion ? undefined : FadeInDown.duration(220)}
            style={styles.container}
          >
            <View style={styles.head}>
              <Text variant="caption" color={colors.primaryStrong} weight="700">
                WORKSPACE
              </Text>
              <Text variant="display" style={styles.title}>
                Show only what you use
              </Text>
              <Text variant="body" tone="muted">
                Toggle sections on or off anytime. Hidden sections keep all their data safely.
              </Text>
            </View>
            <View style={styles.stack}>
              {MODULES_META.map((mod) => {
                const enabled = modules[mod.id];
                return (
                  <Pressable
                    key={mod.id}
                    accessibilityRole="switch"
                    accessibilityLabel={mod.title}
                    accessibilityState={{ checked: enabled }}
                    onPress={() => {
                      void selectionHaptic();
                      setModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }));
                    }}
                    style={[styles.moduleRow, { backgroundColor: cardBg }]}
                  >
                    <View
                      style={[
                        styles.goalIcon,
                        { backgroundColor: enabled ? alpha(colors[mod.toneKey], 0.14) : mutedBg },
                      ]}
                    >
                      <Ionicons
                        name={mod.icon}
                        size={20}
                        color={enabled ? colors[mod.toneKey] : colors.mutedForeground}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="title">{mod.title}</Text>
                      <Text variant="caption" tone="muted">
                        {mod.subtitle}
                      </Text>
                    </View>
                    <Switch
                      accessibilityLabel={`${mod.title} module`}
                      value={enabled}
                      onValueChange={(next) => {
                        void selectionHaptic();
                        setModules((prev) => ({ ...prev, [mod.id]: next }));
                      }}
                      trackColor={{ false: colors.surfaceStrong, true: alpha(colors.primary, 0.5) }}
                      thumbColor={enabled ? colors.primarySolid : colors.mutedForeground}
                    />
                  </Pressable>
                );
              })}
            </View>
          </Animated.View>
        ) : null}

        {phase === 'wizard' && isInitialSetup && step === 0 ? (
          <Animated.View
            key="m-step-0"
            entering={reduceMotion ? undefined : FadeInDown.duration(220)}
            style={styles.container}
          >
            <View style={styles.head}>
              <Text variant="caption" color={colors.primaryStrong} weight="700">
                {firstName ? `WELCOME, ${firstName.toUpperCase()}` : 'STEP 1 OF 4'}
              </Text>
              <Text variant="display" style={styles.title}>
                How do you manage money?
              </Text>
              <Text variant="body" tone="muted">
                Pick the closest fit. We will pre-fill only the accounts and tools that help you most.
              </Text>
            </View>

            <View style={styles.stack}>
              {ONBOARDING_PERSONAS.map((persona) => {
                const selected = personaId === persona.id;
                return (
                  <Pressable
                    key={persona.id}
                    accessibilityRole="button"
                    accessibilityLabel={persona.name}
                    accessibilityState={{ selected }}
                    onPress={() => applyPersona(persona.id)}
                    style={({ pressed }) => [
                      styles.goalCard,
                      {
                        backgroundColor: selected ? colors.primarySoft : cardBg,
                        borderColor: selected ? colors.primary : 'transparent',
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.goalIcon,
                        { backgroundColor: selected ? colors.primarySolid : mutedBg },
                      ]}
                    >
                      <Ionicons
                        name={PERSONA_ICONS[persona.id]}
                        size={20}
                        color={selected ? colors.onPrimary : colors.foreground}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.personaTitleRow}>
                        <Text
                          variant="title"
                          color={selected ? colors.primaryStrong : colors.foreground}
                        >
                          {persona.name}
                        </Text>
                        <Text
                          variant="caption"
                          color={selected ? colors.primaryStrong : colors.mutedForeground}
                        >
                          {persona.badge}
                        </Text>
                      </View>
                      <Text variant="caption" tone="muted">
                        {persona.tagline}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22}
                      color={selected ? colors.primary : colors.mutedForeground}
                    />
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.previewPill, { backgroundColor: mutedBg }]}>
              <Ionicons name="sparkles-outline" size={16} color={colors.primaryStrong} />
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                Sets up {activePersona.accounts.length} starter accounts, {activePersona.ledgerIds.length}{' '}
                categories, and {countEnabledModules(activePersona.modules)} of {MODULE_IDS.length} app modules.
              </Text>
            </View>
          </Animated.View>
        ) : null}

        {phase === 'wizard' && isInitialSetup && step === 1 ? (
          <Animated.View
            key="m-step-1"
            entering={reduceMotion ? undefined : FadeInDown.duration(220)}
            style={styles.container}
          >
            <View style={styles.head}>
              <Text variant="caption" color={colors.primaryStrong} weight="700">
                STEP 2 OF 4
              </Text>
              <Text variant="display" style={styles.title}>
                Where does your money live?
              </Text>
              <Text variant="body" tone="muted">
                Edit names or starting balances below. Balances are optional and stay private.
              </Text>
            </View>

            <View style={styles.chipWrap}>
              {BANK_SUGGESTIONS.map((item) => (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${item.label}`}
                  onPress={() => addQuickBank(item.label, item.subType)}
                  style={[styles.quickChip, { backgroundColor: cardBg }]}
                >
                  <Ionicons name="add" size={14} color={colors.primaryStrong} />
                  <Text variant="caption" color={colors.foreground} weight="600">
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.stack}>
              {banks.map((bank) => {
                const isCard = bank.subType === 'credit-card';
                const expanded = isCard && expandedCardKey === bank.key;
                return (
                  <View key={bank.key} style={[styles.accountCard, { backgroundColor: cardBg }]}>
                    <View style={styles.accountRowTop}>
                      <TextInput
                        value={bank.name}
                        onChangeText={(text) =>
                          setBanks((prev) =>
                            prev.map((b) => (b.key === bank.key ? { ...b, name: text } : b)),
                          )
                        }
                        placeholder="Account name"
                        placeholderTextColor={colors.mutedForeground}
                        style={[styles.inlineNameInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${bank.name}`}
                        onPress={() => {
                          void selectionHaptic();
                          setBanks((prev) => prev.filter((b) => b.key !== bank.key));
                        }}
                        hitSlop={8}
                        style={styles.removeBtn}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.mutedForeground} />
                      </Pressable>
                    </View>

                    <View style={styles.accountRowBottom}>
                      <Text variant="caption" tone="muted">
                        {BANK_TYPE_LABELS.find((t) => t.value === bank.subType)?.label ?? 'Bank'}
                      </Text>
                      <View style={[styles.inlineBalWrap, { backgroundColor: mutedBg }]}>
                        <Text variant="caption" tone="muted">
                          {currencySymbol}
                        </Text>
                        <TextInput
                          value={bank.balance}
                          onChangeText={(t) =>
                            setBanks((prev) =>
                              prev.map((b) =>
                                b.key === bank.key ? { ...b, balance: t.replace(/[^0-9.]/g, '') } : b,
                              ),
                            )
                          }
                          placeholder={isCard ? 'Due (0)' : 'Balance (0)'}
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad"
                          style={[styles.inlineBalInput, { color: colors.foreground }]}
                        />
                      </View>
                    </View>

                    {isCard ? (
                      <View style={{ gap: space.xs }}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            setExpandedCardKey((prev) => (prev === bank.key ? null : bank.key))
                          }
                          style={styles.cardExpandBtn}
                        >
                          <Ionicons name="card-outline" size={14} color={colors.primaryStrong} />
                          <Text variant="caption" color={colors.primaryStrong}>
                            {expanded ? 'Hide card limit & due day' : 'Add limit & due day (optional)'}
                          </Text>
                        </Pressable>
                        {expanded ? (
                          <View style={styles.twoCol}>
                            <TextInput
                              value={bank.creditLimit ?? ''}
                              onChangeText={(t) =>
                                setBanks((prev) =>
                                  prev.map((b) =>
                                    b.key === bank.key
                                      ? { ...b, creditLimit: t.replace(/[^0-9.]/g, '') }
                                      : b,
                                  ),
                                )
                              }
                              placeholder="Limit (₹)"
                              placeholderTextColor={colors.mutedForeground}
                              keyboardType="decimal-pad"
                              style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                            />
                            <TextInput
                              value={bank.dueDay ?? ''}
                              onChangeText={(t) =>
                                setBanks((prev) =>
                                  prev.map((b) =>
                                    b.key === bank.key
                                      ? { ...b, dueDay: t.replace(/[^0-9]/g, '').slice(0, 2) }
                                      : b,
                                  ),
                                )
                              }
                              placeholder="Due day (1-31)"
                              placeholderTextColor={colors.mutedForeground}
                              keyboardType="number-pad"
                              style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            {showAddRow ? (
              <View style={[styles.accountCard, { backgroundColor: cardBg }]}>
                <TextInput
                  value={newBankName}
                  onChangeText={setNewBankName}
                  placeholder="Account name (e.g. Kotak Salary)"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.inlineNameInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                  autoFocus
                />
                <View style={styles.chipWrap}>
                  {BANK_TYPE_LABELS.map((t) => {
                    const active = newBankType === t.value;
                    return (
                      <Pressable
                        key={t.value}
                        onPress={() => setNewBankType(t.value)}
                        style={[
                          styles.quickChip,
                          { backgroundColor: active ? colors.primarySoft : mutedBg },
                        ]}
                      >
                        <Text
                          variant="caption"
                          color={active ? colors.primaryStrong : colors.foreground}
                        >
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    value={newBankBalance}
                    onChangeText={(t) => setNewBankBalance(t.replace(/[^0-9.]/g, ''))}
                    placeholder={`Balance (${currencySymbol})`}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="decimal-pad"
                    style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                  />
                  <Pressable
                    onPress={addCustomBank}
                    style={[styles.miniAddBtn, { backgroundColor: colors.primarySolid }]}
                  >
                    <Text variant="label" color={colors.onPrimary} weight="700">
                      Add
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowAddRow(true)}
                style={styles.addMoreLink}
              >
                <Ionicons name="add-circle-outline" size={18} color={colors.primaryStrong} />
                <Text variant="label" color={colors.primaryStrong}>
                  Add another account
                </Text>
              </Pressable>
            )}
          </Animated.View>
        ) : null}

        {phase === 'wizard' && isInitialSetup && step === 2 ? (
          <Animated.View
            key="m-step-2"
            entering={reduceMotion ? undefined : FadeInDown.duration(220)}
            style={styles.container}
          >
            <View style={styles.head}>
              <Text variant="caption" color={colors.primaryStrong} weight="700">
                STEP 3 OF 4
              </Text>
              <Text variant="display" style={styles.title}>
                Tailor your app
              </Text>
              <Text variant="body" tone="muted">
                Keep only the categories and tools you want to see right now.
              </Text>
            </View>

            <View style={styles.sectionBlock}>
              <Text variant="caption" tone="muted" weight="700">
                CATEGORIES ({selectedLedgerIds.length} SELECTED)
              </Text>
              <View style={styles.chipWrap}>
                {SUGGESTED_LEDGERS.map((item) => {
                  const checked = selectedLedgerIds.includes(item.id);
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: checked }}
                      onPress={() => toggleLedger(item.id)}
                      style={[
                        styles.quickChip,
                        {
                          backgroundColor: checked ? colors.primarySoft : cardBg,
                          borderColor: checked ? alpha(colors.primary, 0.4) : 'transparent',
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name={checked ? 'checkmark' : 'add'}
                        size={14}
                        color={checked ? colors.primaryStrong : colors.mutedForeground}
                      />
                      <Text
                        variant="caption"
                        color={checked ? colors.primaryStrong : colors.foreground}
                        weight={checked ? '600' : '500'}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.sectionBlock}>
              <Text variant="caption" tone="muted" weight="700">
                APP TOOLS ({enabledCount} OF {MODULE_IDS.length} ON)
              </Text>
              <View style={styles.stack}>
                {MODULES_META.map((mod) => {
                  const enabled = modules[mod.id];
                  return (
                    <Pressable
                      key={mod.id}
                      accessibilityRole="switch"
                      accessibilityLabel={mod.title}
                      accessibilityState={{ checked: enabled }}
                      onPress={() => {
                        void selectionHaptic();
                        setModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }));
                      }}
                      style={[styles.moduleRow, { backgroundColor: cardBg }]}
                    >
                      <View
                        style={[
                          styles.goalIcon,
                          { backgroundColor: enabled ? alpha(colors[mod.toneKey], 0.14) : mutedBg },
                        ]}
                      >
                        <Ionicons
                          name={mod.icon}
                          size={20}
                          color={enabled ? colors[mod.toneKey] : colors.mutedForeground}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="label" color={colors.foreground}>
                          {mod.title}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {mod.subtitle}
                        </Text>
                      </View>
                      <Switch
                        accessibilityLabel={`${mod.title} module`}
                        value={enabled}
                        onValueChange={(next) => {
                          void selectionHaptic();
                          setModules((prev) => ({ ...prev, [mod.id]: next }));
                        }}
                        trackColor={{ false: colors.surfaceStrong, true: alpha(colors.primary, 0.5) }}
                        thumbColor={enabled ? colors.primarySolid : colors.mutedForeground}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Animated.View>
        ) : null}

        {phase === 'wizard' && isInitialSetup && step === 3 ? (
          <Animated.View
            key="m-step-3"
            entering={reduceMotion ? undefined : FadeInDown.duration(220)}
            style={styles.container}
          >
            <View style={styles.head}>
              <Text variant="caption" color={colors.primaryStrong} weight="700">
                STEP 4 OF 4 · OPTIONAL
              </Text>
              <Text variant="display" style={styles.title}>
                Your monthly pulse
              </Text>
              <Text variant="body" tone="muted">
                Set a spending limit so Safe to spend works from day one, or skip straight to the app.
              </Text>
            </View>

            <View style={[styles.budgetCard, { backgroundColor: cardBg }]}>
              <View style={styles.switchHeaderRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="title">Monthly budget</Text>
                  <Text variant="caption" tone="muted">
                    Pick how you want to track spending from day one
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Set up a monthly budget"
                  value={wantBudget && modules.budgets}
                  disabled={!modules.budgets}
                  onValueChange={(next) => {
                    void selectionHaptic();
                    setWantBudget(next);
                  }}
                  trackColor={{ false: colors.surfaceStrong, true: alpha(colors.primary, 0.5) }}
                  thumbColor={wantBudget && modules.budgets ? colors.primarySolid : colors.mutedForeground}
                />
              </View>

              {wantBudget && modules.budgets ? (
                <>
                  <View style={styles.chipWrap}>
                    {(
                      [
                        { id: 'all-expenses', label: 'Total limit' },
                        { id: 'split', label: '50 / 30 / 20' },
                        { id: 'category', label: 'By category' },
                      ] as const
                    ).map((mode) => {
                      const active = budgetMode === mode.id;
                      return (
                        <Pressable
                          key={mode.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            void selectionHaptic();
                            setBudgetMode(mode.id);
                          }}
                          style={[
                            styles.quickChip,
                            {
                              backgroundColor: active ? colors.primarySolid : mutedBg,
                              flexGrow: 1,
                              justifyContent: 'center',
                            },
                          ]}
                        >
                          <Text
                            variant="caption"
                            color={active ? colors.onPrimary : colors.foreground}
                            weight="600"
                          >
                            {mode.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {budgetMode === 'all-expenses' ? (
                    <>
                      <Text variant="caption" tone="muted">
                        One total limit that tracks all expenses automatically, including new categories you add later.
                      </Text>
                      <View style={styles.stepperRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Decrease limit by 5,000"
                          onPress={() => {
                            void selectionHaptic();
                            setBudgetAmount((v) => Math.max(5000, v - 5000));
                          }}
                          style={[styles.stepBtn, { backgroundColor: mutedBg }]}
                        >
                          <Ionicons name="remove" size={22} color={colors.foreground} />
                        </Pressable>
                        <Text variant="h1" tabular style={{ color: colors.foreground }}>
                          {formatPaise(BigInt(Math.round(budgetAmount * 100)), {
                            currency,
                            locale,
                            decimals: 0,
                          })}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Increase limit by 5,000"
                          onPress={() => {
                            void selectionHaptic();
                            setBudgetAmount((v) => Math.min(10000000, v + 5000));
                          }}
                          style={[styles.stepBtn, { backgroundColor: mutedBg }]}
                        >
                          <Ionicons name="add" size={22} color={colors.foreground} />
                        </Pressable>
                      </View>
                      <View style={styles.chipWrapCenter}>
                        {MOBILE_BUDGET_PRESETS.map((amt) => {
                          const selected = budgetAmount === amt;
                          return (
                            <Pressable
                              key={amt}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => {
                                void selectionHaptic();
                                setBudgetAmount(amt);
                              }}
                              style={[
                                styles.quickChip,
                                { backgroundColor: selected ? colors.primarySoft : mutedBg },
                              ]}
                            >
                              <Text
                                variant="caption"
                                color={selected ? colors.primaryStrong : colors.foreground}
                                weight="600"
                                tabular
                              >
                                {formatPaise(BigInt(amt) * 100n, {
                                  currency,
                                  locale,
                                  decimals: 0,
                                  compact: true,
                                })}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  ) : budgetMode === 'split' ? (
                    <View style={{ gap: space.sm }}>
                      <Text variant="caption" tone="muted">
                        Dynamic % plan based on your income. Adjusts automatically every month.
                      </Text>
                      <TextInput
                        value={monthlyIncome}
                        onChangeText={(t) => setMonthlyIncome(t.replace(/[^0-9.]/g, ''))}
                        placeholder={`Monthly income (${currencySymbol})`}
                        placeholderTextColor={colors.mutedForeground}
                        keyboardType="decimal-pad"
                        style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                      />
                      <View style={{ flexDirection: 'row', gap: space.xs }}>
                        {[
                          { label: 'Essentials 50%', pct: 0.5, color: colors.foreground },
                          { label: 'Wants 30%', pct: 0.3, color: colors.foreground },
                          { label: 'Save 20%', pct: 0.2, color: colors.income },
                        ].map((bucket) => (
                          <View
                            key={bucket.label}
                            style={{
                              flex: 1,
                              backgroundColor: mutedBg,
                              padding: space.sm,
                              borderRadius: radius.sm,
                              gap: 2,
                            }}
                          >
                            <Text variant="caption" tone="muted" numberOfLines={1}>
                              {bucket.label}
                            </Text>
                            <Text variant="label" tabular color={bucket.color}>
                              {formatPaise(
                                BigInt(Math.round(parseRupees(monthlyIncome) * bucket.pct * 100)),
                                { currency, locale, decimals: 0, compact: true },
                              )}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: space.xs + 2 }}>
                      <Text variant="caption" tone="muted">
                        Set limits only for the categories you care about. Leave blank to skip.
                      </Text>
                      {SUGGESTED_LEDGERS.filter(
                        (l) => l.type === 'EXPENSE' && selectedLedgerIds.includes(l.id),
                      )
                        .slice(0, 6)
                        .map((ledger) => (
                          <View key={ledger.id} style={styles.accountRowBottom}>
                            <Text variant="label" color={colors.foreground}>
                              {ledger.name}
                            </Text>
                            <View style={[styles.inlineBalWrap, { backgroundColor: mutedBg }]}>
                              <Text variant="caption" tone="muted">
                                {currencySymbol}
                              </Text>
                              <TextInput
                                value={categoryLimits[ledger.id] ?? ''}
                                onChangeText={(t) =>
                                  setCategoryLimits((prev) => ({
                                    ...prev,
                                    [ledger.id]: t.replace(/[^0-9.]/g, ''),
                                  }))
                                }
                                placeholder="0"
                                placeholderTextColor={colors.mutedForeground}
                                keyboardType="decimal-pad"
                                style={[styles.inlineBalInput, { color: colors.foreground }]}
                              />
                            </View>
                          </View>
                        ))}
                    </View>
                  )}

                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: rollover }}
                    onPress={() => {
                      void selectionHaptic();
                      setRollover((prev) => !prev);
                    }}
                    style={[styles.previewPill, { backgroundColor: mutedBg, justifyContent: 'space-between' }]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="label" color={colors.foreground}>
                        Carry over unspent budget
                      </Text>
                      <Text variant="caption" tone="muted">
                        Leftover money rolls into next month automatically
                      </Text>
                    </View>
                    <Switch
                      accessibilityLabel="Roll over unspent budget"
                      value={rollover}
                      onValueChange={(next) => {
                        void selectionHaptic();
                        setRollover(next);
                      }}
                      trackColor={{ false: colors.surfaceStrong, true: alpha(colors.income, 0.5) }}
                      thumbColor={rollover ? colors.income : colors.mutedForeground}
                    />
                  </Pressable>
                </>
              ) : null}
            </View>

            <View style={[styles.budgetCard, { backgroundColor: cardBg }]}>
              <View style={styles.switchHeaderRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="title">First savings goal</Text>
                  <Text variant="caption" tone="muted">
                    Optional · Keep a target in view
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Create a savings goal"
                  value={wantGoal}
                  onValueChange={(next) => {
                    void selectionHaptic();
                    setWantGoal(next);
                  }}
                  trackColor={{ false: colors.surfaceStrong, true: alpha(colors.income, 0.5) }}
                  thumbColor={wantGoal ? colors.income : colors.mutedForeground}
                />
              </View>

              {wantGoal ? (
                <View style={{ gap: space.sm }}>
                  <View style={styles.chipWrap}>
                    {GOAL_PRESETS.map((preset) => {
                      const selected = goalName === preset.name;
                      return (
                        <Pressable
                          key={preset.name}
                          onPress={() => {
                            void selectionHaptic();
                            setGoalName(preset.name);
                            setGoalTarget(preset.target);
                          }}
                          style={[
                            styles.quickChip,
                            { backgroundColor: selected ? colors.primarySoft : mutedBg },
                          ]}
                        >
                          <Text
                            variant="caption"
                            color={selected ? colors.primaryStrong : colors.foreground}
                          >
                            {preset.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.twoCol}>
                    <TextInput
                      value={goalName}
                      onChangeText={setGoalName}
                      placeholder="Goal name"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                    />
                    <TextInput
                      value={goalTarget}
                      onChangeText={(t) => setGoalTarget(t.replace(/[^0-9.]/g, ''))}
                      placeholder={`Target (${currencySymbol})`}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="decimal-pad"
                      style={[styles.miniInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </Animated.View>
        ) : null}

        {phase === 'saving' ? (
          <View style={[styles.container, styles.savingWrap]}>
            <View style={[styles.savingIcon, { backgroundColor: colors.primarySoft }]}>
              <ActivityIndicator size="small" color={colors.primarySolid} />
            </View>
            <Text variant="h2" style={{ textAlign: 'center' }}>
              Preparing your workspace
            </Text>
            <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
              Saving everything so your home screen opens ready.
            </Text>
            <View style={[styles.stack, { width: '100%', marginTop: space.md }]}>
              {progressRows.map((row) => (
                <View key={row.id} style={[styles.progressCard, { backgroundColor: cardBg }]}>
                  {row.status === 'done' ? (
                    <Ionicons name="checkmark-circle" size={20} color={colors.income} />
                  ) : row.status === 'active' ? (
                    <ActivityIndicator size="small" color={colors.primarySolid} />
                  ) : (
                    <Ionicons name="ellipse-outline" size={20} color={colors.mutedForeground} />
                  )}
                  <Text
                    variant="label"
                    color={row.status === 'pending' ? colors.mutedForeground : colors.foreground}
                  >
                    {row.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {phase === 'done' && summary ? (
          <Animated.View
            entering={reduceMotion ? undefined : FadeInDown.duration(260)}
            style={styles.container}
          >
            <View style={styles.head}>
              <View style={[styles.doneIcon, { backgroundColor: alpha(colors.income, 0.14) }]}>
                <Ionicons name="checkmark-circle" size={28} color={colors.income} />
              </View>
              <Text variant="display" style={styles.title}>
                {firstName ? `All set, ${firstName}` : 'All set'}
              </Text>
              <Text variant="body" tone="muted">
                Your accounts, categories, and workspace are ready to go.
              </Text>
            </View>

            <View style={styles.summaryGrid}>
              <View style={[styles.summaryTile, { backgroundColor: cardBg }]}>
                <Text variant="caption" tone="muted">
                  Accounts
                </Text>
                <Text variant="h1" tabular>
                  {summary.accountsCreated}
                </Text>
              </View>
              <View style={[styles.summaryTile, { backgroundColor: cardBg }]}>
                <Text variant="caption" tone="muted">
                  Categories
                </Text>
                <Text variant="h1" tabular>
                  {summary.categoriesCreated}
                </Text>
              </View>
              <View style={[styles.summaryTile, { backgroundColor: cardBg }]}>
                <Text variant="caption" tone="muted">
                  Monthly limit
                </Text>
                <Text variant="title">{summary.budgetCreated ? 'Active' : 'Skipped'}</Text>
              </View>
              <View style={[styles.summaryTile, { backgroundColor: cardBg }]}>
                <Text variant="caption" tone="muted">
                  Tools shown
                </Text>
                <Text variant="h1" tabular>
                  {summary.modulesEnabled}
                </Text>
              </View>
            </View>

            <View style={styles.stack}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/add-transaction')}
                style={[styles.launchCard, { backgroundColor: colors.primarySoft }]}
              >
                <Ionicons name="add-circle-outline" size={22} color={colors.primaryStrong} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="title" color={colors.primaryStrong}>
                    Record first entry
                  </Text>
                  <Text variant="caption" color={colors.primaryStrong}>
                    Watch your balances update instantly
                  </Text>
                </View>
                <Ionicons name="arrow-forward" size={18} color={colors.primaryStrong} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/(tabs)')}
                style={[styles.launchCard, { backgroundColor: cardBg }]}
              >
                <Ionicons name="compass-outline" size={22} color={colors.foreground} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="title">Open Overview</Text>
                  <Text variant="caption" tone="muted">
                    Explore your calm dashboard
                  </Text>
                </View>
                <Ionicons name="arrow-forward" size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </Animated.View>
        ) : null}
      </ScrollView>

      {/* Sticky footer CTA */}
      {phase === 'wizard' ? (
        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, space.md) + space.xs,
              backgroundColor: colors.background,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isLast ? (isInitialSetup ? 'Launch my workspace' : 'Save') : 'Continue'
            }
            onPress={handleNext}
            style={({ pressed }) => [
              styles.cta,
              { backgroundColor: colors.primarySolid, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <Text variant="label" color={colors.onPrimary} weight="700" style={{ fontSize: 16 }}>
              {isLast ? (isInitialSetup ? 'Launch my workspace' : 'Save') : 'Continue'}
            </Text>
            <Ionicons
              name={isLast ? 'checkmark' : 'arrow-forward'}
              size={18}
              color={colors.onPrimary}
            />
          </Pressable>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  iconBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  track: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xxl,
  },
  container: {
    gap: space.lg,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  head: {
    gap: space.xs + 2,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.6,
  },
  stack: {
    gap: space.sm,
  },
  sectionBlock: {
    gap: space.sm,
  },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    minHeight: 74,
  },
  personaTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    flexWrap: 'wrap',
  },
  goalIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs + 2,
  },
  chipWrapCenter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.xs + 2,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    minHeight: 36,
  },
  accountCard: {
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  accountRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  inlineNameInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: 15,
    fontWeight: '600',
  },
  removeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountRowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  inlineBalWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    minHeight: 42,
    minWidth: 140,
    borderRadius: radius.sm,
  },
  inlineBalInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
    paddingVertical: 0,
  },
  cardExpandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: space.xs,
  },
  twoCol: {
    flexDirection: 'row',
    gap: space.sm,
  },
  miniInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: 14,
  },
  miniAddBtn: {
    minWidth: 78,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  addMoreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingVertical: space.sm,
    minHeight: 48,
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    minHeight: 68,
  },
  budgetCard: {
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  switchHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savingWrap: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xxl,
  },
  savingIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  progressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
  },
  doneIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  summaryTile: {
    flexBasis: '47%',
    flexGrow: 1,
    padding: space.md,
    borderRadius: radius.lg,
    gap: 2,
  },
  launchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md + 2,
    borderRadius: radius.lg,
    minHeight: 68,
  },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  cta: {
    minHeight: 52,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
});
