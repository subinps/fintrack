# Decisions made while rebuilding the guide

## Scope

- Only the guide page and its supporting pieces were changed: `frontend/src/pages/GuidePage.tsx`, `frontend/src/components/editorial/guide/*`, `frontend/src/styles/guide.css`, the guide stylesheet import in `frontend/src/index.css`, the guide/MCP footer link in `frontend/src/components/editorial/EditorialShell.tsx`, and the guide metadata in `frontend/src/lib/page-meta.ts`. No app behaviour was changed.
- The code, not `README.md`, `PLAN.md` or the old guide text, was treated as the source of truth. Every factual claim that could be checked was matched against routes, services, jobs, the API reference data (`frontend/src/lib/docs/api-reference.ts`), `docs/INVENTORY.md` and `docs/tax-governance.md`.

## Structure

- The guide is data-driven: 31 `GuideFeature` entries in `frontend/src/components/editorial/guide/content/` (`start.ts`, `money.ts`, `books.ts`, `automate.ts`, `trust.ts`) rendered by one `GuideShell` with search, grouping, a table of contents and copyable section links.
- Reading order matches how a new user meets the product: Start here → Everyday money → Wealth and debt → Books and tax → Automate and AI → On your phone → Trust and setup. `content/index.ts` interleaves `getting-started` and `budgets` early so the first screen after the hero shows the practical basics.
- Every entry can carry: plain-English intro, a concrete rupee example, a "before you start" line, key facts, a flow diagram, separate web and phone steps (with an explicit "not available on phone" message where true), troubleshooting, FAQ, copy-paste examples, security risks and a collapsed "For developers" block.

## Naming

- The product is **Fynd.Money** everywhere in the guide, including headings, examples, FAQs and metadata titles/descriptions.
- Folder names (`frontend/`, `backend/`, `mobile/`), environment variables (`DATABASE_URL`, `ENCRYPTION_KEY`, `JWT_SECRET`, `PUBLIC_URL`, `VITE_API_URL`, `EXPO_PUBLIC_API_URL`, `ALLOW_SIGNUP`, `TRUST_PROXY`, `APP_URL`, `FRONTEND_URL`, `RUN_MIGRATIONS_ON_BOOT`, `RUN_WORKER_INLINE`, `ADMIN_BOOTSTRAP`, `ADMIN_ALLOWED_IPS`) and the repository URL stay as code identifiers so instructions work as written.
- The old name appears once, in a FAQ explaining the rename, and in the leftover-text log.

## Copy-paste examples and security risks

- `GuideFeature` gained two optional fields: `examples` (label + code) and `risks` (bullet list). They render as a prominent "Copy-paste example" block (using the existing `CodeBlock` with its copy button) and a "Risks and how to stay safe" callout, visible without opening "For developers".
- FinScript examples follow the verified manual rules: `#finScript` first line, `//` comments, `end` to close blocks, `paise(rupees)` for amounts, and only verified built-ins (`post`, `transfer`, `goalContribute`, `notify`, `log`, `accounts`, `budgets`, `formatINR`, `round`, `text`, `len`). Limits quoted in the text come from the code: 100,000 steps, list size limit, 20 notifications per run, 200 log lines of 500 characters.
- MCP examples use the real setup shape from `backend/src/routes/mcp.ts`: streamable HTTP at `/mcp`, `Authorization: Bearer …`, a Claude Desktop JSON config, the `claude mcp add --transport http …` command, a generic URL/header block, and a ChatGPT OAuth 2.1 connector note. The guide tells readers to copy the token from Settings › Connect AI rather than inventing a token format.
- Security risks for both features cover real money writes, prompt injection from untrusted content, token handling, scopes/write modes, expiry, revocation, webhook secrets and the audit log.

## Components

- Search stays client-side over every text field of each feature (`search.ts`), including examples, risks, troubleshooting and developer notes, so a beginner can find an error message or a setting by its wording.
- Platforms are shown as a web/mobile tab group. When a feature is missing on phone, the entry says why (`available: false`) instead of hiding the difference.
- No screenshot placeholders are rendered: the guide does not set `figure` without a real image. Diagrams are plain styled node lists with text, not images.
- The hero is a full-bleed editorial band using the existing `ed-*` tokens and the `guide-hero-grid` pattern, with three reading-path cards (first time, find a feature, AI/self-hosting) and the total section/group counts derived from the content array.
- `/guide` is lazy-loaded as before. The hash-scroll effect waits for the lazily loaded content and handles links such as `/guide#mcp` from other pages.

## Post-PR #16 alignment with `main` (2026-12-24)

- Merged PR #16's modular guide architecture (`GuidePage.tsx` → `GuideShell` + `content/*.ts`) and `docs/{INVENTORY,GAPS,DECISIONS}.md` while reconciling content with commits that landed on `main` after PR #16 branched:
  - Google Gemini (`gemini-3.8-flash` / `gemini-3.5-flash-lite`) is documented first as the recommended default, followed by OpenRouter (`openrouter/free`), plus multiple named custom OpenAI-compatible providers.
  - Mobile MCP management (`mobile/app/connect-ai.tsx`) is documented as supported in cloud mode (Compact/Full mode, 14 feature packs, Never expires, step-up verification).
  - Compact MCP mode counts (`16` core tools + `find_tools`/`call_tool` = `18` tools, ~2.5K tokens) match `backend/src/mcp/tool-packs.ts`.
  - Dynamic category vs specific-account budget lines and Android silent live receipt-share progress notifications are reflected in `/guide` and `docs/INVENTORY.md`.

## Verification approach

- Baseline before changes: `npm test` in `frontend/` passed 22 files / 158 tests.
- Checks after changes: `npx tsc --noEmit -p tsconfig.json`, `npm run build`, `npm test` in `frontend/`, and browser checks of `/guide` at desktop and phone widths (menu, search, tabs, copy buttons, empty search state, hash link).
- Content coverage was checked against `docs/INVENTORY.md`; every focus feature named in the request (budgets, goals, recurring, splitting, FinScript automations, statement import and reconciliation, investments, debts, tax, reports, MCP server) has its own section with examples where applicable.
