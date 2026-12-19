# Google Play Store Publishing Guide

This document summarizes what is verified in the `mobile/` codebase for publishing **fynd.money** (`money.fynd.app`) to Google Play, plus the manual console declarations you must complete in Play Console.

## 1. Build command for Google Play

The optional Android notification listener (`NotificationListenerService`) can trigger Play Protect / Play Console policy reviews if bundled unconditionally. Build Play Store bundles with `PLAY_STORE_SAFE=true`:

```bash
cd mobile
PLAY_STORE_SAFE=true npx eas build --profile production --platform android
```

When `PLAY_STORE_SAFE=true` (or `DISABLE_NOTIFICATION_LISTENER=true`) is set, [`mobile/plugins/withAndroidNotificationListener.js`](../mobile/plugins/withAndroidNotificationListener.js) injects `tools:node="remove"` for:

- `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`
- `com.lesimoes.androidnotificationlistener.RNAndroidNotificationListener`
- `com.lesimoes.androidnotificationlistener.RNAndroidNotificationListenerHeadlessJsTaskService`

> Verify the merged manifest inside the generated `.aab` before uploading: confirm `BIND_NOTIFICATION_LISTENER_SERVICE`, `QUERY_ALL_PACKAGES`, `FOREGROUND_SERVICE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, and `READ_PHONE_STATE` are absent.

## 2. Permissions in store builds

Verified from `mobile/app.json` and `mobile/android/app/src/main/AndroidManifest.xml`:

| Permission / Feature | Purpose | Optional? |
| --- | --- | --- |
| `INTERNET` | Sync with `fynd.money` (or your self-hosted server), market prices, and BYOK AI requests | Used only in Server Mode / AI / price lookup |
| `CAMERA` | Photograph receipts and bills to attach or scan | Yes (prompted at runtime) |
| `POST_NOTIFICATIONS` | Local bill reminders, draft alerts, and push notifications | Yes (Android 13+ runtime prompt) |
| `USE_BIOMETRIC` / `USE_FINGERPRINT` | Optional biometric app lock | Yes (user toggle in Settings) |
| `VIBRATE` | Subtle haptic feedback | Yes (can be turned off in Settings) |
| `ACTION_SEND` / `SEND_MULTIPLE` / `PROCESS_TEXT` | User-initiated "Share to fynd.money" bottom sheet for receipts & payment text | Yes (user initiates from Share sheet) |
| `<queries>` intents (`https`, `upi`, `smsto`) | Scoped package visibility without `QUERY_ALL_PACKAGES` | Automatic |
| `android:allowBackup="false"` | Prevents unencrypted Android Auto Backup of local SQLCipher / session files | Always on |

## 3. Required public URLs in Play Console

Host these routes at `https://fynd.money` (already wired in `frontend/src/App.tsx`):

- **Privacy Policy URL**: `https://fynd.money/privacy`
- **Terms of Service URL**: `https://fynd.money/terms`
- **Delete Account URL**: `https://fynd.money/delete-account`

## 4. Play Console Data Safety summary (verify before submitting)

| Category | Collected in Hosted Mode | Collected in Local-Only Mode | Shared with third parties? | Purpose |
| --- | --- | --- | --- | --- |
| Name & email address | Yes (account registration / Google Sign-In) | No | No | Account management & auth emails |
| Financial info (accounts, entries, budgets, debts, investments, tax profile) | Yes (stored per user on server) | No (encrypted on-device SQLCipher DB) | Only when user explicitly calls BYOK AI provider or configured storage (Google Drive / Telegram / R2) | App functionality |
| Photos / receipts | Yes (only when uploaded/attached) | Stored locally | Sent to user's chosen AI provider (BYOK) when scanning, or chosen storage backend | App functionality |
| App activity / diagnostics | Server request metrics & optional MCP audit logs (no IPs/user IDs in minute rollups) | No | No | Security & diagnostics |
| Advertising ID / third-party analytics / crash SDKs | No | No | No | None |

Security practices to declare:
- **Data encrypted in transit**: Yes (HTTPS / TLS).
- **Users can request data deletion**: Yes — in-app (`Settings → Account → Delete account`, OTP-verified) and via `https://fynd.money/delete-account` / `mail@fynd.money`.
- **Passwords & refresh tokens**: Hashed (bcrypt cost 12 for passwords; SHA-256 hashed rotating refresh tokens).
- **Sensitive user credentials (AI BYOK keys, storage credentials)**: Encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).

## 5. Pre-submission checklist

- [ ] Confirm `PLAY_STORE_SAFE=true` AAB merged manifest contains no blocked permissions.
- [ ] Test **Local Mode** (fresh install, no account) and **Server Mode** (email login, Google Sign-In, Share sheet, receipt camera, biometric lock, account deletion) on a physical Android device.
- [ ] Confirm `https://fynd.money/privacy`, `/terms`, and `/delete-account` return HTTP 200 publicly.
- [ ] Provide a test reviewer account (or clear instructions for Local Mode) in Play Console **App access**.
- [ ] Review Privacy Policy and Terms with qualified legal counsel for your target jurisdictions (especially India's DPDP Act / GDPR if serving international users).
- [ ] Confirm content rating questionnaire (Finance / Personal budgeting, no gambling, no crypto trading execution, no lending/credit brokerage).
