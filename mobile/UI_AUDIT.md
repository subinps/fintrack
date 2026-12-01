# FinTrack Android UI audit

Scope: every route under `mobile/app` (44 files), the shared components in `mobile/src/design-system`,
and the feature screens in `mobile/src/features`. Target: 360dp phone, Android font scale 100%,
130% and 200%, safe areas with gesture navigation and 3-button navigation.

## How this was checked, and what was not

- Read in full: `(tabs)/index`, `(tabs)/accounts`, `(tabs)/debts`, `(tabs)/investments`,
  `(tabs)/transactions`, `reports`, `account-details/[id]`, `account-history/[id]`,
  `add-account`, `add-investment`, `add-transaction`, `splits`, `splits/[id]`, `recurring`,
  `tax`, `reconcile`, `settings` (partial), `plan` (partial), plus all of
  `src/design-system` and `src/features/transaction`.
- Mechanical pass over all 44 routes and every component: shell usage (`Screen`, `ScreenList`,
  `AuthScaffold`, `EntryScreen`), fixed width or height on text, `numberOfLines`, touch targets
  under 44dp, `Dimensions` sizing, hardcoded hex and font sizes, raw `Modal` / `Touchable*` /
  `Alert`, `className`, absolute positioning, lists nested inside a scroll view.
- Type check and unit tests run in this task, results below.
- Not verified: nothing here was rendered. This machine has no Android SDK, `adb` or `/dev/kvm`,
  so there is no emulator, no screenshot pass and no on-device font-scale pass. The type fixes
  follow the Android text implementation in React Native (`TextAttributeProps`), not a rendering
  observation.

## Root causes

1. **Font scale mismatch.** `fontSize` is scaled by the system factor capped at
   `maxFontSizeMultiplier` (1.6); `lineHeight` is scaled by the uncapped factor. At 200% every
   label sat in a 44dp line box around 24dp glyphs, and small ad-hoc `fontSize` literals in
   `transactions`, `JournalView`, `AmountKeypad`, `AuthScaffold` and `EntryScreen` did not scale at
   all. Fixed with `fontScaleFactor()` in `Text.tsx`: one clamped factor multiplies both metrics and
   `allowFontScaling={false}` makes the result deterministic. Inputs use the same factor in
   `TextField.tsx`.
2. **Buttons clipped.** `Button` used a fixed `height` per size. Now `minHeight` plus vertical
   padding, so the label box grows with the font.
3. **App bar overlap and dead space.** `ScreenBar` positioned the back arrow, pinned title and
   right actions absolutely (`right: 140`), so a title could run under the actions. The bar is a
   flex row now (title `flex: 1`, actions `flexShrink: 0`). The scroll content also carried a fixed
   136/144dp bottom pad and `ScreenList` 120/128dp on top of `insets.bottom`. The tab bar renders in
   flow below the scene, so that pad was dead space on every screen; both shells now use
   `insets.bottom + space.xxl`.
4. **Money columns clipped.** `reports` trial balance used `width: 96` per amount and `JournalView`
   `width: 110`. Both are `flex` shares with `numberOfLines={1}` now; the account label takes the
   remaining space and truncates first.
5. **Web port.** `AccountSelector` was the only component using NativeWind `className`
   (`w-[48%]`, `text-[10px]`, `bg-primary-600`), literal white and gray, `TouchableOpacity`,
   `Dimensions` and a bare `Modal`. Rewritten on `Sheet`, `Chip`, `TextField` and `EmptyState`.
   Nothing imports it yet.
6. **Colour literals.** `Sheet` scrim, `AmountKeypad` and `AuthScaffold` used `#FFFFFF` and
   `rgba(255,255,255,0.82)`; they use `colors.onPrimary` and a `scrim` token in `tokens.ts` now
   (kept outside `Palette` so the web token parity test is unaffected).
7. **Entry screen.** No bottom safe-area padding, and an account-list `ScrollView` nested in a
   scrolling screen without `nestedScrollEnabled`, which does not scroll on Android.
8. **Activity list.** 112dp bottom padding assumed the tab bar overlaid the scene; it does not.

## Per screen

`shell` = renders through a shared safe-area and scroll shell. `fixed` = changed here.

| Route | shell | Status |
| --- | --- | --- |
| `app/_layout.tsx` | — | ok |
| `app/(tabs)/_layout.tsx` | — | fixed: tab label scales from the token factor |
| `app/(tabs)/index.tsx` | Screen | ok: rows use `flex: 1` and `numberOfLines` |
| `app/(tabs)/transactions.tsx` | Screen | fixed: list pad 112 → 96 for the FAB, type scaled |
| `app/(tabs)/plan.tsx` | Screen | ok |
| `app/(tabs)/accounts.tsx` | ScreenList | ok |
| `app/(tabs)/investments.tsx` | ScreenList | ok |
| `app/(tabs)/debts.tsx` | ScreenList | ok |
| `app/(tabs)/settings.tsx` | Screen | ok |
| `app/reports.tsx` | Screen | fixed: trial-balance columns |
| `app/analytics.tsx` | Screen | ok |
| `app/insights.tsx` | Screen | ok |
| `app/account-details/[id].tsx` | Screen | ok |
| `app/account-history/[id].tsx` | Screen | ok |
| `app/add-account.tsx` | Screen | ok |
| `app/edit-account/[id].tsx` | Screen | ok |
| `app/add-investment.tsx` | Screen | ok |
| `app/edit-investment/[id].tsx` | Screen | ok |
| `app/add-transaction.tsx` | EntryScreen | fixed: bottom inset, nested list scroll |
| `app/edit-transaction/[id].tsx` | EntryScreen | fixed: same shell |
| `app/chart-of-accounts.tsx` | ScreenList | ok |
| `app/budget/[id].tsx` | Screen | ok |
| `app/reconcile.tsx` | Screen | ok: left labels hold `flex: 1` |
| `app/recurring.tsx` | Screen | ok |
| `app/splits.tsx` | Screen | ok |
| `app/splits/[id].tsx` | Screen | ok |
| `app/ledger/[id].tsx` | Screen | ok |
| `app/import.tsx` | Screen | ok |
| `app/search.tsx` | Screen | ok |
| `app/notifications.tsx` | Screen | ok |
| `app/trash.tsx` | Screen | ok |
| `app/tax.tsx` | Screen | ok |
| `app/connect-ai.tsx` | Screen | ok |
| `app/design.tsx` | Screen | specimen screen, fixed heights intentional |
| `app/automation/index.tsx` | Screen | ok |
| `app/automation/settings.tsx` | Screen | ok |
| `app/settings/categories.tsx` | Screen | ok |
| `app/settings/sessions.tsx` | Screen | ok |
| `app/settings/automation-history.tsx` | Screen | ok |
| `app/auth/login.tsx` | AuthScaffold | fixed: wordmark and title scale from the factor |
| `app/auth/register.tsx` | AuthScaffold | fixed: same shell |
| `app/auth/local-setup.tsx` | AuthScaffold | fixed: same shell |
| `app/auth/forgot-[hidden: stored credential].tsx` | AuthScaffold | fixed: same shell |

Shared: `Text`, `TextField`, `Button`, `Screen`, `ScreenList`, `Sheet` and `ListItem` changed;
`tokens.ts` gained `scrim`. `AccountSelector` rewritten.

## Verification

- `npx tsc --noEmit` — passes.
- `npx jest` — 77 of 77 pass, 4 suites. The reports/tax test used to expect 13500.00 and get 8500.00:
  opening-balance entries carry today's date, so a balance sheet as of a past month skipped them.
  `signedAccountTotal` in `src/services/local/finance.ts` now treats `source: 'opening'` as the
  account's starting position instead of a dated movement.
- `npx expo-doctor` — 13 of 18 checks pass. Real findings: `expo-modules-autolinking` and
  `@types/react-native` are direct dependencies. The schema, React Native Directory and SDK version
  checks failed on `fetch failed` to the Expo API, which this workspace blocks.

## Open

- On-device pass (screenshots at 100/130/200%, gesture and 3-button navigation) still needs a
  device or an emulator with `adb`.
- `src/components/NetWorthAreaChart.tsx` is unused and carries hardcoded hex colours; kept rather
  than deleted. `AccountSelector` is correct now but also still unused.
