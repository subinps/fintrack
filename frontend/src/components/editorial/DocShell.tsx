import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, ListFilter, Search, X } from 'lucide-react';
import { FloatingOrb } from '@/components/auth/LiquidAuthStage';
import { cn } from '@/lib/utils';

export type DocSectionHeading = { id: string; label: string; group?: string };

export function DocShell({
  eyebrow,
  title,
  lede,
  meta,
  sections,
  children,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lede: React.ReactNode;
  meta?: React.ReactNode;
  sections: DocSectionHeading[];
  children: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(sections[0]?.id ?? '');

  const groups = useMemo(() => {
    const out: { group: string; items: DocSectionHeading[] }[] = [];
    for (const section of sections) {
      const name = section.group ?? '';
      const existing = out.find((entry) => entry.group === name);
      if (existing) existing.items.push(section);
      else out.push({ group: name, items: [section] });
    }
    return out;
  }, [sections]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((group) => ({ ...group, items: group.items.filter((item) => item.label.toLowerCase().includes(needle)) }))
      .filter((group) => group.items.length > 0);
  }, [groups, query]);

  useEffect(() => {
    const nodes = sections
      .map((section) => document.getElementById(section.id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-88px 0px -68% 0px', threshold: 0 }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [sections]);

  return (
    <>
      <section className="ed-arena relative overflow-hidden border-b border-[hsl(var(--ed-rule))]">
        <FloatingOrb
          size={180}
          variant="subtle"
          duration={8.2}
          className="right-6 -bottom-16 opacity-35"
        />
        <FloatingOrb
          size={58}
          variant="subtle"
          delay={0.8}
          duration={6.4}
          className="right-52 top-8 opacity-45"
        />
        <div className="ed-shell relative z-10 py-12 md:py-16">
          <p className="ed-eyebrow">{eyebrow}</p>
          <h1 className="ed-display mt-3 max-w-[20ch] text-[clamp(2.2rem,1.5rem+2.6vw,3.6rem)]">{title}</h1>
          <div className="ed-lede mt-5 text-[clamp(1rem,0.95rem+0.3vw,1.125rem)]">{lede}</div>
          {meta ? <div className="mt-6 flex flex-wrap items-center gap-2">{meta}</div> : null}
        </div>
      </section>

      {/* Mobile horizontal section jump strip */}
      <div className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper)/0.92)] backdrop-blur-md lg:hidden">
        <div className="ed-shell flex items-center gap-2 overflow-x-auto py-2.5">
          <ListFilter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              onClick={() => setActive(section.id)}
              className={cn(
                'shrink-0 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
                active === section.id
                  ? 'border-[hsl(var(--ed-accent))] bg-[hsl(var(--ed-accent-wash))] font-medium text-[hsl(var(--ed-accent))]'
                  : 'border-[hsl(var(--ed-rule))] text-muted-foreground hover:text-foreground'
              )}
            >
              {section.label}
            </a>
          ))}
        </div>
      </div>

      <div className="ed-shell">
        <div className="grid gap-10 py-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14 lg:py-14">
          <aside aria-label="Sections" className="ed-scroll hidden lg:sticky lg:top-24 lg:block lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto lg:pr-4 lg:pb-10">
            <label className="relative block">
              <span className="sr-only">Filter sections</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter sections…"
                className="h-9 w-full rounded-[8px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] pl-8 pr-7 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[hsl(var(--ed-accent))]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </label>

            <nav aria-label="On this page" className="mt-5">
              {filtered.length === 0 ? (
                <p className="px-1 text-[12.5px] text-muted-foreground">
                  No section matches “{query}”.
                </p>
              ) : null}
              {filtered.map((group) => (
                <div key={group.group || 'root'} className="mb-4">
                  {group.group ? <p className="ed-label mb-1.5 text-[10px]">{group.group}</p> : null}
                  <ul className="space-y-px border-l border-[hsl(var(--ed-rule))]">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <a
                          href={`#${item.id}`}
                          onClick={() => setActive(item.id)}
                          aria-current={active === item.id ? 'true' : undefined}
                          className={cn(
                            '-ml-px block border-l py-1.5 pl-3 text-[13px] leading-snug transition-colors',
                            active === item.id
                              ? 'border-[hsl(var(--ed-accent))] font-medium text-foreground'
                              : 'border-transparent text-muted-foreground hover:border-[hsl(var(--ed-rule-strong))] hover:text-foreground'
                          )}
                        >
                          {item.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="mt-2 inline-flex items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule))] px-2.5 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:border-[hsl(var(--ed-accent))] hover:text-foreground"
            >
              <ArrowUp className="h-3 w-3" aria-hidden="true" /> Top
            </button>
          </aside>

          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </>
  );
}

export function DocSection({
  id,
  title,
  children,
  kicker,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  kicker?: string;
}) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-[hsl(var(--ed-rule))] py-9 first:border-0 first:pt-0">
      {kicker ? <p className="ed-label mb-2 text-[10.5px]">{kicker}</p> : null}
      <h2 className="ed-h3 mb-4 text-[clamp(1.35rem,1.2rem+0.6vw,1.75rem)]">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function Method({ method }: { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' }) {
  const tone =
    method === 'GET'
      ? 'text-[hsl(var(--assets))] border-[hsl(var(--assets)/0.35)] bg-[hsl(var(--assets)/0.07)]'
      : 'text-[hsl(var(--ed-accent))] border-[hsl(var(--ed-accent)/0.35)] bg-[hsl(var(--ed-accent-wash))]';
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-[8px] border px-1.5 py-0.5 font-mono text-[10.5px] font-medium tracking-[0.08em]', tone)}>
      {method}
    </span>
  );
}

export function Endpoint({
  method,
  path,
  auth = 'Bearer',
  note,
  children,
}: {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  auth?: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="border-t border-[hsl(var(--ed-rule)/0.7)] py-4 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <Method method={method} />
        <code className="min-w-0 break-all font-mono text-[13px] text-foreground">{path}</code>
        <span className="ed-chip ml-auto text-[10px]">{auth}</span>
      </div>
      {note ? <p className="ed-prose mt-2 text-[13.5px]">{note}</p> : null}
      {children ? <div className="mt-3 space-y-3">{children}</div> : null}
    </div>
  );
}
