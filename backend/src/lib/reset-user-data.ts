import { prisma } from './prisma';

type DbLike = Pick<
    typeof prisma,
    | '$transaction'
    | 'recurringOccurrence'
    | 'recurringRule'
    | 'attachment'
    | 'transactionHistory'
    | 'splitCounterAccount'
    | 'splitGroup'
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

/**
 * Wipe a user's financial ledger and workspace records in foreign-key order
 * while preserving their account, active sessions, and push registrations.
 */
export async function resetUserFinancialData(userId: string, db: DbLike = prisma): Promise<void> {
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

        await tx.transaction.deleteMany({ where: { userId } });
        await tx.account.deleteMany({ where: { userId } });
        await tx.category.deleteMany({ where: { userId } });
        await tx.netWorthSnapshot.deleteMany({ where: { userId } });

        await tx.user.update({
            where: { id: userId },
            data: { categoriesSeeded: false },
        });
    });
}
