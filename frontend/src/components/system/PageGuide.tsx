import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, HelpCircle, Info, Lightbulb } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { PAGE_HELP, type PageHelp } from '@/lib/page-help';

const HELP_EVENT = 'fintrack:help';

/**
 * Open the page help that carries this id, from anywhere: the "?" shortcut, a
 * command palette entry or any button that wants to explain a screen.
 */
export function openPageHelp(id: string) {
  window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: { id } }));
}

/** A "?" next to a term, for the words people hesitate over: split, opening balance, XIRR. */export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`What ${label} means`}
          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors duration-feedback hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3 text-[12.5px] leading-relaxed text-foreground/90">
        <p className="eyebrow mb-1.5">{label}</p>
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The small "i" that sits beside a page or card title: what it shows, how the number
 * is worked out, and the key that opens the same help without reaching for the mouse.
 * Give it an `id` and the global "?" shortcut opens this exact popover.
 */
export function InfoButton({
  id,
  label,
  summary,
  steps,
  tip,
  shortcut,
  className,
  align = 'start',
}: {
  id?: string;
  label: string;
  summary?: ReactNode;
  steps?: string[];
  tip?: string;
  shortcut?: string;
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
      steps={help.steps}
      tip={help.tip}
      shortcut="?"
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
  defaultOpen = false,
}: {
  title: string;
  steps: string[];
  tip?: string;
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
        </div>
      ) : null}
    </section>
  );
}
