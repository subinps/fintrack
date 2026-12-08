# Changelog — FinTrack

## Unreleased — people balances are per group

### Fixed

- **A person's balance is now that group's balance, not the whole account's.** A joined member's
  mirrored receivable account is resolved by name, so every group that person belongs to posted into
  one account and `/api/splits/people` stamped the same total on every group's row — the People tab
  then summed it once per group and a group's own screen disagreed with the ledger
  (`tests/split-groups.test.ts:454` showed ₹1,700 payable where ₹200 was due). `personBalances` reads
  each posting's `sourceId` to find the split behind it and reports that group's sum only; a posting
  with no split behind it belongs to the group that names the account, or to the only group using it.

### Removed

- **Dead code and dependencies.** Nine unrendered frontend components, six unimported mobile modules,
  a committed scratch test (`tests/tmp-settle.test.ts`) and the duplicate `apk-build.yml` workflow
  (identical to `android-build.yml`) are gone, along with 24 frontend and 6 backend packages nothing
  imported. `mobile/src/services/headlessTask.ts` stays: `App.tsx` registers its handler.

## Unreleased — shared expenses post from the saved account

### Fixed

- **A bill you paid in a shared group now reaches your ledger when you never pick an account.**
  `addExpense` and the approval path only posted the payer's entry when the request carried an
  `accountId`, and the failure was swallowed; they now fall back to the account saved on the payer's
  membership (`services/splits.ts`), and a failure is logged instead of disappearing.

## Unreleased — leaner storage, faster balances

### Changed

- **Receipts live on disk, not in Postgres.** `Attachment.data` becomes nullable and new uploads write
  `${UPLOAD_DIR}/<userId>/<id>` instead of a 5 MB bytea column, storing a `storageKey` pointer
  (`lib/attachment-store.ts`); the download route reads the file and still falls back to legacy `data`
  rows, and deleting removes the file (migration `20261207090000_ledger_storage`).
- **Old, write-only data is pruned on a schedule.** `services/retention.ts` deletes in 5,000-row batches:
  transaction history snapshots (180 days), MCP audit rows and automation runs (90), read notifications
  (30) and abandoned sessions (30); every window is overridable with a `RETENTION_*` env var and the
  sweep runs daily at 03:20 UTC on a `maintenance` queue (`jobs/index.ts`).
- **Account balances read one narrow index.** `TransactionSplit` replaces the single-column `accountId`
  index with `(accountId, amount)`, so a per-account sum is answered from the index alone: 1.3 ms and
  13 buffers against 4.2 ms and 62 buffers for the old sequential scan on the same data.

## Unreleased — settle up records the payment

### Changed

- **Settle up asks where the money moved and how much.** The Shared tab's **Settle** opens a dialog with
  the payer and payee, the amount prefilled and editable (part payments allowed, with a warning when the
  figure exceeds the suggested transfer), and a choice between **Add to my books** and **Just mark as
  settled** (`SplitsTab.tsx`). Booking it shows the account that will be debited and credited before you
  confirm, and defaults to a bank or cash account rather than a credit card. A new **Payments** list shows
  every recorded settle-up with an **in ledger** / **group only** chip (`useSplits.ts` carries
  `accountId` and `transactionId`).
- **The phone gets the same sheet.** `app/splits/[id].tsx` records an amount, a mode and an account
  through the local API, and lists recorded payments under the settle-up section.

### Fixed

- **A bill someone else paid never asks for your account.** Adding or posting a share for an expense another
  person fronted no longer offers "Paid from" — the entry is the expense debited and that person credited, in
  the payer's and every linked member's books (`services/splits.ts` `postShareFor`, `postMyShare`; the dialogs
  in `SplitsTab.tsx` and `app/splits/[id].tsx` say who paid and show the two lines instead of a picker).
- **A recorded payment now reaches the books.** `services/splits.ts` `addSettlement` posts one balanced
  entry (`Settled with <name>`, tagged `split`/`settlement`) in the same database transaction as the
  settlement row, clearing what the other person owes when money comes in and mirroring it when it goes
  out; only the payer or payee may book a payment between two other people. `SplitSettlement` gains
  `accountId` and `transactionId` (migration `20261206190000_settlement_ledger`), so the UI can tell a
  booked payment from one that only settled the group.

## Unreleased — a customisable overview and a guided automation tab

### Changed

- **The overview header is one row, and Customise is an icon.** The range switch, the layout button and
  *New transaction* no longer wrap onto a second line (`overview/HeroAndPulse.tsx`); the action keeps its
  label from `sm` up and becomes a 44px plus button on phones. **Customise / Done** is a single round
  icon button with the same touch target, outlined on the canvas and filled while arranging, labelled
  for screen readers as "Customise" / "Done" (`OverviewTab.tsx`). Page help and `docs/CUSTOMISATION.md`
  now name the grid icon instead of the word.

### Fixed

- **Cards take the height their content needs, and Reset restores sizes too.** `lib/overview-layout.ts`
  gains `rowsForHeight` and `fitCardHeight`: a card nobody sized reports the height its content needs
  from `FitBox` (`LayoutChrome.tsx`, measured before the first paint and again whenever the content
  resizes), and its box grows or shrinks to hold it, so no card keeps empty rows below its last line —
  the large voids the hand-set default heights left are gone. On a canvas nobody has arranged the
  columns close up after each fit; a hand-made arrangement (`arranged`) is only ever pushed down, never
  re-tidied, so a gap you left on purpose stays until **Tidy up**. A size set by hand (`sized`) still
  wins, and **Reset layout** drops both flags, restoring the default slots *and* default sizes.
- **The money-flow card names itself on phones.** The pulse card's four figures now carry the card's
  name and a one-line description when the cards are stacked (`OverviewTab.tsx`), like every
  neighbouring card; on the wide canvas the card chrome already labels it.
- **Tidy up never overlaps or pushes a card down.** `lib/overview-layout.ts` `compactLayout` now drops
  each card onto the lowest edge of the cards already above it in its own columns instead of climbing
  every card from row 0 in reading order, so tidying closes holes without growing the canvas. Reset
  layout is always pressable (it used to go dead once a tidy landed on the default geometry) and always
  restores the opening arrangement.
- **Reset layout restores the opening arrangement exactly.** `hooks/useOverviewLayout.ts` writes the
  default layout back to storage when a reset fires, and Profile's "Reset overview layout" button
  (`requestOverviewLayoutReset` in `lib/ui-prefs.ts`) now reaches the overview that is already open —
  previously it only cleared the storage key, so the live page kept its old boxes and saved them
  straight back on the next edit.

### Added

- **The overview is a free canvas, sized in both directions.** `frontend/src/lib/overview-layout.ts`
  now stores a box per card — column, row, width and height — on a twelve-column grid with 46px
  rows, and every gesture is a pure function over those boxes (`moveBox`, `resizeBox`, `nudgeBox`,
  `nudgeSize`, `compactLayout`, `restoreCard`) so the rules are unit-tested without a browser.
  A card nobody has resized follows the current default height on read (`adoptDefaultHeights`); a
  height set by hand is recorded in `sized` and kept. Every card's content is drawn inside
  `FitBox` (`LayoutChrome.tsx`), which scales the whole block from its top centre when the content
  is taller than the box — no scrollbar, no overlap, nothing lost. `FitBox` also reports the content's
  own height, and `fitCardHeight` sizes automatic cards from it (see Fixed). Keep measuring the
  content block, never the stretched card frame: a measure-and-grow pass on the frame feeds back on
  itself and inflates every card on each render.
  Card bodies stay `overflow-y-auto` with the scrollbar hidden (`[scrollbar-width:none]`), so text
  slightly bigger than its own box is never clipped away.
  `components/overview/OverviewCanvas.tsx` drags a card at pixel precision with a dashed outline
  previewing where it lands, commits once on release, and resizes from the right edge, the bottom
  edge or the corner; whatever a card is dropped on or grown into slides down. *Tidy up* closes the
  gaps a drag leaves; *Reset layout* restores the defaults; every move is announced to screen
  readers. Layouts saved in the old order-and-five-widths format still open with their order and
  widths intact, packed into the new grid. Below 1024px cards stack full width in reading order with
  up/down controls instead of dragging. `docs/CUSTOMISATION.md` documents the canvas.
- **Every overview card can be hidden and brought back.** Hidden cards wait in the customise bar and
  return to a free slot.
- **Reduce motion is a setting, not only an OS query.** Profile → *Motion and the overview* offers Follow
  the device or Reduce motion (`fintrack:motion`, mirrored to `html[data-motion]`): CSS transitions and
  animations finish at once, overview bars skip their grow-in and money figures stop counting up. The
  preference is applied before the first paint, and `prefersReducedMotion()`
  (`frontend/src/lib/ui-prefs.ts`) now backs `components/charts/bars.tsx` and `system/Money.tsx`.
- **The overview remembers its range.** The 1M/3M/6M/1Y switch is stored under `fintrack:overview-range`
  and restored on the next visit.
- **The automation tab guides a first run.** A "Getting started" panel marks three steps from real state
  (an automation exists, it has been rehearsed, something is live) with a progress bar and the single next
  button; status chips filter All / Live / Drafts / Needs attention with counts, and the search matches a
  name, description, trigger or the script itself. Each card opens *What it does, and what it runs on*:
  the trigger in words, last run, variable and secret counts, the first ten lines of the script, and
  shortcuts to the run history, the editor and the manual. The templates panel lists every template with
  its trigger, and `/finscript` and `/api-docs` are linked from the guide.
- **The automation editor ends with a review step.** *Check it, then switch it on* lists exactly what is
  missing before a save succeeds and links to worked examples.
- `docs/CUSTOMISATION.md` — appearance, motion, start screen, the overview layout and the automation
  guide, with the storage keys and troubleshooting; linked from the README.

### Changed

- Profile gained *Motion and the overview*: the Reduce motion choice, *Customise overview cards* (which
  opens the overview in customise mode) and *Reset overview layout*.
- The overview cards share one twelve-column grid, so default widths are now pairs of Two thirds + Third
  and a trio of Thirds rather than the fixed rows they used to sit in.
- The overview help panel explains customising and how to recover a hidden card.

## Unreleased — ticker search, Google sign-in, posting sources, a drafts inbox and a readable recurring tab

### Added

- **Find a ticker by name while adding an investment.** The Add Investment dialog has a
  "Find a ticker" field backed by `GET /api/price/search?q=` (`routes/price.ts`), which asks Yahoo
  Finance's search for company and fund names and answers `{ query, results: [{ symbol, name,
  exchange, instrumentType }] }` — filtered and de-duplicated by the pure
  `tickerMatchesFromSearch()` in `lib/market-price.ts`, so `hdfc bank` offers HDB (NYSE),
  HDFCBANK.NS (NSE) and HDFCBANK.BO (Bombay) side by side. Picking a row fills the ticker and the
  name (when blank) and looks the live price up, so the quote card appears without pressing Check
  ticker. The field lists matches as you type (250 ms debounce, arrow keys, Enter, Escape, `role=combobox`
  with `aria-activedescendant`), says so plainly when Yahoo is unreachable, and leaves manual entry
  untouched for anyone who already knows the symbol. The phone app has the same search on Add
  Investment (`app/add-investment.tsx`, served by `GET /price/search` in the mobile local API, which
  asks Yahoo directly and answers `{ query, results }`); picking a row fills the symbol, the name and
  the last price, and sets the type when Yahoo says ETF, fund or crypto.
- **Continue with Google on the web login.** `/login` asks `GET /api/auth/google/status` and, when the
  server reports Google configured, shows one outlined button under the form (`LoginPage.tsx`) that sends
  the browser to `/api/auth/google/start` with the current origin as the redirect. The server sends it back
  to the new `/auth/google` page (`GoogleAuthPage.tsx`), which exchanges the one-time code for a session,
  signs the user in and lands on the dashboard; `?error=` codes are mapped to plain sentences with a way
  back to sign-in. The button stays hidden when no client id is set, so nothing offers a door that 503s.
- **A drafts inbox for everything a machine wrote.** `GET /api/transactions/drafts` groups every `DRAFT`
  posting by its source and the Transactions screen gained a Ledger/Drafts switch
  (`transactions/DraftsInbox.tsx`): each waiting entry can be edited before approval, approved one at a
  time, rejected, or approved in bulk, and approving posts it through the normal action endpoint.
- **Every posting says where it came from.** `Transaction.source` is returned by the API and rendered as a
  chip on ledger rows and in the detail drawer, with a `?source=` filter and `GET /api/transactions/sources`
  counts behind it (`backend/src/lib/transaction-sources.ts`, `frontend/src/lib/transaction-sources.ts`).
- **The recurring tab answers questions instead of just listing rules.** Its four summary cards are now
  buttons: Active rules lists every rule that posts on its own, Monthly commitment shows each rule
  normalised to a month with the total, Next run lists the earliest dates across all rules, and the balance
  card breaks the forecast into liquid today, scheduled in, scheduled out and the closing figure. Any day
  in the five-week calendar opens the entries it will post, with the amount and whether it posts or waits
  for approval.

### Changed

- **Rules now sit above the detected suggestions** in the recurring tab, so what is already scheduled comes
  before what might be, and every icon in a rule row carries a title saying what it does (pause, skip the
  next date, post now, history, edit, delete).
- **Reconcile explains how it differs from import** in its help panel: importing a statement adds the
  bank's lines to the ledger, reconciling matches lines already recorded against the bank's so nothing is
  counted twice. The old standalone import dialog is no longer reachable from Transactions; the statement
  desk owns both steps.

## Unreleased — one bar language for every chart

### Changed

- **Every bar chart now draws the same lit capsule**, through a new shared module
  `frontend/src/components/charts/bars.tsx`: a vertical gradient from the full hue at the cap (1 at 0%,
  0.88 at 62%) to a 34% translucent foot, a 1.5px white highlight on the cap, a 6px capsule radius (capped
  at half the bar width), a 24px maximum bar size, a soft band cursor and a shared axis/grid rhythm. The web
  bars now match the gradient capsule bars the phone app already draws. Applied to the overview cashflow,
  `IncomeExpenseTab`, the bank cash-in/cash-out chart, the flow drill-down dialog and `InteractiveBarChart`.
- **The gradients actually reach the SVG.** Recharts drops custom components placed inside a chart, so the
  `<defs>` and the bar series are now built by `barGradientDefs()` and `barProps()` and spread onto a real
  `<Bar>`; before this a chart drew no bar at all. Gradient ids are unique per chart instance
  (`useBarScope`), and bar animation is skipped under `prefers-reduced-motion`.
- **Bar colours carry meaning**: money in is `--income` green and money out is `--expense` rose everywhere,
  where the overview previously used palette slots 2 and 3 for income and spend; net stays `--chart-1` blue
  in both the line and its legend.
- `ChartTooltip` accepts a `colors` map, so a gradient-filled bar's swatch shows its real hue instead of the
  `url(#…)` fill recharts reports.
- `overview/TrendBars` sparkline columns use the same gradient and cap, with `--expense` for a month
  below its comparison instead of `--destructive/80`.
- **Rupee signs render in figures.** The mono tick stack falls back to Lexend, which carries `₹`, so
  `₹2,480` no longer shows a missing glyph in axis labels and chart captions.

### Fixed

- **Docs pages no longer declare dozens of identically named landmarks.** Every `CodeBlock` `<pre>` on
  `/api-docs` and `/finscript` carried `role="region"` with one shared label; the role is gone and the
  scrollable `<pre>` stays keyboard focusable (`frontend/src/components/editorial/CodeBlock.tsx`).

## Unreleased — public product guide, API reference and finScript manual

### Added

- **A product guide at `/landing`.** A long-form page built on the Ledger Editorial direction: a worked
  journal entry that balances to zero, the doctrine behind the double-entry core, an interactive index of
  the six module screens (Overview, Budgets, Goals, Investments, Shared, Reports) with DOM previews,
  the ledger map of which accounts each screen writes, finScript and MCP bands with copyable config, the
  phone band and the closing call to action. Every footer link now carries its module's hash and the
  module index selects that tab, so `/landing#investments` opens Investments rather than the top.
- **API reference at `/api-docs`.** 21 sections over the real routes with request and response payloads
  taken from the handlers, the error-code table, rate limits, and all 68 MCP tools grouped by area.
- **finScript manual on the same shell.** The existing content and live sandbox, moved onto
  `DocShell` with the filterable, scroll-spy sidebar shared with the API reference.
- **`frontend/src/components/editorial/`** — `EditorialShell`, `DocShell`, `CodeBlock` and `Specimens`
  (ten interface previews in DOM/SVG), plus `styles/editorial.css`, which re-points the app's own token
  names so shared primitives sit on paper without a fork.
- **`GET /api/catalog/mcp-tools`** (`backend/src/routes/catalog.ts`) — the MCP tool list the server
  actually registers, served without a session and cached for five minutes: name and access level only.
  The reference page reads it (`useMcpToolCatalog`) and renders a live check under its tool table, so a
  tool added to the server shows up in the docs and one removed stops being advertised. The header chip
  takes its count from the same response. Pinned by two tests in `backend/tests/hardening.test.ts`: the
  endpoint answers without a session and returns exactly `mcpToolCatalog()`, sorted and unique.
- **`GET /api/catalog/routes`** — every method and path the app answers, read off the Express router
  stack (`backend/src/lib/route-catalog.ts`), served without a session and cached for five minutes. The
  reference page compares its endpoint table with it and states the result under the title: "All 122
  endpoints on this page answer on the server, which registers 205 API routes in total." Pinned by two
  more tests in the same file: the catalog lists `/api/accounts` under its mount prefix, is duplicate-free,
  and contains nothing the app does not serve.

### Fixed

- **23 endpoints in the reference named paths the API does not answer.** The route catalog found them in
  one pass: splits still documented the old flat `/api/splits/expenses` API (now `/api/splits/groups/:id/expenses`,
  with respond and settle routes), imports were documented as `/api/imports/*` instead of `/api/import/*`,
  `/api/insights/insights` and `/api/insights/search` instead of `/api/insights` and `/api/search`, the
  profit and loss sample used `/api/reports/profit-loss` with a shape the handler never returned (now
  `/api/reports/pnl` with `income`/`expenses`/`totalIncome`/`netProfit`), plus `export`, `categories`,
  `budgets/set-limit`, `recurring/:id/run`, `tax/advance`, `user-data/*` and the approve verb. Every
  documented endpoint now answers on the server.
- **The public guide is the site root.** `/` sent a signed-out visitor to the sign-in form, so the product guide could only be reached from a "What FinTrack does" link on the login page and every check that started at the host name found a login screen. `/` now renders the guide for visitors and the dashboard for a signed-in session; `/login` is the way in.
- **The header menu works at every width.** The menu button and its panel were phone-only, so on a desktop the header had no control a scripted check (or a keyboard user reaching the page at a wide viewport) could open. The button is now always present, and at `md` and up the panel opens as a right-aligned card under the header.
- **`/finscript` overflowed sideways on phones.** The editorial prose rule set `white-space: nowrap` on
  inline `code`, so the 88-character chained-query sample in the data-modules section could not wrap and
  widened the page to 710 px at a 390 px viewport. Inline code in prose now wraps (`overflow-wrap:
  break-word`), while code chips keep `nowrap`.
- **Chips and reference rows no longer read as routes.** The landing page's MCP chip is labelled
  `POST /mcp` like its neighbours, and the reference row prints `{base}/mcp` with a note that the address
  speaks JSON-RPC only, so a link checker no longer reports a missing `/mcp` page.

### Changed

- **The public surfaces now run on the app's own canvas.** `/landing`, `/api-docs` and `/finscript` were
  rebuilt on `Void Instrument`: `styles/editorial.css` re-points the app's token names at the OLED palette
  (canvas `#080A0C`, plate `#0B0D10`, hairline `#1E222A`, signal `#1A8CF0`, value `#4ED8A0`) and sets a
  two-radii scale (8 px controls, 14 px plates) instead of the paper system (canvas `#FAF6EF`, oxide red,
  serif display, 3 px corners). One type family carries the page — Lexend for display and figures,
  JetBrains Mono for labels — so the guide reads as the same product as the dashboard.
- **The header is the dashboard's header.** The wordmark is the app's compass mark in `primary-soft` with
  a value dot, the primary action is `--primary-solid` (white label at 4.9:1) rather than inverted ink,
  and nav links carry an azure underline on the current route. The phone menu stays one control at every
  width.
- **Selection, focus and code follow the app.** Every control shows the azure focus ring, `.ed-code`
  sits on the recessed fill with a hairline, and body code chips are neutral instead of cream.
- **The hero states the direction.** Headline "The same ledger the app runs on.", the module/API/MCP
  eyebrow, and the two actions ("Explore the modules", "API reference") over a 64 px instrument grid
  under a signal glow.
- **The rupee sign renders in mono.** JetBrains Mono carries no U+20B9 in any subset it ships, so figures
  written in `.ed-num` fell back to a tofu box in every amount. `.ed-mono` now lists Lexend (whose
  latin-ext face has the sign) behind JetBrains Mono, and `.editorial` applies the same stack to
  `font-mono`, `code`, `pre`, `kbd` and `samp`.

- **The header scrolls away, and the menu is a bar.** The public header is no longer sticky: on a page this
  long it sat over whatever the reader had scrolled to, and the layout check counted that as text overlap.
  "Open menu" now opens an in-flow strip under the header at every width — full-width, right-aligned links
  on desktop (where it replaces the inline nav while open), the stacked sheet on a phone — so nothing is
  ever covered.
- **The finScript manual now documents the language it actually runs.** `FinScriptManualPage.tsx` gains
  two sections ("Operators & truth", "Methods") and a third under Safety ("How a run executes"), and every
  entry in the reference gained what it returns plus a worked example with its real output. The operator
  section states the precedence ladder, why `10 == "10"` is false, what `+` does to text and lists, that
  `/` never truncates and dividing by zero stops the run, which values are falsy, that text cannot be
  indexed, and that a quote inside `{…}` breaks the call it sits in. Methods is the full table (text,
  list, list of records, numbers) with the one rule that makes them predictable — `x.f(a)` is `f(x, a)` —
  and why a step that needs a lambda is a `for` loop instead. "When it breaks" grew from ten rows to
  forty: every message the interpreter throws, with the fix. "How a run executes" walks the five steps
  (snapshot, parse, queue, write, record), the exact caps (100,000 steps, 64 nested blocks, 32-deep
  calls, 100 posts, 20 notifications, 200 log lines of 500 characters, a 20,000-character script), the
  idempotency key that stops an hour's double run posting twice, the auto-pause after three failures and
  the fact that a rehearsal never counts. A new recipe reports budget pace from the app's own
  ON_TRACK/WATCH/OVER value, and `spending()` is documented as taking a category or a list of them.
- **`docs/FINSCRIPT.md` is the in-repo reference for the language**, linked from the README's
  Documentation list: what a script is, the first script, how a run happens, syntax, the data modules
  and their fields, actions, all 75 functions and 25 methods, the common errors and the limits, with the
  source files named. Its three code blocks parse and run against the interpreter, and its function list
  is checked against the registered built-ins (75 named, none missing, none invented).
- **Two finScript manual claims that were not true are gone.** The manual said a real run applies its
  posts in one database transaction, so a failure halfway leaves nothing behind, and that `event.type` is
  `MANUAL`, `SCHEDULE` or `EVENT`. The run resolves every account name before writing, then posts each
  entry as its own transaction — entries already made stay when a later one fails, and notifications are
  not sent at all; and `event.type` is `MANUAL` for a manual run, a rehearsal and a schedule, otherwise
  the ledger event itself (`transaction.created`, `account.changed`, …). A `.sum("field")` example that
  does not exist became `sumBy("field")`, and the `for`/assignment/`+` error messages are the real ones.

## Unreleased — full MCP coverage, goals, investments, notifications and reports polished

### Added

- **Every feature is an MCP tool.** The server went from 20 tools to 68: budgets (create, edit, plan
  lines, limits, alerts), goals (create, edit, contribute, schedule and cancel contributions), accounts
  and transfers, categories, investment trades and prices, portfolio, debts and loan schedules, shared
  groups, expenses and settlements, recurring rules (edit, pause, resume, run now, forecast, suggestions,
  occurrences), and reporting (net worth breakdown and timeline, account history, insights, digest,
  search, tax summary). Planning and contribution logic moved into shared services
  (`services/budget-plans.ts`, `services/goals.ts`, `services/accounts.ts`) so the web app, the phone and
  MCP validate writes identically.
- **Connect AI lists the real tool catalog.** `GET /api/mcp/setup` used to return a hand-written list of
  20 names; it now reads the catalog off the server's own registrations, and a test in
  `backend/tests/mcp.test.ts` fails if the advertised list and `tools/list` ever differ.
- **Clear notifications.** The bell's panel and the phone's notifications screen now have a "Clear all"
  action (`DELETE /api/notifications`, `clearNotifications()` in `mobile/src/services/local/finance.ts`
  with a matching local route), with a toast naming how many were cleared.
- **Goal detail: pace, projection and edit.** `GET /api/goals/:id` returns the contribution history, a
  month-end series, savings per month over the last six months and the projected funding date;
  `PATCH /api/goals/:id` edits name, target, date and link. The web goal dialog draws the progress
  series, reads "will land in <month> at ₹X a month — N months behind plan", and edits in place.

### Fixed

- **MCP reported net worth twice, one of them in raw paise.** `net_worth_summary` duplicated
  `net_worth_breakdown` and is gone; the breakdown tool now returns totals and per-account balances as
  both paise and formatted rupees, like every other money tool.
- **Realised gains on a sale were inflated.** `backend/src/services/investments.ts` added the sold units'
  cost to the proceeds instead of subtracting it, so selling 5 units bought at ₹100 for ₹700 reported
  ₹1,200 instead of ₹200. Pinned by "reports the realised gain on a sale as proceeds minus the cost of
  the units sold" in `backend/tests/modules.test.ts`.
- **Holdings saved with a display-label sub-type were left out of allocation.** A fund stored as
  "Mutual Fund" rather than the `mutual-fund` key now resolves through the category catalog, so older
  databases list every fund in holdings, allocation and concentration.
- **Reports export refused every request.** The Excel route required `sections` that the client never
  sends, so every export answered `400 EMPTY`. It now accepts the `rows` grid the client posts; a real
  export returns a 7 KB `.xlsx`.
- **The demo seed booked fund purchases backwards.** Purchases credited the holding and debited the
  bank, the SIP was booked as an expense with no units, and the fund carried an opening balance with no
  units — three ways to make a healthy portfolio read as a loss with a −53% XIRR.
- **A goal without a linked account invented dated history.** Such a goal reports its running total as
  untracked and seeds the chart from it, instead of a synthetic "opening" entry.
- **The goal dialog contradicted itself for manual goals.** With only a running total it still asked you
  to "add contributions" after contributions were added, read "per month, last 6" with no unit, and said
  the money was "recorded as a running total before history existed" for cash added today. The copy now
  names the untracked total and points to linking a savings account.
- **A dated contribution to an unlinked goal was accepted and its date dropped.** `POST /api/goals/:id/contribute`
  now answers `400 GOAL_NOT_LINKED` when a `date` arrives without a linked account, instead of silently
  booking an undated top-up.
- **Two sign-ins in the same second returned 500.** The refresh token was identical for both (same payload, same second), so the second session collided with the first on the unique token. Each token now carries a random `jti`; pinned in `backend/tests/hardening.test.ts`.
- **The allocation donut was six unlabelled images to a screen reader.** Recharts marks every pie sector `role="img"`; the chart is now decorative (`aria-hidden` + `inert`) because the category list beside it already carries the numbers.
- **The bell's accessible name changed shape with the unread count** ("Notifications" at zero,
  "1 unread notifications" after), so anything matching the name broke the moment a notification arrived.
  It is now "Notifications" or "Notifications, 1 unread".

## Unreleased — opening balances post to one equity account

### Fixed

- **Opening balances could split across several equity accounts.** The ledger found its posting target
  by name — "Opening Balance Equity" on the server, "Opening Balances" in the phone's local ledger — so a
  rename or a second client silently created another equity account. `backend/src/lib/opening-balance.ts`
  now resolves one account from the canonical `opening-balance` key (with the old names still recognised),
  repairs the key on the row that already holds the postings, and creates the account only when none
  exists; `backend/src/routes/accounts.ts`, `backend/src/routes/imports.ts` and the mobile local ledger
  (`mobile/src/services/local/ledger.ts`) all use it.
- **"Opening Balance" was editable and deletable.** It is now a system category owned by "Opening
  balances" like the investment, credit-card, loan, liquid-cash and receivable keys, so renaming or
  deleting it returns `409 CATEGORY_LOCKED` and the category manager shows the lock chip instead of
  edit/delete.
- **The phone listed credit cards as loans.** `mobile/src/services/local/finance.ts` compared the
  sub-type against the display label `"credit card"`, which never matches the stored `credit-card` key,
  so cards appeared under loans and never under cards. Both lists now read the owning feature from the
  catalog.

## Unreleased — feature categories locked and de-duplicated

### Fixed

- **Categories that features read on were editable, and some existed twice.** Investments, credit cards,
  loans, liquid cash and receivables are identified by category, so renaming or deleting one broke the
  screen that reads it, and creating "Mutual Fund" from the investment form produced a second row beside
  the seeded one. `backend/src/lib/categories.ts` now holds one catalog (key, label, owning feature);
  `Category.key` and `Category.isSystem` are stored, a migration merges the duplicates by key, and every
  write path — accounts, investments, imports, user-data import, MCP — stores the key. Renaming or
  deleting a locked row returns `409 CATEGORY_LOCKED` naming the feature, and creating a duplicate
  returns `409`.
- **The Chart of Accounts category manager showed a lock nobody could see the reason for.** Locked rows
  now carry a chip naming the owning feature instead of edit and delete buttons (web
  `ChartOfAccountsTab.tsx`, mobile `app/chart-of-accounts.tsx` and `app/settings/categories.tsx`), usage
  is counted by key, and keys render as human labels. The mobile local API canonicalises sub-types,
  folds existing duplicates on load, and answers the same 409s offline.

## Unreleased — documentation rewritten, configuration defaults corrected

### Added

- **A real date picker instead of the browser's native one.** `system/DatePicker.tsx` wraps the shadcn
  calendar in a popover: Monday-first month grid, 40×44 px day cells, disabled future days, a Today/Latest
  shortcut, and a compact `pill` variant for the net worth "as of" chip. It replaces every
  `<input type="date">` in the web app — transactions filter, reports period, budget week start, goal
  target date, recurring rule start/end, debt due date, split expense date and the overview as-of chip.
- **README rewritten for the whole product**, not just the mobile app: what the app is and who it is for,
  a feature tour of all 18 dashboard panels, architecture diagram, five-minute quick start, one
  configuration table per package with the five variables the API requires to boot, an API overview of
  every route group, the MCP setup with all 20 tools and the draft-write model, the mobile app, testing,
  Docker deployment and a troubleshooting table.
- **`AGENT.md`**: the map a coding agent needs — the six invariants (paise, signed balanced splits,
  ledger-service writes, soft delete, derived balances, token write mode), repository map,
  feature → route → service → panel table, how to run and verify, a checklist for adding a feature,
  and the pitfalls that have cost time before.

### Fixed

- **The 1M / 3M / 6M / 1Y switch looked dead.** It already scoped the cash-flow and trajectory windows but
  the hero's change chip was hard-coded to "vs last month" and compared against the previous snapshot
  whatever the range. It now compares against the snapshot at the start of the selected window, names it
  ("vs 3 months ago", "in the last 6 months"), shortens the hero sparkline to the same window, and reads
  "No earlier history in this range" on a ledger younger than the window.
- **The overview's left column left a tall empty block under the net worth card.** The hero was stretched
  to the height of the financial-health rail, so its contents sat at the top of a card several hundred
  pixels too tall. The hero now takes its natural height and the four pulse tiles (cash in, cash out, net
  flow, savings rate) moved into the same column beneath it, so the column ends level with the rail.
- **Net worth "as of" a date now drives the insights, not just the headline.** `GET /api/networth/breakdown`
  (new, `?date=YYYY-MM-DD`) rebuilds every account balance from completed splits up to that day;
  picking a date recomputes the hero total, the assets and liabilities tiles and both drill-in lists from
  that breakdown. A date before the first posting now reads ₹0 across the card instead of showing today's
  balances next to it.
- **Net worth drill-ins listed the wrong accounts.** Clicking Liabilities in the overview insight sheet
  showed every account with a negative balance, including income accounts, and the Assets list picked up
  expense accounts. Both sides now come from `balanceSheetAccounts()` in `frontend/src/lib/finance.ts`:
  assets are ASSET accounts holding value, liabilities are LIABILITY accounts, and income, expense and
  equity accounts never appear on either side — matching the totals above them. The sheet's subtitle no
  longer promises "any account sitting below zero", and its count reads "1 account", not "1 accounts".
- **Income insight counted a refund as income.** The income bars took `Math.abs()` of every income split,
  so a debit back to an income account raised income instead of lowering it; they now use the same sign
  rule as the cashflow trend.
- **Recorded settlements vanished in the mobile app's offline mode.** The local API's `/splits` routes
  returned their payload unwrapped while every other route, the backend and all splits hooks use the
  `{ data }` envelope, so `res.data.data` was `undefined`: creating a group threw, and a recorded
  settlement came back empty, leaving the balance and transfer list unchanged. The local router now wraps
  all thirteen splits routes; create group, add expense and mark settled all persist and read back.
- **API port was documented three different ways.** `backend/.env.example` now sets `PORT=3005` and
  says that `frontend/vite.config.ts` proxies `/api` and `/mcp` to it. `frontend/.env.example` no longer
  tells you to set `VITE_API_URL=http://localhost:3000`, which bypassed the proxy and broke every
  request; it now uses the relative `/api`. `mobile/.env.example` points at `3005` and explains the LAN
  address for devices.
- **The mobile login screen pre-filled `http://localhost:3000/api`** from two hard-coded fallbacks, so a
  working connection was replaced by a dead one when the URL was edited. Both now read the resolved
  `api.defaults.baseURL`.
- **Password-reset links pointed at the API origin**, where the `/reset-password` page does not exist.
  `APP_URL` in the example now uses the Vite origin, which serves the page and proxies verification.
- Removed `GEMINI_API_KEY` from `backend/.env.example`: the backend never read it. The key is entered in
  the mobile app and kept in the device secure store.

## Unreleased — every screen on the design system, parity gaps closed

### Added

- **Reconcile** (`mobile/app/reconcile.tsx`): pick an asset or liability account, tick the entries
  the statement shows, compare the closing balance and mark them cleared against
  `/reconciliation/:accountId/{lines,summary,complete,undo}`.
- **Statement import** (`mobile/app/import.tsx`): choose a CSV, Excel or OFX file, preview the rows
  with duplicate and match badges, then commit only the new ones through `/import/{preview,commit}`.
- **Connect AI** (`mobile/app/connect-ai.tsx`): issue MCP tokens with a read or read+write scope,
  show the token once, revoke them, and read the recent tool calls from `/mcp/*`.
- Reconcile is reachable from a ledger screen, and all three from Settings.

### Changed

- **finScript manual, data modules rewritten** (`frontend/src/pages/FinScriptManualPage.tsx`): one
  block per module (accounts, budgets, transactions, spending, forecast, goals, loans, cards,
  investments, recurring, netWorth, run context) listing how to reach it — global list, `account()`
  style lookup, `.where()`/`.map()`/`.sum()`, `transactions({ days, since, contains, account })` — and
  every attribute with its type and meaning, plus what `lines` holds and the 90-day/500-row/200-row
  windows.
- Three attribute names in the manual were wrong and are corrected against the services: budget
  `pace` is `ON_TRACK`/`WATCH`/`OVER` (not `SOFT`/`HARD`/`OK`), goal `status` is
  `ON_TRACK`/`BEHIND`/`DONE` (not `ACTIVE`/`COMPLETED`), and plan periods are
  `WEEKLY`/`MONTHLY`/`YEARLY`/`CUSTOM`.
- Accounts, Investments, Debts, Settings, Chart of accounts, Ledger, Account detail/history,
  Add/Edit account, Add/Edit investment, Notifications, Trash, Analytics, Categories, Sessions and
  the three Automation screens now use the shared design system (tokens, `Screen`, `Card`,
  `ListItem`, `Money`, `Chip`, `Sheet`) instead of per-screen NativeWind classes.
- Account and investment rows use `Money` on integer paise; the investment form computes cost basis
  with `decimalToMinor((units × price).toFixed(2))` instead of float arithmetic on the raw product.
- Settings drives the theme through the design-system `ThemeProvider` (system, dark, light, AMOLED)
  rather than NativeWind's colour scheme.

### Fixed

- Reports pushed `/ledger`, a route that does not exist (only `/ledger/[id]` does). It now offers
  Chart of accounts and Reconcile.

## Unreleased — Expo app brought level with the web app

### Fixed

- **Report figures were 100× too small.** `/reports/*`, `/insights*` and `/tax/*` send rupee
  decimals (`"1234.56"`), while budgets and transactions send integer paise. Both went through
  `minor()`, which truncated the decimals. Added `decimalToMinor()` in `src/lib/money.ts` and
  routed every report, insight, tax and forecast value through it.
- **The design-system token module crashed on import.** `buildColors()` treated a single colour
  triple `[h, s, l]` as an array of triples and tried to destructure a number. It now checks the
  first element, so `tokens.ts` can be imported at runtime (the palette test caught this).
- **Tab bar linked to a route that did not exist.** `/plan` was registered in `app/(tabs)/_layout.tsx`
  with no screen behind it; the Plan tab now exists.
- Empty responses in local mode made each new query throw React Query's "data cannot be
  undefined". Budgets, goals and safe-to-spend now fall back to empty values.
- Screen eyebrows used `--primary` (4.1:1 on black); they now use `--primary-strong`, and the login
  title and tagline read their colours from the theme instead of the legacy classes. The browser
  check reports zero low-contrast text at 390 and 1280.

### Added

- **Plan tab** (`app/(tabs)/plan.tsx`): safe-to-spend hero with the 30-day horizon, budgets with
  pace, projected overspend and per-day allowance, goals with progress and quick funding, bills
  list, and shortcuts to splits and tax.
- **Screens**: insights (net, income/expense, top categories, insight cards), global search,
  reports (P&L, balance sheet, cash flow, trial balance with period presets), tax (advance tax,
  deductions, capital gains, disclaimer), bills (`/recurring`: 30-day forecast, rule actions,
  suggestions), splits list, split group detail (balances, fewest-transfers settle up, expenses,
  members) and budget detail (categories, limits, delete).
- **Data layer**: typed hooks for budgets, goals, recurring, splits, reports, tax, reconcile,
  import, search and portfolio analytics; `decimalToMinor` for decimal endpoints.
- **Tests**: Jest suite run with `npm test` — 39 tests over money parsing and formatting, cash flow and
  category totals, budget pace boundaries, and palette parity with `frontend/src/index.css`.
- **CI**: `.github/workflows/mobile-checks.yml` runs `npm run typecheck` and `npm test` on changes
  under `mobile/`.
- More/Settings rows linking Insights, Reports, Splits, Bills and Tax.

### Changed

- The mobile palette follows the web's OLED Void tokens (`frontend/src/index.css`) rather than the
  generated green accent direction, so the two apps match; light, dark and AMOLED are generated
  from one token file.

### Still open

- The More/Settings screen itself is still on the legacy NativeWind styling.
- Backend-backed write flows (create budget, post a bill, settle a split) were not exercised in
  this workspace: no backend was running.
- Screenshots exist for Home and Plan in local mode only; the three-theme set is not captured.
