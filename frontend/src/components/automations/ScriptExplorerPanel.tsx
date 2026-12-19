import { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Database, Search, Sparkles, Terminal, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  FINSCRIPT_FUNCTIONS,
  GLOBAL_MODULES,
  RECORD_SCHEMAS,
  extractElementType,
  type FinScriptRuntimeContext,
} from './FinScriptLanguage';

interface ScriptExplorerPanelProps {
  context: FinScriptRuntimeContext;
  onInsert: (code: string) => void;
}

const DERIVED_MODULES = [
  { name: 'netWorth()', type: 'NetWorth', schemaKey: 'NetWorth', insert: 'netWorth().netWorthPaise' },
  { name: 'spending(30)', type: 'list<SpendingRow>', schemaKey: 'SpendingRow', insert: 'for row in spending(30)\n  log(row.name + ": " + formatINR(row.amountPaise))\nend' },
  { name: 'forecast(30)', type: 'list<ForecastRow>', schemaKey: 'ForecastRow', insert: 'for d in forecast(30)\n  log(d.date + ": " + formatINR(d.balancePaise))\nend' },
];

export function ScriptExplorerPanel({ context, onInsert }: ScriptExplorerPanelProps) {
  const [section, setSection] = useState<'modules' | 'ledger' | 'functions'>('modules');
  const [search, setSearch] = useState('');
  const [expandedModule, setExpandedModule] = useState<string>('accounts');

  const needle = search.trim().toLowerCase();

  const filteredModules = useMemo(() => {
    const base = GLOBAL_MODULES.filter((m) => m.name !== 'vars' && m.name !== 'secrets').map((m) => ({
      name: m.name,
      type: m.type,
      description: m.description,
      schemaKey: extractElementType(m.type) ?? (m.name === 'event' ? 'Event' : ''),
      isList: m.type.startsWith('list<'),
    }));

    const derived = DERIVED_MODULES.map((d) => ({
      name: d.name,
      type: d.type,
      description: `Derived ${d.schemaKey} data from snapshot`,
      schemaKey: d.schemaKey,
      isList: d.type.startsWith('list<'),
    }));

    const all = [...base, ...derived];
    if (!needle) return all;
    return all.filter((m) => {
      const fields = RECORD_SCHEMAS[m.schemaKey] ?? [];
      return (
        m.name.toLowerCase().includes(needle) ||
        m.description.toLowerCase().includes(needle) ||
        fields.some((f) => f.name.toLowerCase().includes(needle))
      );
    });
  }, [needle]);

  const filteredFunctions = useMemo(() => {
    if (!needle) return FINSCRIPT_FUNCTIONS;
    return FINSCRIPT_FUNCTIONS.filter(
      (f) =>
        f.name.toLowerCase().includes(needle) ||
        f.signature.toLowerCase().includes(needle) ||
        f.description.toLowerCase().includes(needle) ||
        f.category.toLowerCase().includes(needle)
    );
  }, [needle]);

  const filteredAccounts = useMemo(() => {
    const list = context.accountNames ?? [];
    if (!needle) return list;
    return list.filter((name) => name.toLowerCase().includes(needle));
  }, [context.accountNames, needle]);

  const filteredBudgets = useMemo(() => {
    const list = context.budgetNames ?? [];
    if (!needle) return list;
    return list.filter((name) => name.toLowerCase().includes(needle));
  }, [context.budgetNames, needle]);

  const filteredGoals = useMemo(() => {
    const list = context.goalNames ?? [];
    if (!needle) return list;
    return list.filter((name) => name.toLowerCase().includes(needle));
  }, [context.goalNames, needle]);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/30 p-1">
        {[
          { id: 'modules' as const, label: 'Data', icon: Database },
          { id: 'ledger' as const, label: 'My Ledger', icon: Wallet },
          { id: 'functions' as const, label: 'Functions', icon: BookOpen },
        ].map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={cn(
                'flex min-h-[32px] items-center justify-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors',
                active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <label className="relative block">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            section === 'modules'
              ? 'Search modules & attributes…'
              : section === 'ledger'
                ? 'Search accounts, budgets, goals…'
                : 'Search functions & actions…'
          }
          className="h-9 w-full rounded-control border border-border bg-background/60 pl-8 pr-2.5 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
        />
      </label>

      {section === 'modules' ? (
        <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-0.5">
          {filteredModules.map((mod) => {
            const fields = RECORD_SCHEMAS[mod.schemaKey] ?? [];
            const isOpen = expandedModule === mod.name || Boolean(needle);
            const itemVar = mod.name.startsWith('accounts')
              ? 'a'
              : mod.name.startsWith('budgets')
                ? 'b'
                : mod.name.startsWith('transactions')
                  ? 't'
                  : mod.name.startsWith('cards')
                    ? 'c'
                    : 'item';
            return (
              <div key={mod.name} className="overflow-hidden rounded-control border border-border bg-background/40">
                <button
                  type="button"
                  onClick={() => setExpandedModule((cur) => (cur === mod.name ? '' : mod.name))}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/30"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-[12px] font-medium text-foreground">{mod.name}</code>
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[9.5px] text-primary-strong">
                        {mod.type}
                      </span>
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                </button>
                {isOpen ? (
                  <div className="space-y-2 border-t border-border/60 px-3 py-2">
                    <p className="text-[11px] leading-relaxed text-muted-foreground">{mod.description}</p>
                    {mod.isList && !mod.name.includes('(') ? (
                      <button
                        type="button"
                        onClick={() =>
                          onInsert(
                            `for ${itemVar} in ${mod.name}\n  log(${itemVar}.${fields[0]?.name ?? 'name'})\nend\n`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-1 font-mono text-[10.5px] text-primary-strong transition-colors hover:bg-primary/15"
                      >
                        <Sparkles className="h-3 w-3" /> Insert for-loop
                      </button>
                    ) : null}
                    {fields.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {fields.map((field) => (
                          <button
                            key={field.name}
                            type="button"
                            title={`${field.name} (${field.type}) - ${field.description}`}
                            onClick={() =>
                              onInsert(
                                mod.name === 'event'
                                  ? `event.${field.name}`
                                  : mod.name === 'netWorth()'
                                    ? `netWorth().${field.name}`
                                    : mod.isList
                                      ? `${itemVar}.${field.name}`
                                      : `${mod.name}.${field.name}`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                          >
                            <span>.{field.name}</span>
                            <span className="text-[9px] text-muted-foreground">{field.type}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : section === 'ledger' ? (
        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-0.5">
          <div>
            <p className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
              <span>Accounts ({filteredAccounts.length})</span>
              <span>Click to insert</span>
            </p>
            {filteredAccounts.length === 0 ? (
              <p className="text-[11.5px] text-muted-foreground">No matching accounts loaded.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {filteredAccounts.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onInsert(`balance("${name}")`)}
                    title={`Insert balance("${name}")`}
                    className="rounded-control border border-border bg-background/60 px-2 py-1 text-left font-mono text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredBudgets.length > 0 ? (
            <div>
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                Budgets ({filteredBudgets.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {filteredBudgets.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onInsert(`budget("${name}").percentUsed`)}
                    title={`Insert budget("${name}").percentUsed`}
                    className="rounded-control border border-border bg-background/60 px-2 py-1 text-left font-mono text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {filteredGoals.length > 0 ? (
            <div>
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                Goals ({filteredGoals.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {filteredGoals.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onInsert(`goal("${name}")`)}
                    title={`Insert goal("${name}")`}
                    className="rounded-control border border-border bg-background/60 px-2 py-1 text-left font-mono text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {context.variableNames && context.variableNames.length > 0 ? (
            <div>
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                Script Variables
              </p>
              <div className="flex flex-wrap gap-1.5">
                {context.variableNames.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onInsert(`vars.${v}`)}
                    className="rounded-control border border-primary/30 bg-primary/10 px-2 py-1 font-mono text-[11px] text-primary-strong transition-colors hover:bg-primary/15"
                  >
                    vars.{v}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-0.5">
          {filteredFunctions.map((fn) => (
            <button
              key={fn.name}
              type="button"
              onClick={() => onInsert(`${fn.name}()`)}
              className="w-full rounded-control border border-border bg-background/40 px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-[11.5px] font-medium text-foreground">{fn.signature}</code>
                <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                  <Terminal className="h-2.5 w-2.5" /> {fn.category}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{fn.description}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
