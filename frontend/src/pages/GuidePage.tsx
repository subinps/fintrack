import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Bot, Compass, Search, Server } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { GuideShell } from '@/components/editorial/guide/GuideShell';
import { GUIDE_FEATURES, GUIDE_GROUPS } from '@/components/editorial/guide/content';

const READING_PATHS = [
  {
    icon: Compass,
    label: 'First time here?',
    title: 'Start with your first 10 minutes',
    detail: 'Create an account, add one account, one transaction, one budget and one goal.',
    href: '#getting-started',
  },
  {
    icon: Search,
    label: 'Looking for a feature?',
    title: 'Search or browse every section',
    detail: 'Budgets, goals, bills, splits, imports, investments, debts, tax, reports, FinScript and more.',
    href: '#budgets',
  },
  {
    icon: Bot,
    label: 'Connecting AI or running your own server?',
    title: 'Automations, MCP and self-hosting',
    detail: 'Copy-paste examples for FinScript and MCP clients, plus the risks to watch for.',
    href: '#mcp',
  },
];

function GuideHero() {
  return (
    <section id="guide-top" className="relative overflow-hidden border-b border-[hsl(var(--ed-rule))]">
      <div className="guide-hero-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="ed-shell relative z-10 pb-12 pt-12 md:pb-16 md:pt-16">
        <p className="ed-eyebrow">User guide · Fynd.Money</p>
        <h1 className="ed-display mt-4 max-w-[18ch] text-[clamp(2.2rem,1.5rem+2.8vw,3.9rem)]">
          Everything about <em>Fynd.Money</em>, in plain English
        </h1>
        <p className="ed-lede mt-5">
          A guide for someone who has never used a finance app or a terminal. Learn what each feature does, see a real
          example, follow the steps for the web or the phone, and copy working snippets for automations and AI tools.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <span className="ed-chip">{GUIDE_FEATURES.length} sections</span>
          <span className="ed-chip">{GUIDE_GROUPS.length} groups</span>
          <span className="ed-chip">Plain-English examples</span>
          <span className="ed-chip">Web · Android · iPhone · Self-hosted</span>
        </div>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a
            href="#getting-started"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[13.5px] font-medium text-white transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))]"
          >
            Start your first 10 minutes <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-5 text-[13.5px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
          >
            Open Fynd.Money
          </Link>
        </div>

        <div className="mt-10 grid gap-3 md:grid-cols-3">
          {READING_PATHS.map((path) => {
            const Icon = path.icon;
            return (
              <a
                key={path.href}
                href={path.href}
                className="group rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-4 transition-colors hover:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] bg-[hsl(var(--ed-accent-wash))] text-[hsl(var(--ed-accent))]">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="ed-label text-[10px]">{path.label}</span>
                </span>
                <span className="mt-3 block text-[14px] font-medium text-foreground">{path.title}</span>
                <span className="mt-1 block text-[12.5px] leading-6 text-muted-foreground">{path.detail}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-[hsl(var(--ed-accent))]">
                  Go to section <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </a>
            );
          })}
        </div>

        <p className="mt-6 flex items-start gap-2 text-[12.5px] leading-6 text-muted-foreground">
          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
          <span>
            Use the search box below to find any feature, setting or error message. Each section has an example, steps
            and a link you can copy. Everything is described from the Fynd.Money code, not from older notes.
          </span>
        </p>
        <p className="mt-2 flex items-start gap-2 text-[12.5px] leading-6 text-muted-foreground">
          <Server className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
          <span>
            Folder names, environment variable names and other code identifiers stay as they are in the source so that
            developer steps work exactly as written.
          </span>
        </p>
      </div>
    </section>
  );
}

export function GuidePage() {
  return (
    <EditorialShell wide>
      <GuideShell features={GUIDE_FEATURES} hero={<GuideHero />} />
    </EditorialShell>
  );
}
