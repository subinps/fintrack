import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type TextInputSelectionChangeEventData,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Chip, Text, useScaledTextMetrics, useTheme } from '../../design-system';
import { radius, space } from '../../design-system/tokens';

export interface FinScriptSuggestion {
  label: string;
  insert: string;
  kind: 'fn' | 'kw' | 'var' | 'prop';
  hint?: string;
}

const BASE_SUGGESTIONS: FinScriptSuggestion[] = [
  { label: 'log()', insert: 'log("")', kind: 'fn', hint: 'Print to dry-run log' },
  { label: 'cashflow()', insert: 'cashflow(30)', kind: 'fn', hint: 'Income & expense totals' },
  { label: 'formatINR()', insert: 'formatINR()', kind: 'fn', hint: 'Format paise as ₹' },
  { label: 'post()', insert: 'post("Description", [\n  { account: "Bank", amount: -100 },\n  { account: "Savings", amount: 100 }\n])', kind: 'fn', hint: 'Post ledger entry' },
  { label: 'notify()', insert: 'notify("Alert", "Message")', kind: 'fn', hint: 'Send notification' },
  { label: 'accounts()', insert: 'accounts()', kind: 'fn', hint: 'List user accounts' },
  { label: 'balance()', insert: 'balance("Bank")', kind: 'fn', hint: 'Account balance (paise)' },
  { label: 'let', insert: 'let x = ', kind: 'kw', hint: 'Declare variable' },
  { label: 'const', insert: 'const x = ', kind: 'kw', hint: 'Constant binding' },
  { label: 'if', insert: 'if () {\n  \n}', kind: 'kw', hint: 'Conditional branch' },
  { label: 'for', insert: 'for (const item of items) {\n  \n}', kind: 'kw', hint: 'Loop' },
  { label: 'event.type', insert: 'event.type', kind: 'prop', hint: 'Trigger event name' },
  { label: 'event.transaction', insert: 'event.transaction', kind: 'prop', hint: 'Triggered entry' },
  { label: 'vars.', insert: 'vars.', kind: 'prop', hint: 'Automation variables' },
  { label: 'secrets.', insert: 'secrets.', kind: 'prop', hint: 'Encrypted secrets' },
  { label: 'flow.incomePaise', insert: 'flow.incomePaise', kind: 'prop', hint: 'Total income' },
  { label: 'flow.expensePaise', insert: 'flow.expensePaise', kind: 'prop', hint: 'Total expense' },
  { label: 'true', insert: 'true', kind: 'kw' },
  { label: 'false', insert: 'false', kind: 'kw' },
];

const QUICK_SYMBOLS = ['{', '}', '(', ')', '[', ']', '"', '=>', '=', ',', '.', ';', '//'] as const;

function tokenBeforeCursor(text: string, cursor: number): { token: string; start: number } {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  let start = safeCursor;
  while (start > 0 && /[A-Za-z0-9_.]/.test(text[start - 1])) {
    start -= 1;
  }
  return { token: text.slice(start, safeCursor), start };
}

function lineColAt(text: string, cursor: number): { line: number; col: number; lines: number } {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  const parts = before.split('\n');
  return {
    line: parts.length,
    col: (parts[parts.length - 1]?.length ?? 0) + 1,
    lines: text.split('\n').length,
  };
}

/**
 * Uncontrolled-by-default FinScript TextInput.
 * Avoids React Native Android's controlled multiline TextInput bug where passing
 * `value={script}` back on every keystroke resets EditText composition and makes
 * backspace delete two characters behind the cursor.
 */
function UncontrolledCodeArea({
  sessionKey,
  initialText,
  onTextChange,
  onSelection,
  onRegisterInsert,
  autoFocus,
  height,
  flex,
}: {
  sessionKey: string;
  initialText: string;
  onTextChange: (next: string) => void;
  onSelection: (sel: { start: number; end: number }) => void;
  onRegisterInsert: (fn: (insertText: string, replaceFrom?: number) => void) => void;
  autoFocus?: boolean;
  height?: number;
  flex?: boolean;
}) {
  const { colors, fonts } = useTheme();
  const bodyCodeMetrics = useScaledTextMetrics('label', { tabular: true });
  const inputRef = useRef<TextInput>(null);
  const textRef = useRef(initialText);
  const selRef = useRef({ start: initialText.length, end: initialText.length });
  const [lineCount, setLineCount] = useState(() => Math.max(1, initialText.split('\n').length));

  const lineHeight = bodyCodeMetrics.lineHeight + 3;
  const monoFont = fonts.mono ?? (Platform.OS === 'ios' ? 'Menlo' : 'monospace');

  // Only reset internal text when opening a new editing session (never per keystroke).
  useEffect(() => {
    textRef.current = initialText;
    selRef.current = { start: initialText.length, end: initialText.length };
    setLineCount(Math.max(1, initialText.split('\n').length));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  const handleChangeText = useCallback(
    (next: string) => {
      textRef.current = next;
      const lines = next.split('\n').length;
      setLineCount((cur) => (cur === lines ? cur : lines));
      onTextChange(next);
    },
    [onTextChange],
  );

  const handleSelectionChange = useCallback(
    (event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
      const sel = event.nativeEvent.selection;
      selRef.current = sel;
      onSelection(sel);
    },
    [onSelection],
  );

  const insertAtCursor = useCallback(
    (insertText: string, replaceFrom?: number) => {
      const current = textRef.current;
      const from = replaceFrom !== undefined ? Math.max(0, Math.min(replaceFrom, current.length)) : selRef.current.start;
      const to = Math.max(from, Math.min(selRef.current.end, current.length));
      const next = current.slice(0, from) + insertText + current.slice(to);
      const nextCursor = from + insertText.length;

      textRef.current = next;
      selRef.current = { start: nextCursor, end: nextCursor };
      inputRef.current?.setNativeProps({
        text: next,
        selection: { start: nextCursor, end: nextCursor },
      });
      setLineCount(Math.max(1, next.split('\n').length));
      onTextChange(next);
      onSelection({ start: nextCursor, end: nextCursor });
    },
    [onSelection, onTextChange],
  );

  useEffect(() => {
    onRegisterInsert(insertAtCursor);
  }, [insertAtCursor, onRegisterInsert]);

  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1), [lineCount]);

  return (
    <View style={[styles.editorFrame, flex ? styles.flex : undefined, { backgroundColor: colors.surface }]}>
      <View style={[styles.gutter, { borderRightColor: colors.border, backgroundColor: colors.background }]}>
        {lineNumbers.map((num) => (
          <Text
            key={num}
            variant="caption"
            tone="muted"
            tabular
            style={{ fontFamily: monoFont, fontSize: Math.max(10, bodyCodeMetrics.fontSize - 2), lineHeight, textAlign: 'right' }}
          >
            {num}
          </Text>
        ))}
      </View>
      <TextInput
        key={sessionKey}
        ref={inputRef}
        defaultValue={initialText}
        onChangeText={handleChangeText}
        onSelectionChange={handleSelectionChange}
        multiline
        autoFocus={autoFocus}
        scrollEnabled
        blurOnSubmit={false}
        disableFullscreenUI
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textAlignVertical="top"
        placeholder="#finScript"
        placeholderTextColor={colors.mutedForeground}
        style={[
          styles.textInput,
          height !== undefined ? { height } : styles.flex,
          {
            color: colors.foreground,
            fontFamily: monoFont,
            fontSize: bodyCodeMetrics.fontSize,
            lineHeight,
          },
        ]}
      />
    </View>
  );
}

export interface FinScriptEditorProps {
  sessionKey: string;
  script: string;
  onChange: (next: string) => void;
  varKeys?: string[];
  onDryRun?: () => void;
  dryRunning?: boolean;
}

export function FinScriptEditor({
  sessionKey,
  script,
  onChange,
  varKeys = [],
  onDryRun,
  dryRunning,
}: FinScriptEditorProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [fullOpen, setFullOpen] = useState(false);
  const [fullSession, setFullSession] = useState(0);
  const [cursor, setCursor] = useState(script.length);
  const [localStats, setLocalStats] = useState(() => ({
    chars: script.length,
    ...lineColAt(script, script.length),
  }));
  const [activeToken, setActiveToken] = useState<{ token: string; start: number }>({ token: '', start: 0 });
  const latestTextRef = useRef(script);
  const inlineInsertRef = useRef<((text: string, replaceFrom?: number) => void) | null>(null);
  const fullInsertRef = useRef<((text: string, replaceFrom?: number) => void) | null>(null);

  useEffect(() => {
    latestTextRef.current = script;
    const stats = lineColAt(script, Math.min(cursor, script.length));
    setLocalStats({ chars: script.length, ...stats });
  }, [sessionKey]);

  const handleText = useCallback(
    (next: string) => {
      latestTextRef.current = next;
      onChange(next);
      setLocalStats((prev) => ({
        chars: next.length,
        line: prev.line,
        col: prev.col,
        lines: next.split('\n').length,
      }));
    },
    [onChange],
  );

  const handleSelection = useCallback((sel: { start: number; end: number }) => {
    setCursor(sel.start);
    const text = latestTextRef.current;
    setActiveToken(tokenBeforeCursor(text, sel.start));
    setLocalStats({ chars: text.length, ...lineColAt(text, sel.start) });
  }, []);

  const allSuggestions = useMemo<FinScriptSuggestion[]>(() => {
    const customVars: FinScriptSuggestion[] = varKeys
      .map((k) => k.trim())
      .filter(Boolean)
      .map((k) => ({ label: `vars.${k}`, insert: `vars.${k}`, kind: 'var', hint: 'Variable' }));
    return [...customVars, ...BASE_SUGGESTIONS];
  }, [varKeys]);

  const matchingSuggestions = useMemo(() => {
    const q = activeToken.token.toLowerCase();
    if (!q) return allSuggestions.slice(0, 6);
    const exact = allSuggestions.filter((item) => item.label.toLowerCase().includes(q));
    return (exact.length > 0 ? exact : allSuggestions).slice(0, 6);
  }, [activeToken.token, allSuggestions]);

  const applySuggestion = (item: FinScriptSuggestion, isFull: boolean) => {
    const insertFn = isFull ? fullInsertRef.current : inlineInsertRef.current;
    if (!insertFn) return;
    const matches = activeToken.token.length > 0 && item.label.toLowerCase().startsWith(activeToken.token.toLowerCase());
    insertFn(item.insert, matches ? activeToken.start : undefined);
  };

  const applySymbol = (symbol: string, isFull: boolean) => {
    const insertFn = isFull ? fullInsertRef.current : inlineInsertRef.current;
    insertFn?.(symbol);
  };

  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.headerRow}>
        <Text variant="caption" tone="muted" tabular>
          FinScript · {localStats.lines} {localStats.lines === 1 ? 'line' : 'lines'} · {localStats.chars} chars
        </Text>
        <Button
          label="Full screen IDE"
          variant="tonal"
          size="sm"
          icon="expand-outline"
          onPress={() => {
            setFullSession((s) => s + 1);
            setFullOpen(true);
          }}
        />
      </View>

      <View style={[styles.cardBorder, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <UncontrolledCodeArea
          sessionKey={`inline-${sessionKey}-${fullOpen ? 'bg' : 'fg'}`}
          initialText={latestTextRef.current}
          onTextChange={handleText}
          onSelection={handleSelection}
          onRegisterInsert={(fn) => {
            inlineInsertRef.current = fn;
          }}
          height={210}
        />
      </View>

      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.suggestionRow}
      >
        {matchingSuggestions.map((item) => (
          <Chip
            key={item.label}
            label={item.label}
            compact
            tone={item.kind === 'var' ? colors.primary : undefined}
            onPress={() => applySuggestion(item, false)}
          />
        ))}
      </ScrollView>

      <Text variant="caption" tone="muted">
        Cursor Ln {localStats.line}, Col {localStats.col}. Tap a suggestion above to insert at cursor.
      </Text>

      <Modal
        visible={fullOpen}
        animationType="slide"
        onRequestClose={() => setFullOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[
            styles.flex,
            {
              backgroundColor: colors.background,
              paddingTop: Math.max(insets.top, space.md),
              paddingBottom: Math.max(insets.bottom, space.xs),
            },
          ]}
        >
          <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
            <View style={styles.flex}>
              <Text variant="title" numberOfLines={1}>
                FinScript IDE
              </Text>
              <Text variant="caption" tone="muted" tabular>
                Ln {localStats.line}, Col {localStats.col} · {localStats.chars} chars
              </Text>
            </View>
            {onDryRun ? (
              <Button
                label="Run"
                variant="tonal"
                size="sm"
                icon="play-outline"
                loading={dryRunning}
                onPress={() => {
                  setFullOpen(false);
                  onDryRun();
                }}
              />
            ) : null}
            <Button label="Done" size="sm" onPress={() => setFullOpen(false)} />
          </View>

          <UncontrolledCodeArea
            sessionKey={`full-${sessionKey}-${fullSession}`}
            initialText={latestTextRef.current}
            onTextChange={handleText}
            onSelection={handleSelection}
            onRegisterInsert={(fn) => {
              fullInsertRef.current = fn;
            }}
            autoFocus
            flex
          />

          <View style={[styles.ideToolbar, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.toolbarStrip}
            >
              {matchingSuggestions.map((item) => (
                <Pressable
                  key={item.label}
                  onPress={() => applySuggestion(item, true)}
                  style={[styles.suggestPill, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}
                >
                  <Ionicons
                    name={item.kind === 'fn' ? 'cube-outline' : item.kind === 'var' ? 'code-slash-outline' : 'flash-outline'}
                    size={12}
                    color={colors.primary}
                  />
                  <Text variant="caption" weight="600">
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.toolbarStrip}
            >
              {QUICK_SYMBOLS.map((sym) => (
                <Pressable
                  key={sym}
                  onPress={() => applySymbol(sym, true)}
                  style={[styles.symKey, { backgroundColor: colors.surface, borderColor: colors.border }]}
                >
                  <Text variant="caption" weight="700" tabular>
                    {sym}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  cardBorder: { borderWidth: 1, borderRadius: radius.sm, overflow: 'hidden' },
  editorFrame: { flexDirection: 'row', alignItems: 'stretch' },
  gutter: {
    minWidth: 34,
    paddingVertical: space.sm,
    paddingHorizontal: 6,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  textInput: {
    flex: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  suggestionRow: { flexDirection: 'row', gap: space.xs, paddingRight: space.md },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
    borderBottomWidth: 1,
    gap: space.sm,
  },
  ideToolbar: {
    borderTopWidth: 1,
    paddingVertical: space.xs,
    gap: space.xs,
  },
  toolbarStrip: {
    flexDirection: 'row',
    gap: space.xs,
    paddingHorizontal: space.md,
  },
  suggestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.xs,
    borderWidth: 1,
  },
  symKey: {
    minWidth: 36,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: radius.xs,
    borderWidth: 1,
  },
});
