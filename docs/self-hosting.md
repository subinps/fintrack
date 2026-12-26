# Self-hosting fynd.money

This guide covers running your own fynd.money instance end to end: what the pieces are, where to put them, the quickest way to start, and where every environment variable comes from.

fynd.money is source-available under the [PolyForm Noncommercial License 1.0.0](../LICENSE). Personal and non-commercial self-hosting is permitted; commercial use or SaaS resale needs a separate license.

---

## 1. What you are running

fynd.money is a single application with three moving parts:

| Piece | What it is | Where it lives in a self-host |
| --- | --- | --- |
| **API + web app** | Express server (TypeScript) that also serves the built React SPA from `/app/public` when `NODE_ENV=production`. Listens on port 3000 in the container. | The `app` container (or `node dist/index.js` manually) |
| **Database** | PostgreSQL 15+ (16-alpine in Compose). All money, accounts, sessions, settings. | The `db` container, or your own Postgres |
| **Background worker** | pg-boss jobs (budget alerts, automations, email). Runs inline inside the API process by default (`RUN_WORKER_INLINE=true`). | Same process, unless you split it out |

Optional extras, all off by default:

- **SMTP email** — not needed for a personal instance. Without it, `first-user` signups auto-verify and sensitive admin actions confirm with your password instead of an emailed code. Without SMTP there is also no password-reset email; use `scripts/reset-password.mjs` instead (see §7).
- **Google OAuth / Google Drive** — "Continue with Google" sign-in and Drive receipt storage.
- **Cloudflare R2** — receipt/attachment storage. Without it, files go to local disk (`UPLOAD_DIR`, the `fynd_uploads` volume in Compose).
- **Expo push** — mobile push notifications.
- **Local LLM (Ollama)** — local, OpenAI-compatible models for the AI features.

Anything you skip just stays disabled; the app boots fine with only Postgres, `JWT_SECRET` and `ENCRYPTION_KEY` set.

---

## 2. Where to host

Anywhere you can run Docker (or Node 20+ and PostgreSQL 15+) and expose a port works. Common choices:

| Host | Good for | Notes |
| --- | --- | --- |
| **A small VPS** (Hetzner, DigitalOcean, Linode, Vultr, …) | Always-on instance reachable from your phone and laptop | 1 vCPU / 1 GB RAM is enough to run a single user. The first `docker compose up --build` compiles the frontend and can need ~1.5–2 GB RAM — add swap on a 1 GB box, or build the image on your machine and push it to a registry. Pick a region close to you. |
| **A home server / mini PC / Raspberry Pi (arm64)** | Keeping data on your own network | Build the image on the machine (the Dockerfile is multi-arch). If it is LAN-only, use `http://<lan-ip>:3000` and set `APP_URL`, `FRONTEND_URL`, `PUBLIC_URL` to it. |
| **Your own laptop** | Trying it out | `docker compose up -d --build` and open `http://localhost:3000`. |
| **A PaaS that takes a Dockerfile** (Fly.io, Railway, Render, Coolify, Dokploy, …) | Managed deploys without owning a box | You must bring a managed Postgres and set `DATABASE_URL` yourself; the Compose `db` service does not apply. Set `RUN_MIGRATIONS_ON_BOOT=true` on first deploy (or run `npx prisma db push --skip-generate` as a release command). |

**HTTPS is strongly recommended** as soon as the instance is reachable from outside your machine: the mobile app's push/OTA features and PWA install need a secure origin, and so do secure cookies. Put a reverse proxy in front of the `app` container:

- **Caddy** is the simplest — two lines and automatic Let's Encrypt certificates:

  ```caddyfile
  money.example.com {
      reverse_proxy 127.0.0.1:3000
  }
  ```

- **Nginx** works too — proxy `/` to `http://127.0.0.1:3000` and forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`.

When you are behind a proxy or Cloudflare:

- `TRUST_PROXY=1` (the Compose default) so the rate limiter sees the real client IP. If you also sit behind Cloudflare, add `TRUST_CF_HEADERS=true` as well — but only when Cloudflare is genuinely in front, or clients can spoof their IP.
- Set `APP_URL`, `FRONTEND_URL` and `PUBLIC_URL` all to your public origin, e.g. `https://money.example.com`. These are what email links, CORS and OAuth redirects are built from.
- If more than one hostname reaches the app, list them in `ALLOWED_HOSTS` (comma-separated). Unlisted hosts are never trusted for password reset, verification or OAuth links.
- Don't bind port 5432 to the public internet. In Compose the database is only reachable on the internal network; leave it that way.

Firewall: allow 80/443 (or whatever `APP_PORT` you chose for plain HTTP), and SSH. Nothing else is required.

The web app is a **PWA**, so once it is up on HTTPS you can "Add to Home Screen" from the browser and use it like an app. For a native mobile build point `EXPO_PUBLIC_API_URL` at `https://money.example.com/api` (see §5).

---

## 3. Quick start: Docker Compose (recommended)

**Prerequisites:** Docker Engine 24+ with the Compose plugin. Nothing else — no Redis, no SMTP, no cloud storage, no separate Postgres.

```bash
git clone https://github.com/subinps/fintrack.git fynd
cd fynd
cp .env.selfhost.example .env
```

Open `.env` and set the three required secrets:

```bash
# On Linux/macOS/WSL:
openssl rand -hex 32   # run three times, once per value
```

```dotenv
POSTGRES_PASSWORD=<first output>
JWT_SECRET=<second output>
ENCRYPTION_KEY=<third output>
```

Then:

```bash
docker compose up -d --build
```

First boot builds the frontend and backend, starts Postgres, pushes the Prisma schema automatically (`RUN_MIGRATIONS_ON_BOOT=true` in Compose), and starts the API. Give it a couple of minutes on the first build; watch progress with `docker compose logs -f app`.

Verify:

```bash
curl http://localhost:3000/api/health
```

Open `http://localhost:3000` (or your domain), click **Sign up**, and create your account. Because `ALLOW_SIGNUP=first-user` and no users exist yet, the first account is created, auto-verified, and — since no admin exists — promoted to admin at signup (`ADMIN_BOOTSTRAP=true`; the oldest account is promoted when it signs up). Signups then close automatically, so nobody else can register.

### What Compose gives you

- `db` — `postgres:16-alpine`, data in the `fynd_pgdata` named volume.
- `app` — built from `./Dockerfile`, runs as non-root user `node` (uid 1000), serves the SPA and API on container port 3000, exposed on host port `${APP_PORT:-3000}`. Receipts are stored in `/app/uploads`, persisted in the `fynd_uploads` volume.
- Both restart with `unless-stopped`. `app` waits for the Postgres healthcheck before starting.

### Important: which variables Compose passes through

Compose forwards a **fixed list** of variables from the root `.env` into the `app` container (see `docker-compose.yml` → `app.environment`). That list is:

`DATABASE_URL` (built from `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB`), `JWT_SECRET`, `ENCRYPTION_KEY`, `APP_URL`, `FRONTEND_URL`, `PUBLIC_URL`, `ALLOWED_HOSTS`, `ALLOW_SIGNUP`, `ADMIN_BOOTSTRAP`, `RUN_MIGRATIONS_ON_BOOT`, `TRUST_PROXY`, `ALLOW_LOCAL_LLM`, `SMTP_REQUIRED`, `EMAIL_VERIFICATION_REQUIRED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `R2_ACCOUNT_ID`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

Any other variable (for example `HEALTH_DETAIL_SECRET`, `ADMIN_ALLOWED_IPS`, `LOG_LEVEL`, `RETENTION_*`, `MCP_DCR_*`, `GOOGLE_DRIVE_CALLBACK_URL`, `R2_KEY_PREFIX`, `EXPO_ACCESS_TOKEN`) is **ignored by Compose unless you add it to `docker-compose.yml`**. To set one, add a line under `app.environment`:

```yaml
      LOG_LEVEL: ${LOG_LEVEL:-info}
      HEALTH_DETAIL_SECRET: ${HEALTH_DETAIL_SECRET:-}
```

and put the value in `.env`. The full list of variables the app understands is in §4.

### Updating

```bash
git pull
docker compose up -d --build
```

The schema is re-synced on boot (`prisma db push`), and the data lives in the named volumes, so it survives rebuilds. Back up first anyway (§7).

### Stopping / wiping

```bash
docker compose down            # stop, keep data
docker compose down -v         # stop and DELETE the database and uploads volumes
```

---

## 4. Environment variable reference

Two files matter:

- **Repo-root `.env`** — read by `docker compose`. Only the variables listed in `docker-compose.yml` are passed through to the container.
- **`backend/.env`** — read by the Node process directly when you run it manually (`npm run dev`, `npm start`, `node dist/index.js`). `backend/.env.example` documents every variable with defaults.

The frontend and mobile app have their own tiny env files (§5).

### 4.1 Required

| Variable | What it is | How to get a value |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection string. **Compose builds this for you** from `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` as `postgresql://fynd:<password>@db:5432/fynd_money?schema=public`. | Manual runs only: `postgresql://USER:PASSWORD@HOST:5432/DBNAME?schema=public`. On Supabase/PgBouncer use the Transaction Pooler (port 6543) and append `?pgbouncer=true&connection_limit=5`. |
| `POSTGRES_PASSWORD` | Password for the bundled Postgres (Compose only). | `openssl rand -hex 32` (or `openssl rand -base64 24`). Compose refuses to start without it. |
| `JWT_SECRET` | Signs login sessions and admin step-up tokens. Must be ≥ 32 characters and not a placeholder. Changing it logs everyone out. | `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | AES-256-GCM key that encrypts stored AI provider keys and automation secrets. Required when `NODE_ENV=production` (which Compose sets). Must be ≥ 32 chars and **different** from `JWT_SECRET`. Losing it makes stored provider keys/automation secrets unreadable. | `openssl rand -hex 32` (a separate value) |

The startup validator (`backend/src/lib/env.ts`) fails closed in production if a secret is missing, weak, or looks like a placeholder (`your_super_secret`, `change_me`, `example`, `dev-secret`, …).

### 4.2 Identity and networking

| Variable | Default | What it does | What to set |
| --- | --- | --- | --- |
| `APP_URL` | `http://localhost:3000` (Compose) / `http://localhost:5173` (manual) | Origin used to build email verification and password-reset links. | Your public origin, e.g. `https://money.example.com` |
| `FRONTEND_URL` | same as above | Origin allowed by CORS. | Same public origin |
| `PUBLIC_URL` | same as above | Origin advertised to MCP clients (`.well-known` metadata) and OAuth callbacks; takes priority when deriving the Google redirect URI. | Same public origin |
| `ALLOWED_HOSTS` | empty | Comma-separated Host / X-Forwarded-Host allowlist trusted for link generation when multiple domains reach the app (`app.example.com,*.preview.example.com`). | Only if you serve more than one hostname |
| `TRUST_PROXY` | `1` (Compose) / `loopback` (unset) | How many reverse-proxy hops to trust for the client IP in `X-Forwarded-For`. `false`/`0` if the API is exposed directly. | `1` behind Caddy/Nginx; `0` if clients connect straight to the app |
| `TRUST_CF_HEADERS` | `false` | Honour `CF-Connecting-IP`. | `true` only when Cloudflare is in front of your proxy |
| `PORT` | `3000` (Compose) / `3005` (manual `.env.example`) | API listen port inside the container/process. | Leave it; change `APP_PORT` (host side) to publish on a different host port |
| `APP_PORT` | `3000` | Host port Compose publishes. | `3000`, or e.g. `8080` if 3000 is taken |
| `NODE_ENV` | `development` (manual) / `production` (Compose) | Production serves the built SPA, enforces secrets and blocks localhost LLM URLs. | `production` |

### 4.3 Accounts, signup and admin

| Variable | Default | What it does | Values |
| --- | --- | --- | --- |
| `ALLOW_SIGNUP` | `first-user` | Who can register. `first-user` = only the very first account, then signups close. `open` = anyone (shared instances). `closed` = no signups. Can be overridden at runtime in the admin panel. | `first-user` \| `open` \| `closed` |
| `ADMIN_BOOTSTRAP` | `true` | When an account signs up (or Google sign-in creates one) and the deployment has no admin yet, the oldest account is promoted once. Set `false` to provision admins only via CLI or the panel. | `true` \| `false` |
| `ADMIN_ALLOWED_IPS` | empty | Optional IP/CIDR fence for `/api/admin/*` (`10.0.0.0/8,203.0.113.7`). Empty = anywhere. Loopback always allowed. | e.g. your home IP |
| `EMAIL_VERIFICATION_REQUIRED` | blank → auto | Whether new accounts must click an email link. Blank means "on if SMTP is configured or signup is open; off otherwise". | `true` \| `false` \| blank |
| `SMTP_REQUIRED` | `false` | Fail closed if SMTP is missing. Intended for hosted multi-user servers. Leave `false` for a personal instance. | `false` |

### 4.4 Secrets, encryption and health

| Variable | Default | What it does | How to get it |
| --- | --- | --- | --- |
| `ENCRYPTION_KEY_ID` | `v1` | Label stamped on newly encrypted values so you can rotate keys. | Leave `v1`; bump when rotating |
| `ENCRYPTION_KEY_PREVIOUS` | empty | Old key(s) kept decrypt-only during rotation, format `oldId:oldKey,olderId:olderKey`. | Only during a rotation |
| `HEALTH_DETAIL_SECRET` | empty | When set, detailed `/api/health` output requires this value in `x-health-secret` (or an admin token). Unset = minimal health output for everyone. | `openssl rand -hex 32` |

### 4.5 Email (optional)

Without any of these, `first-user`/`closed` signups auto-verify, admin step-up uses your password, and password resets are done via CLI. With them, you get verification and password-reset emails.

| Variable | Default | What it does | Where to get it |
| --- | --- | --- | --- |
| `SMTP_HOST` | empty | Mail server hostname. Setting it is what turns SMTP on. | From your mail provider — see table below |
| `SMTP_PORT` | `587` | `587` uses STARTTLS; `465` uses implicit TLS (the code enables `secure` only on 465). | Provider docs |
| `SMTP_USER` | empty | SMTP username. Leave blank to send unauthenticated. | Provider dashboard |
| `SMTP_PASS` | empty | SMTP password / API key. | Provider dashboard |
| `SMTP_FROM` | `SMTP_USER` | From address, e.g. `fynd.money <noreply@example.com>`. Must be a sender your provider allows. | A domain or address you control |

Where to find SMTP credentials (pick one):

| Provider | Host / port | Where the credentials come from |
| --- | --- | --- |
| **Resend** | `smtp.resend.com`, 587 (user `resend`, pass = API key) | resend.com → API Keys (verify your domain first) |
| **Brevo** | `smtp-relay.brevo.com`, 587 | brevo.com → SMTP & API → SMTP credentials |
| **Postmark** | `smtp.postmarkapp.com`, 587 (user + pass = server token) | postmarkapp.com → Server → API Tokens |
| **Mailgun** | `smtp.mailgun.org`, 587 | Mailgun dashboard → Sending → Domain settings → SMTP credentials |
| **Amazon SES** | `email-smtp.<region>.amazonaws.com`, 587 | AWS console → SES → SMTP settings → Create SMTP credentials |
| **Gmail (personal)** | `smtp.gmail.com`, 587 | Google Account → Security → 2-Step Verification → App passwords (needs 2FA; limited volume) |
| **Local testing** | Mailpit / MailHog on `localhost:1025` | No credentials |

### 4.6 Google sign-in and Google Drive storage (optional)

| Variable | What it does | Where it comes from |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Enables "Continue with Google". | Google Cloud Console → APIs & Services → Credentials → *Create credentials* → OAuth client ID → **Web application** |
| `GOOGLE_CLIENT_SECRET` | Paired secret shown next to the client ID. | Same screen |
| `GOOGLE_CALLBACK_URL` | Overrides the computed redirect URI. Blank = derived from `PUBLIC_URL` (or the request origin). | Usually leave blank |
| `GOOGLE_DRIVE_CALLBACK_URL` | Separate redirect URI for the Drive storage connect flow. Blank = reuse the sign-in callback URI (`/api/auth/google/callback`). | Only needed if you registered a separate redirect URI for Drive |
| `ALLOWED_OAUTH_REDIRECTS` | Extra comma-separated redirect URIs allowed after OAuth (e.g. a native app scheme). | Optional |
| `ALLOW_DEV_OAUTH_REDIRECTS` | `true` allows `localhost` / `exp://` redirects in production. | `false`; only for testing |

Steps in the Google Cloud Console:

1. Create (or pick) a project → **APIs & Services → OAuth consent screen**; choose *External*, fill in app name and email, and add your own Google account under *Test users* if the app is in testing mode.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
3. Add one **Authorized redirect URI**: `https://money.example.com/api/auth/google/callback` — that is `<PUBLIC_URL>/api/auth/google/callback`. Sign-in and Google Drive receipt storage both go through it (the Drive connect flow starts at `/api/storage/google/start` and returns to the same callback). Only add a second URI and set `GOOGLE_DRIVE_CALLBACK_URL` if you deliberately register Drive as its own OAuth client.
4. Copy the Client ID and Client secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
5. For Google Drive receipt storage, also enable the **Google Drive API** in *APIs & Services → Library*.

### 4.7 Receipt / attachment storage

Default is local disk, which is fine for one person. Cloudflare R2 is optional.

| Variable | Default | What it does | Where to get it |
| --- | --- | --- | --- |
| `UPLOAD_DIR` | `/app/uploads` (Compose, on the `fynd_uploads` volume) | Directory for local-disk attachments when R2 is not configured. | Leave it |
| `R2_ACCOUNT_ID` | empty | Cloudflare account ID; the endpoint is derived as `https://<id>.r2.cloudflarestorage.com`. | Cloudflare dashboard → R2 → Account ID (or in the dashboard URL) |
| `R2_ENDPOINT` | derived | Explicit S3-compatible endpoint (override for non-R2 providers). | Optional |
| `R2_ACCESS_KEY_ID` | empty | R2 API token Access Key ID. | Cloudflare → R2 → *Manage R2 API Tokens* → Create token → Object Read & Write → scoped to your bucket |
| `R2_SECRET_ACCESS_KEY` | empty | Paired secret (shown once). | Same screen |
| `R2_BUCKET` | empty | Bucket name. R2 is only used when bucket, access key, secret and endpoint are all set. | Cloudflare → R2 → Create bucket (e.g. `fynd-receipts`) |
| `R2_KEY_PREFIX` | `attachments` | Key prefix inside the bucket. | Leave default |

If R2 is only partially configured the app silently falls back to local disk.

### 4.8 AI, automation and push

| Variable | Default | What it does | Where to get it |
| --- | --- | --- | --- |
| `ALLOW_LOCAL_LLM` | `false` | In production, permits custom OpenAI-compatible LLM base URLs on `localhost`/`127.0.0.1` (e.g. Ollama on the same host). | `true` if you run Ollama locally and reach it from the container |
| `EXPO_ACCESS_TOKEN` | empty | Expo push access token, only if "Enhanced Push Security" is enabled on the Expo project. | expo.dev → account → Access tokens |
| `BUDGET_ALERT_DEBOUNCE_MS` | `1500` | Quiet window so a burst of postings sends one budget alert. | Leave default |
| `FINSCRIPT_MAX_WORKERS` | `4` | Max FinScript worker threads per process (formula engine). | Lower on a 1-vCPU box if you like |
| `FINSCRIPT_TIMEOUT_MS` | `2000` | Per-script timeout for FinScript. | Leave default |

User-facing AI provider keys (OpenAI, Anthropic, etc.) are **not** environment variables — each user enters their own in the app under Settings → AI, and they are encrypted with `ENCRYPTION_KEY`.

### 4.9 MCP server

| Variable | Default | What it does |
| --- | --- | --- |
| `MCP_DCR_ENABLED` | `true` | Public Dynamic Client Registration for MCP OAuth (ChatGPT etc. can self-register). `false` = pre-register clients in Settings → Connect AI. |
| `MCP_DCR_MAX_CLIENTS` | `500` | Cap on dynamically registered MCP clients. |
| `MCP_DCR_RATE_LIMIT` | `20` | Registrations allowed per window per IP. |
| `PUBLIC_API_CATALOG` | `false` | `true` exposes unauthenticated `GET /api/catalog/routes` in production. Leave off. |

### 4.10 Database tuning and retention

These have sensible defaults; you only need them if you are tuning or trimming data.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PRISMA_CONNECTION_LIMIT` | `5` | Prisma connection pool size. |
| `PRISMA_POOL_TIMEOUT` | `10` | Seconds to wait for a pooled connection. |
| `PGBOSS_POOL_MAX` | `2` | pg-boss job queue pool size. |
| `PGBOSS_SUPERVISE_INTERVAL_SECONDS` | `300` | Job queue supervision interval. |
| `PGBOSS_MAINTENANCE_INTERVAL_SECONDS` | `3600` | Job queue maintenance interval. |
| `PGBOSS_DELETE_AFTER_SECONDS` | `1800` | How long completed jobs are kept before archiving. |
| `PGBOSS_RETENTION_SECONDS` | `259200` | Archived job retention (3 days). |
| `RETENTION_TRANSACTION_HISTORY_DAYS` | `60` | Days of transaction edit history kept (0 = keep forever). |
| `RETENTION_MCP_AUDIT_DAYS` | `30` | Days of MCP tool-call audit rows kept. |
| `RETENTION_AUTOMATION_RUN_DAYS` | `30` | Days of automation run logs kept. |
| `RETENTION_NOTIFICATION_DAYS` | `30` | Days of read notifications kept. |
| `RETENTION_UNREAD_NOTIFICATION_DAYS` | `90` | Days of unread notifications kept. |
| `RETENTION_SESSION_DAYS` | `30` | Days after which expired sessions are removed. |
| `RETENTION_TRASH_DAYS` | `60` | Days deleted transactions stay in trash. |
| `RETENTION_OAUTH_DAYS` | `7` | Days expired OAuth codes/tokens are kept. |
| `RETENTION_DAILY_SNAPSHOT_DAYS` | `90` | Days of daily net-worth snapshots kept. |

### 4.11 Operations

| Variable | Default | What it does |
| --- | --- | --- |
| `LOG_LEVEL` | `info` | `trace` / `debug` / `info` / `warn` / `error` / `fatal`. |
| `APP_VERSION` | empty | Version string shown in the admin panel. Set by release pipelines; optional. |
| `RUN_MIGRATIONS_ON_BOOT` | `true` in Compose, `false` otherwise | Runs `prisma db push --skip-generate` at startup. Keep `true` for a single replica; if you run several, set `false` and run it once as a release step. |
| `RUN_WORKER_INLINE` | `true` | Runs the job worker inside the API process. For horizontal scaling set `false` and run `node dist/worker.js` as a separate process/replica. |
| `REQUEST_TIMEOUT_MS` | `30000` | Max time to receive a complete request. |
| `HEADERS_TIMEOUT_MS` | `35000` | Max time to receive request headers. |

---

## 5. Frontend and mobile env vars

| App | File | Variable | Value |
| --- | --- | --- | --- |
| **Web (Vite)** | `frontend/.env` | `VITE_API_URL` | `/api` when the web app and API share an origin (the Docker image, or local dev with the Vite proxy). Only set an absolute URL like `https://api.example.com/api` if you host the API separately — and then set `FRONTEND_URL` on the backend to the web origin. Dev-server only: `VITE_ALLOWED_HOSTS` (extra comma-separated hostnames the Vite dev server accepts) and `VITE_DEV_HOST` (bind address, default `127.0.0.1`). |
| **Mobile (Expo)** | `mobile/.env` | `EXPO_PUBLIC_API_URL` | `https://money.example.com/api` for a native build against your server. For running on a physical phone against a dev machine, use the machine's LAN IP (`http://192.168.1.20:3005/api`), not `localhost`. |

Neither value is a secret; both are baked into the built client.

You do **not** need to run the frontend separately when using the Docker image — the API serves the built SPA. Running `frontend` manually is only for development (`npm run dev` → `http://localhost:5173`, proxying `/api` and `/mcp` to `http://localhost:3005`).

---

## 6. Manual setup (without Docker Compose)

**Prerequisites:** Node.js 20+, npm 10+, PostgreSQL 15+, and a C compiler toolchain for `npm install` (some native modules build on install).

### 6.1 Database

Create a database and a user:

```bash
# Local Postgres:
createdb fynd_money
# or, quick throwaway Postgres in Docker:
docker run -d --name fynd-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fynd_money -p 5432:5432 postgres:16
```

### 6.2 Backend

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env`. At minimum:

```dotenv
NODE_ENV=production
PORT=3005
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/fynd_money?schema=public
JWT_SECRET=<openssl rand -hex 32>
ENCRYPTION_KEY=<a different openssl rand -hex 32>
APP_URL=https://money.example.com
FRONTEND_URL=https://money.example.com
PUBLIC_URL=https://money.example.com
ALLOW_SIGNUP=first-user
ADMIN_BOOTSTRAP=true
RUN_MIGRATIONS_ON_BOOT=false
TRUST_PROXY=1
```

Sync the schema and build:

```bash
npx prisma generate
npx prisma db push --skip-generate
npm run build
node dist/index.js
```

### 6.3 Frontend

```bash
cd frontend
npm install
echo "VITE_API_URL=/api" > .env    # only needed if you changed the default
npm run build                      # outputs frontend/dist
```

Serve `frontend/dist` with a static server (or Caddy/Nginx) and proxy `/api`, `/mcp`, `/.well-known/`, `/health` to `http://127.0.0.1:3005`. A single Caddyfile can do both:

```caddyfile
money.example.com {
    handle /api/* {
        reverse_proxy 127.0.0.1:3005
    }
    handle /mcp* {
        reverse_proxy 127.0.0.1:3005
    }
    handle /health {
        reverse_proxy 127.0.0.1:3005
    }
    handle /.well-known/* {
        reverse_proxy 127.0.0.1:3005
    }
    handle {
        root * /srv/fynd/frontend/dist
        try_files {path} /index.html
        file_server
    }
}
```

Simpler alternative: build the frontend with `VITE_API_URL=https://api.example.com/api`, set `FRONTEND_URL` on the backend to the web origin, and host the two on separate subdomains.

### 6.4 Run it as a service

Keep the API running with systemd (or pm2):

```ini
# /etc/systemd/system/fynd.service
[Unit]
Description=fynd.money API
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/fynd/backend
EnvironmentFile=/opt/fynd/backend/.env
ExecStart=/usr/bin/node dist/index.js
Restart=always
User=fynd
Group=fynd

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now fynd
```

If you run the backend as a non-root user, make sure the uploads directory exists and is writable by that user (`UPLOAD_DIR=/opt/fynd/uploads`).

When running the Docker image yourself (not via Compose), mount a volume for uploads and, if the volume is a bind mount, make it owned by uid 1000:

```bash
docker run -d --name fynd --env-file .env -p 3000:3000 -v fynd_uploads:/app/uploads fynd
sudo chown -R 1000:1000 /path/to/bind-mounted-uploads
```

---

## 7. After the first account: admin, recovery and backups

### Admin panel

Open `/admin`. The first account is the admin. From there you can see users, sessions, storage usage, request metrics and server health, and change runtime settings (signup mode, maintenance mode). See [docs/admin.md](admin.md) for details. Privileged writes ask for a step-up confirmation (your password, or an emailed 6-digit code — without SMTP, use the password).

From the CLI:

```bash
# manual install (from backend/):
cd backend && npx tsx scripts/set-admin-role.ts someone@example.com ADMIN

# inside the container the script is at /app/scripts, but tsx is a dev dependency that the
# production image prunes, so let npx fetch it once (needs outbound network):
docker compose exec app npx --yes tsx scripts/set-admin-role.ts someone@example.com ADMIN
```

Pass `USER` to demote. The last admin cannot be removed. If you have an admin account already, promoting and demoting from `/admin` → Users is easier and audited the same way.

### Resetting a password without email

```bash
docker compose exec app node scripts/reset-password.mjs you@example.com "new-strong-password"
```

### Adding more users

- **One person, multiple devices:** just sign in on each device; it's the same account.
- **A few people (family/household):** open `/admin` → Settings → signup mode `open` (or set `ALLOW_SIGNUP=open`). Without SMTP and with `open`, email verification is enabled by default and new signups won't be able to verify — either configure SMTP, or set `EMAIL_VERIFICATION_REQUIRED=false` explicitly if you accept unverified accounts.
- **Locked down:** `ALLOW_SIGNUP=closed`; promote or create accounts with the admin panel / CLI.

### Health checks

| Endpoint | Purpose |
| --- | --- |
| `/health` or `/api/health` | Liveness + readiness summary; used by the Docker healthcheck and the Compose `curl` check |
| `/api/health/live` | Process is up |
| `/api/health/ready` | Database reachable and ready to serve |

Detailed output requires `x-health-secret: <HEALTH_DETAIL_SECRET>` (or an admin bearer token).

### Backups

Everything persistent is in two places: Postgres and the uploads directory.

```bash
# Postgres — run nightly from cron:
docker compose exec -T db pg_dump -U fynd fynd_money | gzip > /backups/fynd-$(date +%F).sql.gz
# (use your POSTGRES_USER / POSTGRES_DB if you changed them)

# Uploads (local attachment storage):
docker run --rm -v fintrackweb_fynd_uploads:/data -v /backups:/backup alpine \
  tar czf /backup/fynd-uploads-$(date +%F).tar.gz -C /data .
```

The volume name prefix is the project folder name — confirm with `docker volume ls`. If you use R2 for attachments, only the database needs backing up. Keep a copy of your `.env` (it holds `ENCRYPTION_KEY`, without which encrypted AI keys and automation secrets cannot be restored) somewhere safe, separately from the database backups.

Restore:

```bash
gunzip -c /backups/fynd-2026-01-31.sql.gz | docker compose exec -T db psql -U fynd -d fynd_money
```

---

## 8. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `docker compose up` exits with `Set JWT_SECRET ... in .env` | The required variable is missing from the root `.env`. |
| App container exits at startup with `CRITICAL: Weak JWT_SECRET` / `Weak ENCRYPTION_KEY` / `Missing required environment variable` | Secret is under 32 chars, matches a placeholder pattern (`example`, `change_me`, …), or is absent. Regenerate with `openssl rand -hex 32`; in production `ENCRYPTION_KEY` is required and must be distinct from `JWT_SECRET`. Check `docker compose logs app`. |
| Login works, but the page shows "Failed to fetch" on every action | `FRONTEND_URL` doesn't match the origin you opened the site on (CORS). Set it to the exact scheme + host (+ port). |
| Password-reset / verification links point at `localhost` | `APP_URL` / `PUBLIC_URL` still have the default value. |
| "Too many requests" for everyone at once behind a proxy | `TRUST_PROXY` is `false`/wrong so the limiter sees the proxy's IP. Set `TRUST_PROXY=1` (or `TRUST_CF_HEADERS=true` behind Cloudflare). |
| `ALLOWED_HOSTS` rejects requests / OAuth redirects go to the wrong host | Your hostname isn't in the allowlist, or is not the origin in `PUBLIC_URL`. |
| Google sign-in button missing | `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` not both set. |
| Google sign-in fails with `redirect_uri_mismatch` | The Authorized redirect URI in Google Cloud Console must be exactly `<PUBLIC_URL>/api/auth/google/callback`. |
| New signups stuck "unverified" | Signup mode is `open` without SMTP configured. Configure SMTP or set `EMAIL_VERIFICATION_REQUIRED=false`. |
| Uploaded receipts disappear after redeploy | `/app/uploads` isn't on a persistent volume. Use the Compose `fynd_uploads` volume or a bind mount with uid 1000 ownership. |
| Ollama / local LLM URL rejected in production | Set `ALLOW_LOCAL_LLM=true`. |
| Worker jobs not running after scaling out | Only one process should run the worker. Keep `RUN_WORKER_INLINE=true` on one replica, or set it `false` everywhere and run `node dist/worker.js`. |
| Schema out of date after upgrade | `RUN_MIGRATIONS_ON_BOOT=false` — run `npx prisma db push --skip-generate` (or `docker compose exec app npx prisma db push --skip-generate`). |

More FAQ and the in-app version of this guide are at `/guide` once the instance is running.
