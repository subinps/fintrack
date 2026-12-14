# Morning Summary — re-audit + fixes (2026-12-13 → 2026-12-14)

Repo `fynd.money`. Work branch `oss-prep-reaudit-fixes` off `oss-prep` (tag `pre-reaudit`, base `a2b1708`). Nothing pushed; `main`, `oss-prep` and the tag are untouched. The reports live in this repo now, under `docs/audit/`.

## What is now working

Five commits, each pinned by a check that fails without it:

1. **RSEC-01 (High) — unauthenticated 16 MB JSON parse on `/api/ai`** (`48314bc`).
   The 16 MB body parser was mounted before the rate limiter and before the router's token check, so anyone could make the server serialise 16 MB of JSON per request. Auth now runs first; the 16 MB limit is unchanged for authenticated callers.
2. **RPERF-02 / RSEC-10 (High) — backup restore lost all data at scale** (`500e7e9`).
   A 20 000-transaction backup returned 500 after ~5.2 s and stored 0 rows (Prisma's 5 s interactive-transaction timeout against a per-row create loop). The importer now writes in 500-row chunks with `createMany`, maps splits back through an import-scoped idempotency key, and holds one transaction with a 120 s budget. The same backup now restores in 7.1 s with all 20 000 transactions and 40 000 splits.
3. **RPERF-01 / RSEC-09 (High) — the account ledger was unbounded** (`c03e6d1`).
   `GET /api/accounts/:id/ledger` ignored `limit`: 19.0 MB and 18 252 ms at 100k transactions for a client that asked for 50 rows. It now returns the newest 200 transactions by default (`?limit`, capped at 1 000), `?beforeId` walks older pages, and a truncated response opens with the `isOpening` "Opening Balance" row the web and mobile clients already render. The balance the window starts from is one aggregate over everything strictly older than it, so every row keeps the running balance it has in an unbounded read; `GET /:id/export` stays unbounded on purpose. After: **9.8 KB / 354 ms at 100k**.
4. **RSEC-02 (Medium) — `unzipper@0.10.14` (CVE-2026-59972) under `exceljs`** (`73ed071`). Now `unzipper@0.12.5` via an npm override; the XLSX read/write suites are green.
5. **`perf12-lists` test repair** (`c71f18e`). It read a gitignored prebuild file and failed with ENOENT in every clean checkout; it now asserts the committed share-intent plugin and, when present, the generated Kotlin.

Plus the hardening batch `528debe`: AES-GCM decrypt pinned to `{ authTagLength: 16 }` (RSEC-03), both `apk add` lines carry a documented `hadolint ignore=DL3018` (RSEC-12), and all seven GitHub Actions are pinned to commit SHAs (SEC-23).

## How it was checked

| Check | Result |
|---|---|
| Backend suite (current code, this continuation) | **427 tests, 426 pass, 1 fail** — the fail is the untracked audit probe `backend/tests/zz-audit-perf.test.ts` ("foreign notification read is denied": the endpoint answers `200 {"updated":0}`, no data read or changed). Excluding it the project suite is **424/424**. |
| Backend suite (first Phase C run, project tests only) | 392 / 392 pass (`evidence/final-backend.log`) |
| RPERF-01 regression test on the **old** handler | fails: `AssertionError: a truncated window must carry an opening balance row`, `actual: '405768-0'`, `expected: 'opening'` |
| RPERF-01 regression test on the new handler | passes; `beforeId` pages do not overlap and every page-2 balance equals the unbounded read's |
| RSEC-01 regression test on the **old** code | fails: `expected 401 … got 413 {"error":"Request payload too large"}` |
| RPERF-02 regression test on the **old** code | fails: expected 200, request took 5 988 ms and stored nothing |
| Ledger bench, before → after (`?limit=50`) | 19.0 MB / 18 252 ms → 9.8 KB / 354 ms at 100k (`evidence/perf-bench.log`, `evidence/perf-after-fix.log`) |
| Backend typecheck `npx tsc --noEmit` | exit 0 |
| Frontend tests / production build | 109 / 109 pass; build exit 0, `✓ built in 25.93s` |
| Mobile jest | 223 / 223 pass (after `c71f18e`) |
| XLSX suites after the override | `import-hardening`, `hardening`, `safe-export`: 29 / 29 |
| Scanners | gitleaks (tree + full history), trufflehog, semgrep (official packs), trivy fs, hadolint, `npm audit` x3, license scan — no live secret, no reachable critical left open |

## Reports

- `SECURITY_REAUDIT.md` — attack surface (28 routers, ~250 endpoints), scanner table, 12 findings with evidence and severity, STRIDE table, decisions, per-fix status.
- `PERFORMANCE_REAUDIT.md` — 13 endpoints measured at 1k / 10k / 100k transactions, before and after the ledger window, 7 findings.
- `REAUDIT_FIX_LOG.md` — every commit, the pre-fix failure output, and what was deliberately left alone.
- `RUN_JOURNAL.md` — chronological record, including the scanner commands.
- `evidence/` — `perf-bench.log`, `perf-after-fix.log`, `poc-results.txt`, `gitleaks.json`, `gitleaks-history.json`, `trufflehog.jsonl`, baseline and final suite logs.
- `scaffolding/` — the three `zz-audit-*.test.ts` harnesses as `.txt` (regenerate by copying back into `backend/tests/`).
- Not committed for size: `semgrep.json` (1.6 MB), `trivy-fs.json` (1.2 MB) — commands in `RUN_JOURNAL.md`.

## Phase B verdict on the prior audits

All 37 `FIX_LOG` claims re-checked against the code and their cited tests at audit time: **30 VERIFIED, 6 PARTIAL, 1 shipped-but-incomplete**. Every actionable partial is now resolved (SEC-23, PERF-02, PERF-04 and the rest of Phase C). Still as recorded: SEC-17 (SQLCipher legacy-plaintext migration) and the unmeasurable PERF-06/07/08/10. Table in `SECURITY_REAUDIT.md` §6.

## Open, not blocking

1. **Ledger UI has no "load older" control.** The data contract supports `beforeId`; the web and mobile screens show the newest 200 rows plus the carried opening row. Adding the control is a UI change, not a data gap.
2. **Three untracked scaffolding files** — `backend/tests/zz-audit-perf.test.ts`, `zz-audit-probe.test.ts`, `zz-audit-poc.test.ts`. This run cannot approve their deletion; run `rm backend/tests/zz-audit-*.test.ts` and the suite is 424/424. Copies are in `docs/audit/scaffolding/`.
3. **SEC-17** — legacy SQLCipher plaintext migration, unchanged from the prior audit.

## Environment gaps

- No Docker daemon: `trivy image`, image build and image size were not run; the Dockerfile change is comments only.
- Semgrep rule registry download is blocked by the egress proxy (rules were fetched from GitHub instead).
- No concurrency sweep in the performance numbers (single-user data set, scaling only).
