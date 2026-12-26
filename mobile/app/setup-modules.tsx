import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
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
import { selectionHaptic } from '../src/lib/haptics';
import { formatPaise } from '../src/lib/money';
import api from '../src/lib/api';
import { writeLedgerOnboarded } from '../src/features/onboarding/starterData';
import { MODULE_PRESETS, type EnabledModules } from '../src/lib/modulesLayout';

type GoalId = 'spending' | 'budget' | 'everything';
type AccountKind = 'savings' | 'cash' | 'credit-card';

const GOAL_CHOICES: readonly {
  id: GoalId;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  presetId: 'essential' | 'everyday' | 'full';
}[] = [
  {
    id: 'spending',
    title: 'Track daily spending',
    subtitle: 'See where your money goes, nothing extra in the way.',
    icon: 'receipt-outline',
    presetId: 'essential',
  },
  {
    id: 'budget',
    title: 'Stay on a monthly budget',
    subtitle: 'Set a spending limit and know what is safe to spend.',
    icon: 'pie-chart-outline',
    presetId: 'everyday',
  },
  {
    id: 'everything',
    title: 'Track everything',
    subtitle: 'Accounts, budgets, goals, bills, investments, and splits.',
    icon: 'layers-outline',
    presetId: 'full',
  },
];

const ACCOUNT_KINDS: readonly {
  id: AccountKind;
  label: string;
  type: 'ASSET' | 'LIABILITY';
  icon: keyof typeof Ionicons.glyphMap;
  suggestions: readonly string[];
}[] = [
  {
    id: 'savings',
    label: 'Bank',
    type: 'ASSET',
    icon: 'business-outline',
    suggestions: ['HDFC Savings', 'SBI Savings', 'ICICI Savings', 'Main Bank'],
  },
  {
    id: 'cash',
    label: 'Cash',
    type: 'ASSET',
    icon: 'cash-outline',
    suggestions: ['Cash Wallet', 'Home Cash'],
  },
  {
    id: 'credit-card',
    label: 'Card',
    type: 'LIABILITY',
    icon: 'card-outline',
    suggestions: ['Credit Card', 'HDFC Card', 'ICICI Card'],
  },
];

const DEFAULT_CATEGORIES: readonly {
  name: string;
  type: 'INCOME' | 'EXPENSE';
  subType: string;
}[] = [
  { name: 'Salary', type: 'INCOME', subType: 'salary' },
  { name: 'Groceries', type: 'EXPENSE', subType: 'groceries' },
  { name: 'Dining', type: 'EXPENSE', subType: 'dining' },
  { name: 'Rent', type: 'EXPENSE', subType: 'rent' },
  { name: 'Transport', type: 'EXPENSE', subType: 'transport' },
  { name: 'Utilities', type: 'EXPENSE', subType: 'utilities' },
];

const BUDGET_PRESETS = [25000, 40000, 60000, 100000] as const;

export default function SetupModulesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fromSettings } = useLocalSearchParams<{ fromSettings?: string }>();
  const isInitialSetup = fromSettings !== '1';
  const snackbar = useSnackbar();
  const { colors, dark, currency, locale, reduceMotion, applyModulesSelection } = useTheme();

  const [step, setStep] = useState(0); // 0: goal, 1: first account, 2: monthly limit
  const [firstName, setFirstName] = useState('');
  const [goal, setGoal] = useState<GoalId>('budget');
  const [accountKind, setAccountKind] = useState<AccountKind>('savings');
  const [accountName, setAccountName] = useState('Main Bank');
  const [openingBalance, setOpeningBalance] = useState('');
  const [budgetAmount, setBudgetAmount] = useState(40000);
  const [wantBudget, setWantBudget] = useState(true);

  const totalSteps = isInitialSetup ? 3 : 1;
  const isLast = step >= totalSteps - 1;

  const progress = useSharedValue((step + 1) / totalSteps);
  useEffect(() => {
    const target = (step + 1) / totalSteps;
    progress.value = reduceMotion ? target : withSpring(target, motion.navSpring);
  }, [step, totalSteps, reduceMotion, progress]);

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

  const modulesForGoal = useCallback((selectedGoal: GoalId): EnabledModules => {
    const targetPreset = GOAL_CHOICES.find((g) => g.id === selectedGoal)?.presetId ?? 'everyday';
    const found = MODULE_PRESETS.find((p) => p.id === targetPreset) ?? MODULE_PRESETS[0];
    return { ...found.modules };
  }, []);

  const completeOnboarding = useCallback(
    (skipped = false) => {
      void selectionHaptic();
      const chosenModules = modulesForGoal(skipped ? 'everyday' as never : goal);
      applyModulesSelection(chosenModules, true);

      void SecureStore.getItemAsync('user')
        .then((raw) => {
          const parsed = raw ? (JSON.parse(raw) as { id?: string | number }) : null;
          if (parsed?.id != null) {
            return SecureStore.setItemAsync(`modules_onboarded_${parsed.id}`, '1');
          }
          return undefined;
        })
        .catch(() => undefined);

      if (isInitialSetup) {
        void writeLedgerOnboarded(true).catch(() => undefined);
      }

      if (isInitialSetup && !skipped) {
        const kindMeta = ACCOUNT_KINDS.find((k) => k.id === accountKind) ?? ACCOUNT_KINDS[0];
        const cleanName = accountName.trim() || kindMeta.suggestions[0];
        const numericBalance = Number(openingBalance.replace(/[^0-9.-]/g, ''));
        const safeBalance = Number.isFinite(numericBalance) ? numericBalance : 0;
        const paiseBalance =
          kindMeta.type === 'LIABILITY' && safeBalance > 0
            ? BigInt(-Math.round(safeBalance * 100)).toString()
            : BigInt(Math.round(safeBalance * 100)).toString();
        const shouldCreateBudget = wantBudget && budgetAmount > 0;

        void (async () => {
          try {
            const existingRes = await api.get('/accounts').catch(() => null);
            const existingList: { id?: number; name?: string; type?: string }[] =
              Array.isArray(existingRes?.data) ? existingRes.data : [];
            const existingNames = new Set(
              existingList.map((a) => (a.name ?? '').trim().toLowerCase()),
            );

            // 1. Create the user's real primary account with its real opening balance.
            if (!existingNames.has(cleanName.toLowerCase())) {
              await api
                .post('/accounts', {
                  name: cleanName,
                  type: kindMeta.type,
                  subType: kindMeta.id,
                  balance: paiseBalance,
                })
                .catch(() => undefined);
            }

            // 2. Quietly seed essential categories so the user can record immediately.
            const expenseIds = new Set<number>();
            for (const acc of existingList) {
              if (acc.type === 'EXPENSE' && typeof acc.id === 'number') {
                expenseIds.add(acc.id);
              }
            }
            for (const cat of DEFAULT_CATEGORIES) {
              if (existingNames.has(cat.name.toLowerCase())) continue;
              const res = await api
                .post('/accounts', {
                  name: cat.name,
                  type: cat.type,
                  subType: cat.subType,
                  balance: '0',
                })
                .catch(() => null);
              const createdId = (res?.data as { id?: number } | undefined)?.id;
              if (cat.type === 'EXPENSE' && typeof createdId === 'number') {
                expenseIds.add(createdId);
              }
            }

            // 3. Create a real monthly budget linked to all expense accounts & categories.
            if (shouldCreateBudget) {
              const now = new Date();
              const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
              const monthName = now.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
              await api
                .post('/budgets', {
                  name: `${monthName} budget`,
                  period: 'MONTHLY',
                  type: 'FIXED',
                  startDate,
                  items: [
                    {
                      name: 'Monthly spending',
                      amountPaise: BigInt(Math.round(budgetAmount * 100)).toString(),
                      accountIds: [...expenseIds],
                      categoryKeys: DEFAULT_CATEGORIES.filter((c) => c.type === 'EXPENSE').map((c) => c.subType),
                    },
                  ],
                })
                .catch(() => undefined);
            }
          } catch {
            // Setup is non-blocking; user can manage accounts/budgets anytime.
          }
        })();
      }

      if (skipped) {
        snackbar.show({
          message: 'Skipped setup. Using default settings. Change anytime in Settings.',
          tone: 'default',
        });
      }

      if (isInitialSetup) {
        router.replace(goal === 'budget' && !skipped ? '/(tabs)/plan' : '/(tabs)');
      } else {
        snackbar.show({ message: 'Workspace updated', tone: 'income' });
        router.back();
      }
    },
    [
      goal,
      accountKind,
      accountName,
      openingBalance,
      budgetAmount,
      wantBudget,
      isInitialSetup,
      locale,
      modulesForGoal,
      applyModulesSelection,
      snackbar,
      router,
    ],
  );

  const handleNext = () => {
    void selectionHaptic();
    if (isLast) completeOnboarding(false);
    else setStep((s) => s + 1);
  };

  const handleBack = () => {
    void selectionHaptic();
    if (step > 0) setStep((s) => s - 1);
    else if (!isInitialSetup && router.canGoBack()) router.back();
  };

  const activeKind = ACCOUNT_KINDS.find((k) => k.id === accountKind) ?? ACCOUNT_KINDS[0];
  const cardBg = colors.card;
  const mutedBg = dark ? colors.surfaceStrong : colors.surface;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top chrome: Back | single slim progress bar | Skip */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, space.md) + space.xs }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          disabled={isInitialSetup && step === 0}
          style={[styles.iconBtn, { opacity: isInitialSetup && step === 0 ? 0 : 1 }]}
        >
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </Pressable>

        <View style={[styles.track, { backgroundColor: colors.surfaceStrong }]}>
          <Animated.View style={[styles.trackFill, { backgroundColor: colors.primarySolid }, progressStyle]} />
        </View>

        {isInitialSetup ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip setup"
            onPress={() => completeOnboarding(true)}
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

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          key={`step-${step}`}
          entering={reduceMotion ? undefined : FadeInDown.duration(220)}
          style={styles.container}
        >
          {step === 0 ? (
            <>
              <View style={styles.head}>
                <Text variant="caption" color={colors.primaryStrong} weight="700">
                  {firstName ? `WELCOME, ${firstName.toUpperCase()}` : 'WELCOME'}
                </Text>
                <Text variant="display" style={styles.title}>
                  What brings you here?
                </Text>
                <Text variant="body" tone="muted">
                  We will shape your app around it. Everything can be changed later in Settings.
                </Text>
              </View>

              <View style={styles.stack}>
                {GOAL_CHOICES.map((item) => {
                  const selected = goal === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={item.title}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setGoal(item.id);
                      }}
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
                          { backgroundColor: selected ? alpha(colors.primary, 0.2) : mutedBg },
                        ]}
                      >
                        <Ionicons
                          name={item.icon}
                          size={22}
                          color={selected ? colors.primaryStrong : colors.foreground}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text variant="title" color={selected ? colors.primaryStrong : colors.foreground}>
                          {item.title}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {item.subtitle}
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
            </>
          ) : null}

          {step === 1 ? (
            <>
              <View style={styles.head}>
                <Text variant="caption" color={colors.primaryStrong} weight="700">
                  YOUR FIRST ACCOUNT
                </Text>
                <Text variant="display" style={styles.title}>
                  Where do you keep your money?
                </Text>
                <Text variant="body" tone="muted">
                  Adding a starting balance keeps your Safe to spend number accurate from day one.
                </Text>
              </View>

              <View style={styles.kindRow}>
                {ACCOUNT_KINDS.map((kind) => {
                  const selected = accountKind === kind.id;
                  return (
                    <Pressable
                      key={kind.id}
                      accessibilityRole="button"
                      accessibilityLabel={kind.label}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        void selectionHaptic();
                        setAccountKind(kind.id);
                        setAccountName(kind.suggestions[0]);
                      }}
                      style={[
                        styles.kindTile,
                        { backgroundColor: selected ? colors.primarySoft : cardBg },
                      ]}
                    >
                      <Ionicons
                        name={kind.icon}
                        size={20}
                        color={selected ? colors.primaryStrong : colors.mutedForeground}
                      />
                      <Text variant="label" color={selected ? colors.primaryStrong : colors.foreground}>
                        {kind.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.formCard, { backgroundColor: cardBg }]}>
                <View style={styles.fieldGroup}>
                  <Text variant="caption" tone="muted">
                    ACCOUNT NAME
                  </Text>
                  <TextInput
                    value={accountName}
                    onChangeText={setAccountName}
                    placeholder={activeKind.suggestions[0]}
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.input, { color: colors.foreground, backgroundColor: mutedBg }]}
                  />
                  <View style={styles.chipWrap}>
                    {activeKind.suggestions.map((suggestion) => (
                      <Pressable
                        key={suggestion}
                        accessibilityRole="button"
                        onPress={() => {
                          void selectionHaptic();
                          setAccountName(suggestion);
                        }}
                        style={[
                          styles.quickChip,
                          {
                            backgroundColor:
                              accountName.trim() === suggestion ? colors.primarySoft : mutedBg,
                          },
                        ]}
                      >
                        <Text
                          variant="caption"
                          color={accountName.trim() === suggestion ? colors.primaryStrong : colors.foreground}
                        >
                          {suggestion}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" tone="muted">
                    {activeKind.type === 'LIABILITY' ? 'CURRENT AMOUNT OWED (OPTIONAL)' : 'CURRENT BALANCE (OPTIONAL)'}
                  </Text>
                  <TextInput
                    value={openingBalance}
                    onChangeText={(t) => setOpeningBalance(t.replace(/[^0-9.]/g, ''))}
                    placeholder="0"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="decimal-pad"
                    style={[styles.amountInput, { color: colors.foreground, backgroundColor: mutedBg }]}
                  />
                </View>
              </View>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <View style={styles.head}>
                <Text variant="caption" color={colors.primaryStrong} weight="700">
                  MONTHLY LIMIT
                </Text>
                <Text variant="display" style={styles.title}>
                  How much do you plan to spend this month?
                </Text>
                <Text variant="body" tone="muted">
                  Tracks all your everyday spending categories automatically (Groceries, Dining, Rent, Transport, and more).
                </Text>
              </View>

              <View style={styles.kindRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: wantBudget }}
                  onPress={() => {
                    void selectionHaptic();
                    setWantBudget(true);
                  }}
                  style={[styles.kindTile, { backgroundColor: wantBudget ? colors.primarySoft : cardBg }]}
                >
                  <Text variant="label" color={wantBudget ? colors.primaryStrong : colors.foreground}>
                    Set a limit
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: !wantBudget }}
                  onPress={() => {
                    void selectionHaptic();
                    setWantBudget(false);
                  }}
                  style={[styles.kindTile, { backgroundColor: !wantBudget ? colors.primarySoft : cardBg }]}
                >
                  <Text variant="label" color={!wantBudget ? colors.primaryStrong : colors.foreground}>
                    Skip for now
                  </Text>
                </Pressable>
              </View>

              {wantBudget ? (
                <View style={[styles.budgetCard, { backgroundColor: cardBg }]}>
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
                    <Text variant="display" tabular style={{ color: colors.foreground }}>
                      {formatPaise(BigInt(Math.round(budgetAmount * 100)), { currency, locale, decimals: 0 })}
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
                    {BUDGET_PRESETS.map((amt) => {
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
                            { backgroundColor: selected ? colors.primarySolid : mutedBg },
                          ]}
                        >
                          <Text
                            variant="caption"
                            color={selected ? colors.onPrimary : colors.foreground}
                            weight="600"
                            tabular
                          >
                            {formatPaise(BigInt(amt) * 100n, { currency, locale, decimals: 0, compact: true })}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </>
          ) : null}
        </Animated.View>
      </ScrollView>

      {/* Clean sticky footer */}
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
          accessibilityLabel={isLast ? (isInitialSetup ? 'Start using fynd.money' : 'Save') : 'Continue'}
          onPress={handleNext}
          style={({ pressed }) => [
            styles.cta,
            { backgroundColor: colors.primarySolid, opacity: pressed ? 0.88 : 1 },
          ]}
        >
          <Text variant="label" color={colors.onPrimary} weight="700" style={{ fontSize: 16 }}>
            {isLast ? (isInitialSetup ? 'Start using fynd.money' : 'Save') : 'Continue'}
          </Text>
          <Ionicons name={isLast ? 'checkmark' : 'arrow-forward'} size={18} color={colors.onPrimary} />
        </Pressable>
      </View>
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
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    minWidth: 48,
    minHeight: 40,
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
    paddingTop: space.xl,
    paddingBottom: space.xxl,
  },
  container: {
    gap: space.xl,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  head: {
    gap: space.sm,
  },
  title: {
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  stack: {
    gap: space.sm + 2,
  },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md + 2,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    minHeight: 80,
  },
  goalIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  kindTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    minHeight: 50,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
  },
  formCard: {
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.lg,
  },
  fieldGroup: {
    gap: space.xs + 2,
  },
  input: {
    minHeight: 48,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: 16,
  },
  amountInput: {
    minHeight: 56,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: 26,
    fontWeight: '700',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingTop: space.xs,
  },
  chipWrapCenter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.xs + 2,
  },
  quickChip: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 3,
    borderRadius: radius.sm,
    minHeight: 34,
    justifyContent: 'center',
  },
  budgetCard: {
    borderRadius: radius.lg,
    padding: space.xl,
    gap: space.lg,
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
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    minHeight: 54,
    borderRadius: radius.md,
  },
});
