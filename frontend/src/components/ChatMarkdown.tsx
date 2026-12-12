import React from 'react';
import { cn } from '@/lib/utils';

type InlinePart =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'italic'; value: string }
  | { kind: 'code'; value: string };

const INLINE_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*)/g;

function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push({ kind: 'text', value: text.slice(lastIndex, idx) });
    }
    const token = match[0];
    if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      parts.push({ kind: 'bold', value: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push({ kind: 'code', value: token.slice(1, -1) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push({ kind: 'italic', value: token.slice(1, -1) });
    } else {
      parts.push({ kind: 'text', value: token });
    }
    lastIndex = idx + token.length;
  }
  if (lastIndex < text.length) {
    parts.push({ kind: 'text', value: text.slice(lastIndex) });
  }
  return parts;
}

function renderInline(text: string, inverse: boolean) {
  return parseInline(text).map((part, idx) => {
    if (part.kind === 'bold') {
      return (
        <strong key={idx} className="font-semibold">
          {part.value}
        </strong>
      );
    }
    if (part.kind === 'italic') {
      return (
        <em key={idx} className="italic">
          {part.value}
        </em>
      );
    }
    if (part.kind === 'code') {
      return (
        <code
          key={idx}
          className={cn(
            'rounded px-1.5 py-0.5 font-mono text-[12px]',
            inverse ? 'bg-white/20 text-white' : 'bg-muted text-foreground',
          )}
        >
          {part.value}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part.value}</React.Fragment>;
  });
}

export function ChatMarkdown({ content, inverse = false }: { content: string; inverse?: boolean }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; marker: string; text: string }> = [];

  const flushList = (keyPrefix: string) => {
    if (!listItems.length) return;
    blocks.push(
      <div key={`${keyPrefix}-list`} className="space-y-1 pl-1">
        {listItems.map((item, idx) => (
          <div key={idx} className="flex items-start gap-2">
            <span
              className={cn(
                'shrink-0 select-none text-[12px] leading-[1.6]',
                inverse ? 'text-white/80' : 'text-primary',
              )}
            >
              {item.ordered ? item.marker : '•'}
            </span>
            <span className="min-w-0 flex-1">{renderInline(item.text, inverse)}</span>
          </div>
        ))}
      </div>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(`b-${idx}`);
      return;
    }

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      flushList(`h-${idx}`);
      blocks.push(
        <p key={`h-${idx}`} className="font-semibold tracking-tight">
          {renderInline(headingMatch[1], inverse)}
        </p>,
      );
      return;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push({ ordered: false, marker: '•', text: bulletMatch[1] });
      return;
    }

    const orderedMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (orderedMatch) {
      listItems.push({ ordered: true, marker: orderedMatch[1], text: orderedMatch[2] });
      return;
    }

    flushList(`p-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="break-words">
        {renderInline(rawLine, inverse)}
      </p>,
    );
  });

  flushList('end');

  return <div className="space-y-1.5 text-[13.5px] leading-relaxed">{blocks}</div>;
}
