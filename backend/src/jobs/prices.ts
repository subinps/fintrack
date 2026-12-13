import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { fetchLastClosingPrice } from '../lib/market-price';

const FRESH_FOR_MS = 15 * 60 * 1000;

export interface PriceRefreshResult {
    symbols: number;
    updated: number;
    skipped: number;
    failed: number;
}

export async function refreshMarketPrices(): Promise<PriceRefreshResult> {
    const accounts = await prisma.account.findMany({
        distinct: ['symbol'],
        where: { type: 'ASSET', symbol: { not: null } },
        select: { symbol: true },
    });

    const symbols = [...new Set(accounts.map((account) => account.symbol?.toUpperCase()).filter(Boolean))] as string[];
    const result: PriceRefreshResult = { symbols: symbols.length, updated: 0, skipped: 0, failed: 0 };
    if (symbols.length === 0) return result;

    const cutoff = Date.now() - FRESH_FOR_MS;
    const existingRows = await prisma.marketPrice.findMany({
        where: { symbol: { in: symbols } },
        select: { symbol: true, lastUpdated: true },
    });
    const freshMap = new Set(
        existingRows.filter((r) => r.lastUpdated.getTime() > cutoff).map((r) => r.symbol.toUpperCase()),
    );
    const staleSymbols: string[] = [];
    for (const symbol of symbols) {
        if (freshMap.has(symbol)) {
            result.skipped += 1;
        } else {
            staleSymbols.push(symbol);
        }
    }

    const CONCURRENCY = 5;
    const workers = Array.from({ length: Math.min(CONCURRENCY, staleSymbols.length) }, async (_, workerIdx) => {
        for (let i = workerIdx; i < staleSymbols.length; i += CONCURRENCY) {
            const symbol = staleSymbols[i];
            try {
                const { price } = await fetchLastClosingPrice(symbol);
                await prisma.marketPrice.upsert({
                    where: { symbol },
                    update: { price, lastUpdated: new Date() },
                    create: { symbol, price, lastUpdated: new Date() },
                });
                result.updated += 1;
            } catch (error) {
                result.failed += 1;
                logger.warn({ err: error, symbol }, 'price refresh failed for symbol');
            }
        }
    });
    await Promise.all(workers);

    logger.info(result, 'market prices refreshed');
    return result;
}
