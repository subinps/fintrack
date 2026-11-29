import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: 'Anywhere',
    items: [
      { keys: ['N'], label: 'New transaction' },
      { keys: ['⌘', 'K'], label: 'Search the workspace' },
      { keys: ['/'], label: 'Search the workspace' },
      { keys: ['G', 'letter'], label: 'Jump to a page' },
      { keys: ['?'], label: 'This shortcut list' },
      { keys: ['Esc'], label: 'Close what is open' },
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
    title: 'Go to (G, then the key)',
    items: [
      { keys: ['G', 'O'], label: 'Overview' },
      { keys: ['G', 'T'], label: 'Transactions' },
      { keys: ['G', 'A'], label: 'Accounts' },
      { keys: ['G', 'R'], label: 'Reports' },
      { keys: ['G', 'P'], label: 'Profile' },
      { keys: ['G', 'E'], label: 'Income & expenses' },
    ],
  },
  {
    title: 'In an entry',
    items: [
      { keys: ['J'], label: 'Next entry' },
      { keys: ['K'], label: 'Previous entry' },
      { keys: ['E'], label: 'Edit the open entry' },
    ],
  },
];

const Key = ({ children }: { children: string }) => (
  <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground">
    {children}
  </kbd>
);

export function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything you can do without reaching for the mouse.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <section key={group.title} className="space-y-1.5">
              <h3 className="eyebrow text-muted-foreground">{group.title}</h3>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li key={`${item.keys.join('+')}-${item.label}`} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="flex shrink-0 gap-1">
                      {item.keys.map((key) => (
                        <Key key={key}>{key}</Key>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
