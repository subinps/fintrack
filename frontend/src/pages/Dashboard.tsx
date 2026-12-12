import { useState, useEffect, Suspense, lazy, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ErrorBoundary } from '../components/system/ErrorBoundary';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import {
  ArrowLeftRight,
  ArrowRight,
  BadgeCheck,
  BadgeIndianRupee,
  BarChart3,
  Bot,
  Compass,
  CreditCard,
  Eye,
  EyeOff,
  Landmark,
  LineChart,
  ListTree,
  LogOut,
  Repeat,
  Menu,
  PiggyBank,
  ReceiptText,
  Search,
  Sparkles,
  Target,
  Trash2,
  UserRound,
  Users,
  Zap,
} from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { ThemeToggle } from '../components/ThemeToggle';
import { NotificationBell } from '../components/NotificationBell';
import { CommandPalette } from '../components/CommandPalette';
import { JUMP_TABS, resolveShortcut } from '../lib/shortcuts';
import { ShortcutSheet } from '../components/system/ShortcutSheet';
import { openPageHelp } from '../components/system/PageGuide';
import { PAGE_HELP } from '../lib/page-help';
import {
  PRIVACY_CHANGED_EVENT,
  WORKSPACE_PREFS_EVENT,
  isWebTabEnabled,
  readPrivacyMode,
  readWorkspacePrefs,
  requestOverviewCustomise,
  writePrivacyMode,
  type WebWorkspacePrefs,
} from '../lib/ui-prefs';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { cn } from '@/lib/utils';

// Lazy load tabs
const OverviewTab = lazy(() => import('../components/OverviewTab').then(module => ({ default: module.OverviewTab })));
const InvestmentsTab = lazy(() => import('../components/InvestmentsTab').then(module => ({ default: module.InvestmentsTab })));
const BankAccountsTab = lazy(() => import('../components/BankAccountsTab').then(module => ({ default: module.BankAccountsTab })));
const DebtsTab = lazy(() => import('../components/DebtsTab').then(module => ({ default: module.DebtsTab })));
const TransactionsTab = lazy(() => import('../components/TransactionsTab').then(module => ({ default: module.TransactionsTab })));
const ProfileTab = lazy(() => import('../components/ProfileTab').then(module => ({ default: module.ProfileTab })));
const IncomeExpenseTab = lazy(() => import('../components/IncomeExpenseTab').then(module => ({ default: module.IncomeExpenseTab })));
const ChartOfAccountsTab = lazy(() => import('../components/ChartOfAccountsTab').then(module => ({ default: module.ChartOfAccountsTab })));
const TrashTab = lazy(() => import('../components/TrashTab').then(module => ({ default: module.TrashTab })));
const RecurringTab = lazy(() => import('../components/RecurringTab').then(module => ({ default: module.RecurringTab })));
const BudgetsTab = lazy(() => import('../components/BudgetsTab').then(module => ({ default: module.BudgetsTab })));
const GoalsTab = lazy(() => import('../components/GoalsTab').then(module => ({ default: module.GoalsTab })));
const ConnectAiTab = lazy(() => import('../components/ConnectAiTab').then(module => ({ default: module.ConnectAiTab })));
const AiAgentTab = lazy(() => import('../components/AiAgentTab').then(module => ({ default: module.AiAgentTab })));
const AiAgentWorkspace = lazy(() => import('../components/AiAgentTab').then(module => ({ default: module.AiAgentWorkspace })));
const AutomationsTab = lazy(() => import('../components/AutomationsTab').then(module => ({ default: module.AutomationsTab })));
const SplitsTab = lazy(() => import('../components/SplitsTab').then(module => ({ default: module.SplitsTab })));
const ReconcileTab = lazy(() => import('../components/ReconcileTab').then(module => ({ default: module.ReconcileTab })));
const ReportsTab = lazy(() => import('../components/ReportsTab').then(module => ({ default: module.ReportsTab })));
const TaxTab = lazy(() => import('../components/TaxTab').then(module => ({ default: module.TaxTab })));
const InsightsTab = lazy(() => import('../components/InsightsTab').then(module => ({ default: module.InsightsTab })));

const navigation = [
  {
    group: 'Position',
    items: [
      { id: 'overview', label: 'Overview', icon: Compass, hint: 'Net worth, allocation, momentum' },
      { id: 'income-expense', label: 'Income & Expenses', icon: ArrowLeftRight, hint: 'Cash in against cash out' },
      { id: 'budgets', label: 'Budgets', icon: Target, hint: 'Income split, weekly spine, line limits' },
      { id: 'goals', label: 'Goals', icon: PiggyBank, hint: 'Savings targets and contributions' },
      { id: 'investments', label: 'Investments', icon: LineChart, hint: 'Holdings and market value' },
      { id: 'accounts', label: 'Bank & Cash', icon: Landmark, hint: 'Liquid balances' },
      { id: 'insights', label: 'Insights', icon: Sparkles, hint: 'Savings, runway, digest' },
    ],
  },
  {
    group: 'Ledger',
    items: [
      { id: 'transactions', label: 'Transactions', icon: ReceiptText, hint: 'Every posted entry' },
      { id: 'reconcile', label: 'Reconcile', icon: BadgeCheck, hint: 'Match the bank statement' },
      { id: 'recurring', label: 'Recurring', icon: Repeat, hint: 'Scheduled money and forecasts' },
      { id: 'automations', label: 'Automations', icon: Zap, hint: 'Scripts that post for you' },
      { id: 'chart-of-accounts', label: 'Chart of Accounts', icon: ListTree, hint: 'The account tree' },
      { id: 'trash', label: 'Trash', icon: Trash2, hint: 'Voided entries you can restore' },
    ],
  },
  {
    group: 'Commitments',
    items: [
      { id: 'debts', label: 'Debts', icon: CreditCard, hint: 'Owed and owed to you' },
      { id: 'shared', label: 'Shared', icon: Users, hint: 'Split expenses and settle up' },
    ],
  },
  {
    group: 'Books',
    items: [
      { id: 'reports', label: 'Reports', icon: BarChart3, hint: 'P&L, balance sheet, cash flow' },
      { id: 'tax', label: 'Tax', icon: BadgeIndianRupee, hint: 'Estimates, deductions, advance tax' },
    ],
  },
  {
    group: 'Account',
    items: [
      { id: 'ai-agent', label: 'FinTrack AI', icon: Bot, hint: 'In-house assistant with BYOK' },
      { id: 'connect-ai', label: 'Connect AI', icon: Sparkles, hint: 'Keys, drafts and activity' },
      { id: 'profile', label: 'Settings', icon: UserRound, hint: 'Workspace, appearance, security & data' },
    ],
  },
];

const navItems = navigation.flatMap((group) => group.items);

const keyByTab = Object.fromEntries(Object.entries(JUMP_TABS).map(([key, id]) => [id, key]));

function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <div className="relative flex h-9 w-9 items-center justify-center rounded-panel border border-primary/25 bg-primary-soft">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-primary" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.25" opacity="0.5" />
          <path d="M15.8 8.2 13.2 13.2 8.2 15.8l2.6-5z" fill="currentColor" />
          <circle cx="12" cy="12" r="1.4" fill="hsl(var(--card))" />
        </svg>
        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-chart-3" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-1 whitespace-nowrap">
        <span className="block text-[15px] font-semibold leading-[1.25] tracking-[-0.02em] text-foreground">FinTrack</span>
        <span className="hidden font-mono text-[9px] uppercase leading-[1.4] tracking-[0.18em] text-muted-foreground sm:block">
          Private ledger
        </span>
      </div>
    </div>
  );
}

function NavButton({
  item,
  active,
  onSelect,
  compact = false,
  pillLayoutId,
}: {
  item: (typeof navItems)[number];
  active: boolean;
  onSelect: (id: string) => void;
  compact?: boolean;
  pillLayoutId?: string;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex w-full items-center gap-3 overflow-hidden rounded-control px-3 text-left transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
        compact ? 'min-h-11 py-2.5' : 'min-h-10 py-2',
        active
          ? 'text-primary-strong'
          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
      )}
    >
      {active ? (
        <motion.span
          layoutId={pillLayoutId}
          aria-hidden="true"
          transition={{ type: 'spring', stiffness: 360, damping: 32 }}
          className="absolute inset-0 rounded-control bg-primary-soft shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.18)]"
        />
      ) : null}
      <Icon className={cn('relative z-10 h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105', active ? 'text-primary-strong' : 'text-muted-foreground/80 group-hover:text-foreground')} />
      <span className="relative z-10 truncate text-[13px] font-medium">{item.label}</span>
      {active && <span className="relative z-10 ml-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />}
    </button>
  );
}

export function Dashboard() {
  const { logout, user } = useAuth();
  const [activeTab, setActiveTab] = useState(() => {
    try {
      return localStorage.getItem('fintrack:landing') || 'overview';
    } catch {
      return 'overview';
    }
  });
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [workspacePrefs, setWorkspacePrefs] = useState<WebWorkspacePrefs>(() => readWorkspacePrefs());
  const [privacyMode, setPrivacyMode] = useState<boolean>(() => readPrivacyMode());
  const [pendingTransaction, setPendingTransaction] = useState(false);
  const [entryReturnTab, setEntryReturnTab] = useState<string | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [pendingReport, setPendingReport] = useState<{ id: string; at: number } | null>(null);
  const [pendingAccountType, setPendingAccountType] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const reduceMotion = useReducedMotion();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isTablet = useMediaQuery('(min-width: 768px)');
  const jumpRef = useRef<{ until: number } | null>(null);

  useEffect(() => {
    const onWorkspace = (event: Event) => {
      const detail = (event as CustomEvent<WebWorkspacePrefs>).detail;
      setWorkspacePrefs(detail ?? readWorkspacePrefs());
    };
    const onPrivacy = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      setPrivacyMode(typeof detail === 'boolean' ? detail : readPrivacyMode());
    };
    window.addEventListener(WORKSPACE_PREFS_EVENT, onWorkspace);
    window.addEventListener(PRIVACY_CHANGED_EVENT, onPrivacy);
    return () => {
      window.removeEventListener(WORKSPACE_PREFS_EVENT, onWorkspace);
      window.removeEventListener(PRIVACY_CHANGED_EVENT, onPrivacy);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'profile' && !isWebTabEnabled(activeTab, workspacePrefs)) {
      setActiveTab('overview');
    }
  }, [activeTab, workspacePrefs]);

  const visibleNavigation = navigation
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isWebTabEnabled(item.id, workspacePrefs)),
    }))
    .filter((group) => group.items.length > 0);
  const visibleNavItems = visibleNavigation.flatMap((group) => group.items);
  const visiblePaletteSections = visibleNavItems.map((item) => ({
    id: item.id,
    label: item.label,
    hint: item.hint,
    key: keyByTab[item.id],
  }));

  const activeItem = navItems.find((item) => item.id === activeTab) ?? navItems[0];
  const initials = (user?.name || user?.email || 'FT')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const handleLogout = () => {
    logout();
    setLogoutOpen(false);
  };

  const handleNavigate = (id: string) => {
    setActiveTab(id);
    setMobileNavOpen(false);
  };

  const openNewTransaction = () => {
    setPendingTransaction(true);
    setEntryReturnTab(activeTab === 'transactions' ? null : activeTab);
    setActiveTab('transactions');
    setMobileNavOpen(false);
  };

  const handleEntryDismissed = () => {
    if (entryReturnTab && entryReturnTab !== 'transactions') setActiveTab(entryReturnTab);
    setEntryReturnTab(null);
  };

  const openTransactionById = (id: number) => {
    setActiveTab('transactions');
    setMobileNavOpen(false);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tx', String(id));
        return next;
      },
      { replace: true }
    );
  };

  const openReport = (report: string) => {
    setPendingReport({ id: report, at: Date.now() });
    setActiveTab('reports');
    setMobileNavOpen(false);
  };

  const openAccount = (subType: string) => {
    setPendingAccountType(subType);
    setActiveTab('accounts');
    setMobileNavOpen(false);
  };

  const openPalette = () => {
    setShortcutsOpen(false);
    setPaletteOpen(true);
  };

  useEffect(() => {
    // Notification and mail deep links carry the destination tab (/?tab=shared, ?tab=budgets).
    const tab = searchParams.get('tab');
    if (tab && navItems.some((item) => item.id === tab)) setActiveTab(tab);
    if (searchParams.get('tx')) setActiveTab('transactions');
  }, [searchParams]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

      // Our two overlays toggle themselves shut; any other dialog swallows every shortcut.
      const otherDialog =
        document.querySelector(
          '[role="dialog"][data-state="open"]:not([data-dialog-id="shortcut-sheet"]):not([data-dialog-id="command-palette"]), [role="alertdialog"][data-state="open"]'
        ) != null;
      const ownOverlay = document.querySelector('[data-dialog-id="shortcut-sheet"][data-state="open"], [data-dialog-id="command-palette"][data-state="open"]') != null;

      const action = resolveShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        defaultPrevented: event.defaultPrevented,
        typing,
        ownOverlay,
        otherDialog,
        jumpArmed: jumpRef.current !== null && Date.now() <= jumpRef.current.until,
      });
      jumpRef.current = null;
      if (action.type === 'none') return;
      event.preventDefault();

      switch (action.type) {
        case 'toggle-search':
          setShortcutsOpen(false);
          setPaletteOpen((previous) => !previous);
          break;
        case 'open-search':
          setShortcutsOpen(false);
          setPaletteOpen(true);
          break;
        case 'toggle-shortcuts':
          setPaletteOpen(false);
          setShortcutsOpen((previous) => !previous);
          break;
        case 'page-help': {
          const helpKey = activeTabRef.current as keyof typeof PAGE_HELP;
          if (helpKey in PAGE_HELP) openPageHelp(helpKey);
          break;
        }
        case 'new-transaction': {
          const from = activeTabRef.current;
          setEntryReturnTab(from === 'transactions' ? null : from);
          setPendingTransaction(true);
          setActiveTab('transactions');
          break;
        }
        case 'jump':
          setActiveTab(action.tab);
          setMobileNavOpen(false);
          break;
        case 'arm-jump':
          jumpRef.current = { until: Date.now() + 1600 };
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const TabLoading = () => (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="space-y-3">
        <div className="h-3 w-32 rounded-sm shimmer" />
        <div className="h-9 w-80 max-w-full rounded-control shimmer" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-panel border border-border bg-card p-5">
            <div className="h-2.5 w-20 rounded-sm shimmer" />
            <div className="mt-4 h-6 w-32 rounded-sm shimmer" />
          </div>
        ))}
      </div>
      <div className="h-72 rounded-panel border border-border bg-card shimmer" />
      <span className="sr-only">Loading {activeItem.label}</span>
    </div>
  );

  const sidebar = (compact = false) => (
    <LayoutGroup id={compact ? 'nav-mobile' : 'nav-desktop'}>
      <nav aria-label="Primary" className="flex shrink-0 flex-col gap-5 pr-1">
        {visibleNavigation.map((group) => (
          <div key={group.group}>
            <p className="eyebrow mb-2 px-3">{group.group}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={activeTab === item.id}
                  onSelect={handleNavigate}
                  compact={compact}
                  pillLayoutId={compact ? 'nav-pill-mobile' : 'nav-pill-desktop'}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>
    </LayoutGroup>
  );

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lifted focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <div className="lg:grid lg:grid-cols-[252px_minmax(0,1fr)] xl:grid-cols-[272px_minmax(0,1fr)]">
        {/* Desktop rail */}
        {isDesktop && (
        <aside className="sticky top-0 flex h-screen flex-col gap-6 overflow-y-auto border-r border-border bg-card px-3 pb-4 pt-5">
          <div className="px-2">
            <Brand />
          </div>
          {sidebar()}
          <div className="mt-auto space-y-3 border-t border-border pt-4">
            <div className="rounded-panel border border-border bg-surface px-3 py-2.5">
              <div className="flex items-center justify-between">
                <span className="eyebrow">Session</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  Active
                </span>
              </div>
              <p className="mt-1.5 truncate text-[12px] font-medium text-foreground">{user?.name || 'Signed in'}</p>
              <p className="truncate font-mono text-[10px] text-muted-foreground">{user?.email}</p>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setLogoutOpen(true)}
                aria-label="Sign out"
                className="ml-auto"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </aside>
        )}

        <div className="flex min-h-screen min-w-0 flex-col">
          {/* Top bar */}
          <header className="sticky top-0 z-40 border-b border-border bg-background">
            <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="icon-square lg:hidden" aria-label="Open navigation">
                    <Menu className="h-5 w-5" />
                    <span className="sr-only">Open navigation</span>
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="flex w-[19rem] flex-col overflow-y-auto border-border bg-card px-3 pb-6 pt-5">
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  {mobileNavOpen ? (
                    <>
                      <div className="mb-5 flex items-center px-1">
                        <Brand />
                      </div>
                      <aside aria-label="Primary" className="flex min-h-0 flex-1 flex-col">
                        {sidebar(true)}
                        <div className="mt-auto space-y-3 border-t border-border pt-4">
                          <div className="flex items-center gap-2 px-1">
                            <ThemeToggle />
                            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setLogoutOpen(true)}>
                              <LogOut className="h-4 w-4" />
                              Sign out
                            </Button>
                          </div>
                        </div>
                      </aside>
                    </>
                  ) : null}
                </SheetContent>
              </Sheet>

              <div className="flex min-w-0 items-center gap-2 lg:hidden">
                <Brand />
                {mobileNavOpen ? null : (
                  <>
                    <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-strong" />
                    <span className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                      {activeItem.label}
                    </span>
                  </>
                )}
              </div>

              <div className="hidden min-w-0 items-center gap-2 lg:flex">
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Workspace</span>
                <span aria-hidden="true" className="h-3 w-px bg-border-strong" />
                <span className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-foreground">
                  {activeItem.label}
                </span>
              </div>

              <div className="ml-auto flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={privacyMode ? 'Show balances' : 'Hide balances'}
                  title={privacyMode ? 'Show balances' : 'Hide balances (Privacy mode)'}
                  onClick={() => writePrivacyMode(!privacyMode)}
                  className={cn(privacyMode && 'bg-primary-soft text-primary-strong')}
                >
                  {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <NotificationBell />
                <button
                  type="button"
                  onClick={openPalette}
                  aria-label="Search pages and actions"
                  className="group hidden h-11 items-center gap-2 rounded-full border border-border bg-[hsl(var(--surface-header))] pl-3.5 pr-1.5 text-left text-[12px] text-muted-foreground transition-colors duration-150 hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:flex sm:w-52"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="truncate">Search workspace</span>
                  <kbd className="mono ml-auto rounded-sm border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted-foreground group-hover:border-border-strong">
                    ⌘K
                  </kbd>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="icon-square sm:hidden"
                  aria-label="Search"
                  onClick={openPalette}
                >
                  <Search className="h-[18px] w-[18px]" />
                </Button>
                {isTablet && (
                  <Button
                    size="sm"
                    variant="cta"
                    className="gap-1.5"
                    onClick={openNewTransaction}
                  >
                    New transaction
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                  </Button>
                )}
                <div className="hidden sm:block lg:hidden">
                  <ThemeToggle />
                </div>
                <div className="hidden items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-1 sm:flex lg:pr-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-[10px] font-semibold uppercase leading-none text-primary-strong">
                    {initials || 'FT'}
                  </span>
                  <span className="hidden max-w-[10rem] truncate text-[12px] font-medium leading-none text-foreground lg:block">
                    {user?.name || user?.email}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setLogoutOpen(true)}
                    aria-label="Sign out"
                    className="hidden lg:inline-flex"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
            <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
              <motion.div
                key={activeTab}
                initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.992 }}
                animate={reduceMotion ? undefined : { opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <Suspense fallback={<TabLoading />}>
                  <ErrorBoundary key={activeTab}>
                  {activeTab === 'overview' && (
                    <OverviewTab onNavigate={setActiveTab} onNewTransaction={openNewTransaction} />
                  )}
                  {activeTab === 'investments' && <InvestmentsTab />}
                  {activeTab === 'accounts' && <BankAccountsTab initialType={pendingAccountType} />}
                  {activeTab === 'chart-of-accounts' && <ChartOfAccountsTab />}
                  {activeTab === 'trash' && <TrashTab />}
                  {activeTab === 'debts' && <DebtsTab />}
                  {activeTab === 'shared' && <SplitsTab />}
                  {activeTab === 'transactions' && <TransactionsTab initialAddOpen={pendingTransaction} onInitialAddConsumed={() => setPendingTransaction(false)} onAddDismissed={handleEntryDismissed} />}
                  {activeTab === 'recurring' && <RecurringTab />}
                  {activeTab === 'automations' && <AutomationsTab />}
                  {activeTab === 'reconcile' && <ReconcileTab />}
                  {activeTab === 'reports' && <ReportsTab initialReport={pendingReport} />}
                  {activeTab === 'tax' && <TaxTab />}
                  {activeTab === 'insights' && <InsightsTab onNavigate={(tab) => setActiveTab(tab)} />}
                  {activeTab === 'budgets' && <BudgetsTab />}
                  {activeTab === 'goals' && <GoalsTab />}
                  {activeTab === 'ai-agent' && <AiAgentTab />}
                  {activeTab === 'connect-ai' && <ConnectAiTab />}
                  {activeTab === 'income-expense' && <IncomeExpenseTab />}
                  {activeTab === 'profile' && (
                    <ProfileTab
                      onOpenOverview={() => {
                        setActiveTab('overview');
                        requestOverviewCustomise();
                      }}
                    />
                  )}
                  </ErrorBoundary>
                </Suspense>
              </motion.div>
            </div>
          </main>

          <footer className="border-t border-border px-4 py-4 sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-3 sm:flex-row sm:gap-2">
              <span className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground">
                FinTrack · Self-hosted ledger
              </span>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-sm font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Keyboard shortcuts
                  <kbd className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none">?</kbd>
                </button>
                <span className="whitespace-nowrap font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground">
                  Data stays on your server
                </span>
              </div>
            </div>
          </footer>
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        sections={visiblePaletteSections}
        onNavigate={handleNavigate}
        onNewTransaction={openNewTransaction}
        onOpenReport={openReport}
        onOpenAccount={openAccount}
        onOpenTransaction={openTransactionById}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} sections={visiblePaletteSections} />

      {activeTab !== 'ai-agent' && workspacePrefs.modules.ai && workspacePrefs.showFloatingAi ? (
        <button
          type="button"
          onClick={() => setAiDrawerOpen(true)}
          aria-label="Open FinTrack AI Assistant"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary px-4 py-2.5 text-[13px] font-medium text-primary-foreground shadow-lifted transition-transform hover:scale-[1.03] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Bot className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">FinTrack AI</span>
        </button>
      ) : null}

      <Sheet open={aiDrawerOpen} onOpenChange={setAiDrawerOpen}>
        <SheetContent side="right" className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-[460px]">
          <SheetTitle className="sr-only">FinTrack AI Assistant</SheetTitle>
          <Suspense fallback={<TabLoading />}>
            <AiAgentWorkspace
              compact
              onExpandToTab={() => {
                setAiDrawerOpen(false);
                setActiveTab('ai-agent');
              }}
            />
          </Suspense>
        </SheetContent>
      </Sheet>

      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out of FinTrack?</AlertDialogTitle>
            <AlertDialogDescription>
              You will be returned to the sign-in screen. Your ledger stays on your server.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay signed in</AlertDialogCancel>
            <AlertDialogAction onClick={handleLogout}>Sign out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}
