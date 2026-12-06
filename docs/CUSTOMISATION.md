# Customising FinTrack

FinTrack ships one way, then lets you change the parts you look at every day: the colours, how
much the interface moves, the screen you land on, and the cards on the overview. This page
explains what each setting does, where it lives, and what to do when something ends up in a shape
you did not intend.

It is written for anyone using the app — no configuration file or restart is needed, and nothing
here changes your ledger.

## First five minutes

Four changes cover most of what people want:

1. **Open Profile** (bottom of the sidebar on a wide screen, the last item in the tab bar on a
   phone).
2. **Pick colours** in the *Appearance* card: theme, palette and accent.
3. **Choose a start screen** in *Where FinTrack opens* — Overview, Transactions, Budgets & goals or
   Reports.
4. **Open the overview and press Customise** (next to the range switch) to move, resize or hide
   the cards you do not read, then press **Done**.

Every one of them is saved the moment you choose it, in this browser only.

## Appearance

The *Appearance* card on Profile holds three independent choices:

| Setting | Options | What it changes |
| --- | --- | --- |
| Theme | Dark, light, follow the system | The canvas and card colours underneath everything |
| Palette | Void, graphite, navy, violet | The neutral greys around the canvas and cards |
| Accent | Azure, violet, cyan, emerald, rose, or your own hex | Buttons, links, focus rings and chart emphasis |

A custom accent is lightened until white text on it clears 4.5:1 contrast, so a colour you like
never makes a label unreadable. The choice applies before the first paint, so a reload does not
flash the default colours first.

## Motion

Profile → *Motion and the overview* has two states:

- **Follow the device** (default) — the app uses your operating system's reduced-motion setting.
- **Reduce motion** — the app stops moving regardless of the device.

With motion reduced:

- CSS transitions and animations finish immediately (panels, hover states, chevrons, drawers).
- Overview bar charts render at full height instead of growing from zero.
- Money figures appear at their final value instead of counting up.
- Screen-change transitions still follow the operating system setting, because those run in
  JavaScript rather than CSS.

## The overview cards

The overview is a list of eleven independent cards: net worth, budget pulse, money in and out,
financial health, cashflow, where money went, net worth trend, signals, recurring, recent activity
and accounts.

Press **Customise** next to the range switch to edit the layout:

- **Move** — drag a card by the grip handle at its top-left. With the handle focused, the arrow
  keys move the card one place at a time.
- **Resize** — the left and right arrows step a card through Quarter, Third, Half, Two thirds and
  Full width. On a wide screen you can also drag the small blue grip on the card's right edge.
- **Hide** — the × removes the card from the page. Hidden cards wait under **Hidden cards** in the
  customise bar; press one to bring it back.
- **Reset layout** — returns every card to its default place, width and visibility.

Widths are measured in columns out of twelve on a wide screen; rows are filled in the order the
cards are listed. On a phone every card takes the full width, in the same order.

Your arrangement is stored in this browser and survives reloads and sign-outs. It is not part of
your account, so it does not follow you to another browser or device.

## Remembered choices

These are saved and restored without a setting to press:

| Choice | Where it is made | Stored under |
| --- | --- | --- |
| Theme, palette, accent | Profile → Appearance | `theme` (next-themes), `fintrack.palette`, `fintrack.accent`, `fintrack.accent.custom` |
| Start screen | Profile → Where FinTrack opens | `fintrack:landing` |
| Motion | Profile → Motion and the overview | `fintrack:motion` |
| Overview card order, widths, hidden cards | Overview → Customise | `fintrack:overview-layout` |
| Overview chart range (1M, 3M, 6M, 1Y) | Overview → range switch | `fintrack:overview-range` |

Clearing site data in the browser returns every one of these to its default; your ledger is
unaffected because it lives in the database, not in the browser.

## Getting around automations

The Automations tab is built around three steps, shown at the top of the page with live progress
taken from your own automations:

1. **Start from a template** — the templates fill in a trigger and a script; you adjust the
   amounts.
2. **Rehearse it** — a rehearsal runs the script against today's balances and lists the entries it
   would post, without writing anything.
3. **Switch it on** — a live automation runs on its schedule, event or webhook.

Under the guide:

- **Filters** — *All*, *Live*, *Drafts* and *Needs attention* (automations with failed runs) with
  their counts, plus a search that matches a name, description, trigger or the script itself.
- **Details on a card** — *What it does, and what it runs on* opens the trigger in words, the last
  run, the variable and secret counts, the first lines of the script, and shortcuts to the run
  history, the editor and the finScript manual.
- **Templates panel** — every template, with the trigger each one uses; *All N* shows the rest.
- **Editor** — numbered steps end with *Check it, then switch it on*, which lists exactly what is
  missing before a save will succeed.

Two links leave the tab for reference material: the finScript manual at `/finscript` (syntax,
functions, worked recipes, a live sandbox) and `/api-docs` for the API and MCP surface.

## Troubleshooting

**The overview lost a card.** Press Customise; a hidden card is listed under *Hidden cards*. If the
card is gone from that list too, press **Reset layout**.

**The layout looks wrong after resizing.** *Reset layout* in the customise bar, or *Reset overview
layout* on Profile, restores the defaults.

**Everything is cramped or lopsided on a laptop.** Cards snap to widths that add up to twelve
columns; a row with a Full-width card leaves no space beside it. Set the neighbouring cards to
Two thirds and Third to fill a row.

**Reduce motion did nothing.** Confirm Profile → Motion shows *Reduce motion* selected. If the
screen still animates between tabs, that transition follows the operating system setting rather
than the app's.

**A setting did not follow me to another device.** Appearance, motion, start screen and the
overview layout are per browser by design, so a work laptop can stay light and a phone dark.

**I want the defaults back everywhere.** Clear site data for the app's address, then sign in
again. Nothing in the ledger changes.
