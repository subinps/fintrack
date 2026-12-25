import { useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, Info, Lightbulb } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { PAGE_HELP, type PageHelp } from '@/lib/page-help';

function GuideLinkFooter({ href, label = 'Read the guide' }: { href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2.5 inline-flex min-h-[32px] w-full items-center justify-between gap-2 rounded-control border border-border/80 bg-surface/70 px-2.5 py-1.5 text-[12px] font-medium text-primary-strong transition-colors duration-feedback hover:border-primary/40 hover:bg-primary-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="inline-flex items-center gap-1.5">
        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
    </a>
  );
}

const HELP_EVENT = 'fynd:help';

/**
 * Open the page help that carries this id, from anywhere: the "?" shortcut, a
 * command palette entry or any button that wants to explain a screen.
 */
export function openPageHelp(id: string) {
  window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: { id } }));
}

/** A compact "i" next to any term or option: split mode, posting account, cross-net, XIRR. */
export function InfoTip({
  label,
  example,
  guideHref,
  guideLabel,
  children,
}: {
  label: string;
  example?: string;
  guideHref?: string;
  guideLabel?: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`About ${label}`}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border/80 bg-surface/80 text-muted-foreground transition-colors duration-feedback hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Info className="h-3 w-3" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(21rem,calc(100vw-2rem))] p-3.5 text-[12.5px] leading-relaxed text-foreground/90">
        <p className="eyebrow mb-1.5">{label}</p>
        <div>{children}</div>
        {example ? (
          <div className="mt-2.5 rounded-control border border-border/70 bg-surface px-2.5 py-2 text-[12px] text-muted-foreground">
            <span className="font-semibold text-foreground">Example: </span>
            {example}
          </div>
        ) : null}
        {guideHref ? <GuideLinkFooter href={guideHref} label={guideLabel} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The small "i" that sits beside a page, card title, or setting: what it shows, how it works,
 * an optional concrete example, optional keyboard shortcut, and link to the full guide.
 */
export function InfoButton({
  id,
  label,
  summary,
  example,
  steps,
  tip,
  shortcut,
  guideHref,
  guideLabel,
  className,
  align = 'start',
}: {
  id?: string;
  label: string;
  summary?: ReactNode;
  example?: string;
  steps?: string[];
  tip?: string;
  shortcut?: string;
  guideHref?: string;
  guideLabel?: string;
  className?: string;
  align?: 'start' | 'center' | 'end';
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    const onHelp = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (detail?.id !== id) return;
      setOpen((wasOpen) => !wasOpen);
    };
    window.addEventListener(HELP_EVENT, onHelp);
    return () => window.removeEventListener(HELP_EVENT, onHelp);
  }, [id]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`About ${label}`}
          className={cn(
            'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-card/70 text-muted-foreground transition-colors duration-feedback hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            className,
          )}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{`About ${label}`}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className="w-[min(22rem,calc(100vw-2rem))] p-3.5 text-[12.5px] leading-relaxed text-foreground/90"
      >
        <p className="eyebrow mb-1.5">{label}</p>
        {summary ? <p>{summary}</p> : null}
        {example ? (
          <div className="mt-2.5 rounded-control border border-border/70 bg-surface px-2.5 py-2 text-[12px] text-muted-foreground">
            <span className="font-semibold text-foreground">Example: </span>
            {example}
          </div>
        ) : null}
        {steps && steps.length > 0 ? (
          <ol className="mt-2.5 space-y-1.5">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-2">
                <span
                  className="tabular mt-0.5 flex h-4 min-w-4 items-center justify-center rounded bg-surface-strong px-1 text-[10px] font-semibold text-muted-foreground"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {tip ? <p className="mt-2.5 border-t border-border pt-2.5 text-muted-foreground">{tip}</p> : null}
        {shortcut ? (
          <p className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <kbd className="mono rounded border border-border bg-surface-strong px-1.5 py-0.5 text-[10px] text-foreground">
              {shortcut}
            </kbd>
            opens this help anywhere in the app
          </p>
        ) : null}
        {guideHref ? <GuideLinkFooter href={guideHref} label={guideLabel} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The page help written in `lib/page-help.ts`, wired to the "?" shortcut. One per screen,
 * beside the title, so the long inline explanation panels can go away.
 */
export function PageHelpButton({
  pageKey,
  label,
  className,
}: {
  pageKey: keyof typeof PAGE_HELP;
  label?: string;
  className?: string;
}) {
  const help: PageHelp = PAGE_HELP[pageKey];
  return (
    <InfoButton
      id={pageKey}
      label={label ?? help.title.replace(/^How /, '')}
      summary={help.summary ?? help.title}
      example={help.example}
      steps={help.steps}
      tip={help.tip}
      shortcut="?"
      guideHref={help.guideHref}
      className={className}
    />
  );
}

/**
 * In-place guidance written in `lib/page-help.ts`: the screen explains itself where it is
 * used, so nobody has to leave the page they are working on to find out what it does.
 */
export function PageGuide({
  title,
  steps,
  tip,
  guideHref,
  defaultOpen = false,
}: {
  title: string;
  steps: string[];
  tip?: string;
  guideHref?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="panel overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? 'Hide how this page works' : 'How this page works'}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left transition-colors duration-feedback hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{title}</span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-layout', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="border-t border-border px-4 py-3.5">
          <ol className="space-y-2">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-2.5 text-[12.5px] leading-relaxed text-foreground/90">
                <span
                  className="tabular mt-0.5 flex h-4 min-w-4 items-center justify-center rounded bg-surface-strong px-1 text-[10px] font-semibold text-muted-foreground"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {tip ? (
            <p className="mt-3 flex gap-2 border-t border-border pt-3 text-[12px] leading-relaxed text-muted-foreground">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span>{tip}</span>
            </p>
          ) : null}
          {guideHref ? <GuideLinkFooter href={guideHref} /> : null}
        </div>
      ) : null}
    </section>
  );
}
