# FinTrack Security & Performance Audit — FINDINGS

Date: 2026-11-29. Read-only audit pass (steps 1–2 of the request). Fixes follow in severity order after review; every row gets a status update as it is fixed.

Severity: Critical / High / Medium / Low. IDs are stable and referenced by fix commits (`security: BE-A1 ...`, `perf: FE9 ...`).

Legend: status starts as `Pending`. After the fix phase: `Fixed (commit <sha>)` or `Deferred (<reason>)`.

---

## Backend — routes, auth, MCP (BE-A)

| ID | Sev | File:line | Issue | Status |
|---|---|---|---|---|
| BE-A1 | Critical | backend/src/routes/auth.ts:456-475 | "Revoke all other sessions" compares `token: { not: currentToken }` where `currentToken` is the **raw access JWT** but sessions store **sha256 hashes** of refresh tokens (hash helper at :225-226; the list endpoint correctly compares `currentHashedToken` at :441). The predicate never matches a hash: it revokes **every** session including the current one (logout-everywhere on a "keep me signed in" action), and with an update-shaped variant would revoke none. Verified by direct read. | Fixed (`eb13255`) |
| BE-A2 | High | backend/src/routes/auth.ts:239 | Refresh token returned in the login/refresh **JSON body** in addition to the httpOnly cookie; any client persistence of it turns XSS into full session theft that survives cookie hygiene. | Pending |
| BE-A3 | High | backend/src/routes/auth.ts:104, ~300-340 | Email-verification and password-reset tokens stored **plaintext** in the DB, not single-use across issuance (resend overwrites but the old token stays valid until then); a DB leak enables account takeover. | Pending |
| BE-A4 | Medium | backend/src/routes/auth.ts:136,168,260 | Account enumeration: register 409 "already exists", login 403 "verify your email first" reveals unverified accounts, resend-verification 404 "User not found" confirms registration. | Fixed (`09fd057`) |
| BE-A5 | Medium | backend/src/routes/auth.ts:150 + lib/validation.ts | Brute-force protection is per-IP only (`authLimiter`, `skipSuccessfulRequests`); no per-account lockout/backoff — distributed credential stuffing against one account is unthrottled. | Fixed (`09fd057`) |
| BE-A6 | Medium | auth.ts:178,658; middleware/auth.ts:33; index.ts:58 | No `algorithms: ['HS256']` pin on any `jwt.sign`/`jwt.verify`; startup validates `JWT_SECRET` presence only, not length (≥32 bytes) or that it differs from `REFRESH_SECRET`. Placeholder `your_super_secret_jwt_key_here` boots. | Fixed (`566f663`) |
| BE-A7 | Medium | auth.ts (reset ~:608+, change-password) | Password reset/change does **not** revoke existing sessions — a stolen session survives a password change. bcrypt cost is 10. | Fixed (`566f663`) |
| BE-A8 | Medium | accounts.ts:143-188, 263-301 | Account create/update: no zod validation (unbounded `name`/`subType`, unvalidated `type` enum → Prisma 500), `parseFloat` money math on `openingBalance`/`interestRate` (float → BigInt paise), and account create + opening-balance posting not in one `$transaction`. | Fixed (`b6ec382`) |
| BE-A9 | Medium | accounts.ts:47-58 | `GET /accounts` loads every split of every account ever (unbounded findMany with joined descriptions) to compute unit ledgers in JS — O(lifetime transactions) per request. | Fixed (`b6ec382`) |
| BE-A10 | Medium | imports.ts:383 + matchRules | User-supplied `REGEX` import rules compiled with `new RegExp(pattern)` and run against every imported description — ReDoS hangs the event loop (syntax-checked only, not complexity-limited). | Pending |
| BE-A11 | Medium | imports.ts:301-348 | Import commit loop fully sequential with per-row `findUnique` idempotency check — up to 1000 rows → thousands of sequential awaits in one request; cheap DoS target. | Fixed (`d04daee`) |
| BE-A12 | Medium | attachments.ts:10-17, 39-65 | Uploads: no rate limiter, `memoryStorage` (5 MB RAM per request) — concurrent uploads exhaust memory; file GET unthrottled; no per-user storage cap. | Fixed (`e2083b1`) |
| BE-A13 | Medium | accounts.ts:353-395 | Account deletion hard-`deleteMany`s all transactions touching the account — destroys the immutable double-entry audit trail and corrupts the historical balances of *other* accounts sharing those transactions. | Pending |
| BE-A14 | Medium | mcp.ts:35-40 | `requestOrigin` trusts `x-forwarded-host`/`x-forwarded-proto` without a proxy allowlist — host-header injection lands in the returned MCP setup snippet. | Fixed (`d5b2329`) |
| BE-A15 | Medium | mcp/server.ts:460,517 | MCP money inputs are `z.number().positive()` **rupees** with no max, converted float→paise — precision drift on money and unbounded magnitude; float math in the money path. | Fixed (`4d06f88`) |
| BE-A16 | Low | mcp/server.ts:202-252 | `search_transactions` applies `min/max_amount` in JS **after** `take(limit)` — pagination skips matching rows; over-fetches splits+account; float compare. | Pending |
| BE-A17 | Low | mcp/server.ts:99+ | Tool outputs embed raw user-controlled strings (descriptions, names) with no delimiters — stored prompt injection can steer a downstream agent. (DENIED-action audit logging is present.) | Partly fixed (`4d06f88`) — control characters stripped and tool output flagged as untrusted; explicit delimiters not added |
| BE-A18 | Low | index.ts:89-94, 73 | Global limiter 1000 req/15 min per IP; `TRUST_PROXY` defaults to 1 even on direct deployments (clients spoof `X-Forwarded-For` to dodge limits); no explicit helmet CSP/HSTS tuning. | Fixed (`98119e3`) |
| BE-A19 | Low | attachments.ts:29-37 | `GET /api/attachments` findMany unpaginated (every other list caps via MAX_PAGE). | Fixed (`81dd231`) |

**Verified clean (BE-A20, positive):** transaction create/update/delete all route through `postTransaction`/`updateTransaction`/`voidTransaction` with explicit userId; no `req.body` spreads into Prisma; balance queries consistently filter `status: 'COMPLETED', deletedAt: null`; single-transaction GET/history scoped by userId; split-bill posting goes through `postMyShare(userId, …)` (no posting into another user's ledger without accept); MCP tokens hashed with prefix, scope/allow-list gated, DRAFT-by-default with `dry_run`, `revokedAt` honored, DENIED actions audit-logged; import commit checks `OWNED_ACCOUNT`/`assertOwnedAccounts`; production error handler returns generic messages.

---

## Backend — services, jobs, Prisma schema (BE-B)

| ID | Sev | File:line | Issue | Status |
|---|---|---|---|---|
| BE-B1 | Critical | backend/src/services/ledger.ts:179-184; prisma/schema.prisma:294 | `Transaction.idempotencyKey` is **globally** `@unique`, and on a unique-violation the ledger does `findUnique({ where: { idempotencyKey } })` with **no userId** — a colliding key returns/links **another user's transaction** (cross-tenant IDOR), and silently skips the row during import. Verified by direct read. | Fixed (`0918adc`) |
| BE-B2 | High | services/notifications.ts:31; lib/email.ts:1 | HTML email template interpolates `title`/`body`/`buttonUrl` **unescaped** — user-controlled budget/automation/transaction names inject HTML into outgoing mail (and `buttonUrl` into an attribute). | Fixed (`c2bc03e`) |
| BE-B3 | High | services/budgets.ts:252,400,478-485 | Budget evaluation issues a separate `transactionSplit.aggregate` **per item per window**, sequential — dozens of round trips per user per sweep. | Fixed (`cd9edfc`) |
| BE-B4 | High | services/reporting.ts:19-44 | `loadSplits` fetches **every split with no take** to compute P&L, balance sheet, cash flow, trial balance in JS; `trialBalance`/`balanceSheet` duplicated between reporting.ts (JS) and reports.ts (`groupBy`) — drift + unbounded memory. | Pending |
| BE-B5 | Medium | services/tax.ts:75; routes/loans.ts:38-41; services/reconciliation.ts:90; services/insights.ts:31 | Unbounded `findMany` of all splits then JS `reduce` where SQL `_sum`/`groupBy` would do — latency and memory grow linearly with ledger size on the request path. | Fixed (`19d7cf1`) |
| BE-B6 | High *(reported Medium; raised — it violates the no-soft-delete-leak invariant)* | reporting.ts:24; insights.ts:32; tax.ts:76; reconciliation.ts:42 vs reports.ts:26 | Inconsistent filters: most queries use `status: { not: 'VOIDED' }` with **no `deletedAt: null`** — soft-deleted and DRAFT rows leak into statements, insights, tax estimates, reconciliation and search. reports.ts is correct. | Fixed (`419c2c8`) |
| BE-B7 | Medium | services/automation.ts (~170-210 setup, ~240-330 run) | QuickJS sandbox itself is sound (memory/stack caps, 5s interrupt, no fs/network bridges), but there is **no per-user concurrency cap or rate limit** — each run allocates a fresh ~16 MB context and event-triggered runs fire per ledger event, so one user can amplify memory/CPU. | Pending |
| BE-B8 | Medium | services/splits.ts:433-437; routes/budgets.ts:340-374 | Multi-row writes not in `$transaction`: `postOwnerShare` posts the ledger transaction then separately sets `splitExpense.transactionId` (crash between leaves the share re-postable); budget copy/relink does children then parent in separate writes. | Fixed (`3de5a19`) |
| BE-B9 | Medium | routes/price.ts:107-149 | `POST /price/batch` accepts an unbounded `symbols` array, each interpolated unvalidated into the upstream URL `https://tools.subinps.in/price/${sym}` (path injection / SSRF-ish outbound forgery), fetched serially while the client waits. | Fixed (`4c26e59`) |
| BE-B10 | Medium | jobs/index.ts (budget + networth workers) | Daily jobs process **all users** inside a single `batchSize: 1` queue job — head-of-line blocking as users grow, and a retry re-runs the whole population. | Fixed (`27dde41`) |
| BE-B11 | Low-Med | routes/reports.ts:96-106 | CSV export has no row cap (xlsx capped at 4000) and no formula-injection guard — cells starting `=`, `+`, `-`, `@` execute in Excel. | Fixed (`dca6f15`) |
| BE-B12 | Low-Med | routes/user_data.ts:10-42 | `/export` loads every transaction, split and related row into memory and stringifies on the request path; `/import` processes the upload inline. | Pending |
| BE-B13 | Low | services/automation.ts:330-360, ~390 | Posting loop resolves each account with a fresh query per line (N+1, sequential); disable-after-3-failures is a non-atomic read-then-write — concurrent runs can miss the threshold. | Fixed (`fa3fb29`) |
| BE-B14 | Low | lib/prisma.ts | No explicit `connection_limit`/`pool_timeout`; API and pg-boss worker share one `DATABASE_URL`, so several PM2 processes × default pool can exhaust Postgres connections. | Fixed (`50d00b4`) |
| BE-B15 | Low | services/reconciliation.ts:137-158 | Reconcile/undo `updateMany` writes are not recorded in `TransactionHistory`; budget/goal/category mutations have no audit trail (only `McpAuditLog` covers PAT use). | Pending |
| BE-B16 | Low | routes/analytics.ts:8-13; networth.ts:357; insights.ts:19 | `GET /net-worth-history` performs a **write** (snapshot upsert) inside a GET; aggregates convert BigInt paise through `Number()` — silent precision loss at very large values. | Pending |
| BE-B17 | Low | jobs/index.ts (email worker) | Email batch worker logs and discards `sendMail` failures instead of throwing — pg-boss never retries, no DLQ. | Fixed (`27dde41`) |

**Index assessment.** Present and serving real patterns: `Transaction (userId,status,date desc,id desc)`, `(userId,deletedAt)`, tags GIN; `TransactionSplit (transactionId)`, `(accountId)`; `RecurringRule (userId,isActive,nextRunAt)`, `(nextRunAt)`; `RecurringOccurrence unique(ruleId,dueDate)`, `(status,dueDate)`; `NetWorthSnapshot unique(userId,date)`; plus Notification/Budget/Goal/Automation `(userId,archivedAt)`. Missing: `TransactionSplit (accountId, reconciledAt)` for the cleared/uncleared filters, `Transaction (userId, source, sourceId)` for import/automation provenance, `Automation (userId, triggerType, isActive)` for sweep/event scans, and `idempotencyKey` should become the composite `(userId, idempotencyKey)` (BE-B1). A partial index `Transaction WHERE "deletedAt" IS NULL` would serve the aggregates once BE-B6 lands.

**Verified clean (BE-B18):** PAT issuance in services/tokens.ts — 24-byte `randomBytes` (~192 bits), stored as SHA-256 hashes, lookup by hash.

---

## Frontend — web (FE)

| ID | Sev | File:line | Issue | Status |
|---|---|---|---|---|
| FE1 | Medium | frontend/src/lib/api.ts:29,36 | Access token persisted in `localStorage` (XSS-readable). Mitigated: refresh token is httpOnly SameSite=Lax cookie only (auth.ts:53-55), refresh via `/auth/refresh` with `withCredentials`, legacy `refreshToken` key scrubbed. Fix direction: keep access token in memory + silent refresh on load. | Pending |
| FE2 | High | frontend/public/_overlap-probe.html:1-115 | QA probe page ships to production (`dist/_overlap-probe.html` confirmed): auto-drives login with the seeded demo credentials `demo@fintrack.app/demo1234` — discloses a working account and a scripted login path on prod. | Fixed (`967f43f`) |
| FE3 | Low | frontend/vite.config.ts:43-44,48-49 | `host: true, allowedHosts: true` on dev+preview — LAN exposure and DNS-rebinding risk through the `/api`+`/mcp` proxies. | Pending |
| FE4 | Low | components/NotificationBell.tsx:97 | `<a href={item.href}>` with server-supplied href, scheme never validated — a `javascript:` href becomes clickable if any field is ever user-influenced. | Pending |
| FE5 | Low | ImportTransactionDialog.tsx:111-112; ProfileTab.tsx:610-611; ReconcileTab.tsx:437-438 | File inputs enforce only the `accept` hint — no client-side size cap before posting to import/reconcile endpoints. | Pending |
| FE6 | Low | components/ui/chart.tsx:81 | Only `dangerouslySetInnerHTML` in the app is shadcn `ChartStyle` (static theme config; no user data). Notes/descriptions rendered as React text nodes — no stored XSS. No action needed; keep the constraint. | Info — no action |
| FE7 | Low | lib/api.ts + App.tsx:70 | CSRF posture documented: state-changing calls use Bearer header (not cookies) so classic CSRF does not apply; the cookie flow (refresh) is SameSite=Lax. Keep Bearer-only for writes. | Info — no action |
| FE8 | Low | frontend/{console.log(OPEN_GOT | Stray 0-byte junk file at frontend root from an earlier run; copied into build contexts by `COPY frontend/ .`. Delete. | Fixed (`967f43f`) |
| FE9 | High | TransactionsTab.tsx:90; OverviewTab.tsx:102 | Filtered view fetches the **entire ledger** (`limit: -1`) and overview up to 1000 rows — full table downloaded/parsed/held per tab entry; dominates payload and memory as the ledger grows. | Pending |
| FE10 | Medium | pages/Dashboard.tsx:40 vs App.tsx:11-19 | Only OverviewTab is lazy; TransactionsTab (697 lines), BudgetsTab (>1000), RecurringTab (~900), ReconcileTab, TransactionDialog (980 lines, largest prod chunk at 86 KB) are statically imported and downloaded on first login. | Pending |
| FE11 | Medium | TransactionsTab.tsx:106 (render :480-499) | Unbounded filtered list renders every match as full DOM cards, no windowing, zero `React.memo` in the heavy tabs — every keystroke re-renders the whole list. | Pending |
| FE12 | Medium | pages/Dashboard.tsx:547 (`key={activeTab}`) | Every tab switch force-remounts the tab, discarding scroll position, dialog form state; re-runs all descendant useMemos (React Query cache avoids the refetch, not the re-render). | Pending |
| FE13 | Medium | package.json:24-25,63,68-69,75-76 | Unused deps: `@monaco-editor/react`, `monaco-editor`, `react-hook-form`, `@hookform/resolvers`, `zod` (unused in app code), `embla-carousel-react`, `vaul`, `input-otp`, `react-resizable-panels`, `@radix-ui/react-toast` + their dead shadcn boilerplate. | Pending |
| FE14 | Low | hooks/useQueries.ts:58,262-264; useFinance.ts:284 | Mutations invalidate broad `['transactions']`/`['dashboard']` prefixes — one edit refetches the infinite list, filtered page, dates and every dashboard subscriber in a waterfall. | Pending |
| FE15 | Low | DebtsTab.tsx:22-23; BankAccountsTab.tsx:22; ChartOfAccountsTab.tsx:31,246; RecurringTab.tsx:804-808 | Tabs handle `isLoading` but never `isError` — failed queries leave an empty state or eternal skeleton, no retry (TrashTab/ReportsTab do it right). | Pending |
| FE16 | Low | main.tsx:14-18 | Single root ErrorBoundary only; one render error in any tab unmounts the whole app. Nested per-tab boundary already supported by system/ErrorBoundary.tsx. | Fixed (`08c37af`) |

**Verified good:** React Query defaults sane (staleTime 30s, gcTime 5m, mutations retry:0 preventing double-post — queryClient.ts:8-21); Recharts/d3/date-fns manualChunks present, charts chunk lazy-loaded; search filters client-side over fetched arrays (no per-keystroke server calls); robots.txt correct.

---

## Mobile — React Native / Expo (MO)

| ID | Sev | File:line | Issue | Status |
|---|---|---|---|---|
| MO1 | Critical | app/index.tsx:18; src/context/AuthContext.tsx:86-88; components/BiometricLock.tsx:13 | Cold-start gate checks a never-written `'token'` key and BiometricLock starts unlocked — the full ledger renders with **no biometric or password** on every launch. | Fixed (`b59ac61`) |
| MO2 | High | src/lib/api.ts:8; eas.json:24-29 | Production EAS profiles set no `EXPO_PUBLIC_API_URL` → builds fall back to cleartext `http://localhost:3005/api`: broken connectivity and plaintext financial traffic if it ever connects. | Fixed (`59e9e9b`) |
| MO3 | High | plugins/withAndroidAllowBackup.js:30; app.json:26-37 | `allowBackup` stays enabled (plugin only adds `tools:replace`) — unencrypted SQLite ledger, captured notifications and JSON export back up to Google Drive and restore on other devices. | Fixed (`9c0144f`) |
| MO4 | High | src/services/headlessTask.ts:48-68,81 | Generic default keywords auto-whitelist any app whose notification mentions 'bank'/'sent' etc., and the **entire notification bundle (often containing OTPs)** is stored plaintext on disk. | Pending |
| MO5 | High | src/services/localDb.ts:20,54 | Offline ledger stores balances/splits as REAL floats — rounding drift breaks reconciliation vs BigInt-paise server figures. | Pending |
| MO6 | High | src/lib/api.ts:147,163-166; AuthContext.tsx:102-106 | Refresh sent via bare axios (sign-out interceptor never fires); on refresh failure only tokens cleared — user stays on the tab UI with data visible, server session unrevoked. | Fixed (`83e42e1`) |
| MO7 | High | src/lib/api.ts:33-34; app/auth/login.tsx | Any user-supplied URL (including `http://`) accepted and bearer+refresh tokens then sent to it — trivial credential exfiltration. | Fixed (`59e9e9b`) |
| MO8 | High | app/ledger/[id].tsx:106; src/hooks/useQueries.ts:193 | Ledger renders every entry via `.map()` inside a ScrollView with `limit=-1` (server caps at 500) — freezes/crashes on old accounts. Needs FlashList + cursor pagination. | Pending |
| MO9 | Medium | app/search.tsx:29; useAnalytics.ts; useFinance.ts:378 | Search fires a server request per keystroke; each keystroke creates a retained React Query cache entry. Debounce ~300ms + stable keys. | Pending |
| MO10 | Medium | src/lib/money.ts:27,137,166,188,208; format.ts:57,68 | `Intl.NumberFormat/DateTimeFormat` constructed per call on every row render — thousands of allocations per scroll frame. Memoize module-level. | Fixed (`0103596`) |
| MO11 | Medium | useQueries.ts:256-281; account-details/[id].tsx:27; analytics.tsx:24 | Feed filters run client-side over only the first 120/200 fetched rows — older matching transactions silently never appear. Push filters to API. | Pending |
| MO12 | Medium | app/(tabs)/transactions.tsx:251-257 | Inline `renderItem` closure, no memoized row — every keystroke re-renders all visible rows and recomputes BigInt/Intl formatting. | Pending |
| MO13 | Medium | app/(tabs)/settings.tsx:251-256 | Full financial export written to `documentDirectory` as plaintext JSON, never deleted — exposed to backup and share targets. | Fixed (`951d2c7`) |
| MO14 | Medium | app/(tabs)/settings.tsx:236-239 | Account deletion removes the never-used `'token'` key — `accessToken`/`refreshToken`/`user` stay in the Keychain; device keeps a live session after erasure. | Fixed (`951d2c7`) |
| MO15 | Medium | components/BiometricLock.tsx:44-57 | `authenticate()` returns `success:false` when no biometrics enrolled and the code then unlocks; the lock can be disabled without authenticating. Fail closed. | Fixed (`b59ac61`) |
| MO16 | Medium | src/lib/api.ts:4; src/services/mockApi.ts | 645-line mockApi statically imported — ships in the production bundle; its credential-free `/auth/login` makes local mode a reachable unauthenticated shell. Lazy-import behind `__DEV__`. | Pending |
| MO17 | Medium | app/(tabs)/index.tsx:62-67; useQueries.ts:193 | Startup fires ~9 parallel queries including 200 fully-joined transactions — delays first paint on mobile networks. | Pending |
| MO18 | Medium | src/hooks/useInstalledApps.ts:36; app/automation/settings.tsx | Installed-app listing keeps base64 icons for hundreds of apps in state, rendered unvirtualized — >50 MB JS heap risk; also a least-privilege question for the permission. | Pending |
| MO19 | Medium | src/services/notificationStore.ts:3-4,51-53 | Pending queue rewrites the whole JSON file per notification, no cap, no locking — O(n²) I/O and lost writes on concurrent captures. | Fixed (`4adcf29`) |
| MO20 | Medium | useFinance.ts:378; app/notifications.tsx:66 | Duplicate unused `useGlobalSearch` diverges from the live search path; reading one notification marks the whole list read — real alerts get missed. | Pending |
| MO21 | Low | App.tsx:5-10; index.js:5-10; package.json:4 | `App.tsx` is dead code duplicating headless-task registration (also NetWorthAreaChart.tsx, app/design.tsx unused) — double-registration risk if the entry point changes. | Pending |
| MO22 | Low | src/lib/secureStore.ts (web branch) | On web, tokens fall back to localStorage where any XSS reads them, unlike native Keychain/Keystore. | Pending |
| MO23 | Low | BiometricLock.tsx; app.json | No screenshot/recents protection — balances visible in the Android recents thumbnail and to screen capture even when locked. | Pending |
| MO24 | Low | AuthContext.tsx:67; settings.tsx:163 | `console.error` on Axios rejections can log the Authorization header into logcat on debuggable builds. | Fixed (`951d2c7`) |

---

## Infra, config, CI, shared code (INF)

| ID | Sev | File:line | Issue | Status |
|---|---|---|---|---|
| INF1 | Critical | mobile/plugins/withAndroidSigning.js:49 | `buildGradle.replace('signingConfig signingConfigs.debug', customSigning)` replaces the **first** occurrence — the `debug` block — so **release builds stay debug-signed**; combined with android-build.yml:161's "Keystore file not found. Building with debug signing..." fallback, releases ship signed with the public debug key. | Fixed (`46f6926`) |
| INF2 | High | .github/workflows/android-build.yml:19 | `EXPO_TOKEN` exposed at workflow scope to every step (including `npm ci` postinstall scripts) and never actually used. | Fixed (`b11e963`) |
| INF3 | High | Dockerfile:6,14 | `COPY frontend/ .` / `COPY backend/ .` with **no `.dockerignore`** bakes the on-disk `.env` files (JWT_SECRET, DB URL, SMTP creds) plus node_modules/.git into build layers. | Fixed (`2e62fb3`) |
| INF4 | High | backend/src/routes/health.ts:24-29 | `/health` 503s unless the worker runs in-process — the documented split deployment (`RUN_WORKER_INLINE=false`) makes every API instance permanently unhealthy. Needs `/health/live` vs `/health/ready`. | Fixed (`3113876`) |
| INF5 | High | mobile/eas.json:24-29 vs :21 | Same as MO2 from the release angle: production profiles omit the API URL; gitignored `.env` isn't uploaded to EAS → production builds bake `http://localhost:3005/api`. | Pending |
| INF6 | Medium | Dockerfile:37 | `CMD` runs `prisma migrate deploy` on every container start, contradicting `RUN_MIGRATIONS_ON_BOOT=false` and racing concurrent instances during rolling deploys. | Pending |
| INF7 | Medium | Dockerfile:20-37 | Final image runs as root (no `USER`) and has no `HEALTHCHECK`. | Pending |
| INF8 | Medium | Dockerfile:2,10,20 | Floating `node:20-alpine` (not digest-pinned); Node 20 is EOL since 2026-04-30. | Pending |
| INF9 | Medium | Dockerfile:37 | Shell-form `sh -c` CMD makes the shell PID 1 — SIGTERM never reaches Node, every `docker stop` hits SIGKILL dropping in-flight requests. | Pending |
| INF10 | Medium | backend/src/index.ts:73 | `trust proxy` defaults to 1 hop even on direct `-p 3000:3000` deployments — clients spoof `X-Forwarded-For` to evade rate limiting and poison audit logs. | Fixed (`98119e3`) |
| INF11 | Medium | index.ts:58-63; backend/.env.example:9 | Boot only checks `JWT_SECRET` non-empty — the placeholder value is accepted, producing forgeable tokens. Enforce ≥32 bytes + reject known example values. | Fixed (`566f663`) |
| INF12 | Medium | docs/OPERATIONS.md:41-47 | Backup cron relies on `PGPASSWORD` (unset in cron), never creates the backup dir, no failure alert, unencrypted dumps on the same host, no restore drill. | Pending |
| INF13 | Medium | android-build.yml:98,108,195 | `actions/cache@v3`, `softprops/action-gh-release@v1`, unpinned global `eas-cli`; no top-level `permissions:` block. | Pending |
| INF14 | Medium | .github/workflows/ | **No CI for backend/ or frontend/** — backend tests (incl. hardening.test.ts) and frontend lint/build/vitest never run on PRs. | Pending |
| INF15 | Medium | mobile/eas.json:24-29 | Two signing identities: EAS-managed signing in builds vs `ANDROID_KEYSTORE_BASE64` in CI. | Pending |
| INF16 | Medium | mobile/app.json:32,71-72 | Hard-coded `versionCode: 1`, no `appVersionSource`/autoIncrement; store uploads will be rejected; all releases share one OTA runtime. | Pending |
| INF17 | Medium | mobile/app.json:65 | `targetSdkVersion: 35` below Google Play's 2026 requirement (API 36 from Aug 2026). | Pending |
| INF18 | Medium | mobile/package.json:24,47,59 | Expo SDK 52 / RN 0.76.9 out of support; `react-native-worklets` resolves to a nightly pre-release. | Pending |
| INF19 | Medium | backend/package.json:32,36,43,54,66-67 | Lockfile-resolved: prisma 5.22.0 (v5 EOL), bcryptjs 2.4.3 (2017), mismatched `@types/express-rate-limit@5` vs runtime 8 and `@types/helmet@0.0.48` vs helmet 8; frontend on Vite 5 / Vitest 2 / ESLint 8 (EOL) / zod 3. Express/axios/jwt/helmet/multer/nodemailer themselves are patched. | Pending |
| INF20 | Low | frontend/package.json; backend/package.json:47 | Dead deps: monaco-editor pair (never imported), `node-cron` (pg-boss schedules). | Pending |
| INF21 | Low | backend/vitest.config.mts; tests/node-test-shim.ts | Vitest config + node:test shim exist but vitest isn't a dependency; shim's `new URL().pathname` alias breaks on Windows. | Pending |
| INF22 | Low | .gitignore:40 | Keystore ignore rule is the typo `*.jkss` (never matches `*.jks`); `.shots/` (24 PNGs) and `.mlai/` tracked though local-looking. | Pending |
| INF23 | Low | frontend/{console.log(OPEN_GOT | Stray junk file (same as FE8). | Fixed (`967f43f`) |
| INF24 | Low | frontend/vite.config.ts:42-50 | Dev/preview `host: true, allowedHosts: true` (same as FE3, infra view). | Pending |
| INF25 | Medium | frontend/src/lib/finance.ts:242-257; mobile/src/lib/finance.ts:21-36; backend/src/services/networth.ts:14-27 | **Three divergent net-worth rules**: web clamps negative assets and counts 5 liquid subtypes; mobile doesn't clamp and counts 2; backend values investments at market — same accounts, different net worth per surface. | Pending |
| INF26 | Medium | frontend finance.ts:49; mobile finance.ts:80-85; backend reports.ts:198, insights.ts:25-26 | Clients bucket by local month, backend by UTC — for IST users, transactions 00:00–05:29 on the 1st land in different months per surface. | Pending |
| INF27 | Medium | frontend finance.ts:44-46,90-91; mobile money.ts:107-108, finance.ts:73-74 | Zero-baseline deltas differ (web 100 vs mobile null, flipped argument order); refund/reversal splits ignored on web but summed (sign-flipped) on mobile. | Pending |
| INF28 | Low | backend/src/lib/money.ts:14-19; mobile/src/lib/money.ts:53-68,94-95 | Backend rounds 12.345→1235 paise, mobile truncates→1234 (asserted in money.test.ts:58); `paiseToMajor` hard-codes /100 while `majorToMinor` is currency-aware. | Pending |
| INF29 | Low | frontend api.ts:3-11; mobile api.ts:8-13; auth.ts:62,397 | Web keeps refresh token in HttpOnly cookie; mobile in SecureStore posted in the body to a user-settable plain-HTTP URL; backend accepts both flows. Document as contract; require HTTPS for custom URLs; add rotation/reuse detection. | Pending |
| INF30 | Low | backend/tests/harness.ts:10-11,50,74 | Test harness runs `prisma migrate deploy` against whatever `TEST_DATABASE_URL` points at with no disposability check; treats 503 as ready. | Pending |

**Duplicated-logic contract-drift table**

| Logic | Web | Mobile | Backend | Match? |
|---|---|---|---|---|
| Net-worth assets | clamps negatives | raw sum | raw + market-valued investments | No |
| "Liquid" bucket | 5 subtypes | bank/cash only | none | No |
| Zero-baseline % change | 100 | null | n/a | No |
| Refund/reversal splits | ignored | signed sum | n/a | No |
| Month bucketing | local | local | UTC | No |
| Rupee→paise | Number() | exact decimal | Math.round | No |
| paise→major | Intl | /100 hard-coded | /100 | Partially |
| Missing `splits` | tolerated | assumed present | always returned | No |
| Auth/refresh transport | HttpOnly cookie | SecureStore + body | accepts both | Divergent |

**Git-history secret scan:** only the three `.env.example` files were ever added — no `.env`, `*.jks`, `*.keystore`, `*.pem`, `*.p12`, `*.p8` in any history. Current `backend/.env`, `frontend/.env`, `mobile/.env` are untracked and gitignored. `.shots/` (demo-data screenshots) and `.mlai/CONVENTIONS.md` are tracked. No hard-coded secrets in Dockerfile, workflows, eas.json or `.env.example` files.

---

## Coverage statement

Reviewed end to end by five audit agents plus direct verification of the highest-severity items:

- **backend/** — `src/index.ts`, `src/middleware/auth.ts`, all 25 files in `src/routes/` (accounts, analytics, attachments, auth, automations, budgets, categories, goals, health, imports, insights, investments, loans, mcp, networth, notifications, price, reconciliation, recurring, reports, splits, tax, transactions, user_data), `src/mcp/server.ts`, all 20 files in `src/services/`, all 4 files in `src/jobs/`, `src/worker.ts`, `src/lib/` (prisma, money, dates, events, queue, validation, serialize, logger, email, mailer, tokens), `prisma/schema.prisma`, all 15 `prisma/migrations/*/migration.sql`, `prisma/seed-demo.mjs`, `scripts/backfill-networth.ts`, `scripts/dedupe-accounts.ts`, `tests/harness.ts`, `package.json`, `tsconfig.json`, `vitest.config.mts`, `.env.example` (names only; `.env` itself never opened).
- **frontend/** — `vite.config.ts`, `index.html`, `package.json`, tsconfigs, `.eslintrc.cjs`, `tailwind.config.js`, `.env.example`, `src/main.tsx`, `src/App.tsx`, all files in `src/lib/`, `src/context/`, `src/pages/`, `src/components/` (top level, overview, charts, transaction, system, ui), `src/hooks/`, `public/` (`_overlap-probe.html`, `robots.txt`), tests.
- **mobile/** — `app.json`, `App.tsx`, `index.js`, babel/metro/eas/tsconfig/.npmrc/.env.example, all ~40 route files in `app/`, all of `src/lib/`, `src/context/`, `src/services/`, `src/hooks/`, `src/components/`, `src/features/`, all `plugins/*.js`.
- **infra/shared** — `Dockerfile`, both `.github/workflows/*.yml`, `docs/OPERATIONS.md`, root `.gitignore`, README/AGENT/CHANGELOG/PLAN/GAP_ANALYSIS (security-posture skim), cross-app duplication of money/date/net-worth/API-client logic, git history secret scan.
- Not reviewed line-by-line: `node_modules/`, `dist/` build outputs, `backend/dist`, generated files under `frontend/src/components/ui/` beyond XSS-pattern scan, binary assets.

## Deferred / needs-your-call (no fixes attempted yet)

- Anything requiring a **breaking change, destructive migration or heavy new dependency** (per your instruction): e.g. switching auth to httpOnly-cookie-only sessions, a shared `shared/` package for the duplicated money logic (INF25-28), Prisma 6 upgrade (INF19), Expo SDK 53 upgrade (INF18), `re2` for user regexes (BE-A10). These get proposals, not commits, unless you approve.
- `npm audit` full runs per package (network-dependent) — dependency findings above are from lockfile inspection.
- EXPLAIN ANALYZE before/after timings and Lighthouse/mobile-FPS numbers: measured in the fix phase when the perf fixes land, not during this read-only pass.

---

## Status after the fix pass (2026-11-29)

The Status cell in every row above is the current record, naming the commit that fixed it. 47 findings are fixed or partly fixed (BE-A17 is partial) across 35 fix commits, plus one unlabelled crash fix; everything still marked `Pending` is open with its reason in the deferred table at the end.

### Fixed

| Finding | Severity | Commit | What changed |
| --- | --- | --- | --- |
| BE-A1 | Critical | eb13255 | Revoke-other-sessions compared a raw access JWT against stored refresh hashes; it now derives the current session from the refresh token and compares its sha256. |
| BE-B1 | High | 0918adc | Idempotency keys were globally unique; now unique per user (`@@unique([userId, idempotencyKey])` + migration), lookup scoped. |
| INF1 | Critical | 46f6926 | The Android signing plugin replaced the *debug* signingConfig, so releases were debug-signed; it now edits only the release block. |
| MO1, MO15 | High | b59ac61 | Cold start bypassed the app lock; startup now restores local mode, checks the real token key, requires biometrics when enabled, and fails closed. |
| (unlabelled) | High | 4cbea96 | `linesFromBody` crashed on a decimal split amount or missing accountId; both are validated and returned as `INVALID_SPLIT` 400. |
| BE-B2 | High | c2bc03e | User content (notification subject/body, HTML mail title/message/button) is escaped; button URLs must be http(s). |
| BE-B6 | High | 419c2c8 | 17 query sites filtered only `VOIDED`, so soft-deleted rows counted in balances, P&L, net worth and budgets; all now require `deletedAt: null`. |
| FE2, FE8 | High | 967f43f | Removed the published `_overlap-probe.html` and a stray shell artifact from `frontend/public`. |
| INF3 | High | 2e62fb3 | `.dockerignore` added so `.env` files, git data, node_modules and local state never enter an image build. |
| MO3 | High | 9c0144f | `android:allowBackup=false` via the config plugin. |
| INF2 | High | b11e963 | Workflow-wide `EXPO_TOKEN` removed (it was unused), `permissions: contents: read` added, actions pinned, missing keystore now fails the build instead of shipping a debug-signed APK. *The commit message also names INF19; that is a mislabel — INF19 (dependency upgrades) is still open.* |
| INF4 | Medium | 3113876 | Separate `/health/live` and `/health/ready`; `/health` stays the strict combined probe. |
| MO2, MO7 | High | 59e9e9b | Custom server URLs are parsed and restricted to http(s); plain http only for localhost/RFC1918/`.local`. Login saves through `setApiBaseUrl` instead of writing SecureStore directly. |
| BE-A6, BE-A7 | Medium | 566f663 | HS256 pinned on every sign/verify; weak or placeholder `JWT_SECRET` warns everywhere and blocks boot when `NODE_ENV=production`; password reset deletes all sessions in one transaction; new hashes use bcrypt cost 12. |
| FE16 | Medium | 08c37af | Tab content has its own ErrorBoundary keyed by tab, so one crashed screen no longer blanks the dashboard. |
| MO6 | High | 83e42e1 | A rejected refresh token now ends the session through a registered handler (tokens cleared, user signed out) instead of leaving the UI on stale data. |

### Open — deferred, with the reason

| Findings | Reason |
| --- | --- |
| BE-A2 | Refresh token is returned in the body; the shipped mobile client reads it from there. Removing it needs a client release first, so it is a coordinated change, not a server-only one. |
| BE-A3 (token lifecycle) | Hashing stored reset/verification tokens needs a schema change plus a migration window where old tokens still verify. Scheduled as its own migration, not bundled silently. |
| BE-A13 | Deleting an account still hard-deletes every transaction that touches it, which also destroys the counterpart splits in other accounts. Blocking the delete (409 when transactions exist) or moving them to a suspense account changes the delete contract, so it needs a decision on which behaviour is wanted before the API changes. |
| BE-A10 | User-supplied regex needs a linear-time engine (`re2`, a native dependency) or a validated subset. |
| BE-B4 | Rewriting trial balance, P&L, balance sheet and cash flow from JS into SQL changes rounding and ordering semantics. It needs a golden-file test over a fixed dataset before the rewrite — doing it blind risks the accounting behaviour the fix pass had to preserve. |
| BE-B7 | A per-user cap on concurrent QuickJS runs needs a scheduler shared across processes; an in-process counter would not hold under PM2 clustering. |
| BE-B12, BE-B15, BE-B16 | Export streaming, an audit trail for reconcile/undo writes, and removing the write from the net-worth GET all change response shapes or add schema, so they wait for a migration window. |
| FE1, FE3, FE4, FE5 | Keeping the access token in memory, tightening the dev host allow-list, validating server-supplied `href` schemes and capping upload size in the browser are all frontend-only and safe, but FE1 changes the auth-loading flow and should ship with its own release. |
| FE9, FE10, FE11, FE12, FE13, FE14, FE15 | Unbounded fetches, lazy tabs, list windowing, tab remounting, dead dependencies, invalidation scope and missing `isError` states are a UI refactor of the dashboard; a server cap alone would silently truncate the lists. |
| MO4, MO5, MO8, MO9, MO11, MO12, MO16, MO17, MO18, MO20–MO23 | Notification-content policy, FlashList pagination, search debounce, server-side feed filters, mock-API lazy loading, startup query batching, icon memory, dead screens, web token storage and screenshot protection all need device testing; there is no simulator or device attached here to verify the behaviour. |
| INF5 | Production builds bake `http://localhost:3005/api` because the EAS production profile has no API URL. This needs the real deployed host set as `EXPO_PUBLIC_API_URL` in the EAS environment; it cannot be guessed. |
| INF6, INF7, INF8, INF9, INF12, INF13, INF14, INF15, INF16, INF17, INF18, INF19, INF20, INF21, INF22, INF24, INF25–INF30 | Container hardening, CI for backend/frontend, signing and versionCode policy, SDK and dependency upgrades, the duplicated money/date/API-client logic and the test-harness disposability check. Each is a staged change with its own test cycle; dependency bumps cannot be verified in this sandbox (the frontend build and the backend test runner cannot start here). |

### Verification performed in this pass

Run and green on the current code: `backend`: `npx tsc -p tsconfig.json --noEmit`; `frontend`: `npx tsc --noEmit` and `npm run lint` (`--max-warnings 0`); `mobile`: `npx tsc --noEmit` and `npx jest --runInBand` (3 suites, 61 tests).

Not runnable in this environment, so **not** claimed as verified: `cd backend && npm test` (the node test runner cannot spawn child processes here; it also needs the `fintrack_test` database), `cd frontend && npm test` and `npm run build` (esbuild's service cannot start — `spawn EPERM`). Both need a normal terminal. No Lighthouse, bundle-size or EXPLAIN ANALYZE numbers are recorded because no database or browser could be started here; the perf table is therefore empty rather than estimated.
