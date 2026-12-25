# Google Play Store Publishing Guide

This document summarizes what is configured in the `mobile/` codebase for publishing **fynd.money** (`money.fynd.app`) to Google Play, plus the manual console declarations, assets, and review notes needed in Play Console.

## 1. Build command for Google Play

Google Play requires new apps and updates (since August 31, 2026) to target **Android 16 (API level 36)**. [`mobile/app.json`](../mobile/app.json) is configured with `compileSdkVersion: 36`, `targetSdkVersion: 36`, and `buildToolsVersion: "36.0.0"`, and explicitly blocks `QUERY_ALL_PACKAGES` plus legacy storage/phone/foreground-service permissions.

Build the production Android App Bundle (`.aab`) with optional opt-in notification capture enabled (default):

```bash
cd mobile
npx eas build --profile production --platform android
```

Or run the **Android App APK Build** GitHub Action (`workflow_dispatch`) with `buildType: prod-aab` (it automatically builds `arm64-v8a,armeabi-v7a` for Play Store bundles).

### Fallback build without Notification Listener

If Google Play review ever rejects `BIND_NOTIFICATION_LISTENER_SERVICE`, rebuild with `PLAY_STORE_SAFE=true` and resubmit with a bumped `versionCode`:

```bash
cd mobile
PLAY_STORE_SAFE=true npx eas build --profile production --platform android
```

When `PLAY_STORE_SAFE=true` (or `DISABLE_NOTIFICATION_LISTENER=true`) is set, [`mobile/plugins/withAndroidNotificationListener.js`](../mobile/plugins/withAndroidNotificationListener.js) injects `tools:node="remove"` for:

- `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`
- `com.lesimoes.androidnotificationlistener.RNAndroidNotificationListener`
- `com.lesimoes.androidnotificationlistener.RNAndroidNotificationListenerHeadlessJsTaskService`

> Verify the merged manifest inside the generated `.aab` before uploading: confirm `QUERY_ALL_PACKAGES`, `FOREGROUND_SERVICE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, and `READ_PHONE_STATE` are absent.

## 2. Permissions in store builds

Verified from `mobile/app.json` and plugins:

| Permission / Feature | Purpose | Optional? |
| --- | --- | --- |
| `INTERNET` | Sync with `fynd.money` (or a self-hosted server), market prices, and BYOK AI requests | Used only in Server Mode / AI / price lookup |
| `CAMERA` | Photograph receipts and bills to attach or scan | Yes (prompted at runtime) |
| `POST_NOTIFICATIONS` | Local bill reminders, draft alerts, and push notifications | Yes (Android 13+ runtime prompt) |
| `USE_BIOMETRIC` / `USE_FINGERPRINT` | Optional biometric app lock | Yes (user toggle in Settings) |
| `VIBRATE` | Subtle haptic feedback | Yes (can be turned off in Settings) |
| `BIND_NOTIFICATION_LISTENER_SERVICE` | Optional payment-alert transaction drafting for user-selected apps only (with in-app prominent disclosure and default OTP/PIN/CVV safety filter). Omitted in `PLAY_STORE_SAFE=true` builds. | Yes (off by default) |
| `ACTION_SEND` / `SEND_MULTIPLE` / `PROCESS_TEXT` | User-initiated "Share to fynd.money" bottom sheet for receipts & payment text | Yes (user initiates from Share sheet) |
| `<queries>` intents (`https`, `upi`, `smsto`) | Scoped package visibility without `QUERY_ALL_PACKAGES` | Automatic |
| `android:allowBackup="false"` | Prevents unencrypted Android Auto Backup of local SQLCipher / session files | Always on |

## 3. Required public URLs in Play Console

Host these routes at `https://fynd.money` (wired in `frontend/src/App.tsx`):

- **Privacy Policy URL**: `https://fynd.money/privacy`
- **Terms of Service URL**: `https://fynd.money/terms`
- **Delete Account URL**: `https://fynd.money/delete-account`

## 4. Store listing assets to prepare

| Asset | Requirements |
| --- | --- |
| **App name** | Max 30 chars (`fynd.money`) |
| **Short description** | Max 80 chars |
| **Full description** | Max 4,000 chars (describe Local Mode, Server Mode, BYOK AI, and optional opt-in notification drafting; do not claim banking/lending/investment advice) |
| **App icon** | 512 × 512 px PNG (32-bit, max 1 MB) |
| **Feature graphic** | 1024 × 500 px PNG or JPEG (no alpha, max 15 MB) |
| **Phone screenshots** | 2–8 screenshots (recommended 1080 × 1920 or 1080 × 2400) |
| **Contact email & site** | `admin@fynd.money`, `https://fynd.money` |

## 5. Play Console Data Safety summary

| Category | Collected in Hosted Mode | Collected in Local-Only Mode | Shared with third parties? | Purpose |
| --- | --- | --- | --- | --- |
| Name & email address | Yes (account registration / Google Sign-In) | No | No | Account management & auth emails |
| Financial info (accounts, entries, budgets, debts, investments, tax profile) | Yes (stored per user on server) | No (encrypted on-device SQLCipher DB) | Only when user explicitly calls BYOK AI provider or configured storage (Google Drive / Telegram / R2) | App functionality |
| Notification text (selected payment apps only, opt-in) | Only when user enables Notification Capture & processes an alert into a draft | Processed locally / sent only to user's configured BYOK AI provider | Only to user's chosen BYOK AI provider when drafting | App functionality |
| Photos / receipts | Yes (only when uploaded/attached) | Stored locally | Sent to user's chosen AI provider (BYOK) when scanning, or chosen storage backend | App functionality |
| App activity / diagnostics | Server request metrics & optional MCP audit logs (no IPs/user IDs in minute rollups) | No | No | Security & diagnostics |
| Advertising ID / third-party analytics / crash SDKs | No | No | No | None |

Security practices to declare:
- **Data encrypted in transit**: Yes (HTTPS / TLS).
- **Users can request data deletion**: Yes - in-app (`Settings → Account → Delete account`, OTP-verified) and via `https://fynd.money/delete-account` / `admin@fynd.money`.
- **Passwords & refresh tokens**: Hashed (bcrypt cost 12 for passwords; SHA-256 hashed rotating refresh tokens).
- **Sensitive user credentials (AI BYOK keys, storage credentials)**: Encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).

## 6. Reviewer notes template (App access)

Paste this in Play Console **App content → App access** (along with a dedicated test email/password without 2FA if testing Server Mode):

> You can test the app immediately without creating an account by choosing **Local Mode**, or sign in to Server Mode using the test credentials provided.
>
> **Notification Access (`BIND_NOTIFICATION_LISTENER_SERVICE`)** is completely optional and turned off by default. It is used solely to draft expense entries from user-selected payment/bank apps after an explicit in-app prominent disclosure (`Automation → Alert Apps`). Unselected apps are ignored, sensitive alerts (OTP, PIN, CVV, passcode, 2FA) are blocked by default before queueing/logging/AI processing, and data is never sold or used for ads. Users can skip Notification Access and use Share to fynd.money or manual entry instead.

## 7. Pre-submission checklist

- [ ] Confirm `targetSdkVersion` is `36` and `.aab` builds cleanly with Play upload signing enabled.
- [ ] Verify the merged manifest inside the `.aab` contains no `QUERY_ALL_PACKAGES`, `FOREGROUND_SERVICE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, or `READ_PHONE_STATE`.
- [ ] Confirm `https://fynd.money/privacy`, `/terms`, and `/delete-account` return HTTP 200 publicly and match the built app.
- [ ] Add both the **upload key SHA-1** and **Play App Signing SHA-1** to Google Cloud Console OAuth credentials if using Google Sign-In.
- [ ] Check Play Console for **16 KB page-size** alignment warnings after uploading to Internal testing.
- [ ] Test **Local Mode** (fresh install, no account) and **Server Mode** (email login, Google Sign-In, Share sheet, receipt camera, biometric lock, optional notification disclosure, account deletion) on a physical Android device.
- [ ] Provide a test reviewer account + reviewer notes in Play Console **App access**.
- [ ] For **new personal developer accounts** (created after Nov 13, 2023), complete Closed testing with at least **12 opted-in testers for 14 continuous days** before applying for Production access.
- [ ] Confirm content rating questionnaire (Finance / Personal budgeting, no gambling, no crypto/stock trading execution, no lending/credit brokerage).
