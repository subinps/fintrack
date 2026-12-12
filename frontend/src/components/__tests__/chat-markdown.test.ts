import { describe, expect, it } from 'vitest';
import { parseMarkdownBlocks } from '../ChatMarkdown';

describe('ChatMarkdown parser', () => {
  it('parses markdown tables with empty leading header cells, horizontal rules, and headings cleanly', () => {
    const sample = [
      '### Net Worth Breakdown (as of 12 Dec 2026)',
      '| | Amount |',
      '|---|---|',
      '| **Total Assets** | ₹2,60,34,344.94 |',
      '| **Total Liabilities** | ₹25,07,621.00 |',
      '| **Net Worth** | ₹2,35,26,723.94 |',
      '---',
      '#### Major Assets',
      '| Account | Type | Balance |',
      '|---|---|---|',
      '| Nifty 50 Index | ETF | ₹2,43,66,492.73 |',
    ].join('\n');

    const blocks = parseMarkdownBlocks(sample);
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'table', 'hr', 'heading', 'table']);

    const netWorthTable = blocks[1];
    expect(netWorthTable.kind).toBe('table');
    if (netWorthTable.kind === 'table') {
      expect(netWorthTable.headers).toEqual(['', 'Amount']);
      expect(netWorthTable.rows).toHaveLength(3);
      expect(netWorthTable.rows[2]).toEqual(['**Net Worth**', '₹2,35,26,723.94']);
    }

    const majorHeading = blocks[3];
    expect(majorHeading).toEqual({ kind: 'heading', level: 4, text: 'Major Assets' });
  });
});
