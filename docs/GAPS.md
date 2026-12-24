# Gaps and mismatches found while writing the guide

Log kept while rebuilding `/guide` from the code on 2026-12-24. "Fixed" means the change was limited to the guide page, its content, its components or its navigation link. Anything else is logged only.

## Leftover "FinTrack" text in the UI

Searched `frontend/src`, `frontend/index.html`, `frontend/public`, `mobile/app`, `mobile/src` and `backend/src` (case-insensitive).

| Where | What | Visible to users | Action |
| --- | --- | --- | --- |
| `mobile/src/services/notificationFilter.ts:92` | `'com.fintrack.mobile'` in the ignored-package set | No (internal identifier) | Left as a code identifier. Harmless if the old package is never installed; it does not appear in any screen. |
| `frontend/src/lib/page-meta.ts:5` | `REPO_URL = 'https://github.com/subinps/fintrack'` | The URL appears in the footer source-code link on public pages | Left as a repository identifier, per instructions. The GitHub repository itself still uses the old name. |
| This guide, `what-is-fynd-money` FAQ | One sentence explaining the product is now called Fynd.Money while the repository keeps its old name | Yes (intentional) | Written on purpose so a long-time user is not confused. |

No other "FinTrack" text was found in UI copy. The site wordmark and the `SITE_NAME` constant still display lowercase **fynd.money** (for example `frontend/src/lib/page-meta.ts` titles); the guide uses **Fynd.Money** as requested, and the other public pages were left unchanged.

## Mismatches between older notes and the code

| Older text | What the code does | Action |
| --- | --- | --- |
| `page-meta.ts` descriptions for `/guide`, `/docs` and `/faq` mentioned "Share to fynd.money", "Muse AI", "email-to-draft workflows" and lowercase fynd.money | No email-to-draft workflow exists in the backend or frontend (no inbound email, IMAP or email-draft route). "Share to Fynd.Money" is an Android-only phone feature. Muse only appears as one named client in Connect AI copy | Fixed: descriptions rewritten for the new guide. |
| `EditorialShell.tsx` footer link "Connect AI (MCP)" pointed to `/guide#what-is-mcp` | No section had that id, so the link landed at the top of the guide | Fixed: now points to `/guide#mcp`, and `/guide` scrolls to the hash after the lazy page renders. |
| The previous `/guide` content was a single hand-built page with its own simple accordion | The route now uses the existing editorial design system: `GuideShell`, `GuideSection`, `search.ts`, `guide.css` and `docs/INVENTORY.md` | Replaced within the guide page. |

## Fixed during PR #16 merge review (2026-12-24)

- **AI provider order:** Updated `/guide` and `docs/INVENTORY.md` to match `main` — Google Gemini (`gemini-3.8-flash` / `gemini-3.5-flash-lite`) is the recommended default, followed by OpenRouter (`openrouter/free`), NVIDIA NIM, OpenAI, Anthropic Claude, and multiple named custom OpenAI-compatible providers. Removed rough phrasing (`"(Groq was seen among the presets)"`).
- **Mobile MCP management:** Corrected `/guide#mcp` and `docs/INVENTORY.md` — `mobile/app/connect-ai.tsx` supports creating, editing, revoking, and deleting MCP tokens, Compact/Full mode, 14 feature packs, account allow-list, Never expires, and step-up verification in cloud mode (on-device local mode has no server MCP endpoint).
- **Guide polish:** Fixed the `"switch 0–N audit logging"` typo, added Muse AI 24/7 connector guidance, documented Compact mode (`16` core tools + `find_tools`/`call_tool` = `18`), dynamic category/account budget lines, and silent live receipt-share progress notifications (with expandable error details and Copy/Share error).
- **Canonical API URL:** Aligned `mobile/eas.json`, `.github/workflows/apk-build.yml`, and `.github/workflows/mobile-ota.yml` to `https://fynd.money/api` (avoiding the HTTP `302` from `www.fynd.money`).

## Product gaps and bugs logged, not changed

1. **Share intent and notification capture are Android-only.** Inventory confirms `mobile/src/services/shareIntent.ts`, `mobile/src/services/shareStatusNotifications.ts`, and the notification listener plugin are Android features. The iPhone app does not have them; the guide states this.
2. **Widgets are Android-only.** The guide lists home-screen widgets as Android.
3. **Old package name in the mobile ignore list.** `com.fintrack.mobile` remains in `notificationFilter.ts:92`; it is dead weight after the rename but not user-visible.
4. **Repository link still uses the old name.** Footer and README link to `github.com/subinps/fintrack`; renaming the repository or `REPO_URL` would change a tested constant (`frontend/src/lib/__tests__/page-meta.test.ts` asserts it). Left for the owner to decide.
5. **Brand casing is split.** The site uses lowercase `fynd.money` in titles, wordmark and metadata while the product name used in the guide and request is `Fynd.Money`. Changing the wordmark and metadata was outside the guide page.
6. **Two branches of self-hosting docs.** `README.md` uses `npx prisma db push` while the production checklist also mentions migrations; the guide follows the README quick start and notes the multi-replica setting.
7. **Guessed endpoints, corrected.** Early developer notes in the new content listed routes that do not exist (`/api/debts`, `/api/imports`, `/api/user-data`). They were checked against `backend/src/index.ts` and the route files and corrected to `/api/loans`, `/api/import`, `/api/user`, `/api/reconciliation/:accountId/*`, `/api/automations/finscript/eval`, `/api/automations/hooks/:id`, `/api/ai/*` and `/api/mcp/*`.
8. **Screenshot placeholders are not used.** `GuideSection` can render a screenshot `figure`, but the guide has no real product screenshots checked in, so no `figure` is set and no placeholder box can appear. If real captures are added later under `public/guide/`, they can be attached to features with alt text.

## Not in the guide because it is not a product feature for end users

- Admin console details beyond a one-line mention under self-hosting (`docs/admin.md` covers operator tasks).
- Internal retention sweeps and pg-boss tuning are referenced only as `RETENTION_*` settings on the self-hosting page.
- The public REST API reference has its own page (`/api-docs`); the guide links to concepts and only lists representative endpoints in "For developers" blocks.
