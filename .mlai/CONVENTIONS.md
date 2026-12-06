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
- `components/overview/OverviewCanvas.tsx` owns the gestures: a pointer gesture moves or sizes the card under the finger imperatively at pixel precision and calls `onMove`/`onResize` **once

## Guards (added after a mistake repeated)
- Never report success while a current check fails; name the failing check in the final message.
