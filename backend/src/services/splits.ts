import { prisma } from '../lib/prisma';
import { emitTransactionPosted, LedgerError, postTransaction } from './ledger';
import { createNotification } from './notifications';
import { logger } from '../lib/logger';

/**
 * Phase 8: shared expenses. Balances and settle-up plans are derived on every
 * read from expenses, shares and settlements — nothing is cached, so an edit
 * can never leave a group with stale money.
 *
 * Phase 9: groups span FinTrack accounts. Members invited by email are linked to
 * their user once they accept; every member posts their own share into their own
 * ledger, and the group's posting mode decides when that happens.
 */

export type PostingMode = 'AUTO' | 'DRAFT' | 'APPROVE';
export type MemberStatus = 'ACTIVE' | 'INVITED' | 'DECLINED';

export interface MemberBalance {
    id: string;
    name: string;
    email: string | null;
    isMe: boolean;
    userId: string | null;
    status: MemberStatus;
    postAccountId: number | null;
    accountId: number | null;
    paidPaise: string;
    owedPaise: string;
    settledPaise: string;
    netPaise: string;
}

/** Who the owner books a shared expense against, and which account paid for it. */
export interface MemberEntry {
    name?: string;
    email?: string | null;
    /// An existing asset/liability account in the owner's books that tracks this person.
    accountId?: number | null;
    /// Create a person account now; shares post to it as a receivable.
    createAccount?: boolean;
}

export interface PersonBalance {
    accountId: number;
    memberId: string;
    name: string;
    email: string | null;
    groupId: string;
    groupName: string;
    balancePaise: string;
    nature: 'RECEIVABLE' | 'PAYABLE' | 'SETTLED';
    transactionCount: number;
}

export interface Transfer {
    fromId: string;
    fromName: string;
    toId: string;
    toName: string;
    amountPaise: string;
}

const toBig = (value: bigint | string | number): bigint => BigInt(value as bigint);

export function splitEqually(amountPaise: bigint, count: number): bigint[] {
    if (count <= 0) return [];
    const base = amountPaise / BigInt(count);
    const remainder = amountPaise - base * BigInt(count);
    return Array.from({ length: count }, (_, index) => base + (BigInt(index) < remainder ? 1n : 0n));
}

/** Greedy creditor/debtor matching: at most n-1 transfers, always exact. */
export function settlePlan(balances: { id: string; name: string; netPaise: bigint }[]): Transfer[] {
    const debtors = balances
        .filter((member) => member.netPaise < 0n)
        .map((member) => ({ ...member, remaining: -member.netPaise }))
        .sort((a, b) => Number(b.remaining - a.remaining));
    const creditors = balances
        .filter((member) => member.netPaise > 0n)
        .map((member) => ({ ...member, remaining: member.netPaise }))
        .sort((a, b) => Number(b.remaining - a.remaining));

    const transfers: Transfer[] = [];
    let debtorIndex = 0;
    let creditorIndex = 0;
    while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
        const debtor = debtors[debtorIndex];
        const creditor = creditors[creditorIndex];
        const amount = debtor.remaining < creditor.remaining ? debtor.remaining : creditor.remaining;
        if (amount > 0n) {
            transfers.push({
                fromId: debtor.id,
                fromName: debtor.name,
                toId: creditor.id,
                toName: creditor.name,
                amountPaise: amount.toString(),
            });
            debtor.remaining -= amount;
            creditor.remaining -= amount;
        }
        if (debtor.remaining === 0n) debtorIndex += 1;
        if (creditor.remaining === 0n) creditorIndex += 1;
    }
    return transfers;
}

export function balancesFor(
    members: {
        id: string;
        name: string;
        email: string | null;
        isMe: boolean;
        userId?: string | null;
        status?: MemberStatus;
        postAccountId?: number | null;
        accountId?: number | null;
    }[],
    expenses: { paidById: string; amountPaise: bigint; shares: { memberId: string; amountPaise: bigint }[] }[],
    settlements: { fromId: string; toId: string; amountPaise: bigint }[]
): MemberBalance[] {
    const rows = new Map(
        members.map((member) => [member.id, { ...member, paid: 0n, owed: 0n, sent: 0n, received: 0n }])
    );

    for (const expense of expenses) {
        const payer = rows.get(expense.paidById);
        if (payer) payer.paid += expense.amountPaise;
        for (const share of expense.shares) {
            const row = rows.get(share.memberId);
            if (row) row.owed += share.amountPaise;
        }
    }
    for (const settlement of settlements) {
        const from = rows.get(settlement.fromId);
        const to = rows.get(settlement.toId);
        if (from) from.sent += settlement.amountPaise;
        if (to) to.received += settlement.amountPaise;
    }

    return members.map((member) => {
        const row = rows.get(member.id)!;
        // Paying someone back moves both of you towards zero: sent raises your net, received lowers it.
        const net = row.paid - row.owed + row.sent - row.received;
        return {
            id: member.id,
            name: member.name,
            email: member.email,
            isMe: member.isMe,
            userId: member.userId ?? null,
            status: member.status ?? 'ACTIVE',
            postAccountId: member.postAccountId ?? null,
            accountId: member.accountId ?? null,
            paidPaise: row.paid.toString(),
            owedPaise: row.owed.toString(),
            settledPaise: (row.sent - row.received).toString(),
            netPaise: net.toString(),
        };
    });
}

/** The owner only: renames, members, posting mode, deletion. */
async function ownedGroup(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({ where: { id: groupId, userId } });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    return group;
}

/** Anything an accepted member may read or add to. */
async function accessibleGroup(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({
        where: { id: groupId, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
    });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    return group;
}

/** This user's own row in the group — the one their shares and posts belong to. */
async function myMember(groupId: string, userId: string) {
    const member = await prisma.splitMember.findFirst({
        where: { groupId, userId, status: 'ACTIVE' },
        orderBy: { isMe: 'desc' },
    });
    if (!member) throw new LedgerError(403, 'NOT_A_MEMBER', 'You are not an active member of this group');
    return member;
}

export async function listGroups(userId: string) {
    const groups = await prisma.splitGroup.findMany({
        where: { OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
        orderBy: { updatedAt: 'desc' },
        include: {
            members: { where: { status: { not: 'DECLINED' } } },
            expenses: { where: { status: 'APPROVED' }, include: { shares: true } },
            settlements: true,
        },
    });

    return groups.map((group) => {
        const balances = balancesFor(group.members, group.expenses, group.settlements);
        const mine = balances.find((member) => member.userId === userId) ?? balances.find((member) => member.isMe);
        return {
            id: group.id,
            name: group.name,
            emoji: group.emoji,
            postingMode: group.postingMode as PostingMode,
            isOwner: group.userId === userId,
            memberCount: group.members.filter((member) => member.status === 'ACTIVE').length,
            expenseCount: group.expenses.length,
            totalPaise: group.expenses.reduce((sum, expense) => sum + expense.amountPaise, 0n).toString(),
            myNetPaise: mine?.netPaise ?? '0',
            updatedAt: group.updatedAt,
        };
    });
}

export async function groupDetail(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({
        where: { id: groupId, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
        include: {
            user: { select: { name: true } },
            members: { where: { status: { not: 'DECLINED' } }, orderBy: { createdAt: 'asc' } },
            expenses: {
                include: { shares: true, paidBy: true, approvals: true },
                orderBy: { date: 'desc' },
            },
            settlements: { orderBy: { date: 'desc' } },
        },
    });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');

    const activeMembers = group.members.filter((member) => member.status === 'ACTIVE');
    // Only approved spending moves balances: pending or rejected expenses are not owed by anyone.
    const counted = group.expenses.filter((expense) => expense.status === 'APPROVED');
    const balances = balancesFor(activeMembers, counted, group.settlements);
    const transfers = settlePlan(
        balances.map((member) => ({ id: member.id, name: member.name, netPaise: toBig(member.netPaise) }))
    );
    const mine = group.members.find((member) => member.userId === userId) ?? group.members.find((member) => member.isMe);
    // Rows created before the owner's name was stored read “You” for everyone; show who owns the group.
    const named = balances.map((member) =>
        member.isMe && member.name === 'You' ? { ...member, name: group.user.name } : member
    );

    return {
        id: group.id,
        name: group.name,
        emoji: group.emoji,
        postingMode: group.postingMode as PostingMode,
        isOwner: group.userId === userId,
        myMemberId: mine?.id ?? null,
        myPostAccountId: mine?.postAccountId ?? null,
        members: named,
        invited: group.members
            .filter((member) => member.status === 'INVITED')
            .map((member) => ({ id: member.id, name: member.name, email: member.email })),
        transfers,
        totalPaise: counted.reduce((sum, expense) => sum + expense.amountPaise, 0n).toString(),
        expenses: group.expenses.map((expense) => {
            const myShare = mine ? expense.shares.find((share) => share.memberId === mine.id) : undefined;
            return {
                id: expense.id,
                description: expense.description,
                amountPaise: expense.amountPaise.toString(),
                date: expense.date,
                category: expense.category,
                accountId: expense.accountId,
                categoryAccountId: expense.categoryAccountId,
                paidById: expense.paidById,
                paidByName: expense.paidBy.name,
                status: expense.status as 'PENDING' | 'APPROVED' | 'REJECTED',
                transactionId: expense.transactionId,
                myShareTransactionId: myShare?.transactionId ?? null,
                mySharePaise: myShare?.amountPaise.toString() ?? null,
                approvals: expense.approvals.map((approval) => ({
                    memberId: approval.memberId,
                    status: approval.status,
                })),
                shares: expense.shares.map((share) => ({
                    memberId: share.memberId,
                    amountPaise: share.amountPaise.toString(),
                    transactionId: share.transactionId,
                })),
            };
        }),
        settlements: group.settlements.map((settlement) => ({
            id: settlement.id,
            fromId: settlement.fromId,
            toId: settlement.toId,
            amountPaise: settlement.amountPaise.toString(),
            date: settlement.date,
            note: settlement.note,
            accountId: settlement.accountId,
            transactionId: settlement.transactionId,
        })),
    };
}

async function notifyInvite(userId: string, groupName: string, inviterName: string) {
    await createNotification({
        userId,
        type: 'split_invite',
        title: `Invitation to ${groupName}`,
        body: `${inviterName} invited you to share expenses in “${groupName}”. Accept to see the group in your FinTrack.`,
        href: '/?tab=shared',
        email: true,
    }).catch(() => undefined);
}

/**
 * Adds a member: an existing FinTrack user is invited (linked, notified by mail and in
 * the app) and counts nothing until they accept; an address with no account stays a
 * plain tracked member with no ledger of their own.
 */
async function linkOrInvite(
    ownerId: string,
    ownerName: string,
    groupId: string,
    entry: { name?: string; email?: string | null }
) {
    const email = entry.email?.trim().toLowerCase() ?? null;
    const user = email
        ? await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, email: true } })
        : null;

    if (user && user.id !== ownerId) {
        const existing = await prisma.splitMember.findFirst({ where: { groupId, userId: user.id } });
        if (existing) {
            if (existing.status === 'DECLINED') {
                await prisma.splitMember.update({
                    where: { id: existing.id },
                    data: { status: 'INVITED', invitedAt: new Date(), respondedAt: null },
                });
                const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { name: true } });
                await notifyInvite(user.id, group?.name ?? 'a group', ownerName);
            }
            return existing.id;
        }
        const created = await prisma.splitMember.create({
            data: {
                groupId,
                name: user.name,
                email: user.email,
                userId: user.id,
                status: 'INVITED',
                invitedAt: new Date(),
            },
        });
        const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { name: true } });
        await notifyInvite(user.id, group?.name ?? 'a group', ownerName);
        return created.id;
    }

    const fallbackName = entry.name?.trim() || (email ? email.split('@')[0] : '');
    if (!fallbackName && !email) return null;
    const created = await prisma.splitMember.create({
        data: { groupId, name: fallbackName || (email as string), email },
    });
    return created.id;
}

export async function createGroup(
    userId: string,
    input: {
        name: string;
        emoji?: string | null;
        postingMode?: PostingMode;
        members?: MemberEntry[];
    }
) {
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const created = await prisma.splitGroup.create({
        data: {
            userId,
            name: input.name.trim(),
            emoji: input.emoji ?? null,
            postingMode: input.postingMode ?? 'DRAFT',
            members: { create: [{ name: owner?.name ?? 'Owner', isMe: true, userId }] },
        },
    });

    for (const entry of input.members ?? []) {
        const memberId = await linkOrInvite(userId, owner?.name ?? 'Someone', created.id, entry);
        if (memberId) await linkMemberAccount(userId, memberId, entry);
    }
    return groupDetail(userId, created.id);
}

/**
 * The owner's books track every other member on one account: an ASSET receivable while
 * they owe the owner, which reads as a payable once its balance turns negative.
 * The account is picked from the owner's accounts or created here on request.
 */
export async function linkMemberAccount(ownerId: string, memberId: string, entry: MemberEntry) {
    if (entry.accountId == null && !entry.createAccount) return null;
    if (entry.accountId != null) {
        const account = await prisma.account.findFirst({
            where: { id: entry.accountId, userId: ownerId, type: { in: ['ASSET', 'LIABILITY'] } },
            select: { id: true },
        });
        if (!account) {
            throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account is not an asset or liability in your books');
        }
        await prisma.splitMember.update({ where: { id: memberId }, data: { accountId: account.id } });
        return account.id;
    }
    return ensurePersonAccount(ownerId, memberId);
}

/** Creates (or returns) the account in the owner's books that tracks one person. */export async function ensurePersonAccount(ownerId: string, memberId: string) {
    const member = await prisma.splitMember.findFirst({
        where: { id: memberId, group: { userId: ownerId } },
        select: { id: true, name: true, accountId: true },
    });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in one of your groups');
    if (member.accountId) return member.accountId;

    let account: { id: number };
    try {
        account = await prisma.account.create({
            data: { userId: ownerId, name: member.name, type: 'ASSET', subType: 'receivable' },
            select: { id: true },
        });
    } catch (error) {
        // That name is already an account in these books (another group, or one made by hand):
        // track the person with it rather than failing the payment.
        if ((error as { code?: string }).code !== 'P2002') throw error;
        const existing = await prisma.account.findFirst({
            where: { userId: ownerId, type: 'ASSET', name: { equals: member.name, mode: 'insensitive' } },
            select: { id: true },
        });
        if (!existing) throw error;
        await prisma.splitMember.updateMany({
            where: { id: memberId, accountId: null },
            data: { accountId: existing.id },
        });
        return existing.id;
    }
    // Two postings at once must not create two accounts: the loser keeps the winner's.
    const linked = await prisma.splitMember.updateMany({
        where: { id: memberId, accountId: null },
        data: { accountId: account.id },
    });
    if (linked.count === 0) {
        await prisma.account.delete({ where: { id: account.id } }).catch(() => undefined);
        const fresh = await prisma.splitMember.findUnique({ where: { id: memberId }, select: { accountId: true } });
        return fresh?.accountId ?? account.id;
    }
    return account.id;
}

/** Invite a FinTrack user by email to a group that already exists. */
export async function inviteByEmail(userId: string, groupId: string, email: string) {
    const group = await ownedGroup(userId, groupId);
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const normalised = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email: normalised }, select: { id: true } });
    if (!user) throw new LedgerError(404, 'NO_ACCOUNT', 'No FinTrack account uses that email yet');
    if (user.id === userId) throw new LedgerError(400, 'SELF_INVITE', 'You already own this group');
    const existing = await prisma.splitMember.findFirst({ where: { groupId, userId: user.id } });
    if (existing && existing.status === 'ACTIVE') {
        throw new LedgerError(409, 'ALREADY_MEMBER', 'That person is already in this group');
    }
    await linkOrInvite(userId, owner?.name ?? 'Someone', group.id, { email: normalised });
    return groupDetail(userId, groupId);
}

/** Invitations waiting for this user's answer. */
export async function listInvites(userId: string) {
    const rows = await prisma.splitMember.findMany({
        where: { userId, status: 'INVITED' },
        orderBy: { invitedAt: 'desc' },
        include: {
            group: {
                select: { id: true, name: true, emoji: true, updatedAt: true, user: { select: { name: true } } },
            },
        },
    });
    return rows.map((row) => ({
        memberId: row.id,
        groupId: row.group.id,
        groupName: row.group.name,
        emoji: row.group.emoji,
        invitedByName: row.group.user.name,
        invitedAt: row.invitedAt ?? row.createdAt,
    }));
}

export async function respondToInvite(userId: string, groupId: string, accept: boolean) {
    const member = await prisma.splitMember.findFirst({ where: { groupId, userId, status: 'INVITED' } });
    if (!member) throw new LedgerError(404, 'INVITE_NOT_FOUND', 'No pending invitation for that group');

    await prisma.splitMember.update({
        where: { id: member.id },
        data: { status: accept ? 'ACTIVE' : 'DECLINED', respondedAt: new Date() },
    });

    const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { userId: true, name: true } });
    const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    if (group) {
        const who = me?.name ?? 'Someone';
        await createNotification({
            userId: group.userId,
            type: accept ? 'split_invite_accepted' : 'split_invite_declined',
            title: accept ? `${who} joined ${group.name}` : `${who} declined ${group.name}`,
            body: accept
                ? 'Their shares now post to their own ledger. Check the group’s posting mode.'
                : 'You can invite them again any time.',
            href: '/?tab=shared',
        }).catch(() => undefined);
    }

    if (!accept) return { joined: false as const, groupId };
    return { joined: true as const, group: await groupDetail(userId, groupId) };
}

export async function updateGroup(
    userId: string,
    groupId: string,
    input: { name?: string; emoji?: string | null; postingMode?: PostingMode }
) {
    await ownedGroup(userId, groupId);
    await prisma.splitGroup.update({
        where: { id: groupId },
        data: {
            name: input.name?.trim() || undefined,
            emoji: input.emoji === undefined ? undefined : input.emoji,
            postingMode: input.postingMode ?? undefined,
        },
    });
    return groupDetail(userId, groupId);
}

export async function deleteGroup(userId: string, groupId: string) {
    await ownedGroup(userId, groupId);
    await prisma.splitGroup.delete({ where: { id: groupId } });
}

export async function addMember(userId: string, groupId: string, input: MemberEntry) {
    const group = await ownedGroup(userId, groupId);
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const memberId = await linkOrInvite(userId, owner?.name ?? 'Someone', group.id, input);
    if (memberId) await linkMemberAccount(userId, memberId, input);
    return groupDetail(userId, groupId);
}

/** Owner only: which account in their books tracks this member (or create one). */
export async function setMemberAccount(userId: string, groupId: string, memberId: string, entry: MemberEntry) {
    await ownedGroup(userId, groupId);
    const member = await prisma.splitMember.findFirst({ where: { id: memberId, groupId }, select: { id: true } });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in this group');
    const accountId = await linkMemberAccount(userId, memberId, { ...entry, createAccount: entry.createAccount ?? entry.accountId == null });
    return { accountId };
}

export async function removeMember(userId: string, groupId: string, memberId: string) {
    await ownedGroup(userId, groupId);
    const member = await prisma.splitMember.findFirst({ where: { id: memberId, groupId } });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in this group');
    if (member.isMe || member.userId === userId) {
        throw new LedgerError(400, 'CANNOT_REMOVE_OWNER', 'The group owner cannot be removed');
    }
    const shareCount = await prisma.splitShare.count({ where: { memberId } });
    if (shareCount > 0) {
        throw new LedgerError(
            409,
            'MEMBER_HAS_SHARES',
            'This member is on existing expenses — remove those expenses first'
        );
    }
    await prisma.splitMember.delete({ where: { id: memberId } });
    return groupDetail(userId, groupId);
}

/** The ledger account a member's shares post to; AUTO needs it before it can post for them. */
export async function setPostAccount(userId: string, groupId: string, accountId: number) {
    await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);
    const account = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
    if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account does not exist');
    await prisma.splitMember.update({ where: { id: member.id }, data: { postAccountId: accountId } });
    return groupDetail(userId, groupId);
}

/** Posts one member's share into that member's own ledger and records the entry on their share. */
async function postShareFor(
    userId: string,
    member: { id: string; isMe: boolean },
    expense: {
        id: string;
        groupId: string;
        description: string;
        date: Date;
        category: string | null;
        paidById: string;
        shares: { memberId: string; amountPaise: bigint; transactionId: number | null }[];
    },
    accountId: number | null
) {
    if (expense.shares.find((share) => share.memberId === member.id)?.transactionId) {
        throw new LedgerError(409, 'ALREADY_POSTED', 'This share is already in the ledger');
    }

    // A bill someone else paid never moved this member's bank: it credits that person instead.
    const payer =
        expense.paidById === member.id
            ? null
            : await prisma.splitMember.findUnique({
                  where: { id: expense.paidById },
                  select: { id: true, name: true },
              });
    let creditAccountId: number | null = null;
    if (payer) {
        const owner = await prisma.splitGroup.findUnique({
            where: { id: expense.groupId },
            select: { userId: true },
        });
        creditAccountId = await settlementCounterAccount(userId, owner?.userId ?? '', payer);
    } else {
        const account = accountId
            ? await prisma.account.findFirst({ where: { id: accountId, userId } })
            : null;
        if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account does not exist');
        creditAccountId = account.id;
    }

    const namedExpense = expense.category
        ? await prisma.account.findFirst({
              where: { userId, type: 'EXPENSE', name: { equals: expense.category, mode: 'insensitive' } },
          })
        : null;
    const fallback = namedExpense
        ? null
        : await prisma.account.findFirst({ where: { userId, type: 'EXPENSE' }, orderBy: { id: 'asc' } });
    const toAccountId = namedExpense?.id ?? fallback?.id;
    if (!toAccountId) {
        throw new LedgerError(400, 'NO_EXPENSE_ACCOUNT', 'Add an expense account before posting a share');
    }

    const myShare = expense.shares.find((share) => share.memberId === member.id)!;

    // BE-B8: the ledger entry and the link back to the group expense land together or not at all.
    const posted = await prisma.$transaction(async (tx) => {
        const created = await postTransaction({
            userId,
            description: `Shared: ${expense.description}`,
            date: expense.date,
            source: 'SPLIT',
            sourceId: expense.id,
            lines: [
                { accountId: toAccountId, amount: myShare.amountPaise },
                { accountId: creditAccountId, amount: -myShare.amountPaise },
            ],
            tags: ['split'],
            client: tx,
        });

        // Guard against a concurrent post slipping in between the check and the write.
        const linked = await tx.splitShare.updateMany({
            where: { expenseId: expense.id, memberId: member.id, transactionId: null },
            data: { transactionId: created.id },
        });
        if (linked.count !== 1) throw new LedgerError(409, 'ALREADY_POSTED', 'This share is already in the ledger');
        if (member.isMe) {
            await tx.splitExpense.update({ where: { id: expense.id }, data: { transactionId: created.id } });
        }

        return created;
    });
    // Emit after the transaction commits so event handlers (automations, alerts) see the committed row.
    emitTransactionPosted(posted);
    return { transactionId: posted.id, amountPaise: myShare.amountPaise.toString() };
}

/**
 * The owner's books hold a shared bill as one entry, the way any expense posts: their
 * own share to the expense account. When they paid, every other member's share lands on
 * that person's account and the whole bill leaves the paying account — 200 from HDFC
 * becomes Expense 100, Mr X 100, Bank 200. When someone else paid, their person account
 * is credited instead, which reads as a payable.
 */
export async function postOwnerEntry(ownerId: string, groupId: string, expenseId: string, accountId?: number) {
    const group = await prisma.splitGroup.findFirst({ where: { id: groupId, userId: ownerId } });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    const me = await myMember(groupId, ownerId);
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (expense.status !== 'APPROVED') throw new LedgerError(409, 'NOT_APPROVED', 'This expense is waiting for approval');
    if (expense.transactionId) {
        throw new LedgerError(409, 'ALREADY_POSTED', 'This expense is already in your ledger');
    }

    const iAmPayer = expense.paidById === me.id;
    // Only the person who actually paid needs to say which account the money left.
    if (iAmPayer && !accountId) {
        throw new LedgerError(400, 'NO_ACCOUNT', 'Choose the account the bill was paid from');
    }
    const source = iAmPayer
        ? await prisma.account.findFirst({ where: { id: accountId, userId: ownerId }, select: { id: true } })
        : null;
    if (iAmPayer && !source) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account does not exist');
    const expenseAccountId = await expenseAccountFor(ownerId, expense.categoryAccountId, expense.category);
    const myShare = expense.shares.find((share) => share.memberId === me.id);
    if (!myShare || myShare.amountPaise === 0n) {
        throw new LedgerError(400, 'NOT_INVOLVED', 'You have no share in this expense');
    }

    const lines: { accountId: number; amount: bigint }[] = [
        { accountId: expenseAccountId, amount: myShare.amountPaise },
    ];
    if (iAmPayer) {
        for (const share of expense.shares) {
            if (share.memberId === me.id || share.amountPaise === 0n) continue;
            lines.push({ accountId: await ensurePersonAccount(ownerId, share.memberId), amount: share.amountPaise });
        }
        lines.push({ accountId: source!.id, amount: -expense.amountPaise });
    } else {
        // Someone else fronted the bill: the owner owes them, so their account is credited.
        lines.push({ accountId: await ensurePersonAccount(ownerId, expense.paidById), amount: -myShare.amountPaise });
    }

    const posted = await prisma.$transaction(async (tx) => {
        const created = await postTransaction({
            userId: ownerId,
            description: `Shared: ${expense.description}`,
            date: expense.date,
            source: 'SPLIT',
            sourceId: expense.id,
            lines,
            tags: ['split'],
            client: tx,
        });
        // One entry per expense: a concurrent post loses this race and rolls its transaction back.
        const claimed = await tx.splitExpense.updateMany({
            where: { id: expense.id, transactionId: null },
            data: {
                transactionId: created.id,
                accountId: iAmPayer ? source!.id : expense.accountId,
                categoryAccountId: expenseAccountId,
            },
        });
        if (claimed.count !== 1) throw new LedgerError(409, 'ALREADY_POSTED', 'This expense is already in your ledger');
        await tx.splitShare.updateMany({
            where: { expenseId: expense.id, memberId: me.id, transactionId: null },
            data: { transactionId: created.id },
        });
        return created;
    });
    emitTransactionPosted(posted);
    return { transactionId: posted.id, amountPaise: myShare.amountPaise.toString() };
}

/** The expense account a shared bill debits: the one chosen, else the category, else the first. */
async function expenseAccountFor(userId: string, chosenId: number | null, category: string | null) {
    if (chosenId) {
        const chosen = await prisma.account.findFirst({
            where: { id: chosenId, userId, type: 'EXPENSE' },
            select: { id: true },
        });
        if (chosen) return chosen.id;
    }
    if (category) {
        const named = await prisma.account.findFirst({
            where: { userId, type: 'EXPENSE', name: { equals: category, mode: 'insensitive' } },
            select: { id: true },
        });
        if (named) return named.id;
    }
    const fallback = await prisma.account.findFirst({ where: { userId, type: 'EXPENSE' }, orderBy: { id: 'asc' } });
    if (!fallback) throw new LedgerError(400, 'NO_EXPENSE_ACCOUNT', 'Add an expense account before posting a share');
    return fallback.id;
}

/**
 * Every person the owner books shared spending against, read from the ledger so the
 * Debts screen and the group screen cannot disagree: money they owe reads as a
 * receivable, a negative balance reads as a payable.
 */
export async function personBalances(userId: string): Promise<PersonBalance[]> {
    const members = await prisma.splitMember.findMany({
        where: { group: { userId }, accountId: { not: null }, status: { not: 'DECLINED' } },
        include: { group: { select: { id: true, name: true } } },
    });
    if (members.length === 0) return [];

    const accountIds = [...new Set(members.map((member) => member.accountId!))];
    const [rows, counts] = await Promise.all([
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                accountId: { in: accountIds },
                transaction: { status: 'COMPLETED', deletedAt: null },
            },
            _sum: { amount: true },
        }),
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: {
                accountId: { in: accountIds },
                transaction: { status: 'COMPLETED', deletedAt: null },
            },
            _count: { _all: true },
        }),
    ]);
    const balances = new Map(rows.map((row) => [row.accountId, row._sum.amount ?? 0n]));
    const countMap = new Map(counts.map((row) => [row.accountId, row._count._all]));

    return members.map((member) => {
        const balance = balances.get(member.accountId!) ?? 0n;
        return {
            accountId: member.accountId!,
            memberId: member.id,
            name: member.name,
            email: member.email,
            groupId: member.group.id,
            groupName: member.group.name,
            balancePaise: balance.toString(),
            nature: balance > 0n ? 'RECEIVABLE' : balance < 0n ? 'PAYABLE' : 'SETTLED',
            transactionCount: countMap.get(member.accountId!) ?? 0,
        } as PersonBalance;
    });
}

/** AUTO: every linked member with a posting account gets their share straight away. */
async function autoPost(groupId: string, expenseId: string) {
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!expense) return [];
    const members = await prisma.splitMember.findMany({
        where: { groupId, status: 'ACTIVE', userId: { not: null } },
    });

    const posted: { memberId: string; transactionId: number }[] = [];
    for (const member of members) {
        // The payer's own share is part of the bill they already fronted, not a new entry.
        if (member.id === expense.paidById) continue;
        try {
            const result = await postShareFor(member.userId!, member, expense, member.postAccountId ?? null);
            posted.push({ memberId: member.id, transactionId: result.transactionId });
        } catch {
            // One member's ledger must never block the group: their share simply stays unposted.
        }
    }
    return posted;
}

export async function addExpense(
    userId: string,
    groupId: string,
    input: {
        description: string;
        amountPaise: bigint;
        date?: Date;
        category?: string | null;
        paidById: string;
        memberIds?: string[];
        shares?: { memberId: string; amountPaise: bigint }[];
        /// The account the bill was paid from, in the owner's books.
        accountId?: number | null;
        /// The expense account the owner's share debits.
        categoryAccountId?: number | null;
    }
) {
    const group = await accessibleGroup(userId, groupId);
    const me = await myMember(groupId, userId);
    if (input.amountPaise <= 0n) {
        throw new LedgerError(400, 'INVALID_AMOUNT', 'Amount must be greater than zero');
    }

    const members = await prisma.splitMember.findMany({ where: { groupId, status: 'ACTIVE' } });
    const memberIds = new Set(members.map((member) => member.id));
    if (!memberIds.has(input.paidById)) {
        throw new LedgerError(400, 'UNKNOWN_PAYER', 'Whoever paid must be a member of this group');
    }

    let shares: { memberId: string; amountPaise: bigint }[];
    if (input.shares && input.shares.length > 0) {
        for (const share of input.shares) {
            if (!memberIds.has(share.memberId)) {
                throw new LedgerError(400, 'UNKNOWN_MEMBER', 'A share belongs to someone outside this group');
            }
        }
        const total = input.shares.reduce((sum, share) => sum + share.amountPaise, 0n);
        if (total !== input.amountPaise) {
            throw new LedgerError(
                400,
                'SHARES_DO_NOT_ADD_UP',
                `Shares add up to ${total} but the expense is ${input.amountPaise}`
            );
        }
        shares = input.shares;
    } else {
        const participants = (input.memberIds?.length ? input.memberIds : members.map((m) => m.id)).filter((id) =>
            memberIds.has(id)
        );
        if (participants.length === 0) {
            throw new LedgerError(400, 'NO_PARTICIPANTS', 'Pick at least one person to split with');
        }
        const parts = splitEqually(input.amountPaise, participants.length);
        shares = participants.map((memberId, index) => ({ memberId, amountPaise: parts[index] }));
    }

    const mode = group.postingMode as PostingMode;
    const expense = await prisma.splitExpense.create({
        data: {
            groupId,
            description: input.description.trim(),
            amountPaise: input.amountPaise,
            date: input.date ?? new Date(),
            category: input.category ?? null,
            accountId: input.accountId ?? null,
            categoryAccountId: input.categoryAccountId ?? null,
            paidById: input.paidById,
            status: mode === 'APPROVE' ? 'PENDING' : 'APPROVED',
            shares: { create: shares },
            approvals:
                mode === 'APPROVE'
                    ? {
                          create: members
                              .filter((member) => Boolean(member.userId))
                              .map((member) => ({ memberId: member.id })),
                      }
                    : undefined,
        },
    });
    await prisma.splitGroup.update({ where: { id: groupId }, data: { updatedAt: new Date() } });

    if (mode === 'AUTO') {
        // With a paying account the owner's books take the whole bill at once; without
        // one, every member still posts their own share from the account they chose.
        // The account falls back to the one saved on the payer's membership, the same
        // default every other posting path uses.
        const payingAccountId = expense.paidById === me.id ? input.accountId ?? me.postAccountId ?? null : null;
        if (payingAccountId) {
            await postOwnerEntry(userId, groupId, expense.id, payingAccountId).catch((error) => {
                logger.warn({ err: error, expenseId: expense.id }, 'owner entry did not post; shares still post individually');
            });
        }
        await autoPost(groupId, expense.id);
    }
    if (mode === 'AUTO' || mode === 'DRAFT') {
        for (const member of members) {
            if (!member.userId || member.id === me.id) continue;
            await createNotification({
                userId: member.userId,
                type: 'split_expense',
                title: `New split in ${group.name}: ${expense.description}`,
                body: `${me.name} added ₹${(Number(expense.amountPaise) / 100).toFixed(2)}. Open Shared Splits to view your share.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    }
    if (mode === 'APPROVE') {
        for (const member of members) {
            if (!member.userId || member.id === me.id) continue;
            await createNotification({
                userId: member.userId,
                type: 'split_approval',
                title: `Approve: ${expense.description}`,
                body: `${me.name} added a shared expense to ${group.name}. Approve it to post everyone’s share.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    }

    return expense;
}

export async function deleteExpense(userId: string, groupId: string, expenseId: string) {
    const group = await accessibleGroup(userId, groupId);
    const me = await myMember(groupId, userId);
    const expense = await prisma.splitExpense.findFirst({ where: { id: expenseId, groupId } });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (group.userId !== userId && expense.paidById !== me.id) {
        throw new LedgerError(403, 'NOT_ALLOWED', 'Only the owner or whoever paid can delete this expense');
    }
    const postedShare = await prisma.splitShare.findFirst({ where: { expenseId, transactionId: { not: null } } });
    if (postedShare) {
        throw new LedgerError(
            409,
            'EXPENSE_POSTED',
            'A share of this is already in a ledger — delete that transaction first'
        );
    }
    await prisma.splitExpense.delete({ where: { id: expenseId } });
    return groupDetail(userId, groupId);
}

/** The account in the poster's books that tracks the other person in a settlement. */
async function settlementCounterAccount(
    userId: string,
    ownerId: string,
    member: { id: string; name: string }
): Promise<number> {
    if (ownerId === userId) return ensurePersonAccount(userId, member.id);
    // A joined member's books still need someone to owe: one account per person, matched by name.
    const name = member.name.trim() || 'Shared person';
    const existing = await prisma.account.findFirst({ where: { userId, name }, select: { id: true } });
    if (existing) return existing.id;
    const created = await prisma.account.create({
        data: { userId, name, type: 'ASSET', subType: 'receivable' },
        select: { id: true },
    });
    return created.id;
}

export async function addSettlement(
    userId: string,
    groupId: string,
    input: {
        fromId: string;
        toId: string;
        amountPaise: bigint;
        note?: string | null;
        /** Enter the payment in the books, not just in the group's balances. */
        post?: boolean;
        accountId?: number | null;
    }
) {
    const group = await accessibleGroup(userId, groupId);
    if (input.amountPaise <= 0n) {
        throw new LedgerError(400, 'INVALID_AMOUNT', 'Amount must be greater than zero');
    }
    if (input.fromId === input.toId) {
        throw new LedgerError(400, 'SAME_MEMBER', 'A settlement needs two different people');
    }
    const settlementMembers = await prisma.splitMember.findMany({
        where: { groupId, id: { in: [input.fromId, input.toId] } },
        select: { id: true, name: true, userId: true, isMe: true },
    });
    if (settlementMembers.length !== 2) throw new LedgerError(400, 'UNKNOWN_MEMBER', 'Both people must be in this group');

    const fromMember = settlementMembers.find((m) => m.id === input.fromId)!;
    const toMember = settlementMembers.find((m) => m.id === input.toId)!;
    const isMine = (member: { userId: string | null; isMe: boolean }) =>
        member.userId === userId || (member.isMe && group.userId === userId);
    const iAmReceiver = isMine(toMember);
    const iAmPayer = isMine(fromMember);
    const other = iAmReceiver ? fromMember : toMember;

    // Only the money's own parties can put it in their books, and it needs an account to land in.
    let accountId: number | null = null;
    let counterAccountId: number | null = null;
    if (input.post) {
        if (!iAmPayer && !iAmReceiver) {
            throw new LedgerError(400, 'NOT_INVOLVED', 'Only the person paying or receiving can add this to their books');
        }
        const account = await prisma.account.findFirst({
            where: { id: input.accountId ?? -1, userId, type: { in: ['ASSET', 'LIABILITY'] } },
            select: { id: true },
        });
        if (!account) throw new LedgerError(400, 'ACCOUNT_REQUIRED', 'Pick the account the payment went through');
        accountId = account.id;
        counterAccountId = await settlementCounterAccount(userId, group.userId, other);
    }

    const postedSettlementTx = await prisma.$transaction(async (tx) => {
        const created = await tx.splitSettlement.create({
            data: {
                groupId,
                fromId: input.fromId,
                toId: input.toId,
                amountPaise: input.amountPaise,
                note: input.note ?? null,
                accountId,
            },
        });
        if (!input.post || !accountId || !counterAccountId) return null;

        // Receiving clears what they owe: the bank rises, their account falls. Paying is the mirror.
        const receivedAt = iAmReceiver ? accountId : counterAccountId;
        const paidFrom = iAmReceiver ? counterAccountId : accountId;
        const posted = await postTransaction({
            userId,
            description: `Settled with ${other.name}`,
            date: new Date(),
            source: 'SPLIT',
            sourceId: created.id,
            tags: ['split', 'settlement'],
            lines: [
                { accountId: receivedAt, amount: input.amountPaise },
                { accountId: paidFrom, amount: -input.amountPaise },
            ],
            client: tx,
        });
        await tx.splitSettlement.update({ where: { id: created.id }, data: { transactionId: posted.id } });
        return posted;
    });
    if (postedSettlementTx) emitTransactionPosted(postedSettlementTx);

    const groupInfo = await prisma.splitGroup.findUnique({
        where: { id: groupId },
        select: { name: true },
    });
    const amountLabel = `₹${(Number(input.amountPaise) / 100).toFixed(2)}`;
    const notifiedUsers = new Set<string>([userId]);
    for (const member of settlementMembers) {
        if (!member.userId || notifiedUsers.has(member.userId)) continue;
        notifiedUsers.add(member.userId);
        await createNotification({
            userId: member.userId,
            type: 'split_settlement',
            title: `Settlement recorded in ${groupInfo?.name ?? 'Shared Split'}`,
            body: `${fromMember?.name ?? 'Member'} settled ${amountLabel} with ${toMember?.name ?? 'member'}.`,
            href: '/?tab=shared',
        }).catch(() => undefined);
    }

    return groupDetail(userId, groupId);
}

/** Posts this user's own share — DRAFT groups use this; AUTO has already done it. */
export async function postMyShare(userId: string, groupId: string, expenseId: string, accountId?: number) {
    await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (expense.status !== 'APPROVED') {
        throw new LedgerError(409, 'NOT_APPROVED', 'This expense is waiting for approval');
    }
    if (!expense.shares.some((share) => share.memberId === member.id)) {
        throw new LedgerError(400, 'NOT_INVOLVED', 'You have no share in this expense');
    }
    const target = accountId ?? member.postAccountId ?? null;
    // The owner's books take the whole bill; anyone else posts only their own share. A share
    // someone else fronted never needs an account: it credits that person.
    const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { userId: true } });
    if (group?.userId === userId) {
        return postOwnerEntry(userId, groupId, expenseId, target ?? expense.accountId ?? undefined);
    }
    if (!target && expense.paidById === member.id) {
        throw new LedgerError(400, 'NO_ACCOUNT', 'Choose the account this share should post from');
    }
    return postShareFor(userId, member, expense, target);
}

/** APPROVE groups: one member signs off; when the last one does, every share posts. */
export async function respondToExpense(
    userId: string,
    groupId: string,
    expenseId: string,
    decision: 'APPROVE' | 'REJECT'
) {
    await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { approvals: true },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (expense.status !== 'PENDING') {
        throw new LedgerError(409, 'NOT_PENDING', 'This expense has already been decided');
    }
    const mine = expense.approvals.find((approval) => approval.memberId === member.id);
    if (!mine) throw new LedgerError(403, 'NOT_AN_APPROVER', 'You do not approve expenses in this group');

    await prisma.splitApproval.update({
        where: { id: mine.id },
        data: { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', respondedAt: new Date() },
    });

    const approvals = await prisma.splitApproval.findMany({ where: { expenseId } });
    const rejected = approvals.some((approval) => approval.status === 'REJECTED');
    const approved = approvals.every((approval) => approval.status === 'APPROVED');

    if (rejected) {
        await prisma.splitExpense.update({ where: { id: expenseId }, data: { status: 'REJECTED' } });
    } else if (approved) {
        await prisma.splitExpense.update({ where: { id: expenseId }, data: { status: 'APPROVED' } });
        {
            // The owner's books take the bill; the owner is whoever the group belongs to.
            const payer = await prisma.splitMember.findUnique({
                where: { id: expense.paidById },
                select: { isMe: true },
            });
            const owner = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { userId: true } });
            if (payer?.isMe && owner) {
                const ownerMember = await prisma.splitMember.findFirst({
                    where: { groupId, isMe: true },
                    select: { postAccountId: true },
                });
                const accountId = expense.accountId ?? ownerMember?.postAccountId ?? null;
                if (accountId) {
                    await postOwnerEntry(owner.userId, groupId, expenseId, accountId).catch((error) => {
                        logger.warn({ err: error, expenseId }, 'owner entry did not post after approval');
                    });
                }
            }
        }
        await autoPost(groupId, expenseId);
    }

    const group = await prisma.splitGroup.findUnique({
        where: { id: groupId },
        select: { userId: true, name: true },
    });
    if (group && rejected) {
        await createNotification({
            userId: group.userId,
            type: 'split_approval_rejected',
            title: `${expense.description} was rejected`,
            body: `${member.name} rejected the shared expense in ${group.name}; nothing was posted.`,
            href: '/?tab=shared',
        }).catch(() => undefined);
    }
    return groupDetail(userId, groupId);
}
