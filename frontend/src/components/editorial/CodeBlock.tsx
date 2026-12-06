import { useCallback, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CodeBlock({
  code,
  label,
  copy = true,
  className,
  dense = false,
}: {
  code: string;
  label?: string;
  copy?: boolean;
  className?: string;
  dense?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [code]);

  return (
    <figure className={cn('ed-code group relative my-0', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3.5 py-2">
        <span className="truncate font-mono text-[10.5px] uppercase tracking-[0.16em] text-white/45">
          {label ?? 'shell'}
        </span>
        {copy ? (
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[3px] border border-white/15 px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-white/60 transition-colors hover:border-white/35 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            aria-label={copied ? 'Copied' : `Copy ${label ?? 'code'}`}
          >
            {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        ) : null}
      </div>
      <pre
        className={cn('overflow-x-auto px-3.5 py-3', dense && 'py-2 text-[12px]')}
        tabIndex={0}
        role="region"
        aria-label="Code sample, scrolls sideways on narrow screens"
      >
        <code>{code}</code>
      </pre>
    </figure>
  );
}
