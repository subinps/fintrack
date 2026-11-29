# Conventions

## Guards
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- Report a test, build or fix as passing only after running it in the same task; quote the command and its result, and write "Not verified:" otherwise.
- Before finishing, stop the servers and background commands you started; long-lived work goes in a job or the preview.
- Fix overflow, clipped text, overlap and low contrast that the browser check reports before calling UI work done.

## Overlaps: a toast or an open drawer is one
- The browser check reports any element drawn over text as an overlap, so a toast still on screen after a click shows up on every page measured in that second. Sign-in fires no success toast for this reason: the dashboard loading is the confirmation. Keep toasts for actions that need feedback (save, delete, retry) and make them self-dismissing.
- On phones, a check that ends with the navigation drawer still open reports the whole page as overlapping. Click a nav item after opening it (the drawer closes on navigation) and measure after that.
- A link that wraps onto two lines reports as overlapping its own paragraph at 390px: keep "terms of service"/"privacy policy" on one line (LoginPage breaks the sentence before them).
- Every browser login writes a `Session` row, so an untended demo account grows dozens of identical rows. `ProfileTab.tsx` shows the newest 4 per device group with a "Show all N other sessions" toggle (`aria-expanded`); keep that cap.

## Design system (OLED Void)
- One token file: `frontend/src/index.css` holds HSL triples, the semantic money hues (`--income`, `--expense`, `--assets`, `--liabilities`, `--equity`, `--investments`, `--savings`, `--info`, `--warning`), `--cat-1..12`, `--chart-1..8`, motion durations, palettes under `[data-palette]` and accents under `[data-accent]`. `tailwind.config.js` only exposes them (`text-income`, `bg-cat-7`). No hex in a component.
- Palette: true black canvas `#000`, card `#0A0A0A`, popover `#0D0D0D`, recessed `#080808`, header icon buttons `#1A1A1A`, 1px hairline `--border` `#1F1F23`, body text `--muted-foreground` `#94A3B8`. One blueprint blue `--primary` `#1A8CF0`; radius 24px for feature cards, `--radius` for panels, 12px controls.
- Filled controls with a white label use `--primary-solid` `#1170CC` (4.9:1), never `bg-primary` — white on `#1A8CF0` is 3.5:1 and the browser check fails it. `bg-primary`/`text-primary` stay for rings, borders, links and data. Badge default, range chips, selected calendar day and the notification count all fill with `bg-primary-solid`.
- Type is Lexend (`@fontsource-variable/lexend`), bold white headings; figures use JetBrains Mono.
- `system/FeatureCard.tsx` owns the marketing card: `blue` (`#1580E8`→`#1170CC`), `violet` (`#4F3DF5`→`#8A0FD9`), diagonal, 24px radius, and `outline` — the black card with a 1px border. Badges over a gradient are translucent white uppercase text.
- Accents are `azure` (default), `violet`, `cyan`, `emerald`, `rose`; palettes are `void` (default), `graphite`, `navy`, `violet` — both in `system/accent.ts`. A custom hex is converted to HSL and lightened until it clears 4.5:1 on the current surface (`fintrack.accent.custom`).
- Dark is the default (`defaultTheme="dark"` in `App.tsx`); accent and palette are applied before first paint from `main.tsx`, so light mode can be added on the same variables.
- The appearance panel in `ThemeToggle.tsx` is a Popover, not a DropdownMenu: buttons nested inside a Radix menu never settle, so automation cannot click them.
- Shared primitives live in `frontend/src/components/system/`: `IconBadge`, `Money` (Indian grouping, tabular figures, count-up that respects reduced motion), `FeatureCard`, `AccentPicker`, `AppearanceSettings`, `PageGuide`, `ErrorBoundary`.
- Feature help lives inside each window as a collapsed "How this page works" panel (`system/PageGuide.tsx` reading `lib/page-help.ts`), not on a Help page. Add a page by adding an entry to `PAGE_HELP` and rendering `<PageGuide {...PAGE_HELP.<key>} />` at the top of the tab. The trigger keeps one fixed accessible name on every page.
- An icon-only control carries both an `aria-label` and an `sr-only` span with the same words (see the mobile nav trigger in `Dashboard.tsx`).

## Routes and browser checks (FinTrack)
- `/` is the dashboard when signed in and the marketing page (`LandingPage`) when signed out; `/login` is the sign-in screen. Only the header "Sign in" is an `<a href="/login">` — the other CTAs navigate with `useNavigate`, so `a[href='/login']` stays a unique selector.
- Assert marketing copy ("one grid", the wordmark in the login side panel) only where it is visible: the login page's marketing column is `hidden lg:flex`, so at 390px it is hidden.
- Sidebar nav buttons are named exactly by their page label ("Reports", "Shared"); inner panel tabs are named "<Panel> tab". On phones open the drawer with the "Open navigation" trigger first; it closes on navigation, so reopen it before the next click.
- The Journal's tag filter button reads "Tags" (and `#name` once filtered); the tag dialog field is "Tags".
- Seeds: demo@fintrack.app / demo1234. Tests use their own database and ports, so browser checks can run while `npm test` runs.
- A modal open over a list reports the covered rows as "overlaps"; that is the overlay, not a layout bug. The same goes for content under the sticky top bar and for a popover over sidebar rows.
- The appearance panel will not accept a click while Overview's charts and the net-value count-up are still animating (~1s after login). Assert one page string first.
- The Reports panel tab reads "Profit and loss" (not "Profit & Loss").
- If login fails with 500/503 during a browser check, check Postgres first (`mlai-service start postgres`) and restart the `api` job.

## MCP endpoint
- MCP is served by the backend on 3005 (`POST /mcp`, streamable HTTP) and forwarded by `frontend/vite.config.ts` for both `server` and `preview`, so a key works on the dev server and on the preview from the origin the user opened. Never point a key at an absolute backend host.
- The setup URL comes from `requestOrigin` in `backend/src/routes/mcp.ts`: `PUBLIC_URL` wins, otherwise `x-forwarded-proto`/`x-forwarded-host`, otherwise the direct host. A key created from `localhost` prints `localhost`, which is correct.
- A 401 `{"error":{"code":-32001,...}}` is the healthy unauthenticated answer. Check the wiring with `curl -X POST http://localhost:3000/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'`.
- The key dialog's success screen says "Key ready" and "Your MCP server is ready to use"; assert those, not invented copy.
- The suite runs under both runners: `npm test` (node:test) and `npx vitest run tests/mcp.test.ts`, bridged by `tests/node-test-shim.ts`.
- Revoked and expired keys stay in the list (disabled Revoke button) on purpose.

## Dense mobile rows
- Account/category chips must be `shrink-0 whitespace-nowrap`; without it the flex row squeezes them and the text overflows.
- On phones, per-row quick actions collapse into a dropdown with a 44px trigger ("Actions for <description>"); the inline icon buttons are desktop-only (`hidden md:flex`).
