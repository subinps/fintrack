# Admin panel

The admin panel is the operational console for a fynd.money instance: who signed up, what is failing, how much storage and AI traffic is in use, and what changed in the runtime settings. It is served by the same backend and web app as the product (`/admin/*` for the UI, `/api/admin/*` for the API) and is not a separate deployment.

## Who can get in

Access is decided by `User.role = 'ADMIN'` **and** `User.status = 'ACTIVE'`, and it is re-read from the database on every call (`backend/src/middleware/admin.ts:19`). A JWT minted while someone was an admin stops working the moment that role is removed.

There are three ways to create the first admin:

1. **Bootstrap (default).** On boot, if no account has `role = 'ADMIN'`, the oldest account is promoted once and an `admin.bootstrap` row is written to the audit log (`backend/src/lib/admin-bootstrap.ts`). Set `ADMIN_BOOTSTRAP=false` to switch it off.
2. **CLI.** `cd backend && npx tsx scripts/set-admin-role.ts owner@example.com ADMIN`. The same script demotes with `USER`, and refuses to remove the last admin.
3. **Another admin**, in the panel under Users, which requires a step-up token (see below).

## The three gates on every request

| Gate | Where | What it does |
| --- | --- | --- |
| `adminIpAllowlist` | `backend/src/middleware/admin.ts:104` | Optional network fence. Empty `ADMIN_ALLOWED_IPS` means "anywhere". Loopback always passes. Accepts `10.0.0.0/8`, `203.0.113.7` or an exact IPv6 literal. |
| `requireAdmin` | `backend/src/middleware/admin.ts:19` | 401 without a token, 403 `ACCOUNT_SUSPENDED` for a suspended account, 403 `FORBIDDEN` for a non-admin, then attaches `req.admin`. |
| Rate limits | `backend/src/middleware/admin.ts:118` | 120 requests/minute per admin, and 20/minute on destructive routes. |

## Step-up

Reading the panel needs nothing extra. Writing privileged state does: role changes, session revocation, account deletion, settings changes and a forced retention run all send `X-Admin-Step-Up`, and the response without it is `403 STEP_UP_REQUIRED`.

The token comes from `POST /api/admin/step-up` with either the account password (if the admin has one) or a 6-digit code from `POST /api/admin/step-up/otp`. It is signed for that user id, expires after 5 minutes (`backend/src/lib/admin-stepup.ts`), and is never stored server side — the account's `lastStrongAuthAt` is what records the event. Every step-up is written to the audit log.

## What an admin can and cannot see

Can see: account metadata (email, name, role, status, verification flag, whether a password is set, created/last-active timestamps, timezone), device/session rows (device label, IP, last active), counts of accounts, transactions, attachments, AI tool calls, and total attachment bytes — plus aggregate request metrics, storage totals and server health.

Cannot see: transaction amounts, descriptions, categories, account names, budgets, splits, AI conversation content, attachment contents or any other financial record. The user detail endpoint selects only the columns above (`backend/src/routes/admin.ts`), and `backend/tests/admin-panel.test.ts` asserts that no hash, token or financial field appears in a user payload.

## Routes

| Route | Purpose | Step-up |
| --- | --- | --- |
| `GET /api/admin/me` | Who am I, which step-up methods are available | no |
| `POST /api/admin/step-up`, `/step-up/otp` | Mint a step-up token | — |
| `GET /api/admin/dashboard/stats?days=` | Signups, DAU/WAU/MAU, platforms, storage, recent audit entries, plus a `today` block: signups, 5xx count and rate, p95, job-queue lag and AI tool calls for the last 24 hours | no |
| `GET /api/admin/users` | Paged list: `page`, `pageSize`, `search`, `role`, `status`, `sort`, `order` | no |
| `GET /api/admin/users/:id` | Metadata, counts and sessions for one account | no |
| `POST /api/admin/users/:id/suspend` | Suspend with a logged reason | no |
| `POST /api/admin/users/:id/reactivate` | Lift a suspension | no |
| `POST /api/admin/users/:id/role` | Promote or demote | yes |
| `POST /api/admin/users/:id/revoke-sessions` | Sign the account out everywhere | yes |
| `DELETE /api/admin/users/:id` | Delete the account through the normal cascade | yes |
| `GET /api/admin/audit-log` | Paged audit trail: `page`, `pageSize`, `action` | no |
| `GET`/`PATCH /api/admin/settings` | Runtime settings (step-up only when `signupMode` or `maintenanceMode` is in the body) | conditional |
| `GET /api/admin/metrics/traffic?hours=` | Request rate, error rate, p50/p95/p99, per-route table | no |
| `GET /api/admin/storage` | Attachment bytes, top consumers, disk free | no |
| `GET /api/admin/server/health` | Uptime, version, memory, load, DB latency, provider | no |
| `POST /api/admin/retention/run` | Run the retention sweeps now | yes |

The UI mirrors this under `/admin`: Dashboard, Traffic, Server (including attachment storage and disk), Users, Audit log and Settings. The sidebar groups them as Overview, People and Controls.

## Runtime settings

Stored as JSON rows in `SystemSetting` and cached for 10 seconds (`backend/src/lib/admin-settings.ts`). A read that fails falls back to the caller's default rather than breaking the feature that asked.

| Key | Values | Fallback |
| --- | --- | --- |
| `signup_mode` | `open`, `first-user`, `closed` | `ALLOW_SIGNUP` from env |
| `maintenance_mode` | `true`/`false` | off |
| `app_versions` | `{ web, android, ios: { min, latest, notes } }` | empty strings |
| `retention` | `{ metricsDays, auditDays }` | built-in bounds |

**Maintenance mode** answers `503 MAINTENANCE_MODE` to every API call except `/api/admin`, `/api/auth`, `/api/app` and `/health`. Admins keep working so they can turn it back off (`backend/src/middleware/admin.ts:146`).

**Signup mode** in the panel overrides `ALLOW_SIGNUP`; the panel shows which source is in force, so a closed panel setting that surprises someone is visible.

`GET /api/app/versions` is public and unauthenticated so the mobile app can decide to show an update prompt.

## Audit trail

Every privileged write goes through `recordAdminAudit` (`backend/src/lib/admin-audit.ts`) and lands in `AdminAuditLog`: actor id and email (denormalised so the trail survives a deletion), action, target type/id, a metadata object, IP and time. Writes are fire-and-forget with a logged warning on failure, so a broken audit table cannot block an emergency action — but that also means a failed write is only visible in the logs.

Retention: 365 days by default, or `retention.auditDays` from the panel (30 to 3650).

## Request metrics

Each request touches a `Map` and nothing else — no database write on the hot path (`backend/src/lib/admin-metrics.ts`). Every minute the pending buckets are flushed as rollup rows in `RequestMetricMinute`, keyed by minute, route **pattern** (`/api/users/:id`, not `/api/users/abc`), and status class; unknown routes collapse into `unmatched`, so cardinality is bounded. The traffic page reads those rows, so the numbers survive a restart; only the current, unflushed minute can lag by up to 60 seconds. Retention prunes them at `retention.metricsDays` (default 30, 1 to 365).

The rollups are aggregate only: counts, error counts, total/max milliseconds and a fixed histogram over `LATENCY_BUCKETS_MS`. No IP, user id, query string or path parameter is stored, so the table cannot be used to reconstruct who did what. Latency percentiles are histogram estimates, not exact values — p95 comes from the bucket edges (5 ms … 5000 ms), which is why the panel reports `5000 ms` for anything slower than five seconds.

The buffer and the flush job are per instance: two replicas each write their own rollups and the page sums them, which is correct — but a request's latency is only ever recorded by the replica that served it.

## Retention sweeps

`retention.metricsDays` and `retention.auditDays` bound the two admin tables. The existing data sweeps keep their own `RETENTION_*` env vars. `POST /api/admin/retention/run` runs the sweeps immediately and is logged to the audit trail.

## Environment variables

| Variable | Default | Effect |
| --- | --- | --- |
| `ADMIN_BOOTSTRAP` | on | Set `false` to stop the automatic promotion of the oldest account when no admin exists. |
| `ADMIN_ALLOWED_IPS` | empty | Comma-separated IP/CIDR fence for `/api/admin/*`. Empty means no fence. |

Both are listed in `backend/.env.example`. Nothing else is admin-specific: the panel uses `JWT_SECRET` for step-up tokens and the existing `SESSIONS`/`SystemSetting` tables.

## Database

One additive migration, `backend/prisma/migrations/20261215120000_admin_panel`, adds `User.role` (default `USER`), `User.status` (default `ACTIVE`), `User.suspendedAt`, `User.suspendedReason`, `User.lastStrongAuthAt`, the `AdminAuditLog` and `SystemSetting` tables and their indexes. Nothing is dropped or rewritten, so `npx prisma migrate deploy` is safe on an existing install. See "Known limitations" in `ADMIN_BUILD_LOG.md` for the repository test that expects a single baseline migration.

## Troubleshooting

**`/admin` redirects to the login page.** The route is guarded by an authenticated user; sign in first.

**The panel says "Admin access required".** `User.role` is not `ADMIN`, or the account is suspended. Promote with `scripts/set-admin-role.ts` and check the Users page for a suspension.

**Every write answers `STEP_UP_REQUIRED` even after confirming.** The token is per user and expires after 5 minutes. If the browser blocked the OTP email or the password field is hidden because the account is Google-only, use "Email me a code".

**`IP_NOT_ALLOWED`.** Your current IP is outside `ADMIN_ALLOWED_IPS`. Add the network or clear the variable; loopback always passes.

**Traffic page is empty.** The buffer is in memory: a restart, a fresh replica or zero traffic in the selected window leaves it empty. It only counts requests the API served since it booted.

**Dashboard counts look stale.** `Signup`-series and DAU/WAU/MAU come from `Session` and `User` rows at query time; the 10-second settings cache only affects runtime settings.
