# Fynd.Money feature inventory

Source reviewed on 2026-12-24 from `frontend/`, `backend/` and `mobile/`. Status is updated while sections move into `/guide`.

## Features and screens

| Feature | Web | Mobile | File paths | Needs key/account/permission | Status |
| --- | --- | --- | --- | --- | --- |
| Landing and public pages | Yes (`/landing`, legal pages) | Opens web links | `frontend/src/pages/LandingPage.tsx`, `frontend/src/App.tsx` | None | Documented in /guide |
| Guide and help | Yes (`/guide`) | Hub links to web help | `frontend/src/pages/GuidePage.tsx` | None | Documented in /guide |
| Account creation, sign-in, Google sign-in and email verification | Yes | Yes | `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/RegisterPage.tsx`, `backend/src/routes/auth.ts`, `mobile/app/auth/` | Account; SMTP for verification; Google OAuth client for Google sign-in | Documented in /guide |
| Password setup, reset, change and feedback prompt | Yes | Yes (changes) | `frontend/src/pages/ResetPasswordPage.tsx`, `mobile/app/auth/`, `backend/src/routes/auth.ts` | Account; SMTP | Documented in /guide |
| Active sessions, revoke-other-sessions and account deletion | Yes | Yes | `frontend/src/components/ProfileTab.tsx`, `mobile/app/settings/account.tsx`, `backend/src/routes/auth.ts` | Password or email OTP | Documented in /guide |
| Cloud account and encrypted on-device local mode | No | Yes | `mobile/app/auth/local-setup.tsx`, `mobile/src/services/local/` | Device passphrase/biometrics; no server account in local mode | Documented in /guide |
| Home overview, net worth and allocation | Yes | Yes | `frontend/src/components/OverviewTab.tsx`, `backend/src/routes/networth.ts`, `mobile/app/(tabs)/index.tsx` | None beyond account | Documented in /guide |
| Bank, cash, card and wallet accounts | Yes | Yes | `frontend/src/components/BankAccountsTab.tsx`, `backend/src/routes/accounts.ts`, `mobile/app/(tabs)/accounts.tsx` | None | Documented in /guide |
| Chart of accounts and custom categories | Yes | Yes | `frontend/src/components/ChartOfAccountsTab.tsx`, `backend/src/routes/categories.ts`, `mobile/app/chart-of-accounts.tsx`, `mobile/app/settings/categories.tsx` | None | Documented in /guide |
| Transactions, split lines, transfers, refunds and recurring links | Yes | Yes | `frontend/src/components/TransactionsTab.tsx`, `frontend/src/components/TransactionModal.tsx`, `backend/src/routes/transactions.ts`, `mobile/src/components/TransactionForm*.tsx` | None | Documented in /guide |
| Draft approval queue, edit history and trash/restore | Yes | Yes | `frontend/src/components/TransactionsTab.tsx`, `frontend/src/components/Trash*.tsx`, `backend/src/routes/transactions.ts`, `mobile/app/trash.tsx` | None | Documented in /guide |
| Receipts and attachments (photos/PDF, storage providers, quotas) | Yes | Yes; native local receipts on mobile | `frontend/src/components/StorageConnectionsCard.tsx`, `backend/src/routes/attachments.ts`, `mobile/app/receipts.tsx` | Server `ENCRYPTION_KEY`; optional Google Drive or Telegram storage | Documented in /guide |
| Budget targets and safe-to-spend (dynamic category or account lines) | Yes | Yes | `frontend/src/components/BudgetsTab.tsx`, `backend/src/routes/budgets.ts`, `mobile/src/services/local/budgets.ts` | None | Documented in /guide |
| Budget plans (income-, percent- and week-based) with warning states | Yes | Yes | `frontend/src/components/BudgetsTab.tsx`, `backend/src/services/budget-plans.ts`, `backend/src/routes/budget-plans.ts` | None | Documented in /guide |
| Savings goals and contributions | Yes | Yes | `frontend/src/components/GoalsTab.tsx`, `backend/src/services/goals.ts`, `backend/src/routes/goals.ts` | None | Documented in /guide |
| Recurring bills, income and 30-day forecast | Yes | Yes | `frontend/src/components/RecurringTab.tsx`, `backend/src/services/recurring.ts`, `backend/src/routes/recurring.ts`, `mobile/app/recurring.tsx` | None | Documented in /guide |
| Shared expense groups, bill splitting, invites, balances and settlements | Yes | Yes | `frontend/src/components/SplitsTab.tsx`, `backend/src/routes/splits.ts`, `mobile/app/splits.tsx` | Account; optional SMTP for email invites | Documented in /guide |
| Statement import (CSV/XLSX; OFX on mobile) with rules and preview | Yes | Yes | `frontend/src/components/ReconcileTab.tsx`, `backend/src/routes/imports.ts`, `mobile/app/import.tsx`, `mobile/src/services/local/xlsx.ts` | None | Documented in /guide |
| Reconciliation and balance adjustment | Yes | Yes | `frontend/src/components/ReconcileTab.tsx`, `backend/src/routes/reconciliation.ts`, `mobile/app/reconcile.tsx` | None | Documented in /guide |
| Investments, holdings, lots and live prices | Yes | Yes | `frontend/src/components/InvestmentsTab.tsx`, `backend/src/routes/investments.ts`, `backend/src/routes/price.ts`, `mobile/app/(tabs)/investments.tsx` | Internet access to Yahoo Finance; no API key in code | Documented in /guide |
| Debts, loans, EMIs, credit cards and receivables | Yes | Yes | `frontend/src/components/DebtsTab.tsx`, `frontend/src/components/LoansPanel.tsx`, `backend/src/routes/loans.ts`, `mobile/app/(tabs)/debts.tsx` | None | Documented in /guide |
| Tax profile, regime comparison, deductions and capital gains | Yes | Yes | `frontend/src/components/TaxTab.tsx`, `backend/src/routes/tax.ts`, `backend/src/services/capital-gains.ts`, `mobile/app/tax.tsx` | None | Documented in /guide |
| Reports (P&L, balance sheet, cash flow, trial balance) | Yes | Yes | `frontend/src/components/ReportsTab.tsx`, `backend/src/routes/reports.ts`, `mobile/app/reports.tsx` | None | Documented in /guide |
| Insights, monthly digest, analytics and global search | Yes | Yes | `frontend/src/components/InsightsTab.tsx`, `backend/src/routes/insights.ts`, `backend/src/routes/analytics.ts`, `mobile/app/insights.tsx`, `mobile/app/analytics.tsx` | None; optional AI provider for AI insights | Documented in /guide |
| FinScript automations (schedules, webhooks, ledger events, history) | Yes | View/run local automations; server-only screens marked | `frontend/src/components/AutomationsTab.tsx`, `frontend/src/components/automations/`, `backend/src/services/automation.ts`, `backend/src/routes/automations.ts`, `mobile/app/automations.tsx` | Server for `SCHEDULE`/`EVENT`/`WEBHOOK`; none for local manual rules | Documented in /guide |
| AI assistant chat, tools and receipt scanning | Yes | Yes | `frontend/src/components/AiAgentTab.tsx`, `backend/src/services/ai-agent.ts`, `mobile/app/ai-agent.tsx` | AI provider key or server-managed AI; optional `/api/ai` proxy | Documented in /guide |
| AI provider settings (BYOK / local LLM) | Yes | Yes | `frontend/src/components/ConnectAiTab.tsx`, `mobile/app/automation/engine-cloud.tsx`, `mobile/app/automation/settings.tsx` | Provider API key, or a local LLM endpoint on the device/LAN | Documented in /guide |
| MCP server, OAuth 2.1, access tokens, tool packs, drafts and audit log | Yes (`/connect-ai`) | Yes (`/connect-ai`, cloud mode) | `frontend/src/components/ConnectAiTab.tsx`, `mobile/app/connect-ai.tsx`, `backend/src/mcp/`, `backend/src/routes/mcp.ts`, `backend/src/routes/mcp-oauth.ts` | Public HTTPS server; account step-up password or email OTP | Documented in /guide |
| In-app notifications, push preferences and test push | Yes | Yes | `backend/src/routes/notifications.ts`, `backend/src/services/push.ts`, `mobile/src/services/pushNotifications.ts` | Expo push token; Android notification permission | Documented in /guide |
| Android bank-notification capture and share-to-Fynd.Money (silent live status) | No | Yes, Android only | `mobile/src/services/notificationFilter.ts`, `mobile/src/services/shareIntent.ts`, `mobile/src/services/headlessShareTask.ts`, `mobile/src/services/shareStatusNotifications.ts`, `mobile/plugins/withAndroidNotificationListener.js`, `mobile/plugins/withAndroidShareIntent.js` | Notification access permission; AI provider for natural-language messages | Documented in /guide |
| Home-screen widgets | No | Android widgets | `mobile/src/services/widgets.ts`, `mobile/app/widgets.tsx` | Android launcher widget support | Documented in /guide |
| Local mode and server trash, backups and JSON export/import | Yes (cloud export/reset) | Yes (cloud or encrypted local export/wipe) | `frontend/src/components/ProfileTab.tsx`, `backend/src/routes/user_data.ts`, `mobile/app/settings/backups.tsx`, `mobile/src/services/local/extra.ts` | Account for cloud; device password for local reset | Documented in /guide |
| Appearance, accent, font size, density, haptics, tab and hub layouts | Yes (theme/accent) | Yes | `frontend/src/components/Theme*.tsx`, `mobile/app/settings/appearance.tsx`, `mobile/app/settings/preferences.tsx`, `mobile/src/lib/navigationLayout.ts` | None | Documented in /guide |
| Biometric app lock and OTA app updates | No | Android/iOS | `mobile/src/components/BiometricLock.tsx`, `mobile/src/components/AppVersionPrompt.tsx`, `mobile/src/services/appVersion.ts` | Device biometrics; EAS Update for OTA | Documented in /guide |
| Admin panel (users, retention, queues, AI traffic, metrics, broadcasts) | Yes (`/admin`) | No | `frontend/src/pages/AdminPage.tsx`, `backend/src/routes/admin.ts`, `docs/admin.md` | `ADMIN` role; optional `ADMIN_ALLOWED_IPS`; step-up OTP | Documented in /guide |
| REST API and public API reference | Yes (`/api-docs`) | API client only | `frontend/src/pages/ApiDocsPage.tsx`, `backend/src/routes/`, `backend/src/routes/catalog.ts` | JWT or MCP token | Documented in /guide |
| FinScript language reference | Yes (`/finscript`) | Editor tools | `frontend/src/pages/FinScriptManualPage.tsx`, `frontend/src/components/automations/FinScriptLanguage.ts` | None | Documented in /guide |
| Background jobs (alerts, recurring, reminders, prices, net worth, retention, email) | Server | Push delivery | `backend/src/jobs/`, `backend/src/services/email-queue.ts`, `backend/src/worker.ts` | PostgreSQL queue; SMTP for email; Expo push for push | Documented in /guide |

## MCP packs (165 tools total)

| Pack | Tools | Web | Mobile |
| --- | ---: | --- | --- |
| Core server tools (`server.ts`, including `find_tools`/`call_tool`) | 26 | Yes | MCP client external |
| Accounts | 14 | Yes | MCP client external |
| Transactions and attachments | 6 | Yes | MCP client external |
| Automations | 11 | Yes | MCP client external |
| Budgets and budget plans | 13 | Yes | MCP client external |
| Debts and loans | 7 | Yes | MCP client external |
| Goals | 8 | Yes | MCP client external |
| Imports | 12 | Yes | MCP client external |
| Notifications | 8 | Yes | MCP client external |
| Reconciliation | 5 | Yes | MCP client external |
| Recurring | 12 | Yes | MCP client external |
| Reports and analytics | 18 | Yes | MCP client external |
| Shared splits | 25 | Yes | MCP client external |

Tool definitions live in `backend/src/mcp/server.ts` and `backend/src/mcp/tools/*.ts`. `backend/src/mcp/tool-packs.ts` groups all tools into **14 feature packs**; Compact mode exposes **16 core tools plus `find_tools` and `call_tool` (18 total, ~2.5K tokens)**.

## Third-party services and keys

| Service | Used for | Required variables | Configured where | Guide section |
| --- | --- | --- | --- | --- |
| PostgreSQL | Primary store and pg-boss job queue | `DATABASE_URL`, optional `PRISMA_CONNECTION_LIMIT` | Server environment | setup-database |
| SMTP provider | Verification, reset, invites, security and budget emails | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Server environment | setup-smtp |
| Google OAuth | "Continue with Google" and Google Drive storage | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `GOOGLE_REDIRECT_URI` | Google Cloud Console + server environment | setup-google-oauth |
| Google Drive | Optional receipt/attachment storage | Same Google OAuth credentials with Drive scope; server `ENCRYPTION_KEY` | In-app `Storage` settings | setup-google-drive |
| Telegram Bot API | Optional receipt/attachment storage | Bot token and chat id entered in-app | In-app `Storage` settings | setup-telegram |
| Yahoo Finance | Investment quote search and refresh | None in code; public endpoints | Backend network access | setup-market-prices |
| AI providers | Chat, receipt parsing and automations | In-app key: Google Gemini (default), OpenRouter, NVIDIA NIM, OpenAI, Anthropic, or multiple named OpenAI-compatible providers; optional server proxy | In-app AI settings / server `ENCRYPTION_KEY` | setup-ai-providers |
| Expo / EAS | Mobile push and Android builds/updates | `EXPO_PUBLIC_API_URL`, EAS project and push credentials | `mobile/app.json`, `mobile/eas.json`, EAS | setup-mobile-build |
| MCP client | Claude, Claude Code, Cursor, ChatGPT connectors or compatible client | User-created Fynd.Money token or OAuth | In-app `Connect AI` | mcp-server |

## Server environment variables

Required: `DATABASE_URL`, `JWT_SECRET`; production also requires `ENCRYPTION_KEY`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`. Optional groups in `backend/.env.example`: runtime (`NODE_ENV`, `PORT`, `PUBLIC_URL`, `WEB_ORIGIN`, `TRUST_PROXY`, `EXTRA_ORIGINS`, `APP_VERSION`, `APP_VERSION_URL`), database/queue (`PRISMA_CONNECTION_LIMIT`, `PG_BOSS_*`), security (`JWT_SECRET`, `ENCRYPTION_KEY`, `JWT_EXPIRES_IN`, `REFRESH_EXPIRES_DAYS`, varying `*_RATE_LIMIT` values), email (`SMTP_*`, `BUDGET_ALERT_QUIET_MS`), storage (`STORAGE_*`, `ATTACHMENT_*`), retention (`RETENTION_*`), updates (`ANDROID_*`, `IOS_*`), admin (`ADMIN_BOOTSTRAP`, `ADMIN_ALLOWED_IPS`), health (`HEALTH_DETAIL_SECRET`), and vendor keys for server-side AI when enabled. The complete list lives in `backend/.env.example`.

Client variables: `VITE_API_URL` (web); `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL` and optional `EXPO_PUBLIC_EAS_PROJECT_ID` (mobile).

## Known gaps found during inventory

Tracked in `docs/GAPS.md` and `docs/DECISIONS.md`.

## Guide coverage map

Each inventory feature now has a section in `/guide` (`frontend/src/components/editorial/guide/content/`).

| Inventory area | Guide section id |
| --- | --- |
| Getting started, sign-up, onboarding | `getting-started`, `what-is-fynd-money` |
| Accounts, chart of accounts, categories, tags | `accounts-categories` |
| Transactions, quick add, guardrails, receipts/attachments | `transactions`, `receipts` |
| Drafts, Trash, restore, audit/undo | `drafts-trash` |
| Command palette, search, themes, privacy mask | `shortcuts-privacy` |
| Budgets, alerts, rollover, pace, safe to spend | `budgets` |
| Budget plans (fixed, percent income, zero-based, envelope) | `budget-plans` |
| Goals and contributions | `goals` |
| Recurring bills, income, forecast, confirm mode | `recurring` |
| Shared splits, settlements, cross-net adjustments | `splits` |
| Investments, trades, prices, analytics | `investments` |
| Debts, loans, EMI schedules, credit cards | `debts` |
| Net worth snapshots, overview cards | `networth` |
| Statement import (CSV, XLSX, OFX), template, rules, duplicates | `imports` |
| Reconciliation and statement matching | `reconciliation` |
| Reports (P&L, balance sheet, cash flow, trial balance), exports | `reports` |
| Insights and global search | `insights-search` |
| Tax estimator, regimes, deductions, capital gains | `tax` |
| FinScript automations, templates, triggers, safety limits | `automations` |
| FinScript for beginners: 10-step course plus language basics reference | `finscript-learn` |
| FinScript reference: 11 globals, all fields, every command/function/argument, limits | `finscript-reference` |
| Built-in AI assistant, BYOK providers, receipts | `ai-assistant` |
| MCP server, OAuth 2.1, tokens, tool packs, draft/direct, audit | `mcp` |
| Notifications, push, email, background jobs | `notifications` |
| Phone app, notification capture, share, widgets, on-device mode | `mobile` |
| Security, sessions, step-up, encryption, account deletion | `security` |
| JSON export/import, Excel/CSV reports, retention | `backup` |
| Self-hosting, Docker, environment variables, admin, mobile build | `self-hosting` |
| Comparisons with spreadsheets, trackers and bank-linked apps | `comparisons` |
| Glossary | `glossary` |
| Cross-feature troubleshooting | `common-fixes` |

Mismatches, stale notes and the leftover FinTrack search are recorded in `docs/GAPS.md`; design and scope decisions are in `docs/DECISIONS.md`.
