/**
 * Per-screen and per-feature guidance kept synchronized with fynd.money's actual
 * accounting, splits, budgeting, MCP OAuth, and account-deletion behaviour.
 */
export type PageHelp = {
  title: string;
  summary?: string;
  example?: string;
  steps: string[];
  tip?: string;
  guideHref?: string;
};

export type FieldHelp = {
  label: string;
  summary: string;
  example?: string;
  steps?: string[];
  tip?: string;
  guideHref?: string;
};

export const PAGE_HELP = {
  'chart-of-accounts': {
    title: 'How this page works',
    guideHref: '/guide#accounts-categories',
    steps: [
      'Each tab is one account type: Assets and Liabilities are what you own and owe; Income, Expense, and Equity track inflows, spending, and opening/balancing equity.',
      'Search by name or group to find an account, then edit it, open its GL ledger, or record a transfer.',
      'Managing categories changes the quick-pick labels inside transactions - deleting a category never deletes historical entries.',
    ],
    tip: 'Group accounts by purpose (Bank, Cards, Loans, People) rather than cluttering top-level types. Use tags for trips or tax sections.',
  },
  automations: {
    title: 'How automations work',
    guideHref: '/guide#automations',
    steps: [
      'Start from a template or write a finScript rule to react to schedules, webhooks, or matching transactions.',
      'Rehearse runs your script safely against real ledger data and shows what it would post without modifying books.',
      'Activate the script when the rehearsal looks right; every execution and error appears under History.',
    ],
    tip: 'Pause all automations in one toggle at the top if any rule behaves unexpectedly. Check the FinScript manual for helper reference.',
  },
  budgets: {
    title: 'How budget plans & envelopes work',
    guideHref: '/guide#budget-plans',
    steps: [
      'Create one or more Budget Plans (Monthly, Trip, Yearly) and switch between them above the dial. Split income by percentage (total <= 100%) or fixed caps.',
      'Nest sub-lines under a parent group without double-counting: leave a parent empty (₹0) to auto-sum its children, or attach parent accounts and sub-lines filter to those accounts by default (+ Show all toggle).',
      'Tap Unbudgeted to inspect uncovered expense accounts and create a budget line directly, or tap any category/line to view matching transactions and edit individually.',
    ],
    tip: 'Only top-level lines count toward 100% of income. Classic Envelopes cap individual expense categories or tags.',
  },
  goals: {
    title: 'How goals work',
    guideHref: '/guide#goals',
    steps: [
      'A goal holds a target amount and optional target date (showing clean same-month pacing like "This month").',
      'Linking a savings or asset account derives progress directly from its real balance; contributing creates a double-entry transfer and asks for confirmation if cash/bank drops below ₹0.',
      'Unlinked goals track standalone manual contributions in goal history for savings held outside fynd.money.',
    ],
    tip: 'Setting a target date calculates the required monthly savings pace automatically.',
  },
  'ai-agent': {
    title: 'In-House fynd.money AI Agent',
    guideHref: '/guide#ai-assistant',
    steps: [
      'Pick a provider (Google Gemini first, OpenRouter second, NVIDIA NIM, OpenAI, Anthropic Claude, or any custom endpoint like Ollama). Saved keys sync AES-256-GCM encrypted across web and mobile.',
      'Ask the assistant to record expenses, scan receipt photos, check safe-to-spend, or inspect net worth; drafts wait for your approval and overdrafts confirm cleanly inside chat.',
      'Each completed/drafted turn updates history status automatically and starts a fresh chat next time to save context, with Clear History and expandable error diagnostics on failure.',
    ],
    tip: 'Keep "Ask for approval card first" enabled to review every write action before it creates a Draft or posts to your books.',
  },
  'connect-ai': {
    title: 'Connect an AI assistant via MCP',
    guideHref: '/guide#mcp',
    steps: [
      'Sign in via MCP OAuth 2.1 (Password or Google Sign-In) from ChatGPT/Muse/Claude, or create a Personal Access Token (PAT) verified with Password or 6-digit Email OTP.',
      'Keep Compact mode on (~2.5K tokens via find_tools + call_tool, saving ~90% tokens) and restrict by 14 feature packs, Draft vs Direct mode, account allow-list, and expiry (including Never expires).',
      'Every tool call is tracked in the MCP activity log, and read-tool auditing can be toggled off anytime while write intent logs stay active.',
    ],
    tip: 'Always keep 24×7 cloud agents like Muse in Draft write mode so real entries wait for your approval.',
  },
  profile: {
    title: 'Account, appearance & data safety',
    guideHref: '/guide#security',
    steps: [
      'Customise theme, palette, typography, density, text size, start screen, and number formatting.',
      'Review active signed-in devices under Security and revoke unfamiliar sessions.',
      'Reset Data and Permanent Account Deletion require Password or Email OTP verification. Deleting your account wipes personal records, receipts, sessions, and caches while preserving shared split groups for other members.',
    ],
  },
  billing: {
    title: 'Plan & billing',
    guideHref: '/guide#security',
    steps: [
      'Check your current plan status, trial end date, or next renewal date.',
      'Subscribe to fynd Plus for ₹89/month (auto-renews via Razorpay on web or Google Play on Android).',
      'Cancel anytime at the end of your current billing period; read access and exports always remain open.',
    ],
    tip: 'Self-hosted instances and Mobile Local Mode are always free with no billing.',
  },
  overview: {
    title: 'How the overview works',
    guideHref: '/guide#networth',
    steps: [
      'Net worth sums every active Asset and Liability account balance by actual sign - negative asset or receivable balances reduce net worth accurately.',
      'Change the range (1M, 3M, 6M, 1Y) to inspect net-worth trends and monthly cash flow from the double-entry ledger.',
      'Use Customise Layout to reorder, resize, or hide cards per your workflow.',
    ],
    tip: 'Every metric reads directly from posted journal splits. Correcting a transaction updates every chart immediately.',
  },
  transactions: {
    title: 'How the journal works',
    guideHref: '/guide#transactions',
    steps: [
      'Record Expense, Income, or Transfer entries in two quick steps, or switch to multi-line splits for complex bookings.',
      'Filter by search, account, category, tag, or date range; attach receipts stored on Cloudflare R2 or local disk (never bloating the database).',
      'Deleted transactions move cleanly to Trash where they can be restored or purged.',
    ],
    tip: 'Tags drive Tax deductions and shared expense filtering; Expense/Asset/Income accounts drive your financial reports.',
  },
  accounts: {
    title: 'How accounts work',
    guideHref: '/guide#accounts-categories',
    steps: [
      'Every bank account, wallet, credit card, asset, and liability derives its live balance from its double-entry splits.',
      'Opening balances are posted against Equity once when creating an account.',
      'Open any account menu to inspect its full running ledger (GL), balance history, or reconcile statement lines.',
    ],
    tip: 'Reconcile bank and card accounts monthly against statements instead of editing historical entries.',
  },
  investments: {
    title: 'How investments work',
    guideHref: '/guide#investments',
    steps: [
      'Track stocks, mutual funds, and holdings with units and average buy price.',
      'Refresh live prices on demand; unrealized gain/loss compares current market value against cost basis.',
      'Review portfolio weights to avoid over-concentration in a single holding.',
    ],
    tip: 'Refresh prices before reviewing net worth so investment valuations stay current.',
  },
  debts: {
    title: 'How debts & receivables work',
    guideHref: '/guide#debts',
    steps: [
      'Loans and credit cards you owe appear under Liabilities; money owed to you is tracked under Assets / Receivables.',
      'Person accounts created by Shared Groups act as an Asset while someone owes you and flip negative (payable) when you owe them.',
      'Record repayments directly against the loan or person ledger to keep balances accurate.',
    ],
    tip: 'Pair fixed EMIs with a Recurring rule so upcoming due dates feed Safe-to-Spend automatically.',
  },
  'income-expense': {
    title: 'How income and expenses work',
    guideHref: '/guide#insights-search',
    steps: [
      'Compare inflows and outflows month by month grouped by category account.',
      'Click any category card to inspect the underlying ledger entries.',
      'Monthly comparison bars highlight unusual one-off spikes immediately.',
    ],
    tip: 'Savings rate = (Income - Expense) / Income. Aim for >= 20% over rolling months.',
  },
  recurring: {
    title: 'How recurring rules work',
    guideHref: '/guide#recurring',
    steps: [
      'Schedule repeating bills, subscriptions, EMIs, or income on fixed dates.',
      'Use fixed amounts for flat bills or computed formulas for balance/interest-based rules.',
      'Choose Auto-post to book automatically or Draft approval so you sign off first; upcoming 30-day bills count toward Safe-to-Spend.',
    ],
    tip: 'Pause a rule rather than deleting it to preserve historical schedule runs.',
  },
  reconcile: {
    title: 'How reconciliation works',
    guideHref: '/guide#reconciliation',
    steps: [
      'Import CSV/bank statement lines and match them against existing ledger transactions to avoid duplicates.',
      'Unmatched statement lines can be posted immediately as new expenses, income, or bank fees.',
      'Import rules learn merchant-to-account mappings automatically for future uploads.',
    ],
    tip: 'Always match up to the bank statement closing balance.',
  },
  reports: {
    title: 'How financial reports work',
    guideHref: '/guide#reports',
    steps: [
      'Profit & Loss covers Income vs Expenses over a period; Balance Sheet snapshots Assets, Liabilities, and Equity at a date; Cash Flow tracks movement.',
      'Select any date window and export statements cleanly as CSV.',
      'Run Trial Balance to verify debits always equal credits across all accounts.',
    ],
  },
  tax: {
    title: 'How tax estimates work',
    guideHref: '/guide#tax',
    steps: [
      'Tag deductible transactions (such as 80C, 80D, HRA) and choose your tax regime to preview estimated liability.',
      'Grouped deductions only sum real ledger amounts matching each section tag.',
      'Quarterly advance tax schedule calculates due estimates against taxes already paid.',
    ],
    tip: 'Consistent tagging on expenses and investments keeps your deduction summary ready year-round.',
  },
  shared: {
    title: 'How shared groups & splits work',
    guideHref: '/guide#splits',
    example: 'Buy a ₹60,000 laptop split 3 ways (Expense or Asset), attach the invoice receipt, or settle A -> B -> C chains in one Cross-Net step.',
    steps: [
      'Record any shared Expense, Asset purchase, Liability payment, or Income - you do not have to restrict splits to expenses.',
      'Receipts attach directly to the shared entry so every group member can view and link them to their own posted transaction.',
      'Cross-net settlement simplifies indirect chains (e.g. A -> B and B -> C becomes A -> C and B -> C) and posts balanced GL counterparty adjustments.',
      'Deleting a group removes only the group container; already-posted ledger entries remain untouched in every member’s books.',
    ],
    tip: 'Inviting an unregistered email sends them an invite to join fynd.money first; once registered, the group invite appears automatically.',
  },
  insights: {
    title: 'How insights work',
    guideHref: '/guide#insights-search',
    steps: [
      'Insights compute savings rate, liquid runway, category movers, and monthly digests directly from posted splits.',
      'Liquid runway estimates how many months liquid cash and bank accounts cover average monthly spending.',
      'Two months of transaction history unlocks period-over-period comparisons.',
    ],
  },
  trash: {
    title: 'How trash works',
    guideHref: '/guide#drafts-trash',
    steps: [
      'Deleting a transaction voids it cleanly rather than destroying audit history, immediately removing its splits from charts, net worth, and budgets.',
      'Click Restore on any voided row to return it to active books with all splits intact.',
    ],
    tip: 'Voided transactions remain excluded from trial balance and financial reports until restored.',
  },
} satisfies Record<string, PageHelp>;

export const FIELD_HELP = {
  myPostingAccount: {
    label: 'My posting account',
    guideHref: '/guide#splits',
    summary: 'Your personal bank, wallet, or card account used to book your share in this group. Auto-post skips any member who has not set one, and always lets each person pick the right Expense, Asset, Liability, or Income category account per item.',
    example: 'If you pick "HDFC Savings" here and Alice pays ₹900 for dinner (₹300 your share), fynd.money uses HDFC Savings / Person Receivable while asking you which Expense category (e.g. Food) to debit.',
  },
  postingMode: {
    label: 'Posting & approval rules',
    guideHref: '/guide#splits',
    summary: 'Controls when shared group entries post into members’ personal ledgers.',
    steps: [
      'Draft: Everyone posts their own share manually from the group screen when ready.',
      'Auto post: Posts immediately if you added the entry (or for other members when a category account applies cleanly); otherwise prompts them to pick the right category account.',
      'Approve first: Holds every entry as Pending until every fynd.money member approves it (requires all members to have a registered fynd.money account; non-fynd users are not allowed).',
    ],
  },
  crossNet: {
    label: 'Cross-net settlement',
    guideHref: '/guide#splits',
    summary: 'Group-level debt simplification that cancels circular or chain IOUs across all members and posts balanced counterparty GL adjustments.',
    example: 'If A owes B ₹100 and B owes C ₹200, Cross-Net replaces them with A pays C ₹100 and B pays C ₹100 - zero extra transfers needed, with full calculation steps shown.',
  },
  splitEntryTypes: {
    label: 'Shared entry type',
    guideHref: '/guide#splits',
    summary: 'Choose what accounting event the split represents in everyone’s personal ledger.',
    steps: [
      'Expense: Shared bills, food, rent, or travel.',
      'Asset: Jointly buying equipment, property, or an asset split across members.',
      'Liability: Jointly paying down a shared loan or debt.',
      'Income: Shared cashback, refunds, or revenue split between members.',
    ],
  },
  safeToSpend: {
    label: 'Safe to spend',
    guideHref: '/guide#budgets',
    summary: 'Live cash and bank balances minus remaining unspent budgets and upcoming recurring bills over the next horizon days.',
    example: '₹25,000 liquid − ₹8,000 remaining budget − ₹5,000 bills due = ₹12,000 Safe to Spend (about ₹400/day over 30 days).',
  },
  budgetPlansVsEnvelopes: {
    label: 'Income Budget Plans vs Category Envelopes',
    guideHref: '/guide#budgets',
    summary: 'Income Plans divide 100% of monthly income into nested groups and sub-lines (% or fixed). Category Envelopes are standalone cash-pot caps across multiple categories, accounts, or #tags that carry unspent funds forward (with an optional cap). Both can be renamed and edited anytime.',
  },
  personLedger: {
    label: 'Person ledger (GL)',
    guideHref: '/guide#splits',
    summary: 'Opens the dedicated ledger account tracking every shared bill, settlement, and counterparty adjustment between you and this member.',
  },
  mcpAuth: {
    label: 'MCP OAuth & tokens',
    guideHref: '/guide#mcp',
    summary: 'Connect AI assistants via OAuth 2.1 (Password or Google Sign-In) or a manual Personal Access Token. Audit logging and Write Mode (Draft vs Direct) protect your ledger.',
  },
  accountDeletion: {
    label: 'Delete account safely',
    guideHref: '/guide#security',
    summary: 'Both reset and deletion verify with your Password (with Show Password toggle) or a 6-digit Email OTP (or Password only when self-hosting without SMTP).',
    steps: [
      'Reset financial data clears personal ledgers, transactions, budgets, and goals while keeping your login active.',
      'Deleting your account erases personal accounts, transactions, receipts, sessions, synced AI keys, and local device caches while transferring shared groups you own with other fynd.money users so others keep their shared history.',
    ],
  },
  netWorthCalc: {
    label: 'Net worth',
    guideHref: '/guide#networth',
    summary: 'Sum of all active Assets (including investments and positive receivables) minus Liabilities. Negative asset balances automatically reduce Net Worth.',
  },
  insightsRunway: {
    label: 'Savings rate & liquid runway',
    guideHref: '/guide#insights-search',
    summary: 'Savings rate = (Income − Spend) ÷ Income for this month. Liquid runway divides total cash and bank balances by your average monthly spend.',
    example: '₹1,80,000 in cash & bank accounts ÷ ₹45,000 monthly spend = 4.0 months of runway.',
  },
  monthlyDigest: {
    label: 'Monthly digest',
    guideHref: '/guide#insights-search',
    summary: 'Summarizes total inflows, total outflows, net surplus/deficit, and your top expense categories for the active calendar month directly from posted GL entries.',
  },
  journalFilters: {
    label: 'Ledger, drafts & receipts',
    guideHref: '/guide#drafts-trash',
    summary: 'Ledger holds all posted double-entry transactions. Drafts collects pending entries from AI tools or scheduled rules for your review. Receipts lists uploaded attachments across entries.',
  },
  reconcileMatching: {
    label: 'Statement matching & import rules',
    guideHref: '/guide#reconciliation',
    summary: 'Imported bank lines auto-match against existing ledger transactions by date and amount so importing statements never creates duplicates. Learned rules assign accounts automatically next time.',
  },
  taxRegime: {
    label: 'Regimes & advance tax',
    guideHref: '/guide#tax',
    summary: 'New regime uses revised slab rates with standard deduction; Old regime unlocks Section 80C/80D/HRA deductions tracked via transaction tags. Advance tax quarterly checkpoints follow statutory Indian tax schedules.',
  },
  capitalGains: {
    label: 'FIFO capital gains',
    guideHref: '/guide#tax',
    summary: 'Investment sell entries match against your earliest purchase lots (First-In, First-Out) by units to split realized gains into short-term and long-term buckets.',
  },
  finscriptStudio: {
    label: 'Rules vs Script Studio',
    guideHref: '/guide#finscript-learn',
    summary: 'Rules attach automated triggers (cron schedules, webhooks, or transaction events) to run silently. Script Studio lets you rehearse finScript snippets read-only against live ledger data.',
  },
  trialBalance: {
    label: 'Trial Balance check',
    guideHref: '/guide#reports',
    summary: 'Confirms every debit and credit across all ledger accounts sums to zero over the selected date window.',
  },
} as const satisfies Record<string, FieldHelp>;
