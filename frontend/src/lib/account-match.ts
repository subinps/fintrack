export const ACCOUNT_TYPE_ORDER = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;

export type AccountType = (typeof ACCOUNT_TYPE_ORDER)[number];

export const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
  EQUITY: 'Equity',
};

export const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * Type-ahead ranking: an exact name beats a prefix, a prefix beats a word start,
 * a word start beats a substring. A name match beats the kind, but the account
 * kind outranks a hit in the middle of a word: typing "b" lands on Bank and
 * Balances in that order, ahead of "Opening Balance".
 */
export const scoreMatch = (search: string, name: string, typeLabel: string, type: string, subType: string) => {
  const terms = normalize(search).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return 1;

  let score = 0;
  for (const term of terms) {
    const haystack = normalize(name);
    const words = haystack.split(/[\s/&.,-]+/).filter(Boolean);
    const kind = normalize(subType);
    const group = normalize(typeLabel) || normalize(type);
    let termScore = 0;
    if (haystack === term) termScore = 200;
    else if (haystack.startsWith(term)) termScore = 160;
    else if (kind.startsWith(term) || group.startsWith(term)) termScore = 140;
    else if (words.some((word) => word.startsWith(term))) termScore = 130;
    else if (haystack.includes(term)) termScore = 90;
    else if (kind.includes(term)) termScore = 70;
    if (!termScore) return 0;
    score += termScore;
  }
  return score;
};

type Matchable = { name: string; type: string; subType?: string | null };

/**
 * Groups always come out in accounting order (Assets → Liabilities → Income →
 * Expenses → Equity). While a search is active the group holding the closest
 * match moves first, so typing "b" opens on the groups with a real hit.
 */
export function groupAccountsByType<T extends Matchable>(accounts: T[], search: string) {
  const searching = search.trim().length > 0;
  const groups = ACCOUNT_TYPE_ORDER.map((type) => {
    const scored = accounts
      .filter((account) => account.type === type)
      .map((account) => ({
        account,
        score: scoreMatch(search.trim(), account.name, ACCOUNT_TYPE_LABEL[type] ?? '', account.type, account.subType ?? ''),
      }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score);
    return {
      type,
      label: ACCOUNT_TYPE_LABEL[type] ?? type,
      accounts: scored.map((entry) => entry.account),
      top: scored[0]?.score ?? 0,
    };
  }).filter((group) => group.accounts.length);

  if (searching) groups.sort((left, right) => right.top - left.top);
  return groups;
}
