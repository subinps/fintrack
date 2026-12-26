import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  CreditCard,
  Download,
  FileSpreadsheet,
  Globe2,
  GraduationCap,
  Home,
  LayoutGrid,
  Loader2,
  PiggyBank,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { invalidateLedgerCaches } from '@/lib/query-keys';
import { useAuth } from '@/context/AuthContext';
import { useGetAccounts } from '@/hooks/useQueries';
import { useImportAccounts } from '@/hooks/useFinance';
import {
  WEB_MODULES_META,
  readWorkspacePrefs,
  writeWorkspacePrefs,
  type WebModuleId,
} from '@/lib/ui-prefs';
import {
  BANK_SUGGESTIONS,
  COMMON_TIMEZONES,
  GOAL_PRESETS,
  INCOME_PRESETS,
  INVESTMENT_SUGGESTIONS,
  ONBOARDING_PERSONAS,
  SUGGESTED_LEDGERS,
  buildStarterBudgetAllocation,
  buildStarterTemplateCsv,
  currentMonthKey,
  detectBrowserTimezone,
  writeWebOnboarded,
  type LedgerCategoryType,
  type OnboardingBankDraft,
  type OnboardingInvestmentDraft,
  type PersonaId,
  type StarterTemplatePack,
  type SuggestedLedgerItem,
} from '@/lib/onboarding';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Wordmark } from '@/components/system/Wordmark';

type Stage = 'persona' | 'accounts' | 'workspace' | 'pulse' | 'import' | 'saving' | 'done';

const GUIDED_STAGES: readonly { id: Exclude<Stage, 'import' | 'saving' | 'done'>; label: string }[] = [
  { id: 'persona', label: 'Profile' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'pulse', label: 'Budget' },
];

const PERSONA_ICONS: Record<PersonaId, typeof Briefcase> = {
  salaried: Briefcase,
  freelancer: Sparkles,
  household: Home,
  student: GraduationCap,
  blank: LayoutGrid,
};

interface SetupResult {
  accountsCreated: number;
  categoriesCreated: number;
  budgetCreated: boolean;
  goalCreated: boolean;
  modulesEnabled: number;
  skippedDuplicates: number;
}

interface ProgressStep {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done';
}

function safeParseRupees(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '').trim();
  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) ? value : 0;
}

function isDuplicateError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status === 409;
}

export interface OnboardingWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => void;
  onSkip?: () => void;
  onNavigate?: (tab: string) => void;
  onNewTransaction?: () => void;
}

export function OnboardingWizard({
  open,
  onOpenChange,
  onCompleted,
  onSkip,
  onNavigate,
  onNewTransaction,
}: OnboardingWizardProps) {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const existingAccountsQuery = useGetAccounts();
  const importAccounts = useImportAccounts();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();

  // Navigation stage
  const [stage, setStage] = useState<Stage>('persona');

  // Step 1: Profile & Persona
  const [displayName, setDisplayName] = useState(user?.name ?? '');
  const [timezone, setTimezone] = useState(() => user?.timezone || detectBrowserTimezone());
  const [showTimezonePicker, setShowTimezonePicker] = useState(false);
  const [personaId, setPersonaId] = useState<PersonaId>('salaried');

  // Step 2: Accounts, Cards & optional Investments/Loans
  const [banks, setBanks] = useState<OnboardingBankDraft[]>(() =>
    ONBOARDING_PERSONAS[0].accounts.map((a, idx) => ({ ...a, key: `init-${idx}` })),
  );
  const [expandedCardKey, setExpandedCardKey] = useState<string | null>(null);
  const [newBankName, setNewBankName] = useState('');
  const [newBankType, setNewBankType] = useState<OnboardingBankDraft['subType']>('savings');
  const [newBankBalance, setNewBankBalance] = useState('');
  const [showAddAccountForm, setShowAddAccountForm] = useState(false);

  const [showExtras, setShowExtras] = useState(false);
  const [investments, setInvestments] = useState<OnboardingInvestmentDraft[]>([]);
  const [invName, setInvName] = useState('');
  const [invType, setInvType] = useState<OnboardingInvestmentDraft['subType']>('mutual-fund');
  const [invSymbol, setInvSymbol] = useState('');
  const [invUnits, setInvUnits] = useState('');
  const [invAmount, setInvAmount] = useState('');

  // Step 3: Categories & Sidebar Modules
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>(() => [
    ...ONBOARDING_PERSONAS[0].ledgerIds,
  ]);
  const [customLedgers, setCustomLedgers] = useState<SuggestedLedgerItem[]>([]);
  const [customLedgerName, setCustomLedgerName] = useState('');
  const [customLedgerType, setCustomLedgerType] = useState<LedgerCategoryType>('EXPENSE');
  const [modules, setModules] = useState<Record<WebModuleId, boolean>>(() => ({
    ...ONBOARDING_PERSONAS[0].modules,
  }));

  // Step 4: Optional Monthly Pulse & First Goal
  const [monthlyIncome, setMonthlyIncome] = useState(ONBOARDING_PERSONAS[0].suggestedMonthlyIncome);
  const [budgetMode, setBudgetMode] = useState<'all-expenses' | 'split' | 'category'>('all-expenses');
  const [totalLimit, setTotalLimit] = useState('40000');
  const [categoryLimits, setCategoryLimits] = useState<Record<string, string>>({});
  const [rollover, setRollover] = useState(false);
  const [createStarterBudget, setCreateStarterBudget] = useState(true);
  const [enableGoal, setEnableGoal] = useState(false);
  const [goalName, setGoalName] = useState(ONBOARDING_PERSONAS[0].defaultGoal?.name ?? 'Emergency Fund');
  const [goalTarget, setGoalTarget] = useState(ONBOARDING_PERSONAS[0].defaultGoal?.target ?? '200000');

  // Import state
  const [dragActive, setDragActive] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    created: number;
    skipped: number;
    source: string;
  } | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  // Runner & Result state
  const [progressSteps, setProgressSteps] = useState<ProgressStep[]>([]);
  const [result, setResult] = useState<SetupResult | null>(null);

  useEffect(() => {
    if (open) {
      setDisplayName((prev) => prev || user?.name || '');
      if (user?.timezone) setTimezone(user.timezone);
    }
  }, [open, user?.name, user?.timezone]);

  const activePersona = useMemo(
    () => ONBOARDING_PERSONAS.find((p) => p.id === personaId) ?? ONBOARDING_PERSONAS[0],
    [personaId],
  );
  const allLedgerOptions = useMemo(
    () => [...SUGGESTED_LEDGERS, ...customLedgers],
    [customLedgers],
  );

  const selectedLedgers = useMemo(
    () => allLedgerOptions.filter((l) => selectedLedgerIds.includes(l.id)),
    [allLedgerOptions, selectedLedgerIds],
  );

  const enabledModuleCount = useMemo(
    () => WEB_MODULES_META.filter((m) => modules[m.id] !== false).length,
    [modules],
  );

  const previewTotals = useMemo(() => {
    let liquid = 0;
    let cardOwed = 0;
    let cardLimit = 0;
    for (const b of banks) {
      const val = Math.abs(safeParseRupees(b.balance));
      if (b.subType === 'credit-card') {
        cardOwed += val;
        cardLimit += Math.abs(safeParseRupees(b.creditLimit));
      } else {
        liquid += val;
      }
    }
    return { liquid, cardOwed, cardLimit };
  }, [banks]);

  const budgetAllocation = useMemo(
    () =>
      createStarterBudget && modules.budgets && budgetMode === 'split'
        ? buildStarterBudgetAllocation(monthlyIncome)
        : null,
    [createStarterBudget, modules.budgets, budgetMode, monthlyIncome],
  );

  const shouldCreateSimpleBudget =
    createStarterBudget && modules.budgets && budgetMode === 'all-expenses' && safeParseRupees(totalLimit) > 0;

  const categoryBudgetItems = useMemo(
    () =>
      selectedLedgers
        .filter((l) => l.type === 'EXPENSE')
        .map((ledger) => ({
          ledger,
          rupees: Math.abs(safeParseRupees(categoryLimits[ledger.id])),
        }))
        .filter((item) => item.rupees > 0),
    [selectedLedgers, categoryLimits],
  );

  const shouldCreateCategoryBudget =
    createStarterBudget && modules.budgets && budgetMode === 'category' && categoryBudgetItems.length > 0;

  const stepIndex = GUIDED_STAGES.findIndex((s) => s.id === stage);
  const progressPct =
    stage === 'done'
      ? 100
      : stage === 'saving'
        ? 95
        : stage === 'import'
          ? 50
          : Math.max(25, ((stepIndex + 1) / GUIDED_STAGES.length) * 100);

  const applyPersona = (id: PersonaId) => {
    setPersonaId(id);
    const p = ONBOARDING_PERSONAS.find((item) => item.id === id);
    if (!p) return;
    setBanks(
      p.accounts.map((acc, idx) => ({
        ...acc,
        key: `p-${p.id}-${idx}-${Date.now()}`,
      })),
    );
    setSelectedLedgerIds([...p.ledgerIds]);
    setModules({ ...p.modules });
    setMonthlyIncome(p.suggestedMonthlyIncome);
    if (p.defaultGoal) {
      setGoalName(p.defaultGoal.name);
      setGoalTarget(p.defaultGoal.target);
    }
  };

  const addBankRow = (nameOverride?: string, typeOverride?: OnboardingBankDraft['subType']) => {
    const cleanName = (nameOverride ?? newBankName).trim();
    if (!cleanName) {
      toast.error('Enter an account name');
      return;
    }
    const alreadyExists = banks.some(
      (b) => b.name.trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (alreadyExists && nameOverride) {
      toast.info(`${cleanName} is already in your list`);
      return;
    }
    const subType = typeOverride ?? newBankType;
    const key = `bank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setBanks((prev) => [
      ...prev,
      {
        key,
        name: cleanName,
        subType,
        balance: nameOverride ? '' : newBankBalance.trim(),
        creditLimit: '',
        dueDay: '',
      },
    ]);
    if (subType === 'credit-card') {
      setExpandedCardKey(key);
    }
    if (!nameOverride) {
      setNewBankName('');
      setNewBankBalance('');
      setShowAddAccountForm(false);
    }
  };

  const toggleLedger = (id: string) => {
    setSelectedLedgerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const addCustomLedger = () => {
    const clean = customLedgerName.trim();
    if (!clean) return;
    const id = `custom-${customLedgerType.toLowerCase()}-${Date.now()}`;
    const item: SuggestedLedgerItem = {
      id,
      name: clean,
      type: customLedgerType,
      subType: clean.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      group:
        customLedgerType === 'INCOME'
          ? 'Income'
          : customLedgerType === 'EXPENSE'
            ? 'Bills & Life'
            : 'Custom',
      bucket: customLedgerType === 'EXPENSE' ? 'wants' : undefined,
    };
    setCustomLedgers((prev) => [...prev, item]);
    setSelectedLedgerIds((prev) => [...prev, id]);
    setCustomLedgerName('');
  };

  const addInvestmentRow = (preset?: (typeof INVESTMENT_SUGGESTIONS)[number]) => {
    const name = (preset?.name ?? invName).trim();
    if (!name) {
      toast.error('Enter a holding or loan name');
      return;
    }
    setShowExtras(true);
    setInvestments((prev) => [
      ...prev,
      {
        key: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        subType: preset?.subType ?? invType,
        symbol: (preset?.symbol ?? invSymbol).trim().toUpperCase(),
        units: preset?.subType === 'loan' ? '1' : preset ? '1' : invUnits.trim() || '1',
        amount: '',
        interestRate: '',
      },
    ]);
    if (!preset) {
      setInvName('');
      setInvSymbol('');
      setInvUnits('');
      setInvAmount('');
    }
  };

  const downloadExcelTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      const response = await api.get('/import/template.xlsx', { responseType: 'blob' });
      const url = window.URL.createObjectURL(
        new Blob([response.data], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fynd-money-account-template.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success('Excel template downloaded');
    } catch {
      toast.error('Could not download the Excel template');
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const downloadStarterCsv = () => {
    const packId: StarterTemplatePack['id'] =
      personaId === 'freelancer'
        ? 'freelancer'
        : personaId === 'household'
          ? 'household'
          : personaId === 'student' || personaId === 'blank'
            ? 'minimalist'
            : 'salaried';
    const csv = buildStarterTemplateCsv(packId);
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `fynd-${packId}-template.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    toast.success('Starter CSV downloaded');
  };

  const handleImportFile = async (file: File) => {
    try {
      const res = await importAccounts.mutateAsync({ file });
      setImportSummary({
        created: res.created,
        skipped: res.skipped.length,
        source: res.source,
      });
      await Promise.resolve(invalidateLedgerCaches(queryClient));
      if (res.created > 0) {
        toast.success(`Imported ${res.created} account${res.created === 1 ? '' : 's'}`);
      } else {
        toast.info('All accounts in that file already exist');
      }
      if (res.errors.length > 0) {
        toast.warning(res.errors.slice(0, 2).map((e) => `Row ${e.row}: ${e.message}`).join(' '));
      }
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(message ?? 'Could not import that file');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSkipAll = () => {
    writeWebOnboarded(true);
    onSkip?.();
    onOpenChange(false);
    toast.info('Defaults left open. You can run setup anytime from Overview or Settings.');
  };

  const setStepStatus = (id: string, status: ProgressStep['status']) => {
    setProgressSteps((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
  };

  const handleFinish = async () => {
    const steps: ProgressStep[] = [
      { id: 'profile', label: 'Saving your profile & timezone', status: 'active' },
      { id: 'accounts', label: 'Creating bank, cash & card accounts', status: 'pending' },
      { id: 'categories', label: 'Setting up income & spending categories', status: 'pending' },
      ...(budgetAllocation || (enableGoal && goalName.trim() && safeParseRupees(goalTarget) > 0)
        ? [{ id: 'pulse', label: 'Configuring starter budget & goal', status: 'pending' as const }]
        : []),
      { id: 'workspace', label: 'Tailoring your sidebar workspace', status: 'pending' },
    ];
    setProgressSteps(steps);
    setStage('saving');

    let accountsCreated = 0;
    let categoriesCreated = 0;
    let skippedDuplicates = 0;
    let budgetCreated = false;
    let goalCreated = false;
    const createdExpenseAccounts: { id: number; bucket: 'needs' | 'wants' | 'savings' }[] = [];

    try {
      // 1. Update name / timezone if changed
      const profileUpdates: { name?: string; timezone?: string } = {};
      const cleanName = displayName.trim();
      if (cleanName && cleanName !== (user?.name ?? '').trim()) {
        profileUpdates.name = cleanName;
      }
      if (timezone && timezone !== user?.timezone) {
        profileUpdates.timezone = timezone;
      }
      if (Object.keys(profileUpdates).length > 0) {
        try {
          await api.put('/auth/me', profileUpdates);
          await refreshUser().catch(() => {});
        } catch {
          // Non-blocking: continue workspace setup smoothly
        }
      }
      setStepStatus('profile', 'done');

      // 2. Accounts, Cards & optional Investments/Loans
      setStepStatus('accounts', 'active');
      const existing = existingAccountsQuery.data ?? [];
      const seen = new Set(existing.map((a) => `${a.name.trim().toLowerCase()}|${a.type}`));

      for (const bank of banks) {
        const name = bank.name.trim();
        if (!name) continue;
        const type = bank.subType === 'credit-card' ? 'LIABILITY' : 'ASSET';
        const key = `${name.toLowerCase()}|${type}`;
        if (seen.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        seen.add(key);

        const opening = Math.abs(safeParseRupees(bank.balance));
        const limit = Math.abs(safeParseRupees(bank.creditLimit));
        const dueDayNum = Number.parseInt(bank.dueDay ?? '', 10);

        const payload: Record<string, unknown> = {
          name,
          type,
          subType: bank.subType,
          ...(opening > 0 ? { openingBalance: String(opening) } : {}),
          ...(bank.subType === 'credit-card' && limit > 0 ? { creditLimit: String(limit) } : {}),
          ...(bank.subType === 'credit-card' && Number.isFinite(dueDayNum) && dueDayNum >= 1 && dueDayNum <= 31
            ? { dueDay: dueDayNum }
            : {}),
        };

        try {
          await api.post('/accounts', payload);
          accountsCreated += 1;
        } catch (err) {
          if (isDuplicateError(err)) skippedDuplicates += 1;
          else throw err;
        }
      }

      for (const inv of investments) {
        const name = inv.name.trim();
        if (!name) continue;
        const isLoan = inv.subType === 'loan';
        const type = isLoan ? 'LIABILITY' : 'ASSET';
        const key = `${name.toLowerCase()}|${type}`;
        if (seen.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        seen.add(key);

        const amount = Math.abs(safeParseRupees(inv.amount));
        const units = Math.max(0.0001, safeParseRupees(inv.units || '1') || 1);
        const rate = safeParseRupees(inv.interestRate);
        const payload: Record<string, unknown> = {
          name,
          type,
          subType: inv.subType,
          ...(isLoan
            ? {
                ...(amount > 0 ? { openingBalance: String(amount), loanPrincipal: String(amount) } : {}),
                ...(rate > 0 ? { interestRate: rate } : {}),
              }
            : {
                symbol: inv.symbol || null,
                units,
                ...(amount > 0 ? { openingBalance: String(amount) } : {}),
              }),
        };

        try {
          await api.post('/accounts', payload);
          accountsCreated += 1;
        } catch (err) {
          if (isDuplicateError(err)) skippedDuplicates += 1;
          else throw err;
        }
      }
      setStepStatus('accounts', 'done');

      // 3. Income & Expense categories (low concurrency to respect pool limits)
      setStepStatus('categories', 'active');
      const pendingCategories = selectedLedgers.filter((ledger) => {
        const key = `${ledger.name.trim().toLowerCase()}|${ledger.type}`;
        if (seen.has(key)) {
          skippedDuplicates += 1;
          return false;
        }
        seen.add(key);
        return true;
      });

      const CONCURRENCY = 2;
      for (let i = 0; i < pendingCategories.length; i += CONCURRENCY) {
        const batch = pendingCategories.slice(i, i + CONCURRENCY);
        const responses = await Promise.all(
          batch.map(async (ledger) => {
            try {
              const res = await api.post('/accounts', {
                name: ledger.name.trim(),
                type: ledger.type,
                subType: ledger.subType,
              });
              return { ok: true as const, id: res.data?.id as number | undefined, ledger };
            } catch (err) {
              if (isDuplicateError(err)) return { ok: false as const, duplicate: true as const, ledger };
              throw err;
            }
          }),
        );
        for (const r of responses) {
          if (r.ok) {
            categoriesCreated += 1;
            if (r.ledger.type === 'EXPENSE' && typeof r.id === 'number') {
              createdExpenseAccounts.push({ id: r.id, bucket: r.ledger.bucket ?? 'wants' });
            }
          } else {
            skippedDuplicates += 1;
          }
        }
      }
      setStepStatus('categories', 'done');

      // 4. Optional Starter Budget & First Goal
      if (
        shouldCreateSimpleBudget ||
        shouldCreateCategoryBudget ||
        budgetAllocation ||
        (enableGoal && goalName.trim() && safeParseRupees(goalTarget) > 0)
      ) {
        setStepStatus('pulse', 'active');
        if (shouldCreateSimpleBudget) {
          try {
            const now = new Date();
            const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
            const monthName = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
            await api.post('/budgets', {
              name: `${monthName} budget`,
              period: 'MONTHLY',
              type: 'FIXED',
              rollover,
              startDate,
              items: [
                {
                  name: 'All expenses',
                  amountPaise: String(Math.round(Math.abs(safeParseRupees(totalLimit)) * 100)),
                  categoryKeys: ['all-expenses'],
                },
              ],
            });
            budgetCreated = true;
          } catch {
            // Non-blocking: user can adjust budget anytime in Budgets tab
          }
        } else if (shouldCreateCategoryBudget) {
          try {
            const now = new Date();
            const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
            const monthName = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
            await api.post('/budgets', {
              name: `${monthName} budget`,
              period: 'MONTHLY',
              type: 'FIXED',
              rollover,
              startDate,
              items: categoryBudgetItems.map(({ ledger, rupees }) => ({
                name: ledger.name,
                amountPaise: String(Math.round(rupees * 100)),
                categoryKeys: [ledger.subType],
              })),
            });
            budgetCreated = true;
          } catch {
            // Non-blocking: user can adjust budget anytime in Budgets tab
          }
        } else if (budgetAllocation) {
          try {
            const planRes = await api.post('/budget-plans', {
              name: 'Monthly Plan',
              period: 'MONTHLY',
              mode: 'FIXED',
              rolloverDefault: false,
              anchorMonth: currentMonthKey(),
            });
            const plan = planRes.data?.plan as { id?: string; version?: number } | undefined;
            if (plan?.id && typeof plan.version === 'number') {
              const needsIds = createdExpenseAccounts.filter((a) => a.bucket === 'needs').map((a) => a.id);
              const wantsIds = createdExpenseAccounts.filter((a) => a.bucket === 'wants').map((a) => a.id);
              await api.put(`/budget-plans/${plan.id}/lines`, {
                version: plan.version,
                lines: [
                  {
                    label: 'Essentials & Bills',
                    accountIds: needsIds,
                    targetPaise: budgetAllocation.needsPaise,
                    percent: budgetAllocation.needsPercent,
                    order: 0,
                  },
                  {
                    label: 'Lifestyle & Wants',
                    accountIds: wantsIds,
                    targetPaise: budgetAllocation.wantsPaise,
                    percent: budgetAllocation.wantsPercent,
                    order: 1,
                  },
                  {
                    label: 'Savings & Future',
                    accountIds: [],
                    targetPaise: budgetAllocation.savingsPaise,
                    percent: budgetAllocation.savingsPercent,
                    order: 2,
                  },
                ],
              });
              budgetCreated = true;
            }
          } catch {
            // Non-blocking: user can adjust budget anytime in Budgets tab
          }
        }

        const parsedGoalTarget = Math.abs(safeParseRupees(goalTarget));
        if (enableGoal && goalName.trim() && parsedGoalTarget > 0) {
          try {
            await api.post('/goals', {
              name: goalName.trim(),
              targetAmountPaise: String(Math.round(parsedGoalTarget * 100)),
            });
            goalCreated = true;
          } catch {
            // Non-blocking
          }
        }
        setStepStatus('pulse', 'done');
      }

      // 5. Save tailored sidebar workspace preferences
      setStepStatus('workspace', 'active');
      const currentPrefs = readWorkspacePrefs();
      writeWorkspacePrefs({
        ...currentPrefs,
        modules: { ...modules },
        showFloatingAi: modules.ai !== false,
      });
      writeWebOnboarded(true);
      await Promise.resolve(invalidateLedgerCaches(queryClient));
      setStepStatus('workspace', 'done');

      setResult({
        accountsCreated,
        categoriesCreated,
        budgetCreated,
        goalCreated,
        modulesEnabled: enabledModuleCount,
        skippedDuplicates,
      });
      setStage('done');
      onCompleted?.();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? 'Something interrupted setup. Your progress is safe to retry.');
      setStage('pulse');
    }
  };

  const firstName = (displayName || user?.name || '').trim().split(/\s+/)[0];

  const transition = reduceMotion ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (stage === 'saving') return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90dvh] w-[min(960px,95vw)] max-w-[960px] flex-col gap-0 overflow-hidden rounded-[26px] border-border/80 bg-card p-0 shadow-lifted sm:max-h-[90dvh] sm:w-[min(960px,95vw)] sm:max-w-[960px] sm:p-0 sm:pb-0">
        <DialogTitle className="sr-only">Workspace setup</DialogTitle>
        <DialogDescription className="sr-only">
          Interactive onboarding to personalize your accounts, categories, workspace tools, and starter budget.
        </DialogDescription>

        {/* Subtle progress rail */}
        <div className="h-1 w-full shrink-0 bg-surface-strong/70">
          <div
            className="h-full bg-primary-solid transition-all duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[290px_1fr]">
          {/* Left live preview rail (desktop) */}
          <aside className="hidden min-h-0 flex-col justify-between overflow-y-auto border-r border-border/70 bg-surface/75 p-6 lg:flex">
            <div className="space-y-6">
              <Wordmark tagline="Guided setup" />

              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  Live preview
                </p>
                <p className="mt-1.5 text-[18px] font-semibold tracking-tight text-foreground">
                  {firstName ? `${firstName}'s ledger` : 'Your private ledger'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {activePersona.name} setup · {timezone.split('/').pop()?.replace(/_/g, ' ')}
                </p>
              </div>

              <div className="space-y-3 rounded-[20px] bg-card p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-muted-foreground">Opening cash</span>
                  <span className="text-base font-semibold tabular-nums text-foreground">
                    {formatINR(previewTotals.liquid * 100)}
                  </span>
                </div>
                {previewTotals.cardOwed > 0 && (
                  <div className="flex items-baseline justify-between gap-2 border-t border-border/60 pt-2">
                    <span className="text-[11px] text-muted-foreground">Card balance due</span>
                    <span className="text-xs font-medium tabular-nums text-expense">
                      {formatINR(previewTotals.cardOwed * 100)}
                    </span>
                  </div>
                )}
                {banks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {banks.slice(0, 4).map((b) => (
                      <span
                        key={b.key}
                        className="max-w-full truncate rounded-full bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground"
                      >
                        {b.name || 'Untitled'}
                      </span>
                    ))}
                    {banks.length > 4 && (
                      <span className="rounded-full bg-surface-strong px-2 py-0.5 text-[10.5px] text-muted-foreground">
                        +{banks.length - 4}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between rounded-xl bg-card/80 px-3.5 py-2.5">
                  <span className="text-muted-foreground">Categories ready</span>
                  <span className="font-semibold tabular-nums text-foreground">{selectedLedgers.length}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-card/80 px-3.5 py-2.5">
                  <span className="text-muted-foreground">Sidebar tools</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {enabledModuleCount} of {WEB_MODULES_META.length}
                  </span>
                </div>
                {shouldCreateSimpleBudget ? (
                  <div className="rounded-xl bg-card/80 p-3.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-foreground">Total limit</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatINR(safeParseRupees(totalLimit) * 100)}/mo
                      </span>
                    </div>
                    <p className="mt-1.5 text-[10.5px] leading-snug text-muted-foreground">
                      Tracks all expenses automatically, including new categories.
                    </p>
                  </div>
                ) : budgetAllocation ? (
                  <div className="rounded-xl bg-card/80 p-3.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-foreground">Starter budget</span>
                      <span className="tabular-nums text-muted-foreground">
                        {formatINR(safeParseRupees(monthlyIncome) * 100)}/mo
                      </span>
                    </div>
                    <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-strong">
                      <div className="h-full bg-primary-solid" style={{ width: '50%' }} />
                      <div className="h-full bg-warning" style={{ width: '30%' }} />
                      <div className="h-full bg-income" style={{ width: '20%' }} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>50% needs</span>
                      <span>30% wants</span>
                      <span>20% save</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="pt-6 text-[11px] leading-relaxed text-muted-foreground">
              Private by design. You can change any account, category, or tool anytime in Settings.
            </div>
          </aside>

          {/* Right interactive stage */}
          <div className="flex min-h-0 flex-col overflow-hidden">
            {/* Top header bar */}
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 px-6 py-4 pr-14">
              <div className="flex items-center gap-2">
                {GUIDED_STAGES.map((s, idx) => {
                  const active = stage === s.id;
                  const done = stepIndex > idx || stage === 'done';
                  if (stage === 'import' || stage === 'saving' || stage === 'done') return null;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStage(s.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                        active
                          ? 'bg-primary-soft text-primary-strong font-semibold'
                          : done
                            ? 'text-income hover:bg-surface'
                            : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                      )}
                    >
                      {done && !active ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <span className="tabular-nums text-[10px] opacity-75">{idx + 1}</span>
                      )}
                      <span className="hidden sm:inline">{s.label}</span>
                    </button>
                  );
                })}
                {stage === 'import' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <FileSpreadsheet className="h-4 w-4 text-primary" />
                    Import spreadsheet
                  </span>
                )}
                {stage === 'saving' && (
                  <span className="text-xs font-semibold text-foreground">Setting up your workspace</span>
                )}
                {stage === 'done' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-income">
                    <CheckCircle2 className="h-4 w-4" />
                    All set
                  </span>
                )}
              </div>

              {stage !== 'saving' && stage !== 'done' && (
                <button
                  type="button"
                  onClick={handleSkipAll}
                  className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Skip setup
                </button>
              )}
            </header>

            {/* Scrollable stage body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
              <AnimatePresence mode="wait">
                {stage === 'persona' && (
                  <motion.div
                    key="persona"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                    transition={transition}
                    className="space-y-6"
                  >
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        Let's shape fynd.money around you
                      </h2>
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Pick the closest fit. We'll pre-fill only what you need and keep the rest out of your way.
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                      <div className="space-y-1.5">
                        <Label htmlFor="onb-name" className="text-xs font-medium text-muted-foreground">
                          What should we call you?
                        </Label>
                        <Input
                          id="onb-name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Your first name"
                          className="h-10 bg-surface"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowTimezonePicker((prev) => !prev)}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-strong hover:text-foreground"
                      >
                        <Globe2 className="h-3.5 w-3.5" />
                        <span>{timezone.split('/').pop()?.replace(/_/g, ' ')}</span>
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {showTimezonePicker && (
                      <div className="space-y-1.5 rounded-2xl bg-surface p-3">
                        <Label className="text-[11px] font-medium text-muted-foreground">
                          Timezone (used for daily totals &amp; scheduled bills)
                        </Label>
                        <Select value={timezone} onValueChange={setTimezone}>
                          <SelectTrigger className="h-9 bg-card">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {COMMON_TIMEZONES.map((tz) => (
                              <SelectItem key={tz.value} value={tz.value}>
                                {tz.label}
                              </SelectItem>
                            ))}
                            {!COMMON_TIMEZONES.some((t) => t.value === timezone) && (
                              <SelectItem value={timezone}>{timezone}</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {ONBOARDING_PERSONAS.map((persona) => {
                        const Icon = PERSONA_ICONS[persona.id];
                        const selected = personaId === persona.id;
                        return (
                          <button
                            key={persona.id}
                            type="button"
                            onClick={() => applyPersona(persona.id)}
                            className={cn(
                              'group relative flex flex-col gap-2 rounded-[20px] p-4 text-left transition-all',
                              selected
                                ? 'bg-primary-soft/65 ring-2 ring-primary'
                                : 'bg-surface hover:bg-surface-strong/75',
                            )}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <span
                                className={cn(
                                  'flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
                                  selected
                                    ? 'bg-primary-solid text-primary-foreground'
                                    : 'bg-card text-foreground',
                                )}
                              >
                                <Icon className="h-4 w-4" />
                              </span>
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-medium',
                                  selected
                                    ? 'bg-primary/15 text-primary-strong'
                                    : 'bg-card/80 text-muted-foreground',
                                )}
                              >
                                {persona.badge}
                              </span>
                            </div>
                            <div>
                              <p className="text-[14px] font-semibold text-foreground">{persona.name}</p>
                              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                {persona.tagline}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between rounded-2xl bg-surface/80 px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <FileSpreadsheet className="h-4 w-4 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">
                          Already keep accounts in Excel or CSV?
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStage('import')}
                        className="text-xs font-semibold text-primary-strong hover:underline"
                      >
                        Import sheet
                      </button>
                    </div>
                  </motion.div>
                )}

                {stage === 'accounts' && (
                  <motion.div
                    key="accounts"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                    transition={transition}
                    className="space-y-5"
                  >
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        Where does your money live?
                      </h2>
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Add the accounts you actually use. Balances are optional, so leave them blank if you prefer.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {BANK_SUGGESTIONS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => addBankRow(item.label, item.subType)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-full bg-surface px-3 text-[11.5px] font-medium text-foreground transition-colors hover:bg-primary-soft hover:text-primary-strong"
                        >
                          <Plus className="h-3 w-3 opacity-70" />
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2.5">
                      {banks.map((bank) => {
                        const isCard = bank.subType === 'credit-card';
                        const cardExpanded = isCard && expandedCardKey === bank.key;
                        return (
                          <div key={bank.key} className="rounded-[18px] bg-surface p-3 transition-colors">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.35fr_0.9fr_0.95fr_auto] sm:items-center">
                              <Input
                                aria-label="Account name"
                                value={bank.name}
                                onChange={(e) =>
                                  setBanks((prev) =>
                                    prev.map((b) =>
                                      b.key === bank.key ? { ...b, name: e.target.value } : b,
                                    ),
                                  )
                                }
                                placeholder="Account name"
                                className="h-10 bg-card"
                              />
                              <Select
                                value={bank.subType}
                                onValueChange={(value) => {
                                  const nextType = value as OnboardingBankDraft['subType'];
                                  setBanks((prev) =>
                                    prev.map((b) =>
                                      b.key === bank.key ? { ...b, subType: nextType } : b,
                                    ),
                                  );
                                  if (nextType === 'credit-card') setExpandedCardKey(bank.key);
                                }}
                              >
                                <SelectTrigger className="h-10 bg-card">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="savings">Savings</SelectItem>
                                  <SelectItem value="current">Current</SelectItem>
                                  <SelectItem value="wallet">Wallet / UPI</SelectItem>
                                  <SelectItem value="cash">Cash</SelectItem>
                                  <SelectItem value="credit-card">Credit Card</SelectItem>
                                </SelectContent>
                              </Select>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                  ₹
                                </span>
                                <Input
                                  aria-label="Opening balance in rupees"
                                  type="number"
                                  step="0.01"
                                  value={bank.balance}
                                  onChange={(e) =>
                                    setBanks((prev) =>
                                      prev.map((b) =>
                                        b.key === bank.key ? { ...b, balance: e.target.value } : b,
                                      ),
                                    )
                                  }
                                  placeholder={isCard ? 'Amount due' : 'Balance'}
                                  className="h-10 bg-card pl-7 text-right tabular-nums"
                                />
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Remove ${bank.name}`}
                                onClick={() =>
                                  setBanks((prev) => prev.filter((b) => b.key !== bank.key))
                                }
                              >
                                <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                              </Button>
                            </div>

                            {isCard && (
                              <div className="mt-2 border-t border-border/50 pt-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCardKey((prev) =>
                                      prev === bank.key ? null : bank.key,
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                                >
                                  <CreditCard className="h-3 w-3" />
                                  <span>
                                    {cardExpanded
                                      ? 'Hide card limit & due day'
                                      : 'Add credit limit & due day (optional)'}
                                  </span>
                                  {cardExpanded ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                </button>
                                {cardExpanded && (
                                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                                    <div className="space-y-1">
                                      <Label className="text-[11px] text-muted-foreground">
                                        Credit limit (₹)
                                      </Label>
                                      <Input
                                        type="number"
                                        value={bank.creditLimit ?? ''}
                                        onChange={(e) =>
                                          setBanks((prev) =>
                                            prev.map((b) =>
                                              b.key === bank.key
                                                ? { ...b, creditLimit: e.target.value }
                                                : b,
                                            ),
                                          )
                                        }
                                        placeholder="e.g. 200000"
                                        className="h-9 bg-card tabular-nums"
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <Label className="text-[11px] text-muted-foreground">
                                        Bill due day (1 to 31)
                                      </Label>
                                      <Input
                                        type="number"
                                        min={1}
                                        max={31}
                                        value={bank.dueDay ?? ''}
                                        onChange={(e) =>
                                          setBanks((prev) =>
                                            prev.map((b) =>
                                              b.key === bank.key
                                                ? { ...b, dueDay: e.target.value }
                                                : b,
                                            ),
                                          )
                                        }
                                        placeholder="e.g. 15"
                                        className="h-9 bg-card tabular-nums"
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {showAddAccountForm ? (
                      <div className="grid grid-cols-1 gap-2 rounded-[18px] bg-surface/75 p-3 sm:grid-cols-[1.3fr_0.9fr_0.9fr_auto] sm:items-end">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">Name</Label>
                          <Input
                            value={newBankName}
                            onChange={(e) => setNewBankName(e.target.value)}
                            placeholder="e.g. Axis Salary"
                            className="h-9 bg-card"
                            autoFocus
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">Type</Label>
                          <Select
                            value={newBankType}
                            onValueChange={(v) =>
                              setNewBankType(v as OnboardingBankDraft['subType'])
                            }
                          >
                            <SelectTrigger className="h-9 bg-card">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="savings">Savings</SelectItem>
                              <SelectItem value="current">Current</SelectItem>
                              <SelectItem value="wallet">Wallet / UPI</SelectItem>
                              <SelectItem value="cash">Cash</SelectItem>
                              <SelectItem value="credit-card">Credit Card</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">Balance (₹)</Label>
                          <Input
                            type="number"
                            value={newBankBalance}
                            onChange={(e) => setNewBankBalance(e.target.value)}
                            placeholder="0"
                            className="h-9 bg-card text-right tabular-nums"
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          onClick={() => addBankRow()}
                        >
                          Add
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAddAccountForm(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-strong hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add another account
                      </button>
                    )}

                    {/* Optional Investments & Loans collapsible */}
                    <div className="rounded-[20px] bg-surface/65 p-4">
                      <button
                        type="button"
                        onClick={() => setShowExtras((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-card text-foreground">
                            <TrendingUp className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-foreground">
                              Track investments or a loan?
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              Optional · Mutual funds, stocks, FD, gold, or active loans
                            </p>
                          </div>
                        </div>
                        {showExtras ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>

                      {showExtras && (
                        <div className="mt-4 space-y-3 border-t border-border/50 pt-3">
                          <div className="flex flex-wrap gap-1.5">
                            {INVESTMENT_SUGGESTIONS.map((preset) => (
                              <button
                                key={preset.name}
                                type="button"
                                onClick={() => addInvestmentRow(preset)}
                                className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-primary-soft hover:text-primary-strong"
                              >
                                <Plus className="h-3 w-3 opacity-60" />
                                {preset.name}
                              </button>
                            ))}
                          </div>

                          {investments.map((inv) => {
                            const isLoan = inv.subType === 'loan';
                            return (
                              <div
                                key={inv.key}
                                className="grid grid-cols-1 gap-2 rounded-xl bg-card p-2.5 sm:grid-cols-[1.3fr_0.85fr_0.85fr_auto] sm:items-center"
                              >
                                <Input
                                  value={inv.name}
                                  onChange={(e) =>
                                    setInvestments((prev) =>
                                      prev.map((row) =>
                                        row.key === inv.key
                                          ? { ...row, name: e.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                  placeholder="Name"
                                  className="h-9"
                                />
                                <Select
                                  value={inv.subType}
                                  onValueChange={(v) =>
                                    setInvestments((prev) =>
                                      prev.map((row) =>
                                        row.key === inv.key
                                          ? {
                                              ...row,
                                              subType: v as OnboardingInvestmentDraft['subType'],
                                            }
                                          : row,
                                      ),
                                    )
                                  }
                                >
                                  <SelectTrigger className="h-9">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="mutual-fund">Mutual Fund</SelectItem>
                                    <SelectItem value="stock">Stock</SelectItem>
                                    <SelectItem value="etf">ETF</SelectItem>
                                    <SelectItem value="bond">FD / Bond</SelectItem>
                                    <SelectItem value="gold">Gold</SelectItem>
                                    <SelectItem value="crypto">Crypto</SelectItem>
                                    <SelectItem value="loan">Loan</SelectItem>
                                  </SelectContent>
                                </Select>
                                <Input
                                  type="number"
                                  value={inv.amount}
                                  onChange={(e) =>
                                    setInvestments((prev) =>
                                      prev.map((row) =>
                                        row.key === inv.key
                                          ? { ...row, amount: e.target.value }
                                          : row,
                                      ),
                                    )
                                  }
                                  placeholder={isLoan ? '₹ remaining' : '₹ value'}
                                  className="h-9 text-right tabular-nums"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Remove ${inv.name}`}
                                  onClick={() =>
                                    setInvestments((prev) =>
                                      prev.filter((row) => row.key !== inv.key),
                                    )
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                                </Button>
                              </div>
                            );
                          })}

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.2fr_0.8fr_0.8fr_auto]">
                            <Input
                              value={invName}
                              onChange={(e) => setInvName(e.target.value)}
                              placeholder="Custom holding or loan"
                              className="h-9 bg-card"
                            />
                            <Select
                              value={invType}
                              onValueChange={(v) =>
                                setInvType(v as OnboardingInvestmentDraft['subType'])
                              }
                            >
                              <SelectTrigger className="h-9 bg-card">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="mutual-fund">Mutual Fund</SelectItem>
                                <SelectItem value="stock">Stock</SelectItem>
                                <SelectItem value="bond">FD / Bond</SelectItem>
                                <SelectItem value="gold">Gold</SelectItem>
                                <SelectItem value="loan">Loan</SelectItem>
                              </SelectContent>
                            </Select>
                            <Input
                              type="number"
                              value={invAmount}
                              onChange={(e) => setInvAmount(e.target.value)}
                              placeholder="₹ amount"
                              className="h-9 bg-card text-right tabular-nums"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-9"
                              onClick={() => addInvestmentRow()}
                            >
                              Add
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {stage === 'workspace' && (
                  <motion.div
                    key="workspace"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                    transition={transition}
                    className="space-y-6"
                  >
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        Tailor your workspace
                      </h2>
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Choose the categories you spend on and hide tools you don't need right now.
                      </p>
                    </div>

                    {/* Categories */}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground">
                          Categories ({selectedLedgers.length} selected)
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedLedgerIds(allLedgerOptions.map((l) => l.id))}
                            className="text-[11.5px] font-medium text-primary-strong hover:underline"
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedLedgerIds([])}
                            className="text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      {(['Income', 'Food & Daily', 'Bills & Life', 'Custom'] as const).map(
                        (group) => {
                          const items = allLedgerOptions.filter((l) => l.group === group);
                          if (items.length === 0) return null;
                          return (
                            <div key={group} className="space-y-2">
                              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                                {group}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {items.map((item) => {
                                  const checked = selectedLedgerIds.includes(item.id);
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      aria-pressed={checked}
                                      onClick={() => toggleLedger(item.id)}
                                      className={cn(
                                        'inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors',
                                        checked
                                          ? 'bg-primary-soft text-primary-strong ring-1 ring-primary/35'
                                          : 'bg-surface text-muted-foreground hover:bg-surface-strong hover:text-foreground',
                                      )}
                                    >
                                      {checked ? (
                                        <Check className="h-3 w-3" />
                                      ) : (
                                        <Plus className="h-3 w-3 opacity-60" />
                                      )}
                                      <span>{item.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        },
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Input
                          value={customLedgerName}
                          onChange={(e) => setCustomLedgerName(e.target.value)}
                          placeholder="Add custom category (e.g. Pets, Gym)"
                          className="h-9 min-w-[180px] flex-1 bg-surface"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addCustomLedger();
                            }
                          }}
                        />
                        <Select
                          value={customLedgerType}
                          onValueChange={(v) => setCustomLedgerType(v as LedgerCategoryType)}
                        >
                          <SelectTrigger className="h-9 w-32 bg-surface">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EXPENSE">Expense</SelectItem>
                            <SelectItem value="INCOME">Income</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button type="button" size="sm" variant="secondary" className="h-9" onClick={addCustomLedger}>
                          Add
                        </Button>
                      </div>
                    </div>

                    {/* Sidebar modules */}
                    <div className="space-y-3 border-t border-border/60 pt-5">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="h-4 w-4 text-primary" />
                        <p className="text-xs font-semibold text-foreground">
                          Show only the tools you want ({enabledModuleCount} active)
                        </p>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {WEB_MODULES_META.map((mod) => {
                          const enabled = modules[mod.id] !== false;
                          return (
                            <label
                              key={mod.id}
                              className={cn(
                                'flex cursor-pointer items-center justify-between gap-3 rounded-2xl p-3.5 transition-colors',
                                enabled ? 'bg-surface' : 'bg-surface/45 opacity-75',
                              )}
                            >
                              <div className="min-w-0">
                                <p className="text-[12.5px] font-semibold text-foreground">
                                  {mod.label}
                                </p>
                                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                  {mod.description}
                                </p>
                              </div>
                              <Switch
                                checked={enabled}
                                onCheckedChange={(checked) =>
                                  setModules((prev) => ({ ...prev, [mod.id]: checked }))
                                }
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}

                {stage === 'pulse' && (
                  <motion.div
                    key="pulse"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                    transition={transition}
                    className="space-y-6"
                  >
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                        Optional · 10 seconds
                      </span>
                      <h2 className="mt-2 text-xl font-bold tracking-tight text-foreground">
                        Set your monthly pulse
                      </h2>
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Give fynd.money a rough monthly income so Safe to Spend and your budget bar work from day one.
                      </p>
                    </div>

                    <div className="space-y-3 rounded-[22px] bg-surface p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <Target className="h-4 w-4 text-primary" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Create a starter monthly budget
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Calm 50 / 30 / 20 split across essentials, wants, and savings
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={createStarterBudget}
                          onCheckedChange={setCreateStarterBudget}
                          disabled={!modules.budgets}
                        />
                      </div>

                      {createStarterBudget && modules.budgets && (
                        <div className="space-y-3 border-t border-border/50 pt-3">
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => setBudgetMode('all-expenses')}
                              className={cn(
                                'rounded-xl p-2.5 text-left transition-all',
                                budgetMode === 'all-expenses'
                                  ? 'bg-primary-soft/75 ring-1 ring-primary'
                                  : 'bg-card hover:bg-surface-strong/70',
                              )}
                            >
                              <p className="text-xs font-semibold text-foreground">Total limit</p>
                              <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                                All expenses automatically
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => setBudgetMode('split')}
                              className={cn(
                                'rounded-xl p-2.5 text-left transition-all',
                                budgetMode === 'split'
                                  ? 'bg-primary-soft/75 ring-1 ring-primary'
                                  : 'bg-card hover:bg-surface-strong/70',
                              )}
                            >
                              <p className="text-xs font-semibold text-foreground">50 / 30 / 20</p>
                              <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                                % split of income
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => setBudgetMode('category')}
                              className={cn(
                                'rounded-xl p-2.5 text-left transition-all',
                                budgetMode === 'category'
                                  ? 'bg-primary-soft/75 ring-1 ring-primary'
                                  : 'bg-card hover:bg-surface-strong/70',
                              )}
                            >
                              <p className="text-xs font-semibold text-foreground">By category</p>
                              <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                                Individual limits
                              </p>
                            </button>
                          </div>

                          {budgetMode === 'all-expenses' ? (
                            <>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                  ₹
                                </span>
                                <Input
                                  type="number"
                                  value={totalLimit}
                                  onChange={(e) => setTotalLimit(e.target.value)}
                                  placeholder="Monthly spending limit"
                                  className="h-11 bg-card pl-8 text-base font-semibold tabular-nums"
                                />
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {INCOME_PRESETS.map((preset) => (
                                  <button
                                    key={preset.value}
                                    type="button"
                                    onClick={() => setTotalLimit(preset.value)}
                                    className={cn(
                                      'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                      totalLimit === preset.value
                                        ? 'bg-primary-solid text-primary-foreground'
                                        : 'bg-card text-foreground hover:bg-primary-soft hover:text-primary-strong',
                                    )}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </>
                          ) : budgetMode === 'category' ? (
                            <div className="space-y-2">
                              {selectedLedgers
                                .filter((l) => l.type === 'EXPENSE')
                                .slice(0, 6)
                                .map((ledger) => (
                                  <div
                                    key={ledger.id}
                                    className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2"
                                  >
                                    <span className="text-xs font-medium text-foreground">
                                      {ledger.name}
                                    </span>
                                    <div className="relative w-32">
                                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                        ₹
                                      </span>
                                      <Input
                                        type="number"
                                        value={categoryLimits[ledger.id] ?? ''}
                                        onChange={(e) =>
                                          setCategoryLimits((prev) => ({
                                            ...prev,
                                            [ledger.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="0"
                                        className="h-8 pl-6 text-right text-xs font-semibold tabular-nums"
                                      />
                                    </div>
                                  </div>
                                ))}
                            </div>
                          ) : (
                            <>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                  ₹
                                </span>
                                <Input
                                  type="number"
                                  value={monthlyIncome}
                                  onChange={(e) => setMonthlyIncome(e.target.value)}
                                  placeholder="Monthly take-home income"
                                  className="h-11 bg-card pl-8 text-base font-semibold tabular-nums"
                                />
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {INCOME_PRESETS.map((preset) => (
                                  <button
                                    key={preset.value}
                                    type="button"
                                    onClick={() => setMonthlyIncome(preset.value)}
                                    className={cn(
                                      'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                      monthlyIncome === preset.value
                                        ? 'bg-primary-solid text-primary-foreground'
                                        : 'bg-card text-foreground hover:bg-primary-soft hover:text-primary-strong',
                                    )}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>

                              {budgetAllocation && (
                                <div className="grid grid-cols-3 gap-2 pt-1">
                                  <div className="rounded-xl bg-card p-3">
                                    <p className="text-[10.5px] font-medium text-muted-foreground">
                                      Essentials (50%)
                                    </p>
                                    <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
                                      {formatINR(Number(budgetAllocation.needsPaise))}
                                    </p>
                                  </div>
                                  <div className="rounded-xl bg-card p-3">
                                    <p className="text-[10.5px] font-medium text-muted-foreground">
                                      Wants (30%)
                                    </p>
                                    <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
                                      {formatINR(Number(budgetAllocation.wantsPaise))}
                                    </p>
                                  </div>
                                  <div className="rounded-xl bg-card p-3">
                                    <p className="text-[10.5px] font-medium text-muted-foreground">
                                      Savings (20%)
                                    </p>
                                    <p className="mt-1 text-sm font-semibold tabular-nums text-income">
                                      {formatINR(Number(budgetAllocation.savingsPaise))}
                                    </p>
                                  </div>
                                </div>
                              )}
                            </>
                          )}

                          <div className="flex items-center justify-between gap-3 rounded-xl bg-card/80 px-3.5 py-2.5">
                            <div>
                              <p className="text-xs font-medium text-foreground">Carry over unspent budget</p>
                              <p className="text-[10.5px] text-muted-foreground">
                                Leftover balance rolls into next month automatically
                              </p>
                            </div>
                            <Switch checked={rollover} onCheckedChange={setRollover} />
                          </div>

                          <p className="rounded-xl bg-card/80 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                            Tip: You can switch modes, add nested groups, or edit any category limit anytime in{' '}
                            <strong className="text-foreground">Budgets</strong>.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Optional First Goal */}
                    <div className="space-y-3 rounded-[22px] bg-surface p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <PiggyBank className="h-4 w-4 text-income" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Add a first savings goal
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Optional · Keep something meaningful in sight
                            </p>
                          </div>
                        </div>
                        <Switch checked={enableGoal} onCheckedChange={setEnableGoal} />
                      </div>

                      {enableGoal && (
                        <div className="space-y-3 border-t border-border/50 pt-3">
                          <div className="flex flex-wrap gap-1.5">
                            {GOAL_PRESETS.map((preset) => (
                              <button
                                key={preset.name}
                                type="button"
                                onClick={() => {
                                  setGoalName(preset.name);
                                  setGoalTarget(preset.target);
                                }}
                                className={cn(
                                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                  goalName === preset.name
                                    ? 'bg-primary-solid text-primary-foreground'
                                    : 'bg-card text-foreground hover:bg-primary-soft hover:text-primary-strong',
                                )}
                              >
                                {preset.name}
                              </button>
                            ))}
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <div className="space-y-1">
                              <Label className="text-[11px] text-muted-foreground">Goal name</Label>
                              <Input
                                value={goalName}
                                onChange={(e) => setGoalName(e.target.value)}
                                placeholder="e.g. Emergency Fund"
                                className="h-10 bg-card"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[11px] text-muted-foreground">
                                Target amount (₹)
                              </Label>
                              <Input
                                type="number"
                                value={goalTarget}
                                onChange={(e) => setGoalTarget(e.target.value)}
                                placeholder="200000"
                                className="h-10 bg-card tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {stage === 'import' && (
                  <motion.div
                    key="import"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                    transition={transition}
                    className="space-y-5"
                  >
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-foreground">
                        Import accounts from a sheet
                      </h2>
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Upload an .xlsx or .csv file to populate your accounts and opening balances in one go.
                      </p>
                    </div>

                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActive(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file) void handleImportFile(file);
                      }}
                      className={cn(
                        'flex flex-col items-center justify-center rounded-[24px] border-2 border-dashed p-10 text-center transition-colors',
                        dragActive ? 'border-primary bg-primary-soft/50' : 'border-border bg-surface',
                      )}
                    >
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-card text-primary">
                        {importAccounts.isPending ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <Upload className="h-5 w-5" />
                        )}
                      </span>
                      <p className="mt-4 text-sm font-semibold text-foreground">
                        {importAccounts.isPending
                          ? 'Importing your file...'
                          : 'Drop your .xlsx or .csv file here'}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Columns: Name, Group, Type, Opening balance
                      </p>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.csv"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImportFile(file);
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="mt-5"
                        disabled={importAccounts.isPending}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Choose file
                      </Button>
                    </div>

                    {importSummary && (
                      <div className="flex items-center justify-between rounded-2xl bg-income/10 px-4 py-3 text-xs text-foreground">
                        <span>
                          Created <strong>{importSummary.created}</strong> accounts from{' '}
                          {importSummary.source}
                          {importSummary.skipped > 0
                            ? ` (${importSummary.skipped} duplicates skipped)`
                            : ''}
                          .
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            writeWebOnboarded(true);
                            setResult({
                              accountsCreated: importSummary.created,
                              categoriesCreated: 0,
                              budgetCreated: false,
                              goalCreated: false,
                              modulesEnabled: enabledModuleCount,
                              skippedDuplicates: importSummary.skipped,
                            });
                            setStage('done');
                            onCompleted?.();
                          }}
                        >
                          Finish
                        </Button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={downloadingTemplate}
                        onClick={downloadExcelTemplate}
                      >
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Download Excel template
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={downloadStarterCsv}>
                        <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                        Download {activePersona.name} CSV
                      </Button>
                    </div>
                  </motion.div>
                )}

                {stage === 'saving' && (
                  <motion.div
                    key="saving"
                    initial={reduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={transition}
                    className="mx-auto flex max-w-md flex-col items-center justify-center py-10 text-center"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-strong">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </span>
                    <h2 className="mt-4 text-lg font-bold text-foreground">
                      Preparing your ledger
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      This takes just a moment.
                    </p>
                    <div className="mt-6 w-full space-y-2.5 text-left">
                      {progressSteps.map((step) => (
                        <div
                          key={step.id}
                          className="flex items-center gap-3 rounded-xl bg-surface px-4 py-3 text-xs"
                        >
                          {step.status === 'done' ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-income" />
                          ) : step.status === 'active' ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                          ) : (
                            <span className="h-4 w-4 shrink-0 rounded-full border border-border-strong" />
                          )}
                          <span
                            className={cn(
                              step.status === 'done'
                                ? 'text-foreground'
                                : step.status === 'active'
                                  ? 'font-semibold text-foreground'
                                  : 'text-muted-foreground',
                            )}
                          >
                            {step.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                {stage === 'done' && result && (
                  <motion.div
                    key="done"
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={transition}
                    className="space-y-6 py-4"
                  >
                    <div className="space-y-2">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-income/15 text-income">
                        <CheckCircle2 className="h-5 w-5" />
                      </span>
                      <h2 className="text-2xl font-bold tracking-tight text-foreground">
                        You're all set{firstName ? `, ${firstName}` : ''}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        Your workspace is ready with everything organized in plain view.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-2xl bg-surface p-3.5">
                        <p className="text-[11px] text-muted-foreground">Accounts</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                          {result.accountsCreated}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-surface p-3.5">
                        <p className="text-[11px] text-muted-foreground">Categories</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                          {result.categoriesCreated}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-surface p-3.5">
                        <p className="text-[11px] text-muted-foreground">Starter budget</p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {result.budgetCreated ? 'Active' : 'Skipped'}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-surface p-3.5">
                        <p className="text-[11px] text-muted-foreground">Tools shown</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                          {result.modulesEnabled}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                        Pick your first action
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            if (onNewTransaction) onNewTransaction();
                            else onNavigate?.('transactions');
                          }}
                          className="flex items-start gap-3 rounded-2xl bg-primary-soft p-4 text-left transition-colors hover:bg-primary-soft/80"
                        >
                          <ReceiptText className="mt-0.5 h-4 w-4 text-primary-strong" />
                          <div>
                            <p className="text-sm font-semibold text-primary-strong">
                              Record first expense
                            </p>
                            <p className="mt-0.5 text-xs text-primary-strong/80">
                              See your balances update live
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            onNavigate?.('overview');
                          }}
                          className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-left transition-colors hover:bg-surface-strong"
                        >
                          <Compass className="mt-0.5 h-4 w-4 text-foreground" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Open my Overview
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              View your clean dashboard
                            </p>
                          </div>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer action bar */}
            {stage !== 'saving' && stage !== 'done' && (
              <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border/70 bg-surface/40 px-6 py-3.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (stage === 'import') setStage('persona');
                    else if (stepIndex > 0) setStage(GUIDED_STAGES[stepIndex - 1].id);
                  }}
                  disabled={stage === 'persona'}
                  className={cn(stage === 'persona' && 'invisible')}
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Back
                </Button>

                {stage === 'import' ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => setStage('persona')}>
                    Use guided setup instead
                  </Button>
                ) : stage === 'pulse' ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleFinish}
                    className="gap-1.5 px-5"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Launch my workspace
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (stepIndex >= 0 && stepIndex < GUIDED_STAGES.length - 1) {
                        setStage(GUIDED_STAGES[stepIndex + 1].id);
                      }
                    }}
                    className="gap-1.5 px-5"
                  >
                    Continue
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </footer>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
