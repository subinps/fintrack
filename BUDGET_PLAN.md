# Budget rebuild — Phase 0 discovery

Status: discovery only. No schema, code or data has been changed. Phase 1 (schema + API) waits for a go-ahead.

Baseline before any change (run in this task, `backend/`): `npm ci`, `npx prisma generate`, `npm test` → 112 tests, 112 pass, 0 fail.
Frontend: `npm ci && npm run build` (tsc + vite) result recorded in the reply.

---

## 1. What exists today

### Backend

| Piece | Where | Notes |
| --- | --- | --- |
| `Budget`, `BudgetItem`, `BudgetAlertLog` | `backend/prisma/schema.prisma:144-203` | `Budget` = name + period (`WEEKLY/MONTHLY/QUARTERLY/YEARLY/CUSTOM`) + `startDate` + `type` (`FIXED/PERCENT_INCOME/ZERO_BASED/ENVELOPE`) + rollover flag/cap + soft delete. `BudgetItem` = optional `accountId`, optional `tag`, `amountPaise`, `percent`, `parentId` tree, `alertAt[]`. |
| REST routes | `backend/src/routes/budgets.ts` (391 lines) | Mounted at `/api/budgets` (`backend/src/index.ts:193`). CRUD, `PUT` bulk items, `/summary`, `/safe-to-spend`, `/alerts`, `/templates`. Zod `parseBody`, `assertAccountsOwned`. |
| Domain logic | `backend/src/services/budgets.ts` (668 lines) | `spendInWindow` (EXPENSE-account splits only, `COMPLETED`, not deleted, UTC day window; tag filter falls back to all EXPENSE splits), `incomeInWindow`, `upcomingByAccount` (PENDING `RecurringOccurrence` in the rest of the window), rollover, `paceFor`, `safeToSpend`, `monthlySummary`, `evaluateBudgetAlerts` + notifications. |
| Alert job | `backend/src/jobs/budget-alerts.ts` (39), `backend/src/jobs/index.ts` | Per-user job over the queue. |
| MCP tool | `backend/src/mcp/server.ts:6,392` | `budget_status` returns each budget with limit/spend/remaining/pace. |
| Insights | `backend/src/services/insights.ts:45-141` | Reads `prisma.budget.findMany` + `items` for "over budget" cards and `tab: 'budgets'` actions. |
| Tests | `backend/tests/budgets.test.ts` | Part of the 112 passing. Covers the current API surface. |

### Web client

- `frontend/src/components/BudgetsTab.tsx` — 1373 lines: safe-to-spend hero, month stat band, budget card grid, editor dialog, templates dialog, alert history, and the whole **Goals** section.
- `frontend/src/hooks/useBudgets.ts` — 301 lines: budgets, summary, safe-to-spend, alerts, templates, goals CRUD; invalidates `['budgets']` and `['goals']`.
- `frontend/src/components/overview/BudgetPulseCard.tsx` — 110 lines, month total on Overview; `OverviewTab.tsx:473` renders it, `:426` an empty-state link.
- Wiring: `Dashboard.tsx:54` lazy import, `ProfileTab.tsx:269` notification preference `budgets`, `lib/shortcuts.ts:10` key `b`, `lib/page-help.ts` page key `budgets`, `PageHelpButton pageKey="budgets"` at `BudgetsTab.tsx:1040`.

### Mobile (must be considered before old endpoints are removed)

`mobile/src/hooks/useBudgets.ts` calls **the same** `/api/budgets`, `/summary`, `/safe-to-spend`, `/alerts`, `/templates`; the screens are `mobile/app/(tabs)/plan.tsx`, `mobile/app/budget/[id].tsx`, `mobile/app/(tabs)/index.tsx`, plus a local first store `mobile/src/services/local/budgets.ts`.

### Data model reality (the brief's vocabulary does not exist here)

- The ledger is double-entry on **`Account`** (`EXPENSE`, `ASSET`, `LIABILITY`, `INCOME`, `EQUITY`, `subType` free text such as "Credit Card") with **`TransactionSplit`** rows. There is no per-split tag: `tags` is `String[]` on **`Transaction`** (`schema.prisma:296`).
- `Category` (`schema.prisma:384`) is a flat per-user name list (`userId, type, name`) used to suggest account names. Transactions never reference it.
- Consequence: the brief's `categoryId` maps to **`Account.id` where `type = 'EXPENSE'`**. Hierarchy ("parent includes its children") cannot come from accounts (no `parentId` on `Account`); it has to be the line tree, as `BudgetItem.parentId` does today.
- Money is paise as `BigInt` everywhere; JSON carries strings. Never `Number` for sums.
- `User.timezone` exists (`schema.prisma:21`, default `Asia/Kolkata`) and `backend/src/lib/dates.ts` has `zonedDayStart` / `todayInZone`. The current budget service ignores it and uses UTC day/month boundaries — a real bug this rebuild must not carry forward.

---

## 2. What will be deleted

Replaced outright, not extended:

**Backend**
- `models Budget, BudgetItem, BudgetAlertLog` from `schema.prisma` (after backfill, see §4).
- `backend/src/routes/budgets.ts` and its mount at `backend/src/index.ts:193`.
- `backend/src/services/budgets.ts` — `computeBudgetStatus`, `budgetOverview`, `safeToSpend`, `monthlySummary`, `evaluateBudgetAlerts`, `upcomingByAccount`, `paceFor`.
- `backend/src/jobs/budget-alerts.ts` and its registration in `backend/src/jobs/index.ts` / `lib/queue.ts`.
- `budget_status` MCP tool body rewritten against the new service; old budget block in `services/insights.ts:45-141` rewritten.
- `backend/tests/budgets.test.ts` — lines asserting the old contract (`period`, `items[].alertAt`, `/safe-to-spend`, `/templates`) are removed and rebuilt as `budget-plans.test.ts`.

**Web**
- `frontend/src/components/BudgetsTab.tsx` (whole file) and `hooks/useBudgets.ts` budget half.
- `frontend/src/components/overview/BudgetPulseCard.tsx` (replaced by a billing-block card).
- `template` presets (`50/30/20` etc.), the `paceFor` copy table, and the `safe-to-spend` hero — all superseded.
- Goals keep working but move out of the Budget tab into their own surface; `useGoals` is reused unchanged.

**Kept, deliberately**
- `Goal`, `GoalContribution`-equivalent logic, `safeToSpend` liquid/debt inputs are re-expressed inside the new overview block; the Goals UI is preserved.
- `/api/budgets/*` legacy endpoints stay as a **read-only shim over the new models** for one release, because the shipped Expo app calls them (§6, risk 1). Removal date is a decision for the user.

---

## 3. Reusable pieces (verified to exist)

- `frontend/src/components/system/ResizableDialog.tsx` — used by `AccountBalanceHistoryDialog.tsx`; the budgets editor, category editor and warning dialogs build on it.
- `InfoButton` / `InsightView` **do not exist** under those names. The equivalents are `PageHelpButton` + `system/PageGuide.tsx` (`PAGE_HELP.budgets`) and `overview/InsightSheet.tsx` with `overview/primitives.tsx` (`SkeletonBlock`, `SectionHeading`, `ErrorState`, `Stat`). New info affordances reuse those instead of adding analogues.
- `components/system/Money.tsx` for figures, `IconBadge`, `ErrorBoundary`, `ui/dialog|popover|tabs|select|input|button|badge|tooltip`, `lib/page-help.ts`, `lib/shortcuts.ts`, `hooks/useMcp.ts` invalidation hook.
- Backend: `lib/validation.ts` (`parseBody`, `readLimiter`, `writeLimiter`, `badRequest`), `middleware/auth.ts`, `lib/events.ts` (`emitLedgerEvent`), `lib/queue.ts`, `services/notifications.ts` (`createNotification`), `lib/dates.ts` (`zonedDayStart`, `todayInZone`, `dayKey`), `services/recurring.ts` occurrence sweep + forecast, `services/ledger.ts` (`postTransaction` via its public function) for the weekly-income ledger write, `tests/harness.ts` (real HTTP against a real Postgres test DB).
- Seeds: `backend/prisma/seed-demo.mjs` exists but seeds **no budgets**; Budget demo data has to be added there for browser checks.

---

## 4. Proposed schema

```prisma
model BudgetPlan {
  id              String   @id @default(uuid())
  userId          String
  user            User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  name            String   @default("Monthly plan")
  period          String   @default("MONTHLY")    // WEEKLY | MONTHLY | YEARLY | CUSTOM
  mode            String   @default("PERCENT")    // PERCENT | FIXED | HYBRID
  rolloverDefault Boolean  @default(false)
  /// "2026-12" anchor month, first month the plan applies to
  anchorMonth     String
  customStart     DateTime?
  customEnd       DateTime?
  deletedAt       DateTime?
  version         Int      @default(1)            // optimistic concurrency for bulk saves
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  lines           BudgetLine[]
  weeks           BudgetWeek[]
  warnings        BudgetWarning[]
  @@unique([userId, name, deletedAt])
  @@index([userId, deletedAt])
}

model BudgetLine {
  id            String   @id @default(uuid())
  planId        String
  plan          BudgetPlan @relation(fields: [planId], references: [id], onDelete: Cascade)
  parentId      String?
  parent        BudgetLine?  @relation("LineTree", fields: [parentId], references: [id], onDelete: Cascade)
  children      BudgetLine[] @relation("LineTree")
  /// Account.id where type = EXPENSE (the "category")
  accountId     Int?
  account       Account? @relation(fields: [accountId], references: [id], onDelete: SetNull)
  label         String?                        // shown when accountId is null or overrides
  percent       Float?                         // share of monthly income
  targetPaise   BigInt   @default(0)
  rollover      Boolean  @default(false)
  rolloverCapPaise BigInt?
  order         Int      @default(0)
  notes         String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  warnings      BudgetWarning[]
  @@index([planId, parentId, order])
  @@index([accountId])
}

model BudgetWeek {                              // weekly income entries + Mon–Sun splits
  id        String   @id @default(uuid())
  planId    String
  plan      BudgetPlan @relation(fields: [planId], references: [id], onDelete: Cascade)
  monthKey  String                             // "2026-12"
  weekIndex Int                                // 1..6
  weekStart DateTime                           // zoned day start, Monday
  incomePaise BigInt @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([planId, monthKey, weekIndex])
  @@index([planId, monthKey])
}

model BudgetWarning {
  id        String   @id @default(uuid())
  planId    String
  plan      BudgetPlan @relation(fields: [planId], references: [id], onDelete: Cascade)
  lineId    String?
  line      BudgetLine? @relation(fields: [lineId], references: [id], onDelete: Cascade)
  monthKey  String
  /// SOFT | WATCH | HARD
  level     String
  acknowledgedAt DateTime?
  createdAt DateTime @default(now())
  @@unique([planId, lineId, monthKey, level])
  @@index([planId, monthKey])
}

model WebhookEndpoint {
  id          String   @id @default(uuid())
  userId      String
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  url         String
  secretHash  String                            // HMAC secret, plaintext shown once at create
  events      String[] @default(["budget.threshold"])
  enabled     Boolean  @default(true)
  lastStatus  Int?
  lastErrorAt DateTime?
  createdAt   DateTime @default(now())
  @@unique([userId, url])
  @@index([userId])
}
```

Rules the schema encodes:
- **Tree with rollup**: a parent's effective target is its own `targetPaise` (or the sum of children when it has children and no target); spend never double-counts a child that is also underneath a budgeted parent (`spendInWindow` already needs this fix today).
- **Percent mode**: line `percent` is the source of truth; `targetPaise = round(monthIncome × percent / 100)` computed per request, printed alongside. Bottom bar: `Σ percent ≤ 100`, warning text when `< 100` ("₹x / 12% unallocated"), save blocked above 100.
- **Rollover**: computed, never stored per month — `carryIn(month) = min(cap, max(0, target − spent)(month−1))`, walked backwards only for months where `rollover` was already on. A line added mid-plan has no carry before its first month.
- **Weekly**: `BudgetWeek` holds income entries; week boundaries are Mon–Sun in the user's timezone; spend per week is the same aggregation with that window.
- **Warnings**: derived at read time, stored only when acknowledged or pushed to a webhook (idempotent by the unique key), so thresholds 50/80/100 re-fire correctly in a new month.
- **Money/time**: all arithmetic in `BigInt` paise; every boundary via `zonedDayStart(date, user.timezone)` and month keys from `todayInZone`.

Migration (one `prisma migrate dev` migration, then a backfill script `backend/scripts/backfill-budget-plans.ts`):
1. Create the new tables.
2. For each `Budget`: create a `BudgetPlan` (`anchorMonth` = month of `startDate` in the user's zone; `period` mapped; `mode` = `PERCENT` for `PERCENT_INCOME`, else `FIXED`).
3. For each `BudgetItem`: create a `BudgetLine` keeping `parentId`, `accountId`, `percent`, `amountPaise → targetPaise`, `alertAt` dropped (fixed 50/80/100 now).
4. Items with `tag` and no `accountId` cannot be expressed (tags are transaction-level, not split-level): keep them as account-less lines flagged `notes = 'Migrated from tag "<tag>"'`, surfaced once in the UI for the user to reassign; never silently drop.
5. Copy `BudgetAlertLog` rows into `BudgetWarning` (`level` from threshold, `acknowledgedAt = createdAt` so old alerts do not re-fire).
6. Drop `Budget`, `BudgetItem`, `BudgetAlertLog` **in a later migration** once the shim and the UI read the new tables — keeps rollback possible.

---

## 5. API list

All under `/api/v1`, JWT auth, Zod validation, `readLimiter`/`writeLimiter`, errors `{ error, code }`, amounts as paise strings.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/budget-plans?month=YYYY-MM` | List plans with computed status for the month (limits, spent, remaining, pace, rollover carry, warnings). |
| POST | `/budget-plans` | Create plan (`name`, `period`, `mode`, `anchorMonth`, `customStart/End`, `rolloverDefault`). |
| GET | `/budget-plans/:id?month=` | One plan: lines tree, computed per-line numbers, unallocated, weeks. |
| PATCH | `/budget-plans/:id` | Rename, period/mode change, `version` guard. |
| DELETE | `/budget-plans/:id` | Soft delete; lines cascade. |
| PUT | `/budget-plans/:id/lines` | Bulk replace the tree (`version`, `lines[]` with temp ids for new nodes). Validates ownership, percent total, depth ≤ 3, no cycles. |
| POST | `/budget-plans/:id/lines` | Add one line (parent, account, percent/target, rollover). |
| PATCH | `/budget-plans/:id/lines/:lineId` | Edit target/percent/rollover/label/order. |
| DELETE | `/budget-plans/:id/lines/:lineId` | Delete a leaf; parent deletes its children. |
| GET | `/budget-plans/:id/weekly?month=` | Weeks with income entries, spend, remaining. |
| PUT | `/budget-plans/:id/weekly/:monthKey` | Upsert weekly income entries (array, max 6). |
| GET | `/budget-plans/:id/summary?month=` | Month income, plan totals, spend, savings, per-line alert levels for the Billing block. |
| POST | `/budget-plans/:id/warnings/:warningId/acknowledge` | Dismiss one warning. |
| GET | `/budget-plans/categories` | Expense accounts with this month's spend and whether budgeted (picker source, replaces `/budgets/templates`). |
| GET | `/billing/overview` | Single payload the Overview block and Budgets page both read: plan totals, per-line percent/target/spent/remaining/warnings, weeks, unallocated. |
| GET/POST | `/webhooks` | List / create endpoint; response includes the secret **once**. |
| PATCH/DELETE | `/webhooks/:id` | Enable/disable, retarget events, delete. |
| POST | `/webhooks/:id/test` | Signed test delivery, returns status and latency. |
| GET (legacy) | `/budgets`, `/budgets/summary`, `/budgets/safe-to-spend`, `/budgets/alerts` | Read-only shim over `BudgetPlan` for the shipped mobile build; marked `Deprecation` header; removed after mobile parity. |

Idempotency: `PUT lines` and weekly upserts take `version`; webhook deliveries carry `X-Fintrack-Event-Id` and `X-Fintrack-Signature` (HMAC-SHA256 of timestamp + body). Threshold pushes are deduped by `BudgetWarning` unique key, so a retry is harmless.

---

## 6. Risks

1. **Mobile breakage on endpoint removal** (high). The shipped Expo app reads `/api/budgets*`. Mitigation: shim (§2/§5), then port `mobile/app/(tabs)/plan.tsx` and `budget/[id].tsx` to the new endpoints in a follow-up; do not remove the shim before a mobile release ships.
2. **Category vs account mismatch** (high, affects schema correctness). If "category" is treated as `Category`, nothing in the ledger joins to it and spend is always ₹0. Mitigation: `BudgetLine.accountId → Account(EXPENSE)`, `Category` stays a naming list; the picker reads accounts.
3. **Tag semantics** (high). `tags` sit on the transaction, not the split, so tag-based budgets count mixed-category bills and transfers whose transaction carries the tag. The rebuild drops tag matching; migration keeps such lines visible rather than silently converting them.
4. **Timezone drift** (medium-high, already a bug). Current code uses UTC `startOfUtcDay` and UTC month windows while `User.timezone` defaults to `Asia/Kolkata`; "today" flips at 05:30 IST. Every boundary must use `zonedDayStart`/`todayInZone`; the month a transaction lands in changes near midnight — tests must pin a non-UTC zone.
5. **Double counting parent + child** (medium). If a parent has a target and children with their own accounts, naive summation counts a transaction twice. Mitigation: spend is aggregated per account globally, and each line's "own spend" excludes accounts already claimed by an ancestor; covered by an explicit test with a parent and two children.
6. **Rollover walk cost** (medium). Carry requires walking back months; without a bound it is O(months) per line per request. Mitigation: stop at the plan's `anchorMonth`, compute only for lines with `rollover`, cache per `(lineId, month)` for 60 s, invalidate on ledger events via `lib/events.ts`.
7. **Webhook delivery blocks the request** (medium). Mitigation: enqueue through `lib/queue.ts`, 3 retries with exponential backoff, 5 s timeout, store `lastStatus`, never wait in the alert job; validate URL is `https` and not a private/loopback address (SSRF).
8. **Percent mode with zero or lumpy income** (medium). `PERCENT_INCOME` today computes `round(income × percent)`; with income 0 every target is 0 and the page looks broken. Mitigation: fall back to last 3-month median income (labelled "estimated from median income"), never 0-by-default.
9. **Credit-card payments vs swipes** (low-medium). Counting only `EXPENSE` splits excludes card payments (liability debit) — correct — but a card swipe posts to `EXPENSE`, so spend appears when swiped, not when paid. This is the intended model; it must be stated in the page info, or users will report double counting.
10. **1373-line replacement + lost affordances** (medium). Goals, alert history, templates, shortcuts, page help and the Overview card are all in the file being deleted. Mitigation: move Goals unchanged, re-register `shortcuts.ts` `b`, `PAGE_HELP.budgets`, `ProfileTab` pref and `BudgetPulseCard`'s replacement in the same PR.
11. **Bulk save races** (medium). Two tabs editing the tree; `version` check returns `409 VERSION_CONFLICT` and the client refetches. No last-write-wins on money.
12. **Test coverage replaced, not extended** (medium). `budgets.test.ts` covers the contract being deleted. New suite must pin: percent totals, rollover maths, timezone month boundary, parent/child double count, warning dedupe, shim shape.
13. **Seed/demo data** (low). `seed-demo.mjs` seeds no budgets, so `/` shows the empty state; add a demo plan for browser checks (test data only, clearly in the seed script).

---

## 7. UX problems in the current Budget UX

1. **Three different "months" on one screen.** The hero is *safe-to-spend over 30 days*, the stat band is the *calendar month*, and each budget card runs on that budget's own `startDate` window. Numbers on the same page disagree, and a mid-month budget "resets" on an arbitrary day.
2. **Percentages collapse into rupees.** `PERCENT_INCOME` budgets store a percent but show only the computed limit, so a user cannot see the share of income or the 100% total while editing.
3. **Rollover is invisible.** The flag and cap exist in the model; the UI never shows the carried amount or where it came from. Users cannot tell whether last month's overspend reduced this month's limit.
4. **No weekly view.** "WEEKLY" is a separate budget type restarting on its own start date; there is no income-entry list and no Mon–Sun breakdown inside a monthly plan, so a monthly plan has no pacing signal.
5. **Alerts are a notification, not a plan object.** Warnings only exist as OS notifications plus a buried history dialog; nothing on the page says "Groceries is at 84% with 9 days left", and there is no acknowledge.
6. **Tag vs account matching is silent.** Two budgets can count the same bill (one by account, one by tag), a tagged transfer lands in a budget, and nothing in the UI explains what is counted. The summary hint "Completed entries only" is the only disclosure.
7. **Tree rollup is decorative.** Parent items exist but children's sums are not compared with the parent target; editing a child does not show what remains unallocated under that parent.
8. **Goals dilute the plan.** The Budgets tab is half goals; a plan-oriented page ("what can I put where, and who is over") has to share the screen with savings-progress cards, and neither gets a clear focus.

---

## 8. Proposed shape of the new surfaces

- **Brief:** for a salaried Indian user on a phone and a laptop; each screen has one job — *set the plan*, *see the month*, *adjust one line*; mood: calm, exact, forward-looking; direction: the existing OLED Void system (black canvas, Lexend headings, JetBrains Mono figures, `--primary` #1A8CF0) with a single monthly dial as the signature moment; memorable because of the *dial + weekly spine*, not a card grid.
- **Budgets page (desktop and phone):** a monthly dial at the top (spent/plan/remaining, percent of income, unallocated), a 3–6 week spine beside it with income entries, then a two-column category tree (percent/target · spent · remaining · warning), sticky footer with save-state and validation. Editing a line opens a `ResizableDialog`.
- **Overview billing block:** plan name, month total, one row per top-level line, warning chips, "open plan".
- **Weekly income:** inline add row (source + amount, max 6 per month), totals recomputed client-side from server numbers only.
- **States:** skeleton block sized like the dial + two rows; empty state explains percent mode and offers "start from last month's spending" (computed, not a fixed template); error banner with retry; `prefers-reduced-motion` disables the dial sweep.
- **Goals** move to their own entry point in the same nav group; no behaviour change.

---

## 9. Phase plan and verification

| Phase | Scope | Exit check |
| --- | --- | --- |
| 0 (this file) | Discovery, plan | Reviewed by user |
| 1 | Schema + migration + backfill + service + endpoints + tests | `npm test` green including new `budget-plans.test.ts`, `npm run build` green |
| 2 | Percent planner, bulk save with version, rollover | Above + timezone/rollover/double-count tests |
| 3 | Weekly spine, income entries | Above + weekly aggregation test |
| 4 | Warnings + acknowledge + webhooks + Overview block | Above + webhook retry/SSRF tests |
| 5 | UI rebuild, delete `BudgetsTab.tsx`, page help/shortcuts/Goals move, demo seed | Build, browser checks at 390/768/1280, dark only |

Decisions needing the user (defaults chosen for Phase 1 if not stated):
1. **Legacy endpoints**: keep the read-only shim for the shipped mobile app? Default: yes, remove after mobile parity.
2. **Tag-based budgets**: drop tag matching (default) or add a `splitTag` to `TransactionSplit` to keep it exact?
3. **Migration of tag-only lines**: keep as account-less "needs review" lines (default) or convert to the transaction's top EXPENSE account?
4. **Mobile parity**: in scope of this build (default: follow-up) — the plan otherwise leaves the app on old data.
5. **Webhook scope**: build now (default: yes, budget thresholds only) or later.
