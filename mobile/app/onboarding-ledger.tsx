import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  ChoiceCard,
  IconButton,
  Screen,
  SectionHeader,
  StaggerView,
  StepProgress,
  SubTabScene,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useGetAccounts } from '../src/hooks/useQueries';
import { useAuth } from '../src/context/AuthContext';
import api, { getAccessToken, getApiBaseUrl } from '../src/lib/api';
import { selectionHaptic, successHaptic } from '../src/lib/haptics';
import {
  BANK_SUGGESTIONS,
  buildStarterTemplateCsv,
  INVESTMENT_SUGGESTIONS,
  OnboardingBankDraft,
  OnboardingInvestmentDraft,
  STARTER_TEMPLATES,
  StarterTemplatePack,
  SUGGESTED_LEDGERS,
  SuggestedLedgerItem,
  writeLedgerOnboarded,
} from '../src/features/onboarding/starterData';

const WIZARD_STEPS = [
  { id: 'templates', label: 'Templates', icon: 'layers-outline' as const },
  { id: 'accounts', label: 'Accounts', icon: 'wallet-outline' as const },
  { id: 'ledgers', label: 'Ledgers', icon: 'pricetags-outline' as const },
  { id: 'investments', label: 'Invest', icon: 'trending-up-outline' as const },
  { id: 'import', label: 'Excel', icon: 'document-text-outline' as const },
  { id: 'finish', label: 'Finish', icon: 'checkmark-done-outline' as const },
] as const;

const BANK_TYPE_OPTIONS: { value: OnboardingBankDraft['subType']; label: string }[] = [
  { value: 'savings', label: 'Savings' },
  { value: 'current', label: 'Current' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit-card', label: 'Credit Card' },
];

const INV_TYPE_OPTIONS: { value: OnboardingInvestmentDraft['subType']; label: string }[] = [
  { value: 'mutual-fund', label: 'Mutual Fund' },
  { value: 'stock', label: 'Stock' },
  { value: 'etf', label: 'ETF' },
  { value: 'bond', label: 'Bond / FD' },
  { value: 'gold', label: 'Gold' },
  { value: 'crypto', label: 'Crypto' },
];

type ImportSummary = {
  createdCount: number;
  skippedCount: number;
  errorCount: number;
};

let draftKeySeq = 1;
const nextDraftKey = (prefix: string) => `${prefix}-${draftKeySeq++}`;

export default function LedgerOnboardingScreen() {
  const router = useRouter();
  const { fromSettings } = useLocalSearchParams<{ fromSettings?: string }>();
  const { colors, currency } = useTheme();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { data: existingAccounts = [] } = useGetAccounts();

  const currencySymbol =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';

  const [stepIdx, setStepIdx] = useState(0);
  const [stepDir, setStepDir] = useState<'next' | 'prev' | 'none'>('none');

  const [selectedTemplateId, setSelectedTemplateId] = useState<StarterTemplatePack['id'] | null>(
    'salaried',
  );
  const [banks, setBanks] = useState<OnboardingBankDraft[]>(() =>
    STARTER_TEMPLATES[0].accounts.map((acc) => ({
      ...acc,
      key: nextDraftKey('bank'),
    })),
  );
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>(
    () => STARTER_TEMPLATES[0].ledgerIds,
  );
  const [customLedgers, setCustomLedgers] = useState<SuggestedLedgerItem[]>([]);
  const [customLedgerName, setCustomLedgerName] = useState('');
  const [customLedgerType, setCustomLedgerType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');

  const [wantsInvestments, setWantsInvestments] = useState<boolean>(false);
  const [investments, setInvestments] = useState<OnboardingInvestmentDraft[]>([]);

  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [saving, setSaving] = useState(false);

  const currentStep = WIZARD_STEPS[stepIdx];
  const isLastStep = stepIdx === WIZARD_STEPS.length - 1;

  const existingKeys = useMemo(
    () =>
      new Set(
        existingAccounts.map((acc) => `${acc.name.trim().toLowerCase()}|${acc.type}`),
      ),
    [existingAccounts],
  );

  const allLedgerOptions = useMemo(
    () => [...SUGGESTED_LEDGERS, ...customLedgers],
    [customLedgers],
  );

  const goToStep = (next: number) => {
    const clamped = Math.max(0, Math.min(WIZARD_STEPS.length - 1, next));
    if (clamped === stepIdx) return;
    void selectionHaptic();
    setStepDir(clamped > stepIdx ? 'next' : 'prev');
    setStepIdx(clamped);
  };

  const exitOnboarding = async () => {
    await writeLedgerOnboarded(true);
    if (fromSettings === '1' && router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const applyTemplate = (pack: StarterTemplatePack) => {
    void selectionHaptic();
    setSelectedTemplateId(pack.id);
    setBanks(pack.accounts.map((acc) => ({ ...acc, key: nextDraftKey('bank') })));
    setSelectedLedgerIds([...pack.ledgerIds]);
  };

  const startBlank = () => {
    void selectionHaptic();
    setSelectedTemplateId(null);
    setBanks([]);
    setSelectedLedgerIds([]);
    goToStep(1);
  };

  const addQuickBank = (name: string, subType: OnboardingBankDraft['subType']) => {
    void selectionHaptic();
    setBanks((prev) => {
      if (prev.some((b) => b.name.trim().toLowerCase() === name.toLowerCase())) return prev;
      return [...prev, { key: nextDraftKey('bank'), name, subType, balance: '' }];
    });
  };

  const addBlankBank = () => {
    void selectionHaptic();
    setBanks((prev) => [
      ...prev,
      { key: nextDraftKey('bank'), name: '', subType: 'savings', balance: '' },
    ]);
  };

  const updateBank = (key: string, patch: Partial<OnboardingBankDraft>) => {
    setBanks((prev) => prev.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  };

  const removeBank = (key: string) => {
    void selectionHaptic();
    setBanks((prev) => prev.filter((b) => b.key !== key));
  };

  const toggleLedger = (id: string) => {
    void selectionHaptic();
    setSelectedLedgerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const addCustomLedger = () => {
    const trimmed = customLedgerName.trim();
    if (!trimmed) return;
    const exists = allLedgerOptions.find(
      (item) =>
        item.name.trim().toLowerCase() === trimmed.toLowerCase() &&
        item.type === customLedgerType,
    );
    if (exists) {
      if (!selectedLedgerIds.includes(exists.id)) {
        setSelectedLedgerIds((prev) => [...prev, exists.id]);
      }
      setCustomLedgerName('');
      return;
    }
    const id = nextDraftKey('custom-ledger');
    const created: SuggestedLedgerItem = {
      id,
      name: trimmed,
      type: customLedgerType,
      subType: trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other',
      group: customLedgerType === 'INCOME' ? 'Income' : 'Bills & Life',
    };
    setCustomLedgers((prev) => [...prev, created]);
    setSelectedLedgerIds((prev) => [...prev, id]);
    setCustomLedgerName('');
    void selectionHaptic();
  };

  const addQuickInvestment = (
    name: string,
    subType: OnboardingInvestmentDraft['subType'],
    symbol: string,
  ) => {
    void selectionHaptic();
    setWantsInvestments(true);
    setInvestments((prev) => {
      if (prev.some((inv) => inv.name.trim().toLowerCase() === name.toLowerCase())) return prev;
      return [
        ...prev,
        {
          key: nextDraftKey('inv'),
          name,
          subType,
          symbol,
          units: '',
          pricePerUnit: '',
        },
      ];
    });
  };

  const addBlankInvestment = () => {
    void selectionHaptic();
    setWantsInvestments(true);
    setInvestments((prev) => [
      ...prev,
      {
        key: nextDraftKey('inv'),
        name: '',
        subType: 'mutual-fund',
        symbol: '',
        units: '',
        pricePerUnit: '',
      },
    ]);
  };

  const updateInvestment = (key: string, patch: Partial<OnboardingInvestmentDraft>) => {
    setInvestments((prev) => prev.map((inv) => (inv.key === key ? { ...inv, ...patch } : inv)));
  };

  const removeInvestment = (key: string) => {
    void selectionHaptic();
    setInvestments((prev) => prev.filter((inv) => inv.key !== key));
  };

  const shareCsvTemplate = async (templateId: StarterTemplatePack['id']) => {
    const csv = buildStarterTemplateCsv(templateId);
    const filename = `fintrack-${templateId}-template.csv`;
    const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
    if (!directory) {
      snackbar.show({ message: 'No writable storage available to export CSV', tone: 'expense' });
      return;
    }
    const fileUri = `${directory}${filename}`;
    try {
      await FileSystem.writeAsStringAsync(fileUri, csv, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'text/csv', dialogTitle: filename });
      } else {
        snackbar.show({ message: `Saved template: ${filename}` });
      }
    } catch {
      snackbar.show({ message: 'Could not share CSV template', tone: 'expense' });
    } finally {
      await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    }
  };

  const downloadServerXlsxTemplate = async () => {
    const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
    if (!directory) {
      snackbar.show({ message: 'No writable storage available', tone: 'expense' });
      return;
    }
    const fileUri = `${directory}fintrack-accounts-template.xlsx`;
    try {
      const baseUrl = await getApiBaseUrl();
      const token = await getAccessToken();
      const result = await FileSystem.downloadAsync(
        `${baseUrl.replace(/\/+$/, '')}/import/template.xlsx`,
        fileUri,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      if (result.status >= 400) {
        throw new Error(`HTTP ${result.status}`);
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'FinTrack Accounts Excel Template',
        });
      } else {
        snackbar.show({ message: 'Downloaded fintrack-accounts-template.xlsx' });
      }
    } catch {
      snackbar.show({
        message: 'Could not download .xlsx template — use a CSV starter pack below instead.',
        tone: 'expense',
      });
    } finally {
      await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    }
  };

  const handleImportAccountsFile = async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'text/csv',
        'text/comma-separated-values',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '*/*',
      ],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setImporting(true);
    try {
      const form = new FormData();
      if (Platform.OS === 'web' && (asset as { file?: File }).file) {
        form.append('file', (asset as { file: File }).file);
      } else {
        form.append('file', {
          uri: asset.uri,
          name: asset.name,
          type: asset.mimeType || 'text/csv',
        } as unknown as Blob);
      }
      const res = await api.post<{
        created?: unknown[];
        skipped?: unknown[];
        errors?: unknown[];
      }>('/import/accounts', form);
      const createdCount = res.data.created?.length ?? 0;
      const skippedCount = res.data.skipped?.length ?? 0;
      const errorCount = res.data.errors?.length ?? 0;
      setImportSummary({ createdCount, skippedCount, errorCount });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['categories'] });
      void successHaptic();
      snackbar.show({
        message: `Imported ${createdCount} accounts (${skippedCount} skipped)`,
      });
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ||
        (error as { message?: string })?.message ||
        'Import failed. Make sure the file has Name and Group columns.';
      snackbar.show({ message: msg, tone: 'expense' });
    } finally {
      setImporting(false);
    }
  };

  const validBanks = useMemo(() => banks.filter((b) => b.name.trim().length > 0), [banks]);
  const selectedLedgers = useMemo(
    () => allLedgerOptions.filter((l) => selectedLedgerIds.includes(l.id)),
    [allLedgerOptions, selectedLedgerIds],
  );
  const validInvestments = useMemo(
    () =>
      wantsInvestments ? investments.filter((inv) => inv.name.trim().length > 0) : [],
    [wantsInvestments, investments],
  );

  const handleCreateAll = async () => {
    setSaving(true);
    let createdCount = 0;
    const seen = new Set(existingKeys);

    const createSafe = async (payload: Record<string, unknown>) => {
      const key = `${String(payload.name).trim().toLowerCase()}|${String(payload.type)}`;
      if (seen.has(key)) return;
      try {
        await api.post('/accounts', payload);
        seen.add(key);
        createdCount += 1;
      } catch {
        // Skip duplicate or invalid entries without halting the whole wizard.
      }
    };

    try {
      for (const bank of validBanks) {
        const type = bank.subType === 'credit-card' ? 'LIABILITY' : 'ASSET';
        const rawBal = bank.balance.replace(/,/g, '').trim();
        const balNum = rawBal ? Math.abs(Number(rawBal)) : 0;
        await createSafe({
          name: bank.name.trim(),
          type,
          subType: bank.subType,
          openingBalance: Number.isFinite(balNum) && balNum > 0 ? String(balNum) : undefined,
        });
      }

      for (const ledger of selectedLedgers) {
        await createSafe({
          name: ledger.name,
          type: ledger.type,
          subType: ledger.subType,
        });
      }

      for (const inv of validInvestments) {
        const unitsNum = Number(inv.units.replace(/,/g, '').trim());
        const priceNum = Number(inv.pricePerUnit.replace(/,/g, '').trim());
        const hasUnits = Number.isFinite(unitsNum) && unitsNum > 0;
        const hasPrice = Number.isFinite(priceNum) && priceNum > 0;
        const estValue = hasUnits && hasPrice ? unitsNum * priceNum : hasPrice ? priceNum : 0;
        await createSafe({
          name: inv.name.trim(),
          type: 'ASSET',
          subType: inv.subType,
          symbol: inv.symbol.trim().toUpperCase() || undefined,
          units: hasUnits ? unitsNum : undefined,
          lastMarketPrice: hasPrice ? priceNum : undefined,
          openingBalance: estValue > 0 ? String(estValue) : undefined,
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['categories'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['networth'] }),
        queryClient.invalidateQueries({ queryKey: ['loans'] }),
        queryClient.invalidateQueries({ queryKey: ['cards'] }),
      ]);
      void successHaptic();
      snackbar.show({
        message:
          createdCount > 0
            ? `Workspace ready with ${createdCount} new accounts & ledgers`
            : 'Onboarding complete — ready whenever you add accounts',
      });
      await exitOnboarding();
    } finally {
      setSaving(false);
    }
  };

  const stepHeaderCopy: Record<
    (typeof WIZARD_STEPS)[number]['id'],
    { title: string; eyebrow: string; subtitle: string }
  > = {
    templates: {
      title: 'Pick a starter setup',
      eyebrow: 'Step 1 of 6 · Templates',
      subtitle: 'Start with a curated pack of accounts and ledgers, start blank, or skip for later.',
    },
    accounts: {
      title: 'Bank, cash & cards',
      eyebrow: 'Step 2 of 6 · Balances',
      subtitle: 'Add the accounts you use and today’s balance so your net worth is accurate right away.',
    },
    ledgers: {
      title: 'Suggested ledgers',
      eyebrow: 'Step 3 of 6 · Categories',
      subtitle: 'Choose everyday income and expense ledgers like Salary, Food, Groceries & Rent.',
    },
    investments: {
      title: 'Add investments?',
      eyebrow: 'Step 4 of 6 · Portfolio',
      subtitle: 'Optional: track stocks, mutual funds, bonds or gold now, or skip and add them later.',
    },
    import: {
      title: 'Import Excel or CSV',
      eyebrow: 'Step 5 of 6 · Spreadsheets',
      subtitle: 'Download a starter template or upload your existing list of accounts & balances.',
    },
    finish: {
      title: 'Ready to launch',
      eyebrow: 'Step 6 of 6 · Review',
      subtitle: 'Review your starter accounts and ledgers before saving. Nothing is locked in.',
    },
  };

  const activeCopy = stepHeaderCopy[currentStep.id];

  return (
    <Screen
      title={activeCopy.title}
      eyebrow={activeCopy.eyebrow}
      subtitle={activeCopy.subtitle}
      right={
        <Button
          label="Skip"
          variant="ghost"
          size="sm"
          onPress={() => void exitOnboarding()}
        />
      }
      onSwipeLeft={() => {
        if (stepIdx < WIZARD_STEPS.length - 1) goToStep(stepIdx + 1);
      }}
      onSwipeRight={() => {
        if (stepIdx > 0) goToStep(stepIdx - 1);
      }}
    >
      <StepProgress steps={WIZARD_STEPS} currentIndex={stepIdx} onSelectStep={goToStep} />

      <SubTabScene tabKey={currentStep.id} direction={stepDir} style={{ gap: space.lg }}>
        {currentStep.id === 'templates' ? (
          <View style={{ gap: space.md }}>
            <SectionHeader
              title="Starter packs"
              hint="Tap a pack to pre-fill accounts and suggested ledgers"
            />
            {STARTER_TEMPLATES.map((pack, idx) => (
              <StaggerView key={pack.id} index={idx}>
                <ChoiceCard
                  title={pack.name}
                  subtitle={`${pack.tagline} (${pack.accounts.length} accounts · ${pack.ledgerIds.length} ledgers)`}
                  icon={
                    pack.id === 'salaried'
                      ? 'briefcase-outline'
                      : pack.id === 'freelancer'
                        ? 'laptop-outline'
                        : pack.id === 'household'
                          ? 'home-outline'
                          : 'flash-outline'
                  }
                  tone={colors.primary}
                  selected={selectedTemplateId === pack.id}
                  onPress={() => applyTemplate(pack)}
                />
              </StaggerView>
            ))}

            <View style={styles.inlineActions}>
              <Button
                label="Start blank"
                variant="outline"
                size="sm"
                icon="add-circle-outline"
                onPress={startBlank}
              />
              <Button
                label="Jump to Excel / CSV"
                variant="tonal"
                size="sm"
                icon="document-text-outline"
                onPress={() => goToStep(4)}
              />
            </View>
          </View>
        ) : null}

        {currentStep.id === 'accounts' ? (
          <View style={{ gap: space.md }}>
            <SectionHeader
              title="Quick add common banks & cards"
              hint="Tap any chip to add it below"
            />
            <View style={styles.chipWrap}>
              {BANK_SUGGESTIONS.map((item) => (
                <Chip
                  key={item.label}
                  label={item.label}
                  icon="add"
                  selected={banks.some(
                    (b) => b.name.trim().toLowerCase() === item.label.toLowerCase(),
                  )}
                  onPress={() => addQuickBank(item.label, item.subType)}
                />
              ))}
            </View>

            {banks.length === 0 ? (
              <Card style={{ gap: space.sm }}>
                <Text variant="body" weight="600">
                  No bank or cash accounts added yet
                </Text>
                <Text variant="caption" tone="muted">
                  Tap a quick-add chip above, add one manually, or skip this step and add accounts
                  later.
                </Text>
              </Card>
            ) : (
              banks.map((bank, idx) => (
                <Card key={bank.key} style={{ gap: space.sm }}>
                  <View style={styles.cardHeader}>
                    <Text variant="caption" tone="muted" weight="600">
                      Account {idx + 1}
                    </Text>
                    <IconButton
                      icon="trash-outline"
                      label={`Remove account ${idx + 1}`}
                      variant="ghost"
                      size={36}
                      color={colors.expense}
                      onPress={() => removeBank(bank.key)}
                    />
                  </View>
                  <TextField
                    label="Account name"
                    placeholder="e.g. HDFC Savings"
                    value={bank.name}
                    onChangeText={(name) => updateBank(bank.key, { name })}
                  />
                  <View style={styles.chipWrap}>
                    {BANK_TYPE_OPTIONS.map((opt) => (
                      <Chip
                        key={opt.value}
                        label={opt.label}
                        selected={bank.subType === opt.value}
                        onPress={() => updateBank(bank.key, { subType: opt.value })}
                      />
                    ))}
                  </View>
                  <TextField
                    label={
                      bank.subType === 'credit-card'
                        ? 'Current amount owed (optional)'
                        : 'Current balance (optional)'
                    }
                    placeholder="0"
                    prefix={currencySymbol}
                    keyboardType="decimal-pad"
                    amount
                    value={bank.balance}
                    onChangeText={(balance) => updateBank(bank.key, { balance })}
                  />
                </Card>
              ))
            )}

            <View style={styles.inlineActions}>
              <Button
                label="Add account row"
                variant="tonal"
                size="sm"
                icon="add-outline"
                onPress={addBlankBank}
              />
              <Button
                label="Skip step"
                variant="ghost"
                size="sm"
                onPress={() => goToStep(stepIdx + 1)}
              />
            </View>
          </View>
        ) : null}

        {currentStep.id === 'ledgers' ? (
          <View style={{ gap: space.md }}>
            <View style={styles.inlineActions}>
              <Button
                label="Select common"
                variant="tonal"
                size="sm"
                onPress={() => {
                  void selectionHaptic();
                  setSelectedLedgerIds(STARTER_TEMPLATES[0].ledgerIds);
                }}
              />
              <Button
                label="Select all"
                variant="outline"
                size="sm"
                onPress={() => {
                  void selectionHaptic();
                  setSelectedLedgerIds(allLedgerOptions.map((l) => l.id));
                }}
              />
              <Button
                label="Clear"
                variant="ghost"
                size="sm"
                onPress={() => {
                  void selectionHaptic();
                  setSelectedLedgerIds([]);
                }}
              />
            </View>

            {(['Income', 'Food & Daily', 'Bills & Life'] as const).map((groupName) => {
              const items = allLedgerOptions.filter((l) => l.group === groupName);
              return (
                <Card key={groupName} style={{ gap: space.sm }}>
                  <Text variant="label" weight="600">
                    {groupName}
                  </Text>
                  <View style={styles.chipWrap}>
                    {items.map((item) => (
                      <Chip
                        key={item.id}
                        label={item.name}
                        selected={selectedLedgerIds.includes(item.id)}
                        tone={item.type === 'INCOME' ? colors.income : colors.primary}
                        onPress={() => toggleLedger(item.id)}
                      />
                    ))}
                  </View>
                </Card>
              );
            })}

            <Card style={{ gap: space.sm }}>
              <Text variant="label" weight="600">
                Add custom ledger
              </Text>
              <View style={styles.chipWrap}>
                <Chip
                  label="Expense"
                  selected={customLedgerType === 'EXPENSE'}
                  tone={colors.expense}
                  onPress={() => setCustomLedgerType('EXPENSE')}
                />
                <Chip
                  label="Income"
                  selected={customLedgerType === 'INCOME'}
                  tone={colors.income}
                  onPress={() => setCustomLedgerType('INCOME')}
                />
              </View>
              <TextField
                label="Custom category name"
                placeholder="e.g. Gym, Side Business, Pet Care"
                value={customLedgerName}
                onChangeText={setCustomLedgerName}
              />
              <Button
                label="Add ledger"
                variant="tonal"
                size="sm"
                icon="add-outline"
                disabled={!customLedgerName.trim()}
                onPress={addCustomLedger}
              />
            </Card>
          </View>
        ) : null}

        {currentStep.id === 'investments' ? (
          <View style={{ gap: space.md }}>
            <ChoiceCard
              title="Skip investments for now"
              subtitle="Focus on everyday spending first — you can add investments anytime from Portfolio"
              icon="time-outline"
              tone={colors.mutedForeground}
              selected={!wantsInvestments}
              onPress={() => {
                void selectionHaptic();
                setWantsInvestments(false);
              }}
            />
            <ChoiceCard
              title="Yes, add investments now"
              subtitle="Track mutual funds, stocks, bonds, gold or crypto alongside your net worth"
              icon="trending-up-outline"
              tone={colors.investments}
              selected={wantsInvestments}
              onPress={() => {
                void selectionHaptic();
                setWantsInvestments(true);
                if (investments.length === 0) {
                  addBlankInvestment();
                }
              }}
            />

            {wantsInvestments ? (
              <>
                <SectionHeader
                  title="Quick add holdings"
                  hint="Tap to add a sample holding"
                />
                <View style={styles.chipWrap}>
                  {INVESTMENT_SUGGESTIONS.map((item) => (
                    <Chip
                      key={item.name}
                      label={item.name}
                      icon="add"
                      tone={colors.investments}
                      selected={investments.some(
                        (inv) => inv.name.trim().toLowerCase() === item.name.toLowerCase(),
                      )}
                      onPress={() => addQuickInvestment(item.name, item.subType, item.symbol)}
                    />
                  ))}
                </View>

                {investments.map((inv, idx) => (
                  <Card key={inv.key} style={{ gap: space.sm }}>
                    <View style={styles.cardHeader}>
                      <Text variant="caption" tone="muted" weight="600">
                        Holding {idx + 1}
                      </Text>
                      <IconButton
                        icon="trash-outline"
                        label={`Remove holding ${idx + 1}`}
                        variant="ghost"
                        size={36}
                        color={colors.expense}
                        onPress={() => removeInvestment(inv.key)}
                      />
                    </View>
                    <TextField
                      label="Investment name"
                      placeholder="e.g. Nifty 50 Index Fund"
                      value={inv.name}
                      onChangeText={(name) => updateInvestment(inv.key, { name })}
                    />
                    <View style={styles.chipWrap}>
                      {INV_TYPE_OPTIONS.map((opt) => (
                        <Chip
                          key={opt.value}
                          label={opt.label}
                          tone={colors.investments}
                          selected={inv.subType === opt.value}
                          onPress={() => updateInvestment(inv.key, { subType: opt.value })}
                        />
                      ))}
                    </View>
                    <TextField
                      label="Ticker / Symbol (optional)"
                      placeholder="e.g. RELIANCE.NS or NIFTYBEES"
                      autoCapitalize="characters"
                      value={inv.symbol}
                      onChangeText={(symbol) => updateInvestment(inv.key, { symbol })}
                    />
                    <View style={styles.twoCol}>
                      <TextField
                        containerStyle={{ flex: 1 }}
                        label="Units"
                        placeholder="0"
                        keyboardType="decimal-pad"
                        value={inv.units}
                        onChangeText={(units) => updateInvestment(inv.key, { units })}
                      />
                      <TextField
                        containerStyle={{ flex: 1 }}
                        label="Avg price / value"
                        placeholder="0"
                        prefix={currencySymbol}
                        keyboardType="decimal-pad"
                        value={inv.pricePerUnit}
                        onChangeText={(pricePerUnit) =>
                          updateInvestment(inv.key, { pricePerUnit })
                        }
                      />
                    </View>
                  </Card>
                ))}

                <Button
                  label="Add another holding"
                  variant="tonal"
                  size="sm"
                  icon="add-outline"
                  onPress={addBlankInvestment}
                />
              </>
            ) : null}
          </View>
        ) : null}

        {currentStep.id === 'import' ? (
          <View style={{ gap: space.md }}>
            <Card style={{ gap: space.sm }}>
              <SectionHeader
                title="Upload accounts spreadsheet"
                hint={
                  isLocalMode
                    ? 'On-device mode accepts .csv spreadsheets (Name, Group, Type, Opening balance)'
                    : 'Supports .xlsx, .xls and .csv files with Name, Group, Type, Opening balance'
                }
              />
              <Button
                label={importing ? 'Importing file…' : 'Choose Excel / CSV file'}
                icon="cloud-upload-outline"
                loading={importing}
                fullWidth
                onPress={() => void handleImportAccountsFile()}
              />
              {importSummary ? (
                <View
                  style={[
                    styles.summaryBanner,
                    {
                      backgroundColor: alpha(colors.income, 0.12),
                      borderColor: alpha(colors.income, 0.3),
                    },
                  ]}
                >
                  <Text variant="caption" color={colors.income} weight="600">
                    Imported {importSummary.createdCount} accounts · {importSummary.skippedCount}{' '}
                    skipped · {importSummary.errorCount} errors
                  </Text>
                </View>
              ) : null}
            </Card>

            <Card style={{ gap: space.sm }}>
              <SectionHeader
                title="Download starter templates"
                hint="Open in Excel or Google Sheets, fill balances, and upload above"
              />
              {!isLocalMode ? (
                <Button
                  label="Blank Excel (.xlsx) template"
                  variant="tonal"
                  icon="download-outline"
                  fullWidth
                  onPress={() => void downloadServerXlsxTemplate()}
                />
              ) : null}
              <View style={styles.chipWrap}>
                {STARTER_TEMPLATES.map((pack) => (
                  <Chip
                    key={pack.id}
                    label={`${pack.name} CSV`}
                    icon="download-outline"
                    onPress={() => void shareCsvTemplate(pack.id)}
                  />
                ))}
              </View>
            </Card>
          </View>
        ) : null}

        {currentStep.id === 'finish' ? (
          <View style={{ gap: space.md }}>
            <Card style={{ gap: space.md }}>
              <SectionHeader
                title="Your setup summary"
                hint="Tap any step indicator above to adjust before saving"
              />
              <View style={styles.statGrid}>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="title" weight="700">
                    {validBanks.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Banks & cards
                  </Text>
                </View>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="title" weight="700">
                    {selectedLedgers.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Suggested ledgers
                  </Text>
                </View>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="title" weight="700">
                    {validInvestments.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Investments
                  </Text>
                </View>
              </View>

              {validBanks.length === 0 &&
              selectedLedgers.length === 0 &&
              validInvestments.length === 0 ? (
                <Text variant="caption" tone="muted">
                  No new rows queued here
                  {importSummary && importSummary.createdCount > 0
                    ? ` (${importSummary.createdCount} already imported from your spreadsheet).`
                    : ' — you can launch FinTrack now and add accounts whenever ready.'}
                </Text>
              ) : (
                <Text variant="caption" tone="muted">
                  Duplicate names already in your ledger will be skipped automatically.
                </Text>
              )}
            </Card>
          </View>
        ) : null}
      </SubTabScene>

      <View style={styles.footerNav}>
        <Button
          label={stepIdx === 0 ? 'Skip & do later' : 'Back'}
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => {
            if (stepIdx === 0) void exitOnboarding();
            else goToStep(stepIdx - 1);
          }}
        />
        <Button
          label={
            saving
              ? 'Creating ledger…'
              : isLastStep
                ? 'Create & launch'
                : currentStep.id === 'investments' && !wantsInvestments
                  ? 'Skip & continue'
                  : 'Next step'
          }
          loading={saving}
          style={{ flex: 1.4 }}
          iconRight={isLastStep ? 'checkmark-circle-outline' : 'arrow-forward'}
          onPress={() => {
            if (isLastStep) void handleCreateAll();
            else goToStep(stepIdx + 1);
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  inlineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    alignItems: 'center',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  twoCol: {
    flexDirection: 'row',
    gap: space.sm,
  },
  summaryBanner: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  statGrid: {
    flexDirection: 'row',
    gap: space.sm,
  },
  statBox: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: space.md,
    alignItems: 'center',
    gap: 2,
  },
  footerNav: {
    flexDirection: 'row',
    gap: space.sm,
    paddingTop: space.sm,
  },
});
