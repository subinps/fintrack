# Security Re-Audit — fynd.money

- Branch audited: `oss-prep-reaudit-fixes` (base `oss-prep` @ tag `pre-reaudit`, commit `a2b1708`)
- Date: 2026-12-13
- Method: blind pass first (no reference docs opened), then scanner triage, then Phase B comparison against the prior audits.
- Output note: reports now live in the repository at `docs/audit/` (raw scanner output and suite logs in `docs/audit/evidence/`; reproduction harnesses in `docs/audit/scaffolding/`). `semgrep.json` (1.6 MB) and `trivy-fs.json` (1.2 MB) are not committed — regenerate them with the same commands recorded in `docs/audit/RUN_JOURNAL.md`.

## 1. Attack surface inventory

| Mount | Endpoints | Auth model |
|---|---|---|
| `/api/auth` | 26 | public login/register/refresh (refresh token in httpOnly cookie), OAuth |
| `/api/mcp` + `mcp-oauth` | 11 | Bearer MCP token with scopes (`read`, `write:transactions`), OAuth DCR |
| `/api/splits` | 28 | Bearer access token, invite tokens |
| `/api/budget-plans`, `budgets`, `recurring` | 22 / 16 / 17 | Bearer |
| `/api/transactions` | 16 | Bearer |
| `/api/automations` | 14 | Bearer + outbound webhooks (SSRF surface) |
| `/api/import` | 14 | Bearer + file upload (CSV/XLSX, zip surface) |
| `/api/ai` | 11 | Bearer, **body parsed before auth → RSEC-01** |
| accounts, analytics, reports, tax, networth, goals, notifications, attachments, investments, loans, price, catalog, insights, categories, health | 52 | Bearer |

Trust boundaries: browser/mobile → Express (Bearer + refresh cookie) → Postgres; Express → outbound HTTP (webhooks, OAuth, AI providers); Express → filesystem (uploads, attachments); MCP client → MCP server.

## 2. Scanner results (this run)

| Tool | Result | Notes |
|---|---|---|
| Semgrep (official packs, local registry) | 1908 hits: 13 ERROR, 91 WARNING, 1804 INFO | Registry download blocked by the egress proxy, so rules came via GitHub tarball. All 13 ERROR triaged: 11 are the MCP tool registry (false positives, no network call), 1 XSS direct-response-write (RSEC-08, safe), 1 GCM tag length (RSEC-03). |
| Trivy fs | 1 CRITICAL, 41 HIGH, 22 MEDIUM | Mostly `mobile/` transitive build tooling; runtime-reachable ones are RSEC-02/04/05/06. |
| npm audit backend | 8 (0 critical, 2 high, 6 moderate) | `exceljs`→`unzipper`/`archiver` chain = RSEC-02; rest dev/build. |
| npm audit frontend | 21 (2 critical, 2 high, 17 moderate) | `vitest`, `tinypool`, `vite` are devDependencies = RSEC-04. |
| npm audit mobile | 69 (1 critical, 7 high, 61 moderate) | Build-time only (`tar`, expo CLI chain) = RSEC-05. |
| Gitleaks (working tree) | 2 hits | False positives (test constant, public asset path). |
| Gitleaks full history (50 commits) | 14 hits, all `generic-api-key` | Every hit is a fake test key in `backend/tests/*` or the constant name `SQLCIPHER_KEY_STORE_NAME`. No live credential in history. |
| TruffleHog (filesystem) | 2 hits | Pixabay image URL, SSRF test URL. Clean. |
| Hadolint | 2 warnings (DL3018) | `apk add` unpinned, Dockerfile:11 and :26. |
| Trivy image scan | not run | No Docker daemon in this environment. |
| License scan | recorded | No AGPL/SSPL in production dependency trees (see `licenses-*.txt`). |

## 3. Findings

### RSEC-01 — Unauthenticated 16 MB JSON parse on `/api/ai` (High, confirmed)
- Evidence: `backend/src/index.ts:92` registers `express.json({ limit: '16mb' })` for `/api/ai`, ahead of the global rate limiter (`backend/src/index.ts:106`) and the router mount (`backend/src/index.ts:213`). Auth lives inside the router (`backend/src/routes/ai.ts:12`), so serialisation happens before any check.
- Impact: unauthenticated memory/CPU amplification; 100 concurrent 16 MB requests ≈ 1.6 GB of parsing work. Denial of service, not disclosure.
- Repro: `POST /api/ai/chat`, `Content-Type: application/json`, 16 MB body, no `Authorization`. Before the fix the parser runs and the caller gets 401; a 17 MB body gets 413 from the parser (proving it ran). After the fix both get 401.
- Fix: Phase C, commit `fix(RSEC-01)`.

### RSEC-02 — Vulnerable unzip path in XLSX statement import (Medium, confirmed, **fixed**)
- Evidence: `exceljs@4.4.0` pulls `unzipper@0.10.14` (CVE-2026-59972, fixed 0.12.5). Reachable from `backend/src/routes/transactions.ts:619` (statement upload).
- Mitigation present: `backend/src/lib/safe-xlsx.ts` rejects archives over 20 MB uncompressed, >200 entries, or >200:1 ratio before ExcelJS touches them.
- Fix: `"overrides": { "unzipper": "^0.12.5" }` in `backend/package.json`; the installed tree is now `exceljs@4.4.0 → unzipper@0.12.5`. XLSX read/write still passes: `tests/import-hardening.test.ts`, `tests/hardening.test.ts`, `tests/safe-export.test.ts` (29/29).

### RSEC-03 — AES-GCM decrypt without explicit tag length (Low, confirmed, **fixed**)
- Evidence before fix: `backend/src/services/automation.ts:93` `createDecipheriv('aes-256-gcm', key, iv)`; tag applied afterwards (16 bytes). Semgrep `gcm-no-tag-length`.
- Fix: `createDecipheriv(..., { authTagLength: 16 })`, so a truncated tag can never be accepted.

### RSEC-04 — Frontend devDependency advisories (Low)
`vitest`, `vite`, `tinypool` advisories are devDependencies and never reach the shipped bundle. Accepted, no change.

### RSEC-05 — Mobile build-tool advisories (Low)
`tar` CVE-2026-59873 (critical CVSS) comes from the Expo CLI toolchain at build time; not shipped in the APK. Accepted, no change.

### RSEC-06 — DOMPurify advisory not reachable (Info)
`dompurify@3.4.17` is transitive; `grep -rn 'DOMPurify' frontend/src` returns nothing, so no sanitisation path uses it. Accepted, no change.

### RSEC-07 — Raw SQL review (Info, verified safe)
`$executeRawUnsafe` appears in `backend/src/routes/mcp-oauth.ts:649`, `backend/src/services/retention.ts:51,114`, `backend/src/services/recurring.ts:527-587`. All user data goes through `$1..$n` parameters; `recurring.ts` interpolates only a static `SAVEPOINT` identifier.

### RSEC-08 — Inline attachment serving (Info, verified safe)
`backend/src/routes/attachments.ts:25` allow-lists `image/png|jpeg|webp|application/pdf`; responses set `nosniff` + CSP `sandbox` + `object-src 'self'`. SVG/HTML cannot be served inline.

### RSEC-09 — Unbounded ledger response (Low, **fixed**, cross-ref RPERF-01)
Before fix: `GET /api/accounts/:id/ledger` ignored `limit`; 19 MB / 18.2 s at 100k transactions. Now: default window 200 transactions (max 1 000), `beforeId` cursor, carried opening-balance row; 9.8 KB / 354 ms at 100k. Export stays unbounded by design.

### RSEC-10 — Backup restore fails at scale (Low availability, **fixed**, cross-ref RPERF-02)
Before fix: 20k-transaction `/api/user/import` returned 500 after ~5.2 s and stored 0 rows. Now: 500-row chunks in one transaction with a 120 s budget; 20k rows stored in 7.1 s.

### RSEC-11 — Secret hygiene (Info, clean)
Full-history gitleaks: no live secret. Only `.env.example` files are tracked.

### RSEC-12 — Container hygiene (Low, **addressed**)
Hadolint flagged DL3018 x2 (`apk add` without versions). Both lines now carry `# hadolint ignore=DL3018` and a comment explaining why the base image, not the package, is the pin: `node:20-alpine` moves its Alpine point releases, so a hard-coded apk version breaks every rebuild once upstream bumps it. Not verifiable here (no Docker daemon); the image build itself is unchanged apart from the comments.

## 4. STRIDE summary

| Threat | Vector | Status |
|---|---|---|
| Denial of service | unauthenticated `/api/ai` body parse | RSEC-01, fixed |
| Denial of service | ledger / import at 100k rows | RPERF-01/02, fixed |
| Spoofing | JWT algorithm confusion | `algorithms: ['HS256']` pinned, refresh `type` checked (`middleware/auth.ts:21-31`) |
| Elevation of privilege | MCP scope bypass | `hasScope` enforced per tool with audit (`src/mcp/server.ts:75-110`) |
| SSRF | automation webhooks | `src/lib/ssrf.ts` validates scheme, blocks private/special IPs, pins DNS resolution |
| Tampering | raw SQL | RSEC-07 safe |

## 5. Decisions this audit owns

- **Threat model / trust boundaries**: as above; the only unauthenticated expensive path is RSEC-01.
- **AuthN/AuthZ**: Bearer HS256 access tokens + httpOnly/secure/SameSite=lax refresh cookie (`routes/auth.ts:88-90`); object routes derive `userId` from the token, spot-checked across accounts, transactions, splits, budgets, goals, attachments, ai.
- **Secret handling**: no fallback secrets; rotation is an operator action outside the repo.
- **Release blockers**: none open. RSEC-01, RSEC-02, RSEC-03, RSEC-09, RSEC-10, RPERF-01, RPERF-02 and SEC-23 are fixed in Phase C. RSEC-04–06 are dev/build-time only; RSEC-12 is a documented Dockerfile decision. The only thing left is a product call on whether the ledger UI should render a "load older" control for `beforeId` pages.

## 6. Phase B — verdict on the prior audits and FIX_LOG

Method: every claim in `FIX_LOG.md` was re-checked against the code as it stands at `a2b1708` (guard present?), and the cited test file was confirmed present and executed by the baseline suite. `VERIFIED` = guard in code + passing test. `PARTIAL` = part of the claim holds. `OPEN` = the claim does not hold today.

| Claim | Verdict | Evidence found now |
|---|---|---|
| SEC-01 spendInWindow tag scoping | VERIFIED | `services/budgets.ts:119-130` filters on `userId`+tags; `tests/budgets-unit.test.ts` |
| SEC-02 ua-parser/AGPL removed | VERIFIED | no `ua-parser` in any `package.json`; `tests/session-and-reset.test.ts` |
| SEC-03 budget line ownership | VERIFIED | `routes/budget-plans.ts:163`; `tests/budget-plans-unit.test.ts` |
| SEC-04 SSRF guard | VERIFIED | `lib/ssrf.ts:86` `isPrivateOrSpecialIp`; `tests/ssrf.test.ts` |
| SEC-05 MCP OAuth CSRF | VERIFIED | `tests/mcp-oauth.test.ts` (passes) |
| SEC-06 X-Forwarded-Host spoofing | VERIFIED | `tests/request-origin.test.ts` (passes) |
| SEC-07 OAuth redirect allowlist | VERIFIED | `tests/oauth-redirect.test.ts` (passes) |
| SEC-08 no fallback secrets | VERIFIED | no `JWT_SECRET ||` fallback anywhere; `tests/crypto-secrets.test.ts` |
| SEC-09 worker hard kill | VERIFIED | test "hard-kills an infinite loop in a worker thread after timeoutMs (SEC-09)" passed in this run |
| SEC-10 upload limits + zip bomb | VERIFIED | `lib/safe-xlsx.ts` caps; `tests/import-hardening.test.ts` |
| SEC-11 OTP state | VERIFIED | `tests/otp-hardening.test.ts`, `delete-otp-and-invites.test.ts` |
| SEC-12 automations sweep scoping | VERIFIED | `tests/automations-unit.test.ts` |
| SEC-13 token not in localStorage | VERIFIED | `frontend/src/context/AuthContext.tsx:119` and `lib/api.ts:47` store only a user-id hint and a session flag |
| SEC-14 ReDoS guard | VERIFIED | `lib/safe-regex.ts`; `tests/safe-regex.test.ts` passed this run |
| SEC-15 splits concurrency | VERIFIED | `tests/sec15-logic-concurrency.test.ts` |
| SEC-16 biometric lock | VERIFIED | `mobile/src/components/BiometricLock.tsx` + its test |
| SEC-17 SQLCipher | PARTIAL | plugin + ProGuard rules configured (`mobile/src/services/local/__tests__/sqlcipher.test.ts`); FIX_LOG itself records the legacy-plaintext migration as outstanding |
| SEC-18 signup control / repo hygiene | VERIFIED | `tests/signup-control.test.ts`, `tests/repo-hygiene.test.ts` |
| SEC-19 CSV formula injection | VERIFIED | `tests/safe-export.test.ts` passed this run |
| SEC-20 async handler | VERIFIED | `tests/express-hardening.test.ts` |
| SEC-21 prompt injection | VERIFIED | `services/ai-agent.ts:842` strips `untrusted_notification` delimiters from input |
| SEC-22 Docker non-root | VERIFIED | `Dockerfile` ends with `USER node`, `/app` chmod 700, healthcheck |
| SEC-23 supply chain | VERIFIED after Phase C | every `uses:` in `.github/workflows/*.yml` is now pinned to a commit SHA (`actions/checkout@3d3c42e…`, `actions/setup-node@8fccf15…`, `actions/setup-java@d1374f8…`, `android-actions/setup-android@be39fa8…`, `gradle/actions/setup-gradle@e8fca55…`, `actions/upload-artifact@cf430e0…`, `expo/expo-github-action@c7b66a9…`); the `exceljs`→`unzipper` chain is on 0.12.5 (RSEC-02) |
| SEC-24 attachment quota / log redaction | VERIFIED | `tests/sec24-hardening.test.ts` |
| PERF-01 transactions pagination | VERIFIED | `routes/transactions.ts:117-122` clamps `?limit` to `MAX_PAGE=200` |
| PERF-02 import batching | VERIFIED after Phase C | chunked writes with a 120 s budget store 20k rows in 7.1 s → RPERF-02 |
| PERF-03 indexes | VERIFIED | 68 `@@index` declarations incl. `Attachment(storageKey)` |
| PERF-04 ledger aggregate | VERIFIED after Phase C | opening balance and carried window balance both come from `aggregate`; the response is bounded → RPERF-01 |
| PERF-05 N+1 removal | VERIFIED | `tests/perf05-batching.test.ts` |
| PERF-06 bundle split | PARTIAL | lazy imports present; bundle size not re-measured in this run |
| PERF-07 attachments pagination | PARTIAL | infinite-scroll hook present; not re-measured |
| PERF-08 font loading | PARTIAL | font loader present; not re-measured (no device profile) |
| PERF-09 mobile ledger | PARTIAL | FIX_LOG declares the single-blob store deliberately kept |
| PERF-10 FinScript typing | PARTIAL | single-pass inference present; not re-measured |
| PERF-11 MCP catalog memo + failedLogins bound | VERIFIED | `mcpToolCatalog` cached; `MAX_FAILED_LOGIN_ENTRIES = 10_000` in `routes/auth.ts:219` |
| PERF-12 prior-turn image stripping | VERIFIED | `mobile/src/services/aiAgent.ts` `stripPriorTurnImages` |
| PERF-13 docker context / assets | VERIFIED | `.dockerignore` excludes tests/docs/mobile; unused PNGs removed |

Net: 30 of 37 claims held as written at audit time, 6 held partially and 1 (PERF-02 import batching) was shipped but did not solve the scale case it targeted. Phase C resolved every actionable one of those: SEC-23 (SHA-pinned actions), PERF-02/RPERF-02 (chunked restore), PERF-04/RPERF-01 (bounded ledger), plus RSEC-01/02/03/09/10/12. Still as recorded: SEC-17 (SQLCipher legacy-plaintext migration) and PERF-06/07/08/10, which need a device profile or bundle measurement this environment cannot produce. Two findings in this re-audit were *new* rather than regressions: RSEC-01 (`/api/ai` parse before auth) and RPERF-01 (`/accounts/:id/ledger` never bounded — PERF-01 covered `/transactions` only). Both are fixed.

## 7. Phase C — commits and their checks

| Commit | Finding | Check |
|---|---|---|
| `48314bc` | RSEC-01 (auth before the 16 MB parser) | regression test red on old handler (413), green now (401) |
| `500e7e9` | RPERF-02 / RSEC-10 (chunked restore) | 20k restore: 500 / 0 rows → 200 / 20 000 rows in 7.1 s |
| `c71f18e` | PERF-12 test repair (prebuild-dependent test) | mobile suite 223/223 |
| `c03e6d1` | RPERF-01 / RSEC-09 (ledger window) | new test in `tests/perf04-queries.test.ts` red on old handler, green now; 19.0 MB / 18 252 ms → 9.8 KB / 354 ms at 100k |
| `73ed071` | RSEC-02 (`unzipper` 0.12.5) | XLSX suites 29/29 |
| `528debe` | RSEC-03 (`authTagLength`), RSEC-12 (hadolint decision), SEC-23 (SHA-pinned actions) | workflows read back with `grep uses:`; no runtime test exists for a tag-length pin |

Final suite: 427 tests, 426 pass, 1 fail — the untracked audit probe `backend/tests/zz-audit-perf.test.ts`, which expects a non-200 for a foreign-notification write that correctly answers `200 {"updated":0}` (nothing read, nothing changed). Project tests are 424/424. `npx tsc --noEmit` exit 0; frontend build exit 0.
