import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ListFilter, Search, SearchX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { GuideSection } from './GuideSection';
import { matchesQuery, searchText } from './search';
import type { GuideFeature } from './types';

function SearchField({
  value,
  onChange,
  id,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  id: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        Search the guide
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search the guide…"
        autoComplete="off"
        className="h-11 w-full rounded-[9px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] pl-9 pr-10 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-[hsl(var(--ed-accent))] focus:ring-2 focus:ring-[hsl(var(--ed-accent)/0.22)] [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function ContentsList({
  features,
  activeId,
  onNavigate,
}: {
  features: GuideFeature[];
  activeId: string;
  onNavigate: (id: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, GuideFeature[]>();
    for (const feature of features) {
      const list = map.get(feature.group) ?? [];
      list.push(feature);
      map.set(feature.group, list);
    }
    return [...map.entries()];
  }, [features]);

  if (groups.length === 0) {
    return (
      <p className="rounded-[10px] border border-dashed border-[hsl(var(--ed-rule-strong))] px-3 py-4 text-[12.5px] leading-5 text-muted-foreground">
        No sections match this search. Try a shorter word such as “budget”, “import” or “MCP”.
      </p>
    );
  }

  return (
    <nav aria-label="Guide contents" className="space-y-6">
      {groups.map(([group, items]) => (
        <div key={group}>
          <p className="ed-label mb-2">{group}</p>
          <ul className="space-y-0.5 border-l border-[hsl(var(--ed-rule))]">
            {items.map((feature) => {
              const active = feature.id === activeId;
              return (
                <li key={feature.id}>
                  <a
                    href={`#${feature.id}`}
                    onClick={() => onNavigate(feature.id)}
                    aria-current={active ? 'location' : undefined}
                    className={cn(
                      '-ml-px flex min-h-[38px] items-center border-l-2 py-1.5 pl-3 pr-2 text-left text-[13px] leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]',
                      active
                        ? 'border-[hsl(var(--ed-accent))] font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:border-[hsl(var(--ed-rule-strong))] hover:text-foreground',
                    )}
                  >
                    {feature.title}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function GuideShell({
  features,
  hero,
}: {
  features: GuideFeature[];
  hero: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeId, setActiveId] = useState(features[0]?.id ?? '');
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const haystacks = useMemo(() => new Map(features.map((feature) => [feature.id, searchText(feature)])), [features]);
  const filtered = useMemo(
    () => features.filter((feature) => matchesQuery(feature, deferredQuery, haystacks.get(feature.id) ?? '')),
    [features, deferredQuery, haystacks],
  );

  const handleNavigate = (id: string) => {
    setActiveId(id);
    setDrawerOpen(false);
  };

  useEffect(() => {
    const onHashChange = () => {
      const id = window.location.hash.slice(1);
      if (!id || !features.some((feature) => feature.id === id)) return;
      setQuery('');
      setPendingScrollId(id);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [features]);

  useEffect(() => {
    if (!pendingScrollId) return;
    const target = document.getElementById(pendingScrollId);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    setPendingScrollId(null);
  }, [pendingScrollId, filtered]);

  useEffect(() => {
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-guide-section]'));
      if (nodes.length === 0) return;
      const readingLine = 148;
      let current = nodes[0].id;
      for (const node of nodes) {
        if (node.getBoundingClientRect().top <= readingLine) {
          current = node.id;
        } else {
          break;
        }
      }
      setActiveId((prev) => (prev === current ? prev : current));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActive);
    };
    updateActive();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [filtered]);

  useEffect(() => {
    if (drawerOpen) {
      closeRef.current?.focus();
    }
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  const resultLabel = deferredQuery.trim()
    ? `${filtered.length} of ${features.length} sections match “${deferredQuery.trim()}”`
    : '';

  return (
    <>
      {hero}

      <div className="ed-shell pb-20 pt-5 lg:pt-10">
        <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-12">
          <aside className="hidden lg:block">
            <div className="ed-scroll sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-4">
              <SearchField id="guide-search-desktop" value={query} onChange={setQuery} />
              <div className="mt-6">
                <ContentsList features={filtered} activeId={activeId} onNavigate={handleNavigate} />
              </div>
              <a
                href="#guide-top"
                className="mt-5 inline-flex min-h-[40px] items-center gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Back to the top
              </a>
            </div>
          </aside>

          <div className="min-w-0 max-w-[780px] w-full">
            <div className="sticky top-[calc(4rem+1px+env(safe-area-inset-top))] z-30 -mx-4 mb-5 flex items-center gap-2 border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper)/0.94)] px-4 py-2.5 backdrop-blur-xl sm:top-[calc(4.5rem+1px+env(safe-area-inset-top))] lg:hidden">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-expanded={drawerOpen}
                aria-controls="guide-contents-drawer"
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-[9px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] px-3 text-[12.5px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
              >
                <ListFilter className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                Contents
              </button>
              <SearchField id="guide-search-mobile" value={query} onChange={setQuery} className="min-w-0 flex-1" />
            </div>

            <div aria-live="polite" className="min-h-0">
              {resultLabel ? (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 py-2.5">
                  <p className="text-[12.5px] text-muted-foreground">{resultLabel}</p>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="inline-flex min-h-[36px] items-center rounded-[7px] px-2 text-[12px] font-medium text-foreground underline decoration-[hsl(var(--ed-accent)/0.6)] underline-offset-4 hover:text-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
                  >
                    Clear search
                  </button>
                </div>
              ) : null}
            </div>

            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-[16px] border border-dashed border-[hsl(var(--ed-rule-strong))] px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] text-muted-foreground">
                  <SearchX className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="ed-h3 mt-4">Nothing matches “{deferredQuery.trim()}”</h2>
                <p className="mt-2 max-w-[42ch] text-[13px] leading-6 text-muted-foreground">
                  Search looks inside explanations, steps, error messages and developer notes. Try one feature name, or clear the search to see every section.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="mt-5 inline-flex min-h-[44px] items-center rounded-[9px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] focus-visible:ring-offset-2 focus-visible:ring-offset-[hsl(var(--ed-paper))]"
                >
                  Clear search
                </button>
              </div>
            ) : (
              filtered.map((feature) => <GuideSection key={feature.id} feature={feature} />)
            )}

            <footer className="mt-6 border-t border-[hsl(var(--ed-rule))] pt-6 text-[12px] leading-5 text-muted-foreground">
              Written from the Fynd.Money application code on 24 December 2026. Examples use invented amounts and names.
            </footer>
          </div>
        </div>
      </div>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Guide contents">
          <button
            type="button"
            aria-label="Close contents"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm motion-reduce:backdrop-blur-none"
          />
          <div
            id="guide-contents-drawer"
            className="absolute inset-y-0 left-0 flex w-[88%] max-w-[340px] flex-col border-r border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper))] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[hsl(var(--ed-rule))] px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
              <div>
                <p className="ed-label">Fynd.Money guide</p>
                <p className="mt-0.5 text-[14px] font-semibold text-foreground">Contents</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close contents"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[9px] border border-[hsl(var(--ed-rule-strong))] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="ed-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {resultLabel ? <p className="mb-4 text-[12px] text-muted-foreground">{resultLabel}</p> : null}
              <ContentsList features={filtered} activeId={activeId} onNavigate={handleNavigate} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
