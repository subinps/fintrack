export interface FeatureHelpItem {
  title: string;
  summary: string;
  example?: string;
  bullets?: readonly string[];
  tip?: string;
  /** Section anchor on /guide (e.g. 'budgets', 'splits', 'mcp'). */
  guideId?: string;
}

export const FEATURE_HELP = {
  netWorth: {
    title: 'Net worth',
    guideId: 'networth',
    summary:
      'Live sum of all active Assets (cash, banks, investments, and positive receivables) minus Liabilities. Negative asset balances reduce net worth automatically.',
    example:
      '₹1,20,000 Bank + (-₹10,000) Asset adjustment - ₹30,000 Card debt = ₹80,000 Net worth.',
  },
  cashFlow: {
    title: 'Monthly cash flow',
    guideId: 'insights-search',
    summary:
      'Compares posted Income against Expense entries over each month. Internal transfers between your own bank, card, or wallet accounts never inflate income or spending.',
  },
  safeToSpend: {
    title: 'Safe to spend',
    guideId: 'budgets',
    summary:
      'Calculates what you can spend freely over the next 30 days: liquid Cash & Bank balances minus remaining unspent budget targets and upcoming scheduled bills.',
    example:
      '₹30,000 Liquid - ₹10,000 Reserved Budget - ₹5,000 Bills Due = ₹15,000 Safe to Spend (about ₹500/day).',
  },
  budgetPlans: {
    title: 'Income Plans vs Category Envelopes',
    guideId: 'budgets',
    summary:
      'Income Plans divide 100% of your income across top-level groups & sub-lines; Category Envelopes are standalone cash pots with rollover carry-forward.',
    bullets: [
      'Income Plans: Multi-plan switcher, % or fixed targets, weekly paycheck tracking, nested groups/sub-lines (no double counting), and Unbudgeted account picker. Tap Settings to edit name/mode anytime.',
      'Category Envelopes: Pick multiple dynamic Categories or multiple Accounts (+ optional #tag). Unused balance carries forward into the next period up to your rollover cap.',
    ],
    tip: 'Use Income Plans to allocate monthly salary and Envelopes for roll-forward pots like Dining, Travel, or Shopping.',
  },
  goals: {
    title: 'Savings goals',
    guideId: 'goals',
    summary:
      'Track target milestones cleanly. Linked goals read live progress straight from the linked savings/asset account balance; contributing posts a real double-entry transfer.',
  },
  recurring: {
    title: 'Recurring bills & rules',
    guideId: 'recurring',
    summary:
      'Automate repeating rent, salary, EMIs, and subscriptions on fixed schedules.',
    bullets: [
      'Auto-post: Records entries on schedule automatically.',
      'Ask first (Draft): Queues a draft reminder for your sign-off before hitting your ledger.',
    ],
  },
  transactions: {
    title: 'Double-entry activity & drafts',
    guideId: 'transactions',
    summary:
      'Every transaction debits one account and credits another so books stay balanced. Pull down to refresh anytime; drafts from rules, notifications, or AI appear at the top for review.',
    tip: 'Use Tags (like "travel", "80C", or "medical") to group Tax deductions and trips without cluttering Expense categories.',
  },
  entryKinds: {
    title: 'Expense, Income, Transfer & Journal',
    guideId: 'transactions',
    summary: 'Record any two-ledger entry in Quick entry or split across multiple ledgers:',
    bullets: [
      'Expense: Money spent from your bank, wallet, or card to an expense ledger.',
      'Income: Money earned or received into your bank, wallet, or card.',
      'Transfer: Any two ledgers (investments, credit card/loan repayments, bank transfers, equity).',
      'Journal: Double-entry view for multi-line splits and custom adjustments.',
    ],
    tip: 'Pick Transfer in Quick entry whenever you are investing, paying a card/loan, or moving money between accounts.',
  },
  wealthAndAccounts: {
    title: 'Accounts, Wealth & Debts',
    guideId: 'accounts-categories',
    summary:
      'Assets (banks, cash, investments) show what you own; Liabilities (credit cards, loans) show what you owe; Person accounts represent shared balances with friends.',
    bullets: [
      'Receivable balance (> 0): They owe you - counts as an Asset.',
      'Payable balance (< 0): You owe them - behaves like a payable.',
    ],
  },
  splitEntryTypes: {
    title: 'Shared entry types',
    guideId: 'splits',
    summary:
      'Splits are not limited to expenses. Pick the exact accounting nature of each shared record:',
    bullets: [
      'Expense: Shared meals, rent, bills, or travel.',
      'Asset: Buying an asset together (each person posts their share to their Asset account).',
      'Liability: Jointly paying down a shared loan or debt.',
      'Income: Splitting shared cashback, refunds, or earnings.',
    ],
  },
  myPostingAccount: {
    title: 'My posting account',
    guideId: 'splits',
    summary:
      'Your fixed personal Bank, Wallet, or Card account for this group. fynd.money uses it when posting your share or settlement. Expense, Asset, Liability, and Income category accounts differ per entry, so Auto-post prompts you to choose them rather than guessing.',
    example:
      'Set HDFC Savings here. When Bob adds "Internet Bill ₹1,000", fynd.money pairs HDFC Savings/Receivable once you select your Utilities Expense account.',
  },
  postingMode: {
    title: 'Group posting & approval rules',
    guideId: 'splits',
    summary: 'Controls when group entries move into each fynd.money member’s personal books:',
    bullets: [
      'Draft: Everyone posts their own share manually when ready.',
      'Auto post: Immediately posts the creator’s share (and others’ shares when an explicit category account applies).',
      'Approve first: Holds new items until every fynd.money member approves (requires all members to have a registered fynd.money account; non-fynd users are not allowed).',
    ],
  },
  crossNet: {
    title: 'Cross-net settlement',
    guideId: 'splits',
    summary:
      'Group-level simplification that collapses multi-person chains into minimum direct transfers and creates balanced counterparty GL adjustment entries.',
    example:
      'If A owes B ₹100 and B owes C ₹200, Cross-Net suggests A pays C ₹100 and B pays C ₹100, plus balanced counterparty GL entries.',
  },
  splitGroupDeleteAndInvites: {
    title: 'Invites, receipts & deleting groups',
    guideId: 'splits',
    summary:
      'Receipts attach directly to shared entries (stored on Cloudflare R2/disk) so all members can view them.',
    bullets: [
      'Unregistered emails receive a fynd.money join invite first, then the group invite automatically.',
      'Deleting a group removes only the group container - already-posted transactions remain safely in everyone’s ledger.',
    ],
  },
  connectAi: {
    title: 'Connect AI (MCP)',
    guideId: 'mcp',
    summary:
      'Connect Claude, Cursor, or compatible assistants via MCP OAuth 2.1 (Password or Google Sign-In) or a Personal Access Token (PAT).',
    bullets: [
      'Draft write mode ensures AI suggestions wait for your approval before affecting balances.',
      'Audit log tracks every tool call and can be paused anytime to reduce database storage.',
    ],
  },
  aiEngineModes: {
    title: 'AI Providers & API Keys',
    guideId: 'ai-assistant',
    summary:
      'Connect your own AI provider API key for chat, receipt scanning, and alert drafting. Keys sync AES-256-GCM encrypted across your devices.',
    bullets: [
      'Google Gemini (recommended default) is listed first, followed by OpenRouter, NVIDIA NIM, OpenAI, Claude, and custom OpenAI-compatible endpoints.',
      'OpenRouter supports free auto-routed models (openrouter/free) for both chat and receipt images with no Base URL needed.',
      'If a request fails, tap Error details inside the chat bubble to inspect the provider, model, HTTP status, and server message.',
    ],
    tip: 'Google Gemini (free AI Studio key) or OpenRouter works cleanly for receipts and chat.',
  },
  aiSafetyRules: {
    title: 'AI safety & draft mode',
    guideId: 'ai-assistant',
    summary:
      'Control how much fynd.money AI asks before updating your ledger:',
    bullets: [
      'Ask before saving: Shows an interactive preview card in chat where you can confirm or change the paying bank/card and category.',
      'Run automatically: Saves matched entries right away when both paying account and category are clear.',
      'Save as Draft: Holds new entries in Drafts until you tap Post to Ledger - recommended while trying out a new model.',
    ],
  },
  modulesAndNav: {
    title: 'Hub, Modules & Layout Customization',
    guideId: 'mobile',
    summary:
      'Customize your Hub profile card SVG avatar, collapse or expand the Hub sidebar rail, and show only the fynd.money tools you use daily. Wealth modules hidden from the bottom bar move automatically into Hub › Wealth so nothing duplicates.',
  },
  accountDeletion: {
    title: 'Account deletion & data reset',
    guideId: 'security',
    summary:
      'Both sensitive actions verify with your Password or a 6-digit Email OTP.',
    bullets: [
      'Reset financial data: Clears personal transactions, accounts, budgets, and goals while keeping your login active.',
      'Delete account permanently: Wipes all personal data, receipts, sessions, MCP logs, and device caches and logs you out - while safely transferring shared groups you created with other fynd.money members so their group history remains intact.',
    ],
  },
  investments: {
    title: 'Investments & portfolio',
    guideId: 'investments',
    summary:
      'Track stocks, mutual funds, ETFs, crypto, gold, and bonds with unit counts, average buy price, and unrealized gain or loss.',
    bullets: [
      'Buying an investment is a Transfer from your bank to the investment ledger - never counted as an expense.',
      'Refresh prices on demand to compare current market value against cost basis.',
    ],
    tip: 'Recording unit counts accurately keeps FIFO capital gains inside Tax accurate automatically.',
  },
  debts: {
    title: 'Debts & receivables',
    guideId: 'debts',
    summary:
      'Loans and credit cards you owe live under Liabilities; money owed to you lives under Assets / Receivables.',
    bullets: [
      'Person accounts from shared groups show as receivable (> 0) when someone owes you and payable (< 0) when you owe them.',
      'Pair loan EMIs with a Recurring rule so upcoming dues factor into Safe to spend.',
    ],
  },
  analytics: {
    title: 'Analytics & trends',
    guideId: 'insights-search',
    summary:
      'Compare monthly income, expenses, net savings, and top spending categories straight from posted journal entries.',
    tip: 'Tap any month bar or category row to inspect the underlying transactions.',
  },
  insights: {
    title: 'Financial insights',
    guideId: 'insights-search',
    summary:
      'Computes savings rate, liquid cash runway, category movers, and monthly digests directly from your ledger.',
    tip: 'Two or more months of history unlocks period-over-period comparisons.',
  },
  reports: {
    title: 'Financial reports',
    guideId: 'reports',
    summary:
      'Standard double-entry statements generated straight from your posted splits.',
    bullets: [
      'Profit & Loss: Income minus Expenses over any date window.',
      'Balance Sheet: Assets, Liabilities, and Equity as of a date.',
      'Cash Flow & Trial Balance: Verify cash movement and confirm debits equal credits.',
    ],
    tip: 'Tap any category group to expand the ledgers inside it, or tap a summary figure to drill down.',
  },
  tax: {
    title: 'Tax helper & capital gains',
    guideId: 'tax',
    summary:
      'Estimate annual liability across tax regimes, inspect tagged deductions, and review FIFO capital gains from investment sales.',
    tip: 'Tag deductible entries (such as 80C, 80D, or HRA) so totals stay ready all year.',
  },
  reconcile: {
    title: 'Bank reconciliation',
    guideId: 'reconciliation',
    summary:
      'Match imported bank statement lines against existing ledger transactions so balances agree and nothing is double-counted.',
    tip: 'Reconcile bank and card accounts monthly against the closing statement balance.',
  },
  imports: {
    title: 'Import statements',
    guideId: 'imports',
    summary:
      'Bring in CSV or bank statements to catch up quickly. Matching rules remember merchant-to-ledger mappings for future imports.',
    tip: 'Always check the preview before posting so transfers and payments land on the right ledgers.',
  },
  receipts: {
    title: 'Receipts & attachments',
    guideId: 'receipts',
    summary:
      'Attach photos or PDFs to any transaction or shared entry. Files stay in your configured storage (default, Google Drive, or Telegram).',
    tip: 'Share a payment screenshot straight to fynd.money from any UPI or banking app to draft it automatically.',
  },
  search: {
    title: 'Global search',
    guideId: 'insights-search',
    summary:
      'Search across transactions, descriptions, tags, accounts, and amounts in one place.',
  },
  trash: {
    title: 'Trash & restore',
    guideId: 'drafts-trash',
    summary:
      'Deleted transactions move to Trash instead of erasing audit history. They stop counting in balances and reports until you restore them.',
  },
  chartOfAccounts: {
    title: 'Chart of accounts',
    guideId: 'accounts-categories',
    summary:
      'Your complete list of Asset, Liability, Equity, Income, and Expense ledgers grouped by category.',
    tip: 'Deleting or renaming a category never deletes historical transactions.',
  },
  notifications: {
    title: 'Notifications & alerts',
    guideId: 'notifications',
    summary:
      'Stay on top of upcoming recurring bills, budget warnings, shared split updates, and AI drafts.',
  },
  automations: {
    title: 'Automations & scripts',
    guideId: 'automations',
    summary:
      'Schedule rules or finScript automations that react to dates, webhooks, or matching transactions on your server.',
    tip: 'Rehearse a script before activating it to see what it would post without changing your books.',
  },
  automationParser: {
    title: 'Share-to & alert drafting',
    guideId: 'mobile',
    summary:
      'Capture bank/UPI payment alerts or share payment screenshots straight to fynd.money so AI drafts entries in the background with a silent updating progress notification (toggleable in Settings).',
    bullets: [
      'Safety keywords (like OTP and password) are ignored automatically before anything is parsed.',
      'Once a shared receipt is drafted, status notifications clear automatically and entries wait in Drafts for review.',
    ],
  },
  aiAssistant: {
    title: 'fynd.money AI assistant',
    guideId: 'ai-assistant',
    summary:
      'Chat naturally or upload a receipt screenshot to record expenses, check safe-to-spend, and inspect your accounts.',
    tip: 'Keep Draft mode enabled while trying a new model so you can review entries before they post.',
  },
  widgets: {
    title: 'Home screen widgets',
    guideId: 'mobile',
    summary:
      'Pin balance, safe-to-spend, or quick-add shortcuts right onto your Android home screen for faster logging.',
  },
  splits: {
    title: 'Shared groups & splits',
    guideId: 'splits',
    summary:
      'Split expenses, shared assets, loan payments, or income with friends, attach receipts, and settle balances directly from the ledger.',
  },
  appearance: {
    title: 'Appearance & themes',
    guideId: 'shortcuts-privacy',
    summary:
      'Customize surface theme, accent color, font family, density, text size, and privacy mask across the app.',
  },
  backup: {
    title: 'Backups & export',
    guideId: 'backup',
    summary:
      'Export your data or manage local vault backups so you always keep a copy of your books.',
  },
  security: {
    title: 'Security & sessions',
    guideId: 'security',
    summary:
      'Manage signed-in devices, app lock, and sensitive account actions verified with your Password or Email OTP.',
  },
  storage: {
    title: 'Receipt storage',
    guideId: 'receipts',
    summary:
      'Choose where receipt images and PDFs are stored: built-in storage, your own Google Drive, or a private Telegram bot.',
  },
} as const satisfies Record<string, FeatureHelpItem>;

export type FeatureHelpKey = keyof typeof FEATURE_HELP;
