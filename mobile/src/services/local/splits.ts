import { Db, money, mutate, nextKey, paise, load } from './store';
import { ApiError, postLines } from './ledger';

function selfMember(data: Db, groupId: string) {
    return data.splitMembers.find((member) => member.groupId === groupId && member.isSelf);
}

function membersOf(data: Db, groupId: string) {
    return data.splitMembers.filter((member) => member.groupId === groupId);
}

function expensesOf(data: Db, groupId: string) {
    return data.splitExpenses.filter((expense) => expense.groupId === groupId).sort((a, b) => b.date.localeCompare(a.date));
}

function sharesOf(data: Db, expenseId: string) {
    return data.splitShares.filter((share) => share.expenseId === expenseId);
}

/** Split `total` paise across `count` people without losing a paisa. */
export function splitEvenly(total: number, count: number): number[] {
    if (count <= 0) return [];
    const sign = total < 0 ? -1 : 1;
    const absolute = Math.abs(total);
    const base = Math.floor(absolute / count);
    const remainder = absolute - base * count;
    return Array.from({ length: count }, (_, index) => sign * (base + (index < remainder ? 1 : 0)));
}

function balances(data: Db, groupId: string) {
    const members = membersOf(data, groupId);
    const rows = members.map((member) => {
        const paid = expensesOf(data, groupId)
            .filter((expense) => expense.paidByMemberId === member.id)
            .reduce((sum, expense) => sum + money(expense.amountPaise), 0);
        const owed = data.splitExpenses
            .filter((expense) => expense.groupId === groupId)
            .reduce((sum, expense) => {
                const share = sharesOf(data, expense.id).find((row) => row.memberId === member.id);
                return sum + money(share?.amountPaise ?? 0);
            }, 0);
        const settledOut = data.splitSettlements
            .filter((row) => row.groupId === groupId && row.fromMemberId === member.id)
            .reduce((sum, row) => sum + money(row.amountPaise), 0);
        const settledIn = data.splitSettlements
            .filter((row) => row.groupId === groupId && row.toMemberId === member.id)
            .reduce((sum, row) => sum + money(row.amountPaise), 0);
        const net = paid + settledOut - owed - settledIn;
        return { member, paid, owed, settledOut, settledIn, net };
    });
    return rows;
}

function transfersFor(rows: ReturnType<typeof balances>) {
    const debtors = rows.filter((row) => row.net < -0.5).map((row) => ({ id: row.member.id, name: row.member.name, amount: -row.net }));
    const creditors = rows.filter((row) => row.net > 0.5).map((row) => ({ id: row.member.id, name: row.member.name, amount: row.net }));
    const transfers: { fromId: string; fromName: string; toId: string; toName: string; amountPaise: string }[] = [];
    let index = 0;
    for (const debtor of debtors) {
        let remaining = debtor.amount;
        while (remaining > 0.5) {
            const creditor = creditors[index];
            if (!creditor || creditor.amount <= 0.5) {
                index += 1;
                if (index >= creditors.length) break;
                continue;
            }
            const amount = Math.min(remaining, creditor.amount);
            transfers.push({ fromId: debtor.id, fromName: debtor.name, toId: creditor.id, toName: creditor.name, amountPaise: paise(Math.round(amount)) });
            remaining -= amount;
            creditor.amount -= amount;
            if (creditor.amount <= 0.5) index += 1;
        }
    }
    return transfers;
}

function groupDetail(data: Db, groupId: string) {
    const group = data.splitGroups.find((row) => row.id === groupId);
    if (!group) throw new ApiError(404, 'Group not found');
    const rows = balances(data, groupId);
    const expenses = expensesOf(data, groupId);
    return {
        id: group.id,
        name: group.name,
        emoji: group.emoji ?? null,
        members: rows.map((row) => ({
            id: row.member.id,
            name: row.member.name,
            email: null,
            isMe: row.member.isSelf,
            paidPaise: paise(row.paid),
            owedPaise: paise(row.owed),
            settledPaise: paise(row.settledIn - row.settledOut),
            netPaise: paise(row.net),
        })),
        transfers: transfersFor(rows),
        totalPaise: paise(expenses.reduce((sum, expense) => sum + money(expense.amountPaise), 0)),
        expenses: expenses.map((expense) => ({
            id: expense.id,
            description: expense.description,
            amountPaise: expense.amountPaise,
            date: expense.date,
            category: expense.category,
            paidById: expense.paidByMemberId,
            paidByName: membersOf(data, groupId).find((member) => member.id === expense.paidByMemberId)?.name ?? 'Someone',
            transactionId: expense.transactionId,
            shares: sharesOf(data, expense.id).map((share) => ({ memberId: share.memberId, amountPaise: share.amountPaise })),
        })),
        settlements: data.splitSettlements
            .filter((row) => row.groupId === groupId)
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((row) => ({ id: row.id, fromId: row.fromMemberId, toId: row.toMemberId, amountPaise: row.amountPaise, date: row.date, note: row.note })),
    };
}

export async function listGroups() {
    const data = await load();
    return data.splitGroups.map((group) => {
        const me = selfMember(data, group.id);
        const rows = balances(data, group.id);
        const mine = rows.find((row) => row.member.id === me?.id);
        const expenses = expensesOf(data, group.id);
        const lastExpense = expenses[0];
        const lastSettlement = data.splitSettlements.filter((row) => row.groupId === group.id).sort((a, b) => b.date.localeCompare(a.date))[0];
        return {
            id: group.id,
            name: group.name,
            emoji: group.emoji ?? null,
            memberCount: membersOf(data, group.id).length,
            expenseCount: expenses.length,
            totalPaise: paise(expenses.reduce((sum, expense) => sum + money(expense.amountPaise), 0)),
            myNetPaise: paise(mine?.net ?? 0),
            updatedAt: [lastExpense?.createdAt, lastSettlement?.date, group.createdAt].filter(Boolean).sort().reverse()[0] ?? group.createdAt,
        };
    });
}

export async function getGroup(id: string) {
    return groupDetail(await load(), id);
}

export async function createGroup(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Group name is required');
    const members = Array.isArray(body.members) ? (body.members as { name?: string }[]) : [];
    return mutate((data) => {
        const group = { id: nextKey('sg'), name, emoji: body.emoji ? String(body.emoji) : null, createdBy: 1, createdAt: new Date().toISOString() };
        data.splitGroups.push(group);
        data.splitMembers.push({ id: nextKey('sm'), groupId: group.id, accountId: null, name: 'You', isSelf: true });
        for (const member of members) {
            const memberName = String(member?.name ?? '').trim();
            if (!memberName) continue;
            data.splitMembers.push({ id: nextKey('sm'), groupId: group.id, accountId: null, name: memberName, isSelf: false });
        }
        return groupDetail(data, group.id);
    });
}

export async function addMember(groupId: string, body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Name is required');
    return mutate((data) => {
        if (!data.splitGroups.some((group) => group.id === groupId)) throw new ApiError(404, 'Group not found');
        data.splitMembers.push({ id: nextKey('sm'), groupId, accountId: null, name, isSelf: false });
        return groupDetail(data, groupId);
    });
}

export async function removeMember(groupId: string, memberId: string) {
    return mutate((data) => {
        const member = data.splitMembers.find((row) => row.id === memberId && row.groupId === groupId);
        if (!member) throw new ApiError(404, 'Member not found');
        if (member.isSelf) throw new ApiError(400, 'You cannot remove yourself from your own group');
        const used = data.splitExpenses.some((expense) => expense.groupId === groupId && expense.paidByMemberId === memberId) || data.splitShares.some((share) => share.memberId === memberId);
        if (used) throw new ApiError(409, 'That person has expenses in this group. Record the settlement first.');
        data.splitMembers = data.splitMembers.filter((row) => row.id !== memberId);
        return groupDetail(data, groupId);
    });
}

export async function addExpense(groupId: string, body: Record<string, unknown>) {
    const amount = money(body.amountPaise as string);
    if (amount <= 0) throw new ApiError(400, 'Amount must be more than zero');
    const description = String(body.description ?? '').trim();
    if (!description) throw new ApiError(400, 'Description is required');
    const paidById = String(body.paidById ?? '');
    const memberIds = Array.isArray(body.memberIds) ? [...new Set((body.memberIds as string[]).map(String))] : [];
    if (memberIds.length === 0) throw new ApiError(400, 'Pick who shared this expense');
    return mutate((data) => {
        const members = membersOf(data, groupId);
        if (!data.splitGroups.some((group) => group.id === groupId)) throw new ApiError(404, 'Group not found');
        if (!members.some((member) => member.id === paidById)) throw new ApiError(400, 'The payer is not in this group');
        if (memberIds.some((id) => !members.some((member) => member.id === id))) throw new ApiError(400, 'A person sharing this is not in the group');
        const expense = {
            id: nextKey('se'),
            groupId,
            description,
            amountPaise: paise(amount),
            date: body.date ? String(body.date) : new Date().toISOString(),
            paidByMemberId: paidById,
            category: body.category ? String(body.category) : null,
            transactionId: null,
            createdAt: new Date().toISOString(),
        };
        data.splitExpenses.push(expense);
        const amounts = splitEvenly(amount, memberIds.length);
        memberIds.forEach((memberId, index) => {
            data.splitShares.push({ id: nextKey('ss'), expenseId: expense.id, memberId, amountPaise: paise(amounts[index]) });
        });
        return groupDetail(data, groupId);
    });
}

export async function deleteExpense(groupId: string, expenseId: string) {
    return mutate((data) => {
        const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
        if (!expense) throw new ApiError(404, 'Expense not found');
        data.splitExpenses = data.splitExpenses.filter((row) => row.id !== expenseId);
        data.splitShares = data.splitShares.filter((share) => share.expenseId !== expenseId);
        return groupDetail(data, groupId);
    });
}

export async function addSettlement(groupId: string, body: Record<string, unknown>) {
    const amount = money(body.amountPaise as string);
    if (amount <= 0) throw new ApiError(400, 'Amount must be more than zero');
    const fromId = String(body.fromId ?? '');
    const toId = String(body.toId ?? '');
    if (fromId === toId) throw new ApiError(400, 'Pick two different people');
    return mutate((data) => {
        const members = membersOf(data, groupId);
        if (!members.some((member) => member.id === fromId) || !members.some((member) => member.id === toId)) throw new ApiError(400, 'Both people must be in the group');
        const settlement = {
            id: nextKey('sx'),
            groupId,
            fromMemberId: fromId,
            toMemberId: toId,
            amountPaise: paise(amount),
            date: body.date ? String(body.date) : new Date().toISOString(),
            note: body.note ? String(body.note) : null,
            transactionId: null,
        };
        data.splitSettlements.push(settlement);
        return groupDetail(data, groupId);
    });
}

export async function postShare(groupId: string, expenseId: string, body: Record<string, unknown>) {
    const accountId = Number(body.accountId);
    return mutate((data) => {
        const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
        if (!expense) throw new ApiError(404, 'Expense not found');
        if (expense.transactionId) throw new ApiError(409, 'This share is already in your ledger');
        const account = data.accounts.find((row) => row.id === accountId);
        if (!account) throw new ApiError(400, 'Pick an account to post from');
        const me = selfMember(data, groupId);
        if (!me) throw new ApiError(400, 'This group has no owner');
        const share = sharesOf(data, expense.id).find((row) => row.memberId === me.id);
        const amount = money(share?.amountPaise ?? 0);
        if (amount <= 0) throw new ApiError(400, 'You have no share in this expense');

        let receivableAccount = data.accounts.find((row) => row.type === 'ASSET' && row.name === 'Split receivables');
        if (!receivableAccount) {
            receivableAccount = {
                id: Math.max(0, ...data.accounts.map((row) => row.id)) + 1,
                name: 'Split receivables',
                type: 'ASSET',
                subType: 'Other',
                currency: 'INR',
                isArchived: false,
                createdAt: new Date().toISOString(),
            };
            data.accounts.push(receivableAccount);
        }

        const paidByMe = expense.paidByMemberId === me.id;
        const transaction = paidByMe
            ? postLines(
                  data,
                  { description: `${expense.description} (group share)`, date: expense.date, source: 'splits' },
                  [
                      { accountId, amount },
                      { accountId: receivableAccount.id, amount: -amount },
                  ],
              )
            : postLines(
                  data,
                  { description: `${expense.description} (my share)`, date: expense.date, source: 'splits' },
                  [
                      { accountId, amount },
                      { accountId: receivableAccount.id, amount: -amount },
                  ],
              );
        expense.transactionId = transaction.id;
        return { transactionId: transaction.id, amountPaise: paise(amount) };
    });
}

export async function deleteGroup(id: string) {
    return mutate((data) => {
        const before = data.splitGroups.length;
        const expenseIds = data.splitExpenses.filter((expense) => expense.groupId === id).map((expense) => expense.id);
        data.splitGroups = data.splitGroups.filter((group) => group.id !== id);
        data.splitMembers = data.splitMembers.filter((member) => member.groupId !== id);
        data.splitExpenses = data.splitExpenses.filter((expense) => expense.groupId !== id);
        data.splitShares = data.splitShares.filter((share) => !expenseIds.includes(share.expenseId));
        data.splitSettlements = data.splitSettlements.filter((row) => row.groupId !== id);
        if (data.splitGroups.length === before) throw new ApiError(404, 'Group not found');
        return { success: true };
    });
}
