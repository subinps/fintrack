import { useState, useEffect, Suspense, useRef, useCallback, useSyncExternalStore } from 'react';
import { lazyWithRetry } from '../lib/lazy-retry';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ErrorBoundary } from '../components/system/ErrorBoundary';
import { FinanceLoader } from '../components/system/FinanceLoader';
import { Button } from '@/components/ui/button';
import {
  ArrowLeftRight,
  ArrowRight,
  BadgeCheck,
  BadgeIndianRupee,
  BarChart3,
  Bot,
  ChevronDown,
  Compass,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  HelpCircle,
  Landmark,
  LayoutGrid,
  LineChart,
  ListTree,
  LogOut,
  Repeat,
  Menu,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronLeft,
  ChevronRight,
  PiggyBank,
  Plus,
  ReceiptText,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Smartphone,
  Target,
  Trash2,
  UserRound,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { ProfileSectionTab } from '../components/ProfileTab';
import { ThemeToggle } from '../components/ThemeToggle';
import { FeedbackPrompt } from '../components/FeedbackPrompt';
import { NotificationBell } from '../components/NotificationBell';
import { InstallAppBanner, IosInstallGuideDialog, usePwaInstall } from '../components/system/InstallAppPrompt';
import { useSplitInvites } from '../hooks/useSplits';
import { useBillingStatus } from '../hooks/useBilling';
import { TrialWelcomeModal } from '../components/TrialWelcomeModal';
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
  readRailCollapsed,
  readWorkspacePrefs,
  requestOverviewCustomise,
  writePrivacyMode,
  writeRailCollapsed,
  type WebWorkspacePrefs,
} from '../lib/ui-prefs';
import { AiAssistantMark, RadialThemeToggle, MOTION_EASE } from '../components/system/SurfacePrimitives';
import { getAiChatSnapshot, subscribeAiChat } from '../hooks/useAiAgent';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import { Wordmark } from '@/components/system/Wordmark';
import { setDocumentTitle } from '@/lib/page-meta';

// Lazy load tabs with stale-chunk recovery
const OverviewTab = lazyWithRetry(() => import('../components/OverviewTab').then(module => ({ default: module.OverviewTab })));
const InvestmentsTab = lazyWithRetry(() => import('../components/InvestmentsTab').then(module => ({ default: module.InvestmentsTab })));
const BankAccountsTab = lazyWithRetry(() => import('../components/BankAccountsTab').then(module => ({ default: module.BankAccountsTab })));
const DebtsTab = lazyWithRetry(() => import('../components/DebtsTab').then(module => ({ default: module.DebtsTab })));
const TransactionsTab = lazyWithRetry(() => import('../components/TransactionsTab').then(module => ({ default: module.TransactionsTab })));
const ProfileTab = lazyWithRetry(() => import('../components/ProfileTab').then(module => ({ default: module.ProfileTab })));
const BillingTab = lazyWithRetry(() => import('../components/BillingTab').then(module => ({ default: module.BillingTab })));
const IncomeExpenseTab = lazyWithRetry(() => import('../components/IncomeExpenseTab').then(module => ({ default: module.IncomeExpenseTab })));
const ChartOfAccountsTab = lazyWithRetry(() => import('../components/ChartOfAccountsTab').then(module => ({ default: module.ChartOfAccountsTab })));
const TrashTab = lazyWithRetry(() => import('../components/TrashTab').then(module => ({ default: module.TrashTab })));
const RecurringTab = lazyWithRetry(() => import('../components/RecurringTab').then(module => ({ default: module.RecurringTab })));
const BudgetsTab = lazyWithRetry(() => import('../components/BudgetsTab').then(module => ({ default: module.BudgetsTab })));
const GoalsTab = lazyWithRetry(() => import('../components/GoalsTab').then(module => ({ default: module.GoalsTab })));
const ConnectAiTab = lazyWithRetry(() => import('../components/ConnectAiTab').then(module => ({ default: module.ConnectAiTab })));
const AiAgentTab = lazyWithRetry(() => import('../components/AiAgentTab').then(module => ({ default: module.AiAgentTab })));
const AiAgentWorkspace = lazyWithRetry(() => import('../components/AiAgentTab').then(module => ({ default: module.AiAgentWorkspace })));
const AutomationsTab = lazyWithRetry(() => import('../components/AutomationsTab').then(module => ({ default: module.AutomationsTab })));
const SplitsTab = lazyWithRetry(() => import('../components/SplitsTab').then(module => ({ default: module.SplitsTab })));
const ReconcileTab = lazyWithRetry(() => import('../components/ReconcileTab').then(module => ({ default: module.ReconcileTab })));
const ReportsTab = lazyWithRetry(() => import('../components/ReportsTab').then(module => ({ default: module.ReportsTab })));
const TaxTab = lazyWithRetry(() => import('../components/TaxTab').then(module => ({ default: module.TaxTab })));
const InsightsTab = lazyWithRetry(() => import('../components/InsightsTab').then(module => ({ default: module.InsightsTab })));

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
      { id: 'ai-agent', label: 'fynd.money AI', icon: AiAssistantMark, hint: 'Chat & scan receipts with AI' },
      { id: 'connect-ai', label: 'Connect AI', icon: Sparkles, hint: 'Keys, drafts and activity' },
      { id: 'billing', label: 'Billing', icon: Wallet, hint: 'Plan, renewals & cancellation' },
      { id: 'profile', label: 'Settings', icon: UserRound, hint: 'Workspace, appearance, security & data' },
    ],
  },
];

const navItems = navigation.flatMap((group) => group.items);

const keyByTab = Object.fromEntries(Object.entries(JUMP_TABS).map(([key, id]) => [id, key]));

function Brand({ compact = false }: { compact?: boolean }) {
  return <Wordmark compact={compact} tagline="Private ledger" />;
}

function NavButton({
  item,
  active,
  onSelect,
  compact = false,
  collapsed = false,
  pillLayoutId,
  badge = 0,
}: {
  item: (typeof navItems)[number];
  active: boolean;
  onSelect: (id: string) => void;
  compact?: boolean;
  collapsed?: boolean;
  pillLayoutId?: string;
  badge?: number;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-label={badge > 0 ? `${item.label} (${badge} waiting)` : item.label}
      title={collapsed ? (badge > 0 ? `${item.label} (${badge} waiting)` : item.label) : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex w-full items-center overflow-hidden rounded-full text-left transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
        collapsed ? 'h-10 w-10 mx-auto justify-center px-0' : compact ? 'min-h-11 gap-3 px-3.5 py-2.5' : 'min-h-9 gap-2.5 px-3 py-1.5',
        active
          ? 'text-primary-strong'
          : 'text-muted-foreground hover:bg-surface-strong/75 hover:text-foreground'
      )}
    >
      {active ? (
        <motion.span
          layoutId={pillLayoutId}
          aria-hidden="true"
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="absolute inset-0 rounded-full bg-primary-soft shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.24)]"
        />
      ) : null}
      <Icon className={cn('relative z-10 h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105', active ? 'text-primary-strong' : 'text-muted-foreground group-hover:text-foreground')} />
      {collapsed && badge > 0 ? (
        <span className="absolute right-2 top-2 z-10 h-2 w-2 rounded-full bg-primary ring-2 ring-card" aria-hidden="true" />
      ) : null}
      {!collapsed && (
        <>
          <span className="relative z-10 truncate text-[13px] font-medium">{item.label}</span>
          {badge > 0 ? (
            <span className="mono relative z-10 ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-strong">
              {badge}
            </span>
          ) : active ? (
            <span className="relative z-10 ml-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
        </>
      )}
    </button>
  );
}

export function Dashboard() {
  const { logout, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    // A shared/bookmarked ?tab= wins over the stored landing tab.
    const fromUrl = new URLSearchParams(window.location.search).get('tab');
    if (fromUrl && navItems.some((item) => item.id === fromUrl)) return fromUrl;
    try {
      return localStorage.getItem('fynd:landing') || 'overview';
    } catch {
      return 'overview';
    }
  });
  const pendingFocusRef = useRef(false);
  const subnavRef = useRef<HTMLDivElement | null>(null);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const aiChatSnapshot = useSyncExternalStore(subscribeAiChat, getAiChatSnapshot, getAiChatSnapshot);
  const [workspacePrefs, setWorkspacePrefs] = useState<WebWorkspacePrefs>(() => readWorkspacePrefs());
  const { data: splitInvites = [] } = useSplitInvites(isWebTabEnabled('shared', workspacePrefs));
  const { data: billingStatus } = useBillingStatus(Boolean(user));
  const pwaInstall = usePwaInstall();
  const [privacyMode, setPrivacyMode] = useState<boolean>(() => readPrivacyMode());
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => readRailCollapsed());
  const [pendingTransaction, setPendingTransaction] = useState(false);
  const [entryReturnTab, setEntryReturnTab] = useState<string | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [pendingReport, setPendingReport] = useState<{ id: string; at: number } | null>(null);
  const [pendingAccountType, setPendingAccountType] = useState<string | null>(null);
  const [profileSection, setProfileSection] = useState<{ section: ProfileSectionTab; seq: number } | null>(null);
  const reduceMotion = useReducedMotion();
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

  const activeGroup = visibleNavigation.find((group) => group.items.some((item) => item.id === activeTab)) ?? visibleNavigation[0];
  const activeItem = navItems.find((item) => item.id === activeTab) ?? navItems[0];

  const toggleRail = () => {
    setRailCollapsed((prev) => {
      const next = !prev;
      writeRailCollapsed(next);
      return next;
    });
  };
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

  /** Switch tabs and push ?tab= so Back walks tabs and links can be shared. */
  const navigateToTab = useCallback((id: string, options: { replace?: boolean; focus?: boolean } = {}) => {
    pendingFocusRef.current = options.focus ?? true;
    setActiveTab(id);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', id);
        // One-shot deep-link params are consumed on arrival, not carried along.
        next.delete('section');
        next.delete('storage');
        if (id !== 'transactions') next.delete('tx');
        return next;
      },
      { replace: options.replace ?? false },
    );
    setMobileNavOpen(false);
  }, [setSearchParams]);

  const handleNavigate = (id: string) => navigateToTab(id);

  const openSettingsSection = (section: ProfileSectionTab) => {
    setProfileSection((prev) => ({ section, seq: (prev?.seq ?? 0) + 1 }));
    handleNavigate('profile');
  };

  const openNewTransaction = () => {
    setPendingTransaction(true);
    setEntryReturnTab(activeTab === 'transactions' ? null : activeTab);
    navigateToTab('transactions');
  };

  const handleEntryDismissed = () => {
    if (entryReturnTab && entryReturnTab !== 'transactions') navigateToTab(entryReturnTab, { replace: true, focus: false });
    setEntryReturnTab(null);
  };

  const openTransactionById = (id: number) => {
    pendingFocusRef.current = true;
    setActiveTab('transactions');
    setMobileNavOpen(false);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', 'transactions');
        next.set('tx', String(id));
        return next;
      },
      { replace: false }
    );
  };

  const openReport = (report: string) => {
    setPendingReport({ id: report, at: Date.now() });
    navigateToTab('reports');
  };

  const openAccount = (subType: string) => {
    setPendingAccountType(subType);
    navigateToTab('accounts');
  };

  const openPalette = () => {
    setShortcutsOpen(false);
    setPaletteOpen(true);
  };

  useEffect(() => {
    // The URL is the source of truth for the tab (Back/forward, deep links).
    const tab = searchParams.get('tab');
    const section = searchParams.get('section');
    const storageParam = searchParams.get('storage');
    if (tab && navItems.some((item) => item.id === tab)) {
      if (tab !== activeTabRef.current) {
        pendingFocusRef.current = true;
        setActiveTab(tab);
      }
      if (tab === 'profile' && (section === 'data' || section === 'account' || section === 'appearance' || section === 'workspace')) {
        setProfileSection((prev) => ({ section, seq: (prev?.seq ?? 0) + 1 }));
      }
    } else if (storageParam === 'google') {
      setActiveTab('profile');
      setProfileSection((prev) => ({ section: 'data', seq: (prev?.seq ?? 0) + 1 }));
    }
    if (searchParams.get('tx') && activeTabRef.current !== 'transactions') setActiveTab('transactions');
    // Consumed one-shot params leave the URL so refresh/share stays clean.
    if (section || storageParam) {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('section');
          next.delete('storage');
          return next;
        },
        { replace: true },
      );
    }
  }, [searchParams, setSearchParams]);

  // Per-tab title, scroll reset and panel-heading focus.
  useEffect(() => {
    setDocumentTitle(`${activeItem.label} · fynd.money`);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    if (!pendingFocusRef.current) return;
    pendingFocusRef.current = false;
    let cancelled = false;
    let attempts = 0;
    const focusHeading = () => {
      if (cancelled) return;
      attempts += 1;
      const heading = document.querySelector<HTMLElement>('#main-content h1');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        return;
      }
      if (attempts < 20) window.setTimeout(focusHeading, 50);
    };
    const raf = requestAnimationFrame(focusHeading);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [activeTab, activeItem.label]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

      if (
        !typing &&
        event.key === '[' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        toggleRail();
        return;
      }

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
          navigateToTab('transactions');
          break;
        }
        case 'jump':
          navigateToTab(action.tab);
          break;
        case 'arm-jump':
          jumpRef.current = { until: Date.now() + 1600 };
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigateToTab]);

  const TabLoading = () => (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2.5">
          <div className="h-3 w-32 rounded-sm shimmer" />
          <div className="h-9 w-72 max-w-full rounded-control shimmer" />
        </div>
        <FinanceLoader variant="compact" label={`Loading ${activeItem.label}`} />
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

  const sidebar = (compact = false, collapsed = false) => (
    <LayoutGroup id={compact ? 'nav-mobile' : 'nav-desktop'}>
      <nav aria-label="Primary" className="flex shrink-0 flex-col gap-4">
        {visibleNavigation.map((group) => (
          <div key={group.group}>
            {!collapsed ? (
              <p className="eyebrow mb-1.5 px-3 text-[10px]">{group.group}</p>
            ) : (
              <div className="mx-auto my-2 h-px w-6 bg-border/80" aria-hidden="true" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={activeTab === item.id}
                  onSelect={handleNavigate}
                  compact={compact}
                  collapsed={collapsed}
                  pillLayoutId={compact ? 'nav-pill-mobile' : 'nav-pill-desktop'}
                  badge={item.id === 'shared' ? splitInvites.length : 0}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>
    </LayoutGroup>
  );

  const mobileDockItems = [
    { id: 'overview', label: 'Overview', icon: Compass },
    { id: 'transactions', label: 'Transactions', icon: ReceiptText },
    { id: 'accounts', label: 'Accounts', icon: Landmark },
    { id: 'budgets', label: 'Budgets', icon: Target },
  ].filter((d) => isWebTabEnabled(d.id, workspacePrefs));

  return (
    <div className="min-h-[100dvh]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lifted focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <div
        className={cn(
          'transition-[grid-template-columns] duration-300 ease-out lg:grid',
          railCollapsed
            ? 'lg:grid-cols-[84px_minmax(0,1fr)]'
            : 'lg:grid-cols-[248px_minmax(0,1fr)]'
        )}
      >
        {/* Floating 3-Pod Left Rail */}
        {(
          <aside className="sticky top-0 hidden h-screen flex-col gap-3 py-3 pl-3 sm:pl-4 lg:flex">
            {/* Pod 1: Brand + Sliding Radial Theme Toggle */}
            <div className={cn('ft-pod flex flex-col gap-3 p-2.5', railCollapsed && 'items-center px-2')}>
              <div className={cn('flex items-center', railCollapsed ? 'justify-center' : 'justify-between px-1')}>
                <Brand compact={railCollapsed} />
                {!railCollapsed && (
                  <button
                    type="button"
                    onClick={toggleRail}
                    title="Collapse sidebar ([)"
                    aria-label="Collapse sidebar"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-strong hover:text-foreground"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <RadialThemeToggle compact={railCollapsed} />
            </div>

            {/* Pod 2: Navigation */}
            <div className="ft-pod scrollbar-hide flex min-h-0 flex-1 flex-col overflow-y-auto p-2.5">
              {sidebar(false, railCollapsed)}
            </div>

            {/* Pod 3: Session & Quick Controls */}
            <div className={cn('ft-pod flex flex-col gap-2 p-2.5', railCollapsed && 'items-center px-2')}>
              {!railCollapsed ? (
                <div className="flex items-center justify-between rounded-[16px] border border-border/60 bg-surface/75 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-foreground">{user?.name || 'Signed in'}</p>
                    <p className="truncate font-mono text-[10px] text-muted-foreground">{user?.email}</p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-success">
                    <span className="ft-live-dot h-1.5 w-1.5" aria-hidden="true" />
                    Live
                  </span>
                </div>
              ) : null}
              <div className={cn('flex items-center gap-1', railCollapsed ? 'flex-col' : 'justify-between px-0.5')}>
                {railCollapsed && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={toggleRail}
                    title="Expand sidebar ([)"
                    aria-label="Expand sidebar"
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                  </Button>
                )}
                <ThemeToggle />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setShortcutsOpen(true)}
                  aria-label="Keyboard shortcuts"
                  title="Shortcuts (?)"
                >
                  <HelpCircle className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setLogoutOpen(true)}
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </aside>
        )}

        <div className="flex min-h-[100dvh] min-w-0 flex-col pt-[env(safe-area-inset-top)]">
          {/* Floating Frosted Top Bar */}
          <header className="ft-topbar sticky top-[max(0.625rem,env(safe-area-inset-top))] z-40 mx-2 mt-2.5 sm:mx-5 lg:mx-6">
            <div className="flex h-14 items-center gap-1 px-2 sm:gap-2.5 sm:px-4">
              <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="rounded-full lg:hidden" aria-label="Open navigation">
                    <Menu className="h-4 w-4" />
                    <span className="sr-only">Open navigation</span>
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="flex w-[19rem] flex-col overflow-y-auto border-border bg-card px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[26px]">
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  {mobileNavOpen ? (
                    <>
                      <div className="mb-4 flex items-center justify-between px-1">
                        <Brand />
                      </div>
                      <div className="mb-4 px-1">
                        <RadialThemeToggle />
                      </div>
                      <aside aria-label="Primary" className="flex min-h-0 flex-1 flex-col">
                        {sidebar(true, false)}
                        <div className="mt-auto space-y-2.5 border-t border-border pt-4">
                          {!pwaInstall.standalone ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="w-full justify-start gap-2 rounded-control text-xs"
                              onClick={() => {
                                setMobileNavOpen(false);
                                void pwaInstall.triggerInstall();
                              }}
                            >
                              <Smartphone className="h-3.5 w-3.5 text-primary" />
                              Install fynd.money app
                            </Button>
                          ) : null}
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
                <span className="sm:hidden"><Brand compact /></span>
                <span className="hidden sm:inline-flex"><Brand /></span>
                {!mobileNavOpen && (
                  <>
                    <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-border-strong sm:block" />
                    <span className="hidden truncate font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground sm:inline">
                      {activeItem.label}
                    </span>
                  </>
                )}
              </div>

              {/* Desktop contextual section breadcrumb + sub-nav pill track */}
              <div className="hidden min-w-0 items-center gap-2 lg:flex">
                <span className="rounded-full bg-surface px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  {activeGroup?.group ?? 'Workspace'}
                </span>
                {activeGroup && activeGroup.items.length > 1 ? (
                  <>
                  <button
                    type="button"
                    aria-label="Scroll sections left"
                    onClick={() => subnavRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}
                    className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/75 bg-surface/90 text-muted-foreground transition-colors hover:text-foreground xl:flex"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <LayoutGroup id="ft-top-subnav">
                    <div
                      ref={subnavRef}
                      role="group"
                      aria-label={`${activeGroup.group} sections`}
                      className="scrollbar-hide hidden max-w-[420px] items-center gap-0.5 overflow-x-auto rounded-full border border-border/75 bg-surface/90 p-1 [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-12px),transparent)] xl:flex"
                    >
                      {activeGroup.items.map((sub) => {
                        const subActive = sub.id === activeTab;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleNavigate(sub.id)}
                            className={cn(
                              'relative whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors',
                              subActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {subActive && (
                              <motion.span
                                layoutId="ft-top-subnav-pill"
                                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                className="absolute inset-0 rounded-full border border-border/80 bg-card shadow-xs"
                              />
                            )}
                            <span className="relative z-10">{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </LayoutGroup>
                  <button
                    type="button"
                    aria-label="Scroll sections right"
                    onClick={() => subnavRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
                    className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/75 bg-surface/90 text-muted-foreground transition-colors hover:text-foreground xl:flex"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  </>
                ) : (
                  <span className="truncate text-[13px] font-semibold text-foreground">{activeItem.label}</span>
                )}
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={privacyMode ? 'Show balances' : 'Hide balances'}
                  title={privacyMode ? 'Show balances' : 'Hide balances (Privacy mode)'}
                  onClick={() => writePrivacyMode(!privacyMode)}
                  className={cn('rounded-full', privacyMode && 'bg-primary-soft text-primary-strong')}
                >
                  {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <NotificationBell />
                {activeTab !== 'ai-agent' && workspacePrefs.modules.ai && workspacePrefs.showFloatingAi ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setAiDrawerOpen(true)}
                    aria-label={aiChatSnapshot.inFlight ? 'Open fynd.money AI Assistant (thinking)' : 'Open fynd.money AI Assistant'}
                    title={aiChatSnapshot.inFlight ? 'fynd.money AI (thinking…)' : 'Ask fynd.money AI'}
                    className="relative rounded-full border border-primary/30 bg-primary-soft/60 text-primary-strong hover:border-primary/60"
                  >
                    <AiAssistantMark className={cn('h-4 w-4', aiChatSnapshot.inFlight && 'animate-pulse')} />
                    {aiChatSnapshot.inFlight && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-card bg-emerald-400"
                      />
                    )}
                  </Button>
                ) : null}
                <button
                  type="button"
                  onClick={openPalette}
                  aria-label="Search pages and actions"
                  className="group hidden h-9 items-center gap-2 rounded-full border border-border/80 bg-surface/90 pl-3 pr-1.5 text-left text-[12px] text-muted-foreground transition-colors duration-150 hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex sm:w-44 md:w-48"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="truncate">Search</span>
                  <kbd className="mono ml-auto rounded-full border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground group-hover:border-border-strong">
                    ⌘K
                  </kbd>
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-full sm:hidden"
                  aria-label="Search"
                  onClick={openPalette}
                >
                  <Search className="h-4 w-4" />
                </Button>
                {isTablet && (
                  <Button
                    size="sm"
                    variant="cta"
                    className="h-9 gap-1.5 px-3.5 text-xs"
                    onClick={openNewTransaction}
                  >
                    New entry
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                  </Button>
                )}
                <div className="hidden sm:block lg:hidden">
                  <ThemeToggle />
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Account and settings menu"
                      title="Account & settings"
                      className="flex items-center gap-2 rounded-full border border-border/80 bg-surface/90 py-1 pl-1 pr-2 text-left transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-primary/50 sm:pr-2.5"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-[10px] font-semibold uppercase leading-none text-primary-strong">
                        {initials || 'FT'}
                      </span>
                      <span className="hidden max-w-[8rem] truncate text-[12px] font-medium leading-none text-foreground xl:block">
                        {user?.name?.split(' ')[0] || user?.email?.split('@')[0]}
                      </span>
                      <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="bottom"
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    avoidCollisions
                    className="max-h-[calc(var(--radix-dropdown-menu-content-available-height,80vh)-12px)] w-[min(16rem,calc(100vw-24px))] overflow-y-auto rounded-[18px] border border-border/85 bg-popover/95 p-1.5 shadow-lifted backdrop-blur-xl"
                  >
                    <DropdownMenuLabel className="px-2.5 py-2 font-normal">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-[11px] font-semibold uppercase text-primary-strong">
                          {initials || 'FT'}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-foreground">
                            {user?.name || 'Signed in'}
                          </p>
                          <p className="truncate font-mono text-[11px] text-muted-foreground">
                            {user?.email}
                          </p>
                        </div>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => openSettingsSection('workspace')}
                      >
                        <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                        <span>Workspace & modules</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => openSettingsSection('appearance')}
                      >
                        <Palette className="h-4 w-4 text-muted-foreground" />
                        <span>Appearance & theme</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => openSettingsSection('account')}
                      >
                        <Shield className="h-4 w-4 text-muted-foreground" />
                        <span>Account & security</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => openSettingsSection('data')}
                      >
                        <Database className="h-4 w-4 text-muted-foreground" />
                        <span>Data & backup</span>
                      </DropdownMenuItem>
                      {workspacePrefs.modules.ai && (
                        <DropdownMenuItem
                          className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                          onSelect={() => handleNavigate('connect-ai')}
                        >
                          <Bot className="h-4 w-4 text-muted-foreground" />
                          <span>AI providers & keys</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => writePrivacyMode(!privacyMode)}
                      >
                        {privacyMode ? (
                          <Eye className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <EyeOff className="h-4 w-4 text-muted-foreground" />
                        )}
                        <span>{privacyMode ? 'Show balances' : 'Privacy mode'}</span>
                        <span className="ml-auto rounded-full bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                          {privacyMode ? 'On' : 'Off'}
                        </span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => {
                          handleNavigate('overview');
                          requestOverviewCustomise();
                        }}
                      >
                        <LayoutGrid className="h-4 w-4 text-muted-foreground" />
                        <span>Customize overview</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                        onSelect={() => setShortcutsOpen(true)}
                      >
                        <HelpCircle className="h-4 w-4 text-muted-foreground" />
                        <span>Keyboard shortcuts</span>
                        <DropdownMenuShortcut>?</DropdownMenuShortcut>
                      </DropdownMenuItem>
                      {!pwaInstall.standalone && (
                        <DropdownMenuItem
                          className="cursor-pointer gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px]"
                          onSelect={() => void pwaInstall.triggerInstall()}
                        >
                          <Smartphone className="h-4 w-4 text-muted-foreground" />
                          <span>Install fynd.money app</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="gap-2.5 rounded-[12px] px-2.5 py-2 text-[13px] text-destructive focus:bg-destructive/10 focus:text-destructive"
                      onSelect={() => setLogoutOpen(true)}
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign out</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
            <div className="mx-auto w-full max-w-[1260px] px-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 md:pb-8 lg:px-8 lg:py-7">
              <div className="lg:hidden">
                <InstallAppBanner />
              </div>
              {billingStatus?.billingEnabled && activeTab !== 'billing' && (billingStatus.status === 'EXPIRED' || billingStatus.status === 'PAST_DUE' || (billingStatus.status === 'TRIAL' && billingStatus.trialDaysLeft <= 7)) ? (
                <div
                  className={cn(
                    'mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5 text-xs',
                    billingStatus.status === 'EXPIRED' || billingStatus.status === 'PAST_DUE'
                      ? 'border-destructive/35 bg-destructive/10 text-foreground'
                      : 'border-primary/30 bg-primary/10 text-foreground',
                  )}
                >
                  <span className="leading-snug">
                    {billingStatus.status === 'EXPIRED'
                      ? `Your ${billingStatus.trialDays}-day fynd Plus trial has ended. You are in read-only mode (viewing & export stay open).`
                      : billingStatus.status === 'PAST_DUE'
                        ? 'Your fynd Plus payment is pending. Update billing to keep syncing and editing.'
                        : `${billingStatus.trialDaysLeft} ${billingStatus.trialDaysLeft === 1 ? 'day' : 'days'} left in your free fynd Plus trial.`}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant={billingStatus.status === 'TRIAL' ? 'outline' : 'default'}
                    className="h-7 px-3 text-xs"
                    onClick={() => navigateToTab('billing')}
                  >
                    {billingStatus.status === 'TRIAL' ? 'View plan' : `Subscribe (₹${billingStatus.priceInr}/mo)`}
                  </Button>
                </div>
              ) : null}
              <TrialWelcomeModal onOpenBilling={() => navigateToTab('billing')} />
              <motion.div
                key={activeTab}
                role="region"
                aria-label={activeItem.label}
                initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.994 }}
                animate={reduceMotion ? undefined : { opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.24, ease: MOTION_EASE }}
              >
                <Suspense fallback={<TabLoading />}>
                  <ErrorBoundary key={activeTab}>
                  {activeTab === 'overview' && (
                    <OverviewTab onNavigate={(tab) => navigateToTab(tab)} onNewTransaction={openNewTransaction} />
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
                  {activeTab === 'insights' && <InsightsTab onNavigate={(tab) => navigateToTab(tab)} />}
                  {activeTab === 'budgets' && <BudgetsTab />}
                  {activeTab === 'goals' && <GoalsTab />}
                  {activeTab === 'ai-agent' && <AiAgentTab />}
                  {activeTab === 'connect-ai' && <ConnectAiTab />}
                  {activeTab === 'income-expense' && <IncomeExpenseTab />}
                  {activeTab === 'billing' && <BillingTab />}
                  {activeTab === 'profile' && (
                    <ProfileTab
                      initialSection={profileSection?.section}
                      sectionTrigger={profileSection?.seq}
                      onOpenBilling={() => navigateToTab('billing')}
                      onOpenOverview={() => {
                        navigateToTab('overview');
                        requestOverviewCustomise();
                      }}
                    />
                  )}
                  </ErrorBoundary>
                </Suspense>
              </motion.div>
            </div>
          </main>

          <footer className="border-t border-border px-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 md:pb-4 lg:px-8">
            <div className="mx-auto flex max-w-[1200px] flex-col flex-wrap items-center justify-between gap-2.5 text-center sm:flex-row sm:gap-2 sm:text-left">
              <span className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground">
                fynd.money · Private personal finance
              </span>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  className="hidden items-center gap-1.5 rounded-sm font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
                >
                  Keyboard shortcuts
                  <kbd className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none">?</kbd>
                </button>
                <a
                  href="mailto:admin@fynd.money"
                  className="inline-flex min-h-10 items-center rounded-sm font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Contact support
                </a>
                <span className="whitespace-nowrap font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-muted-foreground">
                  No ads · Private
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

      {/* Mobile Floating Bottom Dock with center Quick Add CTA */}
      {!isTablet && (
        <nav
          aria-label="Quick navigation"
          className="ft-pod fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex items-center justify-around px-1.5 py-1.5 md:hidden"
        >
          {mobileDockItems.slice(0, 2).map((dock) => {
            const DockIcon = dock.icon;
            const dockActive = activeTab === dock.id;
            return (
              <button
                key={dock.id}
                type="button"
                onClick={() => handleNavigate(dock.id)}
                className={cn(
                  'relative flex min-h-[46px] min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors',
                  dockActive ? 'text-primary-strong' : 'text-muted-foreground',
                )}
              >
                {dockActive && (
                  <span className="absolute inset-0 rounded-full bg-primary-soft/80" aria-hidden="true" />
                )}
                <DockIcon className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{dock.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={openNewTransaction}
            aria-label="New transaction"
            title="New transaction"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-solid text-primary-foreground shadow-lifted transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </button>
          {mobileDockItems.slice(2, 3).map((dock) => {
            const DockIcon = dock.icon;
            const dockActive = activeTab === dock.id;
            return (
              <button
                key={dock.id}
                type="button"
                onClick={() => handleNavigate(dock.id)}
                className={cn(
                  'relative flex min-h-[46px] min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors',
                  dockActive ? 'text-primary-strong' : 'text-muted-foreground',
                )}
              >
                {dockActive && (
                  <span className="absolute inset-0 rounded-full bg-primary-soft/80" aria-hidden="true" />
                )}
                <DockIcon className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{dock.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex min-h-[46px] min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-full px-2.5 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <MoreHorizontal className="h-4 w-4" />
            <span>More</span>
          </button>
        </nav>
      )}

      <Sheet open={aiDrawerOpen} onOpenChange={setAiDrawerOpen}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:m-3 sm:h-[calc(100%-1.5rem)] sm:max-w-[500px] sm:rounded-[26px] sm:pb-0 sm:pt-0"
        >
          <SheetTitle className="sr-only">fynd.money AI Assistant</SheetTitle>
          <Suspense fallback={<TabLoading />}>
            <AiAgentWorkspace
              key={user?.id ?? 'anon'}
              compact
              onExpandToTab={() => {
                setAiDrawerOpen(false);
                navigateToTab('ai-agent');
              }}
            />
          </Suspense>
        </SheetContent>
      </Sheet>

      <FeedbackPrompt />
      <IosInstallGuideDialog open={pwaInstall.guideOpen} onOpenChange={pwaInstall.setGuideOpen} platform={pwaInstall.platform} />
      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out of fynd.money?</AlertDialogTitle>
            <AlertDialogDescription>
              You will be returned to the sign-in screen. Your data stays safe and synced.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay signed in</AlertDialogCancel>
            <AlertDialogAction onClick={handleLogout}>Sign out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
