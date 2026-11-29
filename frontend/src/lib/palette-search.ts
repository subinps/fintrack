export type SearchableItem = {
  label: string;
  hint?: string;
  keywords?: string;
};

export type FilterOptions = {
  /** Match on the description too. Pages say what they contain, so they leave it off. */
  includeHint?: boolean;
  limit?: number;
};

/** Prefix hits rank above label hits, which rank above description hits. */
export function scoreItem(item: SearchableItem, needle: string, includeHint = true) {
  if (!needle) return 1;
  const label = item.label.toLowerCase();
  const searchable = `${label} ${item.keywords ?? ''} ${includeHint ? (item.hint ?? '') : ''}`.toLowerCase();
  if (label.startsWith(needle)) return 3;
  if (label.includes(needle)) return 2;
  if (searchable.includes(needle)) return 1;
  return 0;
}

/** Keeps matching items, best first, capped so one group cannot flood the list. */
export function filterItems<T extends SearchableItem>(items: T[], needle: string, options: FilterOptions = {}) {
  const { includeHint = true, limit = 6 } = options;
  return items
    .map((item) => ({ item, score: scoreItem(item, needle, includeHint) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Arrow-key movement in the palette: wraps at both ends, stays at 0 when empty. */
export function stepIndex(current: number, length: number, delta: number) {
  if (length <= 0) return 0;
  return (Math.min(Math.max(current, 0), length - 1) + delta + length) % length;
}
