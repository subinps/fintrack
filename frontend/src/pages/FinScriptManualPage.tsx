import { useMemo, useRef, useState } from 'react';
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
import { cn } from '@/lib/utils';

const SECTIONS = [
  { id: 'start', label: 'Start here' },
  { id: 'basics', label: 'Values & text' },
  { id: 'logic', label: 'Logic & loops' },
  { id: 'data', label: 'Your money' },
  { id: 'actions', label: 'Actions' },
  { id: 'functions', label: 'Function reference' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'trouble', label: 'When it breaks' },
  { id: 'limits', label: 'Safety' },
  { id: 'sandbox', label: 'Live sandbox' },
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
  log(row.name + " — " + formatINR(row.amountPaise) + " (" + text(row.share) + "%)")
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

const REFERENCE_GROUPS: { group: string; items: { sig: string; desc: string }[] }[] = [
  {
    group: 'Money',
    items: [
      { sig: 'paise(rupees)', desc: 'Rupees to paise: paise(450) is 45000. Use it so you never miscount zeros.' },
      { sig: 'rupees(paise)', desc: 'The other way: rupees(45000) is 450.' },
      { sig: 'formatINR(paise)', desc: 'Readable money: ₹4,500.00. For messages and logs, never arithmetic.' },
      { sig: 'percent(part, whole)', desc: 'Percentage of a whole, rounded to one decimal. 0 when whole is 0.' },
    ],
  },
  {
    group: 'Numbers',
    items: [
      { sig: 'round(n, digits?)', desc: 'Round to whole numbers by default, or to digits.' },
      { sig: 'floor(n)  ceil(n)  abs(n)', desc: 'Round down, round up, drop the sign.' },
      { sig: 'clamp(n, low, high)', desc: 'Keep n between low and high.' },
      { sig: 'min(a, b, …)  max(a, b, …)', desc: 'Smallest or largest value; a single list works too.' },
      { sig: 'number(value)', desc: 'Text or a variable to a number. 0 when it is not numeric.' },
    ],
  },
  {
    group: 'Text',
    items: [
      { sig: 'text(value)', desc: 'Anything to text for joining messages.' },
      { sig: '"{expr}" in a string', desc: 'Interpolation: "Spent {formatINR(total)} this month" puts the value inline.' },
      { sig: 'upper(s)  lower(s)  trim(s)', desc: 'Case and surrounding spaces.' },
      { sig: 'split(s, sep)  join(list, sep)', desc: 'Text to list and back.' },
      { sig: 'replace(s, find, with)', desc: 'Replace every occurrence.' },
      { sig: 'startsWith(s, p)  endsWith(s, p)', desc: 'Case-insensitive prefix and suffix checks.' },
      { sig: 'slice(s, start, end?)', desc: 'A piece of text or list, positions starting at 0.' },
    ],
  },
  {
    group: 'Lists',
    items: [
      { sig: 'len(list)  count(list)', desc: 'How many items.' },
      { sig: 'sum(list)  avg(list)', desc: 'Total and average of a list of numbers.' },
      { sig: 'sumBy(list, field)  avgBy(list, field)', desc: 'Add up or average one field across records.' },
      { sig: 'sort(list)  reverse(list)  unique(list)', desc: 'Ordered, flipped, or without duplicates.' },
      { sig: 'sortBy(list, field)', desc: 'Sort records by one of their fields.' },
      { sig: 'where(list, field, value)', desc: 'Only the records whose field equals value.' },
      { sig: 'map(list, field)', desc: 'Pluck one field from every record.' },
      { sig: 'first(list)  last(list)', desc: 'The ends of a list; an error when the list is empty.' },
      { sig: 'contains(list, v)  indexOf(list, v)', desc: 'Is it in there, and at which position (-1 when missing).' },
      { sig: 'range(from, to, step?)', desc: 'Numbers from..to-1, for counted loops.' },
      { sig: 'keys(record)  values(record)', desc: 'The field names, or the field values.' },
    ],
  },
  {
    group: 'Dates',
    items: [
      { sig: 'today()', desc: 'Today as YYYY-MM-DD.' },
      { sig: 'date(text)', desc: 'Check and normalise a date written as YYYY-MM-DD.' },
      { sig: 'addDays(date, n)  addMonths(date, n)', desc: 'Move a date forward or back.' },
      { sig: 'daysBetween(from, to)', desc: 'Whole days between two dates.' },
      { sig: 'startOfMonth(d)  endOfMonth(d)', desc: 'First and last day of that month.' },
      { sig: 'dayOfMonth(d)  monthOf(d)  yearOf(d)', desc: 'The pieces of a date.' },
      { sig: 'monthName(n)  dayName(d)', desc: '"March" and "Monday", for readable messages.' },
    ],
  },
  {
    group: 'Your data',
    items: [
      { sig: 'balance(accountName)', desc: 'Current balance in paise; an error if no account matches.' },
      { sig: 'account(name)  hasAccount(name)', desc: 'One account record, or whether a name exists.' },
      { sig: 'budget(name)  goal(name)', desc: 'One budget or goal record by name.' },
      { sig: 'loan(name)  investment(name)', desc: 'One loan or holding by name.' },
      { sig: 'netWorth()', desc: 'assetsPaise, liabilitiesPaise and netWorthPaise.' },
      { sig: 'transactions({ days?, since?, contains?, account? })', desc: 'Recent entries, newest kept, at most 200.' },
      { sig: 'spending(days?)', desc: 'Expense per category over the last days, biggest first, with share %.' },
      { sig: 'forecast(days?)', desc: 'Projected balance from recurring rules: date, inflowPaise, outflowPaise, balancePaise.' },
    ],
  },
  {
    group: 'Actions',
    items: [
      { sig: 'post(description, lines, options?)', desc: 'Queue a balanced entry. lines is [{ account, amount }] summing to zero; options { date?, status? }.' },
      { sig: 'spend(account, category, amount, description?)', desc: 'Shortcut: money leaves account and lands in an expense category.' },
      { sig: 'earn(account, category, amount, description?)', desc: 'Shortcut: income arrives in account, credited from a category.' },
      { sig: 'transfer(from, to, amount, description?)', desc: 'Shortcut: move money between two accounts.' },
      { sig: 'goalContribute(goalName, amount, fromAccount?)', desc: 'Move money into a goal’s linked account; picks your largest asset account when omitted.' },
      { sig: 'notify(title, message)', desc: 'Send a notification to your inbox. At most 20 per run.' },
      { sig: 'log(value, …)', desc: 'Write a line to the run log.' },
      { sig: 'assert(value, message?)', desc: 'Stop with your message when value is falsy. Guards prerequisites.' },
      { sig: 'throw message', desc: 'Stop the script immediately with your own error.' },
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
  if g.status != "COMPLETED" and g.requiredMonthlyPaise != null and g.account != null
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
];

const TROUBLES: { message: string; fix: string }[] = [
  { message: 'Start the script with #finScript on the first line', fix: 'Add #finScript as line 1. It marks the file as finScript and is required to save.' },
  { message: 'Unknown name "x" — check the spelling', fix: 'Names are case-sensitive; define it with let first, or use a built-in from the reference.' },
  { message: 'Unknown function "print"', fix: 'Printing is log(). Unknown functions also mean a missing fn definition.' },
  { message: 'The transaction lines must sum to zero', fix: 'Debits are positive, credits negative, and both sides must be equal.' },
  { message: 'No account named "X" — you have …', fix: 'Use the exact account name shown on the Accounts page. Every post() line must name a real account.' },
  { message: 'Block needs a closing "end"', fix: 'Every if, for, while and fn closes with end on its own line.' },
  { message: '"x" is already defined here', fix: 'Pick another name, or assign to it without let.' },
  { message: 'Position 3 is outside the list (0 to 2)', fix: 'Positions start at 0; use first()/last() when in doubt.' },
  { message: 'Script exceeded its step budget', fix: 'A loop never ends. Make sure the condition can become false.' },
  { message: 'A transaction needs at least two lines', fix: 'post() needs one debit and one credit.' },
];

function CodeBlock({ code, onRun }: { code: string; onRun?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="code-block overflow-x-auto whitespace-pre-wrap break-words p-3 pr-24 text-[11.5px] leading-relaxed">{code}</pre>
      <div className="absolute right-2 top-2 flex gap-1">
        <button
          type="button"
          aria-label="Copy script"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="flex h-7 w-7 items-center justify-center rounded-control border border-border bg-surface text-muted-foreground transition-colors hover:text-foreground"
        >
          {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        {onRun ? (
          <button
            type="button"
            aria-label="Run this script in the sandbox"
            onClick={onRun}
            className="flex h-7 items-center gap-1 rounded-control border border-border bg-surface px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <Play className="h-3 w-3" /> Run
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Section({ id, title, icon, children }: { id: string; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="mb-4 flex items-center gap-2 text-xl font-semibold tracking-[-0.02em]">
        <span className="text-primary">{icon}</span>
        {title}
      </h2>
      <div className="space-y-4 text-[13.5px] leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

function Ref({ signature, description }: { signature: string; description: string }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-border/60 py-2 last:border-0 sm:grid-cols-[260px_1fr] sm:gap-3">
      <code className="break-words font-mono text-[12px] text-foreground">{signature}</code>
      <span className="text-[12.5px]">{description}</span>
    </div>
  );
}

function FieldTable({ fields }: { fields: [string, string][] }) {
  return (
    <div className="overflow-hidden rounded-panel border border-border">
      <div className="divide-y divide-border/60 px-3">
        {fields.map(([name, description]) => (
          <div key={name} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[200px_1fr] sm:gap-3">
            <code className="font-mono text-[12px] text-foreground">{name}</code>
            <span className="text-[12.5px]">{description}</span>
          </div>
        ))}
      </div>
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
        (item) => item.sig.toLowerCase().includes(needle) || item.desc.toLowerCase().includes(needle)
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
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />
            Back to FinTrack
          </Link>
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-primary" />
            <span className="font-mono text-[12px] tracking-[0.08em] text-primary">finScript</span>
            <span className="rounded-control border border-border px-2 py-0.5 text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">
              Field manual
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
        <div className="mb-8 max-w-2xl">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.16em] text-primary">Automations</p>
          <h1 className="mb-3 text-[26px] font-bold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">
            Write one small script. The ledger does the rest.
          </h1>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            finScript is the language every automation runs on. It reads your accounts, budgets, goals, loans, cards, investments
            and transactions, then posts balanced double-entry transactions. No JavaScript, no punctuation puzzles: one statement
            per line, blocks closed with <code className="font-mono text-foreground">end</code>.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild className="h-10 gap-2">
              <a href="#start">
                <Sparkles className="h-4 w-4" /> First script in a minute
              </a>
            </Button>
            <Button asChild variant="outline" className="h-10 gap-2">
              <a href="#sandbox">
                <Play className="h-4 w-4" /> Try the sandbox
              </a>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[190px_1fr]">
          <nav aria-label="Manual sections" className="lg:sticky lg:top-20 lg:self-start">
            <ul className="flex gap-1 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
              {SECTIONS.map((section) => (
                <li key={section.id} className="shrink-0">
                  <a
                    href={`#${section.id}`}
                    className="flex min-h-8 items-center gap-1 rounded-control px-2 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 space-y-10">
            <Section id="start" title="Start here" icon={<Sparkles className="h-5 w-5" />}>
              <p>
                Every script begins with <code className="font-mono text-foreground">#finScript</code> on line 1. That line is
                required — a script without it is rejected at save time, so pasted JavaScript can never run by accident.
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
                That is a whole script: a comment, a <code className="font-mono text-foreground">log()</code>, a loop, and one line
                of text assembled with <code className="font-mono text-foreground">+</code>.
              </p>
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5 text-[12.5px]">
                <span className="font-medium text-foreground">Money is paise.</span> 500000 is ₹5,000.00. Write{' '}
                <code className="font-mono text-foreground">paise(5000)</code> when you would rather think in rupees, and{' '}
                <code className="font-mono text-foreground">formatINR(x)</code> to print any amount.
              </div>
            </Section>

            <Section id="basics" title="Values and text" icon={<Terminal className="h-5 w-5" />}>
              <p>
                A value is a number, text in quotes, <code className="font-mono text-foreground">true</code>/
                <code className="font-mono text-foreground">false</code>, <code className="font-mono text-foreground">null</code>, a
                list in <code className="font-mono text-foreground">[ ]</code>, or a record in{' '}
                <code className="font-mono text-foreground">{'{ }'}</code>.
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
                Operators: <code className="font-mono text-foreground">+ - * / %</code>, comparisons{' '}
                <code className="font-mono text-foreground">== != &gt; &gt;= &lt; &lt;=</code>, and{' '}
                <code className="font-mono text-foreground">and or not</code>. <code className="font-mono text-foreground">+</code>{' '}
                adds numbers, joins text and appends to a list. Reading a field a record does not have gives{' '}
                <code className="font-mono text-foreground">null</code>, so optional values are safe to test.
              </p>
              <p className="text-[12.5px]">
                Comments start with <code className="font-mono text-foreground">//</code>. A call may span several lines while its
                brackets stay open.
              </p>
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
                <code className="font-mono text-foreground">return</code>. A function without a return gives{' '}
                <code className="font-mono text-foreground">null</code>.
              </p>
            </Section>

            <Section id="data" title="Your money, as plain lists" icon={<Banknote className="h-5 w-5" />}>
              <p>
                Every script can read these names. They are ordinary lists of records: loop over them, filter them, add up their
                fields.
              </p>
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">accounts — every account</h3>
              <FieldTable
                fields={[
                  ['name', 'The name shown on the Accounts page.'],
                  ['type', 'ASSET, LIABILITY, INCOME, EXPENSE or EQUITY.'],
                  ['subType', 'Bank, Cash, Wallet, Food & Groceries, … as on the chart of accounts.'],
                  ['balancePaise', 'Current balance in paise. Liabilities are negative.'],
                ]}
              />
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">budgets — this month’s plans</h3>
              <FieldTable
                fields={[
                  ['name / period', 'Budget name and its period (MONTHLY, WEEKLY, …).'],
                  ['percentUsed', 'Share of the budget already spent, as a number.'],
                  ['pace', 'SOFT, WATCH, HARD or OK — how urgent the budget is.'],
                  ['spentPaise / limitPaise / remainingPaise', 'Amounts in paise. Remaining can be negative.'],
                  ['daysLeft', 'Days left in the period.'],
                ]}
              />
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">transactions — the last 90 days</h3>
              <FieldTable
                fields={[
                  ['id / date / description', 'Date is YYYY-MM-DD.'],
                  ['lines', 'Each line is { account, amountPaise }; debits positive, credits negative.'],
                ]}
              />
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">goals — savings targets</h3>
              <FieldTable
                fields={[
                  ['name / status', 'Status is ACTIVE or COMPLETED.'],
                  ['targetPaise / savedPaise / remainingPaise', 'Amounts in paise.'],
                  ['percentComplete', 'How far along the goal is.'],
                  ['targetDate / monthsLeft / requiredMonthlyPaise', 'Dates are YYYY-MM-DD; amounts can be null.'],
                  ['account', 'The linked account name, or null. goalContribute() needs it.'],
                ]}
              />
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">loans, cards, investments, recurring</h3>
              <FieldTable
                fields={[
                  ['loans: name, principalPaise, outstandingPaise, interestRate, emiPaise, monthsRemaining, nextDue, daysToDue, progressPercent', 'One record per loan.'],
                  ['cards: name, outstandingPaise, creditLimitPaise, availablePaise, utilisationPercent, minimumDuePaise, nextDue, daysToDue', 'One record per credit card.'],
                  ['investments: name, symbol, units, investedPaise, valuePaise, gainPaise, gainPercent, weightPercent', 'One record per holding.'],
                  ['recurring: name, amountPaise, frequency, nextDate, account, active', 'amountPaise is negative when the rule spends money.'],
                ]}
              />
              <h3 className="pt-1 text-[13px] font-semibold text-foreground">Vars and the event</h3>
              <FieldTable
                fields={[
                  ['vars', 'The variables you set on the automation. vars.keep, vars.goal, …'],
                  ['secrets', 'Read-only secrets stored with the automation. Never log them.'],
                  ['event', '{ type, transactionId? } — what woke the script, or MANUAL.'],
                  ['today()', 'Today as YYYY-MM-DD.'],
                ]}
              />
            </Section>

            <Section id="actions" title="Actions: make something happen" icon={<Zap className="h-5 w-5" />}>
              <p>
                A rehearsal reports what would happen and writes nothing. A real run hands the same posts to the ledger, inside one
                database transaction: if any post fails, none of them apply.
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
                <code className="font-mono text-foreground">post()</code> the lines must add up to zero;{' '}
                <code className="font-mono text-foreground">spend</code>, <code className="font-mono text-foreground">earn</code>{' '}
                and <code className="font-mono text-foreground">transfer</code> build that pair for you, so you cannot get it wrong.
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
                    <div className="overflow-hidden rounded-panel border border-border">
                      <div className="divide-y divide-border/60 px-3">
                        {group.items.map((item) => (
                          <Ref key={item.sig} signature={item.sig} description={item.desc} />
                        ))}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <p className="text-[12.5px]">
                Text and lists also have methods: <code className="font-mono text-foreground">"a,b".split(",")</code>,{' '}
                <code className="font-mono text-foreground">names.join(", ")</code>,{' '}
                <code className="font-mono text-foreground">rows.sortBy("amountPaise")</code>,{' '}
                <code className="font-mono text-foreground">rows.where("name", "Food")</code>.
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
                finScript always names the line and says what it expected. This list covers the messages you are most likely to
                meet.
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
                <li>Every post goes through the same ledger as the UI, so balances, budgets and reports stay correct.</li>
                <li>One run may make 100,000 steps, 100 posts, 20 notifications and 200 log lines; a runaway loop is stopped.</li>
                <li>
                  A real run is all-or-nothing: posts are applied in one database transaction, so a failure halfway leaves nothing
                  behind.
                </li>
                <li>The kill switch pauses schedules, events and webhooks for the whole account; rehearsals still work.</li>
                <li>Secrets are injected per automation. Printing one writes it to the run log — do not do that.</li>
                <li>Saving is blocked while the script has a syntax error, so a broken script never replaces a working one.</li>
              </ul>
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
                    <textarea
                      value={script}
                      onChange={(event) => setScript(event.target.value)}
                      spellCheck={false}
                      aria-label="finScript sandbox"
                      className="code-block min-h-[220px] w-full resize-y p-3 text-[12px] leading-relaxed outline-none focus:border-primary/50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-muted-foreground">{lines} lines · rehearsal only</span>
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
                                {entry.title} — {entry.message}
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

            <div className="flex flex-wrap gap-2 border-t border-border pt-6">
              <Button asChild variant="outline" className="h-10 gap-2">
                <Link to="/">
                  <ArrowLeft className="h-4 w-4" /> Back to automations
                </Link>
              </Button>
              <Button asChild className={cn('h-10 gap-2')}>
                <Link to="/?tab=automations">
                  <Sparkles className="h-4 w-4" /> Write an automation
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const absolute = Math.abs(paise);
  return `${sign}₹${(absolute / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
