# AGENT.md

Orientation for a coding agent working on FinTrack. Read this before changing code; it says how the app is put together, which invariants you must not break, where each feature lives, and how to prove a change works.

User-facing setup, configuration and API reference are in [README.md](README.md). Design and UI rules are in [.mlai/CONVENTIONS.md](.mlai/CONVENTIONS.md); read it before touching the frontend, because it is stricter than this file.

## What the app is

FinTrack is a single-user personal finance app with three parts:

- `backend/` — Express + Prisma + PostgreSQL. Owns every rule about money. Also hosts an MCP server at `POST /mcp`.
- `frontend/` — React 18 + Vite dashboard, 18 panels.
- `mobile/` — Expo app with a local SQLite copy, offline writes and sync.

The web and mobile clients never compute balances. They send splits and render whatever the API returns.

## The invariants

Break one of these and the app is wrong even if it compiles.

**1. Money is integer paise.** `amountPaise`, `balancePaise`, `emiPaise` are `BigInt` in Prisma and `bigint` in TypeScript. `25000` means ₹250. The rule from `src/lib/money.ts` is explicit: paise in the database and in services, rupees only at the edges (HTTP payloads, MCP arguments, automation scripts). Ledger endpoints take and return paise; report, analytics and tax endpoints return rupee decimal strings via `formatPaise`. Check which edge you are on before doing arithmetic, and convert with `rupeesToPaise` / `formatPaise`. Never store, sum or compare floats. BigInt does not survive `JSON.stringify`, so anything returning it goes through `src/lib/serialize.ts`.

**2. Splits are signed and sum to zero.** A transaction is a header plus `TransactionSplit` rows. The money-out split is negative, the money-in split is positive, and the total is zero. `assertBalanced` in `src/services/ledger.ts` checks it, and the deferred constraint trigger `transaction_splits_balanced` (migration `20260102000000_phase0_foundation`) re-checks at COMMIT, so a bad write fails the transaction rather than landing.

**3. Writes go through the ledger service.** `postTransaction`, `updateTransaction`, `voidTransaction`, `restoreTransaction` and `approveTransaction` in `src/services/ledger.ts` are the only correct paths. They check ownership, snapshot history into `TransactionHistory`, and emit events. Do not `prisma.transaction.create` directly from a route or a job.

**4. Delete is soft.** `TransactionStatus` is `DRAFT | COMPLETED | VOIDED`. Deleting sets `VOIDED` and writes a history row; Trash lists them and restore flips them back. `DRAFT` is what MCP write tools produce before a human approves them.

**5. Balances are derived.** A balance is the sum of splits for an account among non-voided transactions. `NetWorthSnapshot` is a cache for charts, rebuilt by `src/services/networth.ts` and the `networth` job; it is never the source of truth.

**6. A token's write mode decides whether AI writes land.** `PersonalAccessToken.writeMode` is `DRAFT` (default) or `DIRECT`. `DRAFT` means the write becomes a pending transaction the user approves in Connect AI › Drafts. Any new write tool must honour this and must respect `dry_run`.

## Repository map

```
backend/
  src/index.ts           app wiring: middleware, CORS, routes, /mcp, health, boot env check
  src/worker.ts          pg-boss worker process
  src/routes/*.ts        one Express router per API group; mounts under /api
  src/services/*.ts      all domain logic (ledger, reporting, recurring, tax, ...)
  src/jobs/*.ts          scheduled/queued work: budget-alerts, networth, prices
  src/lib/               money, dates, serialize, validation (zod), mailer, queue, events, logger
  src/middleware/auth.ts authenticateToken, AuthRequest
  src/mcp/server.ts      MCP server, 20 tools, audit
  prisma/schema.prisma   30 models; migrations/ is the schema history
  prisma/seed-demo.mjs   demo data (destructive)
  scripts/               dedupe-accounts, backfill-networth
  tests/                 node --test integration suites

frontend/src/
  pages/Dashboard.tsx    the shell: sidebar nav, panel switch, command palette
  components/*Tab.tsx    one component per panel
  components/system/     shared primitives (FeatureCard, Money, PageGuide, ...)
  hooks/use*.ts          React Query hooks, one per domain
  lib/page-help.ts       PAGE_HELP entries for the in-panel help
  lib/overview-layout.ts pure card order/width/hidden rules + useOverviewLayout (fintrack:overview-layout)
  lib/ui-prefs.ts        app-wide prefs: motion (fintrack:motion), overview range, customise request
  index.css              every design token

mobile/
  app/                   expo-router routes: (tabs)/, auth/
  src/lib/               api.ts (axios), sqlite, sync, secureStore
  src/features/          per-screen logic
  src/services/          gemini parser, notifications, mockApi
```

## Feature map

Find a feature by tracing route → service → panel.

| Feature | Route | Service | Web panel |
| --- | --- | --- | --- |
| Accounts, balances | `routes/accounts.ts` | `services/account-resolver.ts` | `BankAccountsTab` |
| Transactions, splits, tags | `routes/transactions.ts` | `services/ledger.ts` | `TransactionsTab`, `TransactionDialog` |
| Chart of accounts, categories | `routes/categories.ts` | `lib/default-categories.ts` | `ChartOfAccountsTab` |
| Budgets, safe-to-spend | `routes/budgets.ts` | `services/budgets.ts` | `BudgetsTab` |
| Goals | `routes/goals.ts` | `services/goals.ts` | `BudgetsTab` (goals) |
| Recurring rules, forecast | `routes/recurring.ts` | `services/recurring.ts` | `RecurringTab` |
| Automations | `routes/automations.ts` | `services/automation.ts` | `AutomationsTab` |
| Reconciliation | `routes/reconciliation.ts` | `services/reconciliation.ts` | `ReconcileTab` |
| Statement import, rules | `routes/imports.ts` | `services/statements.ts` | `ImportTransactionDialog` |
| Reports | `routes/reports.ts` | `services/reports.ts`, `reporting.ts`, `report-files.ts` | `ReportsTab` |
| Tax (India FY) | `routes/tax.ts` | `services/tax.ts` | `TaxTab` |
| Investments, prices | `routes/investments.ts`, `price.ts` | `services/investments.ts` | `InvestmentsTab`, `PortfolioPanel` |
| Loans, amortisation | `routes/loans.ts` | `services/loans.ts` | `DebtsTab`, `LoansPanel` |
| Analytics, net worth | `routes/analytics.ts`, `networth.ts` | `services/networth.ts`, `insights.ts` | `OverviewTab`, `IncomeExpenseTab`, `InsightsTab` |
| Shared expenses | `routes/splits.ts` | `services/splits.ts` | `SplitsTab` |
| Notifications | `routes/notifications.ts` | `services/notifications.ts` | `NotificationBell` |
| Attachments | `routes/attachments.ts` | — | `TransactionDetailDrawer` |
| Backup export/import | `routes/auth.ts`, `user` | `lib/serialize.ts` | `ProfileTab` |
| MCP tokens, drafts | `routes/mcp.ts` | `services/tokens.ts`, `mcp/server.ts` | `ConnectAiTab` |
| Auth, email | `routes/auth.ts` | `lib/mailer.ts`, `services/email-queue.ts` | `LoginPage`, `VerifyEmailPage` |

## Run and verify

Install per package; there is no workspace root. Use the package's own lockfile.

```bash
cd backend && npm install   # then: npx prisma migrate deploy
cd frontend && npm install
cd mobile && npm install
```

The API needs a `.env` with `DATABASE_URL`, `JWT_SECRET`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`. It aborts at boot without all five, so a "server will not start" report is usually a missing SMTP value, not a code bug.

Fast checks, in the order worth running:

```bash
cd backend && npm run build            # tsc; the type check that catches most mistakes
cd frontend && npx tsc --noEmit && npm run lint
cd mobile && npm run typecheck
```

Behavioural checks:

```bash
cd backend && npm test                 # node --test + tsx, serial, needs Postgres + fintrack_test
cd frontend && npm test                # vitest
cd mobile && npm test                  # jest
```

Backend tests start an API server and share one database, so they must stay serial (`--test-concurrency=1`) and must not assume an empty ledger. If a suite fails with `spawn EPERM` or `The service was stopped`, the environment forbids child processes; that is not a code regression and no app change fixes it. Say the check could not run instead of hunting for a bug.

For an end-to-end smell test without the suites, start the API and hit it:

```bash
curl -s localhost:3005/api/health
curl -s -H "Authorization: Bearer $TOKEN" localhost:3005/api/accounts
```

`POST /mcp` with a token and `{"jsonrpc":"2.0","id":1,"method":"tools/list"}` should list exactly 20 tools; a wrong token returns `-32001`.

## Add a feature

1. **Schema** — edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <what_changed>`. Never hand-edit an applied migration; never reset a database with real data.
2. **Service** — put the rules in `src/services/`, not the route. If money moves, call the ledger functions and pass splits through `assertBalanced`.
3. **Route** — add the handler to the matching router with `authenticateToken`, parse the body with `lib/validation.ts`, and return errors as `{ error }` with a real status code. `LedgerError` already maps to a status.
4. **Frontend** — add the query/mutation to a `hooks/use*.ts`, wire it into the panel component, and use `system/` primitives and tokens from `index.css`. Add a `PAGE_HELP` entry if the user needs to understand the new screen.
5. **MCP** — if the feature is something an assistant should read or do, add a tool in `src/mcp/server.ts` next to its siblings, read tools in the read block and write tools in the write block, and honour `writeMode` and `dry_run`.
6. **Docs** — user-visible change goes in `CHANGELOG.md`; a feature a reader would look for goes in the README feature tour.
7. **Tests** — extend the matching suite in `backend/tests/` for money rules, and the panel's test for UI state.

## Pitfalls

- **Port mismatch.** Code default is `3000`, `.env.example` and the Vite proxy use `3005`. Keep them in step or the frontend silently 404s.
- **Relative API URL.** `VITE_API_URL` must stay `/api` in dev, or the proxy and same-origin cookie flow break.
- **Email links use `APP_URL`.** Verification points at `<APP_URL>/api/auth/verify`, reset at `<APP_URL>/reset-password`. Set it to the origin that serves both.
- **`RUN_MIGRATIONS_ON_BOOT`.** Off by default; the Dockerfile runs `prisma migrate deploy` explicitly instead. Do not turn it on for multi-instance deploys.
- **One worker.** Background jobs (budget alerts, recurring, automations, prices, net worth) run in `src/worker.ts` unless `RUN_WORKER_INLINE=true`. Two workers double-fire alerts.
- **BigInt in JSON.** Serialise before responding or the request throws `Do not know how to serialize a BigInt`.
- **Equity and income are accounts.** They are rows in `Account` with their own types, not special-cased in reports; adding a type means updating the report and chart mappings too.
- **VOIDED is invisible.** Forgetting `status: { not: 'VOIDED' }` in a query includes deleted money in totals.
- **Design tokens.** No hex in components; colours, radii and motion come from `index.css`. White text on a filled control uses `--primary-solid`, not `bg-primary`.
- **The appearance panel ignores clicks while Overview animates.** Tests must wait for a page string, not click immediately after login.

## Where to look first for a bug

- Wrong balance → `services/ledger.ts` and `services/networth.ts`; check for a missing `VOIDED` filter.
- Report off by a period → `services/reporting.ts` period bounds, `lib/dates.ts`.
- Recurring did not post → `services/recurring.ts` occurrence state plus the worker log.
- AI write did nothing → token `writeMode` (`DRAFT` waiting for approval) and `McpAuditLog`.
- Login 500/503 → Postgres is down or the `api` job is stale, not the auth code.
- Email never arrives → `lib/mailer.ts` and the SMTP vars; the queue retries, but a bad `SMTP_HOST` fails every attempt.
