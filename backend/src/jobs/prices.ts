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
        where: { type: 'ASSET', symbol: { not: null } },
        select: { symbol: true },
    });

    const symbols = [...new Set(accounts.map((account) => account.symbol?.toUpperCase()).filter(Boolean))] as string[];
    const result: PriceRefreshResult = { symbols: symbols.length, updated: 0, skipped: 0, failed: 0 };

    for (const symbol of symbols) {
        try {
            const existing = await prisma.marketPrice.findUnique({ where: { symbol } });
            if (existing && existing.lastUpdated.getTime() > Date.now() - FRESH_FOR_MS) {
                result.skipped += 1;
                continue;
            }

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

    logger.info(result, 'market prices refreshed');
    return result;
}
