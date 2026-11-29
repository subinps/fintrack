import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { PaletteSection } from '@/components/CommandPalette';

type Item = { keys: string[]; label: string };

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Anywhere',
    items: [
      { keys: ['N'], label: 'New transaction' },
      { keys: ['⌘', 'K'], label: 'Search the workspace' },
      { keys: ['/'], label: 'Search the workspace' },
      { keys: ['⌘', '↵'], label: 'New transaction from a list' },
      { keys: ['?'], label: 'Open or close this list' },
      { keys: ['Esc'], label: 'Close what is open' },
    ],
  },
  {
    title: 'Straight to a page',
    items: [
      { keys: ['Alt', 'E'], label: 'Income & expenses' },
      { keys: ['Alt', 'I'], label: 'Investments' },
      { keys: ['Alt', 'T'], label: 'Transactions' },
      { keys: ['Alt', 'S'], label: 'Shared' },
    ],
  },
  {
    title: 'In search',
    items: [
      { keys: ['↑', '↓'], label: 'Move the selection' },
      { keys: ['↵'], label: 'Open the selection' },
      { keys: ['Tab'], label: 'Reach the footer buttons' },
      { keys: ['Esc'], label: 'Close search' },
    ],
  },
  {
    title: 'While recording',
    items: [
      { keys: ['⌘', '↵'], label: 'Save and record another' },
      { keys: ['Shift', '→'], label: 'Switch to multi-posting' },
      { keys: ['Shift', '←'], label: 'Back to a simple entry' },
      { keys: ['Esc'], label: 'Close, or ask before discarding' },
      { keys: ['Tab'], label: 'Next field' },
    ],
  },
  {
    title: 'In an open entry',
    items: [
      { keys: ['J'], label: 'Next entry' },
      { keys: ['K'], label: 'Previous entry' },
      { keys: ['E'], label: 'Edit it' },
    ],
  },
];

const Key = ({ children }: { children: string }) => (
  <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground">
    {children}
  </kbd>
);

const Row = ({ item }: { item: Item }) => (
  <li className="flex items-center justify-between gap-3 text-sm">
    <span className="min-w-0 text-muted-foreground">{item.label}</span>
    <span className="flex shrink-0 gap-1">
      {item.keys.map((key) => (
        <Key key={key}>{key}</Key>
      ))}
    </span>
  </li>
);

export function ShortcutSheet({
  open,
  onOpenChange,
  sections = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections?: PaletteSection[];
}) {
  const jumps = sections.filter((section) => section.key);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-shortcut-sheet="" className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Every key that works without the mouse. On Windows and Linux, Ctrl takes the place of ⌘.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {jumps.length ? (
            <section className="space-y-1.5 sm:col-span-2">
              <h3 className="eyebrow text-muted-foreground">Go to a page (G, then the key)</h3>
              <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {jumps.map((section) => (
                  <Row key={section.id} item={{ keys: ['G', section.key!.toUpperCase()], label: section.label }} />
                ))}
              </ul>
            </section>
          ) : null}
          {GROUPS.map((group) => (
            <section key={group.title} className="space-y-1.5">
              <h3 className="eyebrow text-muted-foreground">{group.title}</h3>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <Row key={`${item.keys.join('+')}-${item.label}`} item={item} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
