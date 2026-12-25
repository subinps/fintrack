import { prisma } from '../lib/prisma';
import { canonicalGmailLocal, findUserByEmail, normalizeEmail } from '../lib/auth-users';
import { removeAttachmentFile } from '../lib/attachment-store';
import { renderAuthEmail } from '../lib/email';
import { resolveApiOrigin, resolveWebOrigin } from '../lib/request-origin';
import { signSplitInviteToken, verifySplitInviteToken } from '../lib/split-invite-token';
import { queueEmail } from './email-queue';
import { allocateByWeights, emitTransactionPosted, LedgerError, postTransaction } from './ledger';
import { createNotification } from './notifications';
import { logger } from '../lib/logger';

export interface InviteOriginOptions {
    apiOrigin?: string;
    webOrigin?: string;
}

/**
 * Phase 8: shared expenses. Balances and settle-up plans are derived on every
 * read from expenses, shares and settlements - nothing is cached, so an edit
 * can never leave a group with stale money.
 *
 * Phase 9: groups span fynd.money accounts. Members invited by email are linked to
 * their user once they accept; every member posts their own share into their own
 * ledger, and the group's posting mode decides when that happens.
 */

export type PostingMode = 'AUTO' | 'DRAFT' | 'APPROVE';
export type MemberStatus = 'ACTIVE' | 'INVITED' | 'DECLINED';
export type SplitEntryType = 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'INCOME';

export interface SplitExpenseAttachment {
    id: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: Date;
    url: string;
    uploadedByMe: boolean;
}

export interface MemberBalance {
    id: string;
    name: string;
    email: string | null;
    isMe: boolean;
    userId: string | null;
    status: MemberStatus;
    invitedAt?: Date | null;
    postAccountId: number | null;
    accountId: number | null;
    myCounterAccountId?: number | null;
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
    myMemberId: string | null;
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

export interface CrossNetHop {
    fromId: string;
    fromName: string;
    viaId: string;
    viaName: string;
    toId: string;
    toName: string;
    amountPaise: string;
}

export interface CrossNetPlan {
    directTransfers: Transfer[];
    netTransfers: Transfer[];
    needsAdjustment: boolean;
    memberNets: { memberId: string; name: string; netPaise: string; breakdown: string }[];
    hops: CrossNetHop[];
    explanation: string[];
    legs: { memberId: string; counterMemberId: string; deltaPaise: bigint }[];
}

const formatInrMinor = (paise: bigint): string => {
    const abs = paise < 0n ? -paise : paise;
    const major = abs / 100n;
    const minor = abs % 100n;
    return `₹${major.toString()}${minor > 0n ? `.${minor.toString().padStart(2, '0')}` : ''}`;
};

/**
 * Computes both direct bilateral payables (`directTransfers`) and component-level
 * simplified net transfers (`netTransfers`), together with step-by-step explanations
 * and zero-sum bilateral adjustment legs per member (`Δ = targetNet - currentNet`).
 */
export function computeCrossNetPlan(
    members: { id: string; name: string }[],
    expenses: {
        paidById: string;
        amountPaise: bigint;
        entryType?: string | null;
        shares: { memberId: string; amountPaise: bigint }[];
    }[],
    settlements: { fromId: string; toId: string; amountPaise: bigint }[],
    adjustments: { legs: { memberId: string; counterMemberId: string; deltaPaise: bigint }[] }[] = []
): CrossNetPlan {
    const ids = members.map((m) => m.id);
    const idSet = new Set(ids);
    const nameOf = new Map(members.map((m) => [m.id, m.name]));

    // ledger[u][v] > 0 means v owes u (u holds receivable from v); < 0 means u owes v.
    const ledger = new Map<string, Map<string, bigint>>();
    for (const id of ids) ledger.set(id, new Map());

    const addSigned = (creditor: string, debtor: string, amount: bigint) => {
        if (creditor === debtor || amount === 0n || !idSet.has(creditor) || !idSet.has(debtor)) return;
        const cMap = ledger.get(creditor)!;
        const dMap = ledger.get(debtor)!;
        cMap.set(debtor, (cMap.get(debtor) ?? 0n) + amount);
        dMap.set(creditor, (dMap.get(creditor) ?? 0n) - amount);
    };

    for (const expense of expenses) {
        const isIncome = expense.entryType === 'INCOME';
        for (const share of expense.shares) {
            if (share.memberId === expense.paidById || share.amountPaise <= 0n) continue;
            if (isIncome) {
                addSigned(share.memberId, expense.paidById, share.amountPaise);
            } else {
                addSigned(expense.paidById, share.memberId, share.amountPaise);
            }
        }
    }

    for (const s of settlements) {
        // Paying from -> to raises `from`'s balance with `to` (less payable / more receivable).
        addSigned(s.fromId, s.toId, s.amountPaise);
    }

    for (const adj of adjustments) {
        for (const leg of adj.legs) {
            if (!idSet.has(leg.memberId) || !idSet.has(leg.counterMemberId) || leg.memberId === leg.counterMemberId) {
                continue;
            }
            const mMap = ledger.get(leg.memberId)!;
            mMap.set(leg.counterMemberId, (mMap.get(leg.counterMemberId) ?? 0n) + leg.deltaPaise);
        }
    }

    // fold absent-member (declined/removed) mediated amounts into the
    // present-present bilateral ledger so cross-net nets match balancesFor.
    {
        const folded = balancesFor(
            members.map((m) => ({ id: m.id, name: m.name, email: null, isMe: false })),
            expenses,
            settlements,
        );
        const targetNet = new Map(folded.map((b) => [b.id, BigInt(b.netPaise)]));
        for (const adj of adjustments) {
            for (const leg of adj.legs) {
                if (idSet.has(leg.memberId) && idSet.has(leg.counterMemberId)) {
                    targetNet.set(leg.memberId, (targetNet.get(leg.memberId) ?? 0n) + leg.deltaPaise);
                }
            }
        }
        const creditors: { id: string; remaining: bigint }[] = [];
        const debtors: { id: string; remaining: bigint }[] = [];
        for (const id of ids) {
            let current = 0n;
            for (const value of ledger.get(id)!.values()) current += value;
            const delta = (targetNet.get(id) ?? 0n) - current;
            if (delta > 0n) creditors.push({ id, remaining: delta });
            else if (delta < 0n) debtors.push({ id, remaining: -delta });
        }
        let ci = 0;
        let di = 0;
        while (ci < creditors.length && di < debtors.length) {
            const amount = creditors[ci].remaining < debtors[di].remaining ? creditors[ci].remaining : debtors[di].remaining;
            addSigned(creditors[ci].id, debtors[di].id, amount);
            creditors[ci].remaining -= amount;
            debtors[di].remaining -= amount;
            if (creditors[ci].remaining === 0n) ci += 1;
            if (debtors[di].remaining === 0n) di += 1;
        }
    }

    const directTransfers: Transfer[] = [];
    for (let i = 0; i < ids.length; i += 1) {
        for (let j = i + 1; j < ids.length; j += 1) {
            const u = ids[i];
            const v = ids[j];
            const val = ledger.get(u)!.get(v) ?? 0n;
            if (val > 0n) {
                directTransfers.push({
                    fromId: v,
                    fromName: nameOf.get(v) ?? 'Member',
                    toId: u,
                    toName: nameOf.get(u) ?? 'Member',
                    amountPaise: val.toString(),
                });
            } else if (val < 0n) {
                directTransfers.push({
                    fromId: u,
                    fromName: nameOf.get(u) ?? 'Member',
                    toId: v,
                    toName: nameOf.get(v) ?? 'Member',
                    amountPaise: (-val).toString(),
                });
            }
        }
    }

    // Connected components over directTransfers so unrelated sub-groups stay independent.
    const adjList = new Map<string, Set<string>>(ids.map((id) => [id, new Set()]));
    for (const t of directTransfers) {
        adjList.get(t.fromId)?.add(t.toId);
        adjList.get(t.toId)?.add(t.fromId);
    }
    const visited = new Set<string>();
    const netTransfers: Transfer[] = [];
    for (const start of ids) {
        if (visited.has(start)) continue;
        const queue = [start];
        const component: string[] = [];
        visited.add(start);
        while (queue.length > 0) {
            const cur = queue.shift()!;
            component.push(cur);
            for (const nxt of adjList.get(cur) ?? []) {
                if (!visited.has(nxt)) {
                    visited.add(nxt);
                    queue.push(nxt);
                }
            }
        }
        if (component.length <= 1) continue;
        const compBalances = component.map((id) => {
            let net = 0n;
            for (const v of ledger.get(id)!.values()) net += v;
            return { id, name: nameOf.get(id) ?? 'Member', netPaise: net };
        });
        netTransfers.push(...settlePlan(compBalances));
    }

    const targetLedger = new Map<string, Map<string, bigint>>(ids.map((id) => [id, new Map()]));
    for (const t of netTransfers) {
        const amt = BigInt(t.amountPaise);
        const cMap = targetLedger.get(t.toId)!;
        const dMap = targetLedger.get(t.fromId)!;
        cMap.set(t.fromId, (cMap.get(t.fromId) ?? 0n) + amt);
        dMap.set(t.toId, (dMap.get(t.toId) ?? 0n) - amt);
    }

    const legs: { memberId: string; counterMemberId: string; deltaPaise: bigint }[] = [];
    for (const u of ids) {
        for (const v of ids) {
            if (u === v) continue;
            const cur = ledger.get(u)!.get(v) ?? 0n;
            const tgt = targetLedger.get(u)!.get(v) ?? 0n;
            const delta = tgt - cur;
            if (delta !== 0n) {
                legs.push({ memberId: u, counterMemberId: v, deltaPaise: delta });
            }
        }
    }

    // Extract step-by-step chain offsets (from -> via -> to) from the excess matrix.
    const work = new Map<string, Map<string, bigint>>(
        ids.map((u) => [u, new Map(ledger.get(u)!.entries())])
    );
    const hops: CrossNetHop[] = [];
    const maxSteps = Math.max(12, ids.length * ids.length);
    for (let step = 0; step < maxSteps; step += 1) {
        let matched = false;
        for (const via of ids) {
            for (const from of ids) {
                if (from === via) continue;
                const curIn = work.get(via)!.get(from) ?? 0n;
                if (curIn <= 0n) continue;
                const tgtIn = targetLedger.get(via)!.get(from) ?? 0n;
                const clampedTgtIn = tgtIn > 0n ? tgtIn : 0n;
                const inExcess = curIn - clampedTgtIn;
                if (inExcess <= 0n) continue;
                for (const to of ids) {
                    if (to === via) continue;
                    const curOut = work.get(to)!.get(via) ?? 0n;
                    if (curOut <= 0n) continue;
                    const tgtOut = targetLedger.get(to)!.get(via) ?? 0n;
                    const clampedTgtOut = tgtOut > 0n ? tgtOut : 0n;
                    const outExcess = curOut - clampedTgtOut;
                    if (outExcess <= 0n) continue;
                    const amt = inExcess < outExcess ? inExcess : outExcess;
                    hops.push({
                        fromId: from,
                        fromName: nameOf.get(from) ?? 'Member',
                        viaId: via,
                        viaName: nameOf.get(via) ?? 'Member',
                        toId: to,
                        toName: nameOf.get(to) ?? 'Member',
                        amountPaise: amt.toString(),
                    });
                    // Reduce from->via by amt, via->to by amt, and shift from->to by amt.
                    work.get(via)!.set(from, (work.get(via)!.get(from) ?? 0n) - amt);
                    work.get(from)!.set(via, (work.get(from)!.get(via) ?? 0n) + amt);
                    work.get(to)!.set(via, (work.get(to)!.get(via) ?? 0n) - amt);
                    work.get(via)!.set(to, (work.get(via)!.get(to) ?? 0n) + amt);
                    work.get(to)!.set(from, (work.get(to)!.get(from) ?? 0n) + amt);
                    work.get(from)!.set(to, (work.get(from)!.get(to) ?? 0n) - amt);
                    matched = true;
                    break;
                }
                if (matched) break;
            }
            if (matched) break;
        }
        if (!matched) break;
    }

    const memberNets = members.map((member) => {
        const parts: string[] = [];
        let net = 0n;
        for (const other of members) {
            if (other.id === member.id) continue;
            const bal = ledger.get(member.id)!.get(other.id) ?? 0n;
            if (bal === 0n) continue;
            net += bal;
            parts.push(
                bal > 0n
                    ? `+${formatInrMinor(bal)} from ${other.name}`
                    : `−${formatInrMinor(-bal)} to ${other.name}`
            );
        }
        const netLabel = net > 0n ? `+${formatInrMinor(net)} gets back` : net < 0n ? `−${formatInrMinor(-net)} owes` : '₹0 even';
        const breakdown = parts.length > 0 ? `${parts.join(' ')} = ${netLabel}` : 'Even (₹0)';
        return {
            memberId: member.id,
            name: member.name,
            netPaise: net.toString(),
            breakdown,
        };
    });

    const explanation: string[] = [];
    if (directTransfers.length > 0 && legs.length > 0) {
        explanation.push(
            `Direct balances: ${directTransfers
                .map((t) => `${t.fromName} owes ${t.toName} ${formatInrMinor(BigInt(t.amountPaise))}`)
                .join('; ')}.`
        );
        for (const hop of hops) {
            if (hop.fromId === hop.toId) {
                explanation.push(
                    `Mutual loop through ${hop.viaName} cancels ${formatInrMinor(BigInt(hop.amountPaise))} for ${hop.fromName}.`
                );
            } else {
                explanation.push(
                    `${hop.fromName} owed ${hop.viaName} and ${hop.viaName} owed ${hop.toName} → ${formatInrMinor(
                        BigInt(hop.amountPaise)
                    )} offsets via ${hop.viaName}, so ${hop.fromName} pays ${hop.toName} directly.`
                );
            }
        }
        if (hops.length === 0) {
            explanation.push(
                `Cross-netting consolidates ${directTransfers.length} direct payments into ${netTransfers.length} net transfers while preserving each member's net total.`
            );
        }
        if (netTransfers.length > 0) {
            explanation.push(
                `Resulting net plan: ${netTransfers
                    .map((t) => `${t.fromName} pays ${t.toName} ${formatInrMinor(BigInt(t.amountPaise))}`)
                    .join('; ')}.`
            );
        } else {
            explanation.push('All balances cancel out cleanly - zero payments needed.');
        }
    }

    return {
        directTransfers,
        netTransfers,
        needsAdjustment: legs.length > 0,
        memberNets,
        hops,
        explanation,
        legs,
    };
}

const toBig = (value: bigint | string | number): bigint => BigInt(value as bigint);

export function splitEqually(amountPaise: bigint, count: number): bigint[] {
    if (count <= 0) return [];
    // Sign-aware largest-remainder via the ledger allocator: negative
    // totals distribute their remainder too, so shares always sum exactly.
    return allocateByWeights(amountPaise, Array.from({ length: count }, () => 1));
}

/** scale existing (possibly custom) shares proportionally to a new total. */
export function scaleSharesProportionally(existing: bigint[], newTotal: bigint): bigint[] {
    if (existing.length === 0) return [];
    const weights = existing.map((v) => Number(v < 0n ? -v : v));
    if (weights.every((w) => w === 0)) return splitEqually(newTotal, existing.length);
    return allocateByWeights(newTotal, weights);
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
    expenses: {
        paidById: string;
        amountPaise: bigint;
        entryType?: string | null;
        shares: { memberId: string; amountPaise: bigint }[];
    }[],
    settlements: { fromId: string; toId: string; amountPaise: bigint }[]
): MemberBalance[] {
    const rows = new Map(
        members.map((member) => [member.id, { ...member, paid: 0n, owed: 0n, sent: 0n, received: 0n }])
    );

    // members absent from `members` (declined/removed) still appear in
    // expenses and settlements. Track them as phantom rows, then fold each
    // phantom's net into the present members they interacted with (the
    // payer-absorbs leg), so Σ present nets is always exactly zero.
    type Phantom = { paid: bigint; owed: bigint; sent: bigint; received: bigint; weights: Map<string, bigint> };
    const phantoms = new Map<string, Phantom>();
    const phantomFor = (id: string): Phantom => {
        let phantom = phantoms.get(id);
        if (!phantom) {
            phantom = { paid: 0n, owed: 0n, sent: 0n, received: 0n, weights: new Map() };
            phantoms.set(id, phantom);
        }
        return phantom;
    };
    const addWeight = (phantom: Phantom, presentId: string, amount: bigint) => {
        if (amount === 0n || !rows.has(presentId)) return;
        const magnitude = amount < 0n ? -amount : amount;
        phantom.weights.set(presentId, (phantom.weights.get(presentId) ?? 0n) + magnitude);
    };

    for (const expense of expenses) {
        const isIncome = expense.entryType === 'INCOME';
        const payer = rows.get(expense.paidById);
        const payerPhantom = payer ? null : phantomFor(expense.paidById);
        if (isIncome) {
            if (payer) payer.owed += expense.amountPaise;
            else if (payerPhantom) payerPhantom.owed += expense.amountPaise;
            for (const share of expense.shares) {
                const row = rows.get(share.memberId);
                if (row) {
                    row.paid += share.amountPaise;
                    if (payerPhantom) addWeight(payerPhantom, share.memberId, share.amountPaise);
                } else {
                    const phantom = phantomFor(share.memberId);
                    phantom.paid += share.amountPaise;
                    addWeight(phantom, expense.paidById, share.amountPaise);
                }
            }
        } else {
            if (payer) payer.paid += expense.amountPaise;
            else if (payerPhantom) payerPhantom.paid += expense.amountPaise;
            for (const share of expense.shares) {
                const row = rows.get(share.memberId);
                if (row) {
                    row.owed += share.amountPaise;
                    if (payerPhantom) addWeight(payerPhantom, share.memberId, share.amountPaise);
                } else {
                    const phantom = phantomFor(share.memberId);
                    phantom.owed += share.amountPaise;
                    addWeight(phantom, expense.paidById, share.amountPaise);
                }
            }
        }
    }
    for (const settlement of settlements) {
        const from = rows.get(settlement.fromId);
        const to = rows.get(settlement.toId);
        if (from) from.sent += settlement.amountPaise;
        else {
            const phantom = phantomFor(settlement.fromId);
            phantom.sent += settlement.amountPaise;
            addWeight(phantom, settlement.toId, settlement.amountPaise);
        }
        if (to) to.received += settlement.amountPaise;
        else {
            const phantom = phantomFor(settlement.toId);
            phantom.received += settlement.amountPaise;
            addWeight(phantom, settlement.fromId, settlement.amountPaise);
        }
    }

    for (const phantom of phantoms.values()) {
        const phantomNet = phantom.paid - phantom.owed + phantom.sent - phantom.received;
        if (phantomNet === 0n || members.length === 0) continue;
        const weightEntries = [...phantom.weights.entries()].filter(([id]) => rows.has(id));
        const targets = weightEntries.length > 0 ? weightEntries.map(([id]) => id) : members.map((m) => m.id);
        const weights = weightEntries.length > 0 ? weightEntries.map(([, w]) => Number(w)) : targets.map(() => 1);
        const deltas = allocateByWeights(phantomNet, weights);
        targets.forEach((id, index) => {
            rows.get(id)!.owed -= deltas[index];
        });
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
            invitedAt: (member as { invitedAt?: Date | null }).invitedAt ?? null,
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
    const group = await prisma.splitGroup.findFirst({ where: { id: groupId, userId, deletedAt: null } });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    return group;
}

/** Anything an accepted member may read or add to. */
async function accessibleGroup(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({
        where: { id: groupId, deletedAt: null, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
    });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    return group;
}

/** This user's own row in the group - the one their shares and posts belong to. */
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
        where: { deletedAt: null, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
        orderBy: { updatedAt: 'desc' },
        select: {
            id: true,
            name: true,
            emoji: true,
            postingMode: true,
            userId: true,
            updatedAt: true,
            members: {
                where: { status: { not: 'DECLINED' } },
                select: { id: true, name: true, email: true, status: true, userId: true, isMe: true, postAccountId: true, accountId: true, invitedAt: true },
            },
            expenses: {
                where: { status: 'APPROVED' },
                select: {
                    paidById: true,
                    amountPaise: true,
                    shares: { select: { memberId: true, amountPaise: true } },
                },
            },
            settlements: { select: { fromId: true, toId: true, amountPaise: true } },
        },
    });

    return groups.map((group) => {
        const balances = balancesFor(group.members, group.expenses, group.settlements);
        const mine =
            balances.find((member) => member.userId === userId) ??
            (group.userId === userId ? balances.find((member) => member.isMe) : undefined);
        return {
            id: group.id,
            name: group.name,
            emoji: group.emoji,
            postingMode: group.postingMode as PostingMode,
            isOwner: group.userId === userId,
            memberCount: group.members.length,
            expenseCount: group.expenses.length,
            totalPaise: group.expenses.reduce((sum, expense) => sum + expense.amountPaise, 0n).toString(),
            myNetPaise: mine?.netPaise ?? '0',
            updatedAt: group.updatedAt,
        };
    });
}

export async function groupDetail(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({
        where: { id: groupId, deletedAt: null, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
        include: {
            user: { select: { name: true } },
            members: { where: { status: { not: 'DECLINED' } }, orderBy: { createdAt: 'asc' } },
            expenses: {
                include: { shares: true, paidBy: true, approvals: true },
                orderBy: { date: 'desc' },
            },
            settlements: { orderBy: { date: 'desc' } },
            adjustments: {
                include: { legs: true, entries: true },
                orderBy: { date: 'desc' },
            },
        },
    });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');

    // Only approved spending moves balances: pending or rejected expenses are not owed by anyone.
    const counted = group.expenses.filter((expense) => expense.status === 'APPROVED');
    // Include every non-declined member (ACTIVE and INVITED) so the owner/members can record
    // shared bills in their own books right away; invitees still cannot open the group or post
    // to their own ledger until they accept the invitation.
    const countingMembers = group.members;
    const balances = balancesFor(countingMembers, counted, group.settlements);
    const mine =
        group.members.find((member) => member.userId === userId) ??
        (group.userId === userId ? group.members.find((member) => member.isMe) : undefined);
    const displayNameFor = (member: { name: string; isMe: boolean }) =>
        member.isMe && member.name === 'You' ? group.user.name : member.name;
    const namedForPlan = countingMembers.map((m) => ({ id: m.id, name: displayNameFor(m) }));
    const groupAdjustments = group.adjustments ?? [];
    const crossNetPlan = computeCrossNetPlan(namedForPlan, counted, group.settlements, groupAdjustments);
    const transfers = group.crossNetEnabled ? crossNetPlan.netTransfers : crossNetPlan.directTransfers;
    const myCounterRows = await prisma.splitCounterAccount.findMany({
        where: { userId, groupId },
        select: { memberId: true, accountId: true },
    });
    const myCounterMap = new Map(myCounterRows.map((row) => [row.memberId, row.accountId]));
    // Rows created before the owner's name was stored read “You” for everyone; show who owns the group,
    // and compute `isMe` relative to the current viewer (`mine`) instead of leaking the owner's DB flag.
    const named = balances.map((member) => {
        const displayName = member.isMe && member.name === 'You' ? group.user.name : member.name;
        const counterId =
            group.userId === userId
                ? (member.accountId ?? myCounterMap.get(member.id) ?? null)
                : (myCounterMap.get(member.id) ?? null);
        return {
            ...member,
            isMe: mine ? member.id === mine.id : false,
            name: displayName,
            myCounterAccountId: counterId,
        };
    });

    const settlementTxIds = group.settlements.flatMap((settlement) =>
        [settlement.transactionId, settlement.counterTransactionId].filter((id): id is number => id != null)
    );
    const adjustmentTxIds = groupAdjustments.flatMap((adj) =>
        adj.entries.map((entry) => entry.transactionId).filter((id): id is number => id != null)
    );
    const lookupTxIds = [...new Set([...settlementTxIds, ...adjustmentTxIds])];
    const myValidTxs = lookupTxIds.length
        ? await prisma.transaction.findMany({
              where: { userId, id: { in: lookupTxIds }, status: { not: 'VOIDED' }, deletedAt: null },
              select: { id: true },
          })
        : [];
    const myValidTxSet = new Set(myValidTxs.map((tx) => tx.id));

    const expenseIds = group.expenses.map((expense) => expense.id);
    const expenseAttachmentRows = expenseIds.length
        ? await prisma.attachment.findMany({
              where: { splitExpenseId: { in: expenseIds } },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              select: {
                  id: true,
                  userId: true,
                  splitExpenseId: true,
                  filename: true,
                  mimeType: true,
                  sizeBytes: true,
                  createdAt: true,
              },
          })
        : [];
    const attachmentsByExpense = new Map<string, SplitExpenseAttachment[]>();
    for (const row of expenseAttachmentRows) {
        if (!row.splitExpenseId) continue;
        const list = attachmentsByExpense.get(row.splitExpenseId) ?? [];
        list.push({
            id: row.id,
            filename: row.filename,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            createdAt: row.createdAt,
            url: `/api/attachments/${row.id}/file`,
            uploadedByMe: row.userId === userId,
        });
        attachmentsByExpense.set(row.splitExpenseId, list);
    }

    return {
        id: group.id,
        name: group.name,
        emoji: group.emoji,
        postingMode: group.postingMode as PostingMode,
        crossNetEnabled: Boolean(group.crossNetEnabled),
        isOwner: group.userId === userId,
        myMemberId: mine?.id ?? null,
        myPostAccountId: mine?.postAccountId ?? null,
        members: named,
        invited: group.members
            .filter((member) => member.status === 'INVITED')
            .map((member) => ({ id: member.id, name: displayNameFor(member), email: member.email })),
        transfers,
        totalPaise: counted.reduce((sum, expense) => sum + expense.amountPaise, 0n).toString(),
        expenses: group.expenses.map((expense) => {
            const myShare = mine ? expense.shares.find((share) => share.memberId === mine.id) : undefined;
            const myTxId = myShare?.transactionId ?? (group.userId === userId ? expense.transactionId : null);
            return {
                id: expense.id,
                entryType: (expense.entryType as SplitEntryType) ?? 'EXPENSE',
                description: expense.description,
                amountPaise: expense.amountPaise.toString(),
                date: expense.date,
                category: expense.category,
                accountId: expense.accountId,
                categoryAccountId: expense.categoryAccountId,
                paidById: expense.paidById,
                paidByName: displayNameFor(expense.paidBy),
                status: expense.status as 'PENDING' | 'APPROVED' | 'REJECTED',
                transactionId: expense.transactionId,
                myShareTransactionId: myTxId,
                mySharePaise: myShare?.amountPaise.toString() ?? null,
                myShareSharedForBooks: myShare ? myShare.shareForBooks : true,
                attachments: attachmentsByExpense.get(expense.id) ?? [],
                approvals: expense.approvals.map((approval) => ({
                    memberId: approval.memberId,
                    status: approval.status,
                })),
                shares: expense.shares.map((share) => ({
                    memberId: share.memberId,
                    amountPaise: share.amountPaise.toString(),
                    transactionId: share.transactionId,
                    shareForBooks: share.shareForBooks,
                })),
            };
        }),
        settlements: group.settlements.map((settlement) => {
            const myTxId =
                settlement.transactionId && myValidTxSet.has(settlement.transactionId)
                    ? settlement.transactionId
                    : settlement.counterTransactionId && myValidTxSet.has(settlement.counterTransactionId)
                      ? settlement.counterTransactionId
                      : null;
            const iAmInvolved = Boolean(mine && (settlement.fromId === mine.id || settlement.toId === mine.id));
            return {
                id: settlement.id,
                fromId: settlement.fromId,
                toId: settlement.toId,
                amountPaise: settlement.amountPaise.toString(),
                date: settlement.date,
                note: settlement.note,
                accountId: settlement.accountId,
                transactionId: settlement.transactionId,
                myTransactionId: myTxId,
                canPostToBooks: iAmInvolved && myTxId === null,
            };
        }),
        crossNet:
            group.crossNetEnabled || groupAdjustments.length > 0
                ? {
                      enabled: Boolean(group.crossNetEnabled),
                      needsAdjustment: Boolean(group.crossNetEnabled) && crossNetPlan.needsAdjustment,
                      directTransfers: crossNetPlan.directTransfers,
                      netTransfers: crossNetPlan.netTransfers,
                      memberNets: crossNetPlan.memberNets,
                      hops: crossNetPlan.hops,
                      explanation: crossNetPlan.explanation,
                      myAdjustmentLines: mine
                          ? crossNetPlan.legs
                                .filter((leg) => leg.memberId === mine.id)
                                .map((leg) => ({
                                    counterMemberId: leg.counterMemberId,
                                    counterMemberName:
                                        namedForPlan.find((m) => m.id === leg.counterMemberId)?.name ?? 'Member',
                                    deltaPaise: leg.deltaPaise.toString(),
                                }))
                          : [],
                      appliedAdjustments: groupAdjustments.map((adj) => {
                          const myEntry = mine ? adj.entries.find((e) => e.memberId === mine.id) : undefined;
                          const myTxId =
                              myEntry?.transactionId && myValidTxSet.has(myEntry.transactionId)
                                  ? myEntry.transactionId
                                  : null;
                          const myLegs = mine
                              ? adj.legs
                                    .filter((l) => l.memberId === mine.id && l.deltaPaise !== 0n)
                                    .map((l) => ({
                                        counterMemberId: l.counterMemberId,
                                        counterMemberName:
                                            namedForPlan.find((m) => m.id === l.counterMemberId)?.name ?? 'Member',
                                        deltaPaise: l.deltaPaise.toString(),
                                    }))
                              : [];
                          return {
                              id: adj.id,
                              date: adj.date,
                              note: adj.note,
                              explanation: adj.explanation,
                              hops: (adj.hopsJson as CrossNetHop[] | null) ?? [],
                              myLines: myLegs,
                              myTransactionId: myTxId,
                              canPostToBooks: myLegs.length > 0 && myTxId === null,
                          };
                      }),
                  }
                : null,
    };
}

async function notifyInvite(
    userId: string,
    groupId: string,
    memberId: string,
    groupName: string,
    inviterName: string,
    origins?: InviteOriginOptions,
    sharedExpenseCount = 0,
) {
    const sharedNote =
        sharedExpenseCount > 0
            ? ` ${sharedExpenseCount} existing shared ${sharedExpenseCount === 1 ? 'expense is' : 'expenses are'} ready to add to your books.`
            : '';

    await createNotification({
        userId,
        type: 'split_invite',
        title: `Invitation to ${groupName}`,
        body: `${inviterName} invited you to share expenses in “${groupName}”. Accept to join the group.${sharedNote}`,
        href: '/?tab=shared',
        email: false,
    }).catch(() => undefined);

    try {
        const recipient = await prisma.user.findUnique({
            where: { id: userId },
            select: { email: true, name: true },
        });
        if (!recipient?.email) return;

        const token = signSplitInviteToken({ groupId, memberId, userId });
        const apiBase = (origins?.apiOrigin || resolveApiOrigin()).replace(/\/+$/, '');
        const acceptUrl = `${apiBase}/api/splits/invites/accept?token=${encodeURIComponent(token)}`;
        const paragraphs = [
            `${inviterName} invited you to join the shared expense group “${groupName}” on fynd.money.`,
            ...(sharedExpenseCount > 0
                ? [
                      `${sharedExpenseCount} existing shared ${sharedExpenseCount === 1 ? 'expense has' : 'expenses have'} been shared with you so you can review and add them to your own books once you join.`,
                  ]
                : []),
            'Click the button below to accept the invitation immediately, or respond inside the fynd.money web or mobile app.',
        ];

        const html = renderAuthEmail({
            badge: 'Shared group invite',
            preheader: `${inviterName} invited you to ${groupName} on fynd.money.`,
            title: `Join “${groupName}” on fynd.money`,
            greeting: `Hi ${recipient.name || 'there'},`,
            paragraphs,
            buttonText: 'Accept Invitation',
            buttonUrl: acceptUrl,
            expiryNotice: 'This acceptance link expires in 7 days.',
            securityNote: 'You received this because a fynd.money member added your email to a shared expense group.',
        });

        await queueEmail(recipient.email, `${inviterName} invited you to ${groupName} on fynd.money`, html);
    } catch (err) {
        logger.warn({ err, userId, groupId }, 'Failed to send split invite email');
    }
}

async function sendJoinFyndInviteEmail(
    email: string,
    recipientName: string,
    groupName: string,
    inviterName: string,
    origins?: InviteOriginOptions,
) {
    try {
        const webBase = (origins?.webOrigin || resolveWebOrigin()).replace(/\/+$/, '');
        const registerUrl = `${webBase}/login?mode=register&email=${encodeURIComponent(email)}`;
        const html = renderAuthEmail({
            badge: 'fynd.money invitation',
            preheader: `${inviterName} invited you to join fynd.money and split expenses in “${groupName}”.`,
            title: `Join fynd.money for “${groupName}”`,
            greeting: `Hi ${recipientName || 'there'},`,
            paragraphs: [
                `${inviterName} added your email (${email}) to the shared group “${groupName}” on fynd.money, but you do not have a fynd.money account yet.`,
                'Create and verify a fynd.money account using this same email address (or sign in with Google). Once you join, your group invitation to accept will be waiting in Shared Splits.',
            ],
            buttonText: 'Join fynd.money',
            buttonUrl: registerUrl,
            expiryNotice: 'Sign up with this exact email address so the group invitation links automatically.',
            securityNote: 'You received this because a fynd.money member added your email to a shared expense group.',
        });

        await queueEmail(email, `${inviterName} invited you to join fynd.money (${groupName})`, html);
    } catch (err) {
        logger.warn({ err, email, groupName }, 'Failed to send fynd.money signup invite email');
    }
}

/**
 * Adds a member: an existing fynd.money user is invited (linked, notified by mail and in
 * the app) and counts nothing until they accept; an unregistered email stays tracked on the
 * group and receives an email to join fynd.money first, then automatically receives the group
 * invitation once their account is created/verified.
 */
async function linkOrInvite(
    ownerId: string,
    ownerName: string,
    groupId: string,
    entry: { name?: string; email?: string | null },
    origins?: InviteOriginOptions,
) {
    const email = entry.email?.trim().toLowerCase() ?? null;
    const matchedUser = email ? await findUserByEmail(email) : null;
    const user = matchedUser
        ? { id: matchedUser.id, name: matchedUser.name, email: matchedUser.email }
        : null;

    const groupRecord = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { name: true, postingMode: true } });
    if (groupRecord?.postingMode === 'APPROVE' && !user) {
        throw new LedgerError(
            400,
            'APPROVE_REQUIRES_FYND_USERS',
            'Approve-first mode only supports registered fynd.money users. Switch to Draft or Auto-post mode to add offline or unregistered people.',
        );
    }

    if (user && user.id !== ownerId) {
        const existing = await prisma.splitMember.findFirst({ where: { groupId, userId: user.id } });
        if (existing) {
            if (existing.status === 'DECLINED' || existing.status === 'INVITED') {
                await prisma.splitMember.update({
                    where: { id: existing.id },
                    data: { status: 'INVITED', invitedAt: new Date(), respondedAt: null },
                });
                await notifyInvite(user.id, groupId, existing.id, groupRecord?.name ?? 'a group', ownerName, origins);
            }
            return existing.id;
        }
        const created = await prisma.splitMember.create({
            data: {
                groupId,
                name: entry.name?.trim() || user.name,
                email: user.email,
                userId: user.id,
                status: 'INVITED',
                invitedAt: new Date(),
            },
        });
        await notifyInvite(user.id, groupId, created.id, groupRecord?.name ?? 'a group', ownerName, origins);
        return created.id;
    }

    const fallbackName = entry.name?.trim() || (email ? email.split('@')[0] : '');
    if (!fallbackName && !email) return null;

    if (email) {
        const gmailCanon = canonicalGmailLocal(email);
        const unclaimed = await prisma.splitMember.findMany({
            where: { groupId, userId: null, email: { not: null } },
        });
        const existingByEmail = unclaimed.find((member) => {
            if (!member.email) return false;
            const norm = normalizeEmail(member.email);
            if (norm === email) return true;
            return gmailCanon ? canonicalGmailLocal(norm) === gmailCanon : false;
        });
        const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { name: true } });
        if (existingByEmail) {
            await prisma.splitMember.update({
                where: { id: existingByEmail.id },
                data: { status: 'ACTIVE', invitedAt: new Date(), respondedAt: null },
            });
            await sendJoinFyndInviteEmail(
                email,
                existingByEmail.name,
                group?.name ?? 'a group',
                ownerName,
                origins,
            );
            return existingByEmail.id;
        }

        const created = await prisma.splitMember.create({
            data: {
                groupId,
                name: fallbackName || email,
                email,
                invitedAt: new Date(),
            },
        });
        await sendJoinFyndInviteEmail(email, created.name, group?.name ?? 'a group', ownerName, origins);
        return created.id;
    }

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
        crossNetEnabled?: boolean;
        members?: MemberEntry[];
    },
    origins?: InviteOriginOptions,
) {
    const requestedMode = input.postingMode ?? 'DRAFT';
    if (requestedMode === 'APPROVE') {
        for (const entry of input.members ?? []) {
            const email = entry.email?.trim().toLowerCase() ?? '';
            const matchedUser = email ? await findUserByEmail(email) : null;
            if (!matchedUser) {
                throw new LedgerError(
                    400,
                    'APPROVE_REQUIRES_FYND_USERS',
                    'Approve-first mode requires every member to have a registered fynd.money account. Invite registered users by email or choose Draft / Auto-post mode.',
                );
            }
        }
    }

    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const created = await prisma.splitGroup.create({
        data: {
            userId,
            name: input.name.trim(),
            emoji: input.emoji ?? null,
            postingMode: input.postingMode ?? 'DRAFT',
            crossNetEnabled: Boolean(input.crossNetEnabled),
            members: { create: [{ name: owner?.name ?? 'Owner', isMe: true, userId }] },
        },
    });

    for (const entry of input.members ?? []) {
        const memberId = await linkOrInvite(userId, owner?.name ?? 'Someone', created.id, entry, origins);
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
            where: { id: entry.accountId, userId: ownerId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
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
    if (member.accountId) {
        const linked = await prisma.account.findFirst({ where: { id: member.accountId, userId: ownerId, deletedAt: null }, select: { id: true } });
        if (linked) return linked.id;
        await prisma.splitMember.updateMany({ where: { id: memberId, accountId: member.accountId }, data: { accountId: null } });
    }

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
            where: { userId: ownerId, deletedAt: null, type: 'ASSET', name: { equals: member.name, mode: 'insensitive' } },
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

/**
 * Invite a person by email to an existing group. If they already have a fynd.money account,
 * sends a group invitation right away; otherwise emails them an invitation to join fynd.money
 * first and converts the entry into a group invitation once they verify/sign in.
 */
export async function inviteByEmail(userId: string, groupId: string, email: string, origins?: InviteOriginOptions) {
    const group = await ownedGroup(userId, groupId);
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    const normalised = normalizeEmail(email);
    const user = await findUserByEmail(normalised);
    if (user) {
        if (user.id === userId) throw new LedgerError(400, 'SELF_INVITE', 'You already own this group');
        const existing = await prisma.splitMember.findFirst({ where: { groupId, userId: user.id } });
        if (existing && existing.status === 'ACTIVE') {
            throw new LedgerError(409, 'ALREADY_MEMBER', 'That person is already in this group');
        }
    } else if (owner?.email && normalizeEmail(owner.email) === normalised) {
        throw new LedgerError(400, 'SELF_INVITE', 'You already own this group');
    }
    await linkOrInvite(userId, owner?.name ?? 'Someone', group.id, { email: normalised }, origins);
    const detail = await groupDetail(userId, groupId);
    return {
        ...detail,
        inviteStatus: user ? ('group_invite_sent' as const) : ('fynd_invite_sent' as const),
        invitedEmail: user?.email ?? normalised,
    };
}

/**
 * When a user finishes creating or verifying their fynd.money account, promote any pending
 * SplitMember rows targeting their email into real group invitations and notify them.
 */
export async function claimPendingSplitInvitesForUser(
    userId: string,
    rawEmail: string,
    origins?: InviteOriginOptions,
    options?: { requireVerified?: boolean; skipEmail?: boolean },
): Promise<number> {
    const normalized = normalizeEmail(rawEmail);
    if (!normalized) return 0;
    if (options?.requireVerified) {
        const userRecord = await prisma.user.findUnique({
            where: { id: userId },
            select: { isVerified: true },
        });
        if (!userRecord?.isVerified) return 0;
    }
    const gmailCanonical = canonicalGmailLocal(normalized);

    const pendingMembers = await prisma.splitMember.findMany({
        where: {
            userId: null,
            status: { not: 'DECLINED' },
            email: { not: null },
            group: { userId: { not: userId } },
        },
        include: {
            group: {
                select: {
                    id: true,
                    name: true,
                    user: { select: { name: true } },
                },
            },
        },
    });

    const matches = pendingMembers.filter((member) => {
        if (!member.email) return false;
        const memberNorm = normalizeEmail(member.email);
        if (memberNorm === normalized) return true;
        if (gmailCanonical) {
            const memberGmail = canonicalGmailLocal(memberNorm);
            return memberGmail !== null && memberGmail === gmailCanonical;
        }
        return false;
    });

    let claimed = 0;
    for (const member of matches) {
        const alreadyInGroup = await prisma.splitMember.findFirst({
            where: { groupId: member.groupId, userId, id: { not: member.id } },
            select: { id: true },
        });
        if (alreadyInGroup) continue;

        await prisma.splitMember.update({
            where: { id: member.id },
            data: {
                userId,
                email: normalized,
                status: 'INVITED',
                invitedAt: new Date(),
                respondedAt: null,
            },
        });

        const sharedCount = await prisma.splitShare.count({
            where: { memberId: member.id, shareForBooks: true, transactionId: null },
        });
        if (options?.skipEmail) {
            const sharedNote =
                sharedCount > 0
                    ? ` ${sharedCount} existing shared ${sharedCount === 1 ? 'expense is' : 'expenses are'} ready to add to your books.`
                    : '';
            await createNotification({
                userId,
                type: 'split_invite',
                title: `Invitation to ${member.group.name}`,
                body: `${member.group.user?.name ?? 'Someone'} invited you to share expenses in “${member.group.name}”. Accept to join the group.${sharedNote}`,
                href: '/?tab=shared',
                email: false,
            }).catch(() => undefined);
        } else {
            await notifyInvite(
                userId,
                member.groupId,
                member.id,
                member.group.name,
                member.group.user?.name ?? 'Someone',
                origins,
                sharedCount,
            );
        }
        claimed += 1;
    }

    return claimed;
}

/** Invitations waiting for this user's answer. */
export async function listInvites(userId: string) {
    // Safety net: ensure any pending pre-signup invites for this verified email are linked
    // even if a previous claim hook failed or the user verified/logged in before invites were sent.
    const selfUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, isVerified: true },
    });
    if (selfUser?.isVerified && selfUser.email) {
        await claimPendingSplitInvitesForUser(userId, selfUser.email, undefined, { skipEmail: true }).catch(() => 0);
    }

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

    if (accept) {
        // Ensure any still-pending APPROVE expenses created before acceptance include this member.
        const pendingExpenses = await prisma.splitExpense.findMany({
            where: { groupId, status: 'PENDING' },
            select: { id: true },
        });
        for (const pendingExp of pendingExpenses) {
            await prisma.splitApproval
                .upsert({
                    where: { expenseId_memberId: { expenseId: pendingExp.id, memberId: member.id } },
                    create: { expenseId: pendingExp.id, memberId: member.id, status: 'PENDING' },
                    update: {},
                })
                .catch(() => undefined);
        }
    } else {
        await finalizePendingApprovalsAfterMemberDeparture(groupId, member.id);
    }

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
    const unpostedSharedCount = await prisma.splitShare.count({
        where: {
            memberId: member.id,
            shareForBooks: true,
            transactionId: null,
            expense: { status: 'APPROVED' },
        },
    });
    return { joined: true as const, unpostedSharedCount, group: await groupDetail(userId, groupId) };
}

export async function peekInviteByToken(token: string): Promise<{
    status: 'pending' | 'accepted' | 'already_accepted' | 'declined' | 'expired' | 'invalid';
    groupName?: string;
    groupId?: string;
}> {
    const payload = verifySplitInviteToken(token);
    if (!payload) return { status: 'invalid' };
    const member = await prisma.splitMember.findFirst({
        where: { id: payload.memberId, groupId: payload.groupId, userId: payload.userId },
        include: { group: { select: { id: true, name: true } } },
    });
    if (!member) return { status: 'invalid' };
    if (member.status === 'ACTIVE') return { status: 'already_accepted', groupName: member.group.name, groupId: member.groupId };
    if (member.status === 'DECLINED') return { status: 'declined', groupName: member.group.name, groupId: member.groupId };
    return { status: 'pending', groupName: member.group.name, groupId: member.groupId };
}

export async function respondToInviteByToken(token: string, accept: boolean): Promise<{
    status: 'accepted' | 'already_accepted' | 'declined' | 'expired' | 'invalid';
    groupName?: string;
    groupId?: string;
}> {
    const payload = verifySplitInviteToken(token);
    if (!payload) {
        return { status: 'invalid' };
    }
    const member = await prisma.splitMember.findFirst({
        where: { id: payload.memberId, groupId: payload.groupId, userId: payload.userId },
        include: { group: { select: { id: true, name: true, userId: true } } },
    });
    if (!member) {
        return { status: 'invalid' };
    }
    if (accept && member.status === 'ACTIVE') {
        return { status: 'already_accepted', groupName: member.group.name, groupId: member.groupId };
    }
    if (!accept && member.status === 'DECLINED') {
        return { status: 'declined', groupName: member.group.name, groupId: member.groupId };
    }
    await respondToInvite(payload.userId, payload.groupId, accept);
    return {
        status: accept ? 'accepted' : 'declined',
        groupName: member.group.name,
        groupId: member.groupId,
    };
}

export async function updateGroup(
    userId: string,
    groupId: string,
    input: { name?: string; emoji?: string | null; postingMode?: PostingMode; crossNetEnabled?: boolean }
) {
    await ownedGroup(userId, groupId);
    if (input.postingMode === 'APPROVE') {
        const members = await prisma.splitMember.findMany({
            where: { groupId, status: { not: 'DECLINED' } },
            select: { userId: true },
        });
        if (members.some((member) => !member.userId)) {
            throw new LedgerError(
                400,
                'APPROVE_REQUIRES_FYND_USERS',
                'Approve-first mode requires every member to have a registered fynd.money account. Remove or link offline members first, or stay on Draft / Auto-post mode.',
            );
        }
    }
    await prisma.splitGroup.update({
        where: { id: groupId },
        data: {
            name: input.name?.trim() || undefined,
            emoji: input.emoji === undefined ? undefined : input.emoji,
            postingMode: input.postingMode ?? undefined,
            ...(input.crossNetEnabled === undefined ? {} : { crossNetEnabled: input.crossNetEnabled }),
        },
    });
    return groupDetail(userId, groupId);
}

export async function deleteGroup(userId: string, groupId: string) {
    const group = await accessibleGroup(userId, groupId);
    if (group.userId === userId) {
        // soft-delete - the group, its shares and receipts stay restorable;
        // posted Transactions in members' ledgers are untouched either way.
        await prisma.splitGroup.update({ where: { id: groupId }, data: { deletedAt: new Date() } });
        return;
    }

    // Joined non-owner members can also remove/leave the group from their view without
    // losing any transactions already posted to their ledger.
    await prisma.$transaction(async (tx) => {
        await tx.splitCounterAccount.deleteMany({ where: { userId, groupId } });
        await tx.splitMember.updateMany({
            where: { groupId, userId },
            data: { userId: null, status: 'DECLINED', respondedAt: new Date() },
        });
    });
}

export async function restoreGroup(userId: string, groupId: string) {
    const group = await prisma.splitGroup.findFirst({ where: { id: groupId, userId } });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    if (!group.deletedAt) throw new LedgerError(409, 'GROUP_NOT_DELETED', 'This group is not deleted');
    await prisma.splitGroup.update({ where: { id: groupId }, data: { deletedAt: null } });
    return groupDetail(userId, groupId);
}

export async function addMember(userId: string, groupId: string, input: MemberEntry, origins?: InviteOriginOptions) {
    const group = await ownedGroup(userId, groupId);
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const memberId = await linkOrInvite(userId, owner?.name ?? 'Someone', group.id, input, origins);
    if (memberId) await linkMemberAccount(userId, memberId, input);
    return groupDetail(userId, groupId);
}

/**
 * Edit a member's details (name, corrected/linked email) and choose which existing
 * group expenses should be shared with them for adding into their own books.
 */
export async function updateMember(
    userId: string,
    groupId: string,
    memberId: string,
    input: {
        name?: string;
        email?: string | null;
        shareExpenseIds?: string[];
    },
    origins?: InviteOriginOptions,
) {
    const group = await ownedGroup(userId, groupId);
    const existing = await prisma.splitMember.findFirst({
        where: { id: memberId, groupId },
    });
    if (!existing) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in this group');
    if (existing.isMe || existing.userId === userId) {
        if (input.name?.trim()) {
            await prisma.splitMember.update({
                where: { id: memberId },
                data: { name: input.name.trim() },
            });
        }
        return groupDetail(userId, groupId);
    }

    const emailProvided = input.email !== undefined;
    const nextEmail = emailProvided ? (input.email?.trim().toLowerCase() || null) : existing.email;
    const emailChanged = emailProvided && nextEmail !== (existing.email?.trim().toLowerCase() || null);

    let matchedUser: { id: string; name: string; email: string } | null = null;
    if (nextEmail) {
        const found = await findUserByEmail(nextEmail);
        if (found) {
            if (found.id === userId) {
                throw new LedgerError(400, 'SELF_INVITE', 'That email belongs to your own fynd.money account');
            }
            const conflict = await prisma.splitMember.findFirst({
                where: { groupId, userId: found.id, id: { not: memberId } },
                select: { id: true },
            });
            if (conflict) {
                throw new LedgerError(409, 'ALREADY_MEMBER', 'Another member in this group is already linked to that fynd.money user');
            }
            matchedUser = { id: found.id, name: found.name, email: found.email };
        }
    }

    const nextUserId = matchedUser ? matchedUser.id : emailProvided ? null : existing.userId;
    if (group.postingMode === 'APPROVE' && !nextUserId) {
        throw new LedgerError(
            400,
            'APPROVE_REQUIRES_FYND_USERS',
            'Approve-first mode requires every member to have a registered fynd.money account.',
        );
    }
    const userChanged = existing.userId !== nextUserId;
    if (userChanged) {
        const postedShare = await prisma.splitShare.findFirst({ where: { memberId, transactionId: { not: null } }, select: { id: true } });
        if (postedShare) {
            throw new LedgerError(409, 'MEMBER_HAS_POSTED_SHARES', 'This member already has shares posted to a ledger; their linked user cannot be changed. Remove those postings first.');
        }
    }
    const nextName = input.name?.trim() || existing.name;
    const shouldInvite =
        Boolean(matchedUser) &&
        (userChanged || emailChanged || existing.status === 'DECLINED' || !existing.userId);

    const { sharedCount, newlyEnabledCount } = await prisma.$transaction(async (tx) => {
        await tx.splitMember.update({
            where: { id: memberId },
            data: {
                name: nextName,
                ...(emailProvided ? { email: matchedUser?.email ?? nextEmail } : {}),
                ...(emailProvided || matchedUser
                    ? {
                          userId: nextUserId,
                          ...(userChanged || shouldInvite
                              ? {
                                    postAccountId: null,
                                    status: matchedUser ? 'INVITED' : 'ACTIVE',
                                    invitedAt: matchedUser ? new Date() : null,
                                    respondedAt: null,
                                }
                              : {}),
                      }
                    : {}),
            },
        });

        if (userChanged) {
            await tx.splitApproval.updateMany({
                where: { memberId, expense: { groupId, status: 'PENDING' } },
                data: { status: 'PENDING', respondedAt: null },
            });
        }

        let enabled = 0;
        let newlyEnabled = 0;
        if (Array.isArray(input.shareExpenseIds)) {
            const selectedSet = new Set(input.shareExpenseIds);
            const groupExpenses = await tx.splitExpense.findMany({
                where: { groupId },
                include: { shares: true },
            });

            for (const exp of groupExpenses) {
                const mineShare = exp.shares.find((s) => s.memberId === memberId);
                const wantShare = selectedSet.has(exp.id);

                if (mineShare) {
                    if (wantShare) enabled += 1;
                    if (wantShare && !mineShare.shareForBooks) newlyEnabled += 1;
                    await tx.splitShare.update({
                        where: { id: mineShare.id },
                        data: { shareForBooks: wantShare },
                    });
                } else if (wantShare) {
                    // Only rebalance shares for expenses that have not yet been posted to any ledger.
                    const anyPosted = exp.transactionId != null || exp.shares.some((s) => s.transactionId != null);
                    if (!anyPosted) {
                        // preserve custom shares - the new member takes an equal
                        // slice and existing shares scale proportionally to fit.
                        const existingMemberIds = exp.shares.map((s) => s.memberId);
                        const equalShare = splitEqually(exp.amountPaise, existingMemberIds.length + 1)[existingMemberIds.length];
                        const scaled = scaleSharesProportionally(exp.shares.map((s) => s.amountPaise), exp.amountPaise - equalShare);
                        for (let idx = 0; idx < existingMemberIds.length; idx += 1) {
                            await tx.splitShare.update({
                                where: { expenseId_memberId: { expenseId: exp.id, memberId: existingMemberIds[idx] } },
                                data: { amountPaise: scaled[idx] },
                            });
                        }
                        await tx.splitShare.create({
                            data: {
                                expenseId: exp.id,
                                memberId,
                                amountPaise: equalShare,
                                shareForBooks: true,
                            },
                        });
                        enabled += 1;
                        newlyEnabled += 1;
                    }
                }
            }
        } else {
            enabled = await tx.splitShare.count({
                where: { memberId, shareForBooks: true, transactionId: null },
            });
        }

        return { sharedCount: enabled, newlyEnabledCount: newlyEnabled };
    });

    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const ownerName = owner?.name ?? 'Someone';
    const joinInviteSent = Boolean(!matchedUser && nextEmail && (emailChanged || !existing.invitedAt));

    if (matchedUser && shouldInvite) {
        await notifyInvite(matchedUser.id, groupId, memberId, group.name, ownerName, origins, sharedCount);
    } else if (matchedUser && newlyEnabledCount > 0) {
        await createNotification({
            userId: matchedUser.id,
            type: 'split_expense',
            title: `Shared expenses in ${group.name}`,
            body: `${ownerName} shared ${newlyEnabledCount} existing ${newlyEnabledCount === 1 ? 'expense' : 'expenses'} with you for your books.`,
            href: '/?tab=shared',
        }).catch(() => undefined);
    } else if (joinInviteSent && nextEmail) {
        await prisma.splitMember.update({
            where: { id: memberId },
            data: { invitedAt: new Date() },
        });
        await sendJoinFyndInviteEmail(nextEmail, nextName, group.name, ownerName, origins);
    }

    const detail = await groupDetail(userId, groupId);
    return {
        ...detail,
        linkedUserFound: Boolean(matchedUser),
        joinInviteSent,
        invitedEmail: matchedUser?.email ?? nextEmail,
    };
}

/** Any active member: links or creates the account in THEIR books that tracks another member. */
export async function setMemberAccount(userId: string, groupId: string, memberId: string, entry: MemberEntry) {
    const group = await accessibleGroup(userId, groupId);
    const member = await prisma.splitMember.findFirst({ where: { id: memberId, groupId }, select: { id: true, name: true, userId: true, isMe: true } });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in this group');
    if (member.userId === userId || (member.isMe && group.userId === userId)) {
        throw new LedgerError(400, 'SELF_ACCOUNT', 'Pick another person in the group to link');
    }

    let resolvedAccountId: number | null = null;
    if (entry.accountId != null) {
        const account = await prisma.account.findFirst({
            where: { id: entry.accountId, userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
            select: { id: true },
        });
        if (!account) {
            throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account is not an asset or liability in your books');
        }
        resolvedAccountId = account.id;
    } else if (entry.createAccount ?? true) {
        if (group.userId === userId) {
            resolvedAccountId = await ensurePersonAccount(userId, memberId);
        } else {
            resolvedAccountId = await settlementCounterAccount(userId, groupId, group.userId, member);
        }
    }

    if (resolvedAccountId != null) {
        await prisma.splitCounterAccount.upsert({
            where: { userId_groupId_memberId: { userId, groupId, memberId } },
            create: { userId, groupId, memberId, accountId: resolvedAccountId },
            update: { accountId: resolvedAccountId },
        });
        if (group.userId === userId) {
            await prisma.splitMember.update({ where: { id: memberId }, data: { accountId: resolvedAccountId } });
        }
    }
    return { accountId: resolvedAccountId };
}

export async function removeMember(userId: string, groupId: string, memberId: string) {
    await ownedGroup(userId, groupId);
    const member = await prisma.splitMember.findFirst({ where: { id: memberId, groupId } });
    if (!member) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'That member is not in this group');
    if (member.isMe || member.userId === userId) {
        throw new LedgerError(400, 'CANNOT_REMOVE_OWNER', 'The group owner cannot be removed');
    }
    // any financial footprint blocks removal - Cascade would otherwise
    // erase expenses they paid for and settlements they are party to.
    const [shareCount, paidCount, settlementCount, approvalCount] = await Promise.all([
        prisma.splitShare.count({ where: { memberId } }),
        prisma.splitExpense.count({ where: { paidById: memberId } }),
        prisma.splitSettlement.count({ where: { OR: [{ fromId: memberId }, { toId: memberId }] } }),
        prisma.splitApproval.count({ where: { memberId, status: { in: ['APPROVED', 'REJECTED'] } } }),
    ]);
    if (shareCount > 0 || paidCount > 0 || settlementCount > 0 || approvalCount > 0) {
        throw new LedgerError(
            409,
            'MEMBER_HAS_FOOTPRINT',
            'This member has financial history in the group (shares, payments, settlements or approvals) and cannot be removed. Mark them declined/left instead so balances stay intact.',
        );
    }
    await prisma.splitMember.delete({ where: { id: memberId } });
    await finalizePendingApprovalsAfterMemberDeparture(groupId);
    return groupDetail(userId, groupId);
}

/**
 * Removes any lingering approval rows for a departing member and auto-promotes
 * pending APPROVE-mode expenses whose remaining approvers have all signed off.
 */
async function finalizePendingApprovalsAfterMemberDeparture(groupId: string, removedMemberId?: string): Promise<void> {
    if (typeof prisma.splitApproval?.deleteMany === 'function' && removedMemberId) {
        await prisma.splitApproval
            .deleteMany({
                where: { memberId: removedMemberId, expense: { groupId, status: 'PENDING' } },
            })
            .catch(() => undefined);
    }
    if (typeof prisma.splitExpense?.findMany !== 'function') return;
    const pendingExpenses = await prisma.splitExpense.findMany({
        where: { groupId, status: 'PENDING' },
        include: { approvals: true },
    });
    for (const exp of pendingExpenses) {
        if (exp.approvals.length > 0 && exp.approvals.every((approval) => approval.status === 'APPROVED')) {
            await prisma.splitExpense.update({ where: { id: exp.id }, data: { status: 'APPROVED' } });
            await autoPost(groupId, exp.id);
        }
    }
}

/** The ledger account a member's shares post to; AUTO needs it before it can post for them. */
export async function setPostAccount(userId: string, groupId: string, accountId: number) {
    await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);
    const account = await prisma.account.findFirst({ where: { id: accountId, userId, deletedAt: null }, select: { id: true } });
    if (!account) throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That account does not exist');
    await prisma.splitMember.update({ where: { id: member.id }, data: { postAccountId: accountId } });
    return groupDetail(userId, groupId);
}

/**
 * Posts one member's side of a shared expense into their own ledger:
 * - If this member paid (`expense.paidById === member.id`), debits their own share
 *   (if > 0) to expense, debits every other participant's person account in THIS user's
 *   books for their share, and credits the full bill against the chosen paying account.
 * - If someone else paid, debits this member's expense account and credits the payer's
 *   person account in this member's books (no bank/cash account touched).
 */
export interface PostEntryOptions {
    categoryAccountId?: number | null;
    counterAccountId?: number | null;
    description?: string | null;
    date?: Date | null;
    requireExplicitCategory?: boolean;
    confirmLargeAmount?: boolean;
    confirmOverdraft?: boolean;
}

type AttachmentDbClient = Pick<typeof prisma, 'attachment'>;

/**
 * Ensures every receipt attached to a shared `SplitExpense` is also linked onto a user's
 * posted `Transaction` in their books. Uploaders keep their own attachment row (linked in
 * place if not yet attached to a transaction); other group members receive a linked metadata
 * row pointing to the same stored file bytes so everyone sees the receipt inside Transactions.
 */
async function syncExpenseAttachmentsToUserTransaction(
    db: AttachmentDbClient,
    splitExpenseId: string,
    targetUserId: string,
    targetTransactionId: number,
): Promise<void> {
    const sharedAttachments = await db.attachment.findMany({
        where: { splitExpenseId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
            id: true,
            userId: true,
            transactionId: true,
            filename: true,
            mimeType: true,
            sizeBytes: true,
            storageKey: true,
        },
    });
    if (sharedAttachments.length === 0) return;

    const existingOnTx = await db.attachment.findMany({
        where: { transactionId: targetTransactionId },
        select: { id: true, storageKey: true },
    });
    let currentCount = existingOnTx.length;
    const seenKeys = new Set(existingOnTx.map((row) => row.storageKey).filter((k): k is string => Boolean(k)));
    const seenIds = new Set(existingOnTx.map((row) => row.id));

    for (const att of sharedAttachments) {
        if (currentCount >= 10) break;
        if (seenIds.has(att.id) || (att.storageKey && seenKeys.has(att.storageKey))) {
            continue;
        }
        if (att.userId === targetUserId && att.transactionId == null) {
            await db.attachment.update({
                where: { id: att.id },
                data: { transactionId: targetTransactionId },
            });
            seenIds.add(att.id);
            if (att.storageKey) seenKeys.add(att.storageKey);
            currentCount += 1;
            continue;
        }

        await db.attachment.create({
            data: {
                userId: targetUserId,
                transactionId: targetTransactionId,
                filename: att.filename,
                mimeType: att.mimeType,
                sizeBytes: att.sizeBytes,
                storageKey: att.storageKey,
            },
        });
        if (att.storageKey) seenKeys.add(att.storageKey);
        currentCount += 1;
    }
}

async function postEntryForMember(
    userId: string,
    groupOwnerId: string,
    member: { id: string; isMe: boolean; postAccountId?: number | null },
    expense: {
        id: string;
        groupId: string;
        entryType?: string | null;
        description: string;
        amountPaise: bigint;
        date: Date;
        category: string | null;
        accountId: number | null;
        categoryAccountId: number | null;
        paidById: string;
        transactionId: number | null;
        shares: { memberId: string; amountPaise: bigint; transactionId: number | null }[];
    },
    accountId: number | null,
    options?: PostEntryOptions
) {
    const iAmPayer = expense.paidById === member.id;
    const isOwner = groupOwnerId === userId;
    const entryType = (expense.entryType || 'EXPENSE') as SplitEntryType;
    const isIncome = entryType === 'INCOME';
    const myShare = expense.shares.find((share) => share.memberId === member.id);

    // a stored transactionId whose transaction is gone/voided is dangling -
    // clear it and allow reposting instead of wedging on ALREADY_POSTED forever.
    const liveTx = async (txId: number | null | undefined): Promise<boolean> => {
        if (!txId) return false;
        const row = await prisma.transaction.findFirst({ where: { id: txId, userId, status: { not: 'VOIDED' }, deletedAt: null }, select: { id: true } });
        return Boolean(row);
    };
    if (myShare?.transactionId && !(await liveTx(myShare.transactionId))) {
        await prisma.splitShare.updateMany({ where: { expenseId: expense.id, memberId: member.id, transactionId: myShare.transactionId }, data: { transactionId: null } }).catch(() => undefined);
        myShare.transactionId = null;
    }
    if (isOwner && expense.transactionId && !(await liveTx(expense.transactionId))) {
        await prisma.splitExpense.updateMany({ where: { id: expense.id, transactionId: expense.transactionId }, data: { transactionId: null } }).catch(() => undefined);
        expense.transactionId = null;
    }
    if (myShare?.transactionId || (isOwner && expense.transactionId)) {
        throw new LedgerError(409, 'ALREADY_POSTED', 'This share is already in the ledger');
    }
    if (!iAmPayer && (!myShare || myShare.amountPaise <= 0n)) {
        throw new LedgerError(400, 'NOT_INVOLVED', 'You have no share in this entry');
    }

    const requestedCategoryId = options?.categoryAccountId ?? expense.categoryAccountId;
    const ownedCategoryId = requestedCategoryId
        ? (
              await prisma.account.findFirst({
                  where: {
                      id: requestedCategoryId,
                      userId,
                      deletedAt: null,
                      type: { in: ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME'] },
                  },
                  select: { id: true },
              })
          )?.id ?? null
        : null;
    if (options?.requireExplicitCategory && !ownedCategoryId) {
        throw new LedgerError(
            400,
            'CATEGORY_ACCOUNT_REQUIRED',
            `Choose which ${entryType.toLowerCase()} account to book this share into`,
        );
    }
    const targetAccountId = await targetAccountFor(userId, ownedCategoryId, expense.category, entryType);

    const lines: { accountId: number; amount: bigint }[] = [];
    let resolvedPayingAccountId: number | null = null;

    if (iAmPayer) {
        const candidateId = accountId ?? member.postAccountId ?? expense.accountId ?? null;
        const source = candidateId
            ? await prisma.account.findFirst({
                  where: { id: candidateId, userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
                  select: { id: true },
              })
            : null;
        if (!source) {
            throw new LedgerError(
                400,
                'NO_ACCOUNT',
                isIncome ? 'Choose the account this income was received in' : 'Choose the account this bill was paid from',
            );
        }
        resolvedPayingAccountId = source.id;

        const otherIds = expense.shares
            .filter((share) => share.memberId !== member.id && share.amountPaise > 0n)
            .map((share) => share.memberId);
        const otherMembers = otherIds.length
            ? await prisma.splitMember.findMany({
                  where: { id: { in: otherIds }, groupId: expense.groupId },
                  select: { id: true, name: true },
              })
            : [];
        const otherMap = new Map(otherMembers.map((m) => [m.id, m]));

        if (isIncome) {
            // Collector received cash into bank (Dr), credits their own Income share and payable owed to other members.
            lines.push({ accountId: source.id, amount: expense.amountPaise });
            if (myShare && myShare.amountPaise > 0n) {
                lines.push({ accountId: targetAccountId, amount: -myShare.amountPaise });
            }
            for (const share of expense.shares) {
                if (share.memberId === member.id || share.amountPaise <= 0n) continue;
                const otherMember = otherMap.get(share.memberId);
                if (!otherMember) continue;
                lines.push({
                    accountId: await settlementCounterAccount(userId, expense.groupId, groupOwnerId, otherMember),
                    amount: -share.amountPaise,
                });
            }
        } else {
            // Outflow (EXPENSE / ASSET / LIABILITY): Debit own Expense/Asset/Liability share + members receivable, Credit bank.
            if (myShare && myShare.amountPaise > 0n) {
                lines.push({ accountId: targetAccountId, amount: myShare.amountPaise });
            }
            for (const share of expense.shares) {
                if (share.memberId === member.id || share.amountPaise <= 0n) continue;
                const otherMember = otherMap.get(share.memberId);
                if (!otherMember) continue;
                lines.push({
                    accountId: await settlementCounterAccount(userId, expense.groupId, groupOwnerId, otherMember),
                    amount: share.amountPaise,
                });
            }
            lines.push({ accountId: source.id, amount: -expense.amountPaise });
        }
    } else {
        const payer = await prisma.splitMember.findUnique({
            where: { id: expense.paidById },
            select: { id: true, name: true },
        });
        if (!payer) throw new LedgerError(404, 'MEMBER_NOT_FOUND', 'Counterparty was not found in this group');

        let counterAccountId: number;
        if (options?.counterAccountId) {
            const verified = await prisma.account.findFirst({
                where: { id: options.counterAccountId, userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
                select: { id: true },
            });
            if (!verified) {
                throw new LedgerError(404, 'ACCOUNT_NOT_FOUND', 'That counterparty account is not an asset or liability in your books');
            }
            counterAccountId = verified.id;
            await prisma.splitCounterAccount.upsert({
                where: { userId_groupId_memberId: { userId, groupId: expense.groupId, memberId: payer.id } },
                create: { userId, groupId: expense.groupId, memberId: payer.id, accountId: counterAccountId },
                update: { accountId: counterAccountId },
            });
        } else {
            counterAccountId = await settlementCounterAccount(userId, expense.groupId, groupOwnerId, payer);
        }

        if (isIncome) {
            // Payer collected our shared income: Collector Receivable Dr, My Income Cr.
            lines.push(
                { accountId: counterAccountId, amount: myShare!.amountPaise },
                { accountId: targetAccountId, amount: -myShare!.amountPaise },
            );
        } else {
            // Outflow: My Expense/Asset/Liability Dr, Payer Payable Cr.
            lines.push(
                { accountId: targetAccountId, amount: myShare!.amountPaise },
                { accountId: counterAccountId, amount: -myShare!.amountPaise },
            );
        }
    }

    const cleanDesc = options?.description?.trim();
    const ledgerDescription = cleanDesc
        ? (cleanDesc.startsWith('Shared:') ? cleanDesc : `Shared: ${cleanDesc}`)
        : `Shared: ${expense.description}`;
    const ledgerDate = options?.date ?? expense.date;

    const posted = await prisma.$transaction(async (tx) => {
        const created = await postTransaction({
            userId,
            description: ledgerDescription,
            date: ledgerDate,
            source: 'SPLIT',
            sourceId: expense.id,
            lines,
            tags: ['split'],
            client: tx,
            confirmLargeAmount: options?.confirmLargeAmount,
            confirmOverdraft: options?.confirmOverdraft,
        });

        if (myShare) {
            const linked = await tx.splitShare.updateMany({
                where: { expenseId: expense.id, memberId: member.id, transactionId: null },
                data: { transactionId: created.id, shareForBooks: true },
            });
            if (linked.count !== 1) {
                throw new LedgerError(409, 'ALREADY_POSTED', 'This share is already in the ledger');
            }
        }

        if (isOwner) {
            const claimed = await tx.splitExpense.updateMany({
                where: { id: expense.id, transactionId: null },
                data: {
                    transactionId: created.id,
                    ...(resolvedPayingAccountId ? { accountId: resolvedPayingAccountId } : {}),
                    ...(expense.categoryAccountId == null ? { categoryAccountId: targetAccountId } : {}),
                },
            });
            if (claimed.count !== 1) {
                throw new LedgerError(409, 'ALREADY_POSTED', 'This expense is already in your ledger');
            }
        }

        await syncExpenseAttachmentsToUserTransaction(tx, expense.id, userId, created.id);

        return created;
    });
    emitTransactionPosted(posted);
    return {
        transactionId: posted.id,
        amountPaise: (iAmPayer && !myShare ? expense.amountPaise : myShare?.amountPaise ?? 0n).toString(),
    };
}

/**
 * Owner wrapper kept for callers that explicitly post the group owner's entry.
 */
export async function postOwnerEntry(ownerId: string, groupId: string, expenseId: string, accountId?: number, options?: PostEntryOptions) {
    const group = await prisma.splitGroup.findFirst({ where: { id: groupId, userId: ownerId, deletedAt: null } });
    if (!group) throw new LedgerError(404, 'GROUP_NOT_FOUND', 'That split group does not exist');
    const me = await myMember(groupId, ownerId);
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (expense.status !== 'APPROVED') throw new LedgerError(409, 'NOT_APPROVED', 'This expense is waiting for approval');
    return postEntryForMember(ownerId, group.userId, me, expense, accountId ?? null, options);
}

/**
 * The target account a member's share hits (Expense, Asset, Liability, or Income):
 * uses the explicitly chosen account, else a name match, else the first account matching `entryType`.
 */
async function targetAccountFor(
    userId: string,
    chosenId: number | null,
    category: string | null,
    entryType: SplitEntryType = 'EXPENSE',
) {
    const allowedTypes = ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME'] as const;
    if (chosenId) {
        const chosen = await prisma.account.findFirst({
            where: { id: chosenId, userId, deletedAt: null, type: { in: [...allowedTypes] } },
            select: { id: true },
        });
        if (chosen) return chosen.id;
    }
    const preferredType = allowedTypes.includes(entryType) ? entryType : 'EXPENSE';
    if (category) {
        const namedPreferred = await prisma.account.findFirst({
            where: { userId, deletedAt: null, type: preferredType, name: { equals: category, mode: 'insensitive' } },
            select: { id: true },
        });
        if (namedPreferred) return namedPreferred.id;

        const namedAny = await prisma.account.findFirst({
            where: { userId, deletedAt: null, type: { in: [...allowedTypes] }, name: { equals: category, mode: 'insensitive' } },
            select: { id: true },
        });
        if (namedAny) return namedAny.id;
    }
    const fallbackPreferred = await prisma.account.findFirst({
        where: { userId, deletedAt: null, type: preferredType },
        orderBy: { id: 'asc' },
    });
    if (fallbackPreferred) return fallbackPreferred.id;

    const fallbackAny = await prisma.account.findFirst({
        where: { userId, deletedAt: null, type: { in: [...allowedTypes] } },
        orderBy: { id: 'asc' },
    });
    if (!fallbackAny) {
        throw new LedgerError(400, 'NO_EXPENSE_ACCOUNT', 'Add an account (Expense, Asset, Liability, or Income) before posting');
    }
    return fallbackAny.id;
}

/**
 * Every person the user books shared spending against, read from the ledger so the
 * Debts screen and the group screen cannot disagree: works for both group owners
 * and joined members whose books hold receivable person accounts. Each row is that
 * group's balance for that person - one account can serve several groups.
 */
export async function personBalances(userId: string): Promise<PersonBalance[]> {
    const [counterRows, ownedMembers, joinedMembers] = await Promise.all([
        prisma.splitCounterAccount.findMany({
            where: { userId, group: { deletedAt: null }, account: { deletedAt: null } },
            include: {
                group: { select: { id: true, name: true } },
                member: { select: { id: true, name: true, email: true, status: true } },
            },
        }),
        prisma.splitMember.findMany({
            where: {
                group: { userId, deletedAt: null },
                accountId: { not: null },
                account: { deletedAt: null },
                status: { not: 'DECLINED' },
            },
            include: { group: { select: { id: true, name: true } } },
        }),
        prisma.splitMember.findMany({
            where: {
                group: { deletedAt: null, userId: { not: userId }, members: { some: { userId, status: 'ACTIVE' } } },
                OR: [{ userId: null }, { userId: { not: userId } }],
                status: 'ACTIVE',
            },
            include: { group: { select: { id: true, name: true } } },
        }),
    ]);

    const joinedAccounts = joinedMembers.length
        ? await prisma.account.findMany({
              where: {
                  userId,
                  deletedAt: null,
                  type: { in: ['ASSET', 'LIABILITY'] },
                  subType: { equals: 'receivable', mode: 'insensitive' },
              },
              select: { id: true, name: true },
          })
        : [];
    const joinedByName = new Map(joinedAccounts.map((acc) => [acc.name.trim().toLowerCase(), acc.id]));

    const resolved: {
        accountId: number;
        boundAccountId: number | null;
        memberId: string;
        name: string;
        email: string | null;
        groupId: string;
        groupName: string;
    }[] = [];
    const seenKeys = new Set<string>();
    const pushResolved = (entry: (typeof resolved)[number]) => {
        const key = `${entry.groupId}:${entry.memberId}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        resolved.push(entry);
    };

    for (const row of counterRows) {
        if (row.member.status === 'DECLINED') continue;
        pushResolved({
            accountId: row.accountId,
            boundAccountId: row.accountId,
            memberId: row.member.id,
            name: row.member.name,
            email: row.member.email,
            groupId: row.group.id,
            groupName: row.group.name,
        });
    }

    for (const member of ownedMembers) {
        pushResolved({
            accountId: member.accountId!,
            boundAccountId: member.accountId!,
            memberId: member.id,
            name: member.name,
            email: member.email,
            groupId: member.group.id,
            groupName: member.group.name,
        });
    }

    for (const member of joinedMembers) {
        const accountId = joinedByName.get(member.name.trim().toLowerCase());
        if (!accountId) continue;
        pushResolved({
            accountId,
            boundAccountId: null,
            memberId: member.id,
            name: member.name,
            email: member.email,
            groupId: member.group.id,
            groupName: member.group.name,
        });
    }

    if (resolved.length === 0) return [];

    const accountIds = [...new Set(resolved.map((entry) => entry.accountId))];
    // One person account can serve several groups - a joined member resolves it by name,
    // and an owner may link the same account to two members - so a raw account total would
    // be stamped on every row. Each posting carries the split behind it in `sourceId`,
    // which is what attributes it to a group.
    const splits = await prisma.transactionSplit.findMany({
        where: {
            accountId: { in: accountIds },
            transaction: { status: 'COMPLETED', deletedAt: null },
        },
        select: { accountId: true, amount: true, transaction: { select: { sourceId: true } } },
    });

    const sourceIds = [
        ...new Set(splits.map((split) => split.transaction.sourceId).filter((id): id is string => Boolean(id))),
    ];
    const [expenses, settlements, adjustments] = sourceIds.length
        ? await Promise.all([
              prisma.splitExpense.findMany({ where: { id: { in: sourceIds } }, select: { id: true, groupId: true } }),
              prisma.splitSettlement.findMany({ where: { id: { in: sourceIds } }, select: { id: true, groupId: true } }),
              prisma.splitAdjustment.findMany({ where: { id: { in: sourceIds } }, select: { id: true, groupId: true } }).catch(() => [] as { id: string; groupId: string }[]),
          ])
        : [[], [], []];
    const groupOfSource = new Map<string, string>();
    for (const expense of expenses) groupOfSource.set(expense.id, expense.groupId);
    for (const settlement of settlements) groupOfSource.set(settlement.id, settlement.groupId);
    for (const adj of adjustments) groupOfSource.set(adj.id, adj.groupId);

    const groupsOfAccount = new Map<number, Set<string>>();
    const boundGroups = new Map<number, Set<string>>();
    for (const entry of resolved) {
        groupsOfAccount.set(entry.accountId, (groupsOfAccount.get(entry.accountId) ?? new Set()).add(entry.groupId));
        if (entry.boundAccountId === null) continue;
        boundGroups.set(entry.boundAccountId, (boundGroups.get(entry.boundAccountId) ?? new Set()).add(entry.groupId));
    }

    const totals = new Map<string, { sum: bigint; count: number }>();
    const addTo = (groupId: string, accountId: number, amount: bigint) => {
        const key = `${groupId}:${accountId}`;
        const total = totals.get(key);
        totals.set(key, { sum: (total?.sum ?? 0n) + amount, count: (total?.count ?? 0) + 1 });
    };
    for (const split of splits) {
        const groupId = split.transaction.sourceId ? groupOfSource.get(split.transaction.sourceId) : undefined;
        if (groupId) {
            if (groupsOfAccount.get(split.accountId)?.has(groupId)) addTo(groupId, split.accountId, split.amount);
            continue;
        }
        // No split behind it (a manual entry): it belongs to the group that names the
        // account, and otherwise to the only group using it.
        const bound = boundGroups.get(split.accountId);
        const groups = groupsOfAccount.get(split.accountId);
        const only = bound?.size === 1 ? [...bound][0] : groups?.size === 1 ? [...groups][0] : undefined;
        if (only) addTo(only, split.accountId, split.amount);
    }

    const groupIds = [...new Set(resolved.map((entry) => entry.groupId))];
    const myGroupMembers = groupIds.length
        ? await prisma.splitMember.findMany({
              where: {
                  groupId: { in: groupIds },
                  status: 'ACTIVE',
                  OR: [{ userId }, { isMe: true, group: { userId } }],
              },
              orderBy: { isMe: 'desc' },
              select: { id: true, groupId: true },
          })
        : [];
    const myMemberByGroup = new Map<string, string>();
    for (const row of myGroupMembers) {
        if (!myMemberByGroup.has(row.groupId)) myMemberByGroup.set(row.groupId, row.id);
    }

    return resolved.map((entry) => {
        const total = totals.get(`${entry.groupId}:${entry.accountId}`);
        const balance = total?.sum ?? 0n;
        return {
            accountId: entry.accountId,
            memberId: entry.memberId,
            myMemberId: myMemberByGroup.get(entry.groupId) ?? null,
            name: entry.name,
            email: entry.email,
            groupId: entry.groupId,
            groupName: entry.groupName,
            balancePaise: balance.toString(),
            nature: balance > 0n ? 'RECEIVABLE' : balance < 0n ? 'PAYABLE' : 'SETTLED',
            transactionCount: total?.count ?? 0,
        };
    });
}

/** AUTO / post-APPROVE: posts every active linked member's side (payer and participants). */
export interface AutoPostFailure { memberId: string; code: string; message: string }

async function autoPost(groupId: string, expenseId: string, confirmLargeAmount = false): Promise<{ posted: { memberId: string; transactionId: number }[]; failures: AutoPostFailure[] }> {
    const group = await prisma.splitGroup.findUnique({ where: { id: groupId }, select: { userId: true } });
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!group || !expense || expense.status !== 'APPROVED') return { posted: [], failures: [] };
    const effectiveConfirmLargeAmount = confirmLargeAmount || (expense as { confirmLargeAmount?: boolean }).confirmLargeAmount === true;
    const members = await prisma.splitMember.findMany({
        where: { groupId, status: 'ACTIVE', userId: { not: null } },
    });

    const posted: { memberId: string; transactionId: number }[] = [];
    const failures: AutoPostFailure[] = [];
    for (const member of members) {
        if (!member.userId) continue;
        try {
            const isPayer = member.id === expense.paidById;
            if (!isPayer) {
                const share = expense.shares.find((s) => s.memberId === member.id);
                if (!share || share.amountPaise <= 0n) continue;
            }
            const explicitOrDefault = isPayer
                ? member.postAccountId ?? expense.accountId ?? null
                : null;
            // Explicit-category-only posting: only members who own an explicit
            // category account auto-post; others stay unposted until they pick
            // their own category in Shared Splits (with notification surfaced).
            const result = await postEntryForMember(
                member.userId,
                group.userId,
                member,
                expense,
                explicitOrDefault,
                {
                    categoryAccountId: null,
                    requireExplicitCategory: true,
                    confirmLargeAmount: effectiveConfirmLargeAmount,
                    confirmOverdraft: true,
                },
            );
            posted.push({ memberId: member.id, transactionId: result.transactionId });
        } catch (error) {
            const code = error instanceof LedgerError ? error.code : 'AUTO_POST_FAILED';
            const message = error instanceof Error ? error.message : 'Auto-post failed';
            failures.push({ memberId: member.id, code, message });
            logger.warn({ err: error, expenseId, memberId: member.id }, 'auto-post failed for member');
            // failures are surfaced to the member, not just warn-logged.
            await createNotification({
                userId: member.userId,
                type: 'split_post_failed',
                title: 'A shared expense could not be added to your books',
                body: `"${expense.description}" was not posted automatically: ${message}. Open Shared Splits to add it manually.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    }
    return { posted, failures };
}

export async function addExpense(
    userId: string,
    groupId: string,
    input: {
        entryType?: SplitEntryType;
        description: string;
        amountPaise: bigint;
        date?: Date;
        category?: string | null;
        paidById: string;
        memberIds?: string[];
        shares?: { memberId: string; amountPaise: bigint }[];
        /// The bank/cash account money was paid from (or received into for INCOME), in the creator's books.
        accountId?: number | null;
        /// The target Expense / Asset / Liability / Income account for the creator's own share.
        categoryAccountId?: number | null;
        /// In DRAFT mode, immediately post the creator's own entry while other members still review and add theirs.
        postMine?: boolean;
        /// Uploaded receipt Attachment IDs owned by the creator to link to this shared expense.
        attachmentIds?: string[];
        /// client idempotency key - a retry with the same key returns the same expense.
        clientRequestId?: string | null;
        confirmLargeAmount?: boolean;
        confirmOverdraft?: boolean;
    }
) {
    const group = await accessibleGroup(userId, groupId);
    const me = await myMember(groupId, userId);
    if (input.amountPaise <= 0n) {
        throw new LedgerError(400, 'INVALID_AMOUNT', 'Amount must be greater than zero');
    }

    const members = await prisma.splitMember.findMany({
        where: { groupId, status: { not: 'DECLINED' } },
    });
    const memberIds = new Set(members.map((member) => member.id));
    if (!memberIds.has(input.paidById)) {
        throw new LedgerError(400, 'UNKNOWN_PAYER', 'Whoever paid must be a member of this group');
    }

    let shares: { memberId: string; amountPaise: bigint }[];
    if (input.shares && input.shares.length > 0) {
        const seenMembers = new Set<string>();
        for (const share of input.shares) {
            if (!memberIds.has(share.memberId)) {
                throw new LedgerError(400, 'UNKNOWN_MEMBER', 'A share belongs to someone outside this group');
            }
            if (share.amountPaise < 0n) {
                throw new LedgerError(400, 'NEGATIVE_SHARE', 'Shares cannot be negative');
            }
            if (seenMembers.has(share.memberId)) {
                throw new LedgerError(400, 'DUPLICATE_MEMBER', 'Each member can appear at most once in shares');
            }
            seenMembers.add(share.memberId);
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
        const participants = [...new Set((input.memberIds?.length ? input.memberIds : members.map((m) => m.id)).filter((id) =>
            memberIds.has(id)
        ))];
        if (participants.length === 0) {
            throw new LedgerError(400, 'NO_PARTICIPANTS', 'Pick at least one person to split with');
        }
        const parts = splitEqually(input.amountPaise, participants.length);
        shares = participants.map((memberId, index) => ({ memberId, amountPaise: parts[index] }));
    }

    let resolvedEntryType: SplitEntryType = input.entryType ?? 'EXPENSE';
    let verifiedCategoryAccountId: number | null = null;
    if (input.categoryAccountId) {
        const catAcc = await prisma.account.findFirst({
            where: {
                id: input.categoryAccountId,
                userId,
                deletedAt: null,
                type: { in: ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME'] },
            },
            select: { id: true, type: true },
        });
        if (catAcc) {
            verifiedCategoryAccountId = catAcc.id;
            if (!input.entryType) {
                resolvedEntryType = catAcc.type as SplitEntryType;
            }
        }
    }

    const uniqueAttachmentIds = [...new Set((input.attachmentIds ?? []).filter(Boolean))];
    if (uniqueAttachmentIds.length > 10) {
        throw new LedgerError(400, 'TOO_MANY_ATTACHMENTS', 'You can attach up to 10 receipts per shared expense');
    }
    if (uniqueAttachmentIds.length > 0) {
        const ownedCount = await prisma.attachment.count({
            where: { id: { in: uniqueAttachmentIds }, userId },
        });
        if (ownedCount !== uniqueAttachmentIds.length) {
            throw new LedgerError(404, 'ATTACHMENT_NOT_FOUND', 'One or more selected receipts were not found');
        }
    }

    const mode = group.postingMode as PostingMode;
    if (input.clientRequestId) {
        const existing = await prisma.splitExpense.findFirst({
            where: { groupId, clientRequestId: input.clientRequestId },
            include: { shares: true },
        });
        if (existing) return { ...existing, autoPostFailures: [] as AutoPostFailure[] };
    }
    const expense = await prisma.splitExpense.create({
        data: {
            groupId,
            entryType: resolvedEntryType,
            description: input.description.trim(),
            amountPaise: input.amountPaise,
            date: input.date ?? new Date(),
            category: input.category ?? null,
            accountId: input.accountId ?? null,
            categoryAccountId: verifiedCategoryAccountId,
            paidById: input.paidById,
            clientRequestId: input.clientRequestId ?? null,
            confirmLargeAmount: input.confirmLargeAmount === true,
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
        include: { shares: true },
    });
    if (uniqueAttachmentIds.length > 0) {
        await prisma.attachment.updateMany({
            where: { id: { in: uniqueAttachmentIds }, userId },
            data: { splitExpenseId: expense.id },
        });
    }
    await prisma.splitGroup.update({ where: { id: groupId }, data: { updatedAt: new Date() } });

    let autoPostFailures: AutoPostFailure[] = [];
    if (mode === 'AUTO') {
        autoPostFailures = (await autoPost(groupId, expense.id, input.confirmLargeAmount === true)).failures;
    } else if (mode === 'DRAFT' && input.postMine) {
        const iAmPayer = expense.paidById === me.id;
        const creatorHasShare = expense.shares.some((share) => share.memberId === me.id && share.amountPaise > 0n);
        if (iAmPayer || creatorHasShare) {
            const explicitOrDefault = iAmPayer ? input.accountId ?? me.postAccountId ?? null : null;
            if (!iAmPayer || explicitOrDefault) {
                try {
                    await postEntryForMember(userId, group.userId, me, expense, explicitOrDefault, {
                        categoryAccountId: input.categoryAccountId ?? null,
                        confirmLargeAmount: input.confirmLargeAmount,
                        confirmOverdraft: input.confirmOverdraft,
                    });
                } catch (error) {
                    // create+post is atomic from the caller's view - a failed
                    // post removes the just-created expense so a retry cannot duplicate it.
                    await prisma.$transaction(async (tx) => {
                        await tx.attachment.updateMany({ where: { splitExpenseId: expense.id }, data: { splitExpenseId: null } });
                        await tx.splitExpense.delete({ where: { id: expense.id } });
                    }).catch(() => undefined);
                    throw error;
                }
            }
        }
    }
    if (mode === 'AUTO' || mode === 'DRAFT') {
        const payerName = members.find((m) => m.id === expense.paidById)?.name ?? me.name;
        const isIncome = resolvedEntryType === 'INCOME';
        for (const member of members) {
            if (!member.userId || member.status !== 'ACTIVE' || member.id === me.id) continue;
            const memberShare = expense.shares.find((s) => s.memberId === member.id);
            const shareText =
                memberShare && memberShare.amountPaise > 0n && expense.paidById !== member.id
                    ? isIncome
                        ? ` Your share owed to you is ₹${(Number(memberShare.amountPaise) / 100).toFixed(2)}.`
                        : ` Your share owed to ${payerName} is ₹${(Number(memberShare.amountPaise) / 100).toFixed(2)}.`
                    : '';
            await createNotification({
                userId: member.userId,
                type: 'split_expense',
                title: `New split in ${group.name}: ${expense.description}`,
                body: `${payerName} ${isIncome ? 'received' : 'paid'} ₹${(Number(expense.amountPaise) / 100).toFixed(2)}.${shareText} Open Shared Splits to add it to your books.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    }
    if (mode === 'APPROVE') {
        for (const member of members) {
            if (!member.userId || member.status !== 'ACTIVE' || member.id === me.id) continue;
            await createNotification({
                userId: member.userId,
                type: 'split_approval',
                title: `Approve: ${expense.description}`,
                body: `${me.name} added a shared expense to ${group.name}. Approve it to post everyone’s share.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    }

    return { ...expense, autoPostFailures };
}

export async function deleteExpense(userId: string, groupId: string, expenseId: string) {
    const group = await accessibleGroup(userId, groupId);
    const me = await myMember(groupId, userId);
    await prisma.$transaction(async (tx) => {
        if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM "SplitExpense" WHERE id = ${expenseId} AND "groupId" = ${groupId} FOR UPDATE`;
        }
        const expense = await tx.splitExpense.findFirst({ where: { id: expenseId, groupId } });
        if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
        if (group.userId !== userId && expense.paidById !== me.id) {
            throw new LedgerError(403, 'NOT_ALLOWED', 'Only the owner or whoever paid can delete this expense');
        }
        // dangling transactionIds (transaction hard-deleted) do not block deletion.
        const livePosted = async (txId: number | null): Promise<boolean> => {
            if (!txId) return false;
            const row = await tx.transaction.findFirst({ where: { id: txId, status: { not: 'VOIDED' }, deletedAt: null }, select: { id: true } });
            return Boolean(row);
        };
        const postedShares = await tx.splitShare.findMany({ where: { expenseId, transactionId: { not: null } }, select: { id: true, transactionId: true } });
        let hasLivePosted = await livePosted(expense.transactionId);
        for (const share of postedShares) {
            if (await livePosted(share.transactionId)) hasLivePosted = true;
            else await tx.splitShare.update({ where: { id: share.id }, data: { transactionId: null } });
        }
        if (hasLivePosted) {
            throw new LedgerError(
                409,
                'EXPENSE_POSTED',
                'A share of this is already in a ledger - delete that transaction first'
            );
        }
        // cross-net adjustments were computed from this expense; deleting it
        // would leave stale adjustment legs.
        const adjustmentCount = await tx.splitAdjustment.count({ where: { groupId } });
        if (adjustmentCount > 0) {
            throw new LedgerError(409, 'EXPENSE_IN_ADJUSTMENT', 'This group has cross-net adjustments computed from its expenses. Reverse the adjustment before deleting expenses.');
        }
        await tx.splitExpense.delete({ where: { id: expenseId } });
    });
    return groupDetail(userId, groupId);
}

/**
 * Attaches already-uploaded receipts (owned by `userId`) to a shared expense so everyone in
 * the group can view them, and links them onto any transactions already posted to members' books.
 */
export async function attachReceiptsToExpense(
    userId: string,
    groupId: string,
    expenseId: string,
    attachmentIds: string[],
) {
    const group = await accessibleGroup(userId, groupId);
    await myMember(groupId, userId);

    const uniqueIds = [...new Set(attachmentIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
        throw new LedgerError(400, 'NO_ATTACHMENTS', 'Choose at least one receipt to attach');
    }

    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: {
            shares: {
                include: { member: { select: { userId: true } } },
            },
        },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');

    const owned = await prisma.attachment.findMany({
        where: { id: { in: uniqueIds }, userId },
        select: { id: true },
    });
    if (owned.length !== uniqueIds.length) {
        throw new LedgerError(404, 'ATTACHMENT_NOT_FOUND', 'One or more selected receipts were not found');
    }

    const existingCount = await prisma.attachment.count({ where: { splitExpenseId: expenseId } });
    if (existingCount + uniqueIds.length > 10) {
        throw new LedgerError(400, 'TOO_MANY_ATTACHMENTS', 'A shared expense can have at most 10 receipts');
    }

    await prisma.$transaction(async (tx) => {
        await tx.attachment.updateMany({
            where: { id: { in: uniqueIds }, userId },
            data: { splitExpenseId: expenseId },
        });

        const postedTargets: { userId: string; transactionId: number }[] = [];
        if (expense.transactionId != null) {
            postedTargets.push({ userId: group.userId, transactionId: expense.transactionId });
        }
        for (const share of expense.shares) {
            if (share.transactionId != null && share.member.userId) {
                postedTargets.push({ userId: share.member.userId, transactionId: share.transactionId });
            }
        }
        const seenTxIds = new Set<number>();
        for (const target of postedTargets) {
            if (seenTxIds.has(target.transactionId)) continue;
            seenTxIds.add(target.transactionId);
            await syncExpenseAttachmentsToUserTransaction(tx, expenseId, target.userId, target.transactionId);
        }
    });

    return groupDetail(userId, groupId);
}

/** Detaches a receipt from a shared expense (allowed for the uploader or group owner). */
export async function removeReceiptFromExpense(
    userId: string,
    groupId: string,
    expenseId: string,
    attachmentId: string,
) {
    const group = await accessibleGroup(userId, groupId);
    await myMember(groupId, userId);

    const attachment = await prisma.attachment.findFirst({
        where: { id: attachmentId, splitExpenseId: expenseId, splitExpense: { groupId } },
        select: { id: true, userId: true },
    });
    if (!attachment) throw new LedgerError(404, 'ATTACHMENT_NOT_FOUND', 'Receipt not found on this expense');
    if (attachment.userId !== userId && group.userId !== userId) {
        throw new LedgerError(403, 'NOT_ALLOWED', 'Only the uploader or group owner can remove this receipt');
    }

    await prisma.attachment.update({
        where: { id: attachment.id },
        data: { splitExpenseId: null },
    });

    return groupDetail(userId, groupId);
}

/** The account in the poster's books that tracks the other person in a settlement or split. */
async function settlementCounterAccount(
    userId: string,
    groupId: string,
    ownerId: string,
    member: { id: string; name: string }
): Promise<number> {
    const mapped = await prisma.splitCounterAccount.findUnique({
        where: { userId_groupId_memberId: { userId, groupId, memberId: member.id } },
        select: { accountId: true },
    });
    if (mapped) {
        const mappedAccount = await prisma.account.findFirst({ where: { id: mapped.accountId, userId, deletedAt: null }, select: { id: true } });
        if (mappedAccount) return mappedAccount.id;
    }

    if (ownerId === userId) {
        const ownerAccId = await ensurePersonAccount(userId, member.id);
        await prisma.splitCounterAccount
            .upsert({
                where: { userId_groupId_memberId: { userId, groupId, memberId: member.id } },
                create: { userId, groupId, memberId: member.id, accountId: ownerAccId },
                update: { accountId: ownerAccId },
            })
            .catch(() => undefined);
        return ownerAccId;
    }

    const name = member.name.trim() || 'Shared person';
    const existing =
        (await prisma.account.findFirst({
            where: { userId, deletedAt: null, type: 'ASSET', subType: { equals: 'receivable', mode: 'insensitive' }, name: { equals: name, mode: 'insensitive' } },
            select: { id: true },
        })) ??
        (await prisma.account.findFirst({
            where: { userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] }, name: { equals: name, mode: 'insensitive' } },
            select: { id: true },
        }));
    let accountId = existing?.id;

    if (!accountId) {
        try {
            const created = await prisma.account.create({
                data: { userId, name, type: 'ASSET', subType: 'receivable' },
                select: { id: true },
            });
            accountId = created.id;
        } catch (error) {
            if ((error as { code?: string }).code !== 'P2002') throw error;
            const raced = await prisma.account.findFirst({
                where: { userId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
                select: { id: true },
            });
            if (!raced) throw error;
            accountId = raced.id;
        }
    }

    await prisma.splitCounterAccount
        .upsert({
            where: { userId_groupId_memberId: { userId, groupId, memberId: member.id } },
            create: { userId, groupId, memberId: member.id, accountId },
            update: { accountId },
        })
        .catch(() => undefined);
    return accountId;
}

async function postMemberAdjustmentEntry(
    userId: string,
    groupId: string,
    groupOwnerId: string,
    memberId: string,
    adjustment: { id: string; date: Date; note: string },
    legs: { counterMemberId: string; deltaPaise: bigint }[],
    memberMap: Map<string, { id: string; name: string }>,
    opts?: { confirmLargeAmount?: boolean; confirmOverdraft?: boolean }
): Promise<number | null> {
    // an entry already linked to a live transaction must not post twice;
    // a dangling link (transaction gone/voided) is reposted.
    const existingEntry = await prisma.splitAdjustmentEntry.findUnique({
        where: { adjustmentId_memberId: { adjustmentId: adjustment.id, memberId } },
        select: { transactionId: true },
    }).catch(() => null);
    if (existingEntry?.transactionId) {
        const live = await prisma.transaction.findFirst({
            where: { id: existingEntry.transactionId, userId, status: { not: 'VOIDED' }, deletedAt: null },
            select: { id: true },
        });
        if (live) return live.id;
    }
    const nonZero = legs.filter((l) => l.deltaPaise !== 0n);
    if (nonZero.length === 0) return null;

    const aggregated = new Map<number, bigint>();
    for (const leg of nonZero) {
        const counter = memberMap.get(leg.counterMemberId);
        if (!counter) continue;
        const accId = await settlementCounterAccount(userId, groupId, groupOwnerId, counter);
        aggregated.set(accId, (aggregated.get(accId) ?? 0n) + leg.deltaPaise);
    }

    const lines = [...aggregated.entries()]
        .filter(([, amount]) => amount !== 0n)
        .map(([accountId, amount]) => ({ accountId, amount }));
    if (lines.length < 2) return null;

    const sum = lines.reduce((s, l) => s + l.amount, 0n);
    if (sum !== 0n) {
        throw new LedgerError(500, 'UNBALANCED_ADJUSTMENT', 'Cross-net adjustment legs did not balance to zero');
    }

    const posted = await prisma.$transaction(async (tx) => {
        const created = await postTransaction({
            userId,
            description: `Cross-net offset: ${adjustment.note}`,
            date: adjustment.date,
            source: 'SPLIT',
            sourceId: adjustment.id,
            tags: ['split', 'adjustment', 'cross-net'],
            lines,
            client: tx,
            confirmLargeAmount: opts?.confirmLargeAmount,
            confirmOverdraft: opts?.confirmOverdraft,
        });

        await tx.splitAdjustmentEntry.upsert({
            where: { adjustmentId_memberId: { adjustmentId: adjustment.id, memberId } },
            create: { adjustmentId: adjustment.id, memberId, transactionId: created.id },
            update: { transactionId: created.id },
        });
        return created;
    });
    emitTransactionPosted(posted);
    return posted.id;
}

async function applyCrossNetInternal(
    userId: string,
    groupId: string,
    opts: { postCaller?: boolean; confirmLargeAmount?: boolean; confirmOverdraft?: boolean } = {}
): Promise<string | null> {
    const createdState = await prisma.$transaction(async (tx) => {
        const db =
            tx && typeof tx === 'object' && 'splitGroup' in tx && 'splitAdjustment' in tx
                ? tx
                : prisma;
        if (typeof (tx as { $queryRaw?: unknown })?.$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM "SplitGroup" WHERE id = ${groupId} FOR UPDATE`;
        }
        const group = await db.splitGroup.findFirst({
            where: { id: groupId, deletedAt: null, OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }] },
            include: {
                user: { select: { name: true } },
                members: { where: { status: { not: 'DECLINED' } }, orderBy: { createdAt: 'asc' } },
                expenses: { where: { status: 'APPROVED' }, include: { shares: true } },
                settlements: true,
                adjustments: { include: { legs: true } },
            },
        });
        if (!group || !group.crossNetEnabled) return null;

        const displayName = (m: { name: string; isMe: boolean }) => (m.isMe && m.name === 'You' ? group.user.name : m.name);
        const memberInfo = group.members.map((m) => ({ id: m.id, name: displayName(m) }));
        const memberMap = new Map(memberInfo.map((m) => [m.id, m]));
        const plan = computeCrossNetPlan(memberInfo, group.expenses, group.settlements, group.adjustments);
        if (!plan.needsAdjustment || plan.legs.length === 0) return { group, plan, memberMap, createdAdj: null };

        const callerMember =
            group.members.find((m) => m.userId === userId) ??
            (group.userId === userId ? group.members.find((m) => m.isMe) : undefined);

        const hopSummary =
            plan.hops.length > 0
                ? plan.hops
                      .slice(0, 3)
                      .map((h) => `${h.fromName} → ${h.toName} via ${h.viaName} (${formatInrMinor(BigInt(h.amountPaise))})`)
                      .join(', ')
                : `Consolidated ${plan.directTransfers.length} direct balances into ${plan.netTransfers.length} net transfers`;
        const fullExplanation = plan.explanation.join('\n');

        const involvedMemberIds = [...new Set(plan.legs.map((l) => l.memberId))];
        const createdAdj = await db.splitAdjustment.create({
            data: {
                groupId,
                createdById: callerMember?.id ?? null,
                note: hopSummary,
                hopsJson: plan.hops as any,
                explanation: fullExplanation,
                legs: {
                    create: plan.legs.map((l) => ({
                        memberId: l.memberId,
                        counterMemberId: l.counterMemberId,
                        deltaPaise: l.deltaPaise,
                    })),
                },
                entries: {
                    create: involvedMemberIds.map((memberId) => ({ memberId })),
                },
            },
        });
        return { group, plan, memberMap, createdAdj };
    });

    if (!createdState) return null;
    const { group, plan, memberMap, createdAdj } = createdState;

    const postForMember = async (
        member: (typeof group.members)[number],
        adjustment: { id: string; date: Date; note: string },
        memberLegs: { counterMemberId: string; deltaPaise: bigint }[],
    ) => {
        const mUserId = member.userId ?? (member.isMe ? group.userId : null);
        if (!mUserId || memberLegs.length === 0) return;
        const isCaller = mUserId === userId;
        const shouldPost =
            (isCaller && opts.postCaller !== false) ||
            (!isCaller && group.postingMode === 'AUTO');
        if (!shouldPost) return;
        try {
            await postMemberAdjustmentEntry(
                mUserId,
                groupId,
                group.userId,
                member.id,
                adjustment,
                memberLegs,
                memberMap,
                isCaller
                    ? { confirmLargeAmount: opts.confirmLargeAmount, confirmOverdraft: opts.confirmOverdraft }
                    : { confirmLargeAmount: opts.confirmLargeAmount, confirmOverdraft: true },
            );
        } catch (error) {
            // The caller's own failure (e.g. H1 confirmation) surfaces so they can
            // confirm and retry; other members are notified, never silently skipped.
            if (isCaller) throw error;
            logger.warn({ err: error, adjustmentId: adjustment.id, memberId: member.id }, 'adjustment post failed for member');
            await createNotification({
                userId: mUserId,
                type: 'split_post_failed',
                title: 'A cross-net offset could not be added to your books',
                body: `The offset "${adjustment.note}" was not posted automatically. Open Shared Splits to add it manually.`,
                href: '/?tab=shared',
            }).catch(() => undefined);
        }
    };

    if (createdAdj) {
        for (const member of group.members) {
            if (member.status !== 'ACTIVE') continue;
            await postForMember(
                member,
                { id: createdAdj.id, date: createdAdj.date, note: createdAdj.note },
                plan.legs.filter((l) => l.memberId === member.id),
            );
        }
        return createdAdj.id;
    }

    // No new adjustment needed, but earlier adjustment entries may still be
    // unposted (e.g. an H1 confirmation was outstanding) - retry those now.
    const adjustments = await prisma.splitAdjustment.findMany({
        where: { groupId },
        include: { legs: true, entries: true },
        orderBy: { date: 'asc' },
    });
    for (const adj of adjustments) {
        for (const entry of adj.entries) {
            const member = group.members.find((m) => m.id === entry.memberId);
            if (!member || member.status !== 'ACTIVE') continue;
            await postForMember(
                member,
                { id: adj.id, date: adj.date, note: adj.note },
                adj.legs.filter((l) => l.memberId === member.id),
            );
        }
    }
    return null;
}

/**
 * Applies current cross-netting offsets as a persisted group adjustment and (by default)
 * records the caller's balanced counterparty journal entry in their ledger.
 */
export async function applyCrossNetSettlement(
    userId: string,
    groupId: string,
    opts?: { postToBooks?: boolean; confirmLargeAmount?: boolean; confirmOverdraft?: boolean }
) {
    const group = await accessibleGroup(userId, groupId);
    if (!group.crossNetEnabled) {
        throw new LedgerError(400, 'CROSS_NET_DISABLED', 'Enable cross-net settlement in group settings first');
    }
    await applyCrossNetInternal(userId, groupId, {
        postCaller: opts?.postToBooks !== false,
        confirmLargeAmount: opts?.confirmLargeAmount,
        confirmOverdraft: opts?.confirmOverdraft,
    });
    await prisma.splitGroup.update({ where: { id: groupId }, data: { updatedAt: new Date() } });
    return groupDetail(userId, groupId);
}

/** Posts an individual active member's side of an applied cross-net adjustment to their GL. */
export async function postAdjustmentToBooks(
    userId: string,
    groupId: string,
    adjustmentId: string,
    opts?: { confirmLargeAmount?: boolean; confirmOverdraft?: boolean }
) {
    const group = await accessibleGroup(userId, groupId);
    const mine = await myMember(groupId, userId);
    const adjustment = await prisma.splitAdjustment.findFirst({
        where: { id: adjustmentId, groupId },
        include: { legs: true, entries: true },
    });
    if (!adjustment) throw new LedgerError(404, 'ADJUSTMENT_NOT_FOUND', 'That cross-net adjustment was not found');

    const myEntry = adjustment.entries.find((e) => e.memberId === mine.id);
    if (myEntry?.transactionId) {
        const existingTx = await prisma.transaction.findFirst({
            where: { id: myEntry.transactionId, userId, status: { not: 'VOIDED' }, deletedAt: null },
            select: { id: true },
        });
        if (existingTx) {
            throw new LedgerError(409, 'ALREADY_POSTED', 'This adjustment is already in your ledger');
        }
    }

    const myLegs = adjustment.legs.filter((l) => l.memberId === mine.id && l.deltaPaise !== 0n);
    if (myLegs.length === 0) {
        throw new LedgerError(400, 'NOT_INVOLVED', 'You have no balance adjustments in this offset');
    }

    const activeMembers = await prisma.splitMember.findMany({
        where: { groupId, status: 'ACTIVE' },
        select: { id: true, name: true },
    });
    const memberMap = new Map(activeMembers.map((m) => [m.id, m]));

    await postMemberAdjustmentEntry(
        userId,
        groupId,
        group.userId,
        mine.id,
        { id: adjustment.id, date: adjustment.date, note: adjustment.note },
        myLegs.map((l) => ({ counterMemberId: l.counterMemberId, deltaPaise: l.deltaPaise })),
        memberMap,
        opts
    );

    return groupDetail(userId, groupId);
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
        /** When settling a cross-net edge while offsets are pending, crystallize the adjustment first so counterparty ledgers zero out cleanly. */
        applyCrossNet?: boolean;
        confirmLargeAmount?: boolean;
        confirmOverdraft?: boolean;
    }
) {
    const group = await accessibleGroup(userId, groupId);
    if (group.crossNetEnabled && input.applyCrossNet !== false) {
        await applyCrossNetInternal(userId, groupId, {
            postCaller: Boolean(input.post),
            confirmLargeAmount: input.confirmLargeAmount,
            confirmOverdraft: input.confirmOverdraft,
        });
    }
    if (input.amountPaise <= 0n) {
        throw new LedgerError(400, 'INVALID_AMOUNT', 'Amount must be greater than zero');
    }
    if (input.fromId === input.toId) {
        throw new LedgerError(400, 'SAME_MEMBER', 'A settlement needs two different people');
    }
    const settlementMembers = await prisma.splitMember.findMany({
        where: { groupId, id: { in: [input.fromId, input.toId] } },
        select: { id: true, name: true, userId: true, isMe: true, postAccountId: true, status: true },
    });
    if (settlementMembers.length !== 2) throw new LedgerError(400, 'UNKNOWN_MEMBER', 'Both people must be in this group');
    // settlement parties must be ACTIVE members.
    if (settlementMembers.some((m) => m.status !== 'ACTIVE')) {
        throw new LedgerError(400, 'MEMBER_NOT_ACTIVE', 'Settlements can only involve active members of this group');
    }

    const fromMember = settlementMembers.find((m) => m.id === input.fromId)!;
    const toMember = settlementMembers.find((m) => m.id === input.toId)!;
    const isMine = (member: { userId: string | null; isMe: boolean }) =>
        member.userId === userId || (member.isMe && group.userId === userId);
    const iAmReceiver = isMine(toMember);
    const iAmPayer = isMine(fromMember);
    const callerMember = iAmReceiver ? toMember : fromMember;
    const other = iAmReceiver ? fromMember : toMember;

    // only a settlement party (or the group owner) may record a
    // balance-affecting settlement between two other members.
    if (!iAmPayer && !iAmReceiver && group.userId !== userId) {
        throw new LedgerError(403, 'SETTLEMENT_NOT_PARTY', 'Only the people settling (or the group owner) can record this settlement');
    }

    // Only the money's own parties can put it in their books, and it needs an account to land in.
    let accountId: number | null = null;
    let counterAccountId: number | null = null;
    if (input.post) {
        if (!iAmPayer && !iAmReceiver) {
            throw new LedgerError(400, 'NOT_INVOLVED', 'Only the person paying or receiving can add this to their books');
        }
        const account = await prisma.account.findFirst({
            where: { id: input.accountId ?? -1, userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
            select: { id: true },
        });
        if (!account) throw new LedgerError(400, 'ACCOUNT_REQUIRED', 'Pick the account the payment went through');
        accountId = account.id;
        counterAccountId = await settlementCounterAccount(userId, groupId, group.userId, other);
    }

    // In AUTO mode, if the other linked party has a posting account, resolve their accounts too
    // so both ledgers reflect the settlement immediately.
    const otherUserId = other.userId ?? (other.isMe ? group.userId : null);
    let otherAccount: number | null = null;
    let otherPersonAccount: number | null = null;
    if (
        input.post &&
        group.postingMode === 'AUTO' &&
        otherUserId &&
        otherUserId !== userId &&
        other.postAccountId
    ) {
        const verifiedOtherAcc = await prisma.account.findFirst({
            where: { id: other.postAccountId, userId: otherUserId, type: { in: ['ASSET', 'LIABILITY'] } },
            select: { id: true },
        });
        if (verifiedOtherAcc) {
            otherAccount = verifiedOtherAcc.id;
            otherPersonAccount = await settlementCounterAccount(otherUserId, groupId, group.userId, callerMember);
        }
    }

    const { primaryTx, counterTx } = await prisma.$transaction(async (tx) => {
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
        if (!input.post || !accountId || !counterAccountId) {
            return { primaryTx: null, counterTx: null };
        }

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
            confirmLargeAmount: input.confirmLargeAmount,
            confirmOverdraft: input.confirmOverdraft,
        });

        let syncedCounterTx = null;
        if (otherUserId && otherAccount && otherPersonAccount) {
            const otherIsReceiver = !iAmReceiver;
            const otherReceivedAt = otherIsReceiver ? otherAccount : otherPersonAccount;
            const otherPaidFrom = otherIsReceiver ? otherPersonAccount : otherAccount;
            syncedCounterTx = await postTransaction({
                userId: otherUserId,
                description: `Settled with ${callerMember.name}`,
                date: new Date(),
                source: 'SPLIT',
                sourceId: created.id,
                tags: ['split', 'settlement'],
                lines: [
                    { accountId: otherReceivedAt, amount: input.amountPaise },
                    { accountId: otherPaidFrom, amount: -input.amountPaise },
                ],
                client: tx,
                confirmLargeAmount: input.confirmLargeAmount,
                confirmOverdraft: true,
            });
        }

        await tx.splitSettlement.update({
            where: { id: created.id },
            data: {
                transactionId: posted.id,
                ...(syncedCounterTx ? { counterAccountId: otherAccount, counterTransactionId: syncedCounterTx.id } : {}),
            },
        });
        return { primaryTx: posted, counterTx: syncedCounterTx };
    });
    if (primaryTx) emitTransactionPosted(primaryTx);
    if (counterTx) emitTransactionPosted(counterTx);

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

    const detail = await groupDetail(userId, groupId);
    // Settlement posting is atomic with the settlement row, so there are no
    // partial auto-post failures to surface here.
    return { ...detail, autoPostFailures: [] as { memberId: string; error: string }[] };
}

/** Posts the caller's side of an existing settlement into their chosen account. */
export async function postSettlementToBooks(
    userId: string,
    groupId: string,
    settlementId: string,
    accountId?: number,
    options?: { confirmLargeAmount?: boolean; confirmOverdraft?: boolean }
) {
    const group = await accessibleGroup(userId, groupId);
    const settlement = await prisma.splitSettlement.findFirst({
        where: { id: settlementId, groupId },
        include: {
            from: { select: { id: true, name: true, userId: true, isMe: true, postAccountId: true } },
            to: { select: { id: true, name: true, userId: true, isMe: true, postAccountId: true } },
        },
    });
    if (!settlement) throw new LedgerError(404, 'SETTLEMENT_NOT_FOUND', 'That settlement was not found');

    const isMine = (member: { userId: string | null; isMe: boolean }) =>
        member.userId === userId || (member.isMe && group.userId === userId);
    const iAmReceiver = isMine(settlement.to);
    const iAmPayer = isMine(settlement.from);
    if (!iAmReceiver && !iAmPayer) {
        throw new LedgerError(403, 'NOT_INVOLVED', 'Only the person paying or receiving can add this to their books');
    }

    const existingTxIds = [settlement.transactionId, settlement.counterTransactionId].filter(
        (id): id is number => id != null
    );
    if (existingTxIds.length > 0) {
        const alreadyMine = await prisma.transaction.findFirst({
            where: { id: { in: existingTxIds }, userId, status: { not: 'VOIDED' }, deletedAt: null },
            select: { id: true },
        });
        if (alreadyMine) {
            throw new LedgerError(409, 'ALREADY_POSTED', 'This payment is already in your ledger');
        }
    }

    // clear dangling transaction links so the claim below uses the right slot.
    const liveSettlementTx = async (txId: number | null): Promise<boolean> => {
        if (!txId) return false;
        const row = await prisma.transaction.findFirst({ where: { id: txId, status: { not: 'VOIDED' }, deletedAt: null }, select: { id: true } });
        return Boolean(row);
    };
    let primaryTxId = settlement.transactionId;
    if (primaryTxId != null && !(await liveSettlementTx(primaryTxId))) {
        await prisma.splitSettlement.updateMany({ where: { id: settlement.id, transactionId: primaryTxId }, data: { transactionId: null, accountId: null } });
        primaryTxId = null;
    }
    if (settlement.counterTransactionId != null && !(await liveSettlementTx(settlement.counterTransactionId))) {
        await prisma.splitSettlement.updateMany({ where: { id: settlement.id, counterTransactionId: settlement.counterTransactionId }, data: { counterTransactionId: null, counterAccountId: null } });
    }

    const mine = iAmReceiver ? settlement.to : settlement.from;
    const other = iAmReceiver ? settlement.from : settlement.to;
    const targetAccountId = accountId ?? mine.postAccountId ?? null;
    const account = targetAccountId
        ? await prisma.account.findFirst({
              where: { id: targetAccountId, userId, deletedAt: null, type: { in: ['ASSET', 'LIABILITY'] } },
              select: { id: true },
          })
        : null;
    if (!account) throw new LedgerError(400, 'ACCOUNT_REQUIRED', 'Pick the account the payment went through');

    const counterAccountId = await settlementCounterAccount(userId, groupId, group.userId, other);
    const receivedAt = iAmReceiver ? account.id : counterAccountId;
    const paidFrom = iAmReceiver ? counterAccountId : account.id;

    const posted = await prisma.$transaction(async (tx) => {
        const created = await postTransaction({
            userId,
            description: `Settled with ${other.name}`,
            date: settlement.date,
            source: 'SPLIT',
            sourceId: settlement.id,
            tags: ['split', 'settlement'],
            lines: [
                { accountId: receivedAt, amount: settlement.amountPaise },
                { accountId: paidFrom, amount: -settlement.amountPaise },
            ],
            client: tx,
            confirmLargeAmount: options?.confirmLargeAmount,
            confirmOverdraft: options?.confirmOverdraft,
        });

        if (primaryTxId == null) {
            const claimed = await tx.splitSettlement.updateMany({
                where: { id: settlement.id, transactionId: null },
                data: { transactionId: created.id, accountId: account.id },
            });
            if (claimed.count !== 1) throw new LedgerError(409, 'ALREADY_POSTED', 'Could not link settlement');
        } else {
            const claimed = await tx.splitSettlement.updateMany({
                where: { id: settlement.id, counterTransactionId: null },
                data: { counterTransactionId: created.id, counterAccountId: account.id },
            });
            if (claimed.count !== 1) throw new LedgerError(409, 'ALREADY_POSTED', 'Could not link settlement');
        }
        return created;
    });

    emitTransactionPosted(posted);
    return groupDetail(userId, groupId);
}

/** Posts this user's own share - DRAFT groups use this; AUTO has already done it. */
export async function postMyShare(
    userId: string,
    groupId: string,
    expenseId: string,
    input?: number | {
        accountId?: number;
        categoryAccountId?: number;
        counterAccountId?: number;
        description?: string;
        date?: Date;
        confirmLargeAmount?: boolean;
        confirmOverdraft?: boolean;
    }
) {
    const opts = typeof input === 'number' ? { accountId: input } : input ?? {};
    const group = await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);
    const expense = await prisma.splitExpense.findFirst({
        where: { id: expenseId, groupId },
        include: { shares: true },
    });
    if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
    if (expense.status !== 'APPROVED') {
        throw new LedgerError(409, 'NOT_APPROVED', 'This expense is waiting for approval');
    }
    const iAmPayer = expense.paidById === member.id;
    if (!iAmPayer && !expense.shares.some((share) => share.memberId === member.id)) {
        throw new LedgerError(400, 'NOT_INVOLVED', 'You have no share in this expense');
    }
    const target = opts.accountId ?? member.postAccountId ?? (iAmPayer ? expense.accountId : null) ?? null;
    if (iAmPayer && !target) {
        throw new LedgerError(400, 'NO_ACCOUNT', 'Choose the account this bill was paid from');
    }
    return postEntryForMember(userId, group.userId, member, expense, target, {
        categoryAccountId: opts.categoryAccountId ?? null,
        counterAccountId: opts.counterAccountId ?? null,
        description: opts.description ?? null,
        date: opts.date ?? null,
        confirmLargeAmount: opts.confirmLargeAmount,
        confirmOverdraft: opts.confirmOverdraft,
    });
}

/** APPROVE groups: one member signs off; when the last one does, every share posts. */
export async function respondToExpense(
    userId: string,
    groupId: string,
    expenseId: string,
    decision: 'APPROVE' | 'REJECT',
    options?: { confirmLargeAmount?: boolean }
) {
    await accessibleGroup(userId, groupId);
    const member = await myMember(groupId, userId);

    const decisionOutcome = await prisma.$transaction(async (tx) => {
        if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM "SplitExpense" WHERE id = ${expenseId} AND "groupId" = ${groupId} FOR UPDATE`;
        }
        const expense = await tx.splitExpense.findFirst({
            where: { id: expenseId, groupId },
            include: { approvals: true },
        });
        if (!expense) throw new LedgerError(404, 'EXPENSE_NOT_FOUND', 'That expense is not in this group');
        if (expense.status !== 'PENDING') {
            throw new LedgerError(409, 'NOT_PENDING', 'This expense has already been decided');
        }
        const mine = expense.approvals.find((approval) => approval.memberId === member.id);
        if (!mine) throw new LedgerError(403, 'NOT_AN_APPROVER', 'You do not approve expenses in this group');

        await tx.splitApproval.update({
            where: { id: mine.id },
            data: { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', respondedAt: new Date() },
        });

        const approvals = await tx.splitApproval.findMany({ where: { expenseId } });
        const rejected = approvals.some((approval) => approval.status === 'REJECTED');
        const approved = approvals.every((approval) => approval.status === 'APPROVED');

        if (rejected) {
            await tx.splitExpense.update({ where: { id: expenseId }, data: { status: 'REJECTED' } });
        } else if (approved) {
            await tx.splitExpense.update({ where: { id: expenseId }, data: { status: 'APPROVED' } });
        }
        return { description: expense.description, rejected, approved };
    });

    let autoPostFailures: AutoPostFailure[] = [];
    if (decisionOutcome.approved) {
        autoPostFailures = (await autoPost(groupId, expenseId, options?.confirmLargeAmount === true)).failures;
    }

    const group = await prisma.splitGroup.findUnique({
        where: { id: groupId },
        select: { userId: true, name: true },
    });
    if (group && decisionOutcome.rejected) {
        await createNotification({
            userId: group.userId,
            type: 'split_approval_rejected',
            title: `${decisionOutcome.description} was rejected`,
            body: `${member.name} rejected the shared expense in ${group.name}; nothing was posted.`,
            href: '/?tab=shared',
        }).catch(() => undefined);
    }
    return groupDetail(userId, groupId);
}
