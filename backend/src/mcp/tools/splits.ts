import { z } from 'zod';
import { addExpense, addSettlement, createGroup, groupDetail, listGroups, personBalances, splitEqually } from '../../services/splits';
import { formatPaise } from '../../lib/money';
import { assertAccountWritable, isDraftToken, accountFromRef, accountRef, defaultCashAccount, getUserTimeZone, isoDay, moneyInput, rupeesToPaise, type ToolContext } from '../lib';
import { resolveUserTransactionDate } from '../../lib/dates';

const groupRef = z.union([z.string().trim().min(1), z.number().int().positive()]).describe('Group id or name');

async function resolveGroup(userId: string, ref: string | number) {
    const groups = await listGroups(userId);
    const query = String(ref).trim().toLowerCase();
    const exact = groups.find((group) => group.id === String(ref)) ?? groups.find((group) => group.name.toLowerCase() === query);
    if (exact) return exact;
    const matches = groups.filter((group) => group.name.toLowerCase().includes(query));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) throw new Error(`"${String(ref)}" matches several groups: ${matches.map((group) => group.name).join(', ')}`);
    throw new Error(`No shared group matches "${String(ref)}". List them with list_shared_groups.`);
}

function sharesFor(
    detail: { members: { id: string; name: string }[] },
    entries: { member: string; amount: any }[] | undefined,
    amount: bigint
) {
    if (!entries?.length) return undefined;
    const rows = entries.map((entry) => ({ memberId: memberByName(detail, entry.member).id, amountPaise: rupeesToPaise(entry.amount) }));
    const total = rows.reduce((sum, row) => sum + row.amountPaise, 0n);
    if (total !== amount) throw new Error(`Shares add up to ${formatPaise(total)}, not ${formatPaise(amount)}`);
    return rows;
}

function memberByName(detail: { members: { id: string; name: string }[] }, name: string) {
    const query = name.trim().toLowerCase();
    const member = detail.members.find((entry) => entry.name.toLowerCase() === query) ?? detail.members.find((entry) => entry.name.toLowerCase().includes(query));
    if (!member) throw new Error(`"${name}" is not in this group. Members: ${detail.members.map((entry) => entry.name).join(', ')}`);
    return member;
}

export function registerSplitTools({ userId, token, read, write }: ToolContext) {
    read('list_shared_groups', 'Shared expense groups with your net position in each.', {}, async () => {
        const groups = await listGroups(userId);
        return groups.map((group) => ({
            id: group.id,
            name: group.name,
            emoji: group.emoji,
            postingMode: group.postingMode,
            memberCount: group.memberCount,
            expenseCount: group.expenseCount,
            total: formatPaise(BigInt(group.totalPaise)),
            myNet: formatPaise(BigInt(group.myNetPaise)),
            updatedAt: group.updatedAt,
        }));
    });

    read(
        'get_shared_group',
        'One shared group: member balances, who should pay whom, and recent expenses.',
        { group: groupRef },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            return {
                id: detail.id,
                name: detail.name,
                emoji: detail.emoji,
                postingMode: detail.postingMode,
                total: formatPaise(BigInt(detail.totalPaise)),
                members: detail.members.map((member) => ({
                    id: member.id,
                    name: member.name,
                    status: member.status,
                    paid: formatPaise(BigInt(member.paidPaise)),
                    owed: formatPaise(BigInt(member.owedPaise)),
                    settled: formatPaise(BigInt(member.settledPaise)),
                    net: formatPaise(BigInt(member.netPaise)),
                })),
                settlePlan: detail.transfers.map((transfer) => ({
                    from: transfer.fromName,
                    to: transfer.toName,
                    amount: formatPaise(BigInt(transfer.amountPaise)),
                })),
                recentExpenses: detail.expenses.slice(0, 10).map((expense) => ({
                    id: expense.id,
                    date: expense.date,
                    description: expense.description,
                    amount: formatPaise(BigInt(expense.amountPaise)),
                    paidBy: expense.paidByName,
                    status: expense.status,
                })),
            };
        }
    );

    read(
        'list_split_people',
        'Each person you share expenses with, what they owe you (receivable) or you owe them (payable).',
        {},
        async () => {
            const people = await personBalances(userId);
            return people.map((person) => ({
                memberId: person.memberId,
                name: person.name,
                email: person.email,
                group: person.groupName,
                balance: formatPaise(BigInt(person.balancePaise)),
                nature: person.nature,
                transactionCount: person.transactionCount,
            }));
        }
    );

    write(
        'create_shared_group',
        'Create a shared expense group with the people in it (each becomes a member you can split with).',
        {
            name: z.string().trim().min(1).max(60),
            emoji: z.string().trim().max(4).optional(),
            members: z.array(z.string().trim().min(1).max(60)).max(30).optional().describe('Names of the people you share with'),
            posting: z.enum(['DRAFT', 'AUTO', 'APPROVE']).optional().describe('DRAFT books nothing until you post, AUTO posts at once'),
        },
        async (input: any) => {
            const group = await createGroup(userId, {
                name: input.name,
                emoji: input.emoji ?? null,
                postingMode: input.posting,
                members: (input.members ?? []).map((name: string) => ({ name, createAccount: true })),
            });
            return { id: group.id, name: group.name, _summary: `created group ${group.name}` };
        }
    );

    write(
        'add_shared_expense',
        'Record a shared expense in a group, paid by one member and split between people (equally unless shares are given).',
        {
            group: groupRef,
            description: z.string().trim().min(1).max(120),
            amount: moneyInput,
            paid_by: z.string().trim().min(1).describe('Member who paid'),
            split_with: z.array(z.string().trim().min(1)).optional().describe('Members sharing the cost; everyone active when omitted'),
            shares: z.array(z.object({ member: z.string().trim().min(1), amount: moneyInput })).optional().describe('Exact share per person, in rupees'),
            account: accountRef.optional().describe('Account the bill was paid from'),
            date: isoDay.optional(),
            category: z.string().trim().max(60).optional().describe('Expense category label'),
            confirm_large_amount: z.boolean().optional().describe('Set true only after the user confirms an amount of ₹10 lakh or more'),
            confirm_overdraft: z.boolean().optional().describe('Set true only after the user confirms an entry that drives a cash/wallet account negative'),
            idempotency_key: z.string().trim().min(1).max(120).optional().describe('Retry-safe key: the same key returns the same expense instead of duplicating it'),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            const payer = memberByName(detail, input.paid_by);
            const amount = rupeesToPaise(input.amount);
            const shares = sharesFor(detail, input.shares, amount);

            const memberIds = input.split_with?.length
                ? input.split_with.map((name: string) => memberByName(detail, name).id)
                : undefined;

            // AUTO groups post into every member's ledger at once: a draft-only
            // token may not add expenses there (C2).
            if (isDraftToken(token) && detail.postingMode === 'AUTO') {
                throw new Error('This token is draft-only: this group posts expenses automatically. Use a DRAFT or APPROVE group, or a DIRECT token.');
            }
            const payingAccount =
                input.account !== undefined ? await accountFromRef(userId, input.account, 'ASSET') : await defaultCashAccount(userId);
            assertAccountWritable(token, payingAccount.id, payingAccount.name);
            const userTz = await getUserTimeZone(userId);
            const expense = await addExpense(userId, summary.id, {
                description: input.description,
                amountPaise: amount,
                date: resolveUserTransactionDate(input.date, userTz),
                category: input.category ?? null,
                paidById: payer.id,
                memberIds,
                shares,
                accountId: payingAccount.id,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
                clientRequestId: input.idempotency_key ?? null,
            });

            const perHead = shares
                ? shares.map((share) => `${detail.members.find((member) => member.id === share.memberId)?.name}: ${formatPaise(share.amountPaise)}`).join(', ')
                : splitEqually(amount, (memberIds?.length ?? detail.members.filter((member) => member.status === 'ACTIVE').length))
                    .map((part, index) => `${detail.members.filter((member) => member.status === 'ACTIVE')[index]?.name ?? `member ${index + 1}`}: ${formatPaise(part)}`)
                    .join(', ');

            return {
                id: expense.id,
                group: summary.name,
                description: expense.description,
                amount: formatPaise(amount),
                paidBy: payer.name,
                split: perHead,
                status: expense.status,
                ...(expense.autoPostFailures?.length ? { autoPostFailures: expense.autoPostFailures } : {}),
                _summary: `added ${formatPaise(amount)} to ${summary.name}`,
            };
        }
    );

    write(
        'record_split_settlement',
        'Mark money paid between two members of a group, so their balances clear.',
        {
            group: groupRef,
            from: z.string().trim().min(1).describe('Who paid'),
            to: z.string().trim().min(1).describe('Who received it'),
            amount: moneyInput,
            note: z.string().trim().max(200).optional(),
            confirm_large_amount: z.boolean().optional().describe('Set true only after the user confirms an amount of ₹10 lakh or more'),
            confirm_overdraft: z.boolean().optional().describe('Set true only after the user confirms an entry that drives a cash/wallet account negative'),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            const from = memberByName(detail, input.from);
            const to = memberByName(detail, input.to);
            const settlement = await addSettlement(userId, summary.id, {
                fromId: from.id,
                toId: to.id,
                amountPaise: rupeesToPaise(input.amount),
                note: input.note ?? null,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            const recorded = settlement.settlements[0];
            return {
                id: recorded?.id ?? null,
                group: summary.name,
                from: from.name,
                to: to.name,
                amount: recorded ? formatPaise(BigInt(recorded.amountPaise)) : String(input.amount),
                _summary: `${from.name} settled ${String(input.amount)} with ${to.name}`,
            };
        }
    );
}
