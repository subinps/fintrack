# finScript

finScript is the language every FinTrack automation runs on. It reads your
accounts, budgets, transactions, goals, loans, cards, holdings and recurring
rules, then posts balanced double-entry transactions through the same ledger the
app uses.

One statement per line, English keywords, blocks closed with `end`. There is no
JavaScript in a script: no `eval`, no network, no file access, no host objects.

- **For whom:** anyone who wants the ledger to react on its own — a sweep on pay
  day, a monthly budget check, a notification when a card is near its limit.
- **Where:** the Automations page in the app, or the manual at `/finscript`.
- **Language source of truth:** [`backend/src/services/finscript.ts`](../backend/src/services/finscript.ts);
  the run loop and every cap are in [`backend/src/services/automation.ts`](../backend/src/services/automation.ts).

## Your first script

```finScript
#finScript
log("You have " + text(len(accounts)) + " accounts")

for a in accounts
  log(a.name + ": " + formatINR(a.balancePaise))
end
```

Save, then **Rehearse**: the script runs against your real data and writes
nothing. The log shows one line per account. Press **Run** only once the
rehearsal reads the way you expect.

## How a run happens

1. **Snapshot.** The last 90 days of transactions (up to 500 rows), every
   account, budget, goal, loan, card, holding, recurring rule and net worth are
   read once. A post made later in the script does not change what the modules
   return.
2. **Parse, then walk.** A missing `#finScript` line (line 1) or a syntax error
   stops the run before any money moves. The walk counts steps and stops a
   runaway loop.
3. **Queue.** `post()`, `spend()`, `earn()`, `transfer()` and `goalContribute()`
   queue entries; `log()` and `notify()` queue lines. Nothing is written yet.
4. **Write.** A real run resolves every account name in the script first — one
   unknown name means nothing is posted — then writes each entry as its own
   balanced transaction stamped `AUTOMATION`. Notifications go out only when no
   post failed.
5. **Record.** The run stores its status (`OK`, `FAILED`, `DRY_RUN`, `SKIPPED`),
   logs, error, transaction ids and duration on the automation. Three failed
   real runs in a row pause it; a rehearsal never counts.

## Syntax

```finScript
#finScript                 // required, first line
// a comment

let amount = 250000        // a variable; assign with amount = 260000
const label = "Rent"       // cannot be reassigned
let names = ["HDFC Savings", "Piggy Bank"]
let meta = { note: "sweep", date: today() }

if amount > 200000 and label != ""
  log(label + " is large")
else if amount > 0
  log("small")
else
  log("nothing")
end

for a in accounts
  if a.balancePaise < 0
    continue
  end
  log(a.name)
end

let i = 0
while i < 3
  i = i + 1
end

fn doubled(n)
  return n * 2
end
```

- Blocks: `if` / `else if` / `else`, `for … in …`, `while`, `fn … end`, all
  closed with `end`.
- `break` and `continue` inside loops, `return` inside a function.
- A `fn` may be recursive (32 calls deep). Calls are positional, with no
  optional parameters.
- A call may span several lines while its brackets stay open.

## Values

A value is a number, text, `true`/`false`, `null`, a list `[ ]` or a record
`{ }`. **Money is always paise**: `500000` is ₹5,000.00, `paise(5000)` is the
same amount written in rupees.

Falsy values are `0`, `""`, `[]`, `null` and `false`. Everything else is true —
including the text `"0"`.

`+` adds numbers, joins two lists, and concatenates when either side is text:
`"5" + 1` is `"51"`. Arithmetic other than `+` reads numeric text (`"5" * 2` is
`10`). `10 == "10"` is false, and comparing a number with text stops the run.

Dates are text in `YYYY-MM-DD`, so they compare and sort like text. `date()` is
strict — `"2026-2-6"` is rejected.

## The data you get

| Module | Fields |
| --- | --- |
| `accounts` | `name`, `type`, `subType`, `balancePaise` |
| `transactions` | `id`, `date`, `description`, `amountPaise`, `lines[{ account, amountPaise }]` |
| `budgets` | `name`, `period`, `percentUsed`, `pace` (`ON_TRACK`/`WATCH`/`OVER`), `spentPaise`, `limitPaise`, `remainingPaise`, `daysLeft` |
| `goals` | `name`, `targetPaise`, `savedPaise`, `remainingPaise`, `percentComplete`, `status`, `targetDate`, `monthsLeft`, `requiredMonthlyPaise`, `account` |
| `loans` | `name`, `principalPaise`, `outstandingPaise`, `interestRate`, `emiPaise`, `monthsRemaining`, `nextDue`, `daysToDue`, `progressPercent` |
| `cards` | `name`, `outstandingPaise`, `creditLimitPaise`, `availablePaise`, `utilisationPercent`, `minimumDuePaise`, `nextDue`, `daysToDue` |
| `investments` | `name`, `symbol`, `units`, `investedPaise`, `valuePaise`, `gainPaise`, `gainPercent`, `weightPercent` |
| `recurring` | `name`, `amountPaise`, `frequency`, `nextDate`, `account`, `active` |
| `netWorth()` | `assetsPaise`, `liabilitiesPaise`, `netWorthPaise` |
| `transactions({ days?, since?, contains?, account? })` | entries in the window, at most 200 |
| `spending(days?, categories?)` | rows of `name`, `amountPaise`, `share` |
| `forecast(days?)` | rows of `date`, `inflowPaise`, `outflowPaise`, `balancePaise` |
| `vars.<name>` | text up to 200 characters, or a number |
| `secrets.<name>` | text up to 400 characters, decrypted only for the run |
| `event.type` | `MANUAL` or a ledger event such as `transaction.created` |
| `today()` | the run date, `YYYY-MM-DD` |

Reading a field a record does not have gives `null`; indexing a missing key
(`record["nope"]`) is an error. A list is not a record: `accounts.len` fails,
`len(accounts)` works.

## Actions

```finScript
post("Rent", [
  { account: "Rent", amount: paise(25000) },
  { account: "HDFC Savings", amount: -paise(25000) }
], { date: "2026-12-01" })

spend("HDFC Card", "Food", paise(450), "Lunch")
earn("HDFC Savings", "Salary", paise(50000), "December salary")
transfer("HDFC Savings", "Emergency Fund", paise(5000))
goalContribute("Goa trip", paise(2000))
notify("Sweep done", "Moved " + formatINR(paise(5000)))
```

- `post(description, lines, options?)` needs at least two lines that sum to
  zero, debits positive; `options` is `{ date?, status? }` (`DRAFT` posts an
  entry you finish in the UI). A misspelt line key reads as 0.
- `spend`, `earn`, `transfer` and `goalContribute` are shortcuts for the same
  postings; the amount is paise and positive.
- `notify()` sends to your inbox; `log()` writes to the run log.

## Functions

Every function, in the groups the reference uses. `x.f(a)` is the same call as
`f(x, a)`.

**Money:** `paise`, `rupees`, `formatINR`, `percent`.

**Numbers:** `round`, `floor`, `ceil`, `abs`, `clamp`, `min`, `max`, `number`,
`type`, `isEmpty`, `isNull`.

**Text:** `text`, `upper`, `lower`, `trim`, `split`, `join`, `replace`,
`startsWith`, `endsWith`, `contains`, `slice`, `len`.

**Lists:** `count`, `sum`, `avg`, `sumBy`, `avgBy`, `sort`, `sortBy`, `reverse`,
`unique`, `where`, `map`, `first`, `last`, `contains`, `indexOf`, `join`,
`slice`, `range`, `keys`, `values`.

**Dates:** `today`, `date`, `addDays`, `addMonths`, `daysBetween`,
`startOfMonth`, `endOfMonth`, `dayOfMonth`, `monthOf`, `yearOf`, `monthName`,
`dayName`.

**Your data:** `account`, `hasAccount`, `balance`, `budget`, `goal`, `loan`,
`investment`, `netWorth`, `transactions`, `spending`, `forecast`.

**Actions:** `post`, `spend`, `earn`, `transfer`, `goalContribute`, `notify`,
`log`, `assert`.

Methods on text: `upper`, `lower`, `trim`, `split`, `replace`, `startsWith`,
`endsWith`, `contains`, `slice`, `len`. On lists: `len`, `count`, `first`,
`last`, `join`, `contains`, `indexOf`, `slice`, `reverse`, `sum`, `avg`,
`sumBy`, `avgBy`, `map`, `where`, `sortBy`, `sort`, `unique`. Text has
`contains()` but no `indexOf()` — that one is for lists.

The manual at `/finscript` gives every function's arguments, return value and a
worked example; `frontend/src/pages/FinScriptManualPage.tsx` is its source.

## Errors

The interpreter names the line and says what it expected. Common ones:

| Message | Fix |
| --- | --- |
| `Start the script with #finScript on the first line` | add the marker line |
| `Block needs a closing "end"` | close the open block |
| `Unknown name "x" — check the spelling, or define it with let` | declare it first |
| `"x" is already defined here — use a different name or assign it` | assign without `let` |
| `No account named "X" — you have …` | use the name shown on the Accounts page |
| `The transaction lines must sum to zero (debits positive, credits negative)` | balance the lines |
| `Cannot compare number with string` | convert with `number()` first |
| `Script exceeded its step budget of 100000 steps — check for a loop that never ends` | fix the loop exit |

The full list of forty messages is on the manual page.

## Limits

| Limit | Value |
| --- | --- |
| Steps per run | 100,000 |
| Nested blocks | 64 |
| Nested function calls | 32 |
| Posts per run | 100 |
| Notifications per run | 20 |
| Log lines per run | 200 (each cut at 500 characters) |
| Script length | 20,000 characters |
| Idempotency | one post per automation, hour and line position |
| Pause | after 3 failed real runs in a row |

## Where to read more

- `/finscript` in the app — the manual: operators, methods, every function, every
  error, execution order, recipes and a live sandbox.
- [`docs/OPERATIONS.md`](OPERATIONS.md) — migrations, jobs, backups and incident
  checks.
