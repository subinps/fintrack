import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { canonicalSubType, CATEGORY_TYPES, isSystemCategory, subTypeLabel, systemFeature } from '../../lib/categories';
import { investmentAnalytics, unitsFromLegs } from '../../services/investments';
import { decimalProductToPaise } from '../../lib/money';
import { postTransaction, LedgerError } from '../../services/ledger';
import { ACCOUNT_TYPES, accountBalance, createAccount, transferBetweenAccounts, updateAccount, type AccountType } from '../../services/accounts';
import { assertAccountWritable, assertMoneyOutAllowed, isDraftToken, postingStatus, accountFromRef, accountRef, defaultCashAccount, getUserTimeZone, idempotencyKeyInput, isoDay, moneyInput, parseDate, rupees, rupeesToPaise, type ToolContext } from '../lib';
import { openingBalanceAccount } from '../../lib/opening-balance';

const accountType = z.enum(ACCOUNT_TYPES).describe('ASSET, LIABILITY, INCOME, EXPENSE or EQUITY');

const accountShape = (account: any) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    subType: account.subType,
    subTypeLabel: subTypeLabel(account.subType),
    interestRate: account.interestRate,
    dueDate: account.dueDate,
    symbol: account.symbol,
    units: account.units,
    lastMarketPrice: account.lastMarketPrice?.toString?.() ?? account.lastMarketPrice ?? null,
});

export function registerAccountTools({ userId, token, read, write }: ToolContext) {
    read(
        'list_categories',
        'Every category with its key, type and the feature that owns it (locked categories cannot be renamed).',
        { type: z.enum(CATEGORY_TYPES).optional().describe('Only categories of this type') },
        async (input: any) => {
            const rows = await prisma.category.findMany({
                where: { userId, ...(input.type ? { type: input.type } : {}) },
                orderBy: [{ type: 'asc' }, { name: 'asc' }],
            });
            return rows.map((row) => ({
                id: row.id,
                name: row.name,
                key: row.key,
                type: row.type,
                locked: row.isSystem,
                feature: systemFeature(row.type, row.key),
            }));
        }
    );

    write(
        'create_category',
        'Create a category (sub-type) such as "Travel" or "Mutual funds". Duplicates by key are refused.',
        {
            name: z.string().trim().min(1).max(60),
            type: z.enum(CATEGORY_TYPES),
        },
        async (input: any) => {
            const key = canonicalSubType(input.type, input.name);
            if (!key) throw new Error('Name is required');
            const existing = await prisma.category.findUnique({ where: { userId_type_key: { userId, type: input.type, key } } });
            if (existing) {
                throw new LedgerError(409, 'CATEGORY_EXISTS', `A ${input.type} category "${existing.name}" already uses this name`);
            }
            const created = await prisma.$transaction(async (tx) =>
                tx.category.create({
                    data: { userId, type: input.type, key, name: input.name, isSystem: isSystemCategory(input.type, key) },
                })
            );
            return { ...created, _summary: `created category ${created.name}` };
        }
    );

    read(
        'get_account',
        'One account with its balance and terms: rate, due date, credit limit, units and last price.',
        { account: accountRef },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const balance = await accountBalance(userId, account.id);
            return {
                ...accountShape(account),
                balance: rupees(balance),
                balancePaise: balance.toString(),
                loanPrincipal: account.loanPrincipalPaise ? rupees(account.loanPrincipalPaise) : null,
                tenureMonths: account.tenureMonths,
                emi: account.emiPaise ? rupees(account.emiPaise) : null,
                creditLimit: account.creditLimitPaise ? rupees(account.creditLimitPaise) : null,
                statementDay: account.statementDay,
                dueDay: account.dueDay,
            };
        }
    );

    write(
        'create_account',
        'Create an account. Investment accounts take a symbol, units and price; loans and cards take a rate, due day and limit.',
        {
            name: z.string().trim().min(1).max(80),
            type: accountType,
            subtype: z.string().trim().min(1).max(60).optional().describe('Bank, Cash, Credit Card, Mutual Fund, Stock, ...'),
            opening_balance: moneyInput.optional().describe('Opening balance in rupees; posts against Opening Balance equity'),
            interest_rate: z.number().min(0).max(100).optional().describe('Annual rate in percent, for a loan'),
            due_date: isoDay.optional().describe('Loan end date'),
            symbol: z.string().trim().max(20).optional().describe('Ticker for a market-priced holding'),
            units: z.number().min(0).optional().describe('Units held'),
            market_price: z.number().min(0).optional().describe('Last known price per unit'),
        },
        async (input: any) => {
            const openingPaise = input.opening_balance !== undefined ? rupeesToPaise(input.opening_balance) : 0n;
            // A brand-new account cannot be on the allowlist, so a restricted
            // token may not seed it with an opening balance (H3).
            if (openingPaise !== 0n && token.accountAllowList.length > 0) {
                throw new Error('This token is restricted to specific accounts and cannot create an account with an opening balance.');
            }
            const draft = isDraftToken(token);
            try {
                const { account } = await createAccount(userId, {
                    name: input.name,
                    type: input.type as AccountType,
                    subType: input.subtype ?? null,
                    interestRate: input.interest_rate ?? null,
                    dueDate: input.due_date ? parseDate(input.due_date) : null,
                    symbol: input.symbol ?? null,
                    units: input.units ?? null,
                    lastMarketPrice: input.market_price ?? null,
                    // DRAFT tokens never post the opening balance directly (C2):
                    // the account is created empty and the opening entry lands
                    // as a DRAFT for a human to approve.
                    openingPaise: draft ? 0n : openingPaise,
                });
                let openingDraftId: number | null = null;
                if (draft && openingPaise !== 0n) {
                    const equity = await prisma.$transaction((tx) =>
                        openingBalanceAccount(tx, { userId, excludeAccountId: account.id }),
                    );
                    const debit = input.type === 'ASSET' || input.type === 'EXPENSE';
                    const draftTxn = await postTransaction({
                        userId,
                        description: 'Opening Balance',
                        date: new Date(),
                        source: 'MCP',
                        sourceId: String(account.id),
                        status: 'DRAFT',
                        lines: [
                            { accountId: account.id, amount: debit ? openingPaise : -openingPaise, units: input.units ?? null },
                            { accountId: equity.id, amount: debit ? -openingPaise : openingPaise },
                        ],
                    });
                    openingDraftId = draftTxn.id;
                }
                return {
                    ...accountShape(account),
                    ...(openingDraftId ? { openingBalanceDraftId: openingDraftId, note: 'Opening balance saved as a draft for approval.' } : {}),
                    _summary: `created ${input.type.toLowerCase()} account ${account.name}`,
                };
            } catch (error) {
                if ((error as { code?: string }).code === 'P2002') {
                    throw new LedgerError(409, 'ACCOUNT_EXISTS', 'An account with that name and type already exists');
                }
                throw error;
            }
        }
    );

    write(
        'update_account',
        'Rename an account or change its rate, due date, symbol, units or market price.',
        {
            account: accountRef,
            name: z.string().trim().min(1).max(80).optional(),
            subtype: z.string().trim().min(1).max(60).optional(),
            interest_rate: z.number().min(0).max(100).nullable().optional(),
            due_date: isoDay.nullable().optional(),
            symbol: z.string().trim().max(20).nullable().optional(),
            units: z.number().min(0).nullable().optional(),
            market_price: z.number().min(0).nullable().optional(),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const updated = await updateAccount(userId, account.id, {
                name: input.name,
                subType: input.subtype,
                interestRate: input.interest_rate,
                dueDate: input.due_date === undefined ? undefined : input.due_date ? parseDate(input.due_date) : null,
                symbol: input.symbol,
                units: input.units,
                lastMarketPrice: input.market_price,
            });
            return { ...accountShape(updated), _summary: `updated account ${updated.name}` };
        }
    );

    write(
        'transfer_between_accounts',
        'Move money between two accounts as one two-line transaction (savings to card, bank to savings goal).',
        {
            from: accountRef.describe('Account the money leaves'),
            to: accountRef.describe('Account the money arrives in'),
            amount: moneyInput,
            date: isoDay.optional().describe('Defaults to today'),
            description: z.string().trim().max(120).optional(),
            confirm_large_amount: z.boolean().optional().describe('Set true only after the user confirms an amount of ₹10 lakh or more'),
            confirm_overdraft: z.boolean().optional().describe('Set true only after the user confirms posting into a negative balance'),
            idempotency_key: idempotencyKeyInput,
        },
        async (input: any) => {
            const from = await accountFromRef(userId, input.from, undefined, { write: true });
            const to = await accountFromRef(userId, input.to, undefined, { write: true });
            const amountPaise = rupeesToPaise(input.amount);
            assertAccountWritable(token, from.id, from.name);
            if (amountPaise <= 0n) throw new Error('A transfer must be more than zero');
            if (from.id === to.id) throw new Error('Choose two different accounts');
            const description = input.description?.trim() || `Transfer to ${to.name}`;
            const transaction = isDraftToken(token)
                ? await postTransaction({
                      userId,
                      description,
                      date: input.date ?? undefined,
                      timeZone: await getUserTimeZone(userId),
                      source: 'MCP',
                      status: 'DRAFT',
                      confirmLargeAmount: input.confirm_large_amount === true,
                      confirmOverdraft: input.confirm_overdraft === true,
                      idempotencyKey: input.idempotency_key ? `mcp:${input.idempotency_key}` : null,
                      lines: [
                          { accountId: from.id, amount: -amountPaise },
                          { accountId: to.id, amount: amountPaise },
                      ],
                  })
                : await transferBetweenAccounts(userId, {
                      fromAccountId: from.id,
                      toAccountId: to.id,
                      amountPaise,
                      date: input.date ?? undefined,
                      description: input.description,
                      confirmLargeAmount: input.confirm_large_amount === true,
                      confirmOverdraft: input.confirm_overdraft === true,
                  });
            return {
                id: transaction.id,
                date: transaction.date.toISOString().slice(0, 10),
                description: transaction.description,
                status: transaction.status,
                amount: rupees(amountPaise),
                from: from.name,
                to: to.name,
                _summary: `moved ${String(input.amount)} from ${from.name} to ${to.name}`,
            };
        }
    );

    read(
        'investment_portfolio',
        'Holdings with units, cost, market value and XIRR, plus allocation by holding and by asset class and concentration risk.',
        {},
        async () => investmentAnalytics(userId)
    );

    write(
        'record_investment_trade',
        'Buy or sell units of an investment account, funded from (or paid into) a bank or cash account.',
        {
            account: accountRef.describe('The investment account (mutual fund, stock, crypto ...)'),
            units: z.number().positive().describe('Units bought or sold'),
            price: z.number().positive().describe('Price per unit in rupees'),
            side: z.enum(['BUY', 'SELL']).describe('BUY moves money into the holding; SELL takes it out'),
            cash_account: accountRef.optional().describe('Bank or cash account; the first one is used when omitted'),
            date: isoDay.optional().describe('Trade date, defaults to today'),
            confirmLargeAmount: z.boolean().optional().describe('Set true to confirm a trade of ₹10 lakh or more'),
            confirmOverdraft: z.boolean().optional().describe('Set true to confirm posting into a negative cash balance'),
            idempotency_key: idempotencyKeyInput,
        },
        async (input: any) => {
            const holding = await accountFromRef(userId, input.account, 'ASSET', { write: true });
            let cash = input.cash_account !== undefined ? await accountFromRef(userId, input.cash_account, 'ASSET', { write: true }) : await defaultCashAccount(userId);
            if (cash.id === holding.id) {
                const other = await prisma.account.findFirst({
                    where: { userId, type: 'ASSET', id: { not: holding.id } },
                    orderBy: { name: 'asc' },
                });
                if (!other) throw new Error('Create a bank or cash account to move money through');
                cash = other;
            }

            const amount = decimalProductToPaise(String(input.units), String(input.price));
            if (amount <= 0n) throw new Error('Trade value must be more than zero');
            const buy = input.side === 'BUY';
            const unitsDelta = buy ? input.units : -input.units;
            // Money-out leg: cash on a buy, the holding on a sell (H3).
            assertMoneyOutAllowed(token, [
                { accountId: holding.id, amount: buy ? amount : -amount, name: holding.name },
                { accountId: cash.id, amount: buy ? -amount : amount, name: cash.name },
            ]);
            if (!buy) {
                const heldLegs = await prisma.transactionSplit.findMany({
                    where: { accountId: holding.id, transaction: { status: 'COMPLETED', deletedAt: null } },
                    select: { units: true },
                });
                const held = unitsFromLegs(heldLegs.map((l: { units: unknown }) => ({ units: l.units })), holding.units);
                if (input.units > held + 1e-9) throw new Error(`Cannot sell ${input.units} units; only ${held} held`);
            }
            const transaction = await postTransaction({
                userId,
                description: `${buy ? 'Buy' : 'Sell'} ${holding.name}`,
                date: input.date ?? undefined,
                timeZone: await getUserTimeZone(userId),
                source: 'INVESTMENT',
                status: postingStatus(token),
                confirmLargeAmount: input.confirmLargeAmount === true,
                confirmOverdraft: input.confirmOverdraft === true,
                idempotencyKey: input.idempotency_key ? `mcp:${input.idempotency_key}` : null,
                lines: [
                    { accountId: holding.id, amount: buy ? amount : -amount, units: unitsDelta },
                    { accountId: cash.id, amount: buy ? -amount : amount },
                ],
            });
            const legs = await prisma.transactionSplit.findMany({
                where: { accountId: holding.id, transaction: { status: 'COMPLETED', deletedAt: null } },
                select: { units: true },
            });
            // H8: leg-derived units via the shared helper (opening leg carries opening units).
            const unitsAfter = unitsFromLegs(legs.map((leg: { units: unknown }) => ({ units: leg.units })), holding.units);
            return {
                id: transaction.id,
                date: transaction.date.toISOString().slice(0, 10),
                status: transaction.status,
                holding: holding.name,
                side: input.side,
                units: input.units,
                price: input.price,
                value: rupees(amount),
                cashAccount: cash.name,
                unitsAfter,
                _summary: `${input.side.toLowerCase()} ${input.units} units of ${holding.name}`,
            };
        }
    );

    write(
        'set_investment_price',
        'Set the last known price of a holding so its market value and gain update.',
        { account: accountRef, price: z.number().positive().describe('Price per unit in rupees') },
        async (input: any) => {
            const holding = await accountFromRef(userId, input.account, 'ASSET', { write: true });
            const updated = await prisma.account.update({
                where: { id: holding.id },
                data: { lastMarketPrice: input.price, lastMarketUpdate: new Date() },
            });
            return { ...accountShape(updated), _summary: `price for ${holding.name} set to ${input.price}` };
        }
    );

    write(
        'archive_account',
        'Soft-delete/archive an account so it is hidden from active lists without losing ledger history.',
        { account: accountRef },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, undefined, { write: true });
            await prisma.account.update({ where: { id: account.id }, data: { deletedAt: new Date() } });
            return { archived: account.name, id: account.id, _summary: `archived account ${account.name}` };
        }
    );

    write(
        'restore_account',
        'Restore a previously archived account by id or name.',
        { id: z.number().int().positive() },
        async (input: any) => {
            const account = await prisma.account.findFirst({ where: { id: input.id, userId } });
            if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
            const updated = await prisma.account.update({ where: { id: account.id }, data: { deletedAt: null } });
            return { ...accountShape(updated), _summary: `restored account ${updated.name}` };
        }
    );

    read(
        'get_account_ledger',
        'Paginated transaction ledger lines for one account with running balance.',
        {
            account: accountRef,
            from: isoDay.optional(),
            to: isoDay.optional(),
            limit: z.number().int().min(1).max(200).optional(),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const from = input.from ? new Date(`${input.from}T00:00:00.000Z`) : undefined;
            const to = input.to ? new Date(`${input.to}T23:59:59.999Z`) : undefined;
            const rows = await prisma.transactionSplit.findMany({
                where: {
                    accountId: account.id,
                    transaction: {
                        userId,
                        status: 'COMPLETED',
                        deletedAt: null,
                        ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
                    },
                },
                orderBy: [{ transaction: { date: 'desc' } }, { id: 'desc' }],
                take: input.limit ?? 50,
                include: { transaction: { select: { id: true, date: true, description: true, source: true, tags: true } } },
            });
            return {
                account: account.name,
                rows: rows.map((r) => ({
                    splitId: r.id,
                    transactionId: r.transaction.id,
                    date: r.transaction.date.toISOString().slice(0, 10),
                    description: r.transaction.description,
                    amount: rupees(r.amount),
                    amountPaise: r.amount.toString(),
                    units: r.units,
                    reconciledAt: r.reconciledAt,
                    source: r.transaction.source,
                    tags: r.transaction.tags,
                })),
            };
        }
    );

    write(
        'update_category',
        'Rename a user-created category (locked system categories cannot be renamed).',
        {
            id: z.number().int().positive(),
            name: z.string().trim().min(1).max(60),
        },
        async (input: any) => {
            const existing = await prisma.category.findFirst({ where: { id: input.id, userId } });
            if (!existing) throw new Error('Category not found');
            if (existing.isSystem) throw new Error('This system category cannot be renamed');
            const newKey =
                canonicalSubType(existing.type, input.name) ??
                (String(input.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom');
            const conflict = await prisma.category.findFirst({
                where: { userId, type: existing.type, key: newKey, id: { not: existing.id } },
            });
            if (conflict) throw new LedgerError(409, 'CATEGORY_EXISTS', `Category "${conflict.name}" already uses that name`);
            const updated = await prisma.category.update({
                where: { id: existing.id },
                data: { name: input.name, key: newKey },
            });
            return { ...updated, _summary: `renamed category to ${updated.name}` };
        }
    );

    write(
        'delete_category',
        'Delete a non-system category by id.',
        { id: z.number().int().positive() },
        async (input: any) => {
            const existing = await prisma.category.findFirst({ where: { id: input.id, userId } });
            if (!existing) throw new Error('Category not found');
            if (existing.isSystem) throw new Error('This system category cannot be deleted');
            await prisma.category.delete({ where: { id: existing.id } });
            return { deleted: existing.name, _summary: `deleted category ${existing.name}` };
        }
    );
}
