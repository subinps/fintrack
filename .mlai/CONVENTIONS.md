# Conventions

## Guards (added after a mistake repeated)
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- Report a test, build or fix as passing only after running it in the same task; quote the command and its result, and write "Not verified:" otherwise.
- Before finishing, stop the servers and background commands you started; long-lived work goes in a job or the preview.
- Fix overflow, clipped text, overlap and low contrast that the browser check reports before calling UI work done.

## Overlaps: a floating toast is one
- The browser check reports any element drawn over text as an overlap, so a toast still on screen after a click shows up on every page measured in that second. Sign-in fires no success toast for this reason: the dashboard loading is the confirmation. Keep toasts for actions that need feedback (save, delete, retry) and make them self-dismissing.
- To find the real pair behind an overlap sample, add a temporary page under `frontend/public/` that iframes `/` (same origin), signs in, navigates, and prints every pair of overlapping text rects with class names; read it in the browser tool, then delete the file. A toast, a popover over a list, or content under the sticky top bar answers most samples.
- Every browser login writes a `Session` row, so an untended demo account grows dozens of identical rows. `ProfileTab.tsx` shows the newest 4 per device group with a "Show all N other sessions" toggle (`aria-expanded`); keep that cap when touching the sessions list.

## Design system (Emerald Study)
- One token file: `frontend/src/index.css` holds HSL triples for light (`:root`), dark (`.dark`), the semantic money hues (`--income`, `--expense`, `--assets`, `--liabilities`, `--equity`, `--investments`, `--savings`, `--info`), `--cat-1..12`, `--chart-1..8`, motion durations and five accent sets under `[data-accent]`. `tailwind.config.js` only exposes them (`text-income`, `bg-cat-7`, `border-liabilities/25`). No hex in a component.
- Palette: warm deep-green surfaces (dark bg `#0F211C`, cards `#14281F`) with one amber signal (`--primary` = `#FFB454` dark / `#F59B00` light). Colour is meaning, not decoration, and every chart gets a vivid hue. Radius is 20px (`--radius`), controls 12px.
- Accent ids are `amber` (default, no `data-accent` attribute), `jade`, `coral`, `orchid`, `sky` — set in `system/accent.ts`; the ids `blue`/`violet`/`emerald`/`rose` from the earlier "Night Vault" theme are gone and stored old ids fall back to the default via `isAccentId`. A custom hex is converted to HSL in the same file and its lightness pushed until it clears 4.5:1 on the current surface; it is saved as `fintrack.accent.custom`.
- Canvas palettes `emerald` (default), `midnight`, `plum`, `sand` only restyle surfaces, borders and text (`[data-palette=...]` blocks in `index.css`); meaning colours stay fixed across palettes.
- Dark is the default theme (`defaultTheme="dark"` in `App.tsx`); light is the same system on green-tinted paper. Accent and palette are saved in localStorage and applied before first paint from `main.tsx`.
- The appearance panel in `ThemeToggle.tsx` is a Popover, not a DropdownMenu. Buttons nested inside a Radix menu never settle, so automation cannot click them and a real popover is the honest control.
- Shared primitives live in `frontend/src/components/system/`: `IconBadge` (the tinted icon square used for accounts, categories and guide topics), `Money` (Indian grouping, tabular figures, count-up that respects reduced motion), `AccentPicker`, `AppearanceSettings` (theme, palette, accent, custom colour), `PageGuide`.
- Feature help lives inside each window as a collapsed "How this page works" panel (`system/PageGuide.tsx` reading `lib/page-help.ts`), not on a Help page. Add a page by adding an entry to `PAGE_HELP` and rendering `<PageGuide {...PAGE_HELP.<key>} />` at the top of the tab. The trigger keeps one fixed accessible name on every page.
- An icon-only control carries both an `aria-label` and an `sr-only` span with the same words (see the mobile nav trigger in `Dashboard.tsx`), so screen readers and text-based selectors agree.

## MCP endpoint
- MCP is served by the backend on 3005 (`POST /mcp`, streamable HTTP) and forwarded by `frontend/vite.config.ts` for both `server` and `preview`, so a key works on the dev server and on the production preview from the origin the user opened. Never point a key at an absolute backend host.
- The setup URL a key reports comes from `requestOrigin` in `backend/src/routes/mcp.ts`: `PUBLIC_URL` wins, otherwise `x-forwarded-proto`/`x-forwarded-host`, otherwise the direct host. A key created from `localhost` prints `localhost`, which is correct, not a bug.
- A 401 `{"error":{"code":-32001,...}}` is the healthy unauthenticated answer. Check the wiring with `curl -X POST http://localhost:3000/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'`.
- The key dialog's success screen says "Key ready" and "Your MCP server is ready to use"; assert those, not invented copy.
- The suite runs under both runners: `npm test` (node:test) and `npx vitest run tests/mcp.test.ts`, bridged by `tests/node-test-shim.ts`.
- Revoked and expired keys stay in the list (disabled Revoke button) on purpose; do not filter them out.

## Browser checks (FinTrack)
- Sidebar nav buttons are named exactly by their page label ("Reports", "Shared"); inner panel tabs are named "<Panel> tab" ("Budget & Goals tab", "Automations tab"). On phones open the drawer first with the "Open navigation" trigger (`aria-label` and `sr-only` text, so both role-name and `:has-text` selectors find it); the drawer closes on navigation, so reopen it before the next click.
- Seeds: demo@fintrack.app / demo1234. Tests use their own database and ports, so browser checks can run while `npm test` runs.
- A modal open over a list reports the covered rows as "overlaps"; that is the overlay, not a layout bug. The same goes for content under the sticky top bar after the page scrolls, and for a popover over sidebar rows.
- The appearance panel will not accept a click while Overview's charts and the net-value count-up are still animating (~1s after login). Assert one page string first to let the page settle.
- The Reports panel tab reads "Profit and loss" (not "Profit & Loss") — use that exact string in asserts.
- If login fails with 500/503 during a browser check, check Postgres first (`mlai-service start postgres`) and restart the `api` job before debugging the app.

## Dense mobile rows
- Account/category chips must be `shrink-0 whitespace-nowrap`; without it the flex row squeezes them and the text overflows.
- On phones, per-row quick actions collapse into a dropdown with a 44px trigger ("Actions for <description>"); the inline icon buttons are desktop-only (`hidden md:flex`).
