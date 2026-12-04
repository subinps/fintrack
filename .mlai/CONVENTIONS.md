# Conventions

## Guards

- Report a test, build or fix as passing only after running it in the same task; otherwise write "Not verified:".
- Stop servers and background commands you started; long work goes in a job or the preview.

## Overlaps: a toast or an open drawer is one

- Anything drawn over text counts: a toast after a click shows on every page measured that second. Sign-in fires none (the dashboard loading is the confirmation); keep toasts for save/delete/retry, self-dismissing.
- A check ending with the phone nav drawer open reports the whole page; click a nav item (the drawer closes) and measure after.
- A link wrapping to two lines overlaps its own paragraph at 390px: keep "terms of service"/"privacy policy" on one line (LoginPage breaks before them).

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

## Budget plans

- A budget line groups one or more expense accounts (`BudgetLine.accountIds`, `INTEGER[]`); spend and warnings sum every grouped ledger. The editor's picker groups those accounts by category (account sub-type) and marks a ledger already used by another line.
- Only top-level lines count toward the 100% root check; children spend their parent's share. `rootPercentTotal` in `frontend/src/lib/budget-lines.ts` mirrors the backend rule.
- A plan line is named by its own `label`, or by its account name when the label is null (`labelOfLine` in `backend/src/services/budget-plans.ts`). Never let the UI fall back to the plan name for a line warning: it blames the whole plan for one line's overrun.
- Warning copy is band-based, not a fixed percentage: `HARD` "is over its budget", `WATCH` "is past 80% of its budget" (the band is ≥80%, so the actual share differs), `SOFT` "has used half its budget".
- Goals live on their own page/nav entry ("Goals"), not inside the Budgets tab.

## Routes and browser checks (FinTrack)

- `/` is the dashboard signed in, `LandingPage` signed out; `/login` signs in. Only the header "Sign in" is `<a href="/login"

## Guards (added after a mistake repeated)
- Before finishing, stop the servers and background commands you started; long-lived work goes in a job or the preview.
