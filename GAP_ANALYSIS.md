# FinTrack mobile — gap analysis against the web app and the API

Audit date: 2026-11-29. Sources: `mobile/` (code as found), `frontend/src/` (target feature set),
`backend/src/routes/` + `backend/prisma/schema.prisma` (API contract). `README.md`, `PLAN.md` and
`docs/` were ignored.

## 1. What exists today

| Area | Current state |
| --- | --- |
| Expo SDK | 52 (`expo ~52.0.0`, RN 0.76.9, expo-router ~4.0.0). Not blocking, so not upgraded. |
| Styling | NativeWind 4 + `global.css` CSS variables + a JS mirror in `src/lib/palette.ts`. |
| Data | axios client with refresh queue (`src/lib/api.ts`), React Query 5 (`src/hooks/useQueries.ts`, 400 lines, all domains in one file, several `any`). |
| Auth | `AuthContext` (JWT + SecureStore), biometric lock (`BiometricLock.tsx`), local/offline profile (`localDb.ts`, `mockApi.ts`, `expo-sqlite`). |
| Navigation | 6 bottom tabs (`index`, `transactions`, `accounts`, `investments`, `debts`, `settings`) + stack screens. |
| Native extras | SMS/notification listener → automation (`useNotificationListener`, `headlessTask`, `gemini.ts`, `automationHistory`), installed-app picker, `patch-package` patches. |
| Tests | None in `mobile/`. No CI for mobile. |

## 2. Palette drift found

`mobile/global.css` and `palette.ts` ship a warm-paper/deep-green palette
(`#F7F5F0 / #1F6E5A` light, `#0D1210 / #58B596` dark) that no longer exists in the web app. The web
token file `frontend/src/index.css` is **OLED Void**: true-black canvas, `#0A0A0A` cards,
`#1F1F23` hairlines, blueprint blue `#1A8CF0` (`#1170CC` for filled buttons), semantic money hues
(`--income`, `--expense`, `--assets`, `--liabilities`, `--equity`, `--investments`, `--savings`),
`--cat-1..12` and `--chart-1..8`. Mobile also hardcodes hex in screens (`#4f46e5`, `#60a5fa`,
`#F7F5F0`, chart palettes in `analytics.tsx`, `investments.tsx`).

Also missing: no AMOLED mode, no light/dark/system selector beyond NativeWind's two, no semantic
money colours, no `--primary-solid` (filled buttons used raw primary: white label below 4.5:1).

## 3. Feature matrix

Legend: **OK** = works and matches the web, **partial** = present but incomplete or visually
different, **missing** = absent, **outdated** = present but broken/drifted, **mobile-only** = not
in the web app and kept.

| Feature | Web | Mobile before this work | Endpoint(s) | Planned work |
| --- | --- | --- | --- | --- |
| Dashboard / overview | OK | partial (cards, no budgets/insights/safe-to-spend) | `/accounts`, `/networth/history`, `/notifications`, `/transactions` | Rebuild as signal dashboard: net worth hero, cash-flow, allocation donut, budget pulse, insights, activity |
| Net worth history + scrub | OK | partial (static gifted-charts area) | `GET /analytics/net-worth-history` | Custom SVG line with gradient, touch scrubbing, period chips |
| Net worth snapshots list | OK | missing | `GET /networth/history`, `POST /networth/snapshot` | Home "snapshots" sheet |
| Income & expenses (monthly, by category, drill-down) | OK | missing | `GET /analytics/income-expense` | New Insights screen, category drill-down |
| Budgets (limits, pace, safe-to-spend, copy month, templates) | OK | missing | `GET/POST /budgets`, `GET /budgets/summary`, `/budgets/copy`, `/budgets/:id`, `/budgets/templates` | New Plan tab: budget list, editor sheet, safe-to-spend hero |
| Goals (contribute, edit, archive) | OK | missing | `GET/POST /goals`, `PATCH/DELETE /goals/:id`, `POST /goals/:id/contribute` | Plan tab: goals with progress rings + contribute sheet |
| Recurring rules (list, pause, run now, skip, forecast, suggestions) | OK | missing | `/recurring`, `/recurring/:id`, `/recurring/:id/pause`, `/run`, `/occurrences`, `/forecast`, `/suggestions` | Recurring screen incl. forecast chart |
| Split / shared expenses (groups, detail, settle) | OK | missing | `/splits/groups`, `/splits/groups/:id`, `/splits/groups/:id/settle` | Shared screen: group list + detail with balances |
| Reports (P&L, balance sheet, cash flow) | OK | missing | `/reports/pnl`, `/reports/balance-sheet`, `/reports/cash-flow` | Reports screen with segmented control |
| Tax summary | OK | missing | `/tax/summary` | Tax screen (estimates, deductions, advance tax) |
| Insights + digest | OK | missing | `/insights`, `/insights/digest` | Insights screen; digest card on Home |
| Transactions list, filters, search | OK (server filters, cursor) | partial (`limit=-1`, 500 rows, client filters, hardcoded INR) | `GET /transactions` (`page`, `limit`, `cursor`, `status`, `tag`, and client-side search) | FlashList, server filters, search, date range, type chips, swipe actions, undo |
| Add / edit transaction (double-entry splits) | OK | OK but rupee float math and no validation parity | `POST/PUT /transactions` | Rebuild as amount-first quick add; paise BigInt validation; balance check |
| Split lines editor | OK | partial | same | Balance meter, auto-balance button |
| Account detail + register | OK | OK | `/accounts/:id`, `/accounts/:id/transactions`, `/ledger/:id` | Themed redesign |
| Balance history | OK | OK | `/accounts/:id/balance-history` | Redesign + sparkline |
| Accounts CRUD, types, archive | OK | OK | `/accounts` | Redesign as Wealth tab; hide closed, show totals |
| Chart of accounts (tree) | OK | OK (flat list) | `/accounts` | Tree with indentation and type badges |
| Investments (holdings, P/L, market price) | OK | partial (realized P/L only, no live quote) | `/investments`, `/price/:symbol`, `/analytics/portfolio/allocation` | Allocation donut, P/L chips, holding sheet with refresh price |
| Debts + receivables | OK | OK | `/loans`, `/loans/:id` | Redesign; emi/outstanding clarity |
| Reconcile | OK | missing | `/reconciliation/:accountId/summary`, `/candidates`, `/auto`, `/confirm` | Reconcile screen (account picker → candidates → confirm) |
| Import (CSV preview/commit, OFX) | OK | outdated (`POST /transactions/import` — no such route) | `/import/preview`, `/import/commit` | Import screen with document picker and preview mapping |
| Automations (rules + history) | OK | OK (mobile-only SMS/notification triggers) | `/automations`, `/automations/:id/runs` | Keep, restyle |
| Connect AI / API keys | OK | missing | `/mcp/tokens`, `/mcp/tokens/:id`, `/mcp/setup` | "Connect AI" sheet in More (read-only list + revoke) |
| Global search / command palette | OK | missing | reuses `/transactions`, `/accounts` | Search screen (cmd+K equivalent) |
| Categories management | OK | OK | `/categories` | Restyle |
| Trash / restore | OK | OK | `/transactions?status=VOIDED`, `/transactions/:id/restore` | Restyle + undo snackbar |
| Notifications | OK | OK | `/notifications` | Restyle; mark-all-read |
| Sessions / devices | OK | OK | `/auth/sessions`, `/auth/sessions/:id`, `/auth/sessions/others` | Restyle |
| Profile / preferences | OK | partial (no currency, no locale, no theme choice) | `/auth/me`, `/auth/update-profile` | More: theme (system/light/dark/amoled), privacy mode, currency display, server URL, biometrics |
| Auth (login, register, forgot, resend, local mode) | OK | OK | `/auth/*` | Restyle; keep local mode |
| SMS/notification import automation | — | mobile-only | local | Keep |
| Installed-app automation filters | — | mobile-only | local | Keep |
| Offline/local profile (`expo-sqlite` + mock API) | — | mobile-only | local | Keep |
| Biometric app lock | — | mobile-only | local | Keep |
| Attachments | OK | missing | `/attachments` | Later (needs camera/document picker + multipart; listed as not shipped) |
| MCP draft approval (`/mcp`) | OK | missing | `/mcp/drafts` | Later (mobile has no MCP surface) |

## 4. API contract mismatches that break mobile today

1. **Money units.** Every amount the API returns is an **integer paise string** (`amountPaise`,
   `totalPaise`, `netPaise`). `mobile/src/lib/format.ts` runs `parseFloat` on it and prints it with a
   rupee sign, so every amount is **100× too large**; sums use JS floats. Fixed with a BigInt paise
   layer (`src/lib/money.ts`) used by every screen.
2. **Import route removed.** `add-transaction`/settings call `POST /transactions/import`; the backend
   only has `POST /api/import/preview` and `/api/import/commit`.
3. **Transaction filters.** Mobile pulls `limit=-1` (hard capped at 500 rows) and filters in memory;
   the web uses `status`, `tag`, `page`, `cursor`. Long histories silently truncate.
4. **Analytics.** Mobile only calls `/analytics/balance-history/:id`; the web's
   `/analytics/income-expense`, `/analytics/cash-flow`, `/analytics/net-worth-history`,
   `/analytics/portfolio/allocation` are missing, so Home cannot show momentum.
5. **Investments.** Mobile's add/edit investment posts only `name/type/units/buyPrice`; holdings from
   `/investments` expose market value and unrealized P/L that were never rendered.
6. **Currency/locale.** INR and `en-IN` are hardcoded in formatters; `/auth/me` and settings expose a
   `currency` field that mobile ignores.
7. **Session refresh.** `api.ts` retries the original request after refresh but does not persist the
   rotated refresh token (backend rotates on `/auth/refresh`), so long sessions eventually 401.
8. **`/notifications` polling.** Mobile refetches every 15 s with no `staleTime`; duplicated with the
   local SQLite notification store.

## 5. Mobile-only features kept

Local/offline profile (`localDb`, `mockApi`), biometric lock, SMS + notification listeners with
keyword parsing, installed-app filters, Gemini chat parsing, automation history, headless task.
Nothing was deleted. Flagged for a future decision (not removed): the Gemini key is stored in
SecureStore but read into the client bundle path — acceptable for a bring-your-own-key model, but
should move behind a backend proxy if it ever ships broadly.

## 6. Planned work (order = implementation order)

1. Token file synced to the web palette (light / dark / AMOLED) + one `ThemeProvider`; NativeWind CSS
   variables generated from the same values, with a test that fails on drift.
2. `design-system/` component library + `/design` gallery screen.
3. Data layer: `money.ts` (BigInt paise), `format.ts`, `api.ts` refresh fix, typed hooks split by
   domain for every endpoint above.
4. Migration of existing screens (Home, Activity, Wealth, More, quick-add, investments, debts, auth).
5. New features in matrix order: budgets/goals → insights → recurring → splits → reports → tax →
   search → reconcile → import → connect AI.
6. Charts, privacy mode, undo snackbars, haptics, accessibility, reduced motion.
7. Tests, CI, CHANGELOG, screenshots in all three themes.

## 7. Resolution status (2026-11-29)

Done: token file mirrored from `frontend/src/index.css` (light, dark, AMOLED) with a drift test;
design-system library and `/design` gallery; BigInt-paise data layer with typed hooks; Home,
Activity, Plan, Insights, Search, Reports, Tax, Bills, Splits, Split detail, Budget detail on the
design system; Jest suite (39 tests) and the `Mobile checks` GitHub Actions workflow.

Second pass: Accounts, Investments, Debts, Settings, Chart of accounts, Ledger, Account detail and
history, Add/Edit account, Add/Edit investment, Notifications, Trash, Analytics, Categories,
Sessions, Automation hub, Automation settings and Automation log moved onto the design system. New
screens: Reconcile (`/reconciliation/:accountId/*`), Statement import (`/import/preview`,
`/import/commit`) and Connect AI (`/mcp/tokens`, setup, audit). Reports no longer links to the
non-existent `/ledger` route. Only the four auth screens still mix in NativeWind `className`.

Two contract bugs found while implementing, both fixed in `mobile/`:

- Reports, insights and tax endpoints send rupee decimals (`formatPaise`), budgets send integer
  paise. Parsing both with `minor()` divided report figures by 100. `decimalToMinor()` now parses
  the decimal endpoints and `money.test.ts` pins the distinction.
- `buildColors()` in `src/design-system/tokens.ts` could not tell a colour triple from an array of
  triples, so importing the token module threw at runtime. It now tests the first element;
  `tokens.test.ts` imports the module and compares it with the web CSS.

Still open: the four auth screens still mix in NativeWind `className` alongside the design system;
backend-backed flows (creating budgets, posting bills, settlements, reconcile commit, import
commit, MCP token issue) are wired to the real hooks but were not exercised against a running
backend; no render check has been taken on the second-pass screens (accounts, ledger, reconcile,
import, connect-ai), so overflow and contrast there are unverified; screenshots exist for Home and
Plan in local mode only, not the three themes.
