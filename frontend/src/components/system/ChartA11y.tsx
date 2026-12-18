import { useId, useState, type ReactNode } from 'react';
import { Table2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Chart accessibility (improvement 16): every chart gets a spoken summary
 * and an optional data table with the same numbers, so the information
 * never lives only in pixels and tooltips.
 */
export function ChartA11y({
  summary,
  columns,
  rows,
  caption,
  children,
  className,
}: {
  /** One or two sentences a screen reader announces for the chart. */
  summary: string;
  columns: string[];
  rows: (string | number)[][];
  caption: string;
  children: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();

  return (
    <div className={className}>
      <div role="img" aria-label={summary}>
        {children}
      </div>
      <p className="sr-only">{summary}</p>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((value) => !value)}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Table2 className="h-3 w-3" aria-hidden="true" />
          {showTable ? 'Hide data table' : 'Data table'}
        </button>
      </div>
      {showTable ? (
        <div id={tableId} className="mt-2 overflow-x-auto rounded-panel border border-border">
          <table className="w-full min-w-[420px] border-collapse text-left text-[12px]">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr className="border-b border-border bg-surface">
                {columns.map((column, index) => (
                  <th key={column} scope="col" className={cn('px-3 py-2 font-medium text-muted-foreground', index > 0 && 'text-right')}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-border/60 last:border-0">
                  {row.map((cell, cellIndex) =>
                    cellIndex === 0 ? (
                      <th key={cellIndex} scope="row" className="px-3 py-1.5 font-medium text-foreground">
                        {cell}
                      </th>
                    ) : (
                      <td key={cellIndex} className="tabular px-3 py-1.5 text-right font-mono text-foreground">
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
