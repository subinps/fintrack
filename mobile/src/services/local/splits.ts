import { Db, money, mutate, nextId, nextKey, paise, load, type SplitSettlementDoc } from './store';
import { ApiError, accountBalance, assertLargeAmountConfirmed, postLines } from './ledger';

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
    const groupExpenses = expensesOf(data, groupId);
    const rows = members.map((member) => {
        const paidOut = groupExpenses
            .filter((expense) => expense.entryType !== 'INCOME' && expense.paidByMemberId === member.id)
            .reduce((sum, expense) => sum + money(expense.amountPaise), 0);
        const earnedIn = groupExpenses
            .filter((expense) => expense.entryType === 'INCOME')
            .reduce((sum, expense) => {
                const share = sharesOf(data, expense.id).find((row) => row.memberId === member.id);
                return sum + money(share?.amountPaise ?? 0);
            }, 0);
        const owedOut = groupExpenses
            .filter((expense) => expense.entryType !== 'INCOME')
            .reduce((sum, expense) => {
                const share = sharesOf(data, expense.id).find((row) => row.memberId === member.id);
                return sum + money(share?.amountPaise ?? 0);
            }, 0);
        const collectedIn = groupExpenses
            .filter((expense) => expense.entryType === 'INCOME' && expense.paidByMemberId === member.id)
            .reduce((sum, expense) => sum + money(expense.amountPaise), 0);
        const paid = paidOut + earnedIn;
        const owed = owedOut + collectedIn;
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

function ensurePersonAccountInDb(data: Db, member: Db['splitMembers'][number]): number {
    if (member.accountId) return member.accountId;
    const existing = data.accounts.find(
        (account) => !account.isArchived && (account.type === 'ASSET' || account.type === 'LIABILITY') && account.name.toLowerCase() === member.name.toLowerCase(),
    );
    if (existing) {
        member.accountId = existing.id;
        return existing.id;
    }
    const created = {
        id: nextId(data, 'account'),
        name: member.name,
        type: 'ASSET' as const,
        subType: 'Receivable',
        currency: 'INR',
        isArchived: false,
        createdAt: new Date().toISOString(),
    };
    data.accounts.push(created);
    member.accountId = created.id;
    return created.id;
}

function linkMemberAccountInDb(
    data: Db,
    member: Db['splitMembers'][number],
    entry: { accountId?: unknown; createAccount?: unknown },
) {
    const rawAccountId = entry.accountId != null && entry.accountId !== '' ? Number(entry.accountId) : null;
    if (rawAccountId == null && !entry.createAccount) return null;
    if (rawAccountId != null) {
        const account = data.accounts.find(
            (row) => row.id === rawAccountId && (row.type === 'ASSET' || row.type === 'LIABILITY'),
        );
        if (!account) throw new ApiError(404, 'That account is not an asset or liability in your books');
        member.accountId = account.id;
        return account.id;
    }
    return ensurePersonAccountInDb(data, member);
}

function groupDetail(data: Db, groupId: string) {
    const group = data.splitGroups.find((row) => row.id === groupId);
    if (!group) throw new ApiError(404, 'Group not found');
    const rows = balances(data, groupId);
    const expenses = expensesOf(data, groupId);
    const me = selfMember(data, groupId);
    const allAttachments = Array.isArray(data.attachments) ? data.attachments : [];
    const members = membersOf(data, groupId);

    return {
        id: group.id,
        name: group.name,
        emoji: group.emoji ?? null,
        postingMode: group.postingMode === 'AUTO' ? 'AUTO' : 'DRAFT',
        crossNetEnabled: false,
        isOwner: true,
        myMemberId: me?.id,
        members: rows.map((row) => ({
            id: row.member.id,
            name: row.member.name,
            email: row.member.email ?? null,
            isMe: row.member.isSelf,
            accountId: row.member.accountId ?? null,
            myCounterAccountId: row.member.accountId ?? null,
            paidPaise: paise(row.paid),
            owedPaise: paise(row.owed),
            settledPaise: paise(row.settledIn - row.settledOut),
            netPaise: paise(row.net),
        })),
        transfers: transfersFor(rows),
        totalPaise: paise(expenses.reduce((sum, expense) => sum + money(expense.amountPaise), 0)),
        expenses: expenses.map((expense) => {
            const expenseShares = sharesOf(data, expense.id);
            const myShare = me ? expenseShares.find((share) => share.memberId === me.id) : undefined;
            const linkedAttachments = allAttachments
                .filter((att) => att.splitExpenseId === expense.id || expense.attachmentIds?.includes(att.id))
                .map((att) => ({
                    id: att.id,
                    filename: att.filename,
                    mimeType: att.mimeType,
                    sizeBytes: att.sizeBytes,
                    createdAt: att.createdAt,
                }));

            return {
                id: expense.id,
                entryType: expense.entryType ?? 'EXPENSE',
                description: expense.description,
                amountPaise: expense.amountPaise,
                date: expense.date,
                category: expense.category,
                accountId: expense.accountId ?? null,
                categoryAccountId: expense.categoryAccountId ?? null,
                paidById: expense.paidByMemberId,
                paidByName: members.find((member) => member.id === expense.paidByMemberId)?.name ?? 'Someone',
                status: 'ACTIVE',
                transactionId: expense.transactionId,
                myShareTransactionId: expense.transactionId ?? null,
                mySharePaise: myShare?.amountPaise ?? '0',
                myShareSharedForBooks: true,
                attachments: linkedAttachments,
                shares: expenseShares.map((share) => ({ memberId: share.memberId, amountPaise: share.amountPaise })),
            };
        }),
        settlements: data.splitSettlements
            .filter((row) => row.groupId === groupId)
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((row) => ({
                id: row.id,
                fromId: row.fromMemberId,
                toId: row.toMemberId,
                amountPaise: row.amountPaise,
                date: row.date,
                note: row.note,
                accountId: row.accountId ?? null,
                transactionId: row.transactionId ?? null,
                myTransactionId: row.transactionId ?? null,
                canPostToBooks: row.transactionId == null && (me?.id === row.fromMemberId || me?.id === row.toMemberId),
            })),
    };
}

export async function personBalances() {
    const data = await load();
    const groupsById = new Map(data.splitGroups.map((group) => [group.id, group]));
    return data.splitMembers
        .filter((member) => !member.isSelf && member.accountId != null)
        .map((member) => {
            const self = selfMember(data, member.groupId);
            const balance = accountBalance(data, member.accountId!);
            const txCount = new Set(
                data.splits
                    .filter((split) => split.accountId === member.accountId!)
                    .map((split) => split.transactionId),
            ).size;
            return {
                accountId: member.accountId!,
                memberId: member.id,
                myMemberId: self?.id ?? null,
                name: member.name,
                email: member.email ?? null,
                groupId: member.groupId,
                groupName: groupsById.get(member.groupId)?.name ?? 'Split group',
                balancePaise: paise(balance),
                nature: balance > 0 ? ('RECEIVABLE' as const) : balance < 0 ? ('PAYABLE' as const) : ('SETTLED' as const),
                transactionCount: txCount,
            };
        });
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
            postingMode: group.postingMode === 'AUTO' ? 'AUTO' : 'DRAFT',
            isOwner: true,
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
    const postingMode: 'DRAFT' | 'AUTO' = body.postingMode === 'AUTO' ? 'AUTO' : 'DRAFT';
    const members = Array.isArray(body.members)
        ? (body.members as { name?: string; email?: string | null; accountId?: number | null; createAccount?: boolean }[])
        : [];
    return mutate((data) => {
        const group = {
            id: nextKey('sg'),
            name,
            emoji: body.emoji ? String(body.emoji) : null,
            postingMode,
            createdBy: 1,
            createdAt: new Date().toISOString(),
        };
        data.splitGroups.push(group);
        data.splitMembers.push({ id: nextKey('sm'), groupId: group.id, accountId: null, email: null, name: 'You', isSelf: true });
        for (const member of members) {
            const memberName = String(member?.name ?? '').trim();
            if (!memberName) continue;
            const created = {
                id: nextKey('sm'),
                groupId: group.id,
                accountId: null,
                email: member?.email ? String(member.email).trim() : null,
                name: memberName,
                isSelf: false,
            };
            data.splitMembers.push(created);
            linkMemberAccountInDb(data, created, member);
        }
        return groupDetail(data, group.id);
    });
}

export async function updateGroup(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const group = data.splitGroups.find((row) => row.id === id);
        if (!group) throw new ApiError(404, 'Group not found');
        if (body.name !== undefined) group.name = String(body.name).trim() || group.name;
        if (body.emoji !== undefined) group.emoji = body.emoji ? String(body.emoji) : null;
        if (body.postingMode !== undefined) {
            group.postingMode = body.postingMode === 'AUTO' ? 'AUTO' : 'DRAFT';
        }
        return groupDetail(data, group.id);
    });
}

export async function addMember(groupId: string, body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'Name is required');
    return mutate((data) => {
        if (!data.splitGroups.some((group) => group.id === groupId)) throw new ApiError(404, 'Group not found');
        const created = {
            id: nextKey('sm'),
            groupId,
            accountId: null,
            email: body.email ? String(body.email).trim() : null,
            name,
            isSelf: false,
        };
        data.splitMembers.push(created);
        linkMemberAccountInDb(data, created, body);
        return groupDetail(data, groupId);
    });
}

export async function updateMember(groupId: string, memberId: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const member = data.splitMembers.find((row) => row.id === memberId && row.groupId === groupId);
        if (!member) throw new ApiError(404, 'Member not found');
        if (typeof body.name === 'string' && body.name.trim()) {
            member.name = body.name.trim();
        }
        if (body.email !== undefined) {
            member.email = body.email ? String(body.email).trim() : null;
        }
        return groupDetail(data, groupId);
    });
}

export async function setMemberAccount(groupId: string, memberId: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const member = data.splitMembers.find((row) => row.id === memberId && row.groupId === groupId);
        if (!member) throw new ApiError(404, 'Member not found');
        const accountId = linkMemberAccountInDb(data, member, {
            accountId: body.accountId,
            createAccount: body.createAccount ?? body.accountId == null,
        });
        return { accountId };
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

function postOwnerEntryInDb(
    data: Db,
    groupId: string,
    expenseId: string,
    opts?: number | null | { accountId?: number | null; categoryAccountId?: number | null; counterAccountId?: number | null; description?: string; date?: string },
) {
    const options = typeof opts === 'number' || opts == null ? { accountId: opts ?? null } : opts;
    const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
    if (!expense) throw new ApiError(404, 'Expense not found');
    if (expense.transactionId) throw new ApiError(409, 'This share is already in your ledger');
    const me = selfMember(data, groupId);
    if (!me) throw new ApiError(400, 'This group has no owner');
    const shares = sharesOf(data, expense.id);
    const myShare = shares.find((row) => row.memberId === me.id);
    const myAmount = money(myShare?.amountPaise ?? 0);
    const iAmPayer = expense.paidByMemberId === me.id;
    if (!iAmPayer && myAmount <= 0) throw new ApiError(400, 'You have no share in this expense');

    const sourceId = options.accountId ?? expense.accountId;
    if (iAmPayer && (!sourceId || !data.accounts.some((row) => row.id === sourceId))) {
        throw new ApiError(400, 'Pick an account to post from');
    }
    const entryType = expense.entryType ?? 'EXPENSE';
    const isIncome = entryType === 'INCOME';
    const members = membersOf(data, groupId);
    const desiredCatId = options.categoryAccountId ?? expense.categoryAccountId;
    const allowedTypes = new Set(['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME']);
    const targetAccount =
        (desiredCatId && data.accounts.find((row) => row.id === desiredCatId && allowedTypes.has(row.type))) ||
        (expense.category && data.accounts.find((row) => row.type === entryType && row.name.toLowerCase() === expense.category!.toLowerCase())) ||
        data.accounts.find((row) => row.type === entryType) ||
        data.accounts.find((row) => row.type === 'EXPENSE');
    if (!targetAccount) throw new ApiError(400, 'Add an account before posting');

    const lines: { accountId: number; amount: number }[] = [];
    if (iAmPayer) {
        if (isIncome) {
            lines.push({ accountId: sourceId!, amount: money(expense.amountPaise) });
            if (myAmount > 0) lines.push({ accountId: targetAccount.id, amount: -myAmount });
            for (const share of shares) {
                if (share.memberId === me.id) continue;
                const amt = money(share.amountPaise);
                if (amt <= 0) continue;
                const member = members.find((row) => row.id === share.memberId);
                if (!member) continue;
                lines.push({ accountId: ensurePersonAccountInDb(data, member), amount: -amt });
            }
        } else {
            if (myAmount > 0) lines.push({ accountId: targetAccount.id, amount: myAmount });
            for (const share of shares) {
                if (share.memberId === me.id) continue;
                const amt = money(share.amountPaise);
                if (amt <= 0) continue;
                const member = members.find((row) => row.id === share.memberId);
                if (!member) continue;
                lines.push({ accountId: ensurePersonAccountInDb(data, member), amount: amt });
            }
            lines.push({ accountId: sourceId!, amount: -money(expense.amountPaise) });
        }
    } else {
        const payer = members.find((row) => row.id === expense.paidByMemberId);
        const explicitCounter = options.counterAccountId
            ? data.accounts.find((row) => row.id === options.counterAccountId && (row.type === 'ASSET' || row.type === 'LIABILITY'))
            : undefined;
        const counterAccountId =
            explicitCounter?.id ??
            (payer ? ensurePersonAccountInDb(data, payer) : sourceId ?? undefined);
        if (!counterAccountId) throw new ApiError(400, 'Counterparty account required');
        if (isIncome) {
            lines.push({ accountId: counterAccountId, amount: myAmount });
            lines.push({ accountId: targetAccount.id, amount: -myAmount });
        } else {
            lines.push({ accountId: targetAccount.id, amount: myAmount });
            lines.push({ accountId: counterAccountId, amount: -myAmount });
        }
    }

    const cleanDesc = options.description?.trim();
    const transaction = postLines(
        data,
        {
            description: cleanDesc ? (cleanDesc.startsWith('Shared:') ? cleanDesc : `Shared: ${cleanDesc}`) : `Shared: ${expense.description}`,
            date: options.date || expense.date,
            source: 'SPLIT',
            sourceId: expense.id,
        },
        lines,
        { confirmLargeAmount: true },
    );
    expense.transactionId = transaction.id;
    if (iAmPayer && sourceId) expense.accountId = sourceId;
    expense.categoryAccountId = targetAccount.id;
    return { transactionId: transaction.id, amountPaise: paise(myAmount) };
}

export async function addExpense(groupId: string, body: Record<string, unknown>) {
    const amount = money(body.amountPaise as string);
    if (amount <= 0) throw new ApiError(400, 'Amount must be more than zero');
    assertLargeAmountConfirmed([{ amount }], body.confirmLargeAmount === true);
    const description = String(body.description ?? '').trim();
    if (!description) throw new ApiError(400, 'Description is required');
    const paidById = String(body.paidById ?? '');
    const customShares = Array.isArray(body.shares)
        ? (body.shares as { memberId: string; amountPaise: string }[])
        : null;
    const memberIds = Array.isArray(body.memberIds) ? [...new Set((body.memberIds as string[]).map(String))] : [];
    if ((!customShares || customShares.length === 0) && memberIds.length === 0) {
        throw new ApiError(400, 'Pick who shared this expense');
    }
    const accountId = body.accountId != null && body.accountId !== '' ? Number(body.accountId) : null;
    const categoryAccountId = body.categoryAccountId != null && body.categoryAccountId !== '' ? Number(body.categoryAccountId) : null;

    return mutate((data) => {
        const group = data.splitGroups.find((row) => row.id === groupId);
        if (!group) throw new ApiError(404, 'Group not found');
        const members = membersOf(data, groupId);
        if (!members.some((member) => member.id === paidById)) throw new ApiError(400, 'The payer is not in this group');

        let shareRows: { memberId: string; amountPaise: number }[];
        if (customShares && customShares.length > 0) {
            const seenShareMembers = new Set<string>();
            for (const share of customShares) {
                if (!members.some((member) => member.id === share.memberId)) {
                    throw new ApiError(400, 'A person sharing this is not in the group');
                }
                if (money(share.amountPaise) < 0) {
                    throw new ApiError(400, 'Shares cannot be negative');
                }
                if (seenShareMembers.has(share.memberId)) {
                    throw new ApiError(400, 'Each member can appear at most once in shares');
                }
                seenShareMembers.add(share.memberId);
            }
            const total = customShares.reduce((sum, share) => sum + money(share.amountPaise), 0);
            if (total !== amount) {
                throw new ApiError(400, 'Custom shares must add up to the total bill');
            }
            shareRows = customShares.map((share) => ({ memberId: share.memberId, amountPaise: money(share.amountPaise) }));
        } else {
            const uniqueMemberIds = [...new Set(memberIds)];
            if (uniqueMemberIds.some((id) => !members.some((member) => member.id === id))) {
                throw new ApiError(400, 'A person sharing this is not in the group');
            }
            const amounts = splitEvenly(amount, uniqueMemberIds.length);
            shareRows = uniqueMemberIds.map((memberId, index) => ({ memberId, amountPaise: amounts[index] }));
        }

        let resolvedEntryType: 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'INCOME' =
            body.entryType === 'ASSET' || body.entryType === 'LIABILITY' || body.entryType === 'INCOME'
                ? body.entryType
                : 'EXPENSE';
        if (!body.entryType && categoryAccountId) {
            const cat = data.accounts.find((row) => row.id === categoryAccountId);
            if (cat && (cat.type === 'ASSET' || cat.type === 'LIABILITY' || cat.type === 'INCOME' || cat.type === 'EXPENSE')) {
                resolvedEntryType = cat.type;
            }
        }

        const expense = {
            id: nextKey('se'),
            groupId,
            entryType: resolvedEntryType,
            description,
            amountPaise: paise(amount),
            date: body.date ? String(body.date) : new Date().toISOString(),
            paidByMemberId: paidById,
            category: body.category ? String(body.category) : null,
            accountId,
            categoryAccountId,
            transactionId: null,
            createdAt: new Date().toISOString(),
        };
        data.splitExpenses.push(expense);
        for (const share of shareRows) {
            data.splitShares.push({ id: nextKey('ss'), expenseId: expense.id, memberId: share.memberId, amountPaise: paise(share.amountPaise) });
        }
        const postMine = Boolean(body.postMine);
        if ((group.postingMode === 'AUTO' || postMine) && accountId) {
            try {
                postOwnerEntryInDb(data, groupId, expense.id, accountId);
            } catch {
                // Leave unposted if an expense account is missing.
            }
        }
        return groupDetail(data, groupId);
    });
}

export async function deleteExpense(groupId: string, expenseId: string) {
    return mutate((data) => {
        const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
        if (!expense) throw new ApiError(404, 'Expense not found');
        if (expense.transactionId != null) {
            const tx = data.transactions.find((row) => row.id === expense.transactionId);
            if (tx) {
                tx.status = 'VOIDED';
                tx.voidedAt = new Date().toISOString();
            }
        }
        data.splitExpenses = data.splitExpenses.filter((row) => row.id !== expenseId);
        data.splitShares = data.splitShares.filter((share) => share.expenseId !== expenseId);
        return groupDetail(data, groupId);
    });
}

export async function addSettlement(groupId: string, body: Record<string, unknown>) {
    const amount = money(body.amountPaise as string);
    if (amount <= 0) throw new ApiError(400, 'Amount must be more than zero');
    assertLargeAmountConfirmed([{ amount }], body.confirmLargeAmount === true);
    const fromId = String(body.fromId ?? '');
    const toId = String(body.toId ?? '');
    if (fromId === toId) throw new ApiError(400, 'Pick two different people');
    const post = Boolean(body.post);
    const accountId = body.accountId != null && body.accountId !== '' ? Number(body.accountId) : null;
    return mutate((data) => {
        const members = membersOf(data, groupId);
        const from = members.find((member) => member.id === fromId);
        const to = members.find((member) => member.id === toId);
        if (!from || !to) throw new ApiError(400, 'Both people must be in the group');
        const chosen = post
            ? data.accounts.find((row) => row.id === accountId && (row.type === 'ASSET' || row.type === 'LIABILITY')) ?? null
            : null;
        if (post && !chosen) throw new ApiError(400, 'Pick the account the payment went through');
        const settlement: SplitSettlementDoc = {
            id: nextKey('sx'),
            groupId,
            fromMemberId: fromId,
            toMemberId: toId,
            amountPaise: paise(amount),
            date: body.date ? String(body.date) : new Date().toISOString(),
            note: body.note ? String(body.note) : null,
            accountId: chosen?.id ?? null,
            transactionId: null,
        };
        data.splitSettlements.push(settlement);
        if (chosen) {
            const me = selfMember(data, groupId);
            const iAmReceiver = to.id === me?.id;
            const other = iAmReceiver ? from : to;
            const counter = ensurePersonAccountInDb(data, other);
            // Receiving clears what they owe: the account rises, their account falls. Paying mirrors it.
            const lines = iAmReceiver
                ? [
                      { accountId: chosen.id, amount },
                      { accountId: counter, amount: -amount },
                  ]
                : [
                      { accountId: counter, amount },
                      { accountId: chosen.id, amount: -amount },
                  ];
            const transaction = postLines(
                data,
                {
                    description: iAmReceiver ? `Split settled: received from ${other.name}` : `Split settled: paid to ${other.name}`,
                    date: settlement.date,
                    source: 'SPLIT',
                    sourceId: settlement.id,
                },
                lines,
                { confirmLargeAmount: true },
            );
            settlement.transactionId = transaction.id;
        }
        return groupDetail(data, groupId);
    });
}

export async function postSettlement(groupId: string, settlementId: string, body: Record<string, unknown>) {
    const accountId = body.accountId != null && body.accountId !== '' ? Number(body.accountId) : null;
    return mutate((data) => {
        const settlement = data.splitSettlements.find((row) => row.id === settlementId && row.groupId === groupId);
        if (!settlement) throw new ApiError(404, 'Settlement not found');
        if (settlement.transactionId != null) throw new ApiError(409, 'This settlement is already in your ledger');
        const chosen = accountId
            ? data.accounts.find((row) => row.id === accountId && (row.type === 'ASSET' || row.type === 'LIABILITY')) ?? null
            : null;
        if (!chosen) throw new ApiError(400, 'Pick the account the payment went through');

        const members = membersOf(data, groupId);
        const me = selfMember(data, groupId);
        const from = members.find((m) => m.id === settlement.fromMemberId);
        const to = members.find((m) => m.id === settlement.toMemberId);
        if (!me || !from || !to || (me.id !== from.id && me.id !== to.id)) {
            throw new ApiError(400, 'Only your own settlement payments can be posted');
        }
        const iAmReceiver = to.id === me.id;
        const other = iAmReceiver ? from : to;
        const counter = ensurePersonAccountInDb(data, other);
        const amount = money(settlement.amountPaise);
        const lines = iAmReceiver
            ? [
                  { accountId: chosen.id, amount },
                  { accountId: counter, amount: -amount },
              ]
            : [
                  { accountId: counter, amount },
                  { accountId: chosen.id, amount: -amount },
              ];
        const transaction = postLines(
            data,
            {
                description: iAmReceiver ? `Split settled: received from ${other.name}` : `Split settled: paid to ${other.name}`,
                date: settlement.date,
                source: 'SPLIT',
                sourceId: settlement.id,
            },
            lines,
            // The settlement amount was guarded when the settlement was created.
            { confirmLargeAmount: true },
        );
        settlement.accountId = chosen.id;
        settlement.transactionId = transaction.id;
        return groupDetail(data, groupId);
    });
}

export async function attachExpenseReceipts(groupId: string, expenseId: string, body: Record<string, unknown>) {
    const attachmentIds = Array.isArray(body.attachmentIds) ? body.attachmentIds.map(String) : [];
    return mutate((data) => {
        const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
        if (!expense) throw new ApiError(404, 'Expense not found');
        if (!Array.isArray(data.attachments)) data.attachments = [];
        const existingIds = new Set(expense.attachmentIds ?? []);
        for (const id of attachmentIds) {
            const att = data.attachments.find((row) => row.id === id);
            if (!att) continue;
            att.splitExpenseId = expense.id;
            existingIds.add(id);
        }
        expense.attachmentIds = Array.from(existingIds);
        return groupDetail(data, groupId);
    });
}

export async function removeExpenseReceipt(groupId: string, expenseId: string, attachmentId: string) {
    return mutate((data) => {
        const expense = data.splitExpenses.find((row) => row.id === expenseId && row.groupId === groupId);
        if (!expense) throw new ApiError(404, 'Expense not found');
        expense.attachmentIds = (expense.attachmentIds ?? []).filter((id) => id !== attachmentId);
        const att = (data.attachments ?? []).find((row) => row.id === attachmentId);
        if (att && att.splitExpenseId === expense.id) {
            att.splitExpenseId = null;
        }
        return groupDetail(data, groupId);
    });
}

export async function postShare(groupId: string, expenseId: string, body: Record<string, unknown>) {
    const accountId = body.accountId != null ? Number(body.accountId) : undefined;
    const categoryAccountId = body.categoryAccountId != null ? Number(body.categoryAccountId) : undefined;
    const counterAccountId = body.counterAccountId != null ? Number(body.counterAccountId) : undefined;
    const description = typeof body.description === 'string' ? body.description : undefined;
    const date = typeof body.date === 'string' ? body.date : undefined;
    return mutate((data) =>
        postOwnerEntryInDb(data, groupId, expenseId, {
            accountId,
            categoryAccountId,
            counterAccountId,
            description,
            date,
        }),
    );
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
