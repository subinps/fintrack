import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  ChipRow,
  ChoiceCard,
  IconButton,
  ListItem,
  MultiSelectField,
  Screen,
  SectionHeader,
  SelectField,
  Sheet,
  StaggerView,
  StepProgress,
  SubTabScene,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useGetAccounts } from '../src/hooks/useQueries';
import { useAuth } from '../src/context/AuthContext';
import api, { getAccessToken, getApiBaseUrl } from '../src/lib/api';
import { selectionHaptic, successHaptic } from '../src/lib/haptics';
import { formatPaise, majorToMinor } from '../src/lib/money';
import {
  BANK_SUGGESTIONS,
  buildStarterTemplateCsv,
  INVESTMENT_SUGGESTIONS,
  LEDGER_GROUP_OPTIONS,
  LedgerCategoryType,
  OnboardingBankDraft,
  OnboardingInvestmentDraft,
  STARTER_TEMPLATES,
  StarterTemplatePack,
  SUBTYPES_BY_LEDGER_GROUP,
  SUGGESTED_LEDGERS,
  SuggestedLedgerItem,
  writeLedgerOnboarded,
} from '../src/features/onboarding/starterData';

const GUIDED_STEPS = [
  { id: 'templates', label: 'Start', icon: 'compass-outline' as const },
  { id: 'accounts', label: 'Accounts', icon: 'wallet-outline' as const },
  { id: 'ledgers', label: 'Categories', icon: 'pricetags-outline' as const },
  { id: 'investments', label: 'Invest', icon: 'trending-up-outline' as const },
  { id: 'finish', label: 'Done', icon: 'checkmark-done-outline' as const },
] as const;

const IMPORT_STEPS = [
  { id: 'templates', label: 'Start', icon: 'compass-outline' as const },
  { id: 'import', label: 'Import Sheet', icon: 'document-text-outline' as const },
] as const;

type SetupMode = 'guided' | 'import';
type WizardStepId =
  | (typeof GUIDED_STEPS)[number]['id']
  | (typeof IMPORT_STEPS)[number]['id'];

const BANK_TYPE_LABELS: Record<OnboardingBankDraft['subType'], string> = {
  savings: 'Savings Bank',
  current: 'Current Account',
  wallet: 'Digital Wallet',
  cash: 'Cash in Hand',
  'credit-card': 'Credit Card',
};

const BANK_TYPE_ICONS: Record<OnboardingBankDraft['subType'], keyof typeof Ionicons.glyphMap> = {
  savings: 'business-outline',
  current: 'briefcase-outline',
  wallet: 'phone-portrait-outline',
  cash: 'cash-outline',
  'credit-card': 'card-outline',
};

const INV_TYPE_LABELS: Record<OnboardingInvestmentDraft['subType'], string> = {
  'mutual-fund': 'Mutual Fund',
  stock: 'Stock / Equity',
  etf: 'ETF',
  bond: 'Bond / FD',
  gold: 'Gold / SGB',
  crypto: 'Crypto',
  'other-investment': 'Other Investment',
};

type LedgerFilterGroup = 'ALL' | 'Income' | 'Food & Daily' | 'Bills & Life' | 'Custom';

const LEDGER_FILTER_OPTIONS: SelectOption<LedgerFilterGroup>[] = [
  { value: 'ALL', label: 'All groups', icon: 'apps-outline', subtitle: 'Show every suggested & custom ledger' },
  { value: 'Income', label: 'Income', icon: 'trending-up-outline', subtitle: 'Salary, freelance, interest & dividends' },
  { value: 'Food & Daily', label: 'Food & Daily', icon: 'cafe-outline', subtitle: 'Dining, groceries, transport & shopping' },
  { value: 'Bills & Life', label: 'Bills & Life', icon: 'receipt-outline', subtitle: 'Rent, utilities, health, insurance & education' },
  { value: 'Custom', label: 'Custom ledgers', icon: 'create-outline', subtitle: 'Ledgers you added manually' },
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
  const { colors, currency, locale, dark, screenWidth, density } = useTheme();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { data: existingAccounts = [] } = useGetAccounts();

  const compact = screenWidth < 360 || density === 'compact';
  const currencySymbol =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';

  const [setupMode, setSetupMode] = useState<SetupMode>('guided');
  const [stepIdx, setStepIdx] = useState(0);
  const [stepDir, setStepDir] = useState<'next' | 'prev' | 'none'>('none');

  const [selectedTemplateId, setSelectedTemplateId] = useState<StarterTemplatePack['id'] | 'blank'>(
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
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilterGroup>('ALL');

  // Account editor bottom Sheet state
  const [bankSheetOpen, setBankSheetOpen] = useState(false);
  const [editingBankKey, setEditingBankKey] = useState<string | null>(null);
  const [bankNameDraft, setBankNameDraft] = useState('');
  const [bankTypeDraft, setBankTypeDraft] = useState<OnboardingBankDraft['subType']>('savings');
  const [bankBalanceDraft, setBankBalanceDraft] = useState('');

  // Custom ledger bottom Sheet state (dropdown-driven, supports all 5 accounting groups)
  const [ledgerSheetOpen, setLedgerSheetOpen] = useState(false);
  const [customLedgerGroup, setCustomLedgerGroup] = useState<LedgerCategoryType>('EXPENSE');
  const [customLedgerSubType, setCustomLedgerSubType] = useState<string>('food');
  const [customLedgerName, setCustomLedgerName] = useState('');
  const [customLedgerOpeningBal, setCustomLedgerOpeningBal] = useState('');

  // Investments state & Sheet editor
  const [wantsInvestments, setWantsInvestments] = useState<boolean>(false);
  const [investments, setInvestments] = useState<OnboardingInvestmentDraft[]>([]);
  const [invSheetOpen, setInvSheetOpen] = useState(false);
  const [editingInvKey, setEditingInvKey] = useState<string | null>(null);
  const [invNameDraft, setInvNameDraft] = useState('');
  const [invTypeDraft, setInvTypeDraft] =
    useState<OnboardingInvestmentDraft['subType']>('mutual-fund');
  const [invSymbolDraft, setInvSymbolDraft] = useState('');
  const [invUnitsDraft, setInvUnitsDraft] = useState('');
  const [invAmountDraft, setInvAmountDraft] = useState('');

  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [saving, setSaving] = useState(false);

  const activeSteps = setupMode === 'import' ? IMPORT_STEPS : GUIDED_STEPS;
  const safeStepIdx = Math.min(stepIdx, activeSteps.length - 1);
  const currentStep = activeSteps[safeStepIdx];
  const isLastStep = safeStepIdx === activeSteps.length - 1;

  const existingKeys = useMemo(
    () =>
      new Set(
        existingAccounts.map((acc) => `${acc.name.trim().toLowerCase()}|${acc.type}`),
      ),
    [existingAccounts],
  );

  const bankTypeOptions: SelectOption<OnboardingBankDraft['subType']>[] = useMemo(
    () => [
      { value: 'savings', label: 'Savings Bank', subtitle: 'Regular salary or personal bank account', icon: 'business-outline', tone: colors.assets },
      { value: 'current', label: 'Current Account', subtitle: 'Business or freelance checking account', icon: 'briefcase-outline', tone: colors.primary },
      { value: 'wallet', label: 'Digital Wallet', subtitle: 'UPI lite, Paytm, PhonePe or spending pot', icon: 'phone-portrait-outline', tone: colors.investments },
      { value: 'cash', label: 'Cash in Hand', subtitle: 'Physical cash wallet or petty cash', icon: 'cash-outline', tone: colors.income },
      { value: 'credit-card', label: 'Credit Card', subtitle: 'Revolving credit limit billed monthly', icon: 'card-outline', tone: colors.liabilities },
    ],
    [colors],
  );

  const invTypeOptions: SelectOption<OnboardingInvestmentDraft['subType']>[] = useMemo(
    () => [
      { value: 'mutual-fund', label: 'Mutual Fund', subtitle: 'Index, flexi-cap or SIP funds', icon: 'pie-chart-outline', tone: colors.investments },
      { value: 'stock', label: 'Stock / Equity', subtitle: 'Listed shares (NSE/BSE/US)', icon: 'trending-up-outline', tone: colors.income },
      { value: 'etf', label: 'ETF', subtitle: 'Exchange-traded index or gold ETFs', icon: 'bar-chart-outline', tone: colors.primary },
      { value: 'bond', label: 'Bond / FD', subtitle: 'Fixed deposits, PPF or debt bonds', icon: 'shield-checkmark-outline', tone: colors.savings },
      { value: 'gold', label: 'Gold / SGB', subtitle: 'Digital gold or Sovereign Gold Bonds', icon: 'diamond-outline', tone: colors.warning },
      { value: 'crypto', label: 'Crypto', subtitle: 'Bitcoin, Ethereum or tokens', icon: 'logo-bitcoin', tone: colors.equity },
      { value: 'other-investment', label: 'Other Investment', subtitle: 'REITs, startups or unlisted holdings', icon: 'layers-outline', tone: colors.mutedForeground },
    ],
    [colors],
  );

  const ledgerGroupTone = (type: LedgerCategoryType) => {
    switch (type) {
      case 'INCOME':
        return colors.income;
      case 'EXPENSE':
        return colors.expense;
      case 'ASSET':
        return colors.assets;
      case 'LIABILITY':
        return colors.liabilities;
      case 'EQUITY':
        return colors.equity;
    }
  };

  const ledgerGroupIcon = (type: LedgerCategoryType): keyof typeof Ionicons.glyphMap => {
    switch (type) {
      case 'INCOME':
        return 'arrow-down-circle-outline';
      case 'EXPENSE':
        return 'arrow-up-circle-outline';
      case 'ASSET':
        return 'wallet-outline';
      case 'LIABILITY':
        return 'card-outline';
      case 'EQUITY':
        return 'scale-outline';
    }
  };

  const ledgerGroupSelectOptions: SelectOption<LedgerCategoryType>[] = useMemo(
    () =>
      LEDGER_GROUP_OPTIONS.map((g) => ({
        value: g.value,
        label: g.label,
        subtitle: g.hint,
        icon: ledgerGroupIcon(g.value),
        tone: ledgerGroupTone(g.value),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors],
  );

  const ledgerSubTypeSelectOptions: SelectOption<string>[] = useMemo(
    () =>
      (SUBTYPES_BY_LEDGER_GROUP[customLedgerGroup] ?? []).map((item) => ({
        value: item.value,
        label: item.label,
        tone: ledgerGroupTone(customLedgerGroup),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customLedgerGroup, colors],
  );

  const allLedgerOptions = useMemo(
    () => [...customLedgers, ...SUGGESTED_LEDGERS],
    [customLedgers],
  );

  const ledgerMultiSelectOptions: SelectOption<string>[] = useMemo(
    () =>
      allLedgerOptions.map((item) => ({
        value: item.id,
        label: item.name,
        subtitle: `${item.type.charAt(0) + item.type.slice(1).toLowerCase()} · ${item.group}`,
        icon: ledgerGroupIcon(item.type),
        tone: ledgerGroupTone(item.type),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allLedgerOptions, colors],
  );

  const visibleLedgers = useMemo(() => {
    if (ledgerFilter === 'ALL') return allLedgerOptions;
    return allLedgerOptions.filter((l) => l.group === ledgerFilter);
  }, [allLedgerOptions, ledgerFilter]);

  const goToStep = (next: number) => {
    const clamped = Math.max(0, Math.min(activeSteps.length - 1, next));
    if (clamped === safeStepIdx) return;
    void selectionHaptic();
    setStepDir(clamped > safeStepIdx ? 'next' : 'prev');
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
    setSetupMode('guided');
    setSelectedTemplateId(pack.id);
    setBanks(pack.accounts.map((acc) => ({ ...acc, key: nextDraftKey('bank') })));
    setSelectedLedgerIds([...pack.ledgerIds]);
  };

  const selectBlankSlate = () => {
    void selectionHaptic();
    setSetupMode('guided');
    setSelectedTemplateId('blank');
    setBanks([]);
    setSelectedLedgerIds([]);
  };

  const enterImportFlow = () => {
    void selectionHaptic();
    setSetupMode('import');
    setStepDir('next');
    setStepIdx(1);
  };

  // --- Accounts Sheet CRUD ---
  const openAddBankSheet = () => {
    void selectionHaptic();
    setEditingBankKey(null);
    setBankNameDraft('');
    setBankTypeDraft('savings');
    setBankBalanceDraft('');
    setBankSheetOpen(true);
  };

  const openEditBankSheet = (bank: OnboardingBankDraft) => {
    void selectionHaptic();
    setEditingBankKey(bank.key);
    setBankNameDraft(bank.name);
    setBankTypeDraft(bank.subType);
    setBankBalanceDraft(bank.balance);
    setBankSheetOpen(true);
  };

  const saveBankSheet = () => {
    const trimmed = bankNameDraft.trim();
    if (!trimmed) {
      snackbar.show({ message: 'Enter an account name first', tone: 'expense' });
      return;
    }
    const cleanBalance = bankBalanceDraft.replace(/,/g, '').trim();
    if (editingBankKey) {
      setBanks((prev) =>
        prev.map((b) =>
          b.key === editingBankKey
            ? { ...b, name: trimmed, subType: bankTypeDraft, balance: cleanBalance }
            : b,
        ),
      );
    } else {
      setBanks((prev) => [
        ...prev,
        {
          key: nextDraftKey('bank'),
          name: trimmed,
          subType: bankTypeDraft,
          balance: cleanBalance,
        },
      ]);
    }
    void successHaptic();
    setBankSheetOpen(false);
  };

  const addQuickBank = (name: string, subType: OnboardingBankDraft['subType']) => {
    void selectionHaptic();
    const existing = banks.find((b) => b.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      openEditBankSheet(existing);
      return;
    }
    const newEntry: OnboardingBankDraft = {
      key: nextDraftKey('bank'),
      name,
      subType,
      balance: '',
    };
    setBanks((prev) => [...prev, newEntry]);
    openEditBankSheet(newEntry);
  };

  const removeBank = (key: string) => {
    void selectionHaptic();
    setBanks((prev) => prev.filter((b) => b.key !== key));
  };

  // --- Suggested & Custom Ledgers ---
  const toggleLedger = (id: string) => {
    void selectionHaptic();
    setSelectedLedgerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const openCustomLedgerSheet = () => {
    void selectionHaptic();
    setCustomLedgerGroup('EXPENSE');
    setCustomLedgerSubType('food');
    setCustomLedgerName('');
    setCustomLedgerOpeningBal('');
    setLedgerSheetOpen(true);
  };

  const handleGroupChange = (nextGroup: LedgerCategoryType) => {
    setCustomLedgerGroup(nextGroup);
    const firstSub = SUBTYPES_BY_LEDGER_GROUP[nextGroup]?.[0]?.value ?? '';
    setCustomLedgerSubType(firstSub);
  };

  const saveCustomLedgerSheet = () => {
    const subLabel =
      SUBTYPES_BY_LEDGER_GROUP[customLedgerGroup]?.find((s) => s.value === customLedgerSubType)
        ?.label ?? '';
    const trimmed = customLedgerName.trim() || subLabel;
    if (!trimmed) {
      snackbar.show({ message: 'Enter a ledger name', tone: 'expense' });
      return;
    }
    const existing = allLedgerOptions.find(
      (item) =>
        item.name.trim().toLowerCase() === trimmed.toLowerCase() &&
        item.type === customLedgerGroup,
    );
    if (existing) {
      if (!selectedLedgerIds.includes(existing.id)) {
        setSelectedLedgerIds((prev) => [...prev, existing.id]);
      }
      setLedgerSheetOpen(false);
      return;
    }
    const id = nextDraftKey('custom-ledger');
    const cleanOpening = customLedgerOpeningBal.replace(/,/g, '').trim();
    const created: SuggestedLedgerItem = {
      id,
      name: trimmed,
      type: customLedgerGroup,
      subType:
        customLedgerSubType ||
        trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
        'other',
      group: 'Custom',
      openingBalance: cleanOpening || undefined,
    };
    setCustomLedgers((prev) => [created, ...prev]);
    setSelectedLedgerIds((prev) => [...prev, id]);
    void successHaptic();
    setLedgerSheetOpen(false);
  };

  // --- Investments Sheet CRUD ---
  const openAddInvSheet = () => {
    void selectionHaptic();
    setWantsInvestments(true);
    setEditingInvKey(null);
    setInvNameDraft('');
    setInvTypeDraft('mutual-fund');
    setInvSymbolDraft('');
    setInvUnitsDraft('');
    setInvAmountDraft('');
    setInvSheetOpen(true);
  };

  const openEditInvSheet = (inv: OnboardingInvestmentDraft) => {
    void selectionHaptic();
    setEditingInvKey(inv.key);
    setInvNameDraft(inv.name);
    setInvTypeDraft(inv.subType);
    setInvSymbolDraft(inv.symbol);
    setInvUnitsDraft(inv.units);
    setInvAmountDraft(inv.amount);
    setInvSheetOpen(true);
  };

  const saveInvSheet = () => {
    const trimmed = invNameDraft.trim();
    if (!trimmed) {
      snackbar.show({ message: 'Enter a holding or fund name', tone: 'expense' });
      return;
    }
    const patch: Omit<OnboardingInvestmentDraft, 'key'> = {
      name: trimmed,
      subType: invTypeDraft,
      symbol: invSymbolDraft.trim().toUpperCase(),
      units: invUnitsDraft.replace(/,/g, '').trim(),
      amount: invAmountDraft.replace(/,/g, '').trim(),
    };
    if (editingInvKey) {
      setInvestments((prev) =>
        prev.map((item) => (item.key === editingInvKey ? { ...item, ...patch } : item)),
      );
    } else {
      setInvestments((prev) => [...prev, { key: nextDraftKey('inv'), ...patch }]);
    }
    void successHaptic();
    setInvSheetOpen(false);
  };

  const addQuickInvestment = (
    name: string,
    subType: OnboardingInvestmentDraft['subType'],
    symbol: string,
  ) => {
    void selectionHaptic();
    setWantsInvestments(true);
    const existing = investments.find((inv) => inv.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      openEditInvSheet(existing);
      return;
    }
    const item: OnboardingInvestmentDraft = {
      key: nextDraftKey('inv'),
      name,
      subType,
      symbol,
      units: '',
      amount: '',
    };
    setInvestments((prev) => [...prev, item]);
    openEditInvSheet(item);
  };

  const removeInvestment = (key: string) => {
    void selectionHaptic();
    setInvestments((prev) => prev.filter((inv) => inv.key !== key));
  };

  // --- Excel / CSV Import & Templates ---
  const shareCsvTemplate = async (templateId: StarterTemplatePack['id']) => {
    const csv = buildStarterTemplateCsv(templateId);
    const filename = `fynd-${templateId}-template.csv`;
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
    const fileUri = `${directory}fynd-accounts-template.xlsx`;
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
          dialogTitle: 'fynd.money Accounts Excel Template',
        });
      } else {
        snackbar.show({ message: 'Downloaded fynd-accounts-template.xlsx' });
      }
    } catch {
      snackbar.show({
        message: 'Could not download .xlsx template - use a CSV starter pack below instead.',
        tone: 'expense',
      });
    } finally {
      await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    }
  };

  const handleImportAccountsFile = async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: isLocalMode
        ? ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*']
        : [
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

  const liquidEstimate = useMemo(
    () =>
      validBanks.reduce((sum, b) => {
        const v = Number.parseFloat(b.balance.replace(/,/g, ''));
        if (!Number.isFinite(v) || v === 0) return sum;
        return b.subType === 'credit-card' ? sum - Math.abs(v) : sum + Math.abs(v);
      }, 0),
    [validBanks],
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
        const rawOpening = ledger.openingBalance?.replace(/,/g, '').trim();
        const openingNum = rawOpening ? Math.abs(Number(rawOpening)) : 0;
        await createSafe({
          name: ledger.name,
          type: ledger.type,
          subType: ledger.subType,
          openingBalance:
            Number.isFinite(openingNum) && openingNum > 0 ? String(openingNum) : undefined,
        });
      }

      for (const inv of validInvestments) {
        const unitsNum = Number(inv.units.replace(/,/g, '').trim());
        const amtNum = Number(inv.amount.replace(/,/g, '').trim());
        const hasUnits = Number.isFinite(unitsNum) && unitsNum > 0;
        const hasAmt = Number.isFinite(amtNum) && amtNum > 0;
        await createSafe({
          name: inv.name.trim(),
          type: 'ASSET',
          subType: inv.subType,
          symbol: inv.symbol.trim().toUpperCase() || undefined,
          units: hasUnits ? unitsNum : undefined,
          openingBalance: hasAmt ? String(amtNum) : undefined,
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
            : 'Onboarding complete - ready whenever you add accounts',
      });
      await exitOnboarding();
    } finally {
      setSaving(false);
    }
  };

  const stepHeaderCopy: Record<
    WizardStepId,
    { title: string; eyebrow: string; subtitle: string }
  > = {
    templates: {
      title: 'How would you like to start?',
      eyebrow: `Step 1 of ${activeSteps.length} · Setup Path`,
      subtitle: isLocalMode
        ? 'Go step-by-step with a preset or blank slate, or import directly from CSV.'
        : 'Go step-by-step with a preset or blank slate, or import directly from Excel / CSV.',
    },
    accounts: {
      title: 'Bank, cash & cards',
      eyebrow: `Step 2 of ${activeSteps.length} · Balances`,
      subtitle: 'Tap any row to set its current balance or change account type using the dropdown.',
    },
    ledgers: {
      title: 'Suggested categories',
      eyebrow: `Step 3 of ${activeSteps.length} · Categories`,
      subtitle: 'Pick everyday categories or create custom expense, income, asset, and liability categories.',
    },
    investments: {
      title: 'Add investments?',
      eyebrow: `Step 4 of ${activeSteps.length} · Portfolio`,
      subtitle: 'Track mutual funds, stocks, bonds or gold now, or skip and add them later.',
    },
    import: {
      title: isLocalMode ? 'Import CSV' : 'Import Excel or CSV',
      eyebrow: `Step 2 of ${activeSteps.length} · Spreadsheet`,
      subtitle: isLocalMode
        ? 'Download a sample CSV sheet, fill balances, and upload.'
        : 'Download a blank Excel workbook or sample CSV sheet, fill balances, and upload.',
    },
    finish: {
      title: 'Review & launch',
      eyebrow: `Step 5 of ${activeSteps.length} · Summary`,
      subtitle: 'Confirm your starter accounts and ledgers below. You can change everything later.',
    },
  };

  const activeCopy = stepHeaderCopy[currentStep.id];

  return (
    <Screen
      title={activeCopy.title}
      eyebrow={activeCopy.eyebrow}
      subtitle={activeCopy.subtitle}
      onBack={safeStepIdx > 0 ? () => goToStep(safeStepIdx - 1) : undefined}
      backLabel={safeStepIdx > 0 ? 'Previous setup step' : undefined}
      right={
        <Button
          label="Skip"
          variant="ghost"
          size="sm"
          onPress={() => void exitOnboarding()}
        />
      }
      onSwipeLeft={() => {
        if (safeStepIdx < activeSteps.length - 1) goToStep(safeStepIdx + 1);
      }}
      onSwipeRight={() => {
        if (safeStepIdx > 0) goToStep(safeStepIdx - 1);
      }}
    >
      <View style={styles.progressBlock}>
        <StepProgress steps={activeSteps} currentIndex={safeStepIdx} onSelectStep={goToStep} />
      </View>

      <SubTabScene tabKey={currentStep.id} direction={stepDir} style={styles.sceneBody}>
        {currentStep.id === 'templates' ? (
          <View style={styles.sectionStack}>
            <View style={styles.sectionHeaderBlock}>
              <SectionHeader
                title="Choose setup method"
                hint="Step-by-step guided setup or spreadsheet upload"
                icon="compass-outline"
                iconTone={colors.primary}
              />
              <View style={styles.cardStack}>
                <ChoiceCard
                  title="Set up step-by-step"
                  subtitle="Choose a starter preset or start blank, then customize banks, ledgers & holdings."
                  badge="Recommended"
                  icon="layers-outline"
                  tone={colors.primary}
                  selected={setupMode === 'guided'}
                  onPress={() => {
                    void selectionHaptic();
                    setSetupMode('guided');
                  }}
                />
                <ChoiceCard
                  title={isLocalMode ? 'Import from CSV' : 'Import from Excel or CSV'}
                  subtitle={
                    isLocalMode
                      ? 'Skip manual entry - upload an existing CSV sheet or download a sample sheet.'
                      : 'Skip manual entry - upload an existing spreadsheet or download a sample sheet.'
                  }
                  badge="Fastest"
                  icon="document-text-outline"
                  tone={colors.investments}
                  selected={setupMode === 'import'}
                  onPress={enterImportFlow}
                />
              </View>
            </View>

            {setupMode === 'guided' ? (
              <View style={styles.sectionHeaderBlock}>
                <SectionHeader
                  title="Pre-fill with a starter preset"
                  hint="Shows what accounts & categories will be pre-selected"
                  icon="sparkles-outline"
                  iconTone={colors.primary}
                />
                <View style={styles.cardStack}>
                  {STARTER_TEMPLATES.map((pack, idx) => (
                    <StaggerView key={pack.id} index={idx}>
                      <ChoiceCard
                        title={pack.name}
                        subtitle={`${pack.accounts.map((a) => a.name).join(', ')} · +${pack.ledgerIds.length} categories`}
                        badge={`${pack.accounts.length} accts`}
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
                  <ChoiceCard
                    title="Blank slate"
                    subtitle="Start empty with zero pre-filled accounts or categories and add only what you want."
                    icon="add-circle-outline"
                    tone={colors.mutedForeground}
                    selected={selectedTemplateId === 'blank'}
                    onPress={selectBlankSlate}
                  />
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {currentStep.id === 'accounts' ? (
          <View style={styles.sectionStack}>
            <View style={styles.sectionHeaderBlock}>
              <SectionHeader
                title="Quick add"
                hint="Tap to add & set balance"
                icon="flash-outline"
                iconTone={colors.assets}
              />
              <ChipRow contentContainerStyle={{ gap: space.xs }}>
                {BANK_SUGGESTIONS.map((item) => {
                  const exists = banks.some(
                    (b) => b.name.trim().toLowerCase() === item.label.toLowerCase(),
                  );
                  return (
                    <Chip
                      key={item.label}
                      label={item.label}
                      icon={exists ? 'checkmark-circle' : 'add'}
                      compact
                      selected={exists}
                      onPress={() => addQuickBank(item.label, item.subType)}
                    />
                  );
                })}
              </ChipRow>
            </View>

            <View style={styles.sectionHeaderBlock}>
              <SectionHeader
                title={`Your accounts (${validBanks.length})`}
                hint={
                  liquidEstimate !== 0
                    ? `Net opening balance: ${currencySymbol}${Math.round(liquidEstimate).toLocaleString('en-IN')}`
                    : 'Tap any account row to edit type or balance'
                }
                icon="wallet-outline"
                iconTone={colors.primary}
              />

              {banks.length === 0 ? (
                <Card style={{ gap: space.sm }}>
                  <Text variant="label" weight="600">
                    No accounts added yet
                  </Text>
                  <Text variant="caption" tone="muted">
                    Use quick add above or tap "+ Add account" below. You can also skip this step
                    and add accounts later.
                  </Text>
                </Card>
              ) : (
                <Card padding={0}>
                  {banks.map((bank, idx) => {
                    const bal = bank.balance.trim();
                    const parsedBal = bal ? Number.parseFloat(bal.replace(/,/g, '')) : 0;
                    const balanceDisplay =
                      Number.isFinite(parsedBal) && parsedBal > 0
                        ? formatPaise(
                            bank.subType === 'credit-card'
                              ? -majorToMinor(String(Math.abs(parsedBal)), currency)
                              : majorToMinor(String(Math.abs(parsedBal)), currency),
                            { currency, locale, decimals: 0 },
                          )
                        : 'Set balance';
                    const tone =
                      bank.subType === 'credit-card'
                        ? colors.liabilities
                        : bank.subType === 'cash'
                          ? colors.income
                          : colors.assets;
                    return (
                      <ListItem
                        key={bank.key}
                        title={bank.name || 'Untitled account'}
                        subtitle={BANK_TYPE_LABELS[bank.subType]}
                        icon={BANK_TYPE_ICONS[bank.subType]}
                        iconTone={tone}
                        divider={idx < banks.length - 1}
                        onPress={() => openEditBankSheet(bank)}
                        trailing={
                          <View style={styles.rowTrailing}>
                            <Text
                              variant="label"
                              color={
                                Number.isFinite(parsedBal) && parsedBal > 0
                                  ? colors.foreground
                                  : colors.primaryStrong
                              }
                            >
                              {balanceDisplay}
                            </Text>
                            <IconButton
                              icon="trash-outline"
                              label={`Remove ${bank.name || 'account'}`}
                              variant="ghost"
                              size={32}
                              color={colors.expense}
                              onPress={() => removeBank(bank.key)}
                            />
                          </View>
                        }
                      />
                    );
                  })}
                </Card>
              )}

              <Button
                label="Add account"
                variant="tonal"
                icon="add-circle-outline"
                fullWidth
                onPress={openAddBankSheet}
              />
            </View>
          </View>
        ) : null}

        {currentStep.id === 'ledgers' ? (
          <View style={styles.sectionStack}>
            <Card padding={space.md} style={{ gap: space.md }}>
              <View style={styles.summaryRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="label" weight="700">
                    {selectedLedgers.length} ledgers selected
                  </Text>
                  <Text variant="caption" tone="muted">
                    Use the dropdown picker or tap any row below to toggle
                  </Text>
                </View>
                <Button
                  label="New custom"
                  variant="tonal"
                  size="sm"
                  icon="add"
                  onPress={openCustomLedgerSheet}
                />
              </View>

              <MultiSelectField<string>
                label="Quick multi-select dropdown"
                values={selectedLedgerIds}
                options={ledgerMultiSelectOptions}
                onChange={(next) => setSelectedLedgerIds(next)}
                placeholder="Choose ledgers from dropdown…"
                icon="list-outline"
                sheetTitle="Select ledgers"
                sheetDescription="Search and check Expense, Income, Asset, Liability, or Equity ledgers."
              />

              <View style={styles.twoCol}>
                <SelectField<LedgerFilterGroup>
                  containerStyle={{ flex: 1.3 }}
                  label="Filter by group"
                  value={ledgerFilter}
                  options={LEDGER_FILTER_OPTIONS}
                  onChange={setLedgerFilter}
                  sheetTitle="Filter ledger group"
                />
                <View style={styles.presetCol}>
                  <Text variant="caption" tone="muted">
                    Presets
                  </Text>
                  <View style={styles.inlineActions}>
                    <Button
                      label="Common"
                      variant="outline"
                      size="sm"
                      style={{ flex: 1 }}
                      onPress={() => {
                        void selectionHaptic();
                        setSelectedLedgerIds(STARTER_TEMPLATES[0].ledgerIds);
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
                </View>
              </View>
            </Card>

            <Card padding={0}>
              {visibleLedgers.length === 0 ? (
                <View style={styles.emptyCardBody}>
                  <Text variant="body" weight="600">
                    No custom ledgers yet
                  </Text>
                  <Text variant="caption" tone="muted">
                    Tap "New custom" above to create Expense, Income, Asset, Liability, or Equity
                    ledgers using dropdowns.
                  </Text>
                </View>
              ) : (
                visibleLedgers.map((item, idx) => {
                  const selected = selectedLedgerIds.includes(item.id);
                  const tone = ledgerGroupTone(item.type);
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${item.name}, ${item.type}`}
                      onPress={() => toggleLedger(item.id)}
                      android_ripple={{ color: alpha(colors.primary, 0.12) }}
                      style={({ pressed }) => [
                        styles.checkRow,
                        {
                          paddingHorizontal: compact ? space.md : space.lg,
                          paddingVertical: compact ? space.sm + 2 : space.md,
                          backgroundColor: selected ? alpha(tone, dark ? 0.1 : 0.06) : 'transparent',
                          opacity: pressed ? 0.85 : 1,
                        },
                        idx < visibleLedgers.length - 1
                          ? {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: alpha(colors.foreground, 0.08),
                            }
                          : null,
                      ]}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: selected ? tone : 'transparent',
                            borderColor: selected ? tone : colors.borderStrong,
                          },
                        ]}
                      >
                        {selected ? (
                          <Ionicons name="checkmark" size={14} color={colors.onPrimary} />
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.miniIcon,
                          { backgroundColor: alpha(tone, 0.14) },
                        ]}
                      >
                        <Ionicons name={ledgerGroupIcon(item.type)} size={16} color={tone} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                        <Text variant="label" weight="600" numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {item.group} · {item.subType}
                          {item.openingBalance ? ` · ${currencySymbol}${item.openingBalance}` : ''}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.typeTag,
                          {
                            backgroundColor: alpha(tone, 0.12),
                            borderColor: alpha(tone, 0.28),
                          },
                        ]}
                      >
                        <Text variant="eyebrow" color={tone}>
                          {item.type}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </Card>
          </View>
        ) : null}

        {currentStep.id === 'investments' ? (
          <View style={styles.sectionStack}>
            <View style={styles.cardStack}>
              <ChoiceCard
                title="Skip investments for now"
                subtitle="Focus on spending first - you can add investments anytime from Wealth"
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
                subtitle="Track mutual funds, stocks, bonds, gold or crypto in your net worth"
                icon="trending-up-outline"
                tone={colors.investments}
                selected={wantsInvestments}
                onPress={() => {
                  void selectionHaptic();
                  setWantsInvestments(true);
                }}
              />
            </View>

            {wantsInvestments ? (
              <>
                <View style={styles.sectionHeaderBlock}>
                  <SectionHeader
                    title="Quick add sample holdings"
                    hint="Tap to add & enter units/value"
                    icon="sparkles-outline"
                    iconTone={colors.investments}
                  />
                  <ChipRow contentContainerStyle={{ gap: space.xs }}>
                    {INVESTMENT_SUGGESTIONS.map((item) => {
                      const exists = investments.some(
                        (inv) => inv.name.trim().toLowerCase() === item.name.toLowerCase(),
                      );
                      return (
                        <Chip
                          key={item.name}
                          label={item.name}
                          icon={exists ? 'checkmark-circle' : 'add'}
                          compact
                          tone={colors.investments}
                          selected={exists}
                          onPress={() => addQuickInvestment(item.name, item.subType, item.symbol)}
                        />
                      );
                    })}
                  </ChipRow>
                </View>

                <View style={styles.sectionHeaderBlock}>
                  <SectionHeader
                    title={`Your holdings (${validInvestments.length})`}
                    hint="Tap a holding to edit type, symbol or units"
                  />
                  {investments.length === 0 ? (
                    <Card style={{ gap: space.xs }}>
                      <Text variant="label" weight="600">
                        No holdings added yet
                      </Text>
                      <Text variant="caption" tone="muted">
                        Pick a suggestion above or tap "+ Add holding" below.
                      </Text>
                    </Card>
                  ) : (
                    <Card padding={0}>
                      {investments.map((inv, idx) => {
                        const unitsNum = Number(inv.units || 0);
                        const totalVal = Number(inv.amount || 0);
                        const unitPrice =
                          unitsNum > 0 && totalVal > 0 ? totalVal / unitsNum : null;
                        return (
                          <ListItem
                            key={inv.key}
                            title={inv.name || 'Untitled holding'}
                            subtitle={`${INV_TYPE_LABELS[inv.subType]}${inv.symbol ? ` · ${inv.symbol}` : ''}${unitsNum > 0 ? ` · ${unitsNum} units` : ''}${unitPrice !== null ? ` · ${currencySymbol}${unitPrice.toFixed(2)}/u` : ''}`}
                            icon="trending-up-outline"
                            iconTone={colors.investments}
                            divider={idx < investments.length - 1}
                            onPress={() => openEditInvSheet(inv)}
                            trailing={
                              <View style={styles.rowTrailing}>
                                <Text
                                  variant="label"
                                  color={totalVal > 0 ? colors.foreground : colors.primaryStrong}
                                >
                                  {totalVal > 0
                                    ? formatPaise(majorToMinor(String(Math.round(totalVal)), currency), {
                                        currency,
                                        locale,
                                        decimals: 0,
                                      })
                                    : 'Edit'}
                                </Text>
                                <IconButton
                                  icon="trash-outline"
                                  label={`Remove ${inv.name || 'holding'}`}
                                  variant="ghost"
                                  size={32}
                                  color={colors.expense}
                                  onPress={() => removeInvestment(inv.key)}
                                />
                              </View>
                            }
                          />
                        );
                      })}
                    </Card>
                  )}

                  <Button
                    label="Add holding"
                    variant="tonal"
                    icon="add-circle-outline"
                    fullWidth
                    onPress={openAddInvSheet}
                  />
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {currentStep.id === 'import' ? (
          <View style={styles.sectionStack}>
            <Card style={{ gap: space.md }}>
              <SectionHeader
                title="Upload accounts spreadsheet"
                hint={
                  isLocalMode
                    ? 'On-device mode imports .csv spreadsheets (Name, Group, Type, Opening balance)'
                    : 'Supports .xlsx, .xls and .csv with Name, Group, Type, Opening balance'
                }
                icon="cloud-upload-outline"
                iconTone={colors.primary}
              />
              <Button
                label={importing ? 'Importing file…' : isLocalMode ? 'Choose CSV file' : 'Choose Excel / CSV file'}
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

            <View style={styles.sectionHeaderBlock}>
              <SectionHeader
                title="Download starter templates"
                hint="Open in Excel or Sheets, edit balances, and import above"
                icon="download-outline"
                iconTone={colors.investments}
              />
              <Card padding={0}>
                {!isLocalMode ? (
                  <ListItem
                    title="Blank Excel (.xlsx) template"
                    subtitle="Formatted Excel workbook from your server"
                    icon="document-outline"
                    iconTone={colors.primary}
                    chevron
                    divider
                    onPress={() => void downloadServerXlsxTemplate()}
                  />
                ) : null}
                {STARTER_TEMPLATES.map((pack, idx) => (
                  <ListItem
                    key={pack.id}
                    title={`${pack.name} (.csv)`}
                    subtitle={`${pack.accounts.length} starter accounts & ${pack.ledgerIds.length} ledgers`}
                    icon="download-outline"
                    iconTone={colors.investments}
                    chevron
                    divider={idx < STARTER_TEMPLATES.length - 1}
                    onPress={() => void shareCsvTemplate(pack.id)}
                  />
                ))}
              </Card>
            </View>
          </View>
        ) : null}

        {currentStep.id === 'finish' ? (
          <View style={styles.sectionStack}>
            <Card style={{ gap: space.md }}>
              <SectionHeader
                title="Setup summary"
                hint="Tap any step pill above to adjust before saving"
                icon="checkmark-done-outline"
                iconTone={colors.income}
              />
              <View style={styles.statGrid}>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="h2" weight="700">
                    {validBanks.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Accounts
                  </Text>
                </View>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="h2" weight="700">
                    {selectedLedgers.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Ledgers
                  </Text>
                </View>
                <View
                  style={[
                    styles.statBox,
                    { backgroundColor: colors.surfaceStrong, borderColor: colors.border },
                  ]}
                >
                  <Text variant="h2" weight="700">
                    {validInvestments.length}
                  </Text>
                  <Text variant="caption" tone="muted">
                    Holdings
                  </Text>
                </View>
              </View>

              {validBanks.length > 0 || selectedLedgers.length > 0 || validInvestments.length > 0 ? (
                <Text variant="caption" tone="muted">
                  Duplicate names already in your ledger are skipped automatically.
                </Text>
              ) : (
                <Text variant="caption" tone="muted">
                  {importSummary && importSummary.createdCount > 0
                    ? `${importSummary.createdCount} accounts imported from your spreadsheet.`
                    : 'No rows queued here - you can launch fynd.money now and add accounts anytime.'}
                </Text>
              )}
            </Card>
          </View>
        ) : null}
      </SubTabScene>

      <View
        style={[
          styles.footerNav,
          { borderTopColor: alpha(colors.foreground, dark ? 0.1 : 0.08) },
        ]}
      >
        <Button
          label={safeStepIdx === 0 ? 'Skip & do later' : 'Back'}
          variant="outline"
          style={{ flex: 1, minWidth: 96 }}
          onPress={() => {
            if (safeStepIdx === 0) void exitOnboarding();
            else goToStep(safeStepIdx - 1);
          }}
        />
        <Button
          label={
            saving
              ? 'Saving setup…'
              : currentStep.id === 'import'
                ? importSummary
                  ? 'Done & launch'
                  : 'Done for now'
                : isLastStep
                  ? 'Done & launch'
                  : currentStep.id === 'investments' && !wantsInvestments
                    ? 'Skip & continue'
                    : 'Next step'
          }
          loading={saving}
          style={{ flex: 1.35 }}
          iconRight={isLastStep ? 'checkmark-circle-outline' : 'arrow-forward'}
          onPress={() => {
            if (currentStep.id === 'import') void exitOnboarding();
            else if (isLastStep) void handleCreateAll();
            else goToStep(safeStepIdx + 1);
          }}
        />
      </View>

      {/* Account Add / Edit Bottom Sheet */}
      <Sheet
        visible={bankSheetOpen}
        onClose={() => setBankSheetOpen(false)}
        title={editingBankKey ? 'Edit account' : 'Add bank, cash or card'}
        description="Pick the account type using the dropdown and enter today’s balance."
        footer={
          <View style={styles.sheetFooter}>
            <Button
              label="Cancel"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setBankSheetOpen(false)}
            />
            <Button
              label={editingBankKey ? 'Save changes' : 'Add account'}
              style={{ flex: 1.4 }}
              onPress={saveBankSheet}
            />
          </View>
        }
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="Account name"
            placeholder="e.g. HDFC Savings, Salary Bank, Cash"
            value={bankNameDraft}
            onChangeText={setBankNameDraft}
          />
          <SelectField<OnboardingBankDraft['subType']>
            label="Account type"
            value={bankTypeDraft}
            options={bankTypeOptions}
            onChange={setBankTypeDraft}
            sheetTitle="Choose account type"
            sheetDescription="Select how this account tracks money in fynd.money."
          />
          <TextField
            label={
              bankTypeDraft === 'credit-card'
                ? 'Current amount owed (optional)'
                : 'Current balance (optional)'
            }
            placeholder="0"
            prefix={currencySymbol}
            keyboardType="decimal-pad"
            amount
            value={bankBalanceDraft}
            onChangeText={setBankBalanceDraft}
          />
        </View>
      </Sheet>

      {/* Custom Ledger Creator Sheet (All 5 Categories + Dropdowns) */}
      <Sheet
        visible={ledgerSheetOpen}
        onClose={() => setLedgerSheetOpen(false)}
        title="Create custom ledger"
        description="Choose any fynd.money ledger group (Expense, Income, Asset, Liability, or Equity) and category."
        footer={
          <View style={styles.sheetFooter}>
            <Button
              label="Cancel"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setLedgerSheetOpen(false)}
            />
            <Button
              label="Add ledger"
              icon="add"
              style={{ flex: 1.4 }}
              onPress={saveCustomLedgerSheet}
            />
          </View>
        }
      >
        <View style={{ gap: space.md }}>
          <SelectField<LedgerCategoryType>
            label="Ledger group"
            value={customLedgerGroup}
            options={ledgerGroupSelectOptions}
            onChange={handleGroupChange}
            sheetTitle="Select ledger group"
            sheetDescription="All five accounting groups are supported."
          />
          <SelectField<string>
            label="Category / sub-type"
            value={customLedgerSubType}
            options={ledgerSubTypeSelectOptions}
            onChange={setCustomLedgerSubType}
            searchable
            sheetTitle="Select category"
            sheetDescription={`Categories under ${customLedgerGroup.toLowerCase()}.`}
          />
          <TextField
            label="Ledger name"
            placeholder="e.g. Pet Care, Home Loan, Emergency Fund, Capital"
            value={customLedgerName}
            onChangeText={setCustomLedgerName}
          />
          {customLedgerGroup === 'ASSET' ||
          customLedgerGroup === 'LIABILITY' ||
          customLedgerGroup === 'EQUITY' ? (
            <TextField
              label="Opening balance (optional)"
              placeholder="0"
              prefix={currencySymbol}
              keyboardType="decimal-pad"
              amount
              value={customLedgerOpeningBal}
              onChangeText={setCustomLedgerOpeningBal}
            />
          ) : null}
        </View>
      </Sheet>

      {/* Investment Holding Editor Sheet */}
      <Sheet
        visible={invSheetOpen}
        onClose={() => setInvSheetOpen(false)}
        title={editingInvKey ? 'Edit holding' : 'Add investment holding'}
        description="Choose the asset class from the dropdown and enter units or current value."
        footer={
          <View style={styles.sheetFooter}>
            <Button
              label="Cancel"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setInvSheetOpen(false)}
            />
            <Button
              label={editingInvKey ? 'Save holding' : 'Add holding'}
              style={{ flex: 1.4 }}
              onPress={saveInvSheet}
            />
          </View>
        }
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="Holding name"
            placeholder="e.g. Nifty 50 Index Fund"
            value={invNameDraft}
            onChangeText={setInvNameDraft}
          />
          <SelectField<OnboardingInvestmentDraft['subType']>
            label="Asset class"
            value={invTypeDraft}
            options={invTypeOptions}
            onChange={setInvTypeDraft}
            sheetTitle="Select investment type"
          />
          <TextField
            label="Ticker / symbol (optional)"
            placeholder="e.g. RELIANCE.NS or NIFTYBEES"
            autoCapitalize="characters"
            value={invSymbolDraft}
            onChangeText={setInvSymbolDraft}
          />
          <View style={styles.twoCol}>
            <TextField
              containerStyle={{ flex: 1 }}
              label="Invested amount"
              placeholder="0"
              prefix={currencySymbol}
              keyboardType="decimal-pad"
              value={invAmountDraft}
              onChangeText={setInvAmountDraft}
            />
            <TextField
              containerStyle={{ flex: 1 }}
              label="Quantity (units)"
              placeholder="0"
              keyboardType="decimal-pad"
              value={invUnitsDraft}
              onChangeText={setInvUnitsDraft}
            />
          </View>
          <TextField
            label="Purchase price / unit (computed)"
            prefix={currencySymbol}
            placeholder="Auto (Amount / Quantity)"
            editable={false}
            value={(() => {
              const u = Number(invUnitsDraft.replace(/,/g, '').trim());
              const amt = Number(invAmountDraft.replace(/,/g, '').trim());
              return Number.isFinite(u) && u > 0 && Number.isFinite(amt) && amt > 0
                ? (amt / u).toFixed(2)
                : '';
            })()}
            hint="Computed automatically: Purchase price x Quantity = Invested amount."
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  progressBlock: {
    marginTop: space.xs,
    marginBottom: space.xs,
  },
  sceneBody: {
    gap: space.xl,
  },
  sectionStack: {
    gap: space.lg,
  },
  sectionHeaderBlock: {
    gap: space.md,
  },
  cardStack: {
    gap: space.sm + 2,
  },
  quickActionCard: {
    gap: space.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs + 2,
  },
  inlineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    alignItems: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  presetCol: {
    flex: 1,
    gap: space.xs,
  },
  rowTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  twoCol: {
    flexDirection: 'row',
    gap: space.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeTag: {
    paddingHorizontal: space.xs + 3,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  emptyCardBody: {
    padding: space.lg,
    gap: space.xs,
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
    paddingVertical: space.md + 2,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    gap: 2,
  },
  footerNav: {
    flexDirection: 'row',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
    marginTop: space.xs,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: space.sm,
  },
});
