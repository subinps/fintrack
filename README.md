# fynd.money

A double-entry personal finance app: a React web dashboard, an Expo mobile app (local SQLCipher offline mode or synced server mode), and an Express + PostgreSQL API that speaks MCP with **165 tools** so an AI assistant can read your money and propose draft entries.

<p>
  <img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-orange.svg" alt="License: PolyForm Noncommercial 1.0.0" />
  <img src="https://img.shields.io/badge/Node.js-20+-green.svg" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/PostgreSQL-15+-blue.svg" alt="PostgreSQL 15+" />
  <img src="https://img.shields.io/badge/TypeScript-5-blue.svg" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/React-18-61DAFB.svg" alt="React 18" />
  <img src="https://img.shields.io/badge/Expo-React%20Native-000.svg" alt="Expo" />
</p>

## Why fynd.money?

Most people stop tracking expenses after a few days because manually typing every payment gets exhausting - and most trackers count **investments**, **credit card bill payments**, and **transfers** as expenses. fynd.money solves both:

1. **Effortless multi-channel capture**: record expenses the way that takes the least effort - **Quick Entry**, **Share to fynd.money** (from GPay, PhonePe, Paytm, Slice, or any app), **built-in AI chat with receipt scanning**, **opt-in Android notification capture**, **CSV/XLSX/OFX imports**, or **connecting your email to an AI agent like Muse AI, Claude, or ChatGPT over MCP** to scan bank alert emails and draft entries automatically.
2. **True double-entry accounting**: every transaction has two balanced sides stored in integer paise. Buying a mutual fund moves cash from Bank → Investment (not an "expense"), paying a credit card clears a liability instead of double-counting spending, and splitting dinner tracks exactly who owes what.

## Use hosted, self-host, or run offline on mobile

- **Hosted**: Sign up at **[https://fynd.money](https://fynd.money)** and connect the web app or Android app (**[Google Play](https://play.google.com/store/apps/details?id=money.fynd.app)** · `money.fynd.app`).
- **Self-hosted**: Run the single Docker image (or Node + PostgreSQL) on your own server, set `ALLOW_SIGNUP=first-user` for personal use, and point the mobile app at your server URL.
- **Offline / Local-only (Mobile)**: Choose Local Mode at first launch - your ledger lives in an encrypted on-device SQLite (SQLCipher) database with no server required.

> **Source-available notice**: fynd.money is published under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may inspect, self-host, modify, and share it for **non-commercial and personal purposes**. Commercial use, SaaS resale, or redistributing modified versions for commercial gain requires a separate written license - contact **admin@fynd.money**.

## What it is

fynd.money is not a spreadsheet with a UI. Every transaction is a set of **signed ledger splits** stored in integer paise that must sum to zero, so every balance is always derived from the entries that produced it. That single rule makes reconciliation, trial balances, loan schedules, tax summaries, and AI tools trustworthy.

### Key capabilities

- **Accounts & transactions**: cash, bank, credit cards, loans, investments, and equity, with multi-split entries, tags, per-transaction change history, transfer detection, bulk actions, and soft-delete Trash with restore.
- **Budgets & goals**: multiple budget plans with switcher bar, nested parent groups & sub-lines (folder-only `₹0` auto-sum or scoped parent accounts, zero double-counting), unbudgeted accounts inspection, safe-to-spend, rollover alerts, and savings goals with overdraft confirmation.
- **Recurring transactions**: forecast, auto-detected suggestions, pause/resume, skip-next, run-now, retry, and per-occurrence edits.
- **Automations (finScript)**: sandboxed trigger/condition/action scripts (schedule, ledger event, manual, or webhook) with versioning, dry-run evaluation, wall-clock timeout (`FINSCRIPT_TIMEOUT_MS`), and run history.
- **Reconciliation**: match ledger lines against bank statements, write one adjustment entry for any difference, and undo cleanly.
- **Reports**: profit and loss, balance sheet, cash flow, and trial balance, exportable to XLSX or CSV.
- **India-focused tax**: financial-year detection, regime comparison, deduction tracking, and capital gains statement (see [`docs/tax-governance.md`](docs/tax-governance.md)).
- **Investments & loans**: holdings valued at market price, computed average purchase price (amount / quantity), portfolio analytics, amortisation schedules, and extra-payment scenarios.
- **Shared splits**: groups, members (registered or invited), equal/custom splits, cross-net settlements, receipt attachments, and posting shares to your own books.
- **Statement import**: CSV, XLSX, and OFX import with column detection, duplicate detection, preview then commit, auto-categorisation rules, and saved views.
- **Pluggable receipt storage**: choose **default server storage** (local disk or Cloudflare R2), **opt-in Google Drive** (requested only when you explicitly connect Drive), or **Telegram** storage per user.
- **In-house AI assistant (BYOK)**: bring your own key for Gemini, OpenAI, Anthropic Claude, OpenRouter, NVIDIA NIM, or any OpenAI-compatible endpoint (synced encrypted per user with AES-256-GCM). Supports receipt image scanning, background turn persistence on web & mobile, saved memories, and draft-first writes.
- **MCP server (165 tools)**: exposes **77 read** and **88 write** tools at `POST /mcp` (streamable HTTP) with OAuth 2.1 (Password or Google Sign-In) or Bearer Personal Access Tokens (`ft_pat_`), account allow-lists, expiry, audit logging, and draft-first write safety.
- **Mobile app (Expo / React Native)**:
  - **Local mode** (encrypted SQLite + SQLCipher, zero server needed) and **Server mode** (offline outbox with idempotency keys + persisted cache).
  - **Biometric unlock** with grace period and passcode fallback control.
  - **Share to fynd.money**: native bottom sheet to share receipt screenshots or payment text with an optional note and quick context chips, auto-drafting in the background with a silent in-place progress notification and full Share History.
  - **Hub sidebar & SVG profile avatars**: floating 4-corner curved profile card with 8 vector avatar presets, collapsible left sidebar rail, and smart bottom-bar deduplication.
  - **Opt-in notification capture** (Android non-Play builds or opted-in devices): keyword filtering + non-transaction noise blocking (promos, OTPs, bill-due reminders, AutoPay pauses) + structured draft proposals with clickable history links.
  - **Home screen widgets** on Android (Balance, Quick Actions, Pulse).
- **Admin panel**: `/admin` for instance operators with signups, DAU/WAU/MAU, traffic percentiles, DB & storage usage insights (local disk / R2), audit trail, step-up authentication, signup policy, maintenance mode, retention sweeps, and mobile version floors (see [`docs/admin.md`](docs/admin.md)).

## Architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    W["Web app<br/>React 18 + Vite"]
    M["Mobile app<br/>Expo / React Native"]
    A["MCP client<br/>Claude, Cursor, ..."]
  end

  subgraph api[Backend]
    E["Express<br/>/api/*"]
    S["MCP endpoint<br/>POST /mcp"]
    WK["pg-boss worker<br/>budgets, recurring, automations"]
  end

  DB[("PostgreSQL<br/>Prisma")]
  SMTP["SMTP<br/>verification, resets"]
  STORE["Storage<br/>Local disk / R2 / Google Drive / Telegram"]

  W -->|"/api via Vite proxy"| E
  M -->|"/api"| E
  A -->|"OAuth 2.1 or Bearer ft_pat_..."| S
  E --> DB
  E --> STORE
  S --> DB
  WK --> DB
  E -.->|"queues"| WK
  E --> SMTP
```

Money is stored as **integer paise** everywhere (`amountPaise`, `balancePaise`). No floats, no rounding drift. Splits sum to zero, enforced by both the API service layer and a PostgreSQL trigger.

## Quick start (self-hosting locally)

> Full self-hosting guide — where to host, networking/TLS, every environment variable and where to get its value, backups and troubleshooting: [`docs/self-hosting.md`](docs/self-hosting.md).

### Option A: One-command Docker Compose (recommended)

No SMTP, Google OAuth, Redis, or cloud storage is required.

```bash
cp .env.selfhost.example .env
# Edit .env with strong values for POSTGRES_PASSWORD, JWT_SECRET, and ENCRYPTION_KEY
# (generate random keys with: openssl rand -hex 32)
docker compose up -d --build
```

Open `http://localhost:3000`, create the first account (auto-verified and promoted to admin), and sign right in. Signup closes automatically afterwards because `ALLOW_SIGNUP=first-user`.

If you forget your password without SMTP configured, reset it directly inside the container:

```bash
docker compose exec app node scripts/reset-password.mjs you@example.com "new-strong-password"
```

### Option B: Manual local setup

### Prerequisites

- Node.js 20+ and npm 10+
- PostgreSQL 15+
- Optional: SMTP server (when omitted in `first-user`/`closed` mode, new accounts auto-verify and sensitive actions confirm with your password instead of email OTP; hosted multi-user deployments should set `SMTP_REQUIRED=true`)
- Optional: Google OAuth (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`), Cloudflare R2, or local Mailpit/MailHog for testing emails

### 1. Database

```bash
createdb fynd_money
# or with Docker:
docker run -d --name fynd-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:15
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` with `DATABASE_URL`, distinct random 32+ byte `JWT_SECRET` and `ENCRYPTION_KEY` values (`openssl rand -hex 32`), and SMTP settings. Then run:

```bash
npx prisma generate
npx prisma db push          # or: npm run db:push
npm run dev                 # listens on PORT (3005 in .env.example)
```

Verify with `curl http://localhost:3005/api/health`.

### 3. Web app

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. `frontend/vite.config.ts` proxies `/api` and `/mcp` to `http://localhost:3005`.

### 4. Optional demo data

```bash
cd backend
node prisma/seed-demo.mjs
```

Seeds `demo@fynd.money` / `demo1234` with sample accounts, transactions, budgets, goals, and loans. **This deletes existing rows first** - only run against a disposable database.

### 5. Optional mobile app

The mobile app uses native modules (SQLCipher, share sheet, widgets, optional notification listener) and requires a **development build** (Expo Go cannot load these modules):

```bash
cd mobile
npm install
cp .env.example .env      # set EXPO_PUBLIC_API_URL to your computer's LAN IP
npx expo run:android      # or build via EAS: eas build --profile development --platform android
```

On a physical phone, `localhost` points to the phone itself - use your LAN IP (e.g. `http://192.168.1.20:3005/api`) or your hosted server URL.

For Google Play Store builds, set `PLAY_STORE_SAFE=true` to strip `NotificationListenerService` and `BIND_NOTIFICATION_LISTENER_SERVICE` from the compiled Android manifest. See [`docs/GOOGLE_PLAY.md`](docs/GOOGLE_PLAY.md) for the full Play Store submission checklist and Data Safety declarations.

## Configuration

### Backend (`backend/.env`)

`DATABASE_URL` and `JWT_SECRET` are required at startup; `ENCRYPTION_KEY`, `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are additionally required in `NODE_ENV=production`. Startup fails closed if required or placeholder secrets are detected in production.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | Signs access and refresh tokens (32+ random bytes in prod) |
| `ENCRYPTION_KEY` | prod | Dedicated 32+ random-byte key for AES-256-GCM encryption of synced AI keys, storage credentials, and automation secrets |
| `ENCRYPTION_KEY_ID` / `ENCRYPTION_KEY_PREVIOUS` | no | Key ID stamped on new ciphertexts and previous keys for zero-downtime rotation |
| `ALLOW_SIGNUP` | no | `first-user` (default when unset - closes signups after the owner account), `closed`, or `open` |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | prod | Mail server credentials (`SMTP_PORT` defaults to `465`; `587` or `1025` for STARTTLS/catcher) |
| `APP_URL` | prod | Origin used in email verification & password reset links |
| `FRONTEND_URL` | prod | Allowed CORS origin |
| `PUBLIC_URL` | no | Public origin advertised to MCP clients |
| `ALLOWED_HOSTS` | no | Comma-separated allowlist for trusted `Host` / `X-Forwarded-Host` values |
| `TRUST_PROXY` | no | Proxy hops to trust for `X-Forwarded-For` (`1` behind Nginx/Caddy/CapRover, `0` if direct) |
| `RUN_MIGRATIONS_ON_BOOT` | no | `true` in single-container Docker; set `false` when syncing schema as a release step |
| `RUN_WORKER_INLINE` | no | `true` runs pg-boss inside the API process; set `false` when running a separate `node dist/worker.js` |
| `FINSCRIPT_TIMEOUT_MS` | no | Wall-clock timeout for FinScript execution (default `2000`) |
| `ALLOW_LOCAL_LLM` | no | Set `true` only if you want custom localhost LLM URLs allowed in production (e.g. Ollama) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Optional Google OAuth sign-in & opt-in Google Drive storage |
| `GOOGLE_CALLBACK_URL`, `GOOGLE_DRIVE_CALLBACK_URL` | no | Override derived OAuth redirect URIs |
| `ALLOWED_OAUTH_REDIRECTS`, `ALLOW_DEV_OAUTH_REDIRECTS` | no | Extra allowed OAuth redirect URIs / dev scheme opt-in |
| `MCP_DCR_ENABLED`, `MCP_DCR_MAX_CLIENTS`, `MCP_DCR_RATE_LIMIT` | no | MCP Dynamic Client Registration controls |
| `PUBLIC_API_CATALOG` | no | Set `true` to expose unauthenticated `GET /api/catalog/routes` in production |
| `UPLOAD_DIR`, `R2_*` | no | Local disk upload directory (`./uploads`) or Cloudflare R2 object storage |
| `HEALTH_DETAIL_SECRET` | no | Optional secret (`x-health-secret`) for verbose `/api/health` diagnostics |
| `ADMIN_BOOTSTRAP`, `ADMIN_ALLOWED_IPS` | no | First-boot admin promotion & optional IP/CIDR fence for `/api/admin/*` |

The complete commented list - including pg-boss pool tuning and all `RETENTION_*` sweeps - lives in [`backend/.env.example`](backend/.env.example). `backend/tests/docs-parity.test.ts` fails if code reads an undocumented variable.

### Frontend (`frontend/.env`) & Mobile (`mobile/.env`)

- **Frontend**: `VITE_API_URL` (default `/api` - keep relative in dev for the Vite proxy).
- **Mobile**: `EXPO_PUBLIC_API_URL` (default `http://localhost:3005/api` on native, `/api` on web - use LAN IP on a physical device).

AI provider keys (Gemini, OpenAI, Anthropic Claude, OpenRouter, NVIDIA NIM, custom OpenAI-compatible) are **never** server env vars - users configure them inside the web or mobile app.

## Deployment (Docker)

The root [`Dockerfile`](Dockerfile) builds both frontend and backend into one image and runs as non-root user `node` (`uid 1000`). If mounting a host volume at `/app/uploads`, ensure it is writable by `uid 1000`:

```bash
chown -R 1000:1000 ./uploads
```

Key production checklist:

1. Set `NODE_ENV=production`, strong distinct `JWT_SECRET` and `ENCRYPTION_KEY`, `ALLOW_SIGNUP=first-user` (or `open` for multi-user hosting), `APP_URL`, `FRONTEND_URL`, and SMTP credentials.
2. Behind Nginx/Caddy/CapRover/Cloudflare, set `TRUST_PROXY=1` and pass `X-Forwarded-For` / `X-Forwarded-Proto`.
3. For multi-replica deploys, set `RUN_MIGRATIONS_ON_BOOT=false` (run `npx prisma db push --skip-generate` as a release job) and `RUN_WORKER_INLINE=false` (run `node dist/worker.js` as a dedicated worker).
4. Configure Google Cloud Console authorized redirect URI to `<PUBLIC_URL>/api/auth/google/callback` if using Google sign-in or Google Drive storage (Google Drive reuses the sign-in callback unless `GOOGLE_DRIVE_CALLBACK_URL` is set).

Health checks are served at `/health` and `/api/health`.

## AI access over MCP

The API serves Model Context Protocol (MCP) at `POST /mcp` (stateless streamable HTTP). Create a token in **Settings › Connect AI** or connect via OAuth 2.1 (Password or Google Sign-In).

```json
{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://fynd.money/mcp",
      "headers": {
        "Authorization": "Bearer ft_pat_your_token_here"
      }
    }
  }
}
```

Every MCP token has a **write mode**:

- **`DRAFT` (default)**: write tools create `DRAFT` transactions or pending proposals waiting for human approval in fynd.money. Tools that mutate posted data directly (such as `delete_transaction`, `approve_draft`, `commit_statement_import`, budget/goal mutations, or `AUTO_POST` rules) are denied with an explicit message.
- **`DIRECT`**: writes immediately to the ledger, still bounded by the token's account allow-list, large-amount confirmation, and overdraft guards.

### Connecting AI clients (Muse AI, Claude, ChatGPT, Cursor)

- **Claude Desktop / Cursor**: Generate a `ft_pat_` key in **Connect AI**, paste the JSON snippet above into your MCP config (or run the generated `claude mcp add` command for Claude Code).
- **ChatGPT (OAuth 2.1)**: In ChatGPT → *Apps & Connectors (Developer Mode)* → *Create connector*, paste `https://fynd.money/mcp` (or your self-hosted HTTPS URL) and pick **OAuth**. If registration fails behind a proxy, use **Generate ChatGPT OAuth Client** in **Connect AI**.
- **Muse AI**: Connect it just like Claude or Cursor - send the generated JSON config straight to Muse AI and ask it to add fynd.money as a connector. Because Muse AI runs as a live 24×7 agent, you can also ask it to watch your transaction emails and draft/record expenses automatically.
- **Any email-enabled AI agent**: Connect your email inbox + fynd.money MCP (in `DRAFT` mode) to scan incoming bank/UPI alerts, ignore OTPs and promos, check for duplicates, and draft new entries for one-tap approval.

See the complete plain-English walkthrough at **[https://fynd.money/guide](https://fynd.money/guide)** (also accessible at `/docs` and `/faq`).

The server exposes **165 tools** (**77 read**, **88 write**) covering accounts, categories, transactions, history, attachments, budgets, goals, debts/loans, investments/market prices, recurring rules, automations/FinScript, reconciliation, statement imports/rules/saved views, shared splits, notifications, reports, tax, net worth, user preferences, and storage status. Call `tools/list` from your MCP client or view **Connect AI** / **`/api-docs#mcp`** for the live catalog.

Tokens default to **Compact mode** (16 core tools + `find_tools` + `call_tool`, ~2.9K tokens instead of ~23.6K) while keeping every feature reachable on demand. **Tool mode** (`Compact` vs `Full`) controls *how* tools load, while **Limit to feature packs** (empty = all 14 packs) controls *which* features the key can access - even via `find_tools`/`call_tool`. You can also override per connection with `/mcp?mode=compact|full&packs=core,budgets` (query `packs` can only narrow token access, never widen it).

## Documentation & legal pages

| Document / Route | Purpose |
| --- | --- |
| [`/guide`](https://fynd.money/guide) | Complete plain-English User Guide & FAQ (double-entry, Share to, Muse AI / Claude / ChatGPT MCP, finScript, splits, self-hosting) |
| [`/landing`](https://fynd.money/landing) | Product overview, modules, API/MCP highlights, and mobile app |
| [`/api-docs`](https://fynd.money/api-docs) | REST API & MCP reference + parity-checked error codes |
| [`/finscript`](https://fynd.money/finscript) | finScript language manual and live sandbox |
| [`/privacy`](https://fynd.money/privacy) | Privacy Policy (hosted, self-hosted, local-only, permissions, BYOK AI) |
| [`/terms`](https://fynd.money/terms) | Terms of Service (hosted & source-available terms) |
| [`/delete-account`](https://fynd.money/delete-account) | Account & Data Deletion instructions (Google Play compliance) |
| [`docs/admin.md`](docs/admin.md) | Admin panel guide, routes, settings, and troubleshooting |
| [`docs/tax-governance.md`](docs/tax-governance.md) | Indian tax table review process |
| [`docs/GOOGLE_PLAY.md`](docs/GOOGLE_PLAY.md) | Google Play build flag, permissions audit, and Data Safety checklist |

## Testing & verification

| Suite | Command | Needs |
| --- | --- | --- |
| Backend tests & parity | `cd backend && npm test` | PostgreSQL at `TEST_DATABASE_URL` |
| Frontend tests | `cd frontend && npm test` | `node_modules` |
| Mobile tests | `cd mobile && npm test` | `node_modules` |

Type checks and lint:

```bash
cd backend && npm run build
cd frontend && npx tsc --noEmit && npm run lint
cd mobile && npm run typecheck
```

## Mobile releases & OTA channels

EAS build profiles in `mobile/eas.json` map to matching update channels (`development`, `preview`, `production` / `production-apk`). Pushes to `main` touching `mobile/**` trigger `.github/workflows/mobile-ota.yml` for JS-only updates; native/plugin/`app.json` changes require a fresh binary build. Runtime version pinning keeps incompatible JS from reaching older APKs, and `GET /api/app/versions` drives in-app update prompts.

## Project layout

```
backend/          Express API, Prisma schema, MCP server (165 tools), pg-boss worker
  prisma/         schema.prisma, seed-demo.mjs
  scripts/        set-admin-role
  src/routes/     one router per API group (incl. storage, ai, mcp-oauth, admin)
  src/mcp/        MCP server & tools/*.ts
  tests/          integration, security, and docs-parity tests
frontend/         React 18 + Vite dashboard, landing site, /api-docs, /finscript, /privacy, /terms, /delete-account
mobile/           Expo / React Native app (SQLCipher local mode, server sync, share sheet, widgets, opt-in listener)
docs/             admin.md, tax-governance.md, GOOGLE_PLAY.md
.github/workflows mobile checks and OTA workflows
Dockerfile        single-image production deployment
```

## License

Copyright (c) 2024–2026 fynd.money. **Source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE).

- Personal, educational, research, and non-commercial self-hosting & modifications are permitted.
- **Commercial use, offering fynd.money (or a modified version) as a paid/commercial service, and reselling modified versions are prohibited** without a separate written commercial license.
- For commercial licensing inquiries, contact **admin@fynd.money**.
