import type { GuideFeature } from '../types';

export const TRUST_FEATURES: GuideFeature[] = [
  {
    id: 'security',
    title: 'Security and privacy',
    group: 'Trust and setup',
    eyebrow: 'Who can see your money',
    intro: [
      'Your ledger is private. On the hosted site and your own server it belongs to your login, protected by a hashed [hidden: stored credential], short-lived access tokens and stored refresh sessions that you can review and sign out from any device.',
      'Sensitive actions, creating an API key for AI tools, switching it to direct writes, deleting your account or resetting data, ask for a confirmation code sent to your email. That extra step is called step-up verification.',
      'Passwords are hashed with bcrypt, AI provider keys and stored service credentials are encrypted with the server’s ENCRYPTION_KEY, and sign-in attempts are rate-limited. On the phone, you can add fingerprint or face lock.',
      'A few things are worth understanding as a user: what each connection can reach (a signed-in session, an MCP access key, an AI provider key), and how to switch them off. This page is the short answer to both.',
    ],
    example:
      'Simran notices a session from an old tablet in Profile › Sessions. She signs it out there; its refresh token stops working immediately. When she later creates an MCP key, Fynd.Money emails her a 6-digit code because only she should approve that.',
    requirement: 'A working sign-in; on the phone, a finger or face set up in the system settings for app lock.',
    facts: [
      { label: 'Sign-in options', value: 'Email and [hidden: stored credential], or Continue with Google when GOOGLE_CLIENT_ID is configured on the server.' },
      { label: 'Sessions', value: 'See active sessions in Profile; sign out one device or all. Tokens are refreshed in the background.' },
      { label: 'Step-up verification', value: 'Password (with Show Password toggle) or a 6-digit email code confirms dangerous actions such as creating MCP keys or deleting your account. On solo self-hosted servers without SMTP, password verification works automatically.' },
      { label: 'Encryption at rest', value: 'AI keys and third-party secrets are encrypted with ENCRYPTION_KEY. Keep that value safe and backed up; losing it makes stored secrets unreadable.' },
      { label: 'Export and delete', value: 'You can download a full JSON export any time, or delete your account after confirming with an email code.' },
      { label: 'Who can reach your data', value: 'Your login and sessions, any MCP access key you create, and the AI provider you configure (which sees only what you send in a chat). Nobody else, unless you share an export.' },
      { label: 'Phone app lock', value: 'Fingerprint or face lock asks before the app opens; the fallback is your [hidden: stored credential].' },
      { label: 'Privacy mask', value: 'Hides amounts on screen only, not a lock. See Search, shortcuts and privacy mask.' },
      { label: 'Server ownership', value: 'If you self-host, you are the only operator. Nobody else has a copy of your data unless you send an export.' },
    ],
    risks: [
      'Your [hidden: stored credential] is the first lock: use a long, unique one and never reuse it. Turn on Google sign-in only on a Google account you protect.',
      'Anyone with your MCP token or a signed-in device can reach what that key or session allows. Revoke keys and sign out old sessions from Profile when in doubt.',
      'Keep ENCRYPTION_KEY, JWT_SECRET and the database backup together and private. A leaked backup plus the key exposes secrets.',
      'On a shared computer, always sign out. The privacy mask only hides amounts on screen, not the data.',
      'Treat AI API keys like money: they are billed to you. Never paste a key into a chat, a document or a shared computer; revoke keys you no longer use.',
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Step 1, Review active sessions', detail: 'Open Profile and look at the list of active sessions with their device and last used time. Sign out any device you do not recognise, or sign out all others at once.' },
          { title: 'Step 2, Change your [hidden: stored credential]', detail: 'Use Change [hidden: stored credential]. Other sessions are ended so a stolen login stops working.' },
          { title: 'Step 3, Manage MCP keys and AI provider keys', detail: 'Open Settings › Connect AI for MCP keys (last used, scopes, revoke) and AI Agent › Configure for provider keys (replace or remove). Revoking a key stops the next call that uses it.' },
          { title: 'Step 4, Understand step-up codes', detail: 'When you create an MCP key, switch it to Direct, widen its accounts or reset data, Fynd.Money emails a 6-digit code. Only someone with your email can complete the action.' },
          { title: 'Step 5, Export or delete', detail: 'Download a full JSON export from Settings any time. To delete the account, confirm with the email code; deletion removes your ledger from the server.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Turn on app lock', detail: 'Settings enables fingerprint or face unlock; if biometrics are unavailable the app falls back to your [hidden: stored credential].' },
          { title: 'Check permissions', detail: 'Review notification access (which apps may be read for drafts) and remove apps you do not want read. Each capture stays a draft until you confirm it.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'I got a session alert for a device I do not know', fix: 'Sign it out in Profile › Sessions, change your [hidden: stored credential], and revoke any MCP keys you do not recognise. If you use Google sign-in, check your Google account activity too.' },
      { problem: 'A step-up code never arrives', fix: 'Check spam and that your email is verified. On a self-hosted server, email needs SMTP settings to be delivered at all; wait a minute and resend (resends are rate-limited).' },
      { problem: 'I lost my MCP token', fix: 'It is not shown again. Revoke that key and create a new one; update the client configuration.' },
      { problem: 'I changed ENCRYPTION_KEY and secrets stopped working', fix: 'Secrets were encrypted with the old key. Restore the old key, or re-enter AI keys and reconnect storage/tokens.' },
    ],
    faq: [
      { question: 'Do you ever connect to my bank?', answer: 'No. Fynd.Money never asks for bank credentials or links to a bank. You type, import a statement, or capture notifications on your phone; there is no bank integration to breach.' },
      { question: 'Where is my data stored when hosted?', answer: 'On the server you choose: the hosted Fynd.Money service, your own server, or only on your phone in on-device mode. You can export a full copy at any time.' },
      { question: 'Is there two-factor sign-in?', answer: 'Sign-in uses your [hidden: stored credential] (or Google) plus optional Google protection, and sensitive actions use email step-up codes. On the phone, add fingerprint or face lock and keep the system lock screen enabled.' },
      { question: 'What does the AI assistant see?', answer: 'Only your own book, only what a question needs, and (when configured) whatever you paste or upload in chat. Chat goes to the AI provider you chose. See The built-in AI assistant for the write policy.' },
    ],
    related: [
      { label: 'Connect AI tools with MCP, security risks', id: 'mcp' },
      { label: 'Backups, export and restore', id: 'backup' },
      { label: 'Search, shortcuts and privacy mask', id: 'shortcuts-privacy' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
    ],
    developer: {
      endpoints: ['GET /api/auth/sessions', 'DELETE /api/auth/sessions/:id', 'DELETE /api/auth/sessions/others', 'POST /api/auth/step-up/otp', 'POST /api/auth/step-up', 'POST /api/auth/change-[hidden: stored credential]', 'GET /api/user/export'],
      files: ['backend/src/routes/auth.ts', 'backend/src/routes/user_data.ts'],
      notes: ['bcrypt for [hidden: stored credential] hashes; AES-256-GCM with ENCRYPTION_KEY for stored secrets; short-lived JWT access tokens with refresh sessions in the database.'],
    },
    keywords: ['security', 'privacy', '[hidden: stored credential]', 'session', 'google', 'step-up', 'encryption', '2fa', 'delete account'],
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
    requirement: 'A signed-in account (for export/import). For a self-hosted server, a database backup and ENCRYPTION_KEY are also worth keeping.',
    facts: [
      { label: 'Full JSON export', value: 'One file with the whole ledger and configuration.' },
      { label: 'Import', value: 'Restores into the signed-in account; existing data with the same ids is replaced or skipped safely. Large files are checked before writing.' },
      { label: 'Spreadsheet exports', value: 'CSV and XLSX from reports for sharing or archiving.' },
      { label: 'Automatic retention', value: 'On the server, old trash, run history, notifications and snapshots are cleaned up after configurable RETENTION_* periods.' },
      { label: 'On-device phone ledger', value: 'Not on the server, export or move it into an account before uninstalling the app.' },
      { label: 'Before migrating', value: 'Export, keep ENCRYPTION_KEY, and take a database dump (pg_dump) if you run the server yourself.' },
      { label: 'What is not in the JSON', value: 'Uploaded receipt files on local storage and OAuth connections (Google Drive, Telegram) are not inside the JSON. Keep the uploads folder and reconnect storage.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Step 1, Export a JSON backup', detail: 'Open Settings and choose Download backup (JSON). The browser downloads a single file, name it with today’s date and keep it somewhere safe.' },
          { title: 'Step 2, Export reports for an accountant', detail: 'Open Reports, pick the period and use Export CSV or XLSX for the statement you need. These files are for reading, not for restoring.' },
          { title: 'Step 3, Restore or move', detail: 'On the target account open Settings, choose Import backup and pick the JSON file. Review the summary (counts by section) before confirming; the app validates before writing and stops on malformed data.' },
          { title: 'Step 4, Check after restoring', detail: 'Open a report from the same period and compare totals with the old account, and check accounts and budgets lists. Re-enter AI keys or reconnect storage if the ENCRYPTION_KEY changed.' },
          { title: 'Step 5, Server backup (self-hosted)', detail: 'Schedule pg_dump against your database and copy the file off the server, plus the uploads folder if receipts are on disk. Keep ENCRYPTION_KEY and JWT_SECRET somewhere equally safe.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Export from Settings', detail: 'Create a backup file and save or share it to your storage.' },
          { title: 'On-device ledger', detail: 'In on-device mode a backup file is the only copy outside the phone. Export it before changing phones or clearing the app.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'Import failed partway', fix: 'Use the error message’s section name; the import validates before writing and stops on a malformed file. Try a fresh export from the source.' },
      { problem: 'Secrets are missing after restore', fix: 'Those were encrypted with the old ENCRYPTION_KEY. Re-enter AI keys and reconnect storage/tokens on the new server.' },
      { problem: 'Receipts are missing after moving servers', fix: 'Receipt files on local storage were not inside the JSON. Copy the uploads folder to the new server or use Google Drive/Telegram storage.' },
    ],
    faq: [
      { question: 'How often should I back up?', answer: 'After any big import or change, and monthly otherwise. On a server you host, take an automated database dump daily.' },
      { question: 'If I import my backup into the same account, will it duplicate everything?', answer: 'No. Entries with the same ids are replaced or skipped safely, so importing the same file again does not double your book.' },
    ],
    related: [
      { label: 'Security and privacy', id: 'security' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
      { label: 'The Fynd.Money phone app', id: 'mobile' },
      { label: 'Reports and exports', id: 'reports' },
    ],
    developer: {
      endpoints: ['GET /api/user/export', 'POST /api/user/import'],
      files: ['backend/src/routes/user_data.ts', 'backend/src/services/retention.ts'],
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
      'You do not need to do this to use Fynd.Money, the hosted website and phone app work without it. This section is here in case you want full control of your data.',
      'Below, lines starting with $ are commands to type in a terminal (the window where you type text commands). Copy one line at a time and press Enter.',
    ],
    example:
      'A family sets Fynd.Money up on a ₹400-a-month cloud server with a free domain. They open it at a web address, install it on their phones from the browser, and each person creates their own login. They keep daily database backups.',
    requirement: 'For Docker Compose quick start: Docker with Compose. For manual setup: Node.js 20+ and PostgreSQL 15. No SMTP server or Google OAuth project is required for personal self-hosting.',
    illustration: 'selfhost-stack',
    facts: [
      { label: 'One-command Docker Compose', value: 'Copy .env.selfhost.example to .env, fill POSTGRES_PASSWORD, JWT_SECRET, and ENCRYPTION_KEY, then run docker compose up -d --build. First signup auto-verifies as admin.' },
      { label: 'Manual quick start (no Docker)', value: 'Create a database, copy backend/.env.example to backend/.env, fill DATABASE_URL, JWT_SECRET and ENCRYPTION_KEY, then install and start the backend and frontend.' },
      { label: 'Optional SMTP & Google OAuth', value: 'Leave SMTP blank in first-user or closed mode: accounts auto-verify and step-up uses your password. Set SMTP_REQUIRED=true only for public multi-user hosts. Google Sign-In/Drive stays off until GOOGLE_CLIENT_ID is set.' },
      { label: 'Password recovery without SMTP', value: 'Reset a forgotten local admin password anytime inside the container: docker compose exec app node scripts/reset-password.mjs you@example.com "new-password".' },
      { label: 'Sign-ups', value: 'ALLOW_SIGNUP=[hidden: stored credential] lets only the first account sign up (ideal for one household), or open for multiple people.' },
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
      {
        label: '5. Optional demo data (deletes existing rows first, disposable database only)',
        code: `cd backend
node prisma/seed-demo.mjs`,
      },
      {
        label: '6. Docker image (one container for website and API)',
        code: `docker build -t fynd-money .
mkdir -p uploads && chown -R 1000:1000 ./uploads
docker run -d --name fynd -p 3000:3000 \\
  -v "$(pwd)/uploads:/app/uploads" \\
  --env-file backend/.env fynd-money
curl http://localhost:3000/api/health`,
      },
      {
        label: '7. The environment file, field by field (backend/.env)',
        code: `DATABASE_URL   PostgreSQL connection string, e.g. postgresql://postgres:postgres@localhost:5432/fynd_money
JWT_SECRET     long random secret for signing access tokens:  openssl rand -hex 32
ENCRYPTION_KEY long random key that encrypts AI keys and secrets:  openssl rand -hex 32
PORT           API port (3005 in the example; the Vite proxy expects it)
ALLOW_SIGNUP   first-user-only (default), closed, or open for several people
SMTP_HOST / SMTP_USER / SMTP_PASS   outgoing mail; required in production
APP_URL / FRONTEND_URL / PUBLIC_URL the address people use, e.g. https://money.example.com
TRUST_PROXY=1  when running behind Caddy, Nginx, Cloudflare or CapRover`,
      },
      {
        label: '8. HTTPS with Caddy (simplest reverse proxy)',
        code: `# /etc/caddy/Caddyfile, replace money.example.com with your domain
money.example.com {
  reverse_proxy 127.0.0.1:3000
}
# Caddy fetches and renews the HTTPS certificate for you. In .env set:
# PUBLIC_URL=https://money.example.com
# APP_URL=https://money.example.com
# FRONTEND_URL=https://money.example.com
# TRUST_PROXY=1`,
      },
      {
        label: '9. Daily database backup with cron',
        code: `pg_dump "$DATABASE_URL" --format=custom --file=/backups/fynd-$(date +%F).dump
# crontab:  30 2 * * *  /usr/local/bin/backup-fynd.sh
# copy the files off the server and keep ENCRYPTION_KEY somewhere safe`,
      },
    ],
    risks: [
      'Use long random values for JWT_SECRET and ENCRYPTION_KEY, keep backend/.env private and never commit it.',
      'Put the server behind HTTPS (a reverse proxy such as Caddy or Nginx) before using it over the internet. Tokens and [hidden: stored credential]s should not travel unencrypted.',
      'Back up the PostgreSQL database regularly (for example pg_dump) and store the backup away from the server.',
      'In production mode (NODE_ENV=production) the server refuses weak secrets and plain http local AI endpoints unless ALLOW_LOCAL_LLM=true. That is deliberate.',
      'If you open sign-ups to the public, watch disk use for uploads and set the RETENTION_* values and SMTP so verification works.',
      'The demo seed script deletes existing rows before adding sample data. Never run it on a database with real books.',
    ],
    platforms: {
      web: {
        available: true,
        headline: 'Step by step: host it yourself',
        steps: [
          { title: 'Step 1, Prepare the machine', detail: 'On a laptop or small server install Node.js 20 or newer and PostgreSQL 15 (or Docker). For internet use you also need a domain name pointing at the server and ports 80 and 443 open.' },
          { title: 'Step 2, Get the code', detail: 'Download the project folder (git clone the repository or unpack the download) and open a terminal in it. Lines prefixed with $ are commands to type.' },
          { title: 'Step 3, Create the database', detail: 'Run createdb fynd_money, or start the Postgres container from example 1. Copy its address into DATABASE_URL in backend/.env.' },
          { title: 'Step 4, Configure backend/.env', detail: 'Copy backend/.env.example to backend/.env, then generate two different secrets with openssl rand -hex 32 for JWT_SECRET and ENCRYPTION_KEY. Fill DATABASE_URL, and for a production server also NODE_ENV=production and the SMTP settings. Example 7 explains each field.' },
          { title: 'Step 5, Install and start the backend', detail: 'Run npm install, npx prisma generate, npx prisma db push, then npm run dev. Check curl http://localhost:3005/api/health returns an OK status.' },
          { title: 'Step 6, Start the website', detail: 'In a second terminal run npm install and npm run dev in frontend, then open http://localhost:5173. The first sign-up becomes the owner when ALLOW_SIGNUP is set to first-user-only.' },
          { title: 'Step 7, Put it behind HTTPS', detail: 'On a server use the Docker image (example 6) or npm run build and node dist/index.js, then a reverse proxy such as Caddy (example 8). Set PUBLIC_URL, APP_URL, FRONTEND_URL and TRUST_PROXY=1 so sign-in, MCP and Google callbacks use the right address.' },
          { title: 'Step 8, Make it an app and add backups', detail: 'Open the site in Chrome and choose Install, or Add to Home Screen on iPhone. Schedule the pg_dump cron job from example 9 and copy the backups somewhere off the server.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'Point the phone app at your server',
        steps: [
          { title: 'Edit mobile/.env', detail: 'Set EXPO_PUBLIC_API_URL to https://your-domain/api (or your computer’s LAN address for testing).' },
          { title: 'Build or run the app', detail: 'Follow mobile/README for Expo build steps; signing in uses the same accounts as your website.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The backend stops immediately on start', fix: 'It says which setting is missing. Check DATABASE_URL reaches Postgres and JWT_SECRET/ENCRYPTION_KEY are set and long enough.' },
      { problem: 'The website cannot reach the API', fix: 'In development keep frontend VITE_API_URL as /api so Vite proxies to port 3005. In production serve both from the same origin or set allowed hosts and CORS values.' },
      { problem: 'MCP or Google sign-in goes to the wrong address', fix: 'Set PUBLIC_URL (and APP_URL, FRONTEND_URL) to the exact address people use, including https://.' },
      { problem: 'Password reset emails never arrive', fix: 'SMTP settings are missing or wrong, or the server cannot reach the mail host on the SMTP port. Check the backend log.' },
      { problem: 'The Docker container cannot write receipts', fix: 'Mount /app/uploads and make the host folder writable by uid 1000: chown -R 1000:1000 ./uploads.' },
    ],
    faq: [
      { question: 'Do I need Docker?', answer: 'No. Docker is just one option (example 6). Node.js and PostgreSQL directly work on a laptop or server too.' },
      { question: 'How much does it cost?', answer: 'Software is free. You pay only for a server or domain if you use one; on a laptop it costs nothing.' },
      { question: 'Can my family share one server?', answer: 'Yes. Set ALLOW_SIGNUP=open so each person has their own login on your server. The default first-user-only suits a single person or household sharing one login.' },
    ],
    developer: {
      files: ['Dockerfile', 'backend/.env.example', 'README.md', 'backend/prisma/schema.prisma', 'mobile/app.config.js'],
      endpoints: ['GET /api/health', 'GET /health'],
      notes: ['Multi-replica deploys: set RUN_MIGRATIONS_ON_BOOT=false and run npx prisma db push --skip-generate as a release step, and RUN_WORKER_INLINE=false with a separate worker process (node dist/worker.js).'],
    },
    keywords: ['self-host', 'docker', 'install', 'setup', 'env', 'database', 'postgres', 'deploy', 'server', 'admin', 'caddy', 'backup'],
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
    related: [
      { label: 'The Fynd.Money phone app', id: 'mobile' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
      { label: 'Security and privacy', id: 'security' },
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
      { label: 'Ledger account', value: 'An account in the ledger that money is posted to. In Fynd.Money every account you add, each bank account, cash wallet, card, loan or investment, is its own ledger account with its own balance, and so is each expense ledger such as Swiggy or Zomato. A transaction writes to two of them so the books balance.' },
      { label: 'Category', value: 'A group of ledger accounts with the same purpose. Several bank ledgers can sit under Savings; a Swiggy ledger and a Zomato ledger can both sit under Food. Fynd.Money provides predefined categories (each with a purpose, some locked because a feature reads them) and you can create your own.' },
      { label: 'Opening balance', value: 'The balance a ledger already had on the day you started using Fynd.Money. It is balanced against an equity ledger called Opening Balance so the books start balanced.' },
      { label: 'Chart of accounts', value: 'The full list of all your ledger accounts and the categories that group them, under Accounts / Chart of accounts.' },
      { label: 'Double-entry', value: 'The rule that every transaction has two sides: where money came from and where it went. It keeps balances and reports correct.' },
      { label: 'Debit and credit', value: 'Two sides of a ledger line. For an expense category, the debit is the spending; for your bank account, the credit is money leaving.' },
      { label: 'Journal entry', value: 'The two-sided record behind every transaction, the part Fynd.Money writes for you when you fill the simple form.' },
      { label: 'Transfer', value: 'Moving money between two of your own ledgers. It changes both balances but is not income or an expense.' },
      { label: 'Asset and liability', value: 'An asset is something you own (bank balance, investment); a liability is something you owe (loan, credit card balance).' },
      { label: 'Net worth', value: 'Everything you own minus everything you owe.' },
      { label: 'Budget', value: 'A spending limit for a category over a period, such as ₹12,000 for Food this month.' },
      { label: 'Budget plan', value: 'A plan that divides income across categories before the month starts, fixed, percentage of income, zero-based or envelope.' },
      { label: 'Envelope', value: 'A budgeting style where each category gets a fixed pot of money, and unspent money can carry to next month.' },
      { label: 'Goal', value: 'A savings target with an amount and optional date; contributions show progress towards it.' },
      { label: 'Recurring', value: 'A bill, salary or transfer that repeats on a schedule and is recorded automatically.' },
      { label: 'Draft', value: 'An unfinished or unapproved entry. It does not change balances until posted.' },
      { label: 'Statement import', value: 'Reading a file downloaded from your bank and turning its rows into transactions.' },
      { label: 'Reconciliation', value: 'Checking that Fynd.Money’s balance for an account matches what your bank says.' },
      { label: 'Split group', value: 'A set of people who share expenses and settle up later.' },
      { label: 'Settlement', value: 'A repayment between members of a split group that clears what one owes another.' },
      { label: 'FinScript', value: 'Fynd.Money’s small automation language for scheduled or event-driven scripts.' },
      { label: 'Cron', value: 'A short five-part code for a schedule, read as minute, hour, day of month, month, day of week. For example 0 9 * * 1 means 09:00 on Mondays.' },
      { label: 'Webhook', value: 'A web address that another program can call to start something, such as running an automation.' },
      { label: 'MCP', value: 'Model Context Protocol, a standard that lets AI apps use tools such as Fynd.Money’s accounts and transactions.' },
      { label: 'MCP client', value: 'The AI app that connects to Fynd.Money’s MCP server, for example Claude Desktop, Claude Code, Cursor, ChatGPT connectors or Muse.' },
      { label: 'Access key (MCP token)', value: 'A secret string you create in Settings › Connect AI that lets one AI client use Fynd.Money. It has scopes, a write mode, limited accounts and an expiry.' },
      { label: 'Tool pack', value: 'A group of related MCP tools (budgets, reports…) that you can allow or block for a key.' },
      { label: 'AI provider key', value: 'The API key from Gemini, OpenRouter, OpenAI, Anthropic and similar that lets the built-in AI assistant use that provider. Stored encrypted on your server.' },
      { label: 'OAuth', value: 'A safe way for an app to get your permission without you giving it your [hidden: stored credential], using a sign-in page you recognise.' },
      { label: 'API', value: 'Application Programming Interface: the set of addresses a program can call to read or write data.' },
      { label: 'Token / API key', value: 'A secret [hidden: stored credential] for a program instead of a person. Treat it like your [hidden: stored credential].' },
      { label: 'Tax regime', value: 'One of the two Indian income-tax rule sets (old and new). The Tax page compares them.' },
      { label: 'TDS', value: 'Tax deducted at source, tax already taken out by a payer (for example an employer) before money reaches you.' },
      { label: 'Capital gains', value: 'The profit from selling an investment for more than it cost. Shown in the Tax page from your sell trades.' },
      { label: 'Self-hosting', value: 'Running an app on a computer or server you control instead of someone else’s.' },
      { label: 'Docker', value: 'A way to package and run software with everything it needs in one box.' },
      { label: 'Environment variable', value: 'A setting given to a program as it starts, such as DATABASE_URL. On your own server you write these in a .env file.' },
      { label: 'PWA', value: 'Progressive Web App: a website that can be installed on a phone or computer like an app.' },
      { label: 'On-device mode', value: 'The phone app mode where your book is stored encrypted on the phone instead of on a server.' },
      { label: 'Step-up verification', value: 'A 6-digit email code asked before sensitive actions such as creating an MCP key.' },
    ],
    related: [
      { label: 'Ledgers, accounts and categories explained', id: 'accounts-categories' },
      { label: 'How Fynd.Money keeps books', id: 'what-is-fynd-money' },
      { label: 'Recording transactions', id: 'transactions' },
    ],
    keywords: ['glossary', 'dictionary', 'meaning', 'term', 'what is', 'ledger', 'ledger account', 'category', 'chart of accounts', 'paise', 'cron', 'oauth', 'mcp', 'opening balance', 'budget plan', 'tax regime'],
  },
  {
    id: 'common-fixes',
    title: 'Common problems and fixes',
    group: 'Trust and setup',
    eyebrow: 'Troubleshooting in one place',
    intro: [
      'Most issues have a simple cause. Find the message or symptom below and try the fix. If it still happens, download a backup and note the exact message and time before asking for help.',
      'Every section above also has its own troubleshooting list for that feature; this page collects the ones that come up most often across the app.',
    ],
    troubleshooting: [
      { problem: 'I cannot sign in after forgetting my [hidden: stored credential]', fix: 'Use Forgot [hidden: stored credential] on the sign-in page. If you sign in with Google, use Continue with Google instead; adding a [hidden: stored credential] is possible from Profile.' },
      { problem: 'The verification email does not arrive', fix: 'Check spam and that the email address is spelled correctly. On a self-hosted server, email needs working SMTP settings; resend after a minute because resends are rate-limited.' },
      { problem: 'A number or balance looks wrong', fix: 'Open Reports › Trial balance for the period. If it balances, a transaction or opening balance is probably mis-typed; check the account’s recent entries and its opening balance.' },
      { problem: 'My budget bar is not moving', fix: 'Budgets only count posted transactions in that category for the chosen month. Check the period selector, the category and whether the entry is still a draft.' },
      { problem: 'Two bank accounts show as one balance', fix: 'Each bank account must be its own ledger under the Savings category. See Ledgers, accounts and categories explained.' },
      { problem: 'A transfer increased my spending', fix: 'It was probably saved as an Expense. Delete it and record it again with type Transfer, neither income nor expense is created.' },
      { problem: 'My investment gain or net worth looks wrong', fix: 'Check the buy/sell trades and the current price of each holding. A buy should move money from a bank ledger to the investment ledger with the same value.' },
      { problem: 'Phone and website show different data', fix: 'Both must be signed in to the same account and pointed at the same server. On-device mode does not sync; pull to refresh on the phone.' },
      { problem: 'An AI tool connected by MCP gets an error', fix: 'Check the key is not expired or revoked, the header says Authorization: Bearer, and the URL ends in /mcp. Read-only keys cannot write; drafts need posting in Fynd.Money.' },
      { problem: 'Muse or another 24/7 AI assistant cannot connect', fix: 'It reaches Fynd.Money from the internet, so the URL must be public HTTPS with a valid certificate. Check PUBLIC_URL in the server’s .env and test the same URL in Claude Code.' },
      { problem: 'The AI assistant says no provider or fails with 401/429', fix: 'Configure a provider key in AI Agent › Configure. 401 is a wrong key; 429 is the provider’s rate or credit limit.' },
      { problem: 'An imported statement looks short', fix: 'Rows that duplicate existing transactions or repeat in the file are skipped, and you can ignore rows. Check the skipped count in the preview.' },
      { problem: 'A recurring bill or automation did not run', fix: 'Check the rule is active and its next date. Look at the automation run history for the error; jobs do not run while the self-hosted server is switched off, and catch up when it starts.' },
      { problem: 'A receipt upload fails', fix: 'On Fynd.Money storage the platform limit is 50 MB per file. Switch to Google Drive or Telegram for larger files.' },
      { problem: 'I deleted something permanently by mistake', fix: 'If it was still in Trash it can be restored. Once Trash is emptied it cannot be undone, restore your latest JSON backup into a fresh account to recover older entries.' },
      { problem: 'The page shows an old version after an update', fix: 'Reload with a hard refresh (Ctrl/Cmd + Shift + R) or close and reopen the installed app.' },
      { problem: 'I need to move to another server', fix: 'Download a JSON backup, keep ENCRYPTION_KEY with it, install on the new server and import. Reconnect storage and AI keys after the move.' },
    ],
    faq: [
      { question: 'I still have a problem, what should I include?', answer: 'The page where it happened, the exact message text, the time (with time zone), whether it happens on web and phone, and, if you self-host, the relevant backend log lines without any secrets.' },
    ],
    related: [
      { label: 'Backups, export and restore', id: 'backup' },
      { label: 'Connect AI tools with MCP', id: 'mcp' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
      { label: 'Glossary', id: 'glossary' },
    ],
    keywords: ['problem', 'fix', 'error', 'help', 'not working', 'troubleshoot', 'bug'],
  },
];
