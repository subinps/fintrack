import type { Prisma } from '@prisma/client';
import { canonicalSubType } from './categories';

type Client = Prisma.TransactionClient;

/** The equity account every opening balance posts against. */
export const OPENING_BALANCE_ACCOUNT = 'Opening Balance Equity';
export const OPENING_BALANCE_KEY = 'opening-balance';

/** Names older builds gave that one account; each of them resolves to it. */
const LEGACY_NAMES = ['opening balance equity', 'opening balances', 'opening balance'];

const isOpeningBalance = (account: { name: string; subType: string | null }): boolean =>
    canonicalSubType('EQUITY', account.subType) === OPENING_BALANCE_KEY ||
    LEGACY_NAMES.includes(account.name.trim().toLowerCase());

/**
 * The one equity account opening balances post to.
 *
 * Older builds found it by exact name — "Opening Balance Equity" on the server,
 * "Opening Balances" in the phone's local ledger — so a rename or a second client
 * quietly created another one and split equity across both. Match the canonical
 * `opening-balance` key instead, keep the row that already holds the postings, and
 * create the account only when none exists.
 */
export async function openingBalanceAccount(client: Client, args: { userId: string; excludeAccountId?: number }) {
    const candidates = (
        await client.account.findMany({
            where: { userId: args.userId, type: 'EQUITY' },
            orderBy: { id: 'asc' },
            include: { _count: { select: { splits: true } } },
        })
    ).filter((account) => account.id !== args.excludeAccountId && isOpeningBalance(account));

    if (candidates.length === 0) {
        return client.account.create({
            data: {
                name: OPENING_BALANCE_ACCOUNT,
                type: 'EQUITY',
                subType: OPENING_BALANCE_KEY,
                userId: args.userId,
            },
        });
    }

    // The row the postings are already on is the row the balance belongs on.
    const [primary] = candidates.sort((a, b) => b._count.splits - a._count.splits || a.id - b.id);
    if (canonicalSubType('EQUITY', primary.subType) !== OPENING_BALANCE_KEY) {
        return client.account.update({ where: { id: primary.id }, data: { subType: OPENING_BALANCE_KEY } });
    }
    return primary;
}
