import { prisma } from './prisma';
import { removeAttachmentFile } from './attachment-store';

export interface DeleteAccountSummary {
    transferredGroupCount: number;
    disconnectedMembershipCount: number;
    deletedAttachmentFiles: number;
}

type DbLike = Pick<
    typeof prisma,
    | '$transaction'
    | 'user'
    | 'splitGroup'
    | 'splitMember'
    | 'splitExpense'
    | 'splitShare'
    | 'splitSettlement'
    | 'splitAdjustmentEntry'
    | 'attachment'
    | 'recurringOccurrence'
    | 'mcpAuditLog'
    | 'transaction'
>;

type AttachmentRemover = (storageKey: string) => Promise<void>;

/**
 * Permanently delete a user's account and all personal records while preserving
 * shared split groups for other fynd.money members.
 *
 * - Groups the user created that include other fynd.money-linked members are
 *   transferred to another linked member, and the deleted user's member row
 *   is disconnected (`userId: null`) rather than wiped out.
 * - Groups owned by others keep the deleted user as an unconnected member so
 *   historical expenses, balances, settlements, and shared receipts stay intact.
 * - Groups with no other fynd.money users cascade away with the account.
 */
export async function deleteUserAccount(
    userId: string,
    db: DbLike = prisma,
    removeFile: AttachmentRemover = removeAttachmentFile
): Promise<DeleteAccountSummary> {
    const keysToDelete: string[] = [];
    let transferredGroupCount = 0;
    let disconnectedMembershipCount = 0;

    await db.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
            where: { id: userId },
            select: { id: true, name: true, email: true },
        });
        if (!user) return;

        const displayName =
            user.name?.trim() ||
            user.email?.split('@')[0]?.trim() ||
            'Former member';
        const now = new Date();

        // 1. Handle groups created/owned by the deleted user.
        const ownedGroups = await tx.splitGroup.findMany({
            where: { userId },
            include: { members: true },
        });

        for (const group of ownedGroups) {
            // M13: ownership transfers only to a consenting ACTIVE linked member.
            // A DECLINED/INVITED member must never be force-activated into ownership.
            const nextOwner = group.members.find(
                (m: { userId: string | null; status: string }) => m.userId && m.userId !== userId && m.status === 'ACTIVE'
            );

            if (!nextOwner || !nextOwner.userId) {
                // No ACTIVE successor: archive the group (soft-delete, M60) so no
                // non-consenting member gains access; remaining members are notified
                // via the group disappearing from active lists, history stays intact
                // for the retention window instead of cascading away silently.
                await tx.splitGroup.update({ where: { id: group.id }, data: { deletedAt: now } }).catch(() => undefined);
                // Detach the deleting user's memberships so the archived group is
                // not resurrected under their (deleted) account.
                for (const member of group.members) {
                    if (member.userId === userId || member.isMe) {
                        await tx.splitMember.update({ where: { id: member.id }, data: { userId: null, isMe: false, postAccountId: null, accountId: null } });
                    }
                }
                continue;
            }

            transferredGroupCount += 1;
            const myMemberIds = group.members
                .filter((m) => m.userId === userId || m.isMe)
                .map((m) => m.id);

            await tx.splitGroup.update({
                where: { id: group.id },
                data: { userId: nextOwner.userId },
            });

            // Promote the (already ACTIVE) new owner's member row.
            await tx.splitMember.update({
                where: { id: nextOwner.id },
                data: { isMe: true },
            });

            // Disconnect the deleted user's member row(s) while preserving their name for group history.
            for (const member of group.members) {
                if (!myMemberIds.includes(member.id)) continue;
                await tx.splitMember.update({
                    where: { id: member.id },
                    data: {
                        userId: null,
                        isMe: false,
                        postAccountId: null,
                        accountId: null,
                        ...(!member.name?.trim() || member.name === 'You'
                            ? { name: displayName }
                            : {}),
                    },
                });
            }

            // Clear references from the old owner's deleted accounts & transactions.
            await tx.splitExpense.updateMany({
                where: { groupId: group.id },
                data: {
                    accountId: null,
                    categoryAccountId: null,
                    transactionId: null,
                },
            });

            if (myMemberIds.length > 0) {
                await tx.splitShare.updateMany({
                    where: { memberId: { in: myMemberIds } },
                    data: { transactionId: null },
                });
                await tx.splitAdjustmentEntry.updateMany({
                    where: { memberId: { in: myMemberIds } },
                    data: { transactionId: null },
                });
            }

            await tx.splitSettlement.updateMany({
                where: { groupId: group.id },
                data: {
                    accountId: null,
                    transactionId: null,
                },
            });

            // Keep receipts uploaded to this shared group visible to remaining members.
            await tx.attachment.updateMany({
                where: {
                    userId,
                    splitExpense: { groupId: group.id },
                },
                data: {
                    userId: nextOwner.userId,
                    transactionId: null,
                },
            });
        }

        // 2. Disconnect memberships inside groups owned by other users.
        const externalMemberships = await tx.splitMember.findMany({
            where: {
                userId,
                group: { userId: { not: userId } },
            },
            include: {
                group: { select: { id: true, userId: true } },
            },
        });

        for (const membership of externalMemberships) {
            disconnectedMembershipCount += 1;

            await tx.attachment.updateMany({
                where: {
                    userId,
                    splitExpense: { groupId: membership.groupId },
                },
                data: {
                    userId: membership.group.userId,
                    transactionId: null,
                },
            });

            await tx.splitShare.updateMany({
                where: { memberId: membership.id },
                data: { transactionId: null },
            });

            await tx.splitAdjustmentEntry.updateMany({
                where: { memberId: membership.id },
                data: { transactionId: null },
            });

            await tx.splitSettlement.updateMany({
                where: {
                    groupId: membership.groupId,
                    OR: [{ fromId: membership.id }, { toId: membership.id }],
                },
                data: {
                    counterAccountId: null,
                    counterTransactionId: null,
                },
            });

            await tx.splitMember.update({
                where: { id: membership.id },
                data: {
                    userId: null,
                    postAccountId: null,
                    ...(!membership.name?.trim() || membership.name === 'You'
                        ? { name: displayName }
                        : {}),
                },
            });
        }

        // 3. Collect and delete all remaining personal attachment objects, audit logs, occurrences, and user row.
        const personalAttachments = await tx.attachment.findMany({
            where: { userId },
            select: { storageKey: true },
        });
        for (const att of personalAttachments) {
            if (att.storageKey) keysToDelete.push(att.storageKey);
        }

        await tx.attachment.deleteMany({ where: { userId } });
        const uniqueKeys = Array.from(new Set(keysToDelete));
        if (uniqueKeys.length > 0) {
            const stillReferenced = await tx.attachment.findMany({
                where: { storageKey: { in: uniqueKeys } },
                select: { storageKey: true },
            });
            const keep = new Set(stillReferenced.map((r) => r.storageKey).filter((k): k is string => Boolean(k)));
            keysToDelete.length = 0;
            for (const k of uniqueKeys) {
                if (!keep.has(k)) keysToDelete.push(k);
            }
        }
        await tx.recurringOccurrence.deleteMany({ where: { rule: { userId } } });
        await tx.mcpAuditLog.deleteMany({ where: { userId } });
        await tx.transaction.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
    });

    // 4. Delete personal attachment files from R2 / local disk after commit,
    // excluding any storageKey still referenced by another user's attachment.
    let deletedAttachmentFiles = 0;
    if (keysToDelete.length > 0) {
        const results = await Promise.allSettled(keysToDelete.map((key) => removeFile(key)));
        deletedAttachmentFiles = results.filter((r) => r.status === 'fulfilled').length;
    }

    return {
        transferredGroupCount,
        disconnectedMembershipCount,
        deletedAttachmentFiles,
    };
}
