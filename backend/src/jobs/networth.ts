import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { snapshotNetWorth } from '../services/networth';

export interface NetWorthSnapshotResult {
    users: number;
    failed: number;
}

export async function snapshotAllUsers(): Promise<NetWorthSnapshotResult> {
    const users = await prisma.user.findMany({ select: { id: true } });
    const result: NetWorthSnapshotResult = { users: users.length, failed: 0 };
    if (users.length === 0) return result;

    const CONCURRENCY = 5;
    await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, users.length) }, async (_, workerIdx) => {
            for (let i = workerIdx; i < users.length; i += CONCURRENCY) {
                const user = users[i];
                try {
                    await snapshotNetWorth(user.id);
                } catch (error) {
                    result.failed += 1;
                    logger.error({ err: error, userId: user.id }, 'net worth snapshot failed for user');
                }
            }
        }),
    );

    logger.info(result, 'net worth snapshots written');
    return result;
}
