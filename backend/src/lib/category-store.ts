import type { Prisma } from '@prisma/client';
import { canonicalSubType, findCategoryDef, INTERNAL_SUBTYPES, isSystemCategory } from './categories';

type Client = Prisma.TransactionClient;

/**
 * Store a sub type written by any client (investment form, debt form, import, API)
 * as its canonical key and make sure the matching category row exists exactly once.
 *
 * Clients disagree on spelling ("mutual-fund", "Mutual Fund", "mutual funds"); the
 * key is what features filter on, so writing it here is the one place that keeps
 * investments, credit cards and the rest from splitting into duplicate categories.
 */
export async function recordSubType(
    client: Client,
    args: { userId: string; type: string; subType: string | null | undefined; label?: string | null },
): Promise<string | null> {
    const { userId, type } = args;
    const key = canonicalSubType(type, args.subType);
    if (!key) return null;
    // Ledger-internal markers ("category" on quick-add accounts) are not user categories.
    if (INTERNAL_SUBTYPES.has(key)) return key;

    const def = findCategoryDef(type, args.subType) ?? findCategoryDef(type, args.label);
    const name = def?.name ?? (args.label ?? args.subType ?? '').trim();
    if (!name) return key;
    const isSystem = isSystemCategory(type, key);

    await client.category.upsert({
        where: { userId_type_key: { userId, type, key } },
        // A system label is fixed by the catalog, so a stale spelling is repaired here.
        update: isSystem ? { name: def?.name ?? name } : {},
        create: { userId, type, key, name, isSystem },
    });

    return key;
}
