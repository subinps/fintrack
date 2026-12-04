import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { zonedDayStart } from '../src/lib/dates';

/**
 * Backfill Budget/BudgetItem/BudgetAlertLog into BudgetPlan/BudgetLine/BudgetWarning.
 * Run once before the drop migration. Tag-only items are kept as account-less lines
 * with a "Migrated from tag" note so the user can reassign them in the UI.
 */
function monthKeyOf(date: Date, timezone: string): string {
    return zonedDayStart(date, timezone).toISOString().slice(0, 7);
}

function mapBudgetType(period: string, type: string): { period: string; mode: string } {
    // QUARTERLY has no plan equivalent; quarterly budgets become YEARLY plans
    // anchored at the month their quarter starts.
    const nextPeriod = period === 'QUARTERLY' ? 'YEARLY' : period;
    const mode = type === 'PERCENT_INCOME' ? 'PERCENT' : 'FIXED';
    return { period: nextPeriod, mode };
}

async function main() {
    const budgets = await prisma.budget.findMany({
        where: { deletedAt: null },
        include: { items: { orderBy: { id: 'asc' }, include: { alerts: true } } },
    });
    const users = await prisma.user.findMany({ select: { id: true, timezone: true } });
    const timezones = new Map(users.map((user) => [user.id, user.timezone]));

    let plans = 0;
    let lines = 0;
    let warnings = 0;
    for (const budget of budgets) {
        const timezone = timezones.get(budget.userId) ?? 'Asia/Kolkata';
        const { period, mode } = mapBudgetType(budget.period, budget.type);
        const plan = await prisma.budgetPlan.create({
            data: {
                userId: budget.userId,
                name: budget.name,
                period,
                mode,
                rolloverDefault: budget.rollover,
                anchorMonth: monthKeyOf(budget.startDate, timezone),
                customStart: budget.period === 'CUSTOM' ? budget.startDate : null,
                customEnd: budget.period === 'CUSTOM' ? budget.endDate : null,
            },
        });
        plans += 1;

        const itemIdToLine = new Map<string, string>();
        for (const [index, item] of budget.items.entries()) {
            const notes = item.tag && !item.accountId ? `Migrated from tag "${item.tag}" — pick an account` : null;
            const line = await prisma.budgetLine.create({
                data: {
                    planId: plan.id,
                    parentId: item.parentId ? (itemIdToLine.get(item.parentId) ?? null) : null,
                    accountId: item.accountId,
                    label: item.name,
                    percent: item.percent,
                    targetPaise: item.amountPaise,
                    rollover: budget.rollover,
                    rolloverCapPaise: budget.rolloverCapPaise,
                    order: index,
                    notes,
                },
            });
            itemIdToLine.set(item.id, line.id);
            lines += 1;

            for (const alert of item.alerts) {
                await prisma.budgetWarning.create({
                    data: {
                        planId: plan.id,
                        lineId: line.id,
                        monthKey: monthKeyOf(alert.periodStart, timezone),
                        level: alert.threshold >= 100 ? 'HARD' : alert.threshold >= 80 ? 'WATCH' : 'SOFT',
                        // Acknowledged so history does not re-fire in the new model.
                        acknowledgedAt: new Date(),
                    },
                });
                warnings += 1;
            }
        }
    }
    console.log(`budget-plans backfill: ${plans} plans, ${lines} lines, ${warnings} warnings`);
    await prisma.$disconnect();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
