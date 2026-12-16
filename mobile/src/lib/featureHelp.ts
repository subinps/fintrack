export interface FeatureHelpItem {
  title: string;
  summary: string;
  example?: string;
  bullets?: readonly string[];
  tip?: string;
}

export const FEATURE_HELP = {
  netWorth: {
    title: 'Net worth',
    summary:
      'Live sum of all active Assets (cash, banks, investments, and positive receivables) minus Liabilities. Negative asset balances reduce net worth automatically.',
    example:
      '₹1,20,000 Bank + (-₹10,000) Asset adjustment - ₹30,000 Card debt = ₹80,000 Net worth.',
  },
  cashFlow: {
    title: 'Monthly cash flow',
    summary:
      'Compares posted Income against Expense entries over each month. Internal transfers between your own bank, card, or wallet accounts never inflate income or spending.',
  },
  safeToSpend: {
    title: 'Safe to spend',
    summary:
      'Calculates what you can spend freely over the next 30 days: liquid Cash & Bank balances minus remaining unspent budget targets and upcoming scheduled bills.',
    example:
      '₹30,000 Liquid - ₹10,000 Reserved Budget - ₹5,000 Bills Due = ₹15,000 Safe to Spend (about ₹500/day).',
  },
  budgetPlans: {
    title: 'Budget plans vs Envelopes',
    summary:
      'Plans divide monthly income across categories by percentage (<= 100%) or fixed targets, with optional weekly income tracking and capped rollover.',
    bullets: [
      'Budget Plan: Allocates total income cleanly into category percentages or fixed caps and warns at 50%, 80%, and 100%.',
      'Category Envelope: Standalone spending cap tied to one or more Expense accounts or tags.',
    ],
    tip: 'Use percentage plans when income fluctuates, and envelopes or fixed caps for fixed monthly bills.',
  },
  goals: {
    title: 'Savings goals',
    summary:
      'Track target milestones cleanly. Linked goals read live progress straight from the linked savings/asset account balance; contributing posts a real double-entry transfer.',
  },
  recurring: {
    title: 'Recurring bills & rules',
    summary:
      'Automate repeating rent, salary, EMIs, and subscriptions on fixed schedules.',
    bullets: [
      'Auto-post: Records entries on schedule automatically.',
      'Ask first (Draft): Queues a draft reminder for your sign-off before hitting your ledger.',
    ],
  },
  transactions: {
    title: 'Double-entry activity & drafts',
    summary:
      'Every transaction debits one account and credits another so books stay balanced. Pull down to refresh anytime; drafts from rules, notifications, or AI appear at the top for review.',
    tip: 'Use Tags (like "travel", "80C", or "medical") to group Tax deductions and trips without cluttering Expense categories.',
  },
  entryKinds: {
    title: 'Expense, Income, Transfer & Journal',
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
    summary:
      'Assets (banks, cash, investments) show what you own; Liabilities (credit cards, loans) show what you owe; Person accounts represent shared balances with friends.',
    bullets: [
      'Receivable balance (> 0): They owe you - counts as an Asset.',
      'Payable balance (< 0): You owe them - behaves like a payable.',
    ],
  },
  splitEntryTypes: {
    title: 'Shared entry types',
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
    summary:
      'Your fixed personal Bank, Wallet, or Card account for this group. fynd.money uses it when posting your share or settlement. Expense, Asset, Liability, and Income category accounts differ per entry, so Auto-post prompts you to choose them rather than guessing.',
    example:
      'Set HDFC Savings here. When Bob adds "Internet Bill ₹1,000", fynd.money pairs HDFC Savings/Receivable once you select your Utilities Expense account.',
  },
  postingMode: {
    title: 'Group posting & approval rules',
    summary: 'Controls when group entries move into each fynd.money member’s personal books:',
    bullets: [
      'Draft: Everyone posts their own share manually when ready.',
      'Auto post: Immediately posts the creator’s share (and others’ shares when an explicit category account applies).',
      'Approve first: Holds new items until every fynd.money member approves (requires all members to have a registered fynd.money account; non-fynd users are not allowed).',
    ],
  },
  crossNet: {
    title: 'Cross-net settlement',
    summary:
      'Group-level simplification that collapses multi-person chains into minimum direct transfers and creates balanced counterparty GL adjustment entries.',
    example:
      'If A owes B ₹100 and B owes C ₹200, Cross-Net suggests A pays C ₹100 and B pays C ₹100, plus balanced counterparty GL entries.',
  },
  splitGroupDeleteAndInvites: {
    title: 'Invites, receipts & deleting groups',
    summary:
      'Receipts attach directly to shared entries (stored on Cloudflare R2/disk) so all members can view them.',
    bullets: [
      'Unregistered emails receive a fynd.money join invite first, then the group invite automatically.',
      'Deleting a group removes only the group container - already-posted transactions remain safely in everyone’s ledger.',
    ],
  },
  connectAi: {
    title: 'Connect AI (MCP)',
    summary:
      'Connect Claude, Cursor, or compatible assistants via MCP OAuth 2.1 (Password or Google Sign-In) or a Personal Access Token (PAT).',
    bullets: [
      'Draft write mode ensures AI suggestions wait for your approval before affecting balances.',
      'Audit log tracks every tool call and can be paused anytime to reduce database storage.',
    ],
  },
  aiEngineModes: {
    title: 'Cloud API vs On-Device AI',
    summary:
      'Pick how fynd.money AI thinks. Keys and models stay on your device only.',
    bullets: [
      'Cloud API (BYOK): Use your own Gemini, OpenAI, Claude, OpenRouter, Groq, or Ollama key for the fastest, highest-accuracy assistant and tool calling.',
      'On-Device Local AI: Downloads a compact GGUF model onto your phone so AI chat and alert parsing work completely offline (requires a compiled 64-bit APK/IPA build).',
    ],
    tip: 'If you have internet, Gemini 2.5 Flash or GPT-4o mini works great with a free/low-cost API key. Use Local AI when you want zero external API calls.',
  },
  aiSafetyRules: {
    title: 'AI safety & draft mode',
    summary:
      'Control how much fynd.money AI asks before updating your ledger:',
    bullets: [
      'Ask before saving: Shows an interactive preview card in chat where you can confirm or change the paying bank/card and category.',
      'Run automatically: Saves matched entries right away when both paying account and category are clear.',
      'Save as Draft: Holds new entries in Drafts until you tap Post to Ledger - recommended while trying out a new model.',
    ],
  },
  modulesAndNav: {
    title: 'Modules & layout customization',
    summary:
      'Enable only the fynd.money tools you use daily (such as Shared Groups, Investments, Debts, Tax, or AI) to keep tabs uncluttered. Disabled modules hide from navigation without deleting data.',
  },
  accountDeletion: {
    title: 'Account deletion & data reset',
    summary:
      'Both sensitive actions verify with your Password or a 6-digit Email OTP.',
    bullets: [
      'Reset financial data: Clears personal transactions, accounts, budgets, and goals while keeping your login active.',
      'Delete account permanently: Wipes all personal data, receipts, sessions, MCP logs, and device caches and logs you out - while safely transferring shared groups you created with other fynd.money members so their group history remains intact.',
    ],
  },
} as const satisfies Record<string, FeatureHelpItem>;

export type FeatureHelpKey = keyof typeof FEATURE_HELP;
