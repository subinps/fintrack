import type { GuideFeature } from '../types';

export const START_FEATURES: GuideFeature[] = [
  {
    id: 'getting-started',
    title: 'Start here: your first 10 minutes',
    group: 'Start here',
    eyebrow: 'Five small steps, then you are running',
    intro: [
      'Fynd.Money is a personal book-keeping app: you tell it what you earned, what you spent and what you saved, and it keeps the records, totals and reports so you do not have to. You open it in a web browser or as an app on your phone; both show the same data for your login.',
      'This page walks you through the very first session in order. Each step tells you what to click, what to type and what you should see afterwards. If a word is unfamiliar, ledger, category, opening balance, follow the inline link to the section that explains it.',
      'You do not need any setup to finish this page. Everything below works on a free account in a browser; the phone app works the same way once you install it and sign in.',
    ],
    requirement:
      'Nothing but an email address and a few minutes. Or on the Android/iOS phone app, choose "Use it offline" for an encrypted on-device vault with no account needed.',
    illustration: 'getting-started',
    facts: [
      { label: 'Time needed', value: 'About 10 minutes for the five steps below.' },
      { label: 'What you need', value: 'One real bank account (or cash wallet), today’s balance, and one real purchase you made today.' },
      { label: 'What you get', value: 'A working ledger with one account, one real transaction, one budget and one savings goal.' },
      { label: 'Where things are', value: 'The top navigation lists every area: Overview, Transactions, Accounts, Budgets, Goals and more. Press Ctrl + K (or ⌘ + K on Mac) to search for any screen by name.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'In the browser',
        steps: [
          {
            title: 'Create your account',
            detail:
              'Open the website and choose Sign up. Enter your name, email and a password you do not use anywhere else, then submit. If Continue with Google is shown, you can use it instead, you still get your own private ledger.',
            see: 'Fynd.Money asks for a 6-digit code sent to your email. Type it to confirm the address.',
          },
          {
            title: 'Sign in to your new book',
            detail:
              'After the code is accepted you land on the Overview screen with an empty book. A fresh book already contains the predefined categories and ledgers (bank, cash, salary, food, rent and so on) so you can start recording immediately.',
            see: 'Overview shows ₹0 net worth and an empty “recent activity” list.',
            links: [{ label: 'What net worth means', id: 'networth' }],
          },
          {
            title: 'Add your first ledger (a bank account or a cash wallet)',
            detail:
              'Open Accounts and choose Add account. Pick the type, for example Savings for a bank account or Cash for the cash in your pocket, give it a name like “HDFC Salary” or “Pocket cash”, and enter today’s balance in Opening balance. The opening balance is the amount already in that account today; you are not recording history, just the starting point.',
            see: 'Accounts now lists your ledger with its balance, and it is grouped under the category you picked (for example Savings).',
            links: [
              { label: 'What is a ledger, and how categories group them', id: 'accounts-categories' },
              { label: 'Opening balance explained', id: 'what-is-fynd-money' },
            ],
          },
          {
            title: 'Record one real transaction',
            detail:
              'Open Transactions and choose Add transaction (or the + button). Keep Expense selected. Enter the amount you actually paid today, pick the ledger the money left from (for example “HDFC Salary”), pick an expense category such as Food, add a short note like “Lunch with team”, and save. For an expense both the ledger and the category are needed: the ledger says where the money left from, the category says what it was for.',
            see: 'The transaction appears at the top of the list, and your ledger balance and monthly spending both drop by that amount.',
            links: [
              { label: 'Every field on the transaction form', id: 'transactions' },
              { label: 'Expense vs income vs transfer', id: 'what-is-fynd-money' },
            ],
          },
          {
            title: 'Set one budget',
            detail:
              'Open Budgets and choose Add budget. Pick the Food category (the same category you just used), set a monthly limit such as ₹6,000, and save. The budget bar now shows what you have spent against the limit.',
            see: 'Budgets shows a progress bar with the amount spent, what is left, and whether you are on track.',
            links: [
              { label: 'Budgets and safe to spend', id: 'budgets' },
              { label: 'Budget plans for several categories', id: 'budget-plans' },
            ],
          },
          {
            title: 'Create one savings goal',
            detail:
              'Open Goals, choose New goal, name it (for example “Emergency fund”), enter the target amount and an optional target date. Then contribute a small amount from your bank ledger so you can see the progress bar move.',
            see: 'The goal shows how much you have saved, the target, and the monthly amount suggested to reach it on time.',
            links: [{ label: 'How goal contributions post', id: 'goals' }],
          },
        ],
        after:
          'That is the whole loop: a ledger to hold money, a transaction to move it, a budget to limit a category and a goal to save towards. Everything else, recurring bills, statement import, reports, tax, automations, builds on these four habits. If you want to try the AI assistant or connect an AI tool by MCP, do that later in the “Automate and AI” group; it is optional.',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          {
            title: 'Install the app and sign in',
            detail:
              'Install the Fynd.Money app (or open the website and choose Add to Home Screen), then sign in with the same email and [hidden: stored credential] as the web, or sign up if you are new.',
            see: 'The Home tab opens with net worth, this month’s spending and your recent transactions.',
          },
          {
            title: 'Add your first account',
            detail:
              'Open the Accounts tab and tap +. Choose Savings for a bank account or Cash for a wallet, type the name and today’s balance, and save.',
            see: 'The account appears in the Accounts list with its balance.',
            links: [{ label: 'Ledgers and categories explained', id: 'accounts-categories' }],
          },
          {
            title: 'Record a purchase with the + button',
            detail:
              'Tap the + button on the Home or Transactions screen. Expense is selected and today’s date is filled in. Enter the amount, choose the ledger (account) and the expense category, and save.',
            see: 'The transaction appears in the list and the Home spending total updates immediately.',
            links: [{ label: 'Recording transactions', id: 'transactions' }],
          },
          {
            title: 'Turn on reminders and app lock (optional)',
            detail:
              'Open Settings › Notifications to allow the daily reminder, and turn on fingerprint or face lock if you want the app to ask before opening.',
            see: 'A daily reminder arrives at the time you picked, and the app locks when reopened.',
            links: [
              { label: 'Notifications and reminders', id: 'notifications' },
              { label: 'Security and privacy', id: 'security' },
            ],
          },
        ],
        after:
          'The phone app records to the same ledger as the website, so anything you type on one shows on the other. If you are using the private on-device ledger instead of an account, the data stays on that phone, read the mobile section before switching.',
      },
    },
    troubleshooting: [
      {
        problem: 'The verification email or code never arrives',
        fix: 'Check the spam folder, then wait a minute and request a new code. On a self-hosted server, the administrator needs SMTP settings for emails to be delivered at all.',
      },
      {
        problem: 'I picked the wrong account type for my bank account',
        fix: 'Open Accounts, edit the ledger and change its category to Savings. The transactions already recorded stay on the same ledger.',
      },
      {
        problem: 'My balance is negative after the opening balance',
        fix: 'An expense larger than the opening balance makes the ledger negative. Check the opening balance is today’s real balance and that the expense was not recorded twice.',
      },
    ],
    faq: [
      {
        question: 'Do I have to enter every old transaction?',
        answer: 'No. Start from today’s real balances as opening balances; the past is already summarised in those numbers. Import a bank statement later only if you want history for reports.',
      },
      {
        question: 'Is my data private?',
        answer: 'Your book is visible only to your login. You can download a full backup at any time, and on a phone you can also keep a private on-device ledger. See Security and privacy and Backups.',
      },
      {
        question: 'Which screen do I start on every day?',
        answer: 'The Home or Overview screen: it shows net worth, this month’s spending, budget bars and what is safe to spend. Record new transactions from the + button or the command palette.',
      },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Budgets', id: 'budgets' },
      { label: 'Savings goals', id: 'goals' },
      { label: 'How Fynd.Money keeps books', id: 'what-is-fynd-money' },
    ],
    keywords: ['start', 'first time', 'beginner', 'setup', 'sign up', 'signup', 'tutorial', 'first account', 'first transaction'],
  },
  {
    id: 'what-is-fynd-money',
    title: 'How Fynd.Money keeps books (without accounting jargon)',
    group: 'Start here',
    eyebrow: 'Double-entry, in plain words',
    intro: [
      'Most expense apps keep one list of spends. Fynd.Money keeps proper books: every transaction is recorded twice, once where the money came from and once where it went, so the totals always add up. This is called double-entry book-keeping, and it is the same idea a shop or an accountant uses.',
      'In plain words: when you pay ₹200 for lunch from your bank account, the bank account goes down by ₹200 and “Food” goes up by ₹200. Nothing appears from nowhere and nothing disappears. And when you invest ₹10,000 into a mutual fund or pay a ₹15,000 credit card bill, regular trackers miscount it as an expense; in Fynd.Money it stays a balanced transfer so your real spending never gets inflated.',
      'You never have to type two lines yourself. You fill in the normal form (amount, from which ledger, which category) and Fynd.Money writes both sides, called a journal entry, behind the scenes.',
    ],
    illustration: 'double-entry',
    example:
      'Dev pays ₹1,200 rent from his HDFC Salary bank ledger. Fynd.Money records: HDFC Salary −₹1,200 (an asset goes down) and Rent +₹1,200 (an expense goes up). The next day he moves ₹5,000 from HDFC Salary to his SBI Savings ledger. That is a transfer: HDFC Salary −₹5,000, SBI Savings +₹5,000. No expense is created, because nothing left his pocket, it only moved between two of his own ledgers.',
    facts: [
      { label: 'Account = ledger', value: 'Every place money sits or is spent is a ledger: a bank account, a cash wallet, a credit card, a loan or an expense bucket like Rent.' },
      { label: 'Category = a group of ledgers', value: 'Ledgers are grouped into categories for reporting. “Food” groups ledgers such as Zomato and Swiggy; “Savings” groups your bank ledgers. See Ledgers, accounts and categories explained.' },
      { label: 'Five types', value: 'Every category and ledger belongs to one of five types: Asset (what you own), Liability (what you owe), Income, Expense and Equity (your opening balances and capital).' },
      { label: 'Balanced by design', value: 'Every entry debits one ledger and credits another for the same amount, so the trial balance always has equal totals.' },
      { label: 'Reports for free', value: 'Because the books are double-entry, Fynd.Money can build a real profit-and-loss statement, balance sheet and cash flow, not just a pie chart.' },
      { label: 'You can still just add a spend', value: 'The simple form hides the second line. You only meet the full journal entries if you open a transaction’s details.' },
    ],
    diagram: {
      title: 'One ₹1,200 rent payment, written twice',
      caption: 'The form writes both sides for you. The expense side is a ledger too, grouped under the Rent category.',
      nodes: [
        { label: 'You fill the form', detail: '₹1,200 · from HDFC Salary · category Rent' },
        { label: 'Asset side', detail: 'HDFC Salary (Asset › Savings) −₹1,200' },
        { label: 'Expense side', detail: 'Rent (Expense › Rent) +₹1,200' },
        { label: 'Reports read both', detail: 'Bank balance falls · Rent total rises' },
      ],
    },
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'See it for yourself',
            detail: 'Record any expense, then open the transaction and look for the entry lines or the details view. You will see the two sides, the ledger that went down and the category/ledger that went up.',
          },
          {
            title: 'Check the books are sound',
            detail: 'Open Reports › Trial balance. The total of debit column and the total of credit column should be exactly equal for any date range. That is the proof your book is balanced.',
            links: [{ label: 'Trial balance and other reports', id: 'reports' }],
          },
        ],
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Plain forms only',
            detail: 'On the phone you can record every transaction with the same simple form; the double-entry happens behind it. Open a transaction to see its ledger and category.',
          },
        ],
      },
    },
    faq: [
      {
        question: 'Do I need to know debit and credit?',
        answer: 'No. You enter “spent ₹200 on Food from HDFC Salary” and Fynd.Money decides which side is debit and which is credit. The words appear only in the trial balance report and the developer details.',
      },
      {
        question: 'Why is my ₹5,000 transfer not counted as an expense?',
        answer: 'Because your money only moved between two of your own ledgers. Spending is counted when money goes to an expense category, see the transfer example above.',
      },
      {
        question: 'What is equity / opening balance?',
        answer: 'When you start, the bank already has some money in it. Fynd.Money records that as an opening balance, balanced against an equity ledger called Opening Balance, so the books stay balanced from day one.',
      },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Reports and exports', id: 'reports' },
      { label: 'Glossary', id: 'glossary' },
    ],
    keywords: ['double entry', 'accounting', 'journal', 'debit', 'credit', 'how it works', 'beginner'],
  },
  {
    id: 'accounts-categories',
    title: 'Ledgers, accounts and categories explained',
    group: 'Start here',
    eyebrow: 'Accounts are ledgers; categories group them',
    intro: [
      'In Fynd.Money, “account” and “ledger” mean the same thing: one real place where money sits or is spent, with its own name and balance. Every bank account you own is its own ledger, every cash wallet is its own ledger, and every expense bucket you want to track separately, Zomato, Swiggy, petrol, can be its own ledger too.',
      'A category is a group of ledgers. You might have two bank ledgers, “HDFC Salary” and “SBI Joint”, and you group both of them under the Savings category. You might have two expense ledgers, “Zomato” and “Swiggy”, and group both under the Food category. The category is what budgets and reports talk about; the ledger is where the money actually is.',
      'So the shape is always: type → category → ledger. For example: Asset → Savings → HDFC Salary; or Expense → Food → Zomato. You create the ledgers, and Fynd.Money groups them into categories so totals make sense.',
      'Fynd.Money comes with a set of predefined categories and ledgers so you can start immediately. Some of the predefined categories are special: features such as investments, loans, credit cards and split groups look for them by name, so they cannot be renamed or deleted (you can still add more ledgers under them). The rest are ordinary and you can rename, delete or add your own.',
    ],
    example:
      'Meera has two bank accounts and a cash box. She creates three ledgers: “HDFC Salary” (under the predefined Savings category), “SBI Joint” (also under Savings) and “Home cash” (under Cash). When she orders food, she records the expense from “HDFC Salary” and picks the Food category. Later she adds two ledgers of her own under Food, “Zomato” and “Swiggy”, so she can see separately how much each app costs her each month, while the Food budget still shows their combined total.',
    requirement:
      'Nothing to create categories first, the predefined set is already there. On mobile Local Mode, you can even create a missing ledger directly inside any empty account picker.',
    illustration: 'accounts-hierarchy',
    facts: [
      { label: 'Account = ledger', value: 'One real place money sits or is spent. Two bank accounts are two ledgers; two food apps can be two expense ledgers.' },
      { label: 'Category = group of ledgers', value: 'The heading that reports and budgets total by. “Savings” groups bank ledgers; “Food” groups Zomato, Swiggy and any other food ledger you add.' },
      { label: 'Three levels', value: 'Type (Asset, Liability, Income, Expense, Equity) → Category → Ledger. You pick a type when you create a category or account.' },
      { label: 'Predefined categories', value: 'Seeded for every new book so budgets, reports and features work out of the box. Some are locked because a feature reads them; see the list below.' },
      { label: 'Custom categories', value: 'You can add a category of your own at any time under any type, then put ledgers under it.' },
      { label: 'Opening balance', value: 'The amount already in a ledger on the day you start. Enter today’s real balance and Fynd.Money balances it against Opening Balance (equity) automatically.' },
      { label: 'Archiving vs deleting', value: 'A ledger that is no longer used should be archived rather than deleted, so old transactions still show a name.' },
      { label: 'Mobile', value: 'The phone uses the same ledgers and categories as the website, they are stored on the server, not per device.' },
    ],
    diagram: {
      title: 'Type → category → ledger',
      caption: 'Categories are headings; ledgers are the things with a balance. Two bank accounts sit under Savings, and Zomato and Swiggy sit under Food.',
      nodes: [
        { label: 'Type: Asset', detail: 'Things you own: bank, cash, investments' },
        { label: 'Category: Savings', detail: 'The group, Fynd.Money’s predefined liquid-cash category' },
        { label: 'Ledgers: HDFC Salary · SBI Joint', detail: 'Each has its own balance and appears separately' },
        { label: 'Type: Expense → Food', detail: 'Its ledgers: Zomato · Swiggy, the Food budget adds both' },
      ],
    },
    setupHeading: 'Step by step: add ledgers and custom categories',
    platforms: {
      web: {
        available: true,
        headline: 'In the browser',
        steps: [
          {
            title: 'Step 1, Add your first ledger',
            detail:
              'Open Accounts and choose Add account. Pick the type: Savings or Current for bank accounts, Cash for money in hand, Wallet for UPI wallets. Type the name (for example “HDFC Salary”). Enter today’s balance in Opening balance and, if you want, the date you are starting from. Save.',
            see: 'The ledger appears in Accounts under its category, with a balance equal to the opening balance.',
            links: [{ label: 'Why opening balance exists', id: 'what-is-fynd-money' }],
          },
          {
            title: 'Step 2, Add your second bank account under the same category',
            detail:
              'Choose Add account again, keep the type Savings, name it “SBI Joint”, enter its own opening balance and save. Both ledgers now sit under the same Savings category, they are separate ledgers, not one combined number.',
            see: 'Accounts lists both bank ledgers; the Savings category total is the sum of the two.',
          },
          {
            title: 'Step 3, Add a cash wallet',
            detail:
              'Choose Add account, type Cash, name it “Pocket cash” and enter the cash you have with you. Cash spending from this ledger will not disturb your bank ledger.',
            see: 'A separate cash ledger with its own balance. Transfers from the bank to cash are recorded with type Transfer, not as expenses.',
          },
          {
            title: 'Step 4, Create a custom category (optional)',
            detail:
              'Open Accounts or Categories (under the ledger tools) and choose Add category. Pick the type, Expense for spending, Income for earnings, Asset or Liability for balance-sheet groups, type the name (for example “Eating out”), and save. If you want to replace a predefined category, you can rename a normal (unlocked) one instead.',
            see: 'The new category appears in the list and is offered whenever you record a transaction or budget.',
          },
          {
            title: 'Step 5, Put ledgers under your custom category',
            detail:
              'Edit the category and add ledgers to it, or create a transaction from the new category. For meals, two ledgers work well: create “Zomato” and “Swiggy” as expense ledgers under Food or under your custom “Eating out” category.',
            see: 'When you record an expense and pick Zomato, the Food (or Eating out) total in reports and budgets includes it.',
          },
          {
            title: 'Step 6, Check the grouping in reports',
            detail:
              'Open Reports › Profit and loss for this month. Income and expense categories show the totals of every ledger inside them. Open the category to see the ledgers underneath.',
            see: 'You can tell from the report which category is expensive and, inside it, which ledger (Zomato vs Swiggy) causes it.',
            links: [{ label: 'Reports and exports', id: 'reports' }],
          },
        ],
        after:
          'Rename or delete a normal category from the same list. Locked categories (marked “predefined, used by a feature” below) do not offer delete or rename; you can still add your own ledgers under them.',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          {
            title: 'Add a ledger',
            detail: 'Open Accounts and tap +. Choose the type (Savings for a bank account, Cash for a wallet), enter the name and today’s balance as the opening balance, and save.',
          },
          {
            title: 'Add a custom category',
            detail: 'From Accounts or the category picker in a transaction, choose Add category, pick Expense or Income, type the name and save. It is available immediately in the picker.',
          },
          {
            title: 'Group two bank accounts under Savings',
            detail: 'Create each bank account as its own ledger with type Savings. Both show under Savings in the Accounts list and their sum is what reports use for that category.',
          },
        ],
      },
    },
    troubleshooting: [
      {
        problem: 'I cannot rename or delete a category',
        fix: 'It is a predefined category that a feature depends on (Investments, Debts, Liquid cash, Splits or Opening balances). Create your own category alongside it and move your new ledgers there.',
      },
      {
        problem: 'Two bank accounts show as one balance',
        fix: 'They were probably recorded as one ledger with a combined opening balance. Create a second ledger and transfer the difference, or edit the opening balances of the two ledgers.',
      },
      {
        problem: 'A transfer from the bank to cash shows as spending',
        fix: 'It was saved as an Expense. Delete it and record it again with type Transfer, from the bank ledger to the cash ledger.',
      },
      {
        problem: 'My custom category is missing from budgets',
        fix: 'Budgets are for Expense categories (and plans combine categories). Pick an Expense category in the budget form.',
      },
    ],
    faq: [
      {
        question: 'What is the difference between an account and a category again?',
        answer: 'An account (ledger) is one real place money is or was spent, “HDFC Salary” or “Zomato”. A category is a heading that groups ledgers, “Savings” or “Food”. Budgets and reports total by category; balances live on ledgers.',
      },
      {
        question: 'Can I have several ledgers in the same category?',
        answer: 'Yes, and it is normal. Two or three bank accounts under Savings, or Zomato and Swiggy under Food. Each ledger keeps its own balance; the category shows the total.',
      },
      {
        question: 'Which predefined categories are locked, and why?',
        answer: 'Savings, Current, Wallet and Cash feed liquid-cash totals; Stock, Mutual Fund, ETF, Bond, Gold, Crypto and Other Investment feed Investments; Receivable feeds split settlements; Credit Card feeds credit-card tracking; Loan and Mortgage feed loans and EMI schedules; Opening Balance holds your starting balances. Renaming them would silently break those features, so they are read-only.',
      },
      {
        question: 'What are the predefined categories I can rename?',
        answer: 'Everything else: income categories (Salary, Freelance, Business, Dividend, Interest, Rental, Refund, Gift, Bonus, Grant, Other Income), expense categories (Food, Groceries, Rent, Utilities, Transportation, Entertainment, Health, Shopping, Travel, Education, Insurance, Tax, Donation, Subscriptions, Personal Care, Home, Kids, Pets, Other Expense), asset categories (Property, Vehicle, Other Asset) and equity/liability extras (Capital, Retained Earnings, Payable, Overdraft, Other Liability).',
      },
      {
        question: 'Should I make a ledger for every shop?',
        answer: 'Only if you want to compare them. Most people keep one Food ledger and use notes or tags for merchant names. Make a ledger for a shop (Zomato, Swiggy) when you want its own monthly balance and report line.',
      },
    ],
    related: [
      { label: 'How Fynd.Money keeps books', id: 'what-is-fynd-money' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Budgets', id: 'budgets' },
      { label: 'Reports and exports', id: 'reports' },
      { label: 'Glossary', id: 'glossary' },
    ],
    developer: {
      summary:
        'The predefined catalog lives in backend/src/lib/categories.ts; entries with a `feature` field are locked. Ledgers are Account rows whose subType is the canonical category key.',
      endpoints: ['GET /api/accounts', 'POST /api/accounts', 'GET /api/categories', 'POST /api/categories', 'PATCH /api/categories/:id'],
      files: ['backend/src/lib/categories.ts', 'backend/src/lib/default-categories.ts', 'frontend/src/components/BankAccountsTab.tsx', 'frontend/src/components/ChartOfAccountsTab.tsx'],
    },
    keywords: ['ledger', 'account', 'category', 'categories', 'chart of accounts', 'opening balance', 'group', 'sub category', 'predefined', 'custom category', 'savings', 'food', 'zomato', 'swiggy'],
  },
  {
    id: 'transactions',
    title: 'Recording transactions',
    group: 'Start here',
    eyebrow: 'The one habit that runs everything',
    intro: [
      'A transaction is one money event: you paid someone, someone paid you, or you moved money between two of your own ledgers. Recording it takes a few seconds, and it is the habit everything else in Fynd.Money builds on, budgets, reports, net worth and tax simply read what you record.',
      'Every expense needs two things: the ledger the money left from, and the expense category (or ledger) it was spent on. The ledger answers “where did the money leave from?” and the category answers “what was it spent on?”. Income needs the ledger that received the money and an income category. A transfer needs two ledgers, the one it left and the one it arrived in, and no category, because nothing was earned or spent.',
      'If you are not sure a word here, ledger, category, draft, means what you think, follow the links; the first-time walkthrough shows the same steps with a real example.',
    ],
    example:
      'Ravi buys groceries for ₹1,840 on his HDFC Salary debit card. He opens Transactions, taps +, keeps Expense, types 1840, chooses “HDFC Salary” as the ledger, “Groceries” as the category, adds the note “BigBasket weekly” and saves. Later his friend repays ₹500 for a shared dinner: he records an Income of ₹500 to HDFC Salary under Refund. On the 1st he moves ₹10,000 to SBI Joint as a Transfer, his bank balance goes down, SBI goes up, and his spending total does not change.',
    requirement:
      'At least one ledger (bank, cash or wallet). If you only have the predefined ones, add your real account first in Accounts (or tap Create inline inside the mobile picker).',
    illustration: 'transaction-entry',
    facts: [
      { label: 'Expense', value: 'Money left a ledger and went to an expense category. Reduces your balance and counts as spending.' },
      { label: 'Income', value: 'Money arrived in a ledger from an income category (Salary, Freelance, Refund…). Raises your balance and counts as income.' },
      { label: 'Transfer', value: 'Money moved between any two ledgers (bank to cash, bank to investment, or bank to credit card). Computed average purchase price (amount / quantity) updates investment trades automatically.' },
      { label: 'Overdraft confirmation', value: 'If an entry takes a liquid bank or cash ledger below ₹0, Fynd.Money asks you to Confirm & Proceed across Quick Entry, Goals, Splits, and AI Chat rather than silently failing.' },
      { label: 'Amount and date', value: 'Amount in rupees; date defaults to today and can be set to any past day. Future dates are for planned recurring items and drafts.' },
      { label: 'Ledger (account)', value: 'Where the money came from or went. On a transfer, both the “from” and “to” ledgers are required and must be different.' },
      { label: 'Category', value: 'What the money was for. Pick a predefined category or one you created; you can also pick a specific ledger (such as Zomato) inside it.' },
      { label: 'Note and tags', value: 'A short description and optional tags you can search. Search finds text in notes, categories and tags.' },
      { label: 'Split lines', value: 'Within one transaction, divide the amount across more than one category, for example ₹1,000 of a store bill split into Groceries ₹700 and Home ₹300.' },
      { label: 'Receipt', value: 'Attach a photo or file to the transaction. With an AI provider, the receipt can be read into a draft you check.' },
      { label: 'Edit, delete, duplicate', value: 'Edit fixes any field; delete moves it to Trash (restorable); duplicate copies the fields for a similar entry.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'In the browser',
        steps: [
          {
            title: 'Step 1, Open the form',
            detail: 'Open Transactions and choose Add transaction, or press Ctrl + K (⌘ + K on Mac) and type “add expense”. The Expense tab is selected by default and the date is today.',
            see: 'A small form opens with Amount at the top.',
          },
          {
            title: 'Step 2, Pick the type',
            detail: 'Choose Expense for a payment, Income for money received, or Transfer to move between two of your own ledgers.',
            links: [{ label: 'Expense vs income vs transfer', id: 'what-is-fynd-money' }],
          },
          {
            title: 'Step 3, Enter amount and date',
            detail: 'Type the amount with paise if needed (for example 1840 or 1840.50). Leave the date as today or pick the day the payment actually happened.',
          },
          {
            title: 'Step 4, Choose the ledger (where the money moved)',
            detail: 'Pick the ledger (bank account, cash or wallet) the money left from for an expense or income, or both the from and to ledgers for a transfer. On a transfer the two ledgers must be different.',
            see: 'For a transfer, the form hides the category because a transfer is not spending.',
          },
          {
            title: 'Step 5, Choose the category (what it was for)',
            detail: 'For an expense or income, pick the category, for example Food, Groceries, Rent or Salary. Inside a category you can also pick a more specific ledger (for example Zomato under Food) if you created one.',
            links: [{ label: 'Predefined categories and what they do', id: 'accounts-categories' }],
          },
          {
            title: 'Step 6, Add a note, tags and receipt (optional)',
            detail: 'Type a short note (the payee or what it was), add tags if you use them, and attach a receipt photo or PDF. On the web you can drop the file onto the receipt box.',
            links: [{ label: 'Receipts and attachments', id: 'receipts' }],
          },
          {
            title: 'Step 7, Save, or save as draft',
            detail: 'Choose Save to post it immediately. If you are unsure of a detail, choose Save as draft, a draft does not change any balance until you post it later.',
            see: 'The transaction appears at the top of the list, your ledger balance changes, and the category total in budgets/reports updates.',
            links: [{ label: 'Drafts, Trash and undo', id: 'drafts-trash' }],
          },
          {
            title: 'Step 8, Split a bill across categories (optional)',
            detail: 'In the form choose Split lines (or Add line) and divide the amount. Example: a ₹1,200 supermarket bill as Groceries ₹900, Home ₹200 and Personal Care ₹100, the lines must add up to the total.',
            see: 'Reports count each line under its own category.',
          },
        ],
        after:
          'Made a mistake? Open the transaction and edit it, or delete it, it goes to Trash and can be restored. The form remembers your last choices, so the next entry is faster.',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          {
            title: 'Tap the + button',
            detail: 'The form opens with Expense selected and today’s date. Enter the amount with the number pad.',
          },
          {
            title: 'Pick the ledger and category',
            detail: 'Tap the ledger row to choose the bank account or cash wallet, then the category. Both are required for an expense. Use the segmented control at the top to switch to Income or Transfer.',
          },
          {
            title: 'Add a note or receipt photo',
            detail: 'Type a note and tap the camera or paperclip to attach a photo of the bill. With an AI provider configured, you can also ask the assistant to read the receipt into the form.',
            links: [{ label: 'The built-in AI assistant', id: 'ai-assistant' }],
          },
          {
            title: 'Save',
            detail: 'Tap Save. The transaction is posted to the same book as the website and the Home totals refresh.',
          },
        ],
        after:
          'On the phone, you can also share text or a payment notification to Fynd.Money to start a draft. See the mobile section for turning that on.',
      },
    },
    troubleshooting: [
      {
        problem: 'I cannot save, the ledger field is empty',
        fix: 'An expense needs a ledger to leave from. Add one in Accounts first, or pick the predefined Cash ledger.',
      },
      {
        problem: 'The transfer form will not save',
        fix: 'Check the “from” and “to” ledgers are different, and that both are real ledgers (bank, cash, wallet, card), not expense categories.',
      },
      {
        problem: 'A transaction shows in the wrong month',
        fix: 'Edit it and correct the date. Reports use the transaction date, not the day you typed it.',
      },
      {
        problem: 'The balance does not match the bank app',
        fix: 'Open Reconciliation for that ledger and enter the bank’s balance. Small differences are usually a missed fee or a duplicate.',
      },
      {
        problem: 'I recorded an expense as income (or the other way round)',
        fix: 'Open it, change the type, check the ledger and category, and save. The totals move to the correct side.',
      },
    ],
    faq: [
      {
        question: 'Do I have to use a category as well as a ledger?',
        answer: 'Yes for expenses and income: the ledger says where the money moved and the category says why. For transfers, only the two ledgers are needed.',
      },
      {
        question: 'Can I record a future-dated transaction?',
        answer: 'Use a recurring rule for regular future items, or save a draft. Posted transactions are meant for what already happened.',
      },
      {
        question: 'What is the difference between a tag and a category?',
        answer: 'A category is a fixed heading that reports and budgets use. A tag is a free label for your own grouping (“Goa trip”, “Reimbursable”) and search; it does not replace the category.',
      },
      {
        question: 'A shop bill has both food and household items. How do I record it?',
        answer: 'Use Split lines in the same transaction and divide the total across the categories. One ledger, several category lines.',
      },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'Drafts, Trash and undo', id: 'drafts-trash' },
      { label: 'Receipts and attachments', id: 'receipts' },
      { label: 'Bill splitting across people', id: 'splits' },
      { label: 'Recurring rules', id: 'recurring' },
    ],
    developer: {
      endpoints: ['GET /api/transactions', 'POST /api/transactions', 'PUT /api/transactions/:id', 'DELETE /api/transactions/:id', 'GET /api/transactions/:id/history'],
      files: ['backend/src/routes/transactions.ts', 'frontend/src/components/TransactionsTab.tsx', 'mobile/app/(tabs)/transactions.tsx'],
    },
    keywords: ['transaction', 'expense', 'income', 'transfer', 'add', 'record', 'split lines', 'entry', 'payment'],
  },
  {
    id: 'drafts-trash',
    title: 'Drafts, Trash and undo',
    group: 'Start here',
    eyebrow: 'Safe to make mistakes',
    intro: [
      'Nothing is lost by accident. A draft is an unfinished transaction that does not affect anything yet, no balance moves, no budget is used. Trash holds deleted transactions and other removed items so you can put them back. The ledger also keeps an audit history showing exact before-and-after field diffs.',
      'Drafts are useful when you have half the information: a blurred receipt, a payment you will confirm tomorrow, a Share-to screenshot, or an entry the AI assistant filled in that you still want to check. Review the draft, fix anything missing, then tap Post.',
      'System-generated entries (such as opening balances and recurring entries) show a clear origin banner when edited so you do not alter them accidentally. AI and MCP connections in Draft mode always create drafts unless the key holder deliberately chose Direct mode.',
    ],
    illustration: 'drafts-trash',
    example:
      'Priya attaches a blurry receipt, lets the AI assistant read it, and saves the filled-in expense as a draft until she finds the missing category. Two days later she finishes it. Meanwhile, an expense she deleted by mistake is restored from Trash in one click.',
    facts: [
      { label: 'Drafts', value: 'Incomplete or unconfirmed entries that do not move balances. Post them to make them real.' },
      { label: 'Trash', value: 'Deleted transactions wait here before permanent removal. Restore returns them exactly as they were.' },
      { label: 'Trash on the web', value: 'Open the Trash tab under the ledger tools to see, restore or permanently empty removed items.' },
      { label: 'Permanent delete', value: 'Only empty the trash item by item or with a confirmed empty-trash action. Permanent deletion cannot be undone.' },
      { label: 'AI/MCP safety', value: 'Connections in Draft mode can create and update drafts, and post only after you approve them in the app.' },
      { label: 'History', value: 'Each change to a transaction is kept with time and what changed, so you can trace a correction.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Save something as a draft',
            detail: 'In the transaction form choose Save as draft instead of Save. The draft appears in the Transactions list with a Draft badge and does not change your balances.',
          },
          {
            title: 'Finish or post a draft',
            detail: 'Open the draft from the list, fill in anything missing (often the ledger, category or date) and choose Post, or press Save as draft again to keep it for later.',
            see: 'Once posted, the Draft badge disappears and the amount is included in balances, budgets and reports.',
          },
          {
            title: 'Delete a transaction',
            detail: 'Open the transaction (or hover over it in the list) and choose Delete. A confirmation explains it moves to Trash, where it can still be recovered.',
          },
          {
            title: 'Restore from Trash',
            detail: 'Open Trash from the ledger tools, find the item and choose Restore. Balances and reports include it again as if nothing happened.',
            see: 'The item leaves Trash and returns to the transaction list with its original id and attachments.',
          },
          {
            title: 'Empty Trash permanently',
            detail: 'Choose permanent delete item by item, or Empty trash. The confirmation lists exactly what will be removed. This cannot be undone.',
          },
        ],
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Use the Drafts and Trash views',
            detail: 'Drafts can be finished from the transaction list (they carry a Draft label). Deleted items are listed under Trash in Settings or the ledger menu, with Restore.',
          },
          {
            title: 'Undo a delete right away',
            detail: 'After deleting, a short undo message appears at the bottom of the screen. Tap Undo to bring the transaction back without opening Trash.',
          },
        ],
      },
    },
    troubleshooting: [
      {
        problem: 'A draft is not counted in my budget or balance',
        fix: 'That is expected: drafts are not posted. Open the draft and choose Post when it is complete.',
      },
      {
        problem: 'I emptied Trash by mistake',
        fix: 'Permanent deletion cannot be undone in the app. Restore from your latest JSON backup if you have one, see Backups, export and restore.',
      },
      {
        problem: 'An AI tool created a transaction I did not ask for',
        fix: 'It should have arrived as a draft. Review it in Drafts and delete it if unwanted. Check the key’s write mode in the MCP section, Draft mode never posts.',
      },
    ],
    faq: [
      {
        question: 'What is the difference between deleting and archiving?',
        answer: 'Delete moves an entry to Trash (recoverable) and permanently removes it only when Trash is emptied. Archiving an account hides a ledger you no longer use while keeping its history in reports.',
      },
      {
        question: 'Can I undo an edit?',
        answer: 'Open the transaction’s history to see the earlier values, then edit it back. The history shows what changed and when.',
      },
    ],
    related: [
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Receipts and attachments', id: 'receipts' },
      { label: 'Backups, export and restore', id: 'backup' },
      { label: 'Connect AI tools with MCP', id: 'mcp' },
    ],
    developer: {
      endpoints: ['GET /api/transactions/drafts', 'PUT /api/transactions/:id/approve', 'DELETE /api/transactions/:id', 'POST /api/transactions/:id/restore'],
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
      'Attach a photo or file, a bill, an invoice, a warranty card, to any transaction. Later, when you wonder what a ₹4,500 payment on 14 March was for, the receipt is one tap away.',
      'On the phone you can use the camera; on the web you can upload or drag a file. Receipts can also be kept before they are linked to a transaction and attached later.',
      'Where files are stored is your choice: on Fynd.Money’s own storage up to the 50 MB platform limit, in your own Google Drive, or in a Telegram chat you control.',
    ],
    example:
      'Arjun pays an electrician ₹2,800. He photographs the handwritten bill and attaches it. The electrician’s number is also saved on the attachment. Six months later the fan stops working; Arjun searches the vendor’s name and finds both the receipt and the transaction.',
    requirement: 'A transaction to attach to (or upload standalone inside Receipts & documents). On the phone, camera permission for taking pictures.',
    illustration: 'receipt-storage',
    facts: [
      { label: 'One or many', value: 'A transaction or shared split entry can have multiple photo or PDF attachments.' },
      { label: 'AI reading & live upload safety', value: 'With an AI provider configured, a receipt photo can be read into a draft. On transaction entry, saving waits for in-flight receipt uploads and shows upload progress so first-tap recording never drops an attachment.' },
      { label: 'Storage choices', value: 'Fynd.Money storage (disk or Cloudflare R2, up to 50 MB), opt-in Google Drive (stores receipts in a dedicated Drive folder), or private Telegram chat. Configure in Storage settings.' },
      { label: 'Standalone Receipts screen', value: 'Open Receipts & documents (web or mobile Hub › Daily) to browse every receipt, upload standalone files first, or link unattached bills later.' },
      { label: 'Access control', value: 'A file can only be downloaded by its owner (or members of a shared group for split receipts).' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          {
            title: 'Step 1, Attach to a transaction',
            detail: 'Open the transaction (or start a new one) and find the Receipts section. Choose Upload, or drag the photo or PDF onto the box. Give it a label such as “March electricity bill”.',
            see: 'A small thumbnail appears on the transaction; click it to open the file full size.',
          },
          {
            title: 'Step 2, Or upload receipts first',
            detail: 'Open the Receipts area, upload one or more files, and later open a transaction and link the matching receipt to it.',
          },
          {
            title: 'Step 3, Let the AI read a receipt photo',
            detail: 'With an AI provider configured, choose Read receipt (or ask the assistant) on an uploaded photo. It fills an amount, date and possible category as a draft. Check every field before posting.',
            links: [
              { label: 'Set up an AI provider', id: 'ai-assistant' },
              { label: 'Drafts: why nothing posts automatically', id: 'drafts-trash' },
            ],
          },
          {
            title: 'Step 4, Choose where receipts live (Fynd.Money storage)',
            detail: 'Open Storage settings and keep the default Fynd.Money option. Files up to 50 MB are accepted. This needs no extra account.',
          },
          {
            title: 'Step 5, Choose Google Drive',
            detail: 'Open Storage settings, pick Google Drive and click Connect. A Google sign-in window opens: choose the Google account that should hold your receipts and approve the permission. Fynd.Money then saves new receipt files into your own Drive.',
            see: 'Google Drive shows as connected, and you can disconnect it there at any time. Files remain in your Drive even after disconnecting.',
          },
          {
            title: 'Step 6, Choose Telegram',
            detail: 'Open Storage settings, pick Telegram and follow the on-screen steps: create a bot with BotFather in Telegram (or use the bot token and chat id shown in the form), paste the bot token and your chat id, then save. New receipts are sent to that private chat.',
            see: 'A small test message is sent to your Telegram chat. Only your Telegram account can read it.',
          },
        ],
        after:
          'Google Drive and Telegram are optional. If you do not connect either, receipts stay in Fynd.Money storage and are included in your own backups (files on disk need the uploads folder backed up separately).',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          {
            title: 'Tap the camera or paperclip',
            detail: 'In the transaction form or the receipts area, tap the camera icon to take a photo now, or the paperclip to pick one from the gallery or Files.',
          },
          {
            title: 'Take a clear photo',
            detail: 'Lay the bill flat, fill the frame, avoid shadows and make sure the total and date are readable, especially if you want the AI to read it.',
          },
          {
            title: 'Save',
            detail: 'The receipt is attached to the transaction. Receipts created while offline are uploaded when the phone has a connection again.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'Upload fails', fix: 'Check the file size and type. On Fynd.Money storage the platform limit is 50 MB per file; switch to Google Drive or Telegram for larger scans.' },
      { problem: 'The receipt photo is unreadable to the AI', fix: 'Retake it flat and in good light, or type the details yourself, a draft is never auto-posted.' },
      { problem: 'Google Drive says the connection expired', fix: 'Open Storage settings and click Reconnect next to Google Drive, then approve the Google sign-in again.' },
      { problem: 'Telegram did not receive the test message', fix: 'Check the bot token and chat id, and send your bot a message from Telegram first so it is allowed to write to you.' },
    ],
    faq: [
      { question: 'Can I attach the same receipt to two transactions?', answer: 'Upload it again, or link the existing unlinked receipt to the other transaction. Each link is recorded separately.' },
      { question: 'If I choose Google Drive, does Fynd.Money keep a copy?', answer: 'The file is stored in your Drive; Fynd.Money keeps only the link and the details you typed. Disconnecting keeps existing files in your Drive.' },
    ],
    related: [
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'The built-in AI assistant', id: 'ai-assistant' },
      { label: 'Backups, export and restore', id: 'backup' },
      { label: 'Drafts, Trash and undo', id: 'drafts-trash' },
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
      web: {
        available: true,
        steps: [
          {
            title: 'Try the command palette',
            detail: 'Press Ctrl + K (⌘ + K on Mac), start typing an action such as "Budgets", "Reconcile" or "Add transaction", use the arrow keys to choose and press Enter.',
          },
          {
            title: 'Search for a transaction',
            detail: 'Open Search (or the search box) and type part of a note, a category, a tag or an amount, for example “Swiggy” or “1200”. Add a date range or account filter to narrow the list, then click a result to open it.',
          },
          {
            title: 'Change the theme',
            detail: 'Use the theme toggle in the top bar (or Profile settings) to choose Light, Dark or follow the system.',
          },
          {
            title: 'Toggle the privacy mask',
            detail: 'Look for the eye icon in the top bar, or the setting in Profile. All amounts on screen are replaced with dots until you toggle it back or reload.',
          },
        ],
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Search from the transaction list',
            detail: 'Pull down or tap the search bar at the top of the list and type a note, merchant or amount; filter by category or type.',
          },
          {
            title: 'Change the theme and privacy options',
            detail: 'Open Settings on the phone app. Choose the theme, turn on fingerprint or face lock, and toggle hide amounts on the Home screen for privacy.',
          },
        ],
      },
    },
    troubleshooting: [
      {
        problem: 'Ctrl + K opens the browser search instead',
        fix: 'Click inside the Fynd.Money page first so the app has keyboard focus, then press Ctrl + K (or ⌘ + K).',
      },
      {
        problem: 'Amounts show as dots on printouts',
        fix: 'The privacy mask was on when the page printed. Turn it off and print or export again.',
      },
    ],
    faq: [
      { question: 'Does the privacy mask protect my data?', answer: 'No, it only hides amounts visually. Anyone who signs in or has your MCP key can still see them. Use app lock, sign out on shared computers, and short-lived sessions.' },
      { question: 'Keyboard shortcuts on the phone with a keyboard?', answer: 'The phone app uses touch first; with an external keyboard the same shortcuts work where the screen supports them.' },
    ],
    related: [
      { label: 'Insights and search', id: 'insights-search' },
      { label: 'Security and privacy', id: 'security' },
      { label: 'Notifications and reminders', id: 'notifications' },
    ],
    developer: {
      files: ['frontend/src/components/CommandPalette.tsx', 'frontend/src/components/ThemeToggle.tsx', 'frontend/src/components/editorial/guide/GuideShell.tsx'],
    },
    keywords: ['shortcut', 'command palette', 'search', 'privacy', 'mask', 'theme', 'dark mode'],
  },
];
