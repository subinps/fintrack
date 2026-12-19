import { prisma } from './prisma';
import { removeAttachmentFile } from './attachment-store';
import { logger } from './logger';

type DbLike = Pick<
    typeof prisma,
    | '$transaction'
    | 'recurringOccurrence'
    | 'recurringRule'
    | 'attachment'
    | 'transactionHistory'
    | 'splitCounterAccount'
    | 'splitGroup'
    | 'splitShare'
    | 'splitExpense'
    | 'splitSettlement'
    | 'splitAdjustmentEntry'
    | 'budgetPlan'
    | 'budget'
    | 'goal'
    | 'importRule'
    | 'savedView'
    | 'automation'
    | 'notification'
    | 'taxProfile'
    | 'transaction'
    | 'account'
    | 'category'
    | 'netWorthSnapshot'
    | 'user'
>;

export interface ResetResult {
    /** Attachment files removed from storage after the rows were deleted. */
    removedFiles: number;
    /** What a reset deliberately keeps, surfaced to the user. */
    retained: string[];
}

export const RESET_RETAINED_ITEMS = [
    'Your sign-in, sessions and push registrations',
    'API tokens and MCP access (revoke them separately if needed)',
    'Connected storage (Google Drive / Telegram) and files already stored there',
    'MCP audit history',
];

/**
 * Wipe a user's financial ledger and workspace records in foreign-key order
 * while preserving their account, active sessions, and push registrations.
 * Attachment bytes are removed after the transaction commits (only keys no
 * surviving attachment references), and split links from other groups to
 * this user's transactions are nulled instead of left dangling.
 */
export async function resetUserFinancialData(userId: string, db: DbLike = prisma): Promise<ResetResult> {
    const attachmentRows: { storageKey: string | null; storageBackend: string | null }[] = await db.attachment.findMany({
        where: { userId, storageKey: { not: null } },
        select: { storageKey: true, storageBackend: true },
    });
    const candidateKeys: string[] = [
        ...new Set(
            attachmentRows
                .map((row: { storageKey: string | null }) => row.storageKey)
                .filter((key): key is string => Boolean(key))
        ),
    ];

    await db.$transaction(async (tx) => {
        // RecurringOccurrence references Transaction without ON DELETE SET NULL,
        // so clear occurrences before deleting transactions or recurring rules.
        await tx.recurringOccurrence.deleteMany({ where: { rule: { userId } } });
        await tx.recurringRule.deleteMany({ where: { userId } });

        await tx.attachment.deleteMany({ where: { userId } });
        await tx.transactionHistory.deleteMany({ where: { userId } });
        await tx.splitCounterAccount.deleteMany({ where: { userId } });
        await tx.splitGroup.deleteMany({ where: { userId } });

        await tx.budgetPlan.deleteMany({ where: { userId } });
        await tx.budget.deleteMany({ where: { userId } });
        await tx.goal.deleteMany({ where: { userId } });
        await tx.importRule.deleteMany({ where: { userId } });
        await tx.savedView.deleteMany({ where: { userId } });
        await tx.automation.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.taxProfile.deleteMany({ where: { userId } });

        // Other users' split records may point at this user's transactions;
        // null those links rather than leaving them dangling (FK SET NULL
        // also covers this once the migration lands).
        const userTransactionIds: number[] = (
            await tx.transaction.findMany({ where: { userId }, select: { id: true } })
        ).map((row: { id: number }) => row.id);
        if (userTransactionIds.length > 0) {
            await tx.splitShare.updateMany({ where: { transactionId: { in: userTransactionIds } }, data: { transactionId: null } });
            await tx.splitExpense.updateMany({ where: { transactionId: { in: userTransactionIds } }, data: { transactionId: null } });
            await tx.splitSettlement.updateMany({ where: { transactionId: { in: userTransactionIds } }, data: { transactionId: null } });
            await tx.splitSettlement.updateMany({ where: { counterTransactionId: { in: userTransactionIds } }, data: { counterTransactionId: null } });
            await tx.splitAdjustmentEntry.updateMany({ where: { transactionId: { in: userTransactionIds } }, data: { transactionId: null } });
        }

        await tx.transaction.deleteMany({ where: { userId } });
        await tx.account.deleteMany({ where: { userId } });
        await tx.category.deleteMany({ where: { userId } });
        await tx.netWorthSnapshot.deleteMany({ where: { userId } });

        await tx.user.update({
            where: { id: userId },
            data: { categoriesSeeded: false },
        });
    });

    let removedFiles = 0;
    for (const storageKey of candidateKeys) {
        const stillReferenced = await db.attachment.count({ where: { storageKey } });
        if (stillReferenced > 0) continue;
        const removed = await removeAttachmentFile(storageKey).then(
            () => true,
            () => false
        );
        if (removed) removedFiles += 1;
    }
    if (candidateKeys.length > 0) {
        logger.info({ userId, removedFiles, candidates: candidateKeys.length }, 'reset removed attachment files');
    }
    return { removedFiles, retained: RESET_RETAINED_ITEMS };
}
