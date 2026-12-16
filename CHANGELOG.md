# Changelog

User-facing changes to fynd.money. Newest first.

## Unreleased

### Added

- **Bring-your-own storage for receipts**: connect Google Drive (OAuth, the app only sees files it creates) or a Telegram bot (files land in your own chat, effectively unlimited). Connected users skip the 50 MB platform attachment cap; everyone else keeps it. Manage connections in Profile → Data: connect, test a round trip, disconnect. New endpoints under `/api/storage`; each attachment records where its bytes live. On mobile, connect and test both providers from Settings → Receipt storage, with Google sign-in returning straight to the app.
- **Admin panel** at `/admin`, for whoever runs the instance: signups and device mix, request rate and p50/p95/p99 per route, error rate, queue and attachment storage, server uptime and disk, an audit trail of every privileged action, and runtime settings (signup mode, maintenance mode, app versions, retention). Guide: `docs/admin.md`.
- First admin bootstrap: the oldest account is promoted once on start, or set explicitly with `cd backend && npx tsx scripts/set-admin-role.ts <email> ADMIN`. `ADMIN_BOOTSTRAP=false` turns the automatic promotion off, `ADMIN_ALLOWED_IPS` fences the panel to listed networks.
- Step-up confirmation for privileged writes: an admin re-confirms before a destructive or privacy-sensitive change, and the panel re-asks after five minutes.
- `GET /api/app/versions`, public, so the mobile app can prompt for an update.
- Retention sweeps for the admin audit log and request metrics, on demand and on the existing schedule.

### Changed

- The admin panel now opens on a single **Today** band — new accounts, 5xx errors with the error rate and p95, job-queue lag, and AI tool calls for the last 24 hours — before any chart or table, and it is skinned as a light operator console (paper canvas, one blue accent, hairline dividers, compact type and 6 px corners) instead of the app's dark editorial theme. Queue lag is read from pg-boss; when the worker is not running in that process the cell says so instead of showing a zero. There is no cost data for AI usage in the database, so that cell counts tool calls and failures, not spend.

### Fixed

- Reloading the app while signed in could sign you out: two refresh requests fired in parallel with the same cookie, one of them lost the rotation race and answered 500, and the app cleared the session. The browser now shares one refresh request, and the server answers a lost rotation with 401 instead of 500.
- The admin panel's route table and user list were cut off on a phone: long API paths now wrap, the decorative chevron column hides below `sm`, and the "last active" column no longer spans off screen at 390 px.
- The step-up dialog said the emailed code expires in 5 minutes while the code actually lasts 10. It now shows the expiry the API returns.
- Profit and loss and cash flow dropped everything posted on the last day of the range when the range arrived as a plain date: "to 2026-12-18" ended at midnight, not at the end of that day. Both now cover the whole day, like the transactions list already did.
- The dev server refused the in-app preview with 403 because the preview reaches it by the machine's own host name: that name is now allowed, while any other unknown Host is still rejected.
- Signing in and leaving the page straight away no longer drops the session: the sign-in request finishes in the background, and a page opened a moment later waits for the cookie instead of bouncing to the sign-in form.
