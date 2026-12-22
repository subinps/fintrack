import React, { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';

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

function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && (t.startsWith('|') || t.split('|').length >= 2);
}

type MarkdownBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'hr' }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'list'; items: Array<{ marker: string; text: string }> }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'paragraph'; text: string };

function parseMarkdownBlocks(content: string): MarkdownBlock[] {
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

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: 'code', text: codeLines.join('\n') });
      continue;
    }

    if (i + 1 < lines.length && isTableRow(raw) && isTableDivider(lines[i + 1])) {
      const headers = splitTableCells(raw);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && isTableRow(lines[i]) && !isTableDivider(lines[i])) {
        const cells = splitTableCells(lines[i]);
        while (cells.length < headers.length) cells.push('');
        rows.push(cells.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ kind: 'heading', level: headingMatch[1].length, text: headingMatch[2] });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', lines: quoteLines });
      continue;
    }

    if (/^([-*•]|\d+\.)\s+/.test(trimmed)) {
      const items: Array<{ marker: string; text: string }> = [];
      while (i < lines.length) {
        const lt = lines[i].trim();
        const bullet = lt.match(/^[-*•]\s+(.+)$/);
        if (bullet) {
          items.push({ marker: '•', text: bullet[1] });
          i += 1;
          continue;
        }
        const ordered = lt.match(/^(\d+\.)\s+(.+)$/);
        if (ordered) {
          items.push({ marker: ordered[1], text: ordered[2] });
          i += 1;
          continue;
        }
        break;
      }
      blocks.push({ kind: 'list', items });
      continue;
    }

    blocks.push({ kind: 'paragraph', text: raw });
    i += 1;
  }

  return blocks;
}

export const ChatMarkdown = memo(function ChatMarkdown({ content, inverse = false }: { content: string; inverse?: boolean }) {
  const { colors, fonts } = useTheme();
  const baseColor = inverse ? colors.onPrimary : colors.foreground;

  const renderInline = (text: string, variant: 'body' | 'caption' = 'body') =>
    parseInline(text).map((part, idx) => {
      if (part.kind === 'bold') {
        return (
          <Text
            key={idx}
            variant={variant}
            color={baseColor}
            style={{ fontFamily: fonts.semibold, fontWeight: '600' }}
          >
            {part.value}
          </Text>
        );
      }
      if (part.kind === 'italic') {
        return (
          <Text key={idx} variant={variant} color={baseColor} style={{ fontStyle: 'italic' }}>
            {part.value}
          </Text>
        );
      }
      if (part.kind === 'strike') {
        return (
          <Text
            key={idx}
            variant={variant}
            color={baseColor}
            style={{ textDecorationLine: 'line-through', opacity: 0.75 }}
          >
            {part.value}
          </Text>
        );
      }
      if (part.kind === 'code') {
        return (
          <Text
            key={idx}
            variant="caption"
            color={baseColor}
            style={{
              fontFamily: fonts.mono,
              backgroundColor: inverse ? 'rgba(255,255,255,0.2)' : alpha(colors.foreground, 0.08),
            }}
          >
            {` ${part.value} `}
          </Text>
        );
      }
      return (
        <Text key={idx} variant={variant} color={baseColor}>
          {part.value}
        </Text>
      );
    });

  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <View style={styles.wrap}>
      {blocks.map((block, idx) => {
        if (block.kind === 'hr') {
          return (
            <View
              key={idx}
              style={[
                styles.hr,
                { backgroundColor: inverse ? 'rgba(255,255,255,0.25)' : colors.border },
              ]}
            />
          );
        }
        if (block.kind === 'heading') {
          return (
            <Text
              key={idx}
              variant={block.level <= 2 ? 'title' : 'label'}
              color={baseColor}
              style={{ fontFamily: fonts.semibold, fontWeight: '600' }}
            >
              {renderInline(block.text)}
            </Text>
          );
        }
        if (block.kind === 'code') {
          return (
            <ScrollView
              key={idx}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={[
                styles.codeBlock,
                {
                  backgroundColor: inverse ? 'rgba(255,255,255,0.12)' : alpha(colors.foreground, 0.05),
                  borderColor: inverse ? 'rgba(255,255,255,0.2)' : colors.border,
                },
              ]}
            >
              <Text variant="caption" color={baseColor} style={{ fontFamily: fonts.mono }}>
                {block.text}
              </Text>
            </ScrollView>
          );
        }
        if (block.kind === 'quote') {
          return (
            <View
              key={idx}
              style={[
                styles.quote,
                { borderLeftColor: inverse ? 'rgba(255,255,255,0.5)' : colors.primary },
              ]}
            >
              {block.lines.map((line, li) => (
                <Text key={li} variant="body" color={baseColor}>
                  {renderInline(line)}
                </Text>
              ))}
            </View>
          );
        }
        if (block.kind === 'list') {
          return (
            <View key={idx} style={styles.list}>
              {block.items.map((item, li) => (
                <View key={li} style={styles.listRow}>
                  <Text
                    variant="body"
                    color={inverse ? colors.onPrimary : colors.primary}
                    style={styles.bullet}
                  >
                    {item.marker}
                  </Text>
                  <Text variant="body" color={baseColor} style={styles.flexText}>
                    {renderInline(item.text)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }
        if (block.kind === 'table') {
          const hasHeaders = block.headers.some((h) => h.length > 0);
          return (
            <View
              key={idx}
              style={[
                styles.tableCard,
                {
                  borderColor: inverse ? 'rgba(255,255,255,0.2)' : colors.border,
                  backgroundColor: inverse ? 'rgba(255,255,255,0.08)' : alpha(colors.background, 0.45),
                },
              ]}
            >
              {hasHeaders ? (
                <View
                  style={[
                    styles.tableRow,
                    styles.tableHeaderRow,
                    {
                      borderBottomColor: inverse ? 'rgba(255,255,255,0.2)' : colors.border,
                      backgroundColor: inverse ? 'rgba(255,255,255,0.1)' : alpha(colors.foreground, 0.04),
                    },
                  ]}
                >
                  {block.headers.map((header, ci) => (
                    <Text
                      key={ci}
                      variant="caption"
                      color={baseColor}
                      style={[
                        styles.tableCell,
                        ci === 0 ? styles.tableFirstCell : styles.tableOtherCell,
                        { fontFamily: fonts.semibold, fontWeight: '600' },
                      ]}
                    >
                      {header ? renderInline(header, 'caption') : ' '}
                    </Text>
                  ))}
                </View>
              ) : null}
              {block.rows.map((row, ri) => (
                <View
                  key={ri}
                  style={[
                    styles.tableRow,
                    ri < block.rows.length - 1
                      ? {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: inverse ? 'rgba(255,255,255,0.12)' : colors.border,
                        }
                      : null,
                  ]}
                >
                  {row.map((cell, ci) => {
                    const looksNumeric = /^[-+]?[₹$€£]?\d/.test(cell.replace(/\*\*/g, '').trim());
                    return (
                      <Text
                        key={ci}
                        variant="caption"
                        color={baseColor}
                        tabular={looksNumeric}
                        style={[
                          styles.tableCell,
                          ci === 0 ? styles.tableFirstCell : styles.tableOtherCell,
                          ci > 0 && looksNumeric ? { textAlign: 'right' } : null,
                        ]}
                      >
                        {renderInline(cell, 'caption')}
                      </Text>
                    );
                  })}
                </View>
              ))}
            </View>
          );
        }
        return (
          <Text key={idx} variant="body" color={baseColor}>
            {renderInline(block.text)}
          </Text>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: space.xs + 2 },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: space.xs },
  codeBlock: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: space.sm,
  },
  quote: {
    borderLeftWidth: 2,
    paddingLeft: space.sm,
    gap: 2,
  },
  list: { gap: space.xs, paddingLeft: 2 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs + 2 },
  bullet: { width: 14 },
  flexText: { flex: 1 },
  tableCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    overflow: 'hidden',
    marginVertical: 2,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: space.sm,
    paddingVertical: space.xs + 2,
    gap: space.xs,
  },
  tableHeaderRow: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableCell: {
    minWidth: 0,
  },
  tableFirstCell: {
    flex: 1.4,
  },
  tableOtherCell: {
    flex: 1,
  },
});
