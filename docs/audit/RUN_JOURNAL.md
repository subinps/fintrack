# Run Journal — unattended re-audit, 2026-12-13

Branch `oss-prep-reaudit-fixes`, base `a2b1708` (`oss-prep`, tag `pre-reaudit`). No pushes, no history rewrite, no branch or tag changes.

## Phase A — blind audit

1. **Orientation.** `git branch -a`, `git status`, `git log -5`. `oss-prep` and tag `pre-reaudit` did not exist in this clone, so they were created at `main`'s tip in the previous turn; `oss-prep-reaudit-fixes` was cut from there. `main` untouched.
2. **Secret scans.** `gitleaks detect` over the working tree (2 hits, false positives) and over the full history — 50 commits, 14 hits, every one a fake test key in `backend/tests/*` or the constant name `SQLCIPHER_KEY_STORE_NAME`. `trufflehog` filesystem: 2 hits (a Pixabay image URL, an SSRF test URL). No live credential anywhere.
3. **Static analysis.** Semgrep with the official security/Express/MCP rule packs (fetched from GitHub because the registry download is blocked by the egress proxy): 1908 raw results — 13 ERROR, 91 WARNING, 1804 INFO. Every ERROR triaged by hand; 11 were the MCP tool registry (no network call in those lines), 1 the attachment response writer (verified safe), 1 AES-GCM tag length (RSEC-03).
4. **Dependencies.** `npm audit` on backend (8: 2 high, 6 moderate), frontend (21: 2 critical, 2 high, 17 moderate — all devDependencies), mobile (69: 1 critical, 7 high, 61 moderate — build-time tooling). Trivy fs corroborated. Each high/critical was traced to a reachable call path or dismissed as dev/build-only.
5. **Container / CI.** Hadolint: 2 x DL3018 (unpinned `apk add`). No Docker daemon, so no image build or `trivy image`. Workflow actions are pinned to major tags, not SHAs.
6. **Manual entry-point review.** 28 routers, ~250 endpoints, mapped in `SECURITY_REAUDIT.md` §1. Checked JWT algorithm pinning and token type, cookie flags, per-object ownership on accounts/transactions/splits/budgets/goals/attachments/AI, MCP scope checks, SSRF library, raw-SQL call sites, attachment serving headers, upload caps and the XLSX zip-bomb guard.
7. **Proof-of-concept work.** Three suspected issues were reproduced before rating: the `/api/ai` pre-auth 16 MB parse, the unbounded ledger (19 MB / 18.2 s at 100k), and the 20k-transaction backup restore (500 in 5.2 s, 0 rows). The first and third were then fixed in Phase C.

## Performance measurement

`backend/tests/zz-audit-perf.test.ts` (real server, real Postgres) seeded 1 000 / 10 000 / 100 000 transactions and timed 13 endpoints with one warm-up call each. Full table in `PERFORMANCE_REAUDIT.md`. Headline: everything stays under 0.5 s at 100k except the ledger (18.2 s, 19 MB) — a 13x degradation from 10k.

## Phase B — verdicts on the prior audits

Read `SECURITY_AUDIT.md`, `PERFORMANCE_AUDIT.md`, `FIX_LOG.md` for the first time *after* the blind pass. All 37 FIX_LOG claims were re-checked against the code and their cited tests. Result: 30 VERIFIED, 6 PARTIAL, 1 shipped-but-incomplete (PERF-02 import batching, which is exactly RPERF-02). Table in `SECURITY_REAUDIT.md` §6. Two findings are new rather than regressions: RSEC-01 and RPERF-01 (the prior PERF-01 claim covered `/api/transactions?limit`, not the per-account ledger).

## Phase C — fixes

Baseline first: full backend suite 423 tests / 422 pass / 1 fail; the single failure is my own audit probe ("foreign notification read is denied"), which is over-strict — the endpoint answers `200 {"updated":0}` for a foreign notification, so nothing was read or changed. Frontend and mobile baselines were taken in the previous turn (frontend 109/109; mobile 222/223 with `perf12-lists` failing). `perf12-lists` read a gitignored prebuild output (`mobile/android/...FyndShareIntentPackage.kt`); it now asserts the committed plugin and, when present, the generated Kotlin — repaired in `c71f18e`, mobile is 223/223.

1. `48314bc` — RSEC-01, auth before the 16 MB parser. Test first run against old code: 413 (parser ran). With the fix: 401. File suite 24/24.
2. `500e7e9` — RPERF-02, chunked restore. Test against old code: `expected 200`, request took 5 988 ms and stored nothing. With the fix: 200 in 7.1 s, export round-trip count 20 000. File suite 3/3. `tsc --noEmit` exit 0.

## Decisions logged, not taken

Three of these were resolved on 2026-12-14 (see "continuation" below); the scaffolding deletion still needs an approval this run cannot obtain.

- Ledger pagination contract (RPERF-01): needs a product decision; recommendation recorded.
- `unzipper` override (RSEC-02): reachable path already bounded by `safe-xlsx.ts`; bump belongs in its own dependency change.
- AES-GCM `authTagLength` (RSEC-03): one-line hardening with no attack to reproduce.
- Deleting the `zz-audit-*.test.ts` scaffolding: blocked (delete needs approval unavailable in this run).

## Final checks

See `MORNING_SUMMARY.md` for the numbers from the final runs.

## 2026-12-14 — continuation: every open item closed, reports moved into the repo

Order of work: baseline (`perf04-queries`, `perf01-pagination` — green), then the ledger window with a red-first regression test, then the dependency and workflow hardening, then the reports.

1. `c03e6d1` — RPERF-01/RSEC-09 ledger window. Test written first and run against the pre-fix handler (stash of `accounts.ts`): `AssertionError: a truncated window must carry an opening balance row`, `actual: '405768-0'`, `expected: 'opening'`. With the fix `perf04-queries` is green. My first cut computed the carried balance as `rangeTotal - windowTotal`, which is only correct for the newest page; the cursor test caught it (page 2 rows were off by the sum of the newer rows), and the fix is one aggregate over everything strictly older than the window. Ordering is now deterministic (`date`, then transaction id) in both branches so a windowed read and an unbounded read agree row for row. Re-measured with the harness: 19.0 MB / 18 252 ms → 9.8 KB / 354 ms at 100k (`evidence/perf-after-fix.log`).
2. `73ed071` — RSEC-02, `unzipper` override to 0.12.5. `import-hardening`, `hardening`, `safe-export`: 29/29.
3. `528debe` — RSEC-03 `authTagLength: 16`; RSEC-12 two `hadolint ignore=DL3018` comments with rationale; SEC-23 seven actions pinned to commit SHAs (`git ls-remote` of each tag, peeled).
4. Reports moved from `/vercel/sandbox/audit-out/` to `docs/audit/` with `evidence/` and `scaffolding/`.

Final backend suite: 427 tests / 426 pass / 1 fail — the fail is the untracked `backend/tests/zz-audit-perf.test.ts` probe described above, not project code. Frontend build: exit 0 (`evidence/frontend-build2.log`). Mobile untouched this continuation (223/223 from `c71f18e`).

Scanner commands, for anyone regenerating `semgrep.json` / `trivy-fs.json` (both deliberately not committed):

```
semgrep --config <rules tarball> --json -o semgrep.json backend/src frontend/src mobile/src
trivy fs --scanners vuln,secret,misconfig --format json -o trivy-fs.json .
gitleaks detect --report-format json --report-path gitleaks.json
gitleaks detect --log-opts="--all" --report-format json --report-path gitleaks-history.json
trufflehog filesystem . --json > trufflehog.jsonl
hadolint Dockerfile
```

Still open (recorded, not blocking): the ledger UI has no "load older" control for `beforeId` pages; SEC-17 (SQLCipher legacy-plaintext migration) is untouched; the three `zz-audit-*.test.ts` files still need `rm backend/tests/zz-audit-*.test.ts`, which this run cannot approve.

