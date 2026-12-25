import { useId, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Eye,
  Link2,
  Monitor,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react';
import { CodeBlock } from '@/components/editorial/CodeBlock';
import { cn } from '@/lib/utils';
import { GuideIllustration } from './GuideIllustrations';
import type { GuideFeature, GuidePlatform, GuideStep } from './types';
import { GuideText } from './terms';

const PLATFORMS: { id: GuidePlatform; label: string; icon: typeof Monitor }[] = [
  { id: 'web', label: 'Web', icon: Monitor },
  { id: 'mobile', label: 'Mobile', icon: Smartphone },
];

function PlatformTabs({
  feature,
  platform,
  onChange,
  baseId,
}: {
  feature: GuideFeature;
  platform: GuidePlatform;
  onChange: (next: GuidePlatform) => void;
  baseId: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={`${feature.title} platform`}
      className="inline-flex rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] p-1"
    >
      {PLATFORMS.map((item) => {
        const selected = item.id === platform;
        const Icon = item.icon;
        const available = feature.platforms?.[item.id]?.available;
        return (
          <button
            key={item.id}
            id={`${baseId}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? `${baseId}-panel-${item.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const other = item.id === 'web' ? 'mobile' : 'web';
              onChange(other);
              document.getElementById(`${baseId}-tab-${other}`)?.focus();
            }}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-[7px] px-4 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]',
              selected
                ? 'bg-[hsl(var(--ed-paper-raised))] text-foreground shadow-[0_1px_0_hsl(var(--foreground)/0.06),0_2px_8px_-4px_hsl(0_0%_0%/0.5)]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
            {available === false ? (
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">limited</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function StepList({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="mt-5 space-y-5">
      {steps.map((step, index) => (
        <li key={step.title} className="guide-step relative flex gap-4">
          <span className="ed-num relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] text-[12px] font-semibold text-foreground">
            {index + 1}
          </span>
          <div className="min-w-0 flex-1 pb-1">
            <p className="text-[14.5px] font-semibold leading-6 text-foreground">{step.title}</p>
            {step.detail ? (
              <p className="mt-1 text-[13.5px] leading-6 text-muted-foreground">
                <GuideText text={step.detail} />
              </p>
            ) : null}
            {step.see ? (
              <p className="mt-2 flex items-start gap-1.5 text-[12.5px] leading-5 text-muted-foreground">
                <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <span className="flex flex-wrap items-baseline gap-x-1">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[hsl(var(--ed-accent))]">You’ll see</span>
                  <span><GuideText text={step.see} /></span>
                </span>
              </p>
            ) : null}
            {step.links?.length ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                {step.links.map((link) => (
                  <a
                    key={link.id}
                    href={`#${link.id}`}
                    className="inline-flex min-h-[32px] items-center gap-1 text-[12.5px] font-medium text-[hsl(var(--ed-accent))] underline decoration-[hsl(var(--ed-accent)/0.4)] underline-offset-4 hover:decoration-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
                  >
                    {link.label}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function SetupSections({ feature }: { feature: GuideFeature }) {
  if (!feature.setupSections?.length) return null;
  return (
    <section className="mt-8" aria-labelledby={`${feature.id}-setup-sections`}>
      <p className="ed-label">Step by step</p>
      <h3 id={`${feature.id}-setup-sections`} className="ed-h3 mt-1">
        {feature.setupHeading ?? 'Step by step'}
      </h3>
      <div className="mt-5 space-y-3">
        {feature.setupSections.map((section) => (
          <details
            key={section.title}
            className="group rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] open:border-[hsl(var(--ed-rule-strong))]"
          >
            <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="text-[14px] font-medium text-foreground">{section.title}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-[11.5px] text-muted-foreground">{section.steps.length} steps</span>
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </span>
            </summary>
            <div className="border-t border-[hsl(var(--ed-rule))] px-4 py-4 sm:px-5">
              {section.intro ? (
                <p className="mb-4 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2 text-[13px] leading-6 text-muted-foreground">
                  <GuideText text={section.intro} />
                </p>
              ) : null}
              <ol className="space-y-3">
                {section.steps.map((step, index) => (
                  <li key={step} className="flex gap-3">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[hsl(var(--ed-rule-strong))] text-[11px] font-medium text-muted-foreground" aria-hidden="true">
                      {index + 1}
                    </span>
                    <p className="text-[13.5px] leading-6 text-foreground">
                      <GuideText text={step} />
                    </p>
                  </li>
                ))}
              </ol>
              {section.after ? (
                <p className="mt-4 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2 text-[13px] leading-6 text-muted-foreground">
                  <GuideText text={section.after} />
                </p>
              ) : null}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function ReferenceSections({ feature }: { feature: GuideFeature }) {
  if (!feature.reference?.length) return null;
  const headingId = `${feature.id}-reference`;
  return (
    <section className="mt-8" aria-labelledby={headingId}>
      <p className="ed-label">Reference</p>
      <h3 id={headingId} className="ed-h3 mt-1">
        {feature.referenceHeading ?? 'Every item explained'}
      </h3>
      <div className="mt-5 space-y-3">
        {feature.reference.map((section) => (
          <details
            key={section.title}
            className="group rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] open:border-[hsl(var(--ed-rule-strong))]"
          >
            <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="text-[14px] font-medium text-foreground">{section.title}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-[11.5px] text-muted-foreground">{section.items.length} entries</span>
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </span>
            </summary>
            <div className="border-t border-[hsl(var(--ed-rule))] px-4 py-4 sm:px-5">
              {section.intro ? (
                <p className="mb-4 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2 text-[13px] leading-6 text-muted-foreground">
                  <GuideText text={section.intro} />
                </p>
              ) : null}
              <dl className="space-y-5">
                {section.items.map((item) => (
                  <div key={item.name} className="border-l-2 border-[hsl(var(--ed-rule-strong))] pl-3">
                    <dt className="text-[13.5px] leading-6 text-foreground">
                      <span className="font-semibold">{item.name}</span>
                      {item.signature ? (
                        <code className="mt-1 block overflow-x-auto whitespace-pre font-mono text-[12px] leading-5 text-[hsl(var(--ed-accent))]">
                          {item.signature}
                        </code>
                      ) : null}
                    </dt>
                    <dd className="mt-1 space-y-2 text-[13px] leading-6 text-muted-foreground">
                      <p>
                        <GuideText text={item.description} />
                      </p>
                      {item.returns ? (
                        <p>
                          <span className="font-medium text-foreground">Returns: </span>
                          <GuideText text={item.returns} />
                        </p>
                      ) : null}
                      {item.fields?.length ? (
                        <ul className="space-y-1.5">
                          {item.fields.map((field) => (
                            <li key={field.name} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                              <code className="shrink-0 font-mono text-[12px] leading-6 text-foreground">{field.name}</code>
                              <span>
                                <GuideText text={field.text} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {item.example ? (
                        <pre className="overflow-x-auto rounded-[8px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-3 py-2 font-mono text-[12px] leading-5 text-foreground">
                          <code>{item.example}</code>
                        </pre>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function SetupBlock({ feature }: { feature: GuideFeature }) {
  const [platform, setPlatform] = useState<GuidePlatform>('web');
  const baseId = useId();
  const guide = feature.platforms?.[platform];
  const availablePlatforms = PLATFORMS.filter((item) => feature.platforms?.[item.id]);
  const hasSteps = availablePlatforms.some((item) => (feature.platforms?.[item.id]?.steps?.length ?? 0) > 0);

  if (!guide || !hasSteps) return null;

  return (
    <section className="mt-8" aria-labelledby={`${feature.id}-setup`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="ed-label">Step by step</p>
          <h3 id={`${feature.id}-setup`} className="ed-h3 mt-1">
            {feature.setupHeading ?? `Set up ${feature.title.toLowerCase()}`}
          </h3>
        </div>
        <PlatformTabs feature={feature} platform={platform} onChange={setPlatform} baseId={baseId} />
      </div>

      <div
        id={`${baseId}-panel-${platform}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${platform}`}
        className="guide-tab-panel mt-5 rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-4 sm:p-6"
      >
        {guide.headline ? <p className="text-[13px] font-medium text-foreground">{guide.headline}</p> : null}
        {!guide.available ? (
          <div className="flex items-start gap-3 rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] p-4">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="text-[13.5px] font-medium text-foreground">This part lives on the web</p>
              <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
                <GuideText text={guide.unavailable ?? 'Use Fynd.Money in a browser for this screen. The mobile app still reads the same data.'} />
              </p>
              <button
                type="button"
                onClick={() => setPlatform('web')}
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-3 text-[13px] font-medium text-foreground transition-colors hover:border-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
              >
                <Monitor className="h-4 w-4" aria-hidden="true" />
                Show web steps
              </button>
            </div>
          </div>
        ) : (
          <>
            {guide.steps?.length ? <StepList steps={guide.steps} /> : null}
            {guide.after ? (
              <p className="mt-5 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-4 py-3 text-[13px] leading-6 text-muted-foreground">
                <GuideText text={guide.after} />
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function Diagram({ feature }: { feature: GuideFeature }) {
  const diagram = feature.diagram;
  if (!diagram) return null;
  return (
    <figure className="mt-6 rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] p-4 sm:p-5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="ed-label text-foreground">{diagram.title}</span>
        {diagram.caption ? (
          <span className="text-[12px] leading-5 text-muted-foreground">
            <GuideText text={diagram.caption} />
          </span>
        ) : null}
      </figcaption>
      <ol className="mt-4 grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(0,1fr))] md:gap-0">
        {diagram.nodes.map((node, index) => (
          <li key={`${node.label}-${index}`} className="flex min-w-0 items-stretch gap-2 md:flex-col md:gap-0">
            <div className="flex min-w-0 flex-1 flex-col rounded-[10px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] px-3 py-2.5">
              <span className="ed-num text-[10px] font-medium text-[hsl(var(--ed-accent))]">{String(index + 1).padStart(2, '0')}</span>
              <span className="mt-1 text-[12.5px] font-semibold leading-5 text-foreground">{node.label}</span>
              {node.detail ? (
                <span className="mt-1 text-[11.5px] leading-[1.55] text-muted-foreground">
                  <GuideText text={node.detail} />
                </span>
              ) : null}
            </div>
            {index < diagram.nodes.length - 1 ? (
              <span aria-hidden="true" className="flex w-4 shrink-0 items-center justify-center text-[hsl(var(--ed-accent))] md:h-5 md:w-full">
                <span className="md:hidden">→</span>
                <span className="hidden md:inline">↓</span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </figure>
  );
}

function ScreenshotFigure({ feature }: { feature: GuideFeature }) {
  const figure = feature.figure;
  if (!figure) return null;
  return (
    <figure className="mt-6 overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
      {figure.src ? (
        <img src={figure.src} alt={figure.alt ?? figure.label} className="aspect-[16/9] w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex aspect-[16/9] flex-col items-center justify-center gap-3 border-b border-dashed border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-recessed))] px-6 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] text-muted-foreground">
            <Camera className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="ed-label text-foreground">Screenshot placeholder</span>
          <span className="max-w-[42ch] text-[12px] leading-5 text-muted-foreground">{figure.label}</span>
        </div>
      )}
      <figcaption className="px-4 py-2.5 text-[11.5px] leading-5 text-muted-foreground">
        {figure.caption ?? figure.label}
      </figcaption>
    </figure>
  );
}

function Collapsible({
  icon: Icon,
  title,
  children,
  defaultOpen = false,
}: {
  icon: typeof Wrench;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details className="guide-details group border-b border-[hsl(var(--ed-rule))] last:border-b-0" open={defaultOpen}>
      <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 py-3 text-[13.5px] font-medium text-foreground outline-none transition-colors hover:text-[hsl(var(--ed-accent))] focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]">
        <span className="flex items-center gap-2.5">
          <Icon className="h-4 w-4 text-muted-foreground group-open:text-[hsl(var(--ed-accent))]" aria-hidden="true" />
          {title}
        </span>
        <ChevronDown className="guide-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="pb-5 pl-[26px] pr-1">{children}</div>
    </details>
  );
}

export function GuideSection({ feature, onCopyLink }: { feature: GuideFeature; onCopyLink?: (id: string) => void }) {
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}#${feature.id}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const area = document.createElement('textarea');
      area.value = url;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        document.body.removeChild(area);
      }
    }
    if (!ok) return;
    window.history.replaceState(null, '', `#${feature.id}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
    onCopyLink?.(feature.id);
  };

  const hasExtra =
    (feature.troubleshooting?.length ?? 0) > 0 ||
    (feature.faq?.length ?? 0) > 0 ||
    Boolean(feature.developer);

  return (
    <article
      id={feature.id}
      data-guide-section={feature.id}
      className="scroll-mt-36 border-t border-[hsl(var(--ed-rule))] py-10 first:border-t-0 first:pt-0 md:py-12 lg:scroll-mt-24"
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1">
          {feature.eyebrow ? <p className="ed-eyebrow">{feature.eyebrow}</p> : null}
          <h2 className="ed-h2 mt-2">{feature.title}</h2>
        </div>
        <button
          type="button"
          onClick={() => void copyLink()}
          className="inline-flex min-h-[38px] shrink-0 self-start items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-3 text-[12px] text-muted-foreground transition-colors hover:border-[hsl(var(--ed-accent))] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))] sm:mt-1"
          aria-label={`Copy link to ${feature.title}`}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[hsl(var(--ed-accent))]" aria-hidden="true" /> : <Link2 className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{copied ? 'Link copied' : 'Copy link'}</span>
        </button>
      </header>

      <div className="ed-prose mt-5 max-w-none">
        {feature.intro.map((paragraph) => (
          <p key={paragraph}>
            <GuideText text={paragraph} />
          </p>
        ))}
      </div>

      {feature.figure ? <ScreenshotFigure feature={feature} /> : null}

      {feature.illustration ? <GuideIllustration id={feature.illustration} /> : null}

      {feature.example ? (
        <blockquote className="mt-6 border-l-2 border-[hsl(var(--ed-accent))] pl-4 sm:pl-5">
          <p className="ed-label text-[hsl(var(--ed-accent))]">A real month</p>
          <p className="mt-1.5 max-w-[68ch] text-[14.5px] leading-7 text-foreground">
            <GuideText text={feature.example} />
          </p>
        </blockquote>
      ) : null}

      {feature.requirement ? (
        <div className="mt-6 flex items-start gap-2.5 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-recessed))] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
          <p className="text-[12.5px] leading-6 text-muted-foreground">
            <span className="font-medium text-foreground">Before you start: </span>
            <GuideText text={feature.requirement} />
          </p>
        </div>
      ) : null}

      {feature.examples?.length ? (
        <div className="mt-6 space-y-3">
          <p className="ed-label">Copy-paste example</p>
          {feature.examples.map((snippet) => (
            <CodeBlock key={snippet.label} code={snippet.code} label={snippet.label} />
          ))}
        </div>
      ) : null}

      {feature.risks?.length ? (
        <div className="mt-6 rounded-[12px] border border-[hsl(var(--ed-accent)/0.45)] bg-[hsl(var(--ed-paper-recessed))] px-4 py-4 sm:px-5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
            <p className="ed-label text-[hsl(var(--ed-accent))]">Risks and how to stay safe</p>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[13px] leading-6 text-muted-foreground">
            {feature.risks.map((risk) => (
              <li key={risk}>
                <GuideText text={risk} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Diagram feature={feature} />

      {feature.facts?.length ? (
        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
          {feature.facts.map((fact) => (
            <div key={fact.label} className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-4">
              <dt className="ed-label">{fact.label}</dt>
              <dd className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                <GuideText text={fact.value} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <SetupBlock feature={feature} />
      <SetupSections feature={feature} />
      <ReferenceSections feature={feature} />

      {hasExtra ? (
        <div className="mt-8 overflow-hidden rounded-[14px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] px-4 sm:px-5">
          {feature.troubleshooting?.length ? (
            <Collapsible icon={AlertTriangle} title="Troubleshooting">
              <dl className="space-y-4">
                {feature.troubleshooting.map((issue) => (
                  <div key={issue.problem}>
                    <dt className="font-mono text-[12px] leading-5 text-foreground">{issue.problem}</dt>
                    <dd className="mt-1 text-[13px] leading-6 text-muted-foreground">
                      <GuideText text={issue.fix} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Collapsible>
          ) : null}

          {feature.faq?.length ? (
            <Collapsible icon={CircleHelp} title="FAQ">
              <dl className="space-y-4">
                {feature.faq.map((item) => (
                  <div key={item.question}>
                    <dt className="text-[13.5px] font-medium leading-6 text-foreground">{item.question}</dt>
                    <dd className="mt-1 text-[13px] leading-6 text-muted-foreground">
                      <GuideText text={item.answer} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Collapsible>
          ) : null}

          {feature.developer ? (
            <Collapsible icon={Code2} title="For developers">
              <div className="space-y-4 text-[13px] leading-6 text-muted-foreground">
                {feature.developer.summary ? (
                  <p>
                    <GuideText text={feature.developer.summary} />
                  </p>
                ) : null}

                {feature.developer.endpoints?.length ? (
                  <div>
                    <p className="ed-label mb-2 text-foreground">API endpoints</p>
                    <div className="flex flex-wrap gap-1.5">
                      {feature.developer.endpoints.map((endpoint) => (
                        <code key={endpoint} className="ed-code-inline text-[11.5px]">
                          {endpoint}
                        </code>
                      ))}
                    </div>
                  </div>
                ) : null}

                {feature.developer.files?.length ? (
                  <div>
                    <p className="ed-label mb-2 text-foreground">Where it lives</p>
                    <div className="flex flex-wrap gap-1.5">
                      {feature.developer.files.map((file) => (
                        <code key={file} className="ed-code-inline text-[11.5px]">
                          {file}
                        </code>
                      ))}
                    </div>
                  </div>
                ) : null}

                {feature.developer.notes?.length ? (
                  <ul className="list-disc space-y-1.5 pl-5">
                    {feature.developer.notes.map((note) => (
                      <li key={note}>
                        <GuideText text={note} />
                      </li>
                    ))}
                  </ul>
                ) : null}

                {feature.developer.code?.map((snippet) => (
                  <CodeBlock key={snippet.label} code={snippet.code} label={snippet.label} />
                ))}
              </div>
            </Collapsible>
          ) : null}
        </div>
      ) : null}

      {feature.related?.length ? (
        <nav aria-label="Related sections" className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[hsl(var(--ed-rule))] pt-4">
          <span className="ed-label">Read next</span>
          {feature.related.map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              className="inline-flex min-h-[36px] items-center gap-1 text-[13px] font-medium text-[hsl(var(--ed-accent))] underline decoration-[hsl(var(--ed-accent)/0.4)] underline-offset-4 hover:decoration-[hsl(var(--ed-accent))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ed-accent))]"
            >
              {link.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ))}
        </nav>
      ) : null}
    </article>
  );
}
