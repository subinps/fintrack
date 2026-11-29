# Conventions

## Guards
- Render UI in the browser at 390px and 1280px before calling it done: overflow, clipped text, overlap, contrast.
- Report a test, build or fix as passing only after running it in the same task; otherwise write "Not verified:".
- Stop servers and background commands you started; long work goes in a job or the preview.

## Overlaps: a toast or an open drawer is one
- Anything drawn over text counts: a toast after a click shows on every page measured that second. Sign-in fires none (the dashboard loading is the confirmation); keep toasts for save/delete/retry, self-dismissing.
- A check ending with the phone nav drawer open reports the whole page; click a nav item (the drawer closes) and measure after.
- A link wrapping to two lines overlaps its own paragraph at 390px: keep "terms of service"/"privacy policy" on one line (LoginPage breaks before them).
- Every browser login writes a `Session` row; `ProfileTab.tsx` shows the newest 4 per device group behind "Show all N other sessions" (`aria-expanded`). Keep that cap.

## Design system (OLED Void)
- Tokens live only in `frontend/src/index.css`: HSL triples, money hues (`--income`, `--expense`, `--assets`, `--liabilities`, `--equity`, `--investments`, `--savings`, `--info`, `--warning`), `--cat-1..12`, `--chart-1..8`, motion durations, palettes `[data-palette]`, accents `[data-accent]`. `tailwind.config.js` only exposes them; no hex in a component.
- Canvas `#000`, card `#0A0A0A`, popover `#0D0D0D`, recessed `#080808`, header icon buttons `#1A1A1A`, hairline `--border` `#1F1F23`, body `--muted-foreground` `#94A3B8`, primary `#1A8CF0`; radius 24px feature cards, `--radius` panels, 12px controls.
- White labels on filled controls use `--primary-solid` `#1170CC` (4.9:1), never `bg-primary` (3.5:1). `bg-primary`/`text-primary` stay for rings, borders, links, data.
- Lexend (`@fontsource-variable/lexend`), bold white headings; JetBrains Mono for figures.
- `system/FeatureCard.tsx` owns the marketing card: `blue` `#1580E8`→`#1170CC`, `violet` `#4F3DF5`→`#8A0FD9`, diagonal, 24px, plus `outline` (black, 1px border). Badges over a gradient are translucent white uppercase.
- Accents `azure` (default), `violet`, `cyan`, `emerald`, `rose`; palettes `void` (default), `graphite`, `navy`, `violet`, both in `system/accent.ts`. A custom hex is lightened until it clears 4.5:1 (`fintrack.accent.custom`).
- Dark default (`defaultTheme="dark"`); accent and palette apply before first paint from `main.tsx`.
- The appearance panel in `ThemeToggle.tsx` is a Popover, not a DropdownMenu: buttons inside a Radix menu never settle.
- Shared primitives in `frontend/src/components/system/`: `IconBadge`, `Money`, `FeatureCard`, `AccentPicker`, `AppearanceSettings`, `PageGuide`, `ErrorBoundary`.
- Feature help sits inside each window as a collapsed "How this page works" panel (`system/PageGuide.tsx` + `lib/page-help.ts`). Add an entry to `PAGE_HELP` and render `<PageGuide {...PAGE_HELP.<key>} />`; the trigger keeps one name everywhere.
- Icon-only controls carry an `aria-label` and an `sr-only` span with the same words.

## Routes and browser checks (FinTrack)
- `/` is the dashboard signed in, `LandingPage` signed out; `/login` signs in. Only the header "Sign in" is `<a href="/login">`, so that selector stays unique.
- Assert marketing copy only where visible: the login marketing column is `hidden lg:flex`.
- Sidebar nav buttons are named by page label ("Reports"); inner tabs "<Panel> tab". On phones open the drawer ("Open navigation") first; it closes on navigation.
- The Journal tag filter reads "Tags" (`#name` once filtered); the dialog field is "Tags".
- Seeds: demo@fintrack.app / demo1234. Tests use their own database and ports.
- A modal over a list reports covered rows as "overlaps" — the overlay, not a layout bug; same for the sticky top bar and a popover over sidebar rows.
- The appearance panel ignores clicks while Overview charts and the count-up animate (~1s after login); assert one page string first.
- The Reports tab reads "Profit and loss".
- Login 500/503: check Postgres (`mlai-service start postgres`) and restart the `api` job.

## Search palette and shortcuts
- Trigger is "Search pages and actions" at ≥sm, icon-only "Search" on phones; field `input[aria-label="Search workspace"]`; footer "All shortcuts" opens `system/ShortcutSheet.tsx`.
- Groups: Actions, Go to, Reports always; Accounts and Transactions once text is typed. Enter runs the highlighted row. An account row calls `onOpenAccount(account.subType || 'other')` and lands in Bank & Cash on that group, marked by "Back to Categories".
- Dashboard ignores global keys while a `[role="dialog"][data-state="open"]` exists: after `Esc` from the palette, let it unmount before pressing `n`.
- At 390px do not assert "New transaction" (the header CTA is `hidden md:inline-flex` and matches first); assert the sheet description "Amount first, then Tab through account, date, note and tags.".
- `g` + letter jumps use `jumpKeys` in `pages/Dashboard.tsx`; the pair must land within 1.6s.

## MCP endpoint
- Served on backend 3005 (`POST /mcp`, streamable HTTP), forwarded by `frontend/vite.config.ts` for `server` and `preview`; never point a key at an absolute backend host.
- Setup URL comes from `requestOrigin` in `backend/src/routes/mcp.ts`: `PUBLIC_URL`, else `x-forwarded-proto`/`x-forwarded-host`, else the direct host.
- 401 `{"error":{"code":-32001,...}}` is the healthy unauthenticated answer; check with `curl -X POST http://localhost:3000/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'`.
- Key dialog success says "Key ready" and "Your MCP server is ready to use".
- Both runners: `npm test` and `npx vitest run tests/mcp.test.ts`, bridged by `tests/node-test-shim.ts`.
- Revoked and expired keys stay listed on purpose.

## Dense mobile rows
- Account/category chips are `shrink-0 whitespace-nowrap` or the row squeezes and overflows.
- Per-row quick actions collapse to a 44px dropdown ("Actions for <description>") on phones; inline icon buttons are `hidden md:flex`.
