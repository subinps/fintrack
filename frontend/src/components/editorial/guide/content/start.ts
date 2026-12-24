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
          { title: 'Add your first account', detail: 'Open Accounts and choose Add account. Pick the type (for example Bank), give it a name like "Salary account" and enter today’s balance as the opening balance.', see: 'Accounts and categories' },
          { title: 'Record one real transaction', detail: 'Open Transactions and add something you actually paid for today: amount, category and account. Save it.', see: 'Recording transactions' },
          { title: 'Set one budget', detail: 'Open Budgets, choose a category such as Food, set ₹12,000 for this month and save. The progress bar already shows what you have spent.', see: 'Budgets' },
          { title: 'Add one goal', detail: 'Open Goals, name it "Emergency fund", set the target amount and, if you like, the account where you will keep it.', see: 'Savings goals' },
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
          { title: 'Add an account and one transaction', detail: 'Use the + button to add your bank or cash account with its balance, then record one real expense.' },
          { title: 'Add a budget and a goal', detail: 'Open the Plan tab for budgets and goals, then return to the Home tab to see your progress.' },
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
      { label: 'Accounts are places', value: 'Bank, cash, wallet, credit card, loan, investment or asset. Each has its own balance.' },
      { label: 'Categories are purposes', value: 'Food, Rent, Salary, Fuel and so on. Income categories explain money coming in; expense categories explain money going out.' },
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
    developer: {
      summary: 'Every amount in the API is an integer number of paise inside a JSON string. Transactions create balanced ledger postings atomically.',
      files: ['backend/src/services/ledger.ts', 'docs/INVENTORY.md'],
    },
    keywords: ['double entry', 'ledger', 'how it works', 'overview', 'three ways'],
  },
  {
    id: 'accounts-categories',
    title: 'Accounts, categories and your chart of accounts',
    group: 'Start here',
    eyebrow: 'The places your money lives',
    intro: [
      'An account is a container with a balance: your savings account, the cash in your wallet, a credit card, a loan you are repaying, a fixed deposit or a plot of land. Fynd.Money groups them into types so reports know whether something is an asset (you own it), a liability (you owe it), income or expense.',
      'Categories describe why money moved. Fynd.Money comes with a set of groups such as Food, Housing, Transport, Salary and Investments, and you can add your own. Categories can have sub-categories for finer detail.',
      'The full list of accounts and categories is called the chart of accounts. You can see it under Accounts / Chart of accounts on the web and under Accounts on the phone.',
    ],
    example:
      'Rohan has four accounts: HDFC Savings (Bank, ₹84,000), Wallet (Cash, ₹1,500), ICICI Credit Card (Credit card, owes ₹6,200) and Car Loan (Loan, owes ₹2,40,000). Net worth adds his assets and subtracts what he owes, so the loan and card show up as money he owes, not as spending this month.',
    requirement: 'Only one account is needed to start. Add the others whenever you have a balance to record.',
    facts: [
      { label: 'Account types', value: 'Bank, cash, wallet, credit card, loan, investment accounts such as stocks or mutual funds, and assets such as property or gold.' },
      { label: 'Opening balance', value: 'The amount already in the account on the day you start. Later transactions change it from there.' },
      { label: 'Credit cards work like debts', value: 'A card purchase increases what you owe; paying the bill reduces it without counting as a new expense.' },
      { label: 'Archiving vs deleting', value: 'You can archive an account you no longer use — it disappears from pickers but keeps its history. Deleting is only allowed when it has no transactions, or through a confirmed permanent delete.' },
      { label: 'Sub-categories', value: 'Add detail such as Food › Eating out or Transport › Fuel. Reports roll them up to the parent.' },
      { label: 'Tags', value: 'Free-form labels such as #goa-trip or #work-reimbursable can be put on any transaction and searched or reported on later.' },
    ],
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Add an account', detail: 'Open Accounts and choose Add account. Pick the type, name it and enter the opening balance.' },
          { title: 'Add or rename a category', detail: 'Open Chart of accounts. Income and expense categories live in groups; add a new category under the group that fits.' },
          { title: 'Archive an old account', detail: 'Open the account’s menu and choose Archive. Historical transactions stay in reports.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Open the Accounts tab', detail: 'See every account with its balance; tap + to add one.' },
          { title: 'Edit a category', detail: 'Open Chart of accounts from the account screens to add or rename categories.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The opening balance is wrong', fix: 'Edit the account and correct the opening balance. If the account already has transactions, prefer adding an adjusting transaction dated today so history stays honest.' },
      { problem: 'I cannot delete an account', fix: 'It has transactions. Archive it instead; permanent delete requires an explicit confirmation of everything that will be removed.' },
      { problem: 'A category is missing from the dropdown', fix: 'It may be archived, or you may be adding income while looking only at expense categories. Check the category’s type in Chart of accounts.' },
    ],
    developer: {
      endpoints: ['GET /api/accounts', 'POST /api/accounts', 'PATCH /api/accounts/:id', 'POST /api/accounts/:id/archive', 'GET /api/categories', 'POST /api/categories'],
      files: ['backend/src/routes/accounts.ts', 'backend/src/routes/categories.ts', 'frontend/src/components/ChartOfAccountsTab.tsx'],
    },
    keywords: ['account', 'chart of accounts', 'opening balance', 'archive', 'tags', 'subcategory'],
  },
  {
    id: 'transactions',
    title: 'Recording transactions',
    group: 'Start here',
    eyebrow: 'The one habit that runs everything',
    intro: [
      'A transaction is one thing that happened to your money: a salary credited, a bill paid, a cup of coffee bought, money moved to savings. You choose the date, the amount, what it was for and which account it touched.',
      'Fynd.Money offers three shapes: a simple expense or income, a transfer between two of your accounts, and a multi-line entry when one payment covers several purposes. It also warns you about likely mistakes before saving.',
      'If you are not sure about a detail yet, save it as a draft and finish it later.',
    ],
    example:
      'One supermarket bill of ₹2,340: ₹1,800 is groceries, ₹340 is household supplies and ₹200 is a birthday card. A multi-line transaction records the three categories in one go against the bank account, so the bank balance matches the single debit on your statement.',
    requirement: 'At least one account. For a transfer, a second account to move money to.',
    facts: [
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
          { title: 'Fill the amount, account and category', detail: 'Use the date today, or an earlier date; balances recalculate in date order.' },
          { title: 'Split across categories if needed', detail: 'Choose Add line to put parts of one payment into different categories. The lines must add up to the total.' },
          { title: 'Attach a receipt and save', detail: 'Optional: attach a photo or file, add tags, then Save. A draft stays editable until you post it.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Tap the + button', detail: 'The form opens with Expense selected and today’s date.' },
          { title: 'Enter the amount first', detail: 'The big keypad makes this fast. Then choose category and account.' },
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
    ],
    developer: {
      summary: 'Heavy or unusual writes (large amounts, overdrafts, deletions) return a confirmation requirement instead of saving silently.',
      endpoints: ['GET /api/transactions', 'POST /api/transactions', 'PATCH /api/transactions/:id', 'DELETE /api/transactions/:id', 'POST /api/transactions/:id/restore'],
      files: ['backend/src/routes/transactions.ts', 'frontend/src/components/TransactionDialog.tsx', 'frontend/src/components/transactions/'],
    },
    keywords: ['expense', 'income', 'transfer', 'split', 'quick add', 'duplicate', 'overdraft'],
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
