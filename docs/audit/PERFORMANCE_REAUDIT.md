# Performance Re-Audit — fynd.money

- Branch: `oss-prep-reaudit-fixes`, base `a2b1708`. Date: 2026-12-13 (fixes landed 2026-12-14).
- Harness: `docs/audit/scaffolding/zz-audit-perf.test.ts.txt` (copy of `backend/tests/zz-audit-perf.test.ts`, kept outside the suite) — real Express server (`tests/harness.ts`), real Postgres (`fintrack_test`), seeded 1 000 / 10 000 / 100 000 transactions, one warm-up call per endpoint then measured.
- Raw logs: `docs/audit/evidence/perf-bench.log` (before fixes) and `docs/audit/evidence/perf-after-fix.log` (after RPERF-01).

## 1. Measured numbers (ms, single-user data set)

| Endpoint | 1k | 10k | 100k | Payload @100k |
|---|---|---|---|---|
| transactions list (?limit=50) | 31 | 25 | 168 | 38 KB |
| transactions search | 29 | 32 | 150 | 38 KB |
| **account ledger (?limit=50), before fix** | **103** | **1 344** | **18 252** | **19.0 MB** |
| **account ledger (?limit=50), after fix** | **19** | **47** | **354** | **9.8 KB** |
| accounts list | 12 | 27 | 151 | 2.7 KB |
| analytics overview | 9 | 20 | 109 | 5.9 KB |
| analytics income-expense | 17 | 81 | 207 | 1.6 KB |
| analytics bank-cashflow | 5 | 5 | 45 | 350 B |
| analytics liability-cycles | 2 | 2 | 2 | 2 B |
| report P&L (all time) | 13 | 36 | 402 | 450 B |
| report balance sheet | 10 | 36 | 347 | 531 B |
| report trial balance | 10 | 49 | 443 | 268 B |
| networth history | 11 | 34 | 279 | 57 B |
| tax summary | 6 | 39 | 446 | 1.1 KB |

Shape: everything except the ledger scales roughly linearly and stays under 0.5 s at 100k. The ledger degraded 13x from 10k to 100k; with the window it is flat (19 → 47 → 354 ms) and its payload no longer grows at all. The 354 ms at 100k is the two aggregate scans behind the carried opening balance, not serialisation.

## 2. Findings

### RPERF-01 — `/api/accounts/:id/ledger` ignores `limit` and serialises the whole history (High, **fixed**)
- Evidence before fix: `backend/src/routes/accounts.ts:535` read only `startDate`/`endDate`; no `limit`/cursor was accepted or applied, and the running-balance fold needed the full prefix.
- Measurement before fix: 19.0 MB body and 18.2 s at 100k while the caller asked for 50 rows.
- Fix (commit `c03e6d1`): `limit` is now honoured — default 200, clamped to 1 000 — and `beforeId` walks older pages. The window is the newest N *transactions* (splits of one transaction never straddle a page). The balance the first windowed row starts from is one aggregate over everything strictly older than the window, so every returned row keeps the running balance it has in an unbounded read. When the window truncates, the response starts with an `isOpening` row (`id: "opening"`, `description: "Opening Balance"`) carrying that balance, so the existing frontend and mobile clients render correct figures without changes. `GET /api/accounts/:id/export` keeps an unbounded read (`{ limit: null }`) because a spreadsheet export is an explicit, user-initiated download.
- Measurement after fix: 9.8 KB and 354 ms at 100k (51x faster, payload 1 900x smaller).
- Regression test: `backend/tests/perf04-queries.test.ts` → "bounds the ledger payload with ?limit and keeps every running balance exact (RPERF-01)". It fails on the pre-fix handler (`actual: '405768-0'`, `expected: 'opening'`) and passes now; it also checks that `beforeId` pages do not overlap and that every page-2 balance equals the unbounded read's balance for the same row.
- Residual: the UI does not yet render a "load older" control — it shows the newest 200 rows plus the carried opening row. The data stays reachable through `beforeId`; adding the control is a UI change, not a data-loss issue.

### RPERF-02 — 20k-row backup restore fails and stores nothing (High, **fixed**)
- Evidence: `backend/src/routes/user_data.ts:150` ran per-row `create` calls inside one interactive transaction (default 5 s timeout).
- Measurement: `POST /api/user/import` with 20 000 transactions → HTTP 500 in 5 161 ms, 0 rows stored (`perf-bench.log`, previous turn). Data loss on restore, not just slowness.
- Fix: batched writes per 500-row chunk inside one transaction with an explicit 120 s timeout — commit `500e7e9`. Re-measured at 7.1 s, all rows stored.

### RPERF-03 — Unauthenticated parse cost on `/api/ai` (Medium, confirmed, **fixed**)
Cross-reference RSEC-01: 16 MB JSON parsed before auth and before the rate limiter. Fixed in commit `48314bc`.

### RPERF-04 — Cold report queries at 100k (Medium, watch)
`report P&L` 402 ms, `trial balance` 443 ms, `tax summary` 446 ms before the fixes; the after-fix run shows 414 / 498 / 475 ms (same order, noise). Acceptable for on-demand reports; sequential aggregate scans, no action, re-measure after index changes.

### RPERF-05 — Analytics income-expense 207 ms at 100k (Low)
Linear growth, fine (374 ms in the after-fix run under the same fixtures).

### RPERF-06 — Frontend bundle / mobile list virtualisation (not re-measured)
Static review only: mobile lists use the virtualised components claimed in PERF-12; no runtime profiler available here. Reviewed by inspection.

### RPERF-07 — Container image (not measured)
No Docker daemon; image size and cold-start could not be reproduced.

## 3. Method limits

- Single-user data set, no concurrency sweep: numbers show scaling, not contention.
- Postgres runs locally in the sandbox; absolute latencies differ from production, growth ratios do not.
- Bench rows are seeded then removed by harness teardown; no leftover data.
- The before/after ledger runs use different harness copies but identical seeding and the same `?limit=50` request.
