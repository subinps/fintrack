import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';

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

export function ChatMarkdown({ content, inverse = false }: { content: string; inverse?: boolean }) {
  const { colors, fonts } = useTheme();
  const baseColor = inverse ? colors.onPrimary : colors.foreground;

  const renderInline = (text: string) =>
    parseInline(text).map((part, idx) => {
      if (part.kind === 'bold') {
        return (
          <Text
            key={idx}
            variant="body"
            color={baseColor}
            style={{ fontFamily: fonts.semibold, fontWeight: '600' }}
          >
            {part.value}
          </Text>
        );
      }
      if (part.kind === 'italic') {
        return (
          <Text
            key={idx}
            variant="body"
            color={baseColor}
            style={{ fontStyle: 'italic' }}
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
        <Text key={idx} variant="body" color={baseColor}>
          {part.value}
        </Text>
      );
    });

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ marker: string; text: string }> = [];

  const flushList = (keyPrefix: string) => {
    if (!listItems.length) return;
    blocks.push(
      <View key={`${keyPrefix}-list`} style={styles.list}>
        {listItems.map((item, idx) => (
          <View key={idx} style={styles.listRow}>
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
      </View>,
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
        <Text
          key={`h-${idx}`}
          variant="title"
          color={baseColor}
          style={{ fontFamily: fonts.semibold, fontWeight: '600' }}
        >
          {renderInline(headingMatch[1])}
        </Text>,
      );
      return;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push({ marker: '•', text: bulletMatch[1] });
      return;
    }

    const orderedMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (orderedMatch) {
      listItems.push({ marker: orderedMatch[1], text: orderedMatch[2] });
      return;
    }

    flushList(`p-${idx}`);
    blocks.push(
      <Text key={`p-${idx}`} variant="body" color={baseColor}>
        {renderInline(rawLine)}
      </Text>,
    );
  });

  flushList('end');

  return <View style={styles.wrap}>{blocks}</View>;
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs + 2 },
  list: { gap: space.xs, paddingLeft: 2 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs + 2 },
  bullet: { width: 14, borderRadius: radius.xs },
  flexText: { flex: 1 },
});
