# Conventions

## Guards

- Stop servers and background commands you started; long work goes in a job or the preview.

## Overlaps: a toast or an open drawer is one

- Anything drawn over text counts: a toast after a click shows on every page measured that second. Sign-in fires none (the dashboard loading is the confirmation); keep toasts for save/delete/retry, self-dismissing.
- A check ending with the phone nav drawer open reports the whole page; click a nav item (the drawer closes) and measure after.
- A link wrapping to two lines overlaps its own paragraph at 390px: keep "terms of service"/"privacy policy" on one line (LoginPage breaks before them).
- The browser check's `clippedText`/`overlaps` samples that read "Locked. … reads this category" are the `sr-only` span inside a lock chip (visually hidden by design), not visible clipping; confirm via `horizontalOverflow: false` and the chip's own text.
- A check ending with an insight sheet or dialog open also reports the page behind it; that is the overlay, not a layout bug.
- `overlaps` samples cut mid-sentence ("… + 30% months of") or naming chart axis ticks ("Jul", "Oct") are one wrapped paragraph or an axis label against its plot, not two cards colliding: cards overlapping each other would flag every text in both cards.

## Categories: features read them by key

- Investments, credit cards, loans, liquid cash and receivables are identified by category, so one catalog owns them: `backend/src/lib/categories.ts` (key, label, owning feature) with mirrors in `frontend/src/lib/categories.ts` and `mobile/src/lib/categories.ts`. Never match a category by display name — use `categoryKey()` / `Category.key`.
- `Category.key` and `Category.isSystem` are stored; every write path (accounts, investments, imports, user-data import, MCP, mobile local API) goes through `backend/src/lib/category-store.ts` so a row is created once per key.
- Renaming or deleting a locked (`isSystem` or feature-owned) category answers `409 CATEGORY_LOCKED` naming the feature; creating a duplicate key answers `409`. Do the same in the mobile local API, which canonicalises sub-types and folds duplicates on load.
- UI shows locked rows with a chip naming the owning feature instead of edit/delete controls (`ChartOfAccountsTab.tsx`, `mobile/app/chart-of-accounts.tsx`, `mobile/app/settings/categories.tsx`), and renders keys as human labels.

## Customisation: preferences live in one place

- Every app-wide preference lives in `frontend/src/lib/ui-prefs.ts`: motion (`fintrack:motion`, mirrored to `html[data-motion]`), the overview range (`fintrack:overview-range`) and the cross-screen "customise the overview" request (sessionStorage flag plus a `CustomEvent`, read idempotently because StrictMode runs a state initializer twice). `main.tsx` applies the stored motion preference before the first paint. New preferences go there, not inside a component.
- Components that animate ask `prefersReducedMotion()` from that module, never `window.matchMedia` directly, so the app setting and the OS setting behave the same.
- The overview is a free canvas, not a list: every card owns a `CardBox` (`x`, `y`, `w`, `h`) on twelve columns of `ROW_PITCH` 46px rows. `frontend/src/lib/overview-layout.ts` is the whole model and stays pure — `moveBox`, `resizeBox`, `nudgeBox`, `nudgeSize`, `compactLayout`, `restoreCard`, `parseLayout` — and `settle()` is the only place that decides collisions: the moved card is pinned, everything else slides down, nothing is pulled up. `hooks/useOverviewLayout.ts` stores it under `fintrack:overview-layout` (version 2; version-1 `order`/`spans` data is migrated on read). To add a card, extend `OVERVIEW_CARDS` and the `cardBodies` map in `OverviewTab.tsx`; its default box lives in `OVERVIEW_CARDS`, never in the component.
- `components/overview/OverviewCanvas.tsx` owns the gestures: a pointer gesture moves or sizes the card under the finger imperatively at pixel precision and calls `onMove`/`onResize` **once on release**, so dragging never re-renders the cards' contents. Do not commit layout per pointermove.
- Below 1024px there is no canvas: cards stack full width in reading order (y, then x) and only up/down and hide are offered.
- Per-browser preferences are deliberately not part of the account: `docs/CUSTOMISATION.md` lists the keys and tells the reader clearing site data restores defaults.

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
- Icon-onl

## Charts: one bar language

- Every bar chart goes through `frontend/src/components/charts/bars.tsx`: `useBarScope()` for stable unique gradient ids, `BarGradientDefs` for the gradient stops, `BarSeries` for the capsule (lit cap + faint full-height well), plus `barAxisTick`, `barGrid`, `barCursor`. A new chart passes the same keys to both, since the fill is `url(#bar-<scope>-<key>)`.
- Money flow keeps its meaning: income is `--income`, expense is `--expense`, net is `--chart-1`. Never colour a flow series by palette order (`--chart-2/3`).
- `ChartTooltip` takes `colors={{ dataKey: hue }}` whenever a series is gradient-filled; recharts reports `url(#…)` as the colour and the swatch would otherwise render empty.
- The mobile `src/design-system/Charts.tsx` `ChartBars` is the same design; change both together.

## Guards (added after a mistake repeated)
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- A percentage height on a wrapper inside a CSS grid closes a loop: wrapping an `h-full` card in `<div className="h-full">` made the tall net-worth panel overflow onto the next card's toolbar at 390px, and Playwright reported the next card intercepting the click. Grid-cell wrappers stay `min-w-0` with no height; only edit-mode chrome may add a row.
