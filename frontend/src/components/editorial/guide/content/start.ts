import type { GuideFeature } from '../types';

export const START_FEATURES: GuideFeature[] = [
  {
    id: 'getting-started',
    title: 'Start here: your first 10 minutes',
    group: 'Start here',
    eyebrow: 'New to Fynd.Money',
    intro: [
      'Fynd.Money is a money diary that does the maths for you. You write down what came in and what went out, and Fynd.Money keeps your account balances, budgets, goals and reports correct from that one record.',
      'You do not need to know anything about finance apps or computer commands. This page walks through every feature in plain English, in the order most people meet them. If a word is unfamiliar, the glossary at the end explains it.',
      'You only need an email address and about ten minutes. No bank login is needed: you type or import what happened.',
    ],
    example:
      'Meera signs up on her phone, adds her salary account with the balance she sees in her banking app, records ₹320 for groceries, sets a ₹12,000 monthly food budget and a ₹50,000 emergency-fund goal. Her balance, budget and goal all update at once.',
    requirement: 'An email address (or a Google account on the web) and the current balance of one bank account or wallet. Nothing else is required to begin.',
    facts: [
      { label: 'What you get after setup', value: 'Correct account balances, a spending breakdown, one budget with a progress bar and one savings goal.' },
      { label: 'Where to do it', value: 'Any modern web browser, or the Fynd.Money app for Android and iPhone. Both stay in sync when you use the same account.' },
      { label: 'Money is stored in paise', value: 'Fynd.Money keeps every amount as whole paise (₹1 = 100 paise), so ₹10.50 and ₹10.55 never drift apart through rounding.' },
      { label: 'Nothing is shared by default', value: 'Your ledger is private to your login. Sharing happens only when you deliberately add people to a split group.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the Fynd.Money website',
        steps: [
          { title: 'Create your account', detail: 'Open the sign-up page and enter your name, email and a password, or choose Continue with Google. If email confirmation is on, click the link sent to your inbox.' },
          { title: 'Add your first account (a bank account or cash wallet)', detail: 'Open Accounts and choose Add account. Pick a category: Savings for a bank account, or Cash for the cash wallet in your pocket. Give the ledger a name like "Salary account" and enter today’s balance as the opening balance. In Fynd.Money every account is a ledger with its own balance; a category is the group it sits under, so you can have several bank accounts (Salary account, Joint account) all grouped under Savings.', see: 'Ledgers, accounts and categories', links: [{ label: 'What a ledger and a category are', id: 'accounts-categories' }] },
          { title: 'Record one real transaction (two ledgers: where it left from and what it was for)', detail: 'Open Transactions and add something you actually paid for today. Enter the amount, then choose two ledger accounts: the account the money left from (your bank account or cash wallet ledger) and the expense ledger it belongs to, for example a "Swiggy" ledger grouped under the Food category. If you do not have an expense ledger or category for it yet, add one first — the app comes with categories like Food, Rent and Groceries, and you can create your own.', see: 'Recording transactions', links: [{ label: 'Ledgers, categories and predefined categories', id: 'accounts-categories' }, { label: 'Recording transactions', id: 'transactions' }] },
          { title: 'Set one budget', detail: 'Open Budgets, choose a category such as Food, set ₹12,000 for this month and save. The progress bar already shows what you have spent.', see: 'Budgets', links: [{ label: 'Budgets', id: 'budgets' }] },
          { title: 'Add one goal', detail: 'Open Goals, name it "Emergency fund", set the target amount and, if you like, the account where you will keep it.', see: 'Savings goals', links: [{ label: 'Savings goals', id: 'goals' }] },
          { title: 'Install it like an app (optional)', detail: 'Fynd.Money is a progressive web app. Use your browser’s Install or Add to Home Screen option to get an icon and offline shell.' },
        ],
        after: 'That is the whole loop. Everything else — recurring bills, statement import, reports, tax, automations — builds on these four habits: an account, a transaction, a budget and a goal.',
      },
      mobile: {
        available: true,
        headline: 'On the Fynd.Money phone app',
        steps: [
          { title: 'Install and open the app', detail: 'Install Fynd.Money from Google Play or the App Store, then open it and choose Create account.' },
          { title: 'Choose how to keep your books', detail: 'You can sign in to the same account as the website (Cloud sync) or start in on-device mode, where the ledger is an encrypted vault that stays on the phone.', see: 'The Fynd.Money phone app' },
          { title: 'Add a bank account or cash wallet', detail: 'Use the + button and choose Account. Pick the Savings category for a bank account or Cash for the cash you keep with you, give the ledger a name and enter its balance today. Every account you add is a ledger with its own balance, grouped under a category.', links: [{ label: 'What a ledger and a category are', id: 'accounts-categories' }] },
          { title: 'Record one real expense', detail: 'Choose + then Transaction. Enter what you paid for today, pick the account ledger the money left from (your bank account or cash wallet) and the expense ledger it was for, such as a Zomato or Swiggy ledger under the Food category. Create the expense ledger or category first if it is missing.', links: [{ label: 'Ledgers, categories and predefined categories', id: 'accounts-categories' }, { label: 'Recording transactions', id: 'transactions' }] },
          { title: 'Add a budget and a goal', detail: 'Open the Plan tab for budgets and goals, then return to the Home tab to see your progress.', links: [{ label: 'Budgets', id: 'budgets' }, { label: 'Savings goals', id: 'goals' }] },
        ],
        after: 'Pull down on a list to refresh. If you started on-device, you can later offer to bring that ledger into a server account when you sign in.',
      },
    },
    faq: [
      { question: 'Do I have to connect my bank?', answer: 'No. Fynd.Money never asks for bank credentials. You enter transactions by hand, import a bank statement file, or forward bank alerts through the phone app’s notification capture.' },
      { question: 'Is Fynd.Money free?', answer: 'Yes. It is open source and can be used on the public website, on your phone, or on a server you run yourself. Costs only appear if you choose paid third-party services such as an AI provider or cloud hosting.' },
      { question: 'I typed 500 instead of 5000. Can I fix it?', answer: 'Yes. Open the transaction, edit the amount and save. Or delete it — it goes to Trash, where it can be restored.' },
    ],
    developer: {
      summary: 'The sign-up, account and transaction screens talk to the REST API; the same operations are available to scripts and MCP clients.',
      endpoints: ['POST /api/auth/register', 'POST /api/accounts', 'POST /api/transactions', 'POST /api/budgets', 'POST /api/goals'],
      files: ['frontend/src/pages/GuidePage.tsx', 'frontend/src/components/OnboardingWizard.tsx', 'backend/src/routes/auth.ts'],
    },
    keywords: ['onboarding', 'first steps', 'sign up', 'beginner', 'new user', 'tutorial'],
  },
  {
    id: 'what-is-fynd-money',
    title: 'What Fynd.Money is and how it thinks',
    group: 'Start here',
    eyebrow: 'The idea in plain English',
    intro: [
      'Most expense apps keep one long list of spending. Fynd.Money keeps proper books: every transaction has two sides, money leaving one place and arriving in another. A purchase is not just "₹320 spent"; it is ₹320 leaving your bank and ₹320 going to Food. That is why balances always add up and reports you have not seen yet already work.',
      'Think of a shopkeeper’s ledger: each page is an account, and each line has a debit and a credit. You never have to write both sides — you fill in a simple form and Fynd.Money writes the bookkeeping for you.',
      'You can also run Fynd.Money in three ways: the hosted website, the Android/iPhone app, or your own server with Docker.',
    ],
    example:
      'You pay ₹1,200 to a restaurant with your credit card. Fynd.Money writes it as: Food (an expense) goes up by ₹1,200, and the amount you owe on the credit card (a liability) goes up by ₹1,200. When you later pay the card bill, the bank balance falls and the card debt falls — no expense is counted twice.',
    facts: [
      { label: 'Accounts are ledgers', value: 'Every account is a ledger with its own balance: each bank account, each cash wallet, each credit card, loan or investment. You can have several — say Salary account and Joint account — as separate ledgers.' },
      { label: 'Categories group ledgers', value: 'A category is a group of ledgers with the same purpose. Your two bank ledgers can both sit under Savings; a Zomato ledger and a Swiggy ledger can both sit under Food. Fynd.Money provides predefined categories, and you can create your own.' },
      { label: 'Transfers move money', value: 'Moving ₹5,000 from a bank to a wallet changes two balances and is not spending.' },
      { label: 'Everything is in ₹', value: 'Amounts are stored in paise and displayed in Indian rupees with Indian digit grouping.' },
      { label: 'Open source', value: 'The code is public. You can inspect it, suggest fixes or host it for your family.' },
      { label: 'Nothing leaves your books unless you ask', value: 'Reports, insights and exports are generated from your own data on your own server.' },
    ],
    diagram: {
      title: 'One simple form, two sides of the book',
      caption: 'You enter the top row. Fynd.Money records the bottom row so every report and balance stays correct.',
      nodes: [
        { label: 'You pay ₹320 for groceries', detail: 'Choose account: Bank · Category: Food · Date: today' },
        { label: 'Bank balance falls ₹320', detail: 'A credit on the asset (bank) side' },
        { label: 'Food spending rises ₹320', detail: 'A debit on the expense category side' },
        { label: 'Budgets and reports update', detail: 'Food budget bar moves; profit-and-loss shows ₹320' },
      ],
    },
    platforms: {
      web: { available: true, headline: 'Using Fynd.Money on the web', steps: [{ title: 'Open the website and sign in', detail: 'The dashboard is your home. Use the search or command palette (Ctrl/⌘ + K) to jump to any screen.' }] },
      mobile: { available: true, headline: 'Using Fynd.Money on the phone', steps: [{ title: 'Sign in or use on-device mode', detail: 'The bottom tabs are Home, Transactions, Plan, Accounts, Investments, Debts and Settings.' }] },
    },
    faq: [
      { question: 'Is this the same as double-entry accounting?', answer: 'Yes, under the hood. You are not expected to learn accounting; the forms keep the two sides balanced. The Reports section shows the full statements if you are curious.' },
      { question: 'What happened to the old FinTrack name?', answer: 'The product is called Fynd.Money. Older links and the source repository still use the folder and repository name for technical reasons; your data and features are the same.' },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'Recording transactions', id: 'transactions' },
    ],
    developer: {
      summary: 'Every amount in the API is an integer number of paise inside a JSON string. Transactions create balanced ledger postings atomically.',
      files: ['backend/src/services/ledger.ts', 'docs/INVENTORY.md'],
    },
    keywords: ['double entry', 'ledger', 'how it works', 'overview', 'three ways'],
  },
  {
    id: 'accounts-categories',
    title: 'Ledgers, accounts and categories explained',
    group: 'Start here',
    eyebrow: 'Accounts are ledgers; categories group them',
    intro: [
      'Fynd.Money keeps a double-entry ledger: a book where every movement of money is written down on two or more ledger accounts. An account in the app is one of those ledgers, with its own balance — each bank account you own, each cash wallet, each credit card, loan, investment or asset is a separate ledger. If you have two bank accounts, for example "Salary account" and "Joint account", you add each one as its own ledger account.',
      'A category is a group of ledgers with a shared purpose. Your "Salary account" and "Joint account" ledgers can both be grouped under the Savings category; a "Zomato" ledger and a "Swiggy" ledger can both be grouped under the Food category. Grouping lets reports show your spending on Food across every food ledger at once, while each ledger still keeps its own balance and history.',
      'Fynd.Money provides predefined categories for every type, seeded for each user, and you can create your own custom categories too. The predefined ones are: for assets — Savings, Current, Cash and Wallet (these feed the liquid-cash views), Stock, Mutual Fund, Crypto, ETF, Bond, Gold and Other Investment (these feed Investments), Receivable (used by Splits and receivables), plus Property, Vehicle and Other Asset; for liabilities — Credit Card, Loan, Mortgage, Payable, Overdraft and Other Liability; for income — Salary, Freelance, Business, Dividend, Interest, Rental, Refund, Gift, Bonus, Grant and Other Income; for expenses — Food, Groceries, Rent, Utilities, Transportation, Entertainment, Health, Shopping, Travel, Education, Insurance, Tax, Donation, Subscriptions, Personal Care, Home, Kids, Pets and Other Expense; and equity categories Opening Balance (used for opening balances), Capital and Retained Earnings.',
      'Categories marked as system categories are read by a feature (for example Credit Card, Loan, Mutual Fund or Receivable), so they cannot be renamed or deleted without breaking that feature. Your own categories are free to rename and delete. All ledgers and categories together are the chart of accounts, under Accounts / Chart of accounts on the web and under Accounts on the phone.',
      'When you record an expense you choose two ledger accounts: the payment ledger the money left from (a bank account or cash wallet ledger) and the expense ledger it was for (for example your Swiggy ledger under the Food category). If no ledger fits what you paid for, add one under a category, or create a new category first.',
    ],
    example:
      'Rohan has ledgers for HDFC Savings (₹84,000), Salary account (₹1,20,000) and cash in his wallet (₹1,500) — bank and cash ledgers grouped under Savings and Cash — plus ICICI Credit Card (owes ₹6,200) under Credit Card and Car Loan (owes ₹2,40,000) under Loan. For food he keeps two expense ledgers, Zomato and Swiggy, both under the Food category. When he pays ₹320 to Swiggy from his wallet, the cash ledger falls by ₹320 and the Swiggy ledger rises by ₹320; the Food category report shows both Zomato and Swiggy spending together.',
    requirement: 'At least one ledger account (for example a bank account ledger or a cash wallet ledger) to record anything. An expense also needs an expense ledger under an expense category — Fynd.Money seeds common categories and ledgers for you, and you can add your own.',
    facts: [
      { label: 'What a ledger is', value: 'A book of every movement of money. Each transaction writes two lines, one on each ledger account involved, so the books always stay balanced.' },
      { label: 'Accounts are ledgers', value: 'Every account you add is a ledger with its own balance: each bank account, each cash wallet, each card, loan, investment or asset.' },
      { label: 'Categories group ledgers', value: 'A category is a folder of ledgers with the same purpose. Several bank ledgers can sit under Savings; Zomato and Swiggy ledgers can both sit under Food. Reports and budgets use categories to total them.' },
      { label: 'Predefined categories', value: 'Seeded automatically: Assets — Savings, Current, Cash, Wallet, Stock, Mutual Fund, Crypto, ETF, Bond, Gold, Other Investment, Receivable, Property, Vehicle, Other Asset. Liabilities — Credit Card, Loan, Mortgage, Payable, Overdraft, Other Liability. Income — Salary, Freelance, Business, Dividend, Interest, Rental, Refund, Gift, Bonus, Grant, Other Income. Expenses — Food, Groceries, Rent, Utilities, Transportation, Entertainment, Health, Shopping, Travel, Education, Insurance, Tax, Donation, Subscriptions, Personal Care, Home, Kids, Pets, Other Expense. Equity — Opening Balance, Capital, Retained Earnings.' },
      { label: 'System categories have a purpose', value: 'Some predefined categories feed a feature and cannot be renamed or deleted: Savings, Current, Cash and Wallet for liquid cash; Stock, Mutual Fund, Crypto, ETF, Bond, Gold and Other Investment for Investments; Receivable for Splits; Credit Card for cards; Loan and Mortgage for debts; Opening Balance for opening balances.' },
      { label: 'Custom categories', value: 'Create your own categories under any type (for example Hobby ledgers under a "Hobbies" expense category). Custom categories can be renamed or deleted; ledgers inside them keep their history or move to another category.' },
      { label: 'Why an expense needs two ledgers', value: 'The payment ledger (bank account or cash wallet) says where the money left from; the expense ledger under its category says what it was spent on. Fynd.Money needs both because the second side of the book would otherwise be missing.' },
      { label: 'Opening balance', value: 'The amount already in a ledger on the day you start. Later transactions change it from there.' },
      { label: 'Credit cards work like debts', value: 'A card purchase increases what you owe; paying the bill reduces it without counting as a new expense.' },
      { label: 'Archiving vs deleting', value: 'You can archive an account you no longer use — it disappears from pickers but keeps its history. Deleting is only allowed when it has no transactions, or through a confirmed permanent delete.' },
      { label: 'Tags', value: 'Free-form labels such as #goa-trip or #work-reimbursable can be put on any transaction and searched or reported on later.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Add a ledger account (bank account or cash wallet)', detail: 'Open Accounts and choose Add account. Pick a category: Savings for a bank account, or Cash for the cash you keep with you. Give the ledger a name like "Salary account" and enter its opening balance. Repeat for every bank account, wallet, card, loan or investment ledger you have.', links: [{ label: 'Record your first transaction', id: 'transactions' }] },
          { title: 'Add an expense ledger or a custom category', detail: 'Open Chart of accounts. To track Swiggy and Zomato separately, add each as a ledger under the Food category; to group something new, create a custom category first and add ledgers under it.' },
          { title: 'Archive an old account', detail: 'Open the account’s menu and choose Archive. Historical transactions stay in reports.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Open the Accounts tab', detail: 'See every ledger with its balance, grouped by category; tap + to add a bank account, cash wallet or another ledger.' },
          { title: 'Edit or add categories', detail: 'Open Chart of accounts from the account screens to add or rename custom categories and the ledgers inside them.' },
        ],
      },
    },
    faq: [
      { question: 'Why does a transaction ask for an account and a category?', answer: 'Every transaction has two sides. One is the ledger account the money left from (a bank account or cash wallet); the other is the expense ledger it was for, which sits under a category such as Food. A transfer only needs two ledger accounts because no income or expense happened.' },
      { question: 'Is a cash wallet an account?', answer: 'Yes. Cash is a ledger account grouped under the Cash category, just like a bank account is a ledger grouped under Savings. Add one with the cash you have today so cash payments change its balance.' },
      { question: 'Can I have two bank accounts and two food ledgers?', answer: 'Yes. Add each bank account as its own ledger under Savings, and each food place (for example Zomato and Swiggy) as its own ledger under Food. Reports roll them up by category, and each ledger keeps its own balance.' },
      { question: 'Do I have to create categories before I can record an expense?', answer: 'Fynd.Money already seeds common categories such as Food, Rent and Groceries. If you need a new expense ledger or custom category, add it in Chart of accounts, then pick it on the transaction.' },
    ],
    troubleshooting: [
      { problem: 'The opening balance is wrong', fix: 'Edit the account and correct the opening balance. If the account already has transactions, prefer adding an adjusting transaction dated today so history stays honest.' },
      { problem: 'I cannot delete an account', fix: 'It has transactions. Archive it instead; permanent delete requires an explicit confirmation of everything that will be removed.' },
      { problem: 'A category is missing from the dropdown', fix: 'It may be archived, or you may be adding income while looking only at expense categories. Check the category’s type in Chart of accounts, or create the missing category or ledger.' },
      { problem: 'A predefined category cannot be renamed or deleted', fix: 'It is a system category that a feature reads (for example Credit Card, Loan, Mutual Fund or Receivable). Create your own custom category for the grouping you want.' },
    ],
    related: [
      { label: 'What Fynd.Money is and how it thinks', id: 'what-is-fynd-money' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Plain-English glossary', id: 'glossary' },
    ],
    developer: {
      endpoints: ['GET /api/accounts', 'POST /api/accounts', 'PATCH /api/accounts/:id', 'POST /api/accounts/:id/archive', 'GET /api/categories', 'POST /api/categories'],
      files: ['backend/src/routes/accounts.ts', 'backend/src/routes/categories.ts', 'backend/src/lib/categories.ts', 'backend/src/lib/default-categories.ts', 'frontend/src/components/ChartOfAccountsTab.tsx'],
    },
    keywords: ['account', 'ledger', 'ledger account', 'category', 'categories', 'chart of accounts', 'predefined categories', 'custom category', 'system category', 'opening balance', 'bank account', 'cash wallet', 'archive', 'tags'],
  },
  {
    id: 'transactions',
    title: 'Recording transactions',
    group: 'Start here',
    eyebrow: 'The one habit that runs everything',
    intro: [
      'A transaction is one thing that happened to your money: a salary credited, a bill paid, a cup of coffee bought, money moved to savings. Because Fynd.Money keeps a double-entry ledger, every transaction has two sides, so you pick two ledger accounts: the payment account the money moved through (a bank account or a cash wallet ledger) and the expense or income ledger it was for, chosen from a category — for example a Swiggy ledger under Food when you order food on Swiggy, or the Salary ledger under Salary for your pay.',
      'For an expense, both are required. The account answers "where did the money leave from?" and the expense category answers "what was it spent on?". If the expense category you need is not in the list, add it in Chart of accounts first. A transfer is the exception: it moves money between two balance accounts (say bank to cash wallet) and needs no category because nothing was earned or spent.',
      'Fynd.Money offers three shapes: a simple expense or income, a transfer between two of your accounts, and a multi-line entry when one payment covers several purposes. It also warns you about likely mistakes before saving.',
      'If you are not sure about a detail yet, save it as a draft and finish it later.',
    ],
    example:
      'One supermarket bill of ₹2,340: ₹1,800 is groceries, ₹340 is household supplies and ₹200 is a birthday card. A multi-line transaction records the three categories in one go against the bank account, so the bank balance matches the single debit on your statement.',
    requirement: 'For an expense: one payment ledger account (a bank account or cash wallet ledger) and one expense ledger under an expense category (for example a Swiggy ledger under Food). For income: a payment ledger and an income ledger under an income category. For a transfer: two ledger accounts to move money between. Fynd.Money seeds common categories such as Food, Rent and Groceries, so you can usually start straight away.',
    facts: [
      { label: 'Two ledger accounts per entry', value: 'The account ledger (bank account or cash wallet) is where money moved; the expense or income ledger from its category explains why. Both lines are written together so your balances and reports stay in step.' },
      { label: 'Everyday fields', value: 'Date, amount, type (expense, income or transfer), account, category, optional note, tags and receipt.' },
      { label: 'Edit and duplicate', value: 'Open any row to edit it, duplicate it for a similar payment, or delete it to Trash.' },
      { label: 'Guardrails', value: 'Fynd.Money asks for confirmation before an amount that is unusually large, a payment that would overdraw cash or a wallet, or a duplicate-looking entry.' },
      { label: 'Quick add', value: 'A compact add bar and the command palette let you record the common case in seconds; on the phone there is a Quick Entry action and a home-screen widget.' },
      { label: 'Drafts', value: 'Save with status Draft when you are missing a receipt or a detail. Drafts do not change balances until posted.' },
      { label: 'Recurring', value: 'Bills that repeat can be set up once as recurring and generated on schedule.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Open Transactions and choose Add', detail: 'Pick Expense, Income or Transfer at the top.' },
          { title: 'Fill the amount, account and category', detail: 'For an expense, choose the account the money left from (a bank account or cash wallet ledger) and the expense ledger it was for, picked from its category (for example a Swiggy ledger under Food). Add a new expense ledger or category in Chart of accounts if yours is not listed.', links: [{ label: 'Ledgers and categories explained', id: 'accounts-categories' }] },
          { title: 'Split across categories if needed', detail: 'Choose Add line to put parts of one payment into different categories. The lines must add up to the total.' },
          { title: 'Attach a receipt and save', detail: 'Optional: attach a photo or file, add tags, then Save. A draft stays editable until you post it.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Tap the + button', detail: 'The form opens with Expense selected and today’s date.' },
          { title: 'Enter the amount first', detail: 'The big keypad makes this fast. Then choose the account ledger (bank account or cash wallet) and the expense ledger from its category (for example Swiggy under Food). Add a missing expense ledger or category in Chart of accounts first.', links: [{ label: 'Ledgers and categories explained', id: 'accounts-categories' }] },
          { title: 'Use the camera for a receipt', detail: 'Attach or scan the paper bill from the same form.' },
          { title: 'Save', detail: 'The transaction appears at the top of the Transactions tab and in Home totals.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'A warning says the payment would overdraw cash', fix: 'That account’s balance would go below zero. Check the account, or record the correct opening balance if it is out of date. You can still confirm if it is intentional.' },
      { problem: 'My split lines do not match the total', fix: 'The category lines must sum exactly to the transaction amount. Adjust the last line or add another line.' },
      { problem: 'I recorded money twice', fix: 'Delete the extra copy — it goes to Trash, not straight out of the database. Fynd.Money may warn you when it looks like a duplicate.' },
    ],
    faq: [
      { question: 'Can I change a transaction’s date into a closed month?', answer: 'Yes. Reports are recalculated for the new date immediately; there are no closed periods to unlock.' },
      { question: 'What is the difference between deleting and voiding?', answer: 'Delete moves the entry to Trash, where it can be restored. Trash keeps the record for recovery; reports exclude trashed entries.' },
      { question: 'Why can’t I save an expense without a category?', answer: 'Because the expense ledger under that category is the second side of the ledger entry — for example your Swiggy ledger under Food — and without it nothing explains why the money went out. Add the missing expense ledger or category in Chart of accounts, then pick it.' },
      { question: 'Why is cash shown as an account?', answer: 'In Fynd.Money every place your money sits is a ledger account, so the cash in your wallet is an account of type Cash, just as your bank account is an account of type Bank. That is what lets a cash payment reduce your cash balance.' },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'What Fynd.Money is and how it thinks', id: 'what-is-fynd-money' },
      { label: 'Receipts and attachments', id: 'receipts' },
    ],
    developer: {
      summary: 'Heavy or unusual writes (large amounts, overdrafts, deletions) return a confirmation requirement instead of saving silently.',
      endpoints: ['GET /api/transactions', 'POST /api/transactions', 'PATCH /api/transactions/:id', 'DELETE /api/transactions/:id', 'POST /api/transactions/:id/restore'],
      files: ['backend/src/routes/transactions.ts', 'frontend/src/components/TransactionDialog.tsx', 'frontend/src/components/transactions/'],
    },
    keywords: ['expense', 'income', 'transfer', 'split', 'quick add', 'duplicate', 'overdraft', 'expense ledger', 'cash wallet', 'ledger', 'ledger account', 'category'],
  },
  {
    id: 'drafts-trash',
    title: 'Drafts, Trash and undo',
    group: 'Start here',
    eyebrow: 'Safe to make mistakes',
    intro: [
      'Nothing is lost by accident. A draft is an unfinished transaction that does not affect anything yet. Trash holds deleted transactions and other removed items so you can put them back. The ledger also keeps a history, so you can see what changed.',
      'AI and MCP connections can also propose drafts. Those arrive as drafts for you to review and post — never as posted entries — unless the connection holder deliberately chose Direct mode.',
    ],
    example:
      'Priya attaches a blurry receipt, lets the AI assistant read it, and saves the filled-in expense as a draft until she finds the missing category. Two days later she finishes it. Meanwhile, an expense she deleted by mistake is restored from Trash in one click.',
    facts: [
      { label: 'Drafts', value: 'Incomplete or unconfirmed entries that do not move balances. Post them to make them real.' },
      { label: 'Trash', value: 'Deleted transactions wait here before permanent removal. Restore returns them exactly as they were.' },
      { label: 'Trash on the web', value: 'Open the Trash tab under the ledger tools to see, restore or permanently empty removed items.' },
      { label: 'Permanent delete', value: 'Only empty the trash item by item or with a confirmed empty-trash action. Permanent deletion cannot be undone.' },
      { label: 'AI/MCP safety', value: 'Connections in Draft mode can create and update drafts, and post only after you approve them in the app.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Find drafts', detail: 'Drafts appear in the Transactions list marked Draft with an action to post or finish them.' },
          { title: 'Restore from Trash', detail: 'Open Trash, find the item and choose Restore.' },
          { title: 'Empty Trash permanently', detail: 'Choose permanent delete only when you are sure. The confirmation lists what will be removed.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Use the Drafts and Trash views', detail: 'Drafts can be finished from the transaction list; deleted items are listed under Trash in Settings or the ledger menu.' }] },
    },
    developer: {
      endpoints: ['GET /api/transactions?status=DRAFT', 'POST /api/transactions/:id/post', 'DELETE /api/transactions/:id', 'POST /api/transactions/:id/restore'],
      files: ['frontend/src/components/TrashTab.tsx', 'backend/src/routes/transactions.ts'],
    },
    keywords: ['draft', 'trash', 'delete', 'restore', 'undo', 'audit', 'history'],
  },
  {
    id: 'receipts',
    title: 'Receipts and attachments',
    group: 'Start here',
    eyebrow: 'Keep the proof with the entry',
    intro: [
      'Attach a photo or file — a bill, an invoice, a warranty card — to any transaction. Later, when you wonder what a ₹4,500 payment on 14 March was for, the receipt is one tap away.',
      'On the phone you can use the camera; on the web you can upload or drag a file. Receipts can also be kept before they are linked to a transaction and attached later.',
      'Where files are stored is your choice: on Fynd.Money’s own storage up to the 50 MB platform limit, in your own Google Drive, or in a Telegram chat you control.',
    ],
    example:
      'Arjun pays an electrician ₹2,800. He photographs the handwritten bill and attaches it. The electrician’s number is also saved on the attachment. Six months later the fan stops working; Arjun searches the vendor’s name and finds both the receipt and the transaction.',
    requirement: 'A transaction to attach to (or an empty receipt to attach later). On the phone, camera permission for taking pictures.',
    facts: [
      { label: 'One or many', value: 'A transaction can have more than one attachment.' },
      { label: 'AI reading', value: 'With an AI provider configured, a receipt photo can be read and turned into a draft transaction for you to check.' },
      { label: 'Storage choices', value: 'Fynd.Money storage (50 MB platform limit), Google Drive connected to your account, or Telegram. Choose in Storage settings on the web.' },
      { label: 'Unlinked receipts', value: 'Upload receipts first and link them to a transaction later — handy for a shoebox of bills.' },
      { label: 'Access control', value: 'A file can only be downloaded by its owner.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Open the transaction', detail: 'Or start a new one.' },
          { title: 'Add an attachment', detail: 'Use the receipt section to upload or drop a file. Give it a label such as "March electricity bill".' },
          { title: 'Choose where receipts live', detail: 'Open Storage settings and pick Fynd.Money, Google Drive (click Connect and sign in) or Telegram.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Tap the camera or paperclip', detail: 'In the transaction form or the receipts area.' },
          { title: 'Take or choose the photo', detail: 'A clear, well-lit shot helps if you want the AI to read the total and date.' },
          { title: 'Save', detail: 'The receipt is attached to the transaction.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'Upload fails', fix: 'Check the file size and type. On Fynd.Money storage the platform limit is 50 MB per file; switch to Google Drive or Telegram for larger scans.' },
      { problem: 'The receipt photo is unreadable to the AI', fix: 'Retake it flat and in good light, or type the details yourself — a draft is never auto-posted.' },
    ],
    developer: {
      endpoints: ['POST /api/attachments', 'GET /api/attachments/:id/file', 'DELETE /api/attachments/:id'],
      files: ['backend/src/routes/attachments.ts', 'frontend/src/components/StorageConnectionsCard.tsx'],
    },
    keywords: ['receipt', 'attachment', 'camera', 'upload', 'google drive', 'telegram', 'ocr'],
  },
  {
    id: 'shortcuts-privacy',
    title: 'Search, shortcuts, themes and privacy mask',
    group: 'Start here',
    eyebrow: 'Make the daily loop quick',
    intro: [
      'Small conveniences add up when you record money every day. Fynd.Money has a command palette, keyboard shortcuts, light and dark themes, and a privacy mask that hides amounts on screen.',
      'Global search finds transactions by note, category, tag, merchant or amount. The command palette is the fastest way to jump between screens without hunting through menus.',
    ],
    example:
      'At a café, Dev opens Fynd.Money on the web, presses Ctrl + K, types "add expense", enters ₹180 and closes it before his friend returns. At the office, he turns on the privacy mask so his balance is not visible to passers-by.',
    facts: [
      { label: 'Command palette', value: 'Press Ctrl + K (or ⌘ + K on Mac) to jump to screens and common actions, or use the search box.' },
      { label: 'Search', value: 'Looks inside transaction notes, categories, tags and amounts. On the phone, the search bar sits on the transaction list.' },
      { label: 'Themes', value: 'Light and dark themes follow the system or your choice; the dark theme is tuned for OLED screens.' },
      { label: 'Privacy mask', value: 'Hides amounts shown on screen without changing the data. Toggle it from the profile or the top bar.' },
      { label: 'Currency', value: 'Amounts display in Indian rupees with lakh and crore grouping.' },
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Try Ctrl/⌘ + K', detail: 'Start typing an action such as "Budgets", "Reconcile" or "Add transaction" and press Enter.' }, { title: 'Toggle the privacy mask', detail: 'Look for the eye icon or the setting in Profile.' }] },
      mobile: { available: true, steps: [{ title: 'Change the theme and app lock', detail: 'Open Settings on the phone app. You can turn on fingerprint or face unlock and a daily reminder.' }] },
    },
    developer: {
      files: ['frontend/src/components/CommandPalette.tsx', 'frontend/src/components/ThemeToggle.tsx', 'frontend/src/pages/SearchPage.tsx'],
    },
    keywords: ['shortcut', 'command palette', 'search', 'privacy', 'mask', 'theme', 'dark mode'],
  },
];
