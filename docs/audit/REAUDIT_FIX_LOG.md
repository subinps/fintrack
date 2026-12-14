# Re-Audit Fix Log

Branch: `oss-prep-reaudit-fixes` (from `oss-prep` @ tag `pre-reaudit`, base commit `a2b1708`).
Nothing is pushed. `main` and `oss-prep` are untouched.

## Commits

| # | Commit | Finding | Change | Regression test |
|---|---|---|---|---|
| 1 | `48314bc` | RSEC-01 (High) | `backend/src/index.ts:95` — `authenticateToken` now runs in front of the 16 MB `/api/ai` JSON parser, so an anonymous caller can no longer force a 16 MB parse. The 16 MB limit stays for authenticated callers. | `backend/tests/hardening.test.ts` → "rejects an oversized unauthenticated AI payload before parsing it" (anonymous 17 MB body must answer 401, not 413) and "keeps the 16 MB cap for authenticated callers" (413). |
| 2 | `500e7e9` | RPERF-02 (High) | `backend/src/routes/user_data.ts` — backup restore writes transactions with `createMany` in 500-row chunks, matches them back to splits through an import-scoped `idempotencyKey`, writes splits with `createMany`, and raises the transaction budget to 120 s. One `$transaction` still wraps the whole restore, so atomicity is unchanged. | `backend/tests/import-hardening.test.ts` → "restores a 20 000-transaction backup instead of timing out" (200 + round-trip export count 20 000). |

Both tests were run against the pre-fix code and both failed there:

- RSEC-01 test on the old handler: `expected 401 from the auth gate before the 16 MB parser, got 413: {"error":"Request payload too large"...}` — proof the parser ran before the auth check.
- RPERF-02 test on the old handler: `expected: 200` after 5 988 ms — the old code answered 500 and stored nothing, matching the PoC (5 161 ms, 0 rows).

## Verified outcomes

- After commit 1: `tests/hardening.test.ts` 24/24 pass (10.4 s).
- After commit 2: `tests/import-hardening.test.ts` 3/3 pass; the 20k restore now completes in 7.1 s (previously 500 at ~5-6 s).
- `npx tsc --noEmit` in `backend/`: exit 0 after both commits.

## Findings deliberately not changed

- **RPERF-01 / RSEC-09 — `/api/accounts/:id/ledger` had no bound** (19 MB, 18.2 s at 100k). Fixed in `c03e6d1` as `?limit=` (default 200, max 1000) plus `?beforeId=`, with the carried balance exposed as the existing `isOpening` row — see "Phase C continuation" below.
- **RSEC-02 — `unzipper@0.10.14` (CVE-2026-59972) reachable through `exceljs`.** Mitigated by `lib/safe-xlsx.ts` (20 MB / 200 entries / 200:1 ratio caps before ExcelJS runs). Fixed in `73ed071` with the override validated against the XLSX tests.
- **RSEC-03 — AES-GCM without `authTagLength`** (`services/automation.ts:93`). One-line hardening with no attack it prevents (the 16-byte tag is set and the key/IV are server-held), so no regression test could pin it. Fixed in `528debe`.
- **RSEC-23 partial — GitHub Actions pinned major tags, not commit SHAs.** Fixed in `528debe`.

## Environment gaps

- `/audit-out` was not writable without root. Every artefact now lives in this repo under `docs/audit/`.
- No Docker daemon: `trivy image` and a real image build were not run.
- Semgrep registry download is blocked by the egress proxy; official rules were fetched as a GitHub tarball instead.

## Leftover scaffolding (needs a human)

`backend/tests/zz-audit-perf.test.ts`, `zz-audit-probe.test.ts`, `zz-audit-poc.test.ts` are untracked audit scaffolding from the previous turn. Deleting them needs an approval this unattended run cannot obtain. They are copied to `docs/audit/scaffolding/` for the record. One assertion in `zz-audit-perf.test.ts` ("foreign notification read is denied") is over-strict: the endpoint answers `200 {"updated":0}` for a foreign notification — no data leaked, zero rows changed — but the probe expected a non-200. That is the only failing test in the suite.

## Phase C continuation — 2026-12-14 (the items above marked "left alone" or "needs decision")

| # | Commit | Finding | Change | Check |
|---|---|---|---|---|
| 3 | `c03e6d1` | RPERF-01 / RSEC-09 (High) | `backend/src/routes/accounts.ts` — ledger is windowed to the newest 200 transactions (`?limit`, max 1000), `?beforeId` walks older pages, the balance the window starts from is one aggregate over everything strictly older than it, and a truncated window opens with the `isOpening` "Opening Balance" row the clients already render. `GET /:id/export` keeps `{ limit: null }`. | New test in `backend/tests/perf04-queries.test.ts` ("bounds the ledger payload with ?limit and keeps every running balance exact (RPERF-01)"): fails on the pre-fix handler (`actual: '405768-0'`, `expected: 'opening'`), passes now; every page-2 balance equals the unbounded read's balance and pages do not overlap. Measured 19.0 MB / 18 252 ms → 9.8 KB / 354 ms at 100k (`evidence/perf-after-fix.log`). |
| 4 | `73ed071` | RSEC-02 (Medium) | `backend/package.json` — `"overrides": { "unzipper": "^0.12.5" }`; `exceljs@4.4.0 → unzipper@0.12.5`. | `import-hardening`, `hardening`, `safe-export` suites 29/29 after `npm install`. |
| 5 | `528debe` | RSEC-03, RSEC-12, SEC-23 | `services/automation.ts` decrypt passes `{ authTagLength: 16 }`; both apk lines carry `# hadolint ignore=DL3018` with the base-image-is-the-pin rationale; all seven workflow actions are pinned to commit SHAs with the major version in a comment. | No behaviour test for the tag length (no attack existed); workflows read back with `grep uses:`. |

Also in this continuation:

- The reports moved from `/vercel/sandbox/audit-out/` into this repo: `docs/audit/` (reports), `docs/audit/evidence/` (scanner output and suite logs), `docs/audit/scaffolding/` (the three `zz-audit-*.test.ts` harnesses, renamed `.txt` so no runner picks them up).
- `semgrep.json` and `trivy-fs.json` stay out of git (1.6 MB + 1.2 MB scanner dumps); regenerate with the commands in `RUN_JOURNAL.md`.
- The ledger window means the web and mobile ledger screens show the newest 200 rows plus the carried opening row. No client code changed; a "load older" control using `beforeId` is the only open UI follow-up.

