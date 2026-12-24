import { Suspense, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '@/lib/lazy-retry';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Code2,
  Copy,
  ListChecks,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { useFinScriptEval, type FinScriptEvalResult } from '@/hooks/useAutomations';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocShell } from '@/components/editorial/DocShell';
const FinScriptEditor = lazyWithRetry(() => import('@/components/automations/FinScriptEditor').then((m) => ({ default: m.FinScriptEditor })));

const SECTIONS = [
  { id: 'start', label: 'Start here', group: 'Getting started' },
  { id: 'basics', label: 'Values & text', group: 'The language' },
  { id: 'operators', label: 'Operators & truth', group: 'The language' },
  { id: 'logic', label: 'Logic & loops', group: 'The language' },
  { id: 'data', label: 'Data modules', group: 'The language' },
  { id: 'methods', label: 'Methods', group: 'The language' },
  { id: 'actions', label: 'Actions', group: 'The language' },
  { id: 'functions', label: 'Function reference', group: 'Reference' },
  { id: 'recipes', label: 'Recipes', group: 'Reference' },
  { id: 'trouble', label: 'When it breaks', group: 'Reference' },
  { id: 'limits', label: 'Safety', group: 'Reference' },
  { id: 'runs', label: 'How a run executes', group: 'Safety' },
  { id: 'sandbox', label: 'Live sandbox', group: 'Try it' },
] as const;

const STARTER = `#finScript
// Your first script: say hello to every account you own.
log("You have " + text(len(accounts)) + " accounts")

for a in accounts
  log(a.name + ": " + formatINR(a.balancePaise))
end`;

const EXAMPLES: { label: string; script: string }[] = [
  { label: 'Hello accounts', script: STARTER },
  {
    label: 'Budget check',
    script: `#finScript
// Which budgets need attention this month?
for b in budgets
  if b.percentUsed >= 80
    log("Watch: " + b.name + " is at {text(round(b.percentUsed))}%")
  else
    log(b.name + " is comfortable at {text(round(b.percentUsed))}%")
  end
end`,
  },
  {
    label: 'Where money went',
    script: `#finScript
// Last 30 days, biggest categories first.
let rows = spending(30)
let total = 0
for row in rows
  log(row.name + " - " + formatINR(row.amountPaise) + " (" + text(row.share) + "%)")
  total = total + row.amountPaise
end
log("Total: " + formatINR(total))`,
  },
  {
    label: 'Preview a transfer',
    script: `#finScript
// A rehearsal: nothing is written, the entry is only reported.
let first = accounts[0].name
let second = accounts[1].name
transfer(first, second, paise(500), "Weekly savings")
log("Would move ₹500 from " + first + " to " + second)`,
  },
];

const REFERENCE_GROUPS: {
  group: string;
  blurb?: string;
  items: { sig: string; desc: string; ret?: string; ex?: { code: string; output: string } }[];
}[] = [
  {
    group: 'Money',
    blurb: 'Amounts are paise, always. These turn a rupee figure into paise and back, and format for people rather than arithmetic.',
    items: [
      {
        sig: 'paise(rupees)',
        desc: 'Rupees to paise, rounded to the nearest paise. Use it on every literal amount so a rupee figure is never posted as paise. Numeric text is accepted, so paise(vars.amount) works on a value typed in the editor.',
        ret: 'number (paise)',
        ex: { code: 'paise(450)   paise("12.5")', output: '45000   1250' },
      },
      {
        sig: 'rupees(paise)',
        desc: 'The other way, for display and for arithmetic in rupee terms.',
        ret: 'number (rupees)',
        ex: { code: 'rupees(45000)', output: '450' },
      },
      {
        sig: 'formatINR(paise)',
        desc: 'Readable money with the rupee sign and Indian grouping. For messages and logs only - it returns text, so never add it to an amount. A numeric text is accepted: formatINR(vars.cap) reads ₹250.00 from "25000" because those are 25000 paise, not 25000 rupees.',
        ret: 'text',
        ex: { code: 'formatINR(250000)', output: '₹2,500.00' },
      },
      {
        sig: 'percent(part, whole)',
        desc: 'part as a percentage of whole, to one decimal. 0 when whole is 0, so a fresh budget does not divide by zero.',
        ret: 'number',
        ex: { code: 'percent(842000, 1500000)', output: '56.1' },
      },
    ],
  },
  {
    group: 'Numbers',
    blurb: 'Everything here returns a number unless it says otherwise. A text that is not numeric counts as 0 where a number is demanded.',
    items: [
      { sig: 'round(n, digits?)', desc: 'Round to a whole number by default, or to digits. Half values go up.', ret: 'number', ex: { code: 'round(2.5)   round(2.345, 2)', output: '3   2.35' } },
      { sig: 'floor(n)  ceil(n)  abs(n)', desc: 'Round down, round up, drop the sign.', ret: 'number', ex: { code: 'floor(2.9)   ceil(2.1)   abs(-45)', output: '2   3   45' } },
      { sig: 'clamp(n, low, high)', desc: 'Keep n inside low…high. A cap applied to a projection or a sweep amount.', ret: 'number', ex: { code: 'clamp(120, 0, 100)', output: '100' } },
      { sig: 'min(a, b, …)  max(a, b, …)', desc: 'Smallest or largest of the arguments, or of a single list.', ret: 'number', ex: { code: 'max([100, 250, 50])', output: '250' } },
      { sig: 'number(value)', desc: 'Text, a variable or a boolean to a number. 0 when the text is not numeric at all, which hides a typo - assert() on the value first when it matters.', ret: 'number', ex: { code: 'number("42")   number("12abc")', output: '42   0' } },
      { sig: 'type(value)', desc: 'The type name, for logs and assertions. A number is “number”, text is “string”, a list is “a list”, a record is “object”, a boolean is “boolean” and nothing is “nothing”.', ret: 'text', ex: { code: 'type(1)   type("a")   type([1])', output: 'number   string   a list' } },
      { sig: 'isEmpty(value)  isNull(value)', desc: 'Whether text or a list has nothing in it, or whether a value is nothing - the difference between a field that is absent and one that holds 0.', ret: 'boolean' },
    ],
  },
  {
    group: 'Text',
    blurb: 'Text is joined with +, compared letter by letter, and never indexed by position: slice() is how you take a piece.',
    items: [
      { sig: 'text(value)', desc: 'Anything to text for joining messages. A number keeps its own text, and nothing becomes the word “nothing”.', ret: 'text', ex: { code: '"Total: " + text(250000)', output: 'Total: 250000' } },
      { sig: '"{expr}" in a string', desc: 'Interpolation: "Spent {formatINR(total)} this month" puts the value inline. The expression may call functions, but it may not contain a quote - build that piece in a variable first.', ret: 'text' },
      { sig: 'upper(s)  lower(s)  trim(s)', desc: 'Case changes and surrounding spaces removed.', ret: 'text', ex: { code: 'upper("rent due")   trim("  padded  ")', output: 'RENT DUE   padded' } },
      { sig: 'split(s, sep?)  join(list, sep?)', desc: 'Text to list and back. split defaults to a single space, join to ", ".', ret: 'list · text', ex: { code: 'join(split("a,b,c", ","), " | ")', output: 'a | b | c' } },
      { sig: 'replace(s, find, with)', desc: 'Replace every occurrence, not just the first.', ret: 'text', ex: { code: 'replace("a-b-c", "-", " ")', output: 'a b c' } },
      { sig: 'startsWith(s, p)  endsWith(s, p)', desc: 'Case-insensitive prefix and suffix checks - “SWIGGY” and “swiggy” answer the same.', ret: 'boolean', ex: { code: 'startsWith("EMI December", "emi")', output: 'true' } },
      { sig: 'contains(s, x)', desc: 'On text: is the piece in there. Case-insensitive, like the checks above. Text has no indexOf() - that one is for lists.', ret: 'boolean', ex: { code: 'contains("EMI December", "december")', output: 'true' } },
      { sig: 'slice(s, from, to?)', desc: 'A piece of text or list, positions starting at 0, the end excluded. A negative from counts back from the end: slice(name, -4) is the last four characters.', ret: 'text · list', ex: { code: 'slice("1234567890", 0, 4)', output: '1234' } },
      { sig: 'len(text)', desc: 'Characters, not bytes: len("₹") is 1.', ret: 'number', ex: { code: 'len("EMI")', output: '3' } },
    ],
  },
  {
    group: 'Lists',
    blurb: 'A list keeps its order. Most list functions return a new list, so they chain - cards.sortBy("daysToDue").map("name").',
    items: [
      { sig: 'len(list)  count(list)', desc: 'How many items. len() is the same call by another name.', ret: 'number', ex: { code: 'count(transactions({ days: 90 }))', output: 'the number of entries in the window' } },
      { sig: 'sum(list)  avg(list)', desc: 'Total and average of a list of numbers. Text numbers are read as numbers; a record in the list stops the run.', ret: 'number', ex: { code: 'sum([100, 250, 50])   avg([100, 250, 50])', output: '400   133.33' } },
      { sig: 'sumBy(list, field)  avgBy(list, field)', desc: 'Add up or average one field across records, without building the intermediate list first.', ret: 'number' },
      { sig: 'sort(list)  reverse(list)  unique(list, field?)', desc: 'Ordered, flipped, or without duplicates. sort() is numeric when every value looks like a number and alphabetical otherwise; unique() compares whole values, or one field when you name it.', ret: 'list', ex: { code: 'sort(["10", 9, "100", 20])   sort(["Delta", "alpha", "Bravo"])', output: '9, 10, 20, 100   alpha, Bravo, Delta' } },
      { sig: 'sortBy(list, field)', desc: 'Sort records by one of their fields, smallest first. A record missing the field sorts as nothing and lands first.', ret: 'list', ex: { code: 'cards.sortBy("outstandingPaise").map("name")', output: 'names, smallest balance first' } },
      { sig: 'where(list, field, value)', desc: 'Only the records whose field equals value, exactly. Works on text fields, numbers and dates alike, and keeps nothing at all when no record matches.', ret: 'list', ex: { code: 'count(accounts.where("nope", 1))', output: '0' } },
      { sig: 'map(list, field)', desc: 'Pluck one field from every record - the input to sum(), join() and a message.', ret: 'list', ex: { code: 'cards.map("outstandingPaise")', output: 'list of amounts' } },
      { sig: 'first(list)  last(list)', desc: 'The ends of a list. An empty list stops the run rather than handing back nothing, so guard with len(list) > 0.', ret: 'any' },
      { sig: 'contains(list, v)  indexOf(list, v)', desc: 'Is the value in the list, and at which position, counting from 0 (-1 when it is not there).', ret: 'boolean · number', ex: { code: 'indexOf([5, 6, 7], 6)   contains([5, 6, 7], 9)', output: '1   false' } },
      { sig: 'join(list, sep?)  slice(list, from, to?)', desc: 'A list to text with a separator (", " by default), or a sub-list. slice() accepts a negative start.', ret: 'text · list', ex: { code: 'join(slice([1, 2, 3, 4], -2), ", ")', output: '3, 4' } },
      { sig: 'range(from, to, step?)', desc: 'Numbers from..to-1 for a counted loop. A negative step counts down. step 0 is an error, and so is a range of more than 10,000 values.', ret: 'list', ex: { code: 'join(range(10, 0, -5), ", ")', output: '10, 5' } },
      { sig: 'keys(record)  values(record)', desc: 'The field names, or the field values, in the order the record holds them.', ret: 'list', ex: { code: 'join(keys({ a: 1, b: 2 }), ", ")', output: 'a, b' } },
    ],
  },
  {
    group: 'Dates',
    blurb: 'A date is text in YYYY-MM-DD, which is why dates compare and sort like text. Nothing here reads a timezone or a clock other than today().',
    items: [
      { sig: 'today()', desc: 'The run date as YYYY-MM-DD, in the account timezone. Stable for the whole run, so every line agrees on “today”.', ret: 'text', ex: { code: 'today()', output: '2026-12-06' } },
      { sig: 'date(text)', desc: 'Check a date and give it back. Strict: it must be YYYY-MM-DD with the zeros, so "2026-2-6" stops the run with “is not a date - write dates as "YYYY-MM-DD"”. Use it on a date that came out of a variable.', ret: 'text' },
      { sig: 'addDays(date, n)  addMonths(date, n)', desc: 'Move a date forward (positive) or back (negative). Month arithmetic clamps to the end of the month: 31 January plus one month is 28 February.', ret: 'text', ex: { code: 'addDays("2026-12-06", 10)   addMonths("2026-01-31", 1)', output: '2026-12-16   2026-02-28' } },
      { sig: 'daysBetween(from, to)', desc: 'Whole days from one date to another; negative when to is earlier.', ret: 'number' },
      { sig: 'startOfMonth(d)  endOfMonth(d)', desc: 'The first and last day of that month - the usual pair for a monthly window.', ret: 'text', ex: { code: 'startOfMonth("2026-12-18")   endOfMonth("2026-02-10")', output: '2026-12-01   2026-02-28' } },
      { sig: 'dayOfMonth(d)  monthOf(d)  yearOf(d)', desc: 'The pieces of a date, as numbers, for comparisons like monthOf(x) == monthOf(today()).', ret: 'number', ex: { code: 'dayOfMonth("2026-12-06")   monthOf("2026-12-06")   yearOf("2026-12-06")', output: '6   12   2026' } },
      { sig: 'monthName(n)  dayName(d)', desc: '"March" for a month number, "Friday" for a date - for messages a person reads.', ret: 'text', ex: { code: 'monthName(12)', output: 'December' } },
    ],
  },
  {
    group: 'Your data',
    blurb: 'These read the snapshot taken when the run started. A post made earlier in the same script does not change what they return.',
    items: [
      { sig: 'account(name)  hasAccount(name)', desc: 'One account record by name, or whether an account with that name exists. Names are matched case-insensitively; a miss on account() names the accounts you do have.', ret: 'record · boolean', ex: { code: 'hasAccount("hdfc savings")   hasAccount("ICICI")', output: 'true   false' } },
      { sig: 'balance(accountName)', desc: 'Current balance in paise. Positive on an asset or an expense, positive owe on a liability - the account’s own sign, not an absolute value.', ret: 'number', ex: { code: 'formatINR(balance("HDFC Savings"))', output: '₹12,845.00' } },
      { sig: 'budget(name)  goal(name)', desc: 'One budget or goal record by exact plan or goal name; an error listing nothing when no such plan exists.', ret: 'record' },
      { sig: 'loan(name)  investment(name)', desc: 'One loan or holding record by name, for rates, dues and gains.', ret: 'record' },
      { sig: 'netWorth()', desc: 'A record with assetsPaise, liabilitiesPaise and netWorthPaise, the same figures as the overview.', ret: 'record', ex: { code: 'formatINR(netWorth().netWorthPaise)', output: '-₹26,375.00' } },
      { sig: 'transaction(id?)', desc: 'One Transaction record { id, date, description, lines } by ledger id (or the triggering event transaction when id is omitted). Returns null when missing.', ret: 'record · null' },
      {
        sig: 'transactions({ days?, since?, contains?, account? })',
        desc: 'The entries in the window, at most 200. days counts back from today; since is an exact start date; contains matches text in the description, case-insensitively; account keeps entries that touch that account. Filters combine.',
        ret: 'list of records',
        ex: { code: 'count(transactions({ days: 90, contains: "basket" }))', output: '1' },
      },
      {
        sig: 'spending(days?, categories?)',
        desc: 'Spend per category over the window (30 days when omitted), biggest first, each row with name, amountPaise and share - the percentage of the window’s total. Pass a category name or a list of names to narrow it.',
        ret: 'list of records',
      },
      { sig: 'forecast(days?)', desc: 'The balance projected forward from recurring rules: one row per day with date, inflowPaise, outflowPaise and balancePaise.', ret: 'list of records' },
    ],
  },
  {
    group: 'Actions',
    blurb: 'Actions queue work for the end of the run. A rehearsal reports them; a real run posts them. Nothing here writes while the script is still walking.',
    items: [
      {
        sig: 'post(description, lines, options?)',
        desc: 'A balanced entry. lines is [{ account, amount }] and must sum to zero with at least two lines; amount is paise, positive on the debit side. options is { date?, status? } - date defaults to today, status to COMPLETED; "DRAFT" posts an entry you can finish in the UI. A misspelt key reads as 0, so rehearse before letting a script post a pair of zero lines.',
        ret: 'nothing (queues the entry)',
        ex: {
          code: 'post("Rent", [ { account: "Rent", amount: paise(25000) }, { account: "HDFC Savings", amount: -paise(25000) } ], { date: "2026-12-01" })',
          output: 'one entry, ₹25,000.00 from HDFC Savings to Rent, dated 1 December',
        },
      },
      { sig: 'spend(account, category, amount, description?)', desc: 'Shortcut for money leaving account into an expense account or category. The amount is paise and positive; without a description the entry is named “Spend - category”.', ret: 'nothing', ex: { code: 'spend("HDFC Card", "Food", paise(450), "Lunch")', output: 'Food +₹450.00 · HDFC Card -₹450.00' } },
      { sig: 'earn(account, category, amount, description?)', desc: 'The mirror of spend(): money arrives in account, credited from an income account. Without a description the entry is named “Income - category”.', ret: 'nothing', ex: { code: 'earn("HDFC Savings", "Salary", paise(50000), "December salary")', output: 'HDFC Savings +₹50,000.00 · Salary -₹50,000.00' } },
      { sig: 'transfer(from, to, amount, description?)', desc: 'Move money between two accounts, postings on both sides. The first account loses the amount, the second gains it.', ret: 'nothing' },
      { sig: 'goalContribute(goalName, amount, fromAccount?)', desc: 'Move money into the goal’s linked account, or into your largest asset account when the goal has none. The goal’s saved amount follows the account balance, so this is the way to fund one from a script.', ret: 'nothing' },
      { sig: 'notify(title, message)', desc: 'A notification in your inbox, with the automation as the source. At most 20 per run; the rest are dropped.', ret: 'nothing' },
      { sig: 'log(value, …)', desc: 'A line in the run log, joined with spaces. Cut at 500 characters, and at most 200 lines per run. The quickest way to see what a script thinks.', ret: 'nothing', ex: { code: 'log("Card used", formatINR(45900), "today")', output: 'Card used ₹459.00 today' } },
      { sig: 'assert(value, message?)', desc: 'Stop with your message when value is falsy - the guard that turns “the account is missing” into a sentence you wrote. It fails the real run and the rehearsal alike.', ret: 'nothing', ex: { code: 'assert(balance("HDFC Card") <= 0, "Card should be paid off")', output: 'line 2: Card should be paid off' } },
      { sig: 'throw message', desc: 'A statement, not a function: stop the script immediately with your own error. Useful at the end of a check that found something.', ret: '-' },
    ],
  },
];

const RECIPES: { title: string; blurb: string; script: string }[] = [
  {
    title: 'Sweep spare cash, keep a floor',
    blurb: 'Moves everything above a comfortable floor into savings.',
    script: `#finScript
let keep = number(vars.keepPaise)
if keep <= 0
  keep = 500000
end
let spare = balance("HDFC Savings") - keep
if spare >= 100000
  transfer("HDFC Savings", "Piggy Bank", spare, "Month-end sweep")
  log("Swept " + formatINR(spare))
else
  log("Under the floor, nothing swept")
end`,
  },
  {
    title: 'Spot an over-budget category',
    blurb: 'Fails the run with a message when any budget is past 100%.',
    script: `#finScript
let warn = ""
for b in budgets
  if b.percentUsed >= 100
    warn = warn + b.name + " over by " + formatINR(-b.remainingPaise) + "; "
  end
end
if len(warn) > 0
  throw "Over budget: " + warn
end
log("Every budget is inside its limit")`,
  },
  {
    title: 'Split payday three ways',
    blurb: 'Puts a slice of salary into savings and investing the day it lands.',
    script: `#finScript
let salary = paise(number(vars.salaryRupees))
let toSavings = round(salary * 20 / 100)
let toInvest = round(salary * 30 / 100)

transfer("HDFC Savings", "Emergency Fund", toSavings, "Payday: savings")
transfer("HDFC Savings", "Index Funds", toInvest, "Payday: investing")
notify("Payday split done", formatINR(toSavings) + " saved, " + formatINR(toInvest) + " invested")`,
  },
  {
    title: 'Top up a savings goal',
    blurb: 'Moves the monthly amount a goal still needs.',
    script: `#finScript
for g in goals
  if g.status != "DONE" and g.requiredMonthlyPaise != null and g.account != null
    goalContribute(g.name, g.requiredMonthlyPaise)
    log("Topped up " + g.name + " by " + formatINR(g.requiredMonthlyPaise))
  end
end`,
  },
  {
    title: 'Weekly spending digest',
    blurb: 'Reports where last week’s money went, top three first.',
    script: `#finScript
let week = spending(7)
let lines = map(week, "name")
let total = sumBy(week, "amountPaise")
if total == 0
  log("No spending recorded in the last 7 days")
else
  notify("Last 7 days: " + formatINR(total), join(slice(lines, 0, 3), " · "))
end`,
  },
  {
    title: 'Card payment radar',
    blurb: 'Warns about card dues in the next three days.',
    script: `#finScript
for card in cards
  if card.daysToDue != null and card.daysToDue <= 3
    notify(card.name + " is due " + text(card.nextDue), "Minimum " + formatINR(card.minimumDuePaise))
  end
end`,
  },
  {
    title: 'Forecast the next 30 days',
    blurb: 'Projects your balance from recurring rules.',
    script: `#finScript
let days = forecast(30)
for d in days
  log(d.date + " → " + formatINR(d.balancePaise))
end
if len(days) > 0
  log("Balance after the window: " + formatINR(last(days).balancePaise))
end`,
  },
  {
    title: 'Your own function: months of runway',
    blurb: 'Reusable logic, defined once with fn … end.',
    script: `#finScript
fn monthsOfRunway() 
  let spent = sumBy(spending(90), "amountPaise")
  if spent <= 0
    return 0
  end
  let monthly = spent / 3
  let cash = 0
  for a in accounts
    if a.type == "ASSET" and a.subType != "Investments"
      cash = cash + a.balancePaise
    end
  end
  return round(cash / monthly, 1)
end

let months = monthsOfRunway()
log("At the last three months' pace you have " + text(months) + " months of cash")`,
  },
  {
    title: 'Pace report for every budget',
    blurb: 'Uses the pace the app computes - ON_TRACK, WATCH or OVER - instead of guessing from the percentage.',
    script: `#finScript
for b in budgets
  if b.pace != "ON_TRACK"
    log(b.name + ": " + text(b.percentUsed) + "% used, " + formatINR(b.remainingPaise) + " left, " + text(b.daysLeft) + " days to go")
  end
end

let over = budgets.where("pace", "OVER")
if len(over) > 0
  notify("Budget overrun", join(over.map("name"), " · "))
end`,
  },
];

const TROUBLES: { message: string; fix: string }[] = [
  { message: 'Start the script with #finScript on the first line', fix: 'Add #finScript as line 1. It marks the file as finScript and saving is blocked without it.' },
  { message: 'Block needs a closing "end"', fix: 'Every if, for, while and fn closes with end on its own line. The error names the block still open.' },
  { message: 'Expected ), got "…" · Expected end, got "…"', fix: 'A bracket or a block was left open. A quote inside {…} of a string also breaks the call it sits in: build that piece in a variable first.' },
  { message: 'Unexpected "…"', fix: 'A word where a value belongs - usually a missing and or or between two conditions, or a keyword misspelt.' },
  { message: 'Unterminated string - close the quote', fix: 'A " was opened and never closed on that line.' },
  { message: 'Bad number', fix: 'Two dots in one number, or a minus in the wrong place. Write 0.5 as 0.5, not .5.' },
  { message: 'Unknown name "x" - check the spelling, or define it with let', fix: 'Names are case-sensitive and must be defined before use. The reference lists every built-in.' },
  { message: 'Unknown name "x" - define it with let first', fix: 'You assigned to a name that was never declared. Declare it once with let, then assign.' },
  { message: '"x" is already defined here - use a different name or assign it', fix: 'let declares a name once. To change it, write x = … without let.' },
  { message: 'Only variables and vars.<name> can be assigned', fix: 'Only variables and automation variables are assignable. Records are read-only snapshots; post() is how you change the ledger.' },
  { message: 'Unknown function "print" - check the manual, or define it with fn print(...)…end', fix: 'Printing is log(). The message lists the nearest names the language does have.' },
  { message: 'Unknown method ".toFixed()" on number', fix: 'The method does not exist for that value, or the value on the left is not the type the method needs. Use the function form from the reference.' },
  { message: '"value" has no field "len"', fix: 'Reading .field only works on a record. Lists count with len(list), not accounts.len.' },
  { message: 'No field "nope"', fix: 'record["key"] must name a real key. record.key answers nothing instead, which is how an optional field is checked.' },
  { message: 'Position 3 is outside the list (0 to 2)', fix: 'Positions start at 0 and there is no negative indexing. Use first()/last() or check len(list) first.' },
  { message: 'List positions must be whole numbers, starting at 0', fix: 'list[-1] and list[0.5] are not positions. slice(list, -2) is how you count from the end.' },
  { message: 'Only lists and records can be indexed with [ ]', fix: 'Text is not indexable. Use slice("text", 1, 2) or split() to work with pieces.' },
  { message: 'The left side of + must be a number, not object', fix: '+ adds numbers, joins two lists or concatenates when either side is text. A record has no +.' },
  { message: 'Cannot compare number with string', fix: 'Comparisons stay inside one type. Convert first: number(vars.cap) < 100.' },
  { message: 'Cannot divide by zero', fix: 'Guard the divisor: if whole > 0 then … end.' },
  { message: 'sum() must be a number, not object', fix: 'A list function was handed records. map("field") first: cards.map("outstandingPaise").sum().' },
  { message: 'first() was given an empty list · last() was given an empty list', fix: 'An empty list has no ends. Guard with len(list) > 0.' },
  { message: 'keys() needs a record · slice() needs text or a list', fix: 'The value on the left is not what the function reads. Look at the type with type(value).' },
  { message: 'for needs a list to loop over, for example for a in accounts', fix: 'A for loop needs a list. Loop over split(text, " ") or range(0, len(text)) instead.' },
  { message: 'range() needs a step other than 0 · range() produced more than 10,000 values', fix: 'Give range a real step and a span under 10,000 - a bigger list is a loop, not a range.' },
  { message: 'f() takes 2 values, you passed 1', fix: 'Call your fn with every parameter it names. There are no optional parameters.' },
  { message: '"2026-2-6" is not a date - write dates as "YYYY-MM-DD"', fix: 'Dates are strictly YYYY-MM-DD with leading zeros. Format the pieces first: yearOf(…) + "-0" + monthOf(…).' },
  { message: 'No account named "HDFC" - you have HDFC Savings, HDFC Card', fix: 'Use an account name exactly as the Accounts page shows it. The message names the closest ones you have.' },
  { message: 'No budget / goal / loan / investment named "X"', fix: 'The plan or holding name must match exactly what the page shows. Look it up once in a rehearsal.' },
  { message: 'The goal "Goa trip" has no linked account - link one on the Goals page', fix: 'goalContribute() moves real money, so the goal needs an account to move it into.' },
  { message: 'goalContribute() needs a source account - you have no other asset account', fix: 'Name the account to take the money from, or create a second asset account.' },
  { message: 'The transaction lines must sum to zero (debits positive, credits negative)', fix: 'Debits are positive and credits negative, and both sides must be equal. paise() both sides from one amount.' },
  { message: 'A transaction needs at least two lines (one debit, one credit)', fix: 'post() needs both sides, even when one amount is 0.' },
  { message: 'Each post() line needs { account, amount } · needs an account name · needs a numeric amount', fix: 'Each line is a record with exactly those two keys. amountPaise is not read - the key is amount, in paise.' },
  { message: 'post() needs (description, lines) or a record { description, lines }', fix: 'Pass the description and the list, or one record with both keys.' },
  { message: 'notify() needs a title', fix: 'notify(title, message) - the title is required, the message may be empty.' },
  { message: 'A run may post at most 100 transactions · may send at most 20 notifications', fix: 'The cap protects the ledger from a loop that posts on every pass. Batch inside the script instead of posting per row.' },
  { message: 'Script exceeded its step budget of 100000 steps - check for a loop that never ends', fix: 'A while condition never becomes false. Change a variable inside the loop and confirm the exit on a rehearsal.' },
  { message: 'Too many nested calls while running f() - is it calling itself forever?', fix: 'Calls may nest 32 deep. Give the recursion a base case that returns before it calls itself.' },
  { message: 'break only works inside a loop · continue only works inside a loop · return only works inside a function', fix: 'Move the statement into the block it belongs to, or take it out.' },
];

function CodeBlock({ code, onRun }: { code: string; onRun?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-block overflow-hidden">
      <div className="flex items-center justify-end gap-1 px-1.5 pt-1.5">
        <button
          type="button"
          aria-label="Copy script"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="flex h-6 w-6 items-center justify-center rounded-control border border-border bg-surface text-muted-foreground transition-colors hover:text-foreground"
        >
          {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        {onRun ? (
          <button
            type="button"
            aria-label="Run this script in the sandbox"
            onClick={onRun}
            className="flex h-6 items-center gap-1 rounded-control border border-border bg-surface px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <Play className="h-3 w-3" /> Run
          </button>
        ) : null}
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-words px-3 pb-2.5 pt-0.5 text-[11.5px] leading-relaxed">{code}</pre>
    </div>
  );
}

function Section({ id, title, icon, children }: { id: string; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-[hsl(var(--ed-rule))] pt-9 first:border-0 first:pt-0">
      <h2 className="ed-h3 mb-4 flex items-center gap-2.5 text-[clamp(1.3rem,1.15rem+0.6vw,1.7rem)] text-foreground">
        <span className="shrink-0 text-[hsl(var(--ed-accent))] [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
        {title}
      </h2>
      <div className="ed-prose space-y-4">{children}</div>
    </section>
  );
}

function Ref({
  signature,
  description,
  returns,
  example,
}: {
  signature: string;
  description: string;
  returns?: string;
  example?: { code: string; output: string };
}) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-border/60 py-2 last:border-0 sm:grid-cols-[260px_1fr] sm:gap-3">
      <code className="break-words font-mono text-[12px] text-foreground">{signature}</code>
      <div className="space-y-0.5">
        <span className="block text-[12.5px]">{description}</span>
        {returns ? (
          <span className="block text-[11.5px] text-muted-foreground">
            Returns <span className="font-mono text-foreground/80">{returns}</span>
          </span>
        ) : null}
        {example ? (
          <div className="mt-0.5 space-y-0.5">
            <code className="block break-words font-mono text-[11px] text-foreground/85">{example.code}</code>
            <code className="block break-words font-mono text-[11px] text-muted-foreground">→ {example.output}</code>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Attribute = { name: string; type: string; note: string };
type AccessForm = { code: string; note: string };
type DataModule = {
  id: string;
  name: string;
  kind: string;
  summary: string;
  access: AccessForm[];
  fields: Attribute[];
  note?: string;
};

const DATA_MODULES: DataModule[] = [
  {
    id: 'accounts',
    name: 'accounts',
    kind: 'list · global',
    summary:
      'Every account on the Accounts page, in chart order (asset, liability, income, expense, equity, then by name). This is where post() lands and where balance() reads from.',
    access: [
      { code: 'accounts', note: 'The whole list; len(accounts) counts it.' },
      { code: 'for a in accounts … end', note: 'One account per pass.' },
      { code: 'account("HDFC Savings")', note: 'One record by exact name, case-insensitive. On a miss the error lists the names you do have.' },
      { code: 'balance("HDFC Savings")', note: 'Just that account balancePaise, as a number.' },
      { code: 'hasAccount("HDFC Savings")', note: 'true or false - the guard to put before a post().' },
      { code: 'accounts.where("type", "LIABILITY")', note: 'Filter with an exact match. where() is exact, not a substring search.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The label on the Accounts page; lookups and posts match it case-insensitively.' },
      { name: 'type', type: 'text', note: 'ASSET, LIABILITY, INCOME, EXPENSE or EQUITY.' },
      { name: 'subType', type: 'text', note: 'Bank, Cash, Card, Food and Groceries and so on; empty text when the account has none.' },
      { name: 'balancePaise', type: 'number', note: 'Signed balance in paise: assets and expenses positive, liabilities and income negative.' },
    ],
  },
  {
    id: 'budgets',
    name: 'budgets',
    kind: 'list · global',
    summary:
      'One record per budget plan whose period contains today, with this period spend already summed across every account the plan groups.',
    access: [
      { code: 'budgets', note: 'Every plan that is live today.' },
      { code: 'for b in budgets … end', note: 'One plan per pass.' },
      { code: 'budget("Monthly essentials")', note: 'One record by exact plan name; an error when no plan matches.' },
      { code: 'budgets.where("pace", "OVER")', note: 'Plans already past their limit, or "WATCH" for the ones running ahead.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The plan name. A line inside a plan is not a separate record here.' },
      { name: 'period', type: 'text', note: 'WEEKLY, MONTHLY, YEARLY or CUSTOM.' },
      { name: 'spentPaise', type: 'number', note: 'Spend so far in the current period, grouped accounts included.' },
      { name: 'limitPaise', type: 'number', note: 'The plan limit for this period, in paise.' },
      { name: 'remainingPaise', type: 'number', note: 'limitPaise minus spentPaise; negative once the plan is over.' },
      { name: 'percentUsed', type: 'number', note: 'spentPaise as a percentage of limitPaise, e.g. 83.4.' },
      { name: 'daysLeft', type: 'number', note: 'Days left in the current period.' },
      { name: 'pace', type: 'text', note: 'ON_TRACK, WATCH (running ahead of the calendar) or OVER (past 100%).' },
    ],
    note: 'A plan with sub-lines is still one budget record; every grouped account is inside spentPaise, so summing groups yourself would double count.',
  },
  {
    id: 'transactions',
    name: 'transactions',
    kind: 'list · global',
    summary:
      'Completed, non-deleted transactions from the last 90 days, newest first, at most 500. Each row is a header plus its balanced lines.',
    access: [
      { code: 'transactions', note: 'The default window: 90 days, 500 rows.' },
      { code: 'transactions({ days: 30 })', note: 'A different window counted back from today.' },
      { code: 'transactions({ since: "2026-01-01" })', note: 'An explicit start date. days wins when both are given.' },
      { code: 'transactions({ contains: "swiggy" })', note: 'Description contains the text, case-insensitive.' },
      { code: 'transactions({ account: "HDFC Card" })', note: 'Only transactions with a line on that account.' },
      { code: 'for t in transactions({ days: 7 }) … end', note: 'Filters combine; the result is capped at 200 rows.' },
    ],
    fields: [
      { name: 'id', type: 'number', note: 'Ledger id. It is the same value as event.transactionId on transaction triggers.' },
      { name: 'date', type: 'text', note: 'YYYY-MM-DD.' },
      { name: 'description', type: 'text', note: 'Up to 200 characters, as it was typed.' },
      { name: 'lines', type: 'list', note: 'The balanced lines. Each one is a record of account and amountPaise.' },
      { name: 'lines[0].account', type: 'text', note: 'An account name; read one line at a time from the list.' },
      { name: 'lines[0].amountPaise', type: 'number', note: 'Debits positive, credits negative. The lines always sum to zero.' },
    ],
    note: 'Because the lines sum to zero, take the amount moved from the positive side: sum over the lines whose amountPaise > 0. A transaction that touches two expense accounts comes back as one row with several lines, so count transactions, not lines.',
  },
  {
    id: 'spending',
    name: 'spending(days, categories)',
    kind: 'derived · function',
    summary:
      'Expense totals per expense account over a window, biggest first, with each row share of the total.',
    access: [
      { code: 'spending()', note: 'Last 30 days, every category.' },
      { code: 'spending(90)', note: 'A window of n days; capped at 400.' },
      { code: 'spending("Food")', note: 'Only account names containing the text, case-insensitive.' },
      { code: 'spending(30, "Food")', note: 'Window and category together, as a length and a string.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The expense account name.' },
      { name: 'amountPaise', type: 'number', note: 'Total spend on that account inside the window.' },
      { name: 'share', type: 'number', note: 'Percentage of the total across all returned rows, one decimal.' },
    ],
    note: 'Only EXPENSE accounts are counted and rows with no spend are dropped. The window can only see the transactions this run was handed (90 days, 500 rows), so spending(400) cannot reach past that.',
  },
  {
    id: 'forecast',
    name: 'forecast(days)',
    kind: 'derived · function',
    summary: 'The coming daily cash flow from your active recurring rules, with a running balance after each day.',
    access: [
      { code: 'forecast()', note: 'The next 30 days.' },
      { code: 'forecast(60)', note: 'A horizon of n days, capped at 400; rows are sorted by date.' },
    ],
    fields: [
      { name: 'date', type: 'text', note: 'YYYY-MM-DD of the day.' },
      { name: 'inflowPaise', type: 'number', note: 'Money in that day from recurring income rules.' },
      { name: 'outflowPaise', type: 'number', note: 'Money out that day from recurring spend rules.' },
      { name: 'balancePaise', type: 'number', note: 'Cash across all ASSET accounts after that day moves.' },
    ],
    note: 'Only active recurring rules are forecast. A paused rule never appears, and rules with a template that cannot be read are skipped.',
  },
  {
    id: 'goals',
    name: 'goals',
    kind: 'list · global',
    summary: 'Every savings goal, with progress, status and the monthly amount needed to land on time.',
    access: [
      { code: 'goals', note: 'The whole list; an empty list when you have no goals.' },
      { code: 'for g in goals … end', note: 'One goal per pass.' },
      { code: 'goal("Emergency fund")', note: 'One record by exact goal name; an error when no goal matches.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The goal name.' },
      { name: 'targetPaise', type: 'number', note: 'The amount you are saving towards.' },
      { name: 'savedPaise', type: 'number', note: 'What is saved against it today.' },
      { name: 'remainingPaise', type: 'number', note: 'targetPaise minus savedPaise.' },
      { name: 'percentComplete', type: 'number', note: 'Progress towards the target, as a percentage.' },
      { name: 'status', type: 'text', note: 'ON_TRACK, BEHIND (out of time with money still to save) or DONE.' },
      { name: 'targetDate', type: 'text', note: 'YYYY-MM-DD, or null when the goal has no date.' },
      { name: 'monthsLeft', type: 'number', note: 'Whole months to the target date; null when there is no date.' },
      { name: 'requiredMonthlyPaise', type: 'number', note: 'Monthly saving needed to finish on time; null when there is no date.' },
      { name: 'account', type: 'text', note: 'The linked asset account name, or null when the goal is not linked.' },
    ],
  },
  {
    id: 'loans',
    name: 'loans',
    kind: 'list · global',
    summary: 'Every loan with what is left, the EMI and the next due date.',
    access: [
      { code: 'loans', note: 'The whole list; an empty list when you have no loans.' },
      { code: 'for l in loans … end', note: 'One loan per pass.' },
      { code: 'loan("Home loan")', note: 'One record by exact loan name; an error when no loan matches.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The loan name.' },
      { name: 'principalPaise', type: 'number', note: 'The original amount borrowed.' },
      { name: 'outstandingPaise', type: 'number', note: 'What is still to repay today.' },
      { name: 'interestRate', type: 'number', note: 'Annual rate as a percentage, e.g. 9.5; 0 when unset.' },
      { name: 'emiPaise', type: 'number', note: 'The monthly instalment.' },
      { name: 'monthsRemaining', type: 'number', note: 'Instalments left at the current EMI.' },
      { name: 'nextDue', type: 'text', note: 'YYYY-MM-DD, or null when no due day is set.' },
      { name: 'daysToDue', type: 'number', note: 'Days until nextDue; null when there is no due day.' },
      { name: 'progressPercent', type: 'number', note: 'Share of the principal already repaid.' },
    ],
  },
  {
    id: 'cards',
    name: 'cards',
    kind: 'list · global',
    summary: 'Credit card accounts with what is owed, the limit left and the next payment due.',
    access: [
      { code: 'cards', note: 'The whole list of card accounts; empty when you have none.' },
      { code: 'for c in cards … end', note: 'One card per pass.' },
      { code: 'cards.where("name", "HDFC Card")', note: 'Filter by card name with an exact match.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The card account name.' },
      { name: 'outstandingPaise', type: 'number', note: 'Unpaid spend on the card.' },
      { name: 'creditLimitPaise', type: 'number', note: 'The card limit.' },
      { name: 'availablePaise', type: 'number', note: 'Limit minus outstanding.' },
      { name: 'utilisationPercent', type: 'number', note: 'Outstanding as a percentage of the limit.' },
      { name: 'minimumDuePaise', type: 'number', note: 'The minimum payment for this cycle.' },
      { name: 'nextDue', type: 'text', note: 'YYYY-MM-DD, or null when no due day is set.' },
      { name: 'daysToDue', type: 'number', note: 'Days until nextDue; null when there is no due day.' },
    ],
  },
  {
    id: 'investments',
    name: 'investments',
    kind: 'list · global',
    summary: 'Every holding with units, cost, current value and its weight in the portfolio.',
    access: [
      { code: 'investments', note: 'The whole list of holdings; empty when you have none.' },
      { code: 'for h in investments … end', note: 'One holding per pass.' },
      { code: 'investment("Nifty 50 Index")', note: 'One record by exact holding name; an error when no holding matches.' },
      { code: 'investments.where("symbol", "RELIANCE")', note: 'Filter by ticker where you know it.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The holding name.' },
      { name: 'symbol', type: 'text', note: 'The ticker, or empty text when the holding has none.' },
      { name: 'units', type: 'number', note: 'Units held.' },
      { name: 'investedPaise', type: 'number', note: 'What you paid for the holding.' },
      { name: 'valuePaise', type: 'number', note: 'What it is worth at the latest price.' },
      { name: 'gainPaise', type: 'number', note: 'valuePaise minus investedPaise; negative on a loss.' },
      { name: 'gainPercent', type: 'number', note: 'The gain as a percentage of cost.' },
      { name: 'weightPercent', type: 'number', note: 'Share of the whole portfolio value.' },
    ],
  },
  {
    id: 'recurring',
    name: 'recurring',
    kind: 'list · global',
    summary: 'Your recurring rules (rent, salary, subscriptions) with their next date and whether they are running.',
    access: [
      { code: 'recurring', note: 'Every rule, active and paused.' },
      { code: 'for r in recurring … end', note: 'One rule per pass.' },
      { code: 'recurring.where("active", true)', note: 'Only the rules that will run.' },
    ],
    fields: [
      { name: 'name', type: 'text', note: 'The rule name.' },
      { name: 'amountPaise', type: 'number', note: 'Signed amount of the first line: spends negative, income positive.' },
      { name: 'frequency', type: 'text', note: 'DAILY, WEEKLY, MONTHLY or YEARLY, read from the rule schedule.' },
      { name: 'nextDate', type: 'text', note: 'YYYY-MM-DD of the next run.' },
      { name: 'account', type: 'text', note: 'The first line account name, or null when the template has none.' },
      { name: 'active', type: 'boolean', note: 'true when the rule is not paused.' },
    ],
  },
  {
    id: 'networth',
    name: 'netWorth()',
    kind: 'record · function',
    summary: 'One record of your position right now, across assets and liabilities.',
    access: [
      { code: 'netWorth()', note: 'The record; call it each time you need the numbers.' },
      { code: 'netWorth().netWorthPaise', note: 'Read a field directly off the call.' },
    ],
    fields: [
      { name: 'assetsPaise', type: 'number', note: 'Everything you own.' },
      { name: 'liabilitiesPaise', type: 'number', note: 'Everything you owe, as a positive amount.' },
      { name: 'netWorthPaise', type: 'number', note: 'assetsPaise minus liabilitiesPaise.' },
    ],
  },
  {
    id: 'context',
    name: 'vars · secrets · event · today()',
    kind: 'context · global',
    summary: 'The run context: values you set on the automation, its secrets, why the run started and the date it started on.',
    access: [
      { code: 'vars.monthlyCap', note: 'A value from the automation settings; an unknown name reads as empty text.' },
      { code: 'secrets.API_TOKEN', note: 'A stored secret; only ever read it into a header, never log() it.' },
      { code: 'event.type', note: 'MANUAL for a manual run, a rehearsal or a schedule; otherwise the ledger event, e.g. transaction.created.' },
      { code: 'event.transactionId', note: 'The transaction id that triggered the run; absent on manual and scheduled runs.' },
      { code: 'event.transaction', note: 'The full triggering Transaction { id, date, description, lines }, or null on non-transaction runs.' },
      { code: 'today()', note: 'The run date as YYYY-MM-DD.' },
    ],
    fields: [
      { name: 'vars.<name>', type: 'text | number', note: 'Set in the automation editor; numbers stay numbers, but a value typed as text still works in arithmetic.' },
      { name: 'secrets.<name>', type: 'text', note: 'Encrypted at rest, decrypted only for the run.' },
      { name: 'event.type', type: 'text', note: 'MANUAL, or one of transaction.created, transaction.updated, transaction.voided, transaction.restored, transaction.completed, account.changed, budget.changed.' },
      { name: 'event.transactionId', type: 'number', note: 'Present only on transaction events; matches a transaction id.' },
      { name: 'event.transaction', type: 'record', note: 'Full triggering Transaction record { id, date, description, lines }, or null.' },
      { name: 'today()', type: 'text', note: 'The date the run started, YYYY-MM-DD.' },
    ],
  },
];

function AttributeTable({ fields }: { fields: Attribute[] }) {
  return (
    <div className="overflow-hidden rounded-control border border-border">
      <div className="divide-y divide-border/60">
        {fields.map((field) => (
          <div key={field.name} className="grid grid-cols-1 gap-x-3 gap-y-0.5 px-2.5 py-1.5 sm:grid-cols-[170px_64px_1fr] sm:items-baseline">
            <code className="break-words font-mono text-[12px] text-foreground">{field.name}</code>
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">{field.type}</span>
            <span className="text-[12.5px] text-muted-foreground">{field.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ModuleBlock({ module }: { module: DataModule }) {
  return (
    <div id={`m-${module.id}`} className="scroll-mt-24 rounded-panel border border-border bg-surface p-3.5">
      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <code className="font-mono text-[13px] font-semibold text-foreground">{module.name}</code>
        <span className="rounded-full border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
          {module.kind}
        </span>
      </div>
      <p className="mb-3 text-[12.5px]">{module.summary}</p>
      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">How to reach it</p>
      <div className="mb-3 space-y-1.5 rounded-control border border-border/60 p-2.5">
        {module.access.map((form) => (
          <div key={form.code} className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[250px_1fr]">
            <code className="break-words font-mono text-[11.5px] text-foreground">{form.code}</code>
            <span className="text-[11.5px] text-muted-foreground">{form.note}</span>
          </div>
        ))}
      </div>
      <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Attributes</p>
      <AttributeTable fields={module.fields} />
      {module.note ? <p className="mt-2 text-[11.5px] text-muted-foreground">{module.note}</p> : null}
    </div>
  );
}

export function FinScriptManualPage() {
  const { user } = useAuth();
  const evaluate = useFinScriptEval();
  const [script, setScript] = useState(STARTER);
  const [result, setResult] = useState<FinScriptEvalResult | null>(null);
  const [query, setQuery] = useState('');
  const sandboxRef = useRef<HTMLElement | null>(null);

  const lines = useMemo(() => script.split('\n').length, [script]);

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return REFERENCE_GROUPS;
    return REFERENCE_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.sig.toLowerCase().includes(needle) ||
          item.desc.toLowerCase().includes(needle) ||
          (item.ret ?? '').toLowerCase().includes(needle)
      ),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  const run = (next?: string) => {
    const source = next ?? script;
    if (next) setScript(next);
    if (!source.trim()) {
      toast.error('Write a script first');
      return;
    }
    setResult(null);
    evaluate.mutate(source, {
      onSuccess: (data) => setResult(data),
      onError: (error: unknown) => {
        const message =
          (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not run the script';
        setResult({ logs: [], error: message, dryRun: true });
      },
    });
  };

  const runInSandbox = (next: string) => {
    sandboxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    run(next);
  };

  return (
    <EditorialShell wide>
      <DocShell
        eyebrow="Automations · finScript"
        title={
          <>
            Write one small script. <em>The ledger does the rest.</em>
          </>
        }
        lede="finScript is the language every automation runs on. It reads your accounts, budgets, goals, loans, cards, investments and transactions, then posts balanced double-entry transactions. No JavaScript, no punctuation puzzles: one statement per line, blocks closed with end."
        meta={
          <>
            <span className="ed-chip">#finScript on line 1</span>
            <span className="ed-chip">money is paise</span>
            <span className="ed-chip">rehearsal, never a write</span>
          </>
        }
        sections={SECTIONS.map((section) => ({ id: section.id, label: section.label, group: section.group }))}
      >
          <div className="min-w-0 space-y-10">
            <Section id="start" title="Start here" icon={<Sparkles className="h-5 w-5" />}>
              <p>
                Every script begins with <code className="whitespace-nowrap font-mono text-foreground">#finScript</code> on line 1. That line is
                required - a script without it is rejected at save time, so pasted JavaScript can never run by accident.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['1. Open Automations', 'Press New automation, or start from a template.'],
                  ['2. Write and rehearse', 'Rehearse runs the script against your real data and writes nothing.'],
                  ['3. Choose a trigger', 'A schedule, a ledger event, a webhook, or manual only.'],
                ].map(([title, body]) => (
                  <div key={title} className="rounded-panel border border-border bg-surface p-3">
                    <p className="mb-1 text-[12.5px] font-medium text-foreground">{title}</p>
                    <p className="text-[12px] leading-relaxed">{body}</p>
                  </div>
                ))}
              </div>
              <CodeBlock code={STARTER} onRun={() => runInSandbox(STARTER)} />
              <p className="text-[12.5px]">
                That is a whole script: a comment, a <code className="whitespace-nowrap font-mono text-foreground">log()</code>, a loop, and one line
                of text assembled with <code className="whitespace-nowrap font-mono text-foreground">+</code>.
              </p>
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5 text-[12.5px]">
                <span className="font-medium text-foreground">Money is paise.</span> 500000 is ₹5,000.00. Write{' '}
                <code className="whitespace-nowrap font-mono text-foreground">paise(5000)</code> when you would rather think in rupees, and{' '}
                <code className="whitespace-nowrap font-mono text-foreground">formatINR(x)</code> to print any amount.
              </div>
            </Section>

            <Section id="basics" title="Values and text" icon={<Terminal className="h-5 w-5" />}>
              <p>
                A value is a number, text in quotes, <code className="whitespace-nowrap font-mono text-foreground">true</code>/
                <code className="whitespace-nowrap font-mono text-foreground">false</code>, <code className="whitespace-nowrap font-mono text-foreground">null</code>, a
                list in <code className="whitespace-nowrap font-mono text-foreground">[ ]</code>, or a record in{' '}
                <code className="whitespace-nowrap font-mono text-foreground">{'{ }'}</code>.
              </p>
              <CodeBlock
                code={`#finScript
let amount = 250000            // a number, in paise
const label = "Rent"           // const cannot be reassigned
let paid = false
let names = ["HDFC Savings", "Piggy Bank"]
let meta = { note: "sweep", date: today() }

log(meta.note)                 // records are read with a dot
log(text(len(names)))          // len works on lists and text
log("Rent is {formatINR(amount)}")   // {…} inside a string is evaluated
log("Joined: " + join(names, ", "))`}
              />
              <p className="text-[12.5px]">
                Operators: <code className="whitespace-nowrap font-mono text-foreground">+ - * / %</code>, comparisons{' '}
                <code className="whitespace-nowrap font-mono text-foreground">== != &gt; &gt;= &lt; &lt;=</code>, and{' '}
                <code className="whitespace-nowrap font-mono text-foreground">and or not</code>. <code className="whitespace-nowrap font-mono text-foreground">+</code>{' '}
                adds numbers, joins text and appends to a list. Reading a field a record does not have gives{' '}
                <code className="whitespace-nowrap font-mono text-foreground">null</code>, so optional values are safe to test.
              </p>
              <p className="text-[12.5px]">
                Comments start with <code className="whitespace-nowrap font-mono text-foreground">//</code>. A call may span several lines while its
                brackets stay open.
              </p>
            </Section>

            <Section id="operators" title="Operators, precedence and truth" icon={<Code2 className="h-5 w-5" />}>
              <p>
                The operators are the arithmetic ones, the comparisons and the three word operators. They bind in a fixed order, so you rarely need
                brackets - but when two readings are possible, brackets are cheaper than a bug.
              </p>
              <div className="ed-hair my-1" />
              {[
                { op: 'not', binds: 'tightest - one value to its right', ex: 'not false and true  →  true' },
                { op: '-  (unary)', binds: 'one value to its right', ex: 'text(-3 + 1)  →  -2' },
                { op: '*  /  %', binds: 'left to right, over + and -', ex: '1 + 2 * 3  →  7' },
                { op: '+  -', binds: 'left to right', ex: '10 - 4 - 3  →  3' },
                { op: '==  !=  >  >=  <  <=', binds: 'left to right, below arithmetic', ex: '1 + 1 == 2  →  true' },
                { op: 'and', binds: 'below comparisons', ex: 'true and 1 < 2  →  true' },
                { op: 'or', binds: 'loosest', ex: 'false or true and false  →  false' },
              ].map((row) => (
                <div key={row.op} className="grid grid-cols-1 gap-x-3 gap-y-0.5 border-b border-border/50 py-2 last:border-0 sm:grid-cols-[188px_1fr]">
                  <code className="font-mono text-[12px] text-foreground">{row.op}</code>
                  <div className="text-[12.5px] text-muted-foreground">
                    <span>{row.binds}</span>
                    <code className="mt-0.5 block font-mono text-[11.5px] text-foreground/80">{row.ex}</code>
                  </div>
                </div>
              ))}
              <p className="mt-2 text-[12.5px]">
                Two values are equal only when their types match: <code className="whitespace-nowrap font-mono text-foreground">10 == "10"</code> is
                false, and no operator converts for you. Comparing a number with text stops the run with “Cannot compare number with string”, so
                convert first. Text compares letter by letter, which is why dates sort correctly while they stay in YYYY-MM-DD.
              </p>
              <p className="text-[12.5px]">
                <span className="font-medium text-foreground">
                  <code className="whitespace-nowrap font-mono text-foreground">+</code> depends on its left side.
                </span>{' '}
                Numbers add, two lists join into one longer list, and if either side is text the result is text:{' '}
                <code className="whitespace-nowrap font-mono text-foreground">"5" + 1</code> is{' '}
                <code className="whitespace-nowrap font-mono text-foreground">"51"</code>, not{' '}
                <code className="whitespace-nowrap font-mono text-foreground">6</code>. A record has no{' '}
                <code className="whitespace-nowrap font-mono text-foreground">+</code> at all. Arithmetic other than{' '}
                <code className="whitespace-nowrap font-mono text-foreground">+</code> does read numeric text:{' '}
                <code className="whitespace-nowrap font-mono text-foreground">"5" * 2</code> is{' '}
                <code className="whitespace-nowrap font-mono text-foreground">10</code>, which is why a variable typed as{' '}
                <code className="whitespace-nowrap font-mono text-foreground">"25000"</code> still multiplies - but{' '}
                <code className="whitespace-nowrap font-mono text-foreground">number()</code> says what you mean.
              </p>
              <p className="text-[12.5px]">
                <code className="whitespace-nowrap font-mono text-foreground">/</code> always divides to a fraction (7 / 2 is 3.5, never 3) and dividing
                by zero stops the run instead of returning infinity. <code className="whitespace-nowrap font-mono text-foreground">%</code> gives the
                remainder: 7 % 4 is 3.
              </p>
              <CodeBlock
                code={`#finScript
// truth: these are all false
if 0
  log("never")
end
if ""
  log("never")
end
if []
  log("never")
end
if null
  log("never")
end

// everything else is true - including the text "0" and -1
if "0"
  log("text zero is true")
end

// the classic trap: text + number is text
log(2 + 3 + "!" )                // 5!      numbers add, then the text joins
log("Total: " + 250000)          // Total: 250000   a text left side joins
log("100" + 50)                  // 10050   - not 150
log(formatINR(250000))           // ₹2,500.00  (formatINR wants paise)`}
              />
            </Section>

            <Section id="logic" title="Logic, loops and your own functions" icon={<ListChecks className="h-5 w-5" />}>
              <CodeBlock
                code={`#finScript
// if / else if / else, always closed with end
if balance("HDFC Savings") > 100000
  log("Comfortable")
else if balance("HDFC Savings") > 0
  log("Getting low")
else
  log("Empty")
end

// for loops over a list
for a in accounts
  if a.type == "EXPENSE"
    log(a.name + " costs " + formatINR(a.balancePaise))
  end
end

// while loops, with break and continue
let i = 0
while i < 10
  i = i + 1
  if i == 5
    continue
  end
  if i > 8
    break
  end
  log(text(i))
end

// your own function
fn shareOfTotal(part, total)
  if total == 0
    return 0
  end
  return round(part / total * 100, 1)
end

log(text(shareOfTotal(2500, 10000)) + "%")`}
              />
              <p className="text-[12.5px]">
                Functions may be used before the line that defines them, take values in brackets, and give back a value with{' '}
                <code className="whitespace-nowrap font-mono text-foreground">return</code>. A function without a return gives{' '}
                <code className="whitespace-nowrap font-mono text-foreground">null</code>.
              </p>
            </Section>

            <Section id="data" title="Data modules: how to read them" icon={<Banknote className="h-5 w-5" />}>
              <p>
                Every module below is a plain value handed to the run when it starts: a list of records, or one record. Nothing is
                fetched while the script runs, so a read is free and two reads in one run always agree. Each module has its own
                block with the ways to reach it and every attribute it carries.
              </p>
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5">
                <p className="mb-2 text-[12.5px] font-medium text-foreground">Four ways in</p>
                <div className="space-y-1.5">
                  {[
                    ['row.field', 'Read one field off one record, e.g. accounts[0].name.'],
                    ['account("HDFC Savings")', 'Pick a single record by exact name: account, budget, goal, loan, investment.'],
                    ['for row in module … end', 'Walk the whole list, one record per pass.'],
                    [
                      '.where("field", value)  .sortBy("field")  .map("field")  .sumBy("field")  .unique("field")',
                      'List methods - the full table is under Methods. where() matches exactly; len(), first() and last() take any list.',
                    ],
                  ].map(([code, note]) => (
                    <div key={code} className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[330px_1fr]">
                      <code className="break-words font-mono text-[11.5px] text-foreground">{code}</code>
                      <span className="text-[11.5px] text-muted-foreground">{note}</span>
                    </div>
                  ))}
                </div>
              </div>
              <CodeBlock
                code={`#finScript
// 1. Walk a whole module
for a in accounts
  log(a.name + " · " + formatINR(a.balancePaise))
end

// 2. Read one record by name, then a field
log("Budget used: " + budget("Monthly essentials").percentUsed + "%")

// 3. Ask a module a question instead of looping
log("Owed on cards: " + formatINR(sum(cards.map("outstandingPaise"))))

// 4. Read a transaction header and its lines
for t in transactions({ account: "HDFC Card", days: 7 })
  log(t.date + " " + t.description + " · " + len(t.lines) + " lines · " + t.lines[0].account)
end`}
              />
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60">
                  {DATA_MODULES.map((module) => (
                    <a
                      key={module.id}
                      href={`#m-${module.id}`}
                      className="grid grid-cols-1 gap-x-3 gap-y-0.5 px-3 py-2 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:grid-cols-[210px_1fr] sm:items-baseline"
                    >
                      <code className="font-mono text-[12px] text-foreground">{module.name}</code>
                      <span className="text-[11.5px] text-muted-foreground">
                        <span className="font-mono uppercase tracking-[0.06em]">{module.kind}</span>
                        {' - '}
                        {module.access[0].note}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                {DATA_MODULES.map((module) => (
                  <ModuleBlock key={module.id} module={module} />
                ))}
              </div>
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5 text-[12.5px]">
                <span className="font-medium text-foreground">Rules that hold everywhere.</span> Money is always a whole number
                of paise, dates are always YYYY-MM-DD text, and a field never changes name or type during a run. A module with no
                data (no goals, no loans) is an empty list, not an error. A name lookup that misses - account, budget, goal, loan,
                investment - stops the run and lists the names you do have. Modules are read-only snapshots: the only way to change
                your money is <code className="whitespace-nowrap font-mono text-foreground">post()</code>.
              </div>
            </Section>

            <Section id="methods" title="Methods: one value at a time" icon={<ChevronRight className="h-5 w-5" />}>
              <p>
                A method is a function written after a dot. <code className="whitespace-nowrap font-mono text-foreground">x.upper()</code> is exactly
                the same call as <code className="whitespace-nowrap font-mono text-foreground">upper(x)</code>: the value on the left becomes the first
                argument. That is the whole rule - nothing else changes, and there are no lambdas, so a step that a function cannot express is a{' '}
                <code className="whitespace-nowrap font-mono text-foreground">for</code> loop with an accumulator.
              </p>
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60">
                  {[
                    {
                      kind: 'Text',
                      items: '.upper()  .lower()  .trim()  .split(sep?)  .replace(find, with)  .startsWith(p)  .endsWith(p)  .contains(x)  .slice(from, to?)',
                      note: 'split() defaults to a single space and returns a list; slice() counts characters from 0 and accepts a negative start. Text has contains() but no indexOf() - that one is for lists.',
                    },
                    {
                      kind: 'List',
                      items: '.len()  .count()  .first()  .last()  .join(sep?)  .contains(x)  .indexOf(x)  .slice(from, to?)  .reverse()',
                      note: 'join() defaults to ", ". first() and last() stop the run on an empty list; contains() and indexOf() answer false and -1.',
                    },
                    {
                      kind: 'List of records',
                      items: '.map("field")  .where("field", value)  .sortBy("field")  .sumBy("field")  .avgBy("field")  .unique("field"?)',
                      note: 'map() turns a list of records into a list of that field. where() keeps the records whose field equals the value exactly - the same field on the text side is fine, so where("date", today()) works.',
                    },
                    {
                      kind: 'Numbers',
                      items: '.sum()  .avg()  .sort()',
                      note: 'sum() and avg() accept numbers only, so map first: cards.map("outstandingPaise").sum(). sort() orders numbers and text the same way sort() does everywhere else.',
                    },
                  ].map((row) => (
                    <div key={row.kind} className="px-3 py-2">
                      <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[110px_1fr]">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{row.kind}</span>
                        <code className="break-words font-mono text-[11.5px] text-foreground">{row.items}</code>
                      </div>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">{row.note}</p>
                    </div>
                  ))}
                </div>
              </div>
              <CodeBlock
                code={`#finScript
// the two forms are the same call
log(upper("rent due"))        // RENT DUE
log("rent due".upper())       // RENT DUE

// chains read left to right
log("a,b,c".split(",").join(" + "))            // a + b + c
log(join(sort(["Delta", "alpha", "Bravo"]), ", "))   // alpha, Bravo, Delta
log(text(cards.map("outstandingPaise").sum()))      // total owed, in paise
log(join(cards.sortBy("outstandingPaise").map("name"), " > "))

// a field that a method needs but the record lacks counts as nothing,
// and where() on that field keeps no records at all
log(text(count(accounts.where("nope", 1))))    // 0

// no lambdas: accumulate in a loop instead
let due = 0
for c in cards
  if c.daysToDue <= 7
    let due = due + c.minimumDuePaise
  end
end
log("Due this week: " + formatINR(due))`}
              />
              <p className="text-[12.5px]">
                A method that the value does not have stops the run -{' '}
                <code className="whitespace-nowrap font-mono text-foreground">[1].keys()</code> answers “Unknown method ".keys()" on a list”
                rather than returning nothing, because a typo should be visible.
              </p>
            </Section>

            <Section id="actions" title="Actions: make something happen" icon={<Zap className="h-5 w-5" />}>
              <p>
                A rehearsal reports what would happen and writes nothing. A real run checks every account name in the script first, then
                hands each post to the ledger as a complete double-entry transaction - so a misspelled account name means nothing is
                written at all, while a post that fails later leaves the entries before it applied and stops the rest.
              </p>
              <CodeBlock
                code={`#finScript
// 1. The shortcut you will use most: spend and earn
spend("HDFC Card", "Food & Groceries", paise(450), "Groceries")
earn("HDFC Savings", "Salary", paise(85000), "August salary")

// 2. Move money between your own accounts
transfer("HDFC Savings", "Emergency Fund", paise(5000), "Monthly top-up")

// 3. The full form, when you need two lines that are not spend/earn
post("Split the dinner bill", [
  { account: "Food & Groceries", amount: paise(1200) },
  { account: "HDFC Card", amount: -paise(1200) }
], { date: today() })

// 4. Tell yourself something
notify("Sweep finished", "Moved " + formatINR(paise(5000)) + " into savings")

// 5. Fill a goal
goalContribute("Goa trip", paise(2000))`}
              />
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5 text-[12.5px]">
                <span className="font-medium text-foreground">Debits are positive, credits negative.</span> In{' '}
                <code className="whitespace-nowrap font-mono text-foreground">post()</code> the lines must add up to zero;{' '}
                <code className="whitespace-nowrap font-mono text-foreground">spend</code>, <code className="whitespace-nowrap font-mono text-foreground">earn</code>{' '}
                and <code className="whitespace-nowrap font-mono text-foreground">transfer</code> build that pair for you, so you cannot get it wrong.
              </div>
            </Section>

            <Section id="functions" title="Function reference" icon={<BookOpen className="h-5 w-5" />}>
              <label className="flex items-center gap-2 rounded-control border border-border bg-surface px-3 py-2">
                <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search functions, for example “date” or “sum”"
                  aria-label="Search the function reference"
                  className="w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                />
              </label>
              {groups.length === 0 ? (
                <p className="text-[12.5px]">Nothing matches “{query}”. Try a shorter word.</p>
              ) : (
                groups.map((group) => (
                  <div key={group.group} className="space-y-1">
                    <h3 className="pt-2 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{group.group}</h3>
                    {group.blurb ? <p className="text-[11.5px] text-muted-foreground">{group.blurb}</p> : null}
                    <div className="overflow-hidden rounded-panel border border-border">
                      <div className="divide-y divide-border/60 px-3">
                        {group.items.map((item) => (
                          <Ref
                            key={item.sig}
                            signature={item.sig}
                            description={item.desc}
                            returns={item.ret}
                            example={item.ex}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <p className="text-[12.5px]">
                The same functions are available as methods - <code className="whitespace-nowrap font-mono text-foreground">"a,b".split(",")</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">names.join(", ")</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">rows.sortBy("amountPaise")</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">rows.where("name", "Food")</code> - with the full list under{' '}
                <a href="#methods" className="text-primary underline underline-offset-2 hover:no-underline">
                  Methods
                </a>
                .
              </p>
            </Section>

            <Section id="recipes" title="Recipes you can steal" icon={<BookOpen className="h-5 w-5" />}>
              <p>Each recipe runs as-is once the account names match yours. Press Run to rehearse it against your data.</p>
              <div className="space-y-4">
                {RECIPES.map((recipe) => (
                  <Card key={recipe.title}>
                    <CardContent className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-[13.5px] font-semibold text-foreground">{recipe.title}</h3>
                          <p className="text-[12px]">{recipe.blurb}</p>
                        </div>
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      </div>
                      <CodeBlock code={recipe.script} onRun={() => runInSandbox(recipe.script)} />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </Section>

            <Section id="trouble" title="When it breaks" icon={<AlertTriangle className="h-5 w-5" />}>
              <p>
                finScript always names the line and says what it expected. These are the messages the interpreter can throw,
                with the fix that clears each one - a rehearsal is the fastest way to meet the ones your script can reach.
              </p>
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60 px-3">
                  {TROUBLES.map((row) => (
                    <div key={row.message} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[1fr_1fr] sm:gap-3">
                      <code className="break-words font-mono text-[11.5px] text-destructive">{row.message}</code>
                      <span className="text-[12.5px]">{row.fix}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Section>

            <Section id="limits" title="Safety and limits" icon={<ShieldCheck className="h-5 w-5" />}>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Scripts have no network, no file access and no host objects. They only see the data listed above.</li>
                <li>Every post goes through the same ledger as the UI and is stamped as made by the automation, so balances, budgets and reports stay correct.</li>
                <li>
                  One run may take 100,000 steps, post 100 transactions, send 20 notifications and write 200 log lines; one log line
                  is cut at 500 characters. A loop that never ends is stopped at the step limit with “A run may make at most 100,000
                  steps”.
                </li>
                <li>
                  Blocks may nest 64 deep and function calls 32 deep - recursion is allowed, runaway recursion is not.
                </li>
                <li>
                  A script is at most 20,000 characters. An automation variable holds text up to 200 characters or a number; a secret
                  holds up to 400.
                </li>
                <li>
                  Account names are resolved once, before anything is written: one unknown name in any line means the whole run posts
                  nothing and fails with <code className="whitespace-nowrap font-mono text-foreground">No account matches "…"</code>. After
                  that, each post is its own ledger transaction - posts already made stay if a later one fails, and the run is marked
                  FAILED with the message that stopped it.
                </li>
                <li>
                  Every post carries an idempotency key built from the automation, the hour and the position in the script, so a run
                  that fires twice within the same hour posts once. That also means a manual re-run in that hour does not duplicate an
                  hour's schedule run.
                </li>
                <li>Three failed real runs in a row pause the automation; a rehearsal never counts, and success resets the count.</li>
                <li>The kill switch pauses schedules, events and webhooks for the whole account; rehearsals still work.</li>
                <li>Secrets are injected per automation and are never shown again in the UI. Printing one writes it to the run log - do not do that.</li>
                <li>Saving is blocked while the script has no <code className="whitespace-nowrap font-mono text-foreground">#finScript</code> line or has a syntax error, so a broken script never replaces a working one.</li>
              </ul>
            </Section>

            <Section id="runs" title="How a run executes" icon={<CheckCircle2 className="h-5 w-5" />}>
              <p>
                Knowing the order makes failures easy to read. A run happens in the same five steps whether you pressed Run, a
                schedule fired, a transaction matched or a webhook arrived.
              </p>
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60">
                  {[
                    {
                      step: '1 · Build the snapshot',
                      detail:
                        'The last 90 days of transactions (up to 500 rows), every account, budget, goal, loan, card, holding, recurring rule and net worth are read once. The script sees a still picture: a post it makes does not change what cards() returns later in the same run.',
                    },
                    {
                      step: '2 · Parse, then walk',
                      detail:
                        'A missing #finScript line or a syntax error stops here, before any money moves. The walk counts steps; break out at 100,000 and the run is stopped, not hung.',
                    },
                    {
                      step: '3 · Collect posts and notifications',
                      detail:
                        'post(), spend(), earn(), transfer() and goalContribute() queue their entries; notify() and log() queue their lines. Nothing is written yet, which is why a rehearsal can show you the lot.',
                    },
                    {
                      step: '4 · Write',
                      detail:
                        'In a real run every account name is resolved first, then each post is written as a balanced transaction with source AUTOMATION. Notifications are sent only if no post failed.',
                    },
                    {
                      step: '5 · Record the run',
                      detail:
                        'Status OK, FAILED, DRY_RUN or SKIPPED, the logs, the error, the transaction ids it wrote and the duration are stored on the automation and shown in its history. A FAILED run increments failCount; the third in a row pauses the automation.',
                    },
                  ].map((row) => (
                    <div key={row.step} className="px-3 py-2">
                      <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{row.step}</p>
                      <p className="mt-0.5 text-[12.5px] text-foreground/90">{row.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[12.5px]">
                The event that started the run is available as{' '}
                <code className="whitespace-nowrap font-mono text-foreground">event.type</code>. It is{' '}
                <code className="whitespace-nowrap font-mono text-foreground">"MANUAL"</code> for a manual run, a rehearsal and a
                schedule (a schedule has no ledger event to name), and otherwise the ledger event itself:{' '}
                <code className="whitespace-nowrap font-mono text-foreground">transaction.created</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">transaction.updated</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">transaction.voided</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">transaction.restored</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">transaction.completed</code>,{' '}
                <code className="whitespace-nowrap font-mono text-foreground">account.changed</code> or{' '}
                <code className="whitespace-nowrap font-mono text-foreground">budget.changed</code>. An event run also gets{' '}
                <code className="whitespace-nowrap font-mono text-foreground">event.transactionId</code>.
              </p>
              <CodeBlock
                code={`#finScript
// fire only for a new transaction, never for the others
if event.type == "transaction.created"
  log("a new entry arrived: " + text(event.transactionId))
  notify("Automation", "Saw a new transaction")
else
  log("started by " + event.type)
end`}
              />
            </Section>

            <Section id="sandbox" title="Live sandbox" icon={<Play className="h-5 w-5" />}>
              <section ref={sandboxRef} className="scroll-mt-24">
                <p>
                  The sandbox is a rehearsal: it runs against your real accounts and budgets, reports what it would post and
                  notify, and writes nothing.
                </p>
                <Card>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap gap-1.5">
                      {EXAMPLES.map((example) => (
                        <button
                          key={example.label}
                          type="button"
                          onClick={() => {
                            setScript(example.script);
                            setResult(null);
                          }}
                          className="rounded-control border border-border bg-surface px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        >
                          {example.label}
                        </button>
                      ))}
                    </div>
                    <Suspense fallback={<div className="h-[300px] w-full animate-pulse rounded-control bg-surface" />}>
                      <FinScriptEditor
                        value={script}
                        onChange={setScript}
                        height={300}
                        ariaLabel="finScript sandbox"
                        onRunRehearsal={() => run()}
                      />
                    </Suspense>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-muted-foreground">{lines} lines · rehearsal only · Ctrl+Enter to run</span>
                      <Button className="h-10 gap-2" onClick={() => run()} disabled={evaluate.isPending || !user}>
                        <Play className="h-4 w-4" />
                        {evaluate.isPending ? 'Running…' : 'Run rehearsal'}
                      </Button>
                    </div>
                    {!user && (
                      <p className="flex items-center gap-2 text-[12px] text-warning">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <Link to="/login" className="underline underline-offset-2">
                          Sign in
                        </Link>{' '}
                        to rehearse against your own accounts.
                      </p>
                    )}
                    {(result || evaluate.isError) && (
                      <div className="space-y-2 rounded-panel border border-border bg-surface p-3">
                        {result?.error ? (
                          <p className="flex items-start gap-2 text-[12.5px] text-destructive">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {result.error}
                          </p>
                        ) : (
                          <p className="flex items-center gap-2 text-[12.5px] text-success">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Rehearsal finished. Nothing was posted.
                          </p>
                        )}
                        {result?.logs.length ? (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-foreground">
                            {result.logs.join('\n')}
                          </pre>
                        ) : null}
                        {result?.planned?.length ? (
                          <div className="space-y-1 border-t border-border/60 pt-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Would post</p>
                            {result.planned.map((entry, index) => (
                              <p key={`${entry.description}-${index}`} className="text-[12px] text-foreground">
                                {entry.date} · {entry.description} ·{' '}
                                {entry.lines
                                  .map((line) => `${line.account} ${line.amountPaise >= 0 ? '+' : ''}${formatPaise(line.amountPaise)}`)
                                  .join(' / ')}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {result?.notifications?.length ? (
                          <div className="space-y-1 border-t border-border/60 pt-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Would notify</p>
                            {result.notifications.map((entry, index) => (
                              <p key={`${entry.title}-${index}`} className="text-[12px] text-foreground">
                                {entry.title} - {entry.message}
                              </p>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </section>
            </Section>

            <div className="mt-10 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-6">
              <Link
                to="/landing"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-5 text-[13.5px] text-foreground transition-colors hover:border-[hsl(var(--ed-ink))]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Product guide
              </Link>
              <Link
                to="/api-docs"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[13.5px] font-medium text-white transition-colors hover:bg-primary-solid/90"
              >
                <Code2 className="h-4 w-4" aria-hidden="true" /> API reference
              </Link>
            </div>
          </div>
      </DocShell>
    </EditorialShell>
  );
}

function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const absolute = Math.abs(paise);
  return `${sign}₹${(absolute / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
