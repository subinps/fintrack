import type { GuideFeature } from '../types';

export const TRUST_FEATURES: GuideFeature[] = [
  {
    id: 'security',
    title: 'Security and privacy',
    group: 'Trust and setup',
    eyebrow: 'Who can see your money',
    intro: [
      'Your ledger is private. On the hosted site and your own server it belongs to your login, protected by a hashed password, short-lived access tokens and stored refresh sessions that you can review and sign out from any device.',
      'Sensitive actions — creating an API key for AI tools, switching it to direct writes, deleting your account or resetting data — ask for a confirmation code sent to your email. That extra step is called step-up verification.',
      'Passwords are hashed with bcrypt, AI provider keys and stored service credentials are encrypted with the server’s ENCRYPTION_KEY, and sign-in attempts are rate-limited. On the phone, you can add fingerprint or face lock.',
    ],
    example:
      'Simran notices a session from an old tablet in Profile › Sessions. She signs it out there; its refresh token stops working immediately. When she later creates an MCP key, Fynd.Money emails her a 6-digit code because only she should approve that.',
    facts: [
      { label: 'Sign-in options', value: 'Email and password, or Continue with Google when GOOGLE_CLIENT_ID is configured on the server.' },
      { label: 'Sessions', value: 'See active sessions in Profile; sign out one device or all. Tokens are refreshed in the background.' },
      { label: 'Step-up code', value: 'A 6-digit email code is required for dangerous actions such as creating MCP keys or resetting data.' },
      { label: 'Encryption at rest', value: 'AI keys and third-party secrets are encrypted with ENCRYPTION_KEY. Keep that value safe and backed up; losing it makes stored secrets unreadable.' },
      { label: 'Export and delete', value: 'You can download a full JSON export any time, or delete your account after confirming with an email code.' },
      { label: 'Server ownership', value: 'If you self-host, you are the only operator. Nobody else has a copy of your data unless you send an export.' },
    ],
    risks: [
      'Your password is the first lock: use a long, unique one and never reuse it. Turn on Google sign-in only on a Google account you protect.',
      'Anyone with your MCP token or a signed-in device can reach what that key or session allows. Revoke keys and sign out old sessions from Profile when in doubt.',
      'Keep ENCRYPTION_KEY, JWT_SECRET and the database backup together and private. A leaked backup plus the key exposes secrets.',
      'On a shared computer, always sign out. The privacy mask only hides amounts on screen, not the data.',
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Review sessions', detail: 'Open Profile and look at active sessions; sign out devices you do not recognise.' }, { title: 'Change your password', detail: 'Use Change password; other sessions are ended.' }] },
      mobile: { available: true, steps: [{ title: 'Turn on app lock', detail: 'Settings enables fingerprint or face unlock; if biometrics are unavailable the app falls back to your password.' }] },
    },
    developer: {
      endpoints: ['GET /api/auth/sessions', 'DELETE /api/auth/sessions/:id', 'DELETE /api/auth/sessions/others', 'POST /api/auth/step-up/otp', 'POST /api/auth/step-up', 'POST /api/auth/change-password', 'GET /api/user/export'],
      files: ['backend/src/routes/auth.ts', 'backend/src/routes/user_data.ts'],
    },
    keywords: ['security', 'privacy', 'password', 'session', 'google', 'step-up', 'encryption', '2fa', 'delete account'],
  },
  {
    id: 'backup',
    title: 'Backups, export and restore',
    group: 'Trust and setup',
    eyebrow: 'Take your books with you',
    intro: [
      'Your data is yours. Download a complete JSON backup of your accounts, categories, transactions, budgets, goals, recurring rules, split groups, automations and settings from Settings. Keep a copy before big changes or before closing an account.',
      'Reports can also be exported as CSV or Excel for your accountant. Those are for reading; a JSON export is the one used to restore.',
      'To move to another server, import the export there. Encrypted secrets inside the backup need the same ENCRYPTION_KEY to be readable; without it your own entries still restore but stored third-party secrets do not.',
    ],
    example:
      'Before migrating from an old laptop to a small cloud server, Aditya downloads a JSON backup from the old site and saves it beside his ENCRYPTION_KEY. On the new server he signs up with the same email, imports the file and checks that December’s report totals match.',
    facts: [
      { label: 'Full JSON export', value: 'One file with the whole ledger and configuration.' },
      { label: 'Import', value: 'Restores into the signed-in account; existing data with the same ids is replaced or skipped safely. Large files are checked before writing.' },
      { label: 'Spreadsheet exports', value: 'CSV and XLSX from reports for sharing or archiving.' },
      { label: 'Automatic retention', value: 'On the server, old trash, run history, notifications and snapshots are cleaned up after configurable RETENTION_* periods.' },
      { label: 'On-device phone ledger', value: 'Not on the server — export or move it into an account before uninstalling the app.' },
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Open Settings', detail: 'Choose Download backup (JSON) and save the file somewhere safe.' }, { title: 'To restore', detail: 'On the target account open Settings, choose Import backup and pick the JSON file. Review the summary before confirming.' }] },
      mobile: { available: true, steps: [{ title: 'Export from Settings', detail: 'Create a backup file and save or share it to your storage.' }] },
    },
    troubleshooting: [
      { problem: 'Import failed partway', fix: 'Use the error message’s section name; the import validates before writing and stops on a malformed file. Try a fresh export from the source.' },
      { problem: 'Secrets are missing after restore', fix: 'Those were encrypted with the old ENCRYPTION_KEY. Re-enter AI keys and reconnect storage/tokens on the new server.' },
    ],
    developer: {
      endpoints: ['GET /api/user/export', 'POST /api/user/import'],
      files: ['backend/src/routes/user_data.ts', 'backend/src/lib/retention.ts'],
    },
    keywords: ['backup', 'export', 'import', 'restore', 'json', 'csv', 'xlsx', 'move server'],
  },
  {
    id: 'self-hosting',
    title: 'Run Fynd.Money yourself',
    group: 'Trust and setup',
    eyebrow: 'For the terminally curious',
    intro: [
      'You can run the whole of Fynd.Money on your own computer or a small server: a PostgreSQL database, the API and background jobs, and the website. On a laptop it is a few copy-paste commands; on a server you add HTTPS through a reverse proxy.',
      'You do not need to do this to use Fynd.Money — the hosted website and phone app work without it. This section is here in case you want full control of your data.',
      'Below, lines starting with $ are commands to type in a terminal (the window where you type text commands). Copy one line at a time and press Enter.',
    ],
    example:
      'A family sets Fynd.Money up on a ₹400-a-month cloud server with a free domain. They open it at a web address, install it on their phones from the browser, and each person creates their own login. They keep daily database backups.',
    requirement: 'For the quick start: Node.js 20+ and PostgreSQL 15 (or Docker), plus a terminal on the computer running the server. For internet use: a domain name and a reverse proxy with HTTPS.',
    facts: [
      { label: 'Quick start (no Docker)', value: 'Create a database, copy backend/.env.example to backend/.env, fill DATABASE_URL, JWT_SECRET and ENCRYPTION_KEY, then install and start the backend and frontend.' },
      { label: 'Docker', value: 'The root Dockerfile builds the website and API into one image running as the non-root node user. Mount /app/uploads writable by uid 1000 if you keep receipts on disk.' },
      { label: 'Required settings', value: 'DATABASE_URL and JWT_SECRET are required to start. ENCRYPTION_KEY, SMTP_HOST, SMTP_USER and SMTP_PASS are additionally required in production mode. HEALTH_DETAIL_SECRET is optional for verbose health output.' },
      { label: 'Sign-ups', value: 'ALLOW_SIGNUP=first-user lets only the first account sign up (ideal for one household), or open for multiple people.' },
      { label: 'Google sign-in', value: 'Optional: set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and the callback URL in Public URL as <PUBLIC_URL>/api/auth/google/callback.' },
      { label: 'Behind a proxy', value: 'Set TRUST_PROXY=1 and the public addresses APP_URL, FRONTEND_URL and PUBLIC_URL so MCP links and OAuth callbacks are right.' },
      { label: 'Admin console', value: 'Optional: ADMIN_BOOTSTRAP=true promotes the first admin, and ADMIN_ALLOWED_IPS can fence /api/admin/* to certain networks.' },
      { label: 'Phone app', value: 'The web build is installable as a PWA. To build a native app, point mobile/.env EXPO_PUBLIC_API_URL at your server and follow mobile/README and docs/GOOGLE_PLAY.md.' },
    ],
    examples: [
      {
        label: '1. Database (Docker one-liner, or use your own Postgres)',
        code: `docker run -d --name fynd-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:15`,
      },
      {
        label: '2. Backend setup',
        code: `cd backend
npm install
cp .env.example .env
# Edit .env: DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY (try: openssl rand -hex 32)
npx prisma generate
npx prisma db push
npm run dev`,
      },
      {
        label: '3. Check it is up',
        code: `curl http://localhost:3005/api/health`,
      },
      {
        label: '4. Website (second terminal)',
        code: `cd frontend
npm install
npm run dev
# Open http://localhost:5173`,
      },
    ],
    risks: [
      'Use long random values for JWT_SECRET and ENCRYPTION_KEY, keep backend/.env private and never commit it.',
      'Put the server behind HTTPS (a reverse proxy such as Caddy or Nginx) before using it over the internet. Tokens and passwords should not travel unencrypted.',
      'Back up the PostgreSQL database regularly (for example pg_dump) and store the backup away from the server.',
      'In production mode (NODE_ENV=production) the server refuses weak secrets and plain http local AI endpoints. That is deliberate.',
      'If you open sign-ups to the public, watch disk use for uploads and set the RETENTION_* values and SMTP so verification works.',
    ],
    platforms: {
      web: { available: true, headline: 'Hosted by you, used in any browser', steps: [{ title: 'Open your server’s address', detail: 'Create the first account (or let others sign up if you chose open sign-ups).' }, { title: 'Optional: make it an app', detail: 'In Chrome, choose Install; on iPhone use Add to Home Screen.' }] },
      mobile: { available: true, headline: 'Point the phone app at your server', steps: [{ title: 'Edit mobile/.env', detail: 'Set EXPO_PUBLIC_API_URL to https://your-domain/api (or your computer’s LAN address for testing).' }, { title: 'Build or run the app', detail: 'Follow mobile/README for Expo build steps; signing in uses the same accounts as your website.' }] },
    },
    troubleshooting: [
      { problem: 'The backend stops immediately on start', fix: 'It says which setting is missing. Check DATABASE_URL reaches Postgres and JWT_SECRET/ENCRYPTION_KEY are set and long enough.' },
      { problem: 'The website cannot reach the API', fix: 'In development keep frontend VITE_API_URL as /api so Vite proxies to port 3005. In production serve both from the same origin or set allowed hosts and CORS values.' },
      { problem: 'MCP or Google sign-in goes to the wrong address', fix: 'Set PUBLIC_URL (and APP_URL, FRONTEND_URL) to the exact address people use, including https://.' },
      { problem: 'Password reset emails never arrive', fix: 'SMTP settings are missing or wrong, or the server cannot reach the mail host on the SMTP port. Check the backend log.' },
    ],
    developer: {
      files: ['Dockerfile', 'backend/.env.example', 'README.md', 'backend/prisma/schema.prisma', 'mobile/app.config.js'],
      endpoints: ['GET /api/health', 'GET /health'],
      notes: ['Multi-replica deploys: set RUN_MIGRATIONS_ON_BOOT=false and run npx prisma db push --skip-generate as a release step, and RUN_WORKER_INLINE=false with a separate worker process.'],
    },
    keywords: ['self-host', 'docker', 'install', 'setup', 'env', 'database', 'postgres', 'deploy', 'server', 'admin'],
  },
  {
    id: 'comparisons',
    title: 'How Fynd.Money compares',
    group: 'Trust and setup',
    eyebrow: 'Choosing the right tool for you',
    intro: [
      'Different people need different amounts of structure. Here is an honest look at how Fynd.Money fits next to a spreadsheet, a simple expense tracker, and a bank-linked app, so you can decide whether it suits you.',
      'Fynd.Money’s promise is accurate books with very little effort: a transaction form that feels simple, but a proper double-entry ledger underneath so balances, budgets, goals, net worth, reports and tax all agree.',
    ],
    facts: [
      { label: 'Vs a spreadsheet', value: 'A spreadsheet can add numbers, but it cannot keep bank, card and loan balances consistent, enforce budget alerts, split shared bills, reconcile a statement or produce a balanced balance sheet automatically. Fynd.Money does those from the same entries.' },
      { label: 'Vs a basic expense tracker', value: 'Trackers are quick for totals but weak on accounts and debts. Fynd.Money adds accounts, transfers, loans, credit cards, investments and real reports, and still has quick entry, a widget and shared-bill splitting.' },
      { label: 'Vs a bank-linked app', value: 'Bank-linked apps read your statements for you, but require sharing bank credentials or consent, and often keep your data on their servers. Fynd.Money never connects to your bank; you enter, import or capture notifications, and your data stays on Fynd.Money or your own server.' },
      { label: 'Vs accounting software for business', value: 'Fynd.Money is made for personal and household money. It has a chart of accounts, trial balance and reports, but not GST invoicing, payroll or filing.' },
      { label: 'Cost', value: 'Fynd.Money itself is free and open source. Costs only come from choices you make: hosting, an AI provider key, or paid app-store developer accounts.' },
      { label: 'Privacy choice', value: 'Hosted and phone cloud mode store data on the server you pick; on-device mode and self-hosting put it fully under your control.' },
    ],
    faq: [
      { question: 'Who is Fynd.Money best for?', answer: 'People in India who want accurate tracking of accounts, budgets, bills, goals and debts without linking their bank, and who like the idea of owning their data or hosting it themselves.' },
      { question: 'Can I import my data from another app?', answer: 'You can import bank statements in CSV, XLSX or OFX, and import a full Fynd.Money JSON backup. General exports from other apps usually need formatting into the template first.' },
      { question: 'Does it work without internet?', answer: 'The phone app has an on-device mode that needs no server. The web app is an installable PWA; once loaded it opens offline for the shell, but saving needs a connection.' },
      { question: 'Is it good for a family?', answer: 'Several people can each have their own login, and shared expenses can be tracked in split groups. There is no single merged household view by default.' },
    ],
    keywords: ['compare', 'versus', 'vs', 'spreadsheet', 'expense tracker', 'alternative', 'which app'],
  },
  {
    id: 'glossary',
    title: 'Plain-English glossary',
    group: 'Trust and setup',
    eyebrow: 'Every word you might meet',
    intro: [
      'Finance apps and bookkeeping use some words that sound harder than they are. Come back to this list whenever a term in another section is unclear.',
    ],
    facts: [
      { label: 'Paise', value: 'One hundredth of a rupee. Fynd.Money stores every amount as whole paise so nothing is lost to rounding.' },
      { label: 'Ledger', value: 'The complete record of all transactions, like a notebook of every movement of money.' },
      { label: 'Ledger account', value: 'An account in the ledger that money is posted to. In Fynd.Money every account you add — each bank account, cash wallet, card, loan or investment — is its own ledger account with its own balance, and so is each expense ledger such as Swiggy or Zomato. A transaction writes to two of them so the books balance.' },
      { label: 'Category', value: 'A group of ledger accounts with the same purpose. Several bank ledgers can sit under Savings; a Swiggy ledger and a Zomato ledger can both sit under Food. Fynd.Money provides predefined categories (each with a purpose, some locked because a feature reads them) and you can create your own.' },
      { label: 'Chart of accounts', value: 'The full list of all your ledger accounts and the categories that group them, under Accounts / Chart of accounts.' },
      { label: 'Double-entry', value: 'The rule that every transaction has two sides: where money came from and where it went. It keeps balances and reports correct.' },
      { label: 'Debit and credit', value: 'Two sides of a ledger line. For an expense category, the debit is the spending; for your bank account, the credit is money leaving.' },
      { label: 'Asset and liability', value: 'An asset is something you own (bank balance, investment); a liability is something you owe (loan, credit card balance).' },
      { label: 'Net worth', value: 'Everything you own minus everything you owe.' },
      { label: 'Budget', value: 'A spending limit for a category over a period, such as ₹12,000 for Food this month.' },
      { label: 'Envelope', value: 'A budgeting style where each category gets a fixed pot of money, and unspent money can carry to next month.' },
      { label: 'Recurring', value: 'A bill, salary or transfer that repeats on a schedule and is recorded automatically.' },
      { label: 'Draft', value: 'An unfinished or unapproved entry. It does not change balances until posted.' },
      { label: 'Statement import', value: 'Reading a file downloaded from your bank and turning its rows into transactions.' },
      { label: 'Reconciliation', value: 'Checking that Fynd.Money’s balance for an account matches what your bank says.' },
      { label: 'Split group', value: 'A set of people who share expenses and settle up later.' },
      { label: 'Settlement', value: 'A repayment between members of a split group that clears what one owes another.' },
      { label: 'FinScript', value: 'Fynd.Money’s small automation language for scheduled or event-driven scripts.' },
      { label: 'Cron', value: 'A short five-part code for a schedule, read as minute, hour, day of month, month, day of week. For example 0 9 * * 1 means 09:00 on Mondays.' },
      { label: 'MCP', value: 'Model Context Protocol — a standard that lets AI apps use tools such as Fynd.Money’s accounts and transactions.' },
      { label: 'API', value: 'Application Programming Interface: the set of addresses a program can call to read or write data.' },
      { label: 'Token / API key', value: 'A secret password for a program instead of a person. Treat it like your password.' },
      { label: 'OAuth', value: 'A safe way for an app to get your permission without you giving it your password, using a sign-in page you recognise.' },
      { label: 'Self-hosting', value: 'Running an app on a computer or server you control instead of someone else’s.' },
      { label: 'Docker', value: 'A way to package and run software with everything it needs in one box.' },
      { label: 'Environment variable', value: 'A setting given to a program as it starts, such as DATABASE_URL. On your own server you write these in a .env file.' },
      { label: 'Webhook', value: 'A web address that another program can call to start something, such as running an automation.' },
      { label: 'PWA', value: 'Progressive Web App: a website that can be installed on a phone or computer like an app.' },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'Recording transactions', id: 'transactions' },
    ],
    keywords: ['glossary', 'dictionary', 'meaning', 'term', 'what is', 'ledger', 'ledger account', 'category', 'chart of accounts', 'paise', 'cron', 'oauth', 'mcp'],
  },
  {
    id: 'common-fixes',
    title: 'Common problems and fixes',
    group: 'Trust and setup',
    eyebrow: 'Troubleshooting in one place',
    intro: [
      'Most issues have a simple cause. Find the message or symptom below and try the fix. If it still happens, download a backup and note the exact message and time before asking for help.',
    ],
    troubleshooting: [
      { problem: 'I cannot sign in after forgetting my password', fix: 'Use Forgot password on the sign-in page. If you sign in with Google, use Continue with Google instead; adding a password is possible from Profile.' },
      { problem: 'The verification email does not arrive', fix: 'Check spam and that the email address is spelled correctly. On a self-hosted server, email needs working SMTP settings; resend after a minute because resends are rate-limited.' },
      { problem: 'A number or balance looks wrong', fix: 'Open Reports › Trial balance for the period. If it balances, a transaction or opening balance is probably mis-typed; check the account’s recent entries and its opening balance.' },
      { problem: 'My budget bar is not moving', fix: 'Budgets only count posted transactions in that category for the chosen month. Check the period selector, the category and whether the entry is still a draft.' },
      { problem: 'Phone and website show different data', fix: 'Both must be signed in to the same account and pointed at the same server. On-device mode does not sync; pull to refresh on the phone.' },
      { problem: 'An AI tool connected by MCP gets an error', fix: 'Check the key is not expired or revoked, the header says Authorization: Bearer, and the URL ends in /mcp. Read-only keys cannot write; drafts need posting in Fynd.Money.' },
      { problem: 'A recurring bill or automation did not run', fix: 'Check the rule is active and its next date. Look at the automation run history for the error; jobs do not run while the self-hosted server is switched off, and catch up when it starts.' },
      { problem: 'I deleted something permanently by mistake', fix: 'If it was still in Trash it can be restored. Once Trash is emptied it cannot be undone — restore your latest JSON backup into a fresh account to recover older entries.' },
      { problem: 'The page shows an old version after an update', fix: 'Reload with a hard refresh (Ctrl/Cmd + Shift + R) or close and reopen the installed app.' },
      { problem: 'I need to move to another server', fix: 'Download a JSON backup, keep ENCRYPTION_KEY with it, install on the new server and import. Reconnect storage and AI keys after the move.' },
    ],
    keywords: ['problem', 'fix', 'error', 'help', 'not working', 'troubleshoot', 'bug'],
  },
];
