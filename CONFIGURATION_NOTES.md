# Configuration Notes (`fynd.money`)

This guide explains the security-relevant environment variables and defaults for self-hosting `fynd.money`.

## Core Secrets & At-Rest Encryption

| Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `JWT_SECRET` | **Required** | Signs access tokens and HMAC-derived refresh / split-invite subkeys. Must be at least 32 random bytes (`openssl rand -hex 32`) in production. |
| `ENCRYPTION_KEY` | **Required in production** | Dedicated key (32+ random bytes, distinct from `JWT_SECRET`) used via HKDF-SHA256 for AES-256-GCM encryption of synced user AI provider keys (`User.aiConfigEncrypted`) and automation webhook secrets (`Automation.encryptedSecrets`). Startup fails closed if missing or weak in `NODE_ENV=production`. |

## Registration & Origin Hardening

| Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `ALLOW_SIGNUP` | `first-user` | Controls email/Google account creation: `first-user` lets you register the initial owner account and blocks subsequent signups (`403 SIGNUP_DISABLED`), `closed` blocks all new registrations, and `open` enables multi-user signups. |
| `APP_URL`, `FRONTEND_URL`, `PUBLIC_URL` | `http://localhost:5173` (dev) | Canonical public HTTPS origin used for email verification/reset links, CORS allowlisting, and OAuth/MCP metadata. Set all three explicitly in production. |
| `ALLOWED_HOSTS` | empty | Optional comma-separated list of trusted proxy hostnames or wildcard suffixes (e.g. `app.example.com,*.preview.example.com`). Unallowlisted `Host` and `X-Forwarded-Host` headers are never trusted when behind a reverse proxy. |
| `TRUST_PROXY` | `loopback` | Set to `1` behind a single reverse proxy (Nginx/Caddy/Traefik) or `false`/`0` if exposed directly so client IP headers (`X-Forwarded-For`, `CF-Connecting-IP`, `X-Real-IP`) cannot be spoofed. |

## OAuth Redirects & Outbound Network Access

| Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `ALLOW_DEV_OAUTH_REDIRECTS` | `false` | In `NODE_ENV=production`, `/api/auth/google/start` rejects `exp://`, `exps://`, and loopback `localhost`/`127.0.0.1` callback targets unless set to `true` (only for local Expo Go testing against a prod server). |
| `ALLOWED_OAUTH_REDIRECTS` | empty | Optional comma-separated extra redirect URIs allowed for Google OAuth callbacks. |
| `ALLOW_LOCAL_LLM` | `false` | Permits custom OpenAI-compatible AI provider URLs targeting `localhost`/`127.0.0.1` (for host-local Ollama) in `NODE_ENV=production`. Non-public/private/IMDS IPs remain blocked across custom LLMs and webhooks. |

## MCP Server, Discovery & Automation Limits

| Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `MCP_DCR_ENABLED` | `true` | Enables OAuth Dynamic Client Registration (`/register`, `/oauth/register`, `/mcp/register`). Set to `false` to disable unauthenticated client registration and issue static `ft_pat_` tokens in Settings instead. |
| `MCP_DCR_MAX_CLIENTS` | `500` | Maximum stored dynamically registered MCP OAuth clients before new registrations are throttled. Unused clients are pruned automatically by background retention sweeps. |
| `PUBLIC_API_CATALOG` | `false` | Keeps `GET /api/catalog/routes` authenticated in `NODE_ENV=production` unless explicitly set to `true`. |
| `FINSCRIPT_TIMEOUT_MS` | `2000` | Hard wall-clock limit (clamped `50..30000` ms) enforced via isolated Node `worker_threads` (`worker.terminate()`) and V8 heap limits (`64 MB` old-gen / `16 MB` young-gen) for every `#finScript` automation run and rehearsal. |

## Docker Container & Mobile Storage Defaults

| Setting / Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `RUN_MIGRATIONS_ON_BOOT` | `true` (Docker `CMD`) | Runs `npx prisma migrate deploy` when a single container boots. Set to `false` in multi-replica deployments and run `npx prisma migrate deploy` once as a pre-deploy step. |
| Container `USER` & `/app/uploads` | `node` (`uid 1000`) | The production image runs as non-root user `node` (`uid 1000`). If mounting local disk storage at `/app/uploads` instead of Cloudflare R2, ensure the host directory is writable by `uid 1000` (`chown -R 1000:1000 ./uploads`). |
| Mobile SQLite encryption | SQLCipher (`useSQLCipher: true`) | Local SQLite (`fynd_money.db`) is encrypted with a per-install 256-bit key stored in device `SecureStore` (`fynd_sqlcipher_key_v1`) with `android:allowBackup="false"`. If the database cannot be opened (missing/mismatched device key), the store logs a warning and resets cleanly. |
| Android Release Builds | R8 enabled, fail-closed signing | Release builds enable R8 minification + resource shrinking and fail unless upload keystore properties (`MYAPP_UPLOAD_STORE_FILE`, etc.) are provided (or `-PALLOW_DEBUG_RELEASE_SIGNING=true` is passed explicitly for unsigned test builds). |

## Admin Panel

| Variable | Default | Notes for Self-Hosters |
|---|---|---|
| `ADMIN_BOOTSTRAP` | `true` | On boot, if no account has `role = 'ADMIN'`, the oldest account is promoted once and the promotion is written to the audit log. Set to `false` to provision admins only through `npx tsx scripts/set-admin-role.ts <email> ADMIN`. |
| `ADMIN_ALLOWED_IPS` | empty | Comma-separated IPs or CIDR blocks allowed to reach `/api/admin/*` (e.g. `10.0.0.0/8,203.0.113.7`). Empty means no network fence. Loopback always passes, so a local reverse proxy is not locked out. Anything else answers `403 IP_NOT_ALLOWED`. |

Admin access is `role = 'ADMIN'` **and** `status = 'ACTIVE'`, re-read from the database on every request, so demoting an account takes effect immediately even with a valid JWT. Privileged writes (role changes, session revocation, account deletion, signup/maintenance-mode changes, forced retention) additionally require a step-up token: a password or emailed 6-digit code exchanged for a 5-minute `X-Admin-Step-Up` JWT. The panel is deliberately blind to financial data — user payloads exclude transactions, amounts, categories and AI conversation content. Full behaviour, routes and troubleshooting: [`docs/admin.md`](docs/admin.md).
