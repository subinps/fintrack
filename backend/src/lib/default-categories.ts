/** Canonical category names offered for each account type. Seeded per user so the
 *  manage-categories dialog lists a complete starting set, not just used ones.
 *  Derived from the catalog in `categories.ts` so names and keys cannot drift. */
import { CATEGORY_TYPES as CATEGORY_TYPE_LIST, defaultCategoryRows } from './categories';

export const CATEGORY_TYPES: string[] = [...CATEGORY_TYPE_LIST];

export const DEFAULT_CATEGORIES: Record<string, string[]> = Object.fromEntries(
    CATEGORY_TYPE_LIST.map((type) => [
        type,
        defaultCategoryRows()
            .filter((row) => row.type === type)
            .map((row) => row.name),
    ]),
);
