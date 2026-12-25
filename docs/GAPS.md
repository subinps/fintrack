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

- **AI provider order:** Updated `/guide` and `docs/INVENTORY.md` to match `main`, Google Gemini (`gemini-3.8-flash` / `gemini-3.5-flash-lite`) is the recommended default, followed by OpenRouter (`openrouter/free`), NVIDIA NIM, OpenAI, Anthropic Claude, and multiple named custom OpenAI-compatible providers. Removed rough phrasing (`"(Groq was seen among the presets)"`).
- **Mobile MCP management:** Corrected `/guide#mcp` and `docs/INVENTORY.md`, `mobile/app/connect-ai.tsx` supports creating, editing, revoking, and deleting MCP tokens, Compact/Full mode, 14 feature packs, account allow-list, Never expires, and step-up verification in cloud mode (on-device local mode has no server MCP endpoint).
- **Guide polish:** Fixed the `"switch 0–N audit logging"` typo, added Muse AI 24/7 connector guidance, documented Compact mode (`16` core tools + `find_tools`/`call_tool` = `18`), dynamic category/account budget lines, and silent live receipt-share progress notifications (with expandable error details and Copy/Share error).
- **Guide expansion (2026-12-24, follow-up):** Every section now has field-level procedures, setup walkthroughs and inline term links (automatic glossary links in `frontend/src/components/editorial/guide/terms.tsx`, plus per-client MCP setup blocks rendered from `setupSections` in `frontend/src/components/editorial/guide/types.ts`). Source checks made while expanding:
  - Predefined categories and which ones are locked now match `backend/src/lib/categories.ts` (16 locked entries with a `feature` key; the rest are renameable).
  - Budget plans are live income-based views with Percent/Fixed/Hybrid lines, nesting, rollover and warning webhooks, there is **no** "apply" action, and the guide was written to match `backend/src/services/budget-plans.ts`. Simple budgets have alert thresholds (default 50/80/100) and periods Weekly/Monthly/Quarterly/Yearly/Custom.
  - Local AI models (Ollama) on a production server need `ALLOW_LOCAL_LLM=true` in `backend/.env` (the guide previously implied only development mode).
  - **Muse AI instructions are not in the repository.** The Muse client steps come from public documentation checked on 2026-12-24: Meta's help page ([How Muse works with Connectors](https://www.meta.com/help/superintelligence/1687253048996149/)) says custom connectors are created by asking Muse in a chat (only built-in connectors live in Settings › Connectors), that Muse guides the setup and stores credentials in its Secure Credentials Store, and that Meta does not review custom connectors; Upsy's guide ([How to add a custom connector to Meta Muse](https://upsy.ai/guides/muse/custom-connector)) confirms there is no settings form for custom connectors, that a remote MCP server must be on public HTTPS, that the sign-in can fail partway, and that no API key is needed when the server uses OAuth. Fynd.Money's own requirements (public `/mcp` URL, OAuth 2.1 or Bearer key, Draft-mode key, public `PUBLIC_URL`) are verified against `backend/src/routes/mcp.ts`. If Muse's UI differs, the URL/token part of the steps still applies.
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
9. **FinScript `vars.x = value` is accepted but not saved.** The engine allows assigning to `vars.name` during a run (`backend/src/services/finscript.ts`), but `backend/src/services/automation.ts` (around line 555) only reads `automation.variables` into the run and never writes them back; `mobile/src/services/local/automations.ts` does the same. The guide says plainly that these values last for one run only. If persistence was intended, the engine output needs to be saved back after a successful run.
10. **FinScript manual text in the API is out of date.** The built-in manual strings in `backend/src/routes/automations.ts` describe filters and row fields the engine does not have (for example `transactions({ type: "EXPENSE" })` and `row.status`; the `transactions(filter)` keys are only `days`, `since`, `contains` and `account`, and rows are `{id, date, description, lines: [{account, amountPaise}]}`), and an example using `sumBy` over `tx.lines[0].amountPaise` (inline `lines[0]` access is not a supported field path). The guide follows `backend/src/services/finscript.ts`; the in-app manual text was left unchanged.
11. **Cron timezone wording.** The old manual text says schedules run in the server's timezone; the engine evaluates cron expressions in the user's profile timezone (`backend/src/services/automation.ts`, `normalizeTimeZone(user.timezone)`). The guide now says profile timezone.
12. **`today()` and default posting date can disagree near midnight.** `today()` is the run's UTC date (`now.toISOString().slice(0, 10)` in `backend/src/services/automation.ts`), while a `post()` without a `date` is dated in the user's profile timezone (`zonedDayKey(now, userTimeZone)`). The guide documents this and advises passing `date: today()`; the code was not changed.
13. **`type([])` returns "a list".** The engine returns `"a list"` for lists, not `"list"`; the guide uses the exact returned text in the beginner section and reference.
14. **`const` is not enforced as immutable.** The engine treats `const` and `let` the same way (reassignment is not blocked). The guide describes `const` as a habit rather than a rule.
15. **`goalContribute` arguments.** It takes `(goalName, amountPaise, fromAccount?)` with no description argument; the description defaults to `Goal: <name>` and the source defaults to the largest ASSET account other than the goal's own account. The guide documents this; the old manual implied a description argument.

## Not in the guide because it is not a product feature for end users

- Admin console details beyond a one-line mention under self-hosting (`docs/admin.md` covers operator tasks).
- Internal retention sweeps and pg-boss tuning are referenced only as `RETENTION_*` settings on the self-hosting page.
- The public REST API reference has its own page (`/api-docs`); the guide links to concepts and only lists representative endpoints in "For developers" blocks.
