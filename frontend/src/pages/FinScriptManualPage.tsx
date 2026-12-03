import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BookOpen,
  CheckCircle2,
  Code2,
  ListChecks,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { useFinScriptEval, type FinScriptEvalResult } from '@/hooks/useAutomations';
import { cn } from '@/lib/utils';

const SECTIONS = [
  { id: 'start', label: 'Start here' },
  { id: 'syntax', label: 'Syntax' },
  { id: 'data', label: 'What you can read' },
  { id: 'functions', label: 'Functions' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'limits', label: 'Safety and limits' },
] as const;

const SANDBOX_STARTER = `#finScript
// Try it: this rehearses against your real accounts and never posts.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "Bank" or a.subType == "Cash" or a.subType == "Wallet")
    liquid = liquid + [a.name]
  end
end

log("Liquid asset accounts: " + text(len(liquid)))
for name in liquid
  log(name + " holds " + formatINR(balance(name)))
end

assert(len(liquid) > 0, "Add an asset account with sub-type Bank, Cash or Wallet first")`;

const EXAMPLES: { label: string; script: string }[] = [
  {
    label: 'List liquid accounts',
    script: SANDBOX_STARTER,
  },
  {
    label: 'Budget pace check',
    script: `#finScript
for b in budgets
  if b.percentUsed >= 80
    log("Watch: " + b.name + " is at " + text(round(b.percentUsed)) + "%")
  else
    log(b.name + " is comfortable at " + text(round(b.percentUsed)) + "%")
  end
end`,
  },
  {
    label: 'Post a matched pair',
    script: `#finScript
// A rehearsal: the sandbox reports the entry it would have posted.
post("Weekly savings sweep", [
  { account: "HDFC Savings", amount: -100000 },
  { account: "Piggy Bank", amount: 100000 }
], { date: today() })
log("Prepared a sweep for " + formatINR(100000))`,
  },
];

function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="code-block overflow-x-auto whitespace-pre-wrap break-words p-3 text-[11.5px] leading-relaxed">
      {code}
    </pre>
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

function Reference({ signature, description }: { signature: string; description: string }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-border/60 py-2 last:border-0 sm:grid-cols-[240px_1fr] sm:gap-3">
      <code className="break-words font-mono text-[12px] text-foreground">{signature}</code>
      <span className="text-[12.5px]">{description}</span>
    </div>
  );
}

export function FinScriptManualPage() {
  const { user } = useAuth();
  const evaluate = useFinScriptEval();
  const [script, setScript] = useState(SANDBOX_STARTER);
  const [result, setResult] = useState<FinScriptEvalResult | null>(null);

  const lines = useMemo(() => script.split('\n').length, [script]);

  const run = () => {
    if (!script.trim()) {
      toast.error('Write a script first');
      return;
    }
    setResult(null);
    evaluate.mutate(script, {
      onSuccess: (data) => setResult(data),
      onError: (error: unknown) => {
        const message =
          (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not run the script';
        setResult({ logs: [], error: message, dryRun: true });
      },
    });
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
            finScript is the language every automation runs on. It reads your accounts, budgets and transactions, then posts a
            balanced double-entry transaction. There is no JavaScript, no <code className="font-mono text-foreground">this</code>, no
            promise plumbing: one statement per line, blocks closed with <code className="font-mono text-foreground">end</code>.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[180px_1fr]">
          <nav aria-label="Manual sections" className="lg:sticky lg:top-20 lg:self-start">
            <ul className="flex gap-1 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
              {SECTIONS.map((section) => (
                <li key={section.id} className="shrink-0">
                  <a
                    href={`#${section.id}`}
                    className="flex min-h-8 items-center rounded-control px-2 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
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
                Every script begins with <code className="font-mono text-foreground">#finScript</code> on the first line. Scripts
                without that line still run through the old JavaScript engine; new scripts and every shipped template use finScript.
              </p>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>Open Automations and press <strong className="text-foreground">New automation</strong>.</li>
                <li>Write the script, then press <strong className="text-foreground">Rehearse</strong> to see what it would post.</li>
                <li>Turn it on with a trigger: schedule, a ledger event, a webhook, or manual only.</li>
              </ol>
              <div className="rounded-panel border border-border bg-surface px-3 py-2.5 text-[12.5px]">
                <span className="font-medium text-foreground">Amounts are paise.</span> 500000 is ₹5,000.00. Use{' '}
                <code className="font-mono text-foreground">formatINR(500000)</code> in messages, never for arithmetic.
              </div>
            </Section>

            <Section id="syntax" title="Syntax" icon={<Terminal className="h-5 w-5" />}>
              <p>One statement per line. Values are numbers, strings, booleans, null, lists and records.</p>
              <CodeBlock
                code={`#finScript
let amount = 250000            // paise
const label = "Rent"           // cannot be reassigned
let paid = false

if balance("HDFC Savings") > amount and not paid
  paid = true
  log(label + ": " + formatINR(amount))
else
  log("Nothing to do")
end

for a in accounts
  if a.type == "EXPENSE"
    log(a.name + " costs " + formatINR(a.balancePaise))
  end
end

// A record literal
let meta = { note: "sweep", date: today() }
log(meta.note)

// Lists build with +
let names = []
names = names + ["HDFC Savings", "Piggy Bank"]
log(text(len(names)) + " accounts")`}
              />
              <p className="text-[12.5px]">
                Operators: <code className="font-mono text-foreground">+ - * / %</code>, comparisons{' '}
                <code className="font-mono text-foreground">== != &gt; &gt;= &lt; &lt;=</code>, and{' '}
                <code className="font-mono text-foreground">and or not</code>. <code className="font-mono text-foreground">+</code>{' '}
                joins lists and strings; numbers add. Reading a field a record does not have gives{' '}
                <code className="font-mono text-foreground">null</code>, so optional variables are safe to test.
              </p>
              <p className="text-[12.5px]">
                Comments start with <code className="font-mono text-foreground">//</code>. Calls may span several lines while
                brackets stay open.
              </p>
            </Section>

            <Section id="data" title="What you can read" icon={<Banknote className="h-5 w-5" />}>
              <p>These names are available in every script:</p>
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60 px-3">
                  <Reference signature="accounts" description="Every account: { name, type, subType, balancePaise }. type is ASSET, LIABILITY, INCOME, EXPENSE or EQUITY." />
                  <Reference signature="budgets" description="Budgets: { name, percentUsed, pace?, spentPaise?, limitPaise?, remainingPaise?, daysLeft? }." />
                  <Reference signature="transactions" description="Recent ledger entries: { id, date, description, lines: [{ account, amountPaise }] }." />
                  <Reference signature="vars" description="The variables you set on the automation, as typed values." />
                  <Reference signature="secrets" description="Read-only secrets stored with the automation. Never log them." />
                  <Reference signature="event" description="{ type, transactionId? } — which event woke the script, or MANUAL." />
                </div>
              </div>
              <p className="text-[12.5px]">
                Account sub-types follow your chart of accounts: <code className="font-mono text-foreground">Bank</code>,{' '}
                <code className="font-mono text-foreground">Cash</code>, <code className="font-mono text-foreground">Wallet</code>,{' '}
                <code className="font-mono text-foreground">Food &amp; Groceries</code> and so on. Compare them as written.
              </p>
            </Section>

            <Section id="functions" title="Functions" icon={<ListChecks className="h-5 w-5" />}>
              <div className="overflow-hidden rounded-panel border border-border">
                <div className="divide-y divide-border/60 px-3">
                  <Reference signature="today()" description="Today's date as YYYY-MM-DD." />
                  <Reference signature="balance(accountName)" description="Current balance in paise. Throws if no account matches." />
                  <Reference signature="budget(budgetName)" description="One budget record, same shape as entries in budgets." />
                  <Reference signature="transactions({ since?, contains?, account? })" description="Filtered ledger entries, newest kept, at most 100." />
                  <Reference signature="post(description, lines, options?)" description="Queue a balanced entry. lines is [{ account, amount }] summing to zero. options: { date?, status? }." />
                  <Reference signature="post({ description, lines, date?, status? })" description="The record form of post()." />
                  <Reference signature="log(value, ...)" description="Add a line to the run log." />
                  <Reference signature="assert(value, message?)" description="Stop the script when value is falsy. Use it to guard prerequisites." />
                  <Reference signature="throw message" description="Stop the script with your own error." />
                  <Reference signature="len(value)" description="Length of a string, list or record." />
                  <Reference signature="number(value), text(value)" description="Convert to a number (0 when not numeric) or to text." />
                  <Reference signature="min(...), max(...), abs(n), round(n, digits?)" description="Arithmetic helpers. round defaults to 0 digits." />
                  <Reference signature="formatINR(paise)" description="Grouped rupees, e.g. ₹5,000.00." />
                  <Reference signature="string.upper() lower() contains(s) split(sep?)" description="String methods." />
                  <Reference signature="list.len()" description="Shorthand for len(list)." />
                </div>
              </div>
            </Section>

            <Section id="recipes" title="Recipes" icon={<BookOpen className="h-5 w-5" />}>
              <div className="space-y-4">
                <Card>
                  <CardContent className="space-y-2 p-4">
                    <h3 className="text-[13.5px] font-semibold text-foreground">Sweep spare cash, keep a floor</h3>
                    <CodeBlock
                      code={`#finScript
let keep = number(vars.keepPaise)
if keep <= 0
  keep = 500000
end
let spare = balance("HDFC Savings") - keep
if spare >= 100000
  post("Month-end sweep", [
    { account: "HDFC Savings", amount: -spare },
    { account: "Piggy Bank", amount: spare }
  ], { date: today() })
  log("Swept " + formatINR(spare))
else
  log("Under the floor, nothing swept")
end`}
                    />
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="space-y-2 p-4">
                    <h3 className="text-[13.5px] font-semibold text-foreground">Flag an over-budget category</h3>
                    <CodeBlock
                      code={`#finScript
let warn = ""
for b in budgets
  if b.percentUsed >= 100
    warn = warn + b.name + " over by " + formatINR(-b.remainingPaise) + "; "
  end
end
if len(warn) > 0
  log("Over budget: " + warn)
  assert(false, "Over budget: " + warn)
end`}
                    />
                  </CardContent>
                </Card>
              </div>
            </Section>

            <Section id="limits" title="Safety and limits" icon={<ShieldCheck className="h-5 w-5" />}>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Scripts have no network and no file access. They only see the data listed above.</li>
                <li>Every <code className="font-mono text-foreground">post()</code> must balance to zero, and the transaction is written through the same ledger as the UI.</li>
                <li>A run stops at the automation limits: step budget, wall-clock timeout, and a cap on posts. The default is one post per run.</li>
                <li>The kill switch pauses schedules, events and webhooks for the whole account; rehearsals still work.</li>
                <li>Secrets are injected per automation. Printing one writes it to the run log — do not do that.</li>
                <li>Saving is blocked while the script has a syntax error, so a broken script never replaces a working one.</li>
              </ul>
            </Section>

            <Section id="sandbox" title="Live sandbox" icon={<Play className="h-5 w-5" />}>
              <p>
                The sandbox is a rehearsal: it runs against your real accounts and budgets, reports what it would post, and writes
                nothing.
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
                    <span className="text-[11.5px] text-muted-foreground">
                      {lines} lines · rehearsal only
                    </span>
                    <Button className="h-10 gap-2" onClick={run} disabled={evaluate.isPending || !user}>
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
                    </div>
                  )}
                </CardContent>
              </Card>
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
