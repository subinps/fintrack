import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  Compass,
  Download,
  FileSpreadsheet,
  Landmark,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/finance';
import { useGetAccounts } from '@/hooks/useQueries';
import { useImportAccounts } from '@/hooks/useFinance';
import {
  BANK_SUGGESTIONS,
  buildStarterTemplateCsv,
  INVESTMENT_SUGGESTIONS,
  STARTER_TEMPLATES,
  SUGGESTED_LEDGERS,
  writeWebOnboarded,
  type LedgerCategoryType,
  type OnboardingBankDraft,
  type OnboardingInvestmentDraft,
  type StarterTemplatePack,
  type SuggestedLedgerItem,
} from '@/lib/onboarding';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const GUIDED_STEPS = [
  { id: 'template', label: 'Start', icon: Layers },
  { id: 'accounts', label: 'Bank & Cash', icon: Landmark },
  { id: 'ledgers', label: 'Ledgers', icon: Banknote },
  { id: 'investments', label: 'Investments', icon: TrendingUp },
  { id: 'review', label: 'Finish', icon: CheckCircle2 },
] as const;

const IMPORT_STEPS = [
  { id: 'template', label: 'Start', icon: Layers },
  { id: 'import', label: 'Import Sheet', icon: FileSpreadsheet },
] as const;

type SetupMode = 'guided' | 'import';

export function OnboardingWizard({
  open,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const existingAccountsQuery = useGetAccounts();
  const importAccounts = useImportAccounts();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [setupMode, setSetupMode] = useState<SetupMode>('guided');
  const [stepIdx, setStepIdx] = useState(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState<StarterTemplatePack['id'] | 'custom'>('salaried');
  const [banks, setBanks] = useState<OnboardingBankDraft[]>(() =>
    STARTER_TEMPLATES[0].accounts.map((a, idx) => ({ ...a, key: `bank-init-${idx}` })),
  );
  const [newBankName, setNewBankName] = useState('');
  const [newBankType, setNewBankType] = useState<OnboardingBankDraft['subType']>('savings');
  const [newBankBalance, setNewBankBalance] = useState('');

  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>(() => [...STARTER_TEMPLATES[0].ledgerIds]);
  const [customLedgers, setCustomLedgers] = useState<SuggestedLedgerItem[]>([]);
  const [customLedgerName, setCustomLedgerName] = useState('');
  const [customLedgerType, setCustomLedgerType] = useState<LedgerCategoryType>('EXPENSE');

  const [wantsInvestments, setWantsInvestments] = useState<'yes' | 'skip'>('skip');
  const [investments, setInvestments] = useState<OnboardingInvestmentDraft[]>([]);
  const [invName, setInvName] = useState('');
  const [invType, setInvType] = useState<OnboardingInvestmentDraft['subType']>('mutual-fund');
  const [invSymbol, setInvSymbol] = useState('');
  const [invUnits, setInvUnits] = useState('');
  const [invAmount, setInvAmount] = useState('');

  const [importSummary, setImportSummary] = useState<{ created: number; skipped: number; source: string } | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [saving, setSaving] = useState(false);

  const activeSteps = setupMode === 'import' ? IMPORT_STEPS : GUIDED_STEPS;
  const currentStep = activeSteps[stepIdx] ?? activeSteps[0];
  const allLedgerOptions = useMemo(() => [...SUGGESTED_LEDGERS, ...customLedgers], [customLedgers]);

  const applyTemplate = (packId: StarterTemplatePack['id'] | 'custom') => {
    setSelectedTemplateId(packId);
    if (packId === 'custom') {
      setBanks([]);
      setSelectedLedgerIds([]);
      return;
    }
    const pack = STARTER_TEMPLATES.find((p) => p.id === packId);
    if (!pack) return;
    setBanks(pack.accounts.map((acc, idx) => ({ ...acc, key: `tpl-${pack.id}-${idx}-${Date.now()}` })));
    setSelectedLedgerIds([...pack.ledgerIds]);
  };

  const addBankRow = (nameOverride?: string, typeOverride?: OnboardingBankDraft['subType']) => {
    const cleanName = (nameOverride ?? newBankName).trim();
    if (!cleanName) {
      toast.error('Enter a bank or wallet name');
      return;
    }
    const subType = typeOverride ?? newBankType;
    setBanks((prev) => [
      ...prev,
      {
        key: `bank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        subType,
        balance: nameOverride ? '' : newBankBalance.trim(),
      },
    ]);
    if (!nameOverride) {
      setNewBankName('');
      setNewBankBalance('');
    }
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
    };
    setCustomLedgers((prev) => [...prev, item]);
    setSelectedLedgerIds((prev) => [...prev, id]);
    setCustomLedgerName('');
  };

  const toggleLedger = (id: string) => {
    setSelectedLedgerIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const addInvestmentRow = (preset?: (typeof INVESTMENT_SUGGESTIONS)[number]) => {
    const name = (preset?.name ?? invName).trim();
    if (!name) {
      toast.error('Enter an investment name');
      return;
    }
    setWantsInvestments('yes');
    setInvestments((prev) => [
      ...prev,
      {
        key: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        subType: preset?.subType ?? invType,
        symbol: (preset?.symbol ?? invSymbol).trim().toUpperCase(),
        units: preset ? '1' : invUnits.trim() || '1',
        amount: preset ? '' : invAmount.trim(),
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
        new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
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

  const downloadStarterCsv = (packId: StarterTemplatePack['id']) => {
    const csv = buildStarterTemplateCsv(packId);
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `fynd-${packId}-template.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    toast.success('Starter template CSV downloaded - edit balances in Excel & upload');
  };

  const handleImportFile = async (file: File) => {
    try {
      const result = await importAccounts.mutateAsync({ file });
      setImportSummary({
        created: result.created,
        skipped: result.skipped.length,
        source: result.source,
      });
      if (result.created > 0) {
        toast.success(`Imported ${result.created} account${result.created === 1 ? '' : 's'} from ${result.source}`);
      } else {
        toast.info('All accounts in that file already exist');
      }
      if (result.errors.length > 0) {
        toast.warning(result.errors.slice(0, 2).map((e) => `Row ${e.row}: ${e.message}`).join(' '));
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
    onOpenChange(false);
    toast.info('Skipped setup - launch Guided Setup anytime from Overview or Settings.');
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const existing = existingAccountsQuery.data ?? [];
      const seen = new Set(existing.map((a) => `${a.name.trim().toLowerCase()}|${a.type}`));
      const pendingPayloads: Array<Record<string, unknown>> = [];

      // 1. Bank, Cash & Credit Cards
      for (const bank of banks) {
        const cleanName = bank.name.trim();
        if (!cleanName) continue;
        const type = bank.subType === 'credit-card' ? 'LIABILITY' : 'ASSET';
        const key = `${cleanName.toLowerCase()}|${type}`;
        if (seen.has(key)) continue;

        const parsedBal = Number.parseFloat(bank.balance.replace(/,/g, ''));
        const opening = Number.isFinite(parsedBal) ? Math.abs(parsedBal) : 0;
        seen.add(key);
        pendingPayloads.push({
          name: cleanName,
          type,
          subType: bank.subType,
          openingBalance: opening > 0 ? String(opening) : undefined,
        });
      }

      // 2. Suggested Ledgers (Income & Expense)
      const chosenLedgers = allLedgerOptions.filter((l) => selectedLedgerIds.includes(l.id));
      for (const ledger of chosenLedgers) {
        const key = `${ledger.name.trim().toLowerCase()}|${ledger.type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pendingPayloads.push({
          name: ledger.name.trim(),
          type: ledger.type,
          subType: ledger.subType,
        });
      }

      // 3. Optional Investments
      if (wantsInvestments === 'yes') {
        for (const inv of investments) {
          const cleanName = inv.name.trim();
          if (!cleanName) continue;
          const key = `${cleanName.toLowerCase()}|ASSET`;
          if (seen.has(key)) continue;

          const units = Number.parseFloat(inv.units || '1');
          const totalRupees = Number.parseFloat(inv.amount.replace(/,/g, ''));
          const safeUnits = Number.isFinite(units) && units > 0 ? units : 1;

          seen.add(key);
          pendingPayloads.push({
            name: cleanName,
            type: 'ASSET',
            subType: inv.subType,
            symbol: inv.symbol || null,
            units: safeUnits,
            openingBalance: Number.isFinite(totalRupees) && totalRupees > 0 ? String(totalRupees) : undefined,
          });
        }
      }

      // Create accounts with opening balances sequentially first so the shared Opening Balance
      // Equity account initializes cleanly once, then create remaining ledgers at low concurrency
      // so we never exhaust the backend connection pool.
      const withOpening = pendingPayloads.filter((payload) => Boolean(payload.openingBalance));
      const withoutOpening = pendingPayloads.filter((payload) => !payload.openingBalance);

      for (const payload of withOpening) {
        await api.post('/accounts', payload);
      }

      const CONCURRENCY = 2;
      for (let i = 0; i < withoutOpening.length; i += CONCURRENCY) {
        const batch = withoutOpening.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map((payload) => api.post('/accounts', payload)));
      }
      const createdCount = pendingPayloads.length;

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['categories'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['networth'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);

      writeWebOnboarded(true);
      toast.success(
        createdCount > 0
          ? `Ledger ready - created ${createdCount} account${createdCount === 1 ? '' : 's'}`
          : 'Setup completed',
      );
      onOpenChange(false);
      onCompleted?.();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(msg ?? 'Could not finish setup. Check fields and try again.');
    } finally {
      setSaving(false);
    }
  };

  const goStep = (idx: number) => {
    if (idx < 0 || idx >= activeSteps.length) return;
    setStepIdx(idx);
  };

  const chooseSetupMode = (mode: SetupMode, advance = false) => {
    setSetupMode(mode);
    if (advance) {
      setStepIdx(1);
    }
  };

  const totalLiquidEstimate = banks.reduce((sum, b) => {
    const v = Number.parseFloat(b.balance.replace(/,/g, ''));
    if (!Number.isFinite(v)) return sum;
    return b.subType === 'credit-card' ? sum - Math.abs(v) : sum + Math.abs(v);
  }, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[min(780px,96vw)] max-w-3xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border/80 bg-surface/65 px-6 py-4 pr-12 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="ft-orb flex h-8 w-8 items-center justify-center text-white">
                <Compass className="h-4 w-4" />
              </span>
              <div>
                <DialogTitle className="text-base font-bold">Guided Workspace Setup</DialogTitle>
                <DialogDescription className="text-xs">
                  Step {stepIdx + 1} of {activeSteps.length} · Skip any step or finish anytime
                </DialogDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-muted-foreground hover:text-foreground"
              onClick={handleSkipAll}
            >
              Skip &amp; do later
            </Button>
          </div>

          <div className="scrollbar-hide mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {activeSteps.map((s, idx) => {
              const Icon = s.icon;
              const active = idx === stepIdx;
              const done = idx < stepIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goStep(idx)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-primary/40 bg-primary-soft text-primary-strong font-semibold'
                      : done
                        ? 'border-success/30 bg-success/10 text-success'
                        : 'border-border/70 bg-card/70 text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3 w-3" />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        </DialogHeader>

        <div className="max-h-[60dvh] overflow-y-auto px-6 py-5">
          {currentStep.id === 'template' ? (
            <div className="space-y-5">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">How would you like to set up?</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Set up step-by-step using a starter pack, start blank, or import accounts directly from Excel / CSV.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => chooseSetupMode('guided')}
                  className={cn(
                    'ft-card flex items-start gap-3 p-4 text-left transition-all',
                    setupMode === 'guided' ? 'border-primary ring-2 ring-primary/20' : 'hover:border-border-strong',
                  )}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
                    <Compass className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[13.5px] font-semibold text-foreground">Step-by-step setup</p>
                      {setupMode === 'guided' && (
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary-strong">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Pick a starter preset or blank slate, add balances, categories &amp; holdings.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => chooseSetupMode('import', true)}
                  className={cn(
                    'ft-card flex items-start gap-3 p-4 text-left transition-all',
                    setupMode === 'import' ? 'border-primary ring-2 ring-primary/20' : 'hover:border-border-strong',
                  )}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-strong text-foreground">
                    <FileSpreadsheet className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[13.5px] font-semibold text-foreground">Import Excel / CSV</p>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Already keep accounts in a sheet? Upload .xlsx/.csv or grab a sample sheet.
                    </p>
                  </div>
                </button>
              </div>

              {setupMode === 'guided' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-semibold text-foreground">Pre-fill with a starter preset</p>
                      <p className="text-[11.5px] text-muted-foreground">
                        Pre-populates suggested accounts &amp; ledgers below - fully editable in the next steps.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedTemplateId === 'custom' ? 'default' : 'outline'}
                      className="h-7 text-[11.5px]"
                      onClick={() => applyTemplate('custom')}
                    >
                      {selectedTemplateId === 'custom' ? (
                        <>
                          <Check className="mr-1 h-3 w-3" /> Blank slate selected
                        </>
                      ) : (
                        'Start blank instead'
                      )}
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {STARTER_TEMPLATES.map((pack) => {
                      const selected = selectedTemplateId === pack.id;
                      return (
                        <button
                          key={pack.id}
                          type="button"
                          onClick={() => applyTemplate(pack.id)}
                          className={cn(
                            'ft-card flex flex-col justify-between gap-2.5 p-4 text-left transition-all',
                            selected ? 'border-primary ring-2 ring-primary/20' : 'hover:border-border-strong',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-semibold text-foreground">{pack.name}</p>
                              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{pack.tagline}</p>
                            </div>
                            {selected && (
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {pack.accounts.map((acc) => (
                              <span
                                key={acc.name}
                                className="rounded-md bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground"
                              >
                                {acc.name}
                              </span>
                            ))}
                            <span className="rounded-md bg-primary-soft/60 px-2 py-0.5 font-mono text-[10.5px] text-primary-strong">
                              +{pack.ledgerIds.length} ledgers
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {currentStep.id === 'accounts' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">Your bank, cash &amp; card accounts</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tell us your account names and current balances (optional - enter 0 or leave blank to set later).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Quick add:</span>
                {BANK_SUGGESTIONS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => addBankRow(item.label, item.subType)}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary/45 hover:bg-primary-soft/40"
                  >
                    <Plus className="h-3 w-3 text-primary" />
                    {item.label}
                  </button>
                ))}
              </div>

              {banks.length > 0 && (
                <div className="space-y-2">
                  {banks.map((bank) => (
                    <div
                      key={bank.key}
                      className="grid grid-cols-1 gap-2 rounded-[16px] border border-border/80 bg-surface/65 p-3 sm:grid-cols-[1.3fr_0.9fr_0.9fr_auto] sm:items-center"
                    >
                      <Input
                        aria-label="Account name"
                        value={bank.name}
                        onChange={(e) =>
                          setBanks((prev) => prev.map((b) => (b.key === bank.key ? { ...b, name: e.target.value } : b)))
                        }
                        placeholder="Account name"
                        className="h-9 bg-card"
                      />
                      <Select
                        value={bank.subType}
                        onValueChange={(value) =>
                          setBanks((prev) =>
                            prev.map((b) =>
                              b.key === bank.key ? { ...b, subType: value as OnboardingBankDraft['subType'] } : b,
                            ),
                          )
                        }
                      >
                        <SelectTrigger className="h-9 bg-card">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="savings">Savings</SelectItem>
                          <SelectItem value="current">Current</SelectItem>
                          <SelectItem value="wallet">Wallet</SelectItem>
                          <SelectItem value="cash">Cash</SelectItem>
                          <SelectItem value="credit-card">Credit Card</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        aria-label="Current balance in rupees"
                        type="number"
                        step="0.01"
                        value={bank.balance}
                        onChange={(e) =>
                          setBanks((prev) => prev.map((b) => (b.key === bank.key ? { ...b, balance: e.target.value } : b)))
                        }
                        placeholder={bank.subType === 'credit-card' ? '₹ owed (0)' : '₹ balance (0)'}
                        className="h-9 bg-card text-right tabular-nums"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${bank.name}`}
                        onClick={() => setBanks((prev) => prev.filter((b) => b.key !== bank.key))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 rounded-[16px] border border-dashed border-border p-3 sm:grid-cols-[1.3fr_0.9fr_0.9fr_auto] sm:items-end">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Account name</Label>
                  <Input
                    value={newBankName}
                    onChange={(e) => setNewBankName(e.target.value)}
                    placeholder="e.g. Axis Salary Account"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Type</Label>
                  <Select
                    value={newBankType}
                    onValueChange={(value) => setNewBankType(value as OnboardingBankDraft['subType'])}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="savings">Savings</SelectItem>
                      <SelectItem value="current">Current</SelectItem>
                      <SelectItem value="wallet">Wallet</SelectItem>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="credit-card">Credit Card</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Balance (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={newBankBalance}
                    onChange={(e) => setNewBankBalance(e.target.value)}
                    placeholder="0"
                    className="h-9 text-right tabular-nums"
                  />
                </div>
                <Button type="button" size="sm" variant="secondary" className="h-9 gap-1" onClick={() => addBankRow()}>
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>
              </div>
            </div>
          ) : null}

          {currentStep.id === 'ledgers' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-foreground">Create suggested income &amp; expense ledgers?</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Common categories like Salary, Food &amp; Dining, Groceries, Rent, and Utilities keep reports organized from day one.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => setSelectedLedgerIds(allLedgerOptions.map((l) => l.id))}
                  >
                    Select all
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-[11px]"
                    onClick={() => setSelectedLedgerIds([])}
                  >
                    Skip all
                  </Button>
                </div>
              </div>

              {(['Income', 'Food & Daily', 'Bills & Life', 'Custom'] as const).map((group) => {
                const items = allLedgerOptions.filter((l) => l.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} className="space-y-2">
                    <p className="eyebrow">{group}</p>
                    <div className="flex flex-wrap gap-2">
                      {items.map((item) => {
                        const checked = selectedLedgerIds.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleLedger(item.id)}
                            aria-pressed={checked}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                              checked
                                ? 'border-primary/45 bg-primary-soft text-primary-strong'
                                : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {checked ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 opacity-60" />}
                            <span>{item.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-dashed border-border p-3">
                <Input
                  value={customLedgerName}
                  onChange={(e) => setCustomLedgerName(e.target.value)}
                  placeholder="Add custom ledger (e.g. Pets, Freelance Design)"
                  className="h-9 flex-1 min-w-[180px]"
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
                  <SelectTrigger className="h-9 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EXPENSE">Expense</SelectItem>
                    <SelectItem value="INCOME">Income</SelectItem>
                    <SelectItem value="ASSET">Asset</SelectItem>
                    <SelectItem value="LIABILITY">Liability</SelectItem>
                    <SelectItem value="EQUITY">Equity</SelectItem>
                  </SelectContent>
                </Select>
                <Button type="button" size="sm" variant="secondary" className="h-9" onClick={addCustomLedger}>
                  Add
                </Button>
              </div>
            </div>
          ) : null}

          {currentStep.id === 'investments' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">Do you want to add investments now?</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Track stocks, mutual funds, FDs, gold, or crypto right alongside cash - or skip and add later from the Investments tab.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setWantsInvestments('yes')}
                  className={cn(
                    'ft-card flex items-center gap-3 p-4 text-left',
                    wantsInvestments === 'yes' ? 'border-primary ring-2 ring-primary/20' : '',
                  )}
                >
                  <span className="ft-orb flex h-9 w-9 items-center justify-center text-white">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Yes, add holdings now</p>
                    <p className="text-xs text-muted-foreground">Stocks, mutual funds, gold, or deposits</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setWantsInvestments('skip')}
                  className={cn(
                    'ft-card flex items-center gap-3 p-4 text-left',
                    wantsInvestments === 'skip' ? 'border-primary ring-2 ring-primary/20' : '',
                  )}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Skip &amp; add later</p>
                    <p className="text-xs text-muted-foreground">Keep onboarding fast for now</p>
                  </div>
                </button>
              </div>

              {wantsInvestments === 'yes' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Examples:</span>
                    {INVESTMENT_SUGGESTIONS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => addInvestmentRow(preset)}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/45"
                      >
                        <Plus className="h-3 w-3 text-primary" />
                        {preset.name}
                      </button>
                    ))}
                  </div>

                  {investments.length > 0 && (
                    <div className="space-y-2">
                      {investments.map((inv) => {
                        const u = Number.parseFloat(inv.units || '0');
                        const amt = Number.parseFloat((inv.amount || '0').replace(/,/g, ''));
                        const computedUnitPrice = u > 0 && amt > 0 ? (amt / u).toFixed(2) : '';
                        return (
                          <div
                            key={inv.key}
                            className="grid grid-cols-1 gap-2 rounded-[16px] border border-border/80 bg-surface/65 p-3 sm:grid-cols-[1.1fr_0.8fr_0.65fr_0.75fr_0.75fr_auto] sm:items-center"
                          >
                            <Input
                              value={inv.name}
                              onChange={(e) =>
                                setInvestments((prev) => prev.map((x) => (x.key === inv.key ? { ...x, name: e.target.value } : x)))
                              }
                              placeholder="Holding name"
                              className="h-9 bg-card"
                            />
                            <Input
                              value={inv.symbol}
                              onChange={(e) =>
                                setInvestments((prev) =>
                                  prev.map((x) => (x.key === inv.key ? { ...x, symbol: e.target.value.toUpperCase() } : x)),
                                )
                              }
                              placeholder="Symbol (opt)"
                              className="h-9 bg-card font-mono text-xs"
                            />
                            <Input
                              type="number"
                              step="any"
                              value={inv.units}
                              onChange={(e) =>
                                setInvestments((prev) => prev.map((x) => (x.key === inv.key ? { ...x, units: e.target.value } : x)))
                              }
                              placeholder="Units"
                              className="h-9 bg-card text-right tabular-nums"
                            />
                            <Input
                              type="number"
                              step="0.01"
                              value={inv.amount}
                              onChange={(e) =>
                                setInvestments((prev) =>
                                  prev.map((x) => (x.key === inv.key ? { ...x, amount: e.target.value } : x)),
                                )
                              }
                              placeholder="₹ amount"
                              className="h-9 bg-card text-right tabular-nums"
                            />
                            <Input
                              type="text"
                              readOnly
                              disabled
                              value={computedUnitPrice ? `₹${computedUnitPrice}/u` : ''}
                              placeholder="₹ price/u"
                              title="Computed automatically: Amount / Units"
                              className="h-9 bg-muted/60 text-right tabular-nums text-muted-foreground"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Remove ${inv.name}`}
                              onClick={() => setInvestments((prev) => prev.filter((x) => x.key !== inv.key))}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 rounded-[16px] border border-dashed border-border p-3 sm:grid-cols-[1.1fr_0.85fr_0.65fr_0.75fr_0.75fr_auto] sm:items-end">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Name</Label>
                      <Input value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="e.g. Parag Parikh Flexi Cap" className="h-9" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Type</Label>
                      <Select value={invType} onValueChange={(v) => setInvType(v as OnboardingInvestmentDraft['subType'])}>
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mutual-fund">Mutual Fund</SelectItem>
                          <SelectItem value="stock">Stock</SelectItem>
                          <SelectItem value="etf">ETF</SelectItem>
                          <SelectItem value="bond">Bond / FD</SelectItem>
                          <SelectItem value="gold">Gold</SelectItem>
                          <SelectItem value="crypto">Crypto</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Units</Label>
                      <Input type="number" step="any" value={invUnits} onChange={(e) => setInvUnits(e.target.value)} placeholder="1" className="h-9 text-right tabular-nums" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Amount (₹)</Label>
                      <Input type="number" step="0.01" value={invAmount} onChange={(e) => setInvAmount(e.target.value)} placeholder="0" className="h-9 text-right tabular-nums" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Price/unit</Label>
                      <Input
                        type="text"
                        readOnly
                        disabled
                        value={(() => {
                          const u = Number.parseFloat(invUnits || '0');
                          const amt = Number.parseFloat(invAmount || '0');
                          return u > 0 && amt > 0 ? `₹${(amt / u).toFixed(2)}` : '';
                        })()}
                        placeholder="Auto"
                        className="h-9 bg-muted/60 text-right tabular-nums text-muted-foreground"
                      />
                    </div>
                    <Button type="button" size="sm" variant="secondary" className="h-9 gap-1" onClick={() => addInvestmentRow()}>
                      <Plus className="h-3.5 w-3.5" /> Add
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {currentStep.id === 'import' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">Import accounts from Excel or CSV</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Download our formatted Excel template or a ready-made starter sheet, fill your opening balances, and upload it right here.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="ft-card flex flex-col justify-between gap-3 p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">1. Download a template</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Blank Excel workbook with Group dropdowns, or pre-filled CSV starter templates.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={downloadingTemplate}
                      onClick={() => void downloadExcelTemplate()}
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      {downloadingTemplate ? 'Preparing…' : 'Blank Excel (.xlsx)'}
                    </Button>
                    {STARTER_TEMPLATES.slice(0, 2).map((pack) => (
                      <Button
                        key={pack.id}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="border border-border/70 text-xs"
                        onClick={() => downloadStarterCsv(pack.id)}
                      >
                        <Download className="mr-1 h-3 w-3" />
                        {pack.name} CSV
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="ft-card flex flex-col justify-between gap-3 p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">2. Upload Excel or CSV</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Columns: Name, Group (Asset / Liability / Income / Expense), Type, Opening balance.
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImportFile(file);
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="cta"
                    disabled={importAccounts.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {importAccounts.isPending ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {importAccounts.isPending ? 'Importing…' : 'Upload .xlsx / .csv'}
                  </Button>
                </div>
              </div>

              {importSummary && (
                <div className="rounded-[16px] border border-success/30 bg-success/10 px-4 py-3 text-xs text-foreground">
                  Imported <strong>{importSummary.created}</strong> accounts ({importSummary.skipped} already existed) from {importSummary.source}.
                </div>
              )}
            </div>
          ) : null}

          {currentStep.id === 'review' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">Ready to launch your ledger</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Review what will be created below. Existing accounts with matching names are safely skipped.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="ft-card p-4">
                  <p className="eyebrow">Bank &amp; Cash</p>
                  <p className="mt-1.5 text-xl font-bold text-foreground tabular-nums">{banks.length}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Net starting: {formatINR(totalLiquidEstimate * 100)}
                  </p>
                </div>
                <div className="ft-card p-4">
                  <p className="eyebrow">Suggested Ledgers</p>
                  <p className="mt-1.5 text-xl font-bold text-foreground tabular-nums">{selectedLedgerIds.length}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Income &amp; expense heads</p>
                </div>
                <div className="ft-card p-4">
                  <p className="eyebrow">Investments</p>
                  <p className="mt-1.5 text-xl font-bold text-foreground tabular-nums">
                    {wantsInvestments === 'yes' ? investments.length : 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {wantsInvestments === 'yes' ? 'Queued to create' : 'Skipped for later'}
                  </p>
                </div>
              </div>

              {importSummary && (
                <p className="text-xs text-success">
                  Plus {importSummary.created} account{importSummary.created === 1 ? '' : 's'} already imported from {importSummary.source}.
                </p>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-surface/65 px-6 py-3.5">
          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={() => goStep(stepIdx - 1)}>
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                Back
              </Button>
            )}
            {currentStep.id !== 'review' && currentStep.id !== 'import' && (
              <Button type="button" variant="ghost" size="sm" onClick={() => goStep(stepIdx + 1)}>
                Skip step
              </Button>
            )}
          </div>

          {currentStep.id === 'import' ? (
            <Button
              type="button"
              variant="cta"
              size="sm"
              onClick={() => {
                writeWebOnboarded(true);
                onOpenChange(false);
                onCompleted?.();
              }}
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              {importSummary ? 'Done & launch fynd.money' : 'Finish for now'}
            </Button>
          ) : currentStep.id === 'review' ? (
            <Button type="button" variant="cta" size="sm" disabled={saving} onClick={() => void handleFinish()}>
              {saving ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Setting up…
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  Create ledger &amp; start
                </>
              )}
            </Button>
          ) : (
            <Button type="button" variant="cta" size="sm" onClick={() => goStep(stepIdx + 1)}>
              Next step
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
