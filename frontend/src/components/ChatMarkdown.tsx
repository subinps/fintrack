import React, { memo, useMemo } from 'react';
import { cn } from '@/lib/utils';

type InlinePart =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'italic'; value: string }
  | { kind: 'strike'; value: string }
  | { kind: 'code'; value: string };

const INLINE_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\*[^*\n]+\*)/g;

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
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push({ kind: 'strike', value: token.slice(2, -2) });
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
    if (part.kind === 'strike') {
      return (
        <del key={idx} className="line-through opacity-75">
          {part.value}
        </del>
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

function splitTableCells(line: string): string[] {
  let raw = line.trim();
  if (raw.startsWith('|')) raw = raw.slice(1);
  if (raw.endsWith('|')) raw = raw.slice(0, -1);
  return raw.split('|').map((cell) => cell.trim());
}

function isTableDivider(line: string): boolean {
  const cells = splitTableCells(line);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right'> {
  return splitTableCells(line).map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && (t.startsWith('|') || t.split('|').length >= 2);
}

export type MarkdownBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'hr' }
  | { kind: 'code'; lang?: string; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'list'; items: Array<{ ordered: boolean; marker: string; text: string }> }
  | { kind: 'table'; headers: string[]; alignments: Array<'left' | 'center' | 'right'>; rows: string[][] }
  | { kind: 'paragraph'; text: string };

export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: 'code', lang, text: codeLines.join('\n') });
      continue;
    }

    // Markdown table: header row + divider row
    if (i + 1 < lines.length && isTableRow(raw) && isTableDivider(lines[i + 1])) {
      const headers = splitTableCells(raw);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && isTableRow(lines[i]) && !isTableDivider(lines[i])) {
        const cells = splitTableCells(lines[i]);
        while (cells.length < headers.length) cells.push('');
        rows.push(cells.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, alignments, rows });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    // Heading (# through ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ kind: 'heading', level: headingMatch[1].length, text: headingMatch[2] });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', lines: quoteLines });
      continue;
    }

    // Lists (-, *, •, 1.)
    if (/^([-*•]|\d+\.)\s+/.test(trimmed)) {
      const items: Array<{ ordered: boolean; marker: string; text: string }> = [];
      while (i < lines.length) {
        const lt = lines[i].trim();
        const bullet = lt.match(/^[-*•]\s+(.+)$/);
        if (bullet) {
          items.push({ ordered: false, marker: '•', text: bullet[1] });
          i += 1;
          continue;
        }
        const ordered = lt.match(/^(\d+\.)\s+(.+)$/);
        if (ordered) {
          items.push({ ordered: true, marker: ordered[1], text: ordered[2] });
          i += 1;
          continue;
        }
        break;
      }
      blocks.push({ kind: 'list', items });
      continue;
    }

    // Paragraph line
    blocks.push({ kind: 'paragraph', text: raw });
    i += 1;
  }

  return blocks;
}

export const ChatMarkdown = memo(function ChatMarkdown({ content, inverse = false }: { content: string; inverse?: boolean }) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.kind === 'hr') {
          return (
            <hr
              key={idx}
              className={cn('my-2 border-t', inverse ? 'border-white/25' : 'border-border')}
            />
          );
        }
        if (block.kind === 'heading') {
          return (
            <p
              key={idx}
              className={cn(
                'font-semibold tracking-tight',
                block.level <= 2 ? 'text-[14.5px] pt-0.5' : 'text-[13.5px]',
              )}
            >
              {renderInline(block.text, inverse)}
            </p>
          );
        }
        if (block.kind === 'code') {
          return (
            <pre
              key={idx}
              className={cn(
                'overflow-x-auto rounded-lg border p-2.5 font-mono text-[12px]',
                inverse
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-border bg-background/80 text-foreground',
              )}
            >
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === 'quote') {
          return (
            <blockquote
              key={idx}
              className={cn(
                'space-y-1 border-l-2 pl-3 text-[13px]',
                inverse ? 'border-white/50 text-white/90' : 'border-primary/50 text-muted-foreground',
              )}
            >
              {block.lines.map((line, li) => (
                <p key={li}>{renderInline(line, inverse)}</p>
              ))}
            </blockquote>
          );
        }
        if (block.kind === 'list') {
          return (
            <div key={idx} className="space-y-1 pl-1">
              {block.items.map((item, li) => (
                <div key={li} className="flex items-start gap-2">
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
            </div>
          );
        }
        if (block.kind === 'table') {
          const hasAnyHeader = block.headers.some((h) => h.length > 0);
          return (
            <div
              key={idx}
              className={cn(
                'overflow-x-auto rounded-lg border',
                inverse ? 'border-white/20 bg-white/10' : 'border-border bg-background/60',
              )}
            >
              <table className="w-full border-collapse text-left text-[12.5px]">
                {hasAnyHeader ? (
                  <thead>
                    <tr
                      className={cn(
                        'border-b',
                        inverse ? 'border-white/20 bg-white/10' : 'border-border bg-muted/50',
                      )}
                    >
                      {block.headers.map((header, ci) => (
                        <th
                          key={ci}
                          className={cn(
                            'px-3 py-1.5 font-semibold',
                            block.alignments[ci] === 'right' && 'text-right',
                            block.alignments[ci] === 'center' && 'text-center',
                          )}
                        >
                          {header ? renderInline(header, inverse) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                ) : null}
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr
                      key={ri}
                      className={cn(
                        ri < block.rows.length - 1 && (inverse ? 'border-b border-white/10' : 'border-b border-border/60'),
                      )}
                    >
                      {row.map((cell, ci) => {
                        const looksNumeric = /^[-+]?[₹$€£]?\d/.test(cell.replace(/\*\*/g, '').trim());
                        return (
                          <td
                            key={ci}
                            className={cn(
                              'px-3 py-1.5 align-top',
                              (block.alignments[ci] === 'right' ||
                                (block.alignments[ci] === 'left' && ci > 0 && looksNumeric)) &&
                                'text-right font-mono tabular-nums whitespace-nowrap',
                              block.alignments[ci] === 'center' && 'text-center',
                            )}
                          >
                            {renderInline(cell, inverse)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={idx} className="break-words">
            {renderInline(block.text, inverse)}
          </p>
        );
      })}
    </div>
  );
});
