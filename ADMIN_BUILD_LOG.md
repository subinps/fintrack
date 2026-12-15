# Admin panel — build log

What went in, in the order it went in, and what a later reader should know before changing it. The user-facing guide is `docs/admin.md`; the privacy notes are in `ADMIN_NOTES.md`.

## Tier 1 — foundation

- `User.role` (`USER` | `ADMIN`), `User.status` (`ACTIVE` | `SUSPENDED`), `suspendedAt`, `suspendedReason`, `lastStrongAuthAt`; new `AdminAuditLog` and `SystemSetting` tables, with their indexes. One additive migration, `backend/prisma/migrations/20261215120000_admin_panel`.
- `requireAdmin` re-reads role and status from the database on every request (`backend/src/middleware/admin.ts`), so a revoked admin loses access on the next call rather than at token expiry.
- `admin-access.ts` (role helpers), `admin-audit.ts` (`recordAdminAudit`, fire-and-forget with a logged warning), `admin-settings.ts` (JSON rows in `SystemSetting`, 10-second cache, a failed read falls back to the caller's default), `admin-bootstrap.ts` (promote the oldest account once when no admin exists, `ADMIN_BOOTSTRAP=false` to disable).
- Dashboard, Users, Audit log routes and pages.

## Tier 2 — operations

- `admin-metrics.ts`: per-request counters in a `Map`, flushed every minute into `RequestMetricMinute` rows keyed by minute, route pattern and status class. Never writes on the request path.
- Traffic, Storage and Server routes. Storage and disk sit on the Server page; there is no separate Storage page.
- Error tracking, log and alert hooks were left to the existing Pino/logging setup rather than a second pipeline.

## Tier 3 — lifecycle

- Step-up tokens for privileged writes (`admin-stepup.ts`): 5-minute lifetime, per user, never stored server side, every mint written to the audit trail.
- Runtime settings: `signup_mode`, `maintenance_mode`, `app_versions`, `retention`.
- `GET /api/app/versions`, public so the mobile app can prompt for an update.
- Retention sweeps for the two admin tables, on demand from the panel and on the existing schedule.

## Known limitations

- `backend/tests/perf03-indexes.test.ts` asserts that `prisma/migrations` holds exactly one directory (`['00000000000000_init']`). The panel ships as an additive migration, so that assertion fails by design. Folding the admin tables into the init baseline would mean a destructive reset for existing installs; relaxing the assertion to "init is the first baseline" needs the owner's decision.
- Step-up does not renew. Five minutes after confirming, the next privileged write asks again.
- Request metrics are per instance: two replicas each flush their own rollups and the page sums them, but a request's latency is recorded only by the replica that served it. The unflushed current minute can lag by up to 60 seconds.
- The audit write is fire-and-forget; a failed write is visible only in the logs, never to the admin who took the action.
