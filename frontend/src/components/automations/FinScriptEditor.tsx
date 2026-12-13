import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/editor/editor.api';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { useTheme } from 'next-themes';
import {
  FINSCRIPT_FUNCTIONS,
  FINSCRIPT_KEYWORDS,
  GLOBAL_MODULES,
  getCompletionsAtPosition,
  getHoverInfo,
  validateFinScriptDraft,
  type DiagnosticMarker,
  type FinScriptRuntimeContext,
} from './FinScriptLanguage';

// Bundle Monaco locally instead of fetching from jsDelivr CDN.
if (typeof self !== 'undefined') {
  const win = self as unknown as { MonacoEnvironment?: { getWorker: () => Worker } };
  if (!win.MonacoEnvironment) {
    win.MonacoEnvironment = {
      getWorker: () => new editorWorker(),
    };
  }
}
loader.config({ monaco });

let finScriptRegistered = false;
const latestContextRef: { current: FinScriptRuntimeContext } = { current: {} };

function mapCompletionKind(
  kind: ReturnType<typeof getCompletionsAtPosition>[number]['kind']
): monaco.languages.CompletionItemKind {
  switch (kind) {
    case 'field':
      return monaco.languages.CompletionItemKind.Field;
    case 'method':
      return monaco.languages.CompletionItemKind.Method;
    case 'function':
      return monaco.languages.CompletionItemKind.Function;
    case 'variable':
      return monaco.languages.CompletionItemKind.Variable;
    case 'module':
      return monaco.languages.CompletionItemKind.Module;
    case 'keyword':
      return monaco.languages.CompletionItemKind.Keyword;
    case 'snippet':
      return monaco.languages.CompletionItemKind.Snippet;
    case 'value':
      return monaco.languages.CompletionItemKind.Value;
    default:
      return monaco.languages.CompletionItemKind.Text;
  }
}

function registerFinScriptLanguage() {
  if (finScriptRegistered) return;
  finScriptRegistered = true;

  monaco.languages.register({ id: 'finscript' });

  monaco.languages.setLanguageConfiguration('finscript', {
    comments: {
      lineComment: '//',
    },
    brackets: [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ],
    autoClosingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
    ],
    surroundingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
    ],
    indentationRules: {
      increaseIndentPattern: /^\s*(if|else(?:\s+if)?|for|while|fn)\b.*$/,
      decreaseIndentPattern: /^\s*(end|else(?:\s+if)?)\b.*$/,
    },
  });

  monaco.languages.setMonarchTokensProvider('finscript', {
    keywords: FINSCRIPT_KEYWORDS,
    globals: GLOBAL_MODULES.map((m) => m.name),
    builtins: FINSCRIPT_FUNCTIONS.map((f) => f.name),
    tokenizer: {
      root: [
        [/#finScript\b/i, 'meta.directive'],
        [/\/\/.*$/, 'comment'],
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],
        [/'([^'\\]|\\.)*'/, 'string'],
        [/\d+(\.\d+)?/, 'number'],
        [
          /[A-Za-z_]\w*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@globals': 'variable.predefined',
              '@builtins': 'support.function',
              '@default': 'identifier',
            },
          },
        ],
        [/[{}()[\]]/, '@brackets'],
        [/[=><!+\-*/%:.,]/, 'operator'],
      ],
      string: [
        [/\{[^}]*\}/, 'string.interpolation'],
        [/[^\\"{}]+/, 'string'],
        [/\\./, 'string.escape'],
        [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
      ],
    },
  });

  monaco.editor.defineTheme('fynd-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'meta.directive', foreground: '34D399', fontStyle: 'bold' },
      { token: 'comment', foreground: '6B7280', fontStyle: 'italic' },
      { token: 'keyword', foreground: '93C5FD', fontStyle: 'bold' },
      { token: 'variable.predefined', foreground: 'FBBF24' },
      { token: 'support.function', foreground: '60A5FA' },
      { token: 'string', foreground: 'A7F3D0' },
      { token: 'string.interpolation', foreground: 'FDE68A' },
      { token: 'number', foreground: 'F472B6' },
      { token: 'operator', foreground: '94A3B8' },
    ],
    colors: {
      'editor.background': '#0B0F17',
      'editor.foreground': '#E2E8F0',
      'editor.lineHighlightBackground': '#131B29',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94A3B8',
      'editor.selectionBackground': '#1D4ED844',
      'editorCursor.foreground': '#60A5FA',
      'editorSuggestWidget.background': '#111827',
      'editorSuggestWidget.border': '#1E293B',
      'editorSuggestWidget.selectedBackground': '#1E3A8A55',
      'editorHoverWidget.background': '#111827',
      'editorHoverWidget.border': '#1E293B',
    },
  });

  monaco.editor.defineTheme('fynd-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'meta.directive', foreground: '047857', fontStyle: 'bold' },
      { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
      { token: 'keyword', foreground: '1D4ED8', fontStyle: 'bold' },
      { token: 'variable.predefined', foreground: 'B45309' },
      { token: 'support.function', foreground: '0369A1' },
      { token: 'string', foreground: '065F46' },
      { token: 'string.interpolation', foreground: '92400E' },
      { token: 'number', foreground: 'BE185D' },
    ],
    colors: {
      'editor.background': '#F8FAFC',
      'editor.foreground': '#0F172A',
      'editor.lineHighlightBackground': '#EEF2F6',
      'editorLineNumber.foreground': '#94A3B8',
      'editorLineNumber.activeForeground': '#334155',
      'editor.selectionBackground': '#2563EB26',
    },
  });

  monaco.languages.registerCompletionItemProvider('finscript', {
    triggerCharacters: ['.', '"', "'", '(', ':'],
    provideCompletionItems(model, position) {
      const source = model.getValue();
      const lineTextBeforeCursor = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      const word = model.getWordUntilPosition(position);
      const defaultRange: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      // Check if cursor is immediately after `.` or `.partial` so [0].attr can replace the dot cleanly
      const dotMatch = /\.([A-Za-z_]\w*)?$/.exec(lineTextBeforeCursor);
      const dotRange: monaco.IRange | null = dotMatch
        ? {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: position.column - dotMatch[0].length,
            endColumn: position.column,
          }
        : null;

      const candidates = getCompletionsAtPosition(
        source,
        position.lineNumber,
        lineTextBeforeCursor,
        latestContextRef.current
      );

      return {
        suggestions: candidates.map((item) => ({
          label: item.label,
          kind: mapCompletionKind(item.kind),
          detail: item.detail,
          documentation: { value: item.documentation },
          insertText: item.insertText,
          insertTextRules: item.isSnippet
            ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : monaco.languages.CompletionItemInsertTextRule.None,
          sortText: item.sortPrefix ?? item.label,
          range: item.replaceDotPrefix && dotRange ? dotRange : defaultRange,
        })),
      };
    },
  });

  monaco.languages.registerHoverProvider('finscript', {
    provideHover(model, position) {
      const lineText = model.getLineContent(position.lineNumber);
      const hover = getHoverInfo(model.getValue(), position.lineNumber, lineText, position.column);
      if (!hover) return null;
      return {
        contents: [{ value: `**${hover.title}**` }, { value: hover.body }],
      };
    },
  });

  monaco.languages.registerSignatureHelpProvider('finscript', {
    signatureHelpTriggerCharacters: ['(', ','],
    provideSignatureHelp(model, position) {
      const lineTextBefore = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      const callMatch = /([A-Za-z_]\w*)\(([^()]*)$/.exec(lineTextBefore);
      if (!callMatch) return null;
      const fnName = callMatch[1];
      const activeParameter = callMatch[2].split(',').length - 1;
      const doc = FINSCRIPT_FUNCTIONS.find((f) => f.name === fnName);
      if (!doc) return null;

      return {
        dispose: () => undefined,
        value: {
          activeSignature: 0,
          activeParameter: Math.max(0, activeParameter),
          signatures: [
            {
              label: `${doc.signature} -> ${doc.returns}`,
              documentation: { value: doc.description },
              parameters: doc.signature
                .slice(doc.signature.indexOf('(') + 1, doc.signature.lastIndexOf(')'))
                .split(',')
                .map((p) => p.trim())
                .filter(Boolean)
                .map((param) => ({ label: param })),
            },
          ],
        },
      };
    },
  });
}

export function formatFinScriptSource(source: string): string {
  const lines = source.split('\n');
  let indent = 0;
  const formatted: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      formatted.push('');
      continue;
    }

    const codeOnly = trimmed.replace(/\/\/.*$/, '').trim();
    if (/^(end|else(?:\s+if)?)\b/.test(codeOnly)) {
      indent = Math.max(0, indent - 1);
    }

    formatted.push(`${'  '.repeat(indent)}${trimmed}`);

    if (/^(if|else(?:\s+if)?|for|while|fn)\b/.test(codeOnly)) {
      indent += 1;
    }
  }

  return formatted.join('\n');
}

export interface FinScriptEditorHandle {
  insertSnippet: (text: string) => void;
  focus: () => void;
  format: () => void;
  revealLine: (line: number) => void;
}

interface FinScriptEditorProps {
  value: string;
  onChange: (next: string) => void;
  context?: FinScriptRuntimeContext;
  height?: number | string;
  ariaLabel?: string;
  readOnly?: boolean;
  onDiagnosticsChange?: (markers: DiagnosticMarker[]) => void;
  onRunRehearsal?: () => void;
}

export const FinScriptEditor = forwardRef<FinScriptEditorHandle, FinScriptEditorProps>(
  function FinScriptEditor(
    {
      value,
      onChange,
      context = {},
      height = 420,
      ariaLabel = 'FinScript editor',
      readOnly = false,
      onDiagnosticsChange,
      onRunRehearsal,
    },
    ref
  ) {
    const { resolvedTheme } = useTheme();
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const onRunRef = useRef(onRunRehearsal);
    onRunRef.current = onRunRehearsal;

    // Keep global completion context up to date without tearing down providers
    latestContextRef.current = context;

    const [ready, setReady] = useState(false);

    useEffect(() => {
      registerFinScriptLanguage();
    }, []);

    const diagnostics = useMemo(() => validateFinScriptDraft(value), [value]);

    useEffect(() => {
      onDiagnosticsChange?.(diagnostics);
      if (!ready || !editorRef.current) return;
      const model = editorRef.current.getModel();
      if (!model) return;
      monaco.editor.setModelMarkers(
        model,
        'finscript',
        diagnostics.map((d) => ({
          startLineNumber: d.startLineNumber,
          startColumn: d.startColumn,
          endLineNumber: d.endLineNumber,
          endColumn: d.endColumn,
          message: d.message,
          severity:
            d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        }))
      );
    }, [diagnostics, ready, onDiagnosticsChange]);

    useImperativeHandle(ref, () => ({
      insertSnippet(text: string) {
        const editor = editorRef.current;
        if (!editor) {
          onChange(value ? `${value}\n${text}` : text);
          return;
        }
        const selection = editor.getSelection();
        if (!selection) return;
        editor.executeEdits('finscript-insert', [
          {
            range: selection,
            text,
            forceMoveMarkers: true,
          },
        ]);
        editor.focus();
      },
      focus() {
        editorRef.current?.focus();
      },
      format() {
        const next = formatFinScriptSource(editorRef.current?.getValue() ?? value);
        onChange(next);
      },
      revealLine(line: number) {
        const editor = editorRef.current;
        if (!editor) return;
        editor.revealLineInCenter(line);
        editor.setPosition({ lineNumber: line, column: 1 });
        editor.focus();
      },
    }));

    const handleMount: OnMount = (editor) => {
      registerFinScriptLanguage();
      editorRef.current = editor;
      setReady(true);

      editor.addAction({
        id: 'finscript-run-rehearsal',
        label: 'Run FinScript Rehearsal',
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
        run: () => {
          onRunRef.current?.();
        },
      });
    };

    const editorTheme = resolvedTheme === 'light' ? 'fynd-light' : 'fynd-dark';

    return (
      <div
        className="overflow-hidden rounded-panel border border-border bg-background/60 focus-within:border-primary/50"
        aria-label={ariaLabel}
      >
        <Editor
          height={height}
          defaultLanguage="finscript"
          language="finscript"
          theme={editorTheme}
          value={value}
          onChange={(next) => onChange(next ?? '')}
          onMount={handleMount}
          loading={
            <div className="flex h-[320px] items-center justify-center font-mono text-[12px] text-muted-foreground">
              Loading FinScript editor…
            </div>
          }
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineHeight: 21,
            fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
            fontLigatures: false,
            tabSize: 2,
            insertSpaces: true,
            wordWrap: 'on',
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 12, bottom: 12 },
            quickSuggestions: { other: true, comments: false, strings: true },
            suggestOnTriggerCharacters: true,
            parameterHints: { enabled: true },
            renderLineHighlight: 'all',
            lineNumbersMinChars: 3,
            readOnly,
            bracketPairColorization: { enabled: true },
            suggestSelection: 'first',
            snippetSuggestions: 'inline',
          }}
        />
      </div>
    );
  }
);
