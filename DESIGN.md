# fynd.money Design System and Product Craft Guide

**Direction:** Mercury calm meets Monzo friendliness, with strict double-entry CA accuracy underneath. Plain Indian English, `en-IN` number grouping, and lakh/crore summaries.

Every PR changing UI, copy, layout, or motion in `mobile/` or `frontend/` must be checked against this document before merging. Never use em dashes in code, copy, comments, commits, or PR descriptions.

---

## 1. Identity to Protect

- **Calm obsidian/dark and neutral paper foundations:** Deep green (`income`) as calm positive ground; dark obsidian (`#07090D` / `#000000` AMOLED) and soft slate light mode (`#ECF0F6`) keep financial reading quiet and low glare.
- **Copper as scarce signal:** Primary copper (`primary` / `primarySolid`, max ~10% of any screen) highlights only the primary action or active selection.
- **Plain outcome-first language:** First-time users must understand every screen without finance jargon. Double-entry integrity lives in integer paise (`amountPaise`) underneath and behind progressive disclosure ("Advanced options"), never as surface noise.

---

## 2. Surfaces, Borders, and Colour Semantics

- **Restrained tonal surfaces:** Prefer flat borderless tonal cards separated by surface shift (`surface`, `card`, `surfaceStrong`) and whitespace rather than outlines or heavy shadows.
- **When borders are allowed:**
  - Interactive text inputs and picker triggers (`input` / `borderStrong`)
  - Selected choice cards and active focus rings (`primary`)
  - Subtle hairline dividers (`hairlineWidth`) between grouped rows
- **Colour means state only:**
  - **Green (`income`):** Positive inflows, balanced states, savings progress
  - **Amber (`warning` / `liabilities`):** Caution, concentrated exposure, approaching limit
  - **Red (`expense`):** Over-budget, negative balance, destructive actions (placed inside overflow or clearly separated danger zones)
  - **Copper (`primary` / `primarySolid`):** One primary call-to-action or selected state per screen

---

## 3. Typography, Scale, and Large-Font Resilience

- **Hierarchy:** Maximum 4 type sizes per screen. Quiet labels (`caption` / `eyebrow`, muted contrast), clear section headers (`h3` / `title`), and dominant tabular hero numbers (`display` / `36-44sp` `tabular-nums`).
- **200% font scale is a layout mode, not an edge case:**
  - Stack multi-column stat/KPI tiles (`flexDirection: 'column'` or wrapped full-width cards) when `effectiveFontScale(textScale) >= 1.5` or width `<= 360dp`.
  - Allow 2-line titles in app bars, screen headers, and list rows rather than clipping mid-word.
  - Never ellipsize currency values mid-number (`<Money>` fits with `minimumFontScale` or wraps cleanly).
  - Wrap horizontal chip rails or provide clear edge fade indicators so clipped options remain discoverable.

---

## 4. Layout, Spacing, Radius, and Touch Targets

- **Spacing scale:** Strictly use multiples from `4, 8, 12, 16, 24, 32, 48, 64` (plus tight `2dp` micro-adjustments only where hairlines require it).
- **Consistent radius by size class:**
  - Small controls and chips: `8-12dp` (`radius.xs` / `radius.sm`) or full `pill` (`999`)
  - Cards and sheets: `16-24dp` (`radius.md` / `radius.lg`)
  - Dialogs and hero panels: `28dp` (`radius.xl`)
- **Touch targets and iconography:**
  - Minimum `48dp x 48dp` interactive target on every button, icon button, back button, dismiss action, chip, switch row, and link (`24dp` icon centered inside a `48dp` target).
  - One icon set (`Ionicons`), one consistent back navigation pattern (`48dp` target, platform arrow/chevron), and explicit accessibility labels on every unnamed switch and icon button.
- **Floating actions and list clearance:**
  - At most **one** floating action per screen (either the Ask AI orb OR a contextual Add FAB, never both).
  - Automatically hide all floating actions while searching, typing, or showing an update banner.
  - Reserve at least `96dp` bottom clearance (`112dp` stack / `168dp` tab) on every scrollable list so final rows clear floating controls and tab bars.

---

## 5. Motion, States, and Progressive Disclosure

- **Purposeful motion (150-250ms):** Smooth screen transitions, sheets, and undo snackbars. Respect `reduceMotion`.
- **Single branded loader:** Use `SparkPulse` / `BrandLoader` for active AI and sync waiting, and structured skeletons for list loading. No shimmer soup, no gratuitous bouncing loops.
- **Designed states:** Empty, loading, error, offline/local, and masked (`privacy`) states each provide clear explanation and one primary recovery action.
- **Traceable math:** Every hero total, percentage, or badge states its denominator/basis, reconciles (`Net worth = Assets - Liabilities`, credit cards excluded from liquid cash), and opens an explanation within two taps.
- **Feedback and safety:** Confirm destructive bulk restores; provide confirmation snackbars with `Undo` for reversible saves, drafts/rejects, and voids; keep Delete actions red and separated inside overflow menus or danger zones.

---

## 6. Refusals (AI-Slop Patterns Forbidden Everywhere)

Reject any PR that introduces or retains:
1. **Gradient soup or purple-blue gradients** across cards, buttons, or tab indicators.
2. **Glassmorphism** (translucent overlays on busy backgrounds) where solid tonal surfaces read better.
3. **Shadow on every card**, generic rounded bordered boxes, **double borders**, or decorative coloured outlines.
4. **Emoji used as UI icons** (use `Ionicons` or custom vector marks).
5. **Equal-weight button walls** (every action screen has one primary CTA; destructive Delete is isolated).
6. **Dashboard and feature soup** on home surfaces (Home is Safe to spend / verdict first + Net worth second + one primary Add action; power tools like Automations/FinScript and AI connectors live cleanly in Hub with plain names).
7. **Centred-everything layouts** inside sheets/dialogs when left-aligned scannable lists read faster.
8. **Jargon as decoration, numbers without basis, silent actions, or clipped text at 200% font / 360dp width.**

---

## 7. Screen-by-Screen Review Checklist

- **Overview (`(tabs)/index.tsx`):** Verdict first (Safe to spend), Net worth second (reconciled `Assets - Liabilities`), one floating Ask AI action + one filled `Add entry` quick action, charts with 2-3 y-axis labels, spend % with plain basis ("spending vs last mo") that opens an explainer on tap.
- **Add / Edit Transaction (`EntryScreen.tsx`):** Amount hero, sticky Save/Record button above the keyboard, plain account and category chips, inline validation naming the exact missing field, double-entry journal mode tucked cleanly behind a toggle, Delete inside overflow menu.
- **Plan (`(tabs)/plan.tsx`):** Formatted month title (`December 2026`), plain plan labels (`Percent plan`), progress bars and clear over-by / remaining labels, goals with `Overdue` chip and `% saved`, no raw slugs (`YYYY-MM` or `credit-card`).
- **Splits (`splits.tsx`, `splits/[id].tsx`):** Who owes whom in plain words, Settled-state clarity, Settle as primary action, Delete in overflow/danger, zero-amount and missing-member validation inline.
- **Hub (`(tabs)/settings.tsx`):** Calm rounded profile header (no garish edge transitions or multi-hue gradients), collapsible category rail with plain names, zero duplicate links, 48dp search bar, clean search takeover.
- **Settings (`settings/*.tsx`):** Searchable, grouped tonal rows, 48dp targets, accessible labelled switches with clear on/off thumb contrast in dark/AMOLED themes.
- **Onboarding (`auth/welcome.tsx`, `setup-modules.tsx`, `onboarding-ledger.tsx`):** Sign-in first, swipeable tour with `Next`, max 3 clearly optional skippable wizard steps, one Skip control that discloses applied defaults, early language/region clarity, and plain copy throughout.
