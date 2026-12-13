import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken } from '../middleware/auth';
import { fetchLastClosingPrice, lookupSymbol, searchTickers } from '../lib/market-price';

const router = createAsyncRouter();

const SYMBOL_PATTERN = /^[A-Za-z0-9.\-^]{1,16}$/;
const MAX_BATCH_SYMBOLS = 50;
const PRICE_FETCH_CONCURRENCY = 4;
const inFlightPriceFetches = new Map<string, Promise<{ price: number }>>();

/** Singleflight deduplication so concurrent requests for a stale ticker share one upstream lookup. */
export function coalescedPriceFetch(
    symbol: string,
    fetcher: (sym: string) => Promise<{ price: number }> = fetchLastClosingPrice,
): Promise<{ price: number }> {
    const key = symbol.toUpperCase();
    const pending = inFlightPriceFetches.get(key);
    if (pending) return pending;
    const req = fetcher(key).finally(() => {
        if (inFlightPriceFetches.get(key) === req) {
            inFlightPriceFetches.delete(key);
        }
    });
    inFlightPriceFetches.set(key, req);
    return req;
}

// GET /api/price/lookup/:symbol — resolve a Yahoo Finance ticker before it is saved.
// Declared before '/:symbol' so "lookup" is never treated as a ticker.
router.get('/lookup/:symbol', authenticateToken, async (req, res) => {
    try {
        const { symbol } = req.params;
        if (!SYMBOL_PATTERN.test(symbol)) {
            return res.status(400).json({ error: 'That does not look like a Yahoo Finance ticker.' });
        }
        const profile = await lookupSymbol(symbol.toUpperCase());
        if (!profile.name && profile.price === null && !profile.currency) {
            return res.status(404).json({ error: `Yahoo Finance has no ticker "${symbol.toUpperCase()}".` });
        }
        res.json(profile);
    } catch (error) {
        console.error('Error looking up symbol:', error);
        res.status(404).json({
            error: `Yahoo Finance has no ticker "${String(req.params.symbol).toUpperCase()}". Check the exchange suffix — RELIANCE.NS, BTC-USD, 0P0000YWL1.BO.`,
        });
    }
});

// GET /api/price/search?q=reliance — name-to-ticker suggestions for the add-investment form.
// Declared before '/:symbol' so "search" is never treated as a ticker.
router.get('/search', authenticateToken, async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!query) return res.status(400).json({ error: 'Type at least one letter to search.' });
    if (query.length > 48) return res.status(400).json({ error: 'Search text is too long.' });

    try {
        res.json({ query, results: await searchTickers(query) });
    } catch (error) {
        console.error('Error searching tickers:', error);
        res.status(502).json({ error: 'Yahoo Finance search is unavailable right now. Type the ticker yourself.' });
    }
});

router.get('/:symbol', authenticateToken, async (req, res) => {
    try {
        const { symbol } = req.params;
        if (!SYMBOL_PATTERN.test(symbol)) return res.status(400).json({ error: 'Invalid symbol' });
        const upperSymbol = symbol.toUpperCase();

        // 1. Check Cache
        const cachedPrice = await prisma.marketPrice.findUnique({
            where: { symbol: upperSymbol },
        });

        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);

        if (cachedPrice && cachedPrice.lastUpdated > fifteenMinutesAgo) {
            // Return cached price if fresh
            return res.json({
                symbol: cachedPrice.symbol,
                price: Number(cachedPrice.price),
                lastUpdated: cachedPrice.lastUpdated,
                source: 'cache'
            });
        }

        // 2. Fetch the last closing price from Yahoo Finance (singleflight-deduped if stale)
        const { price } = await coalescedPriceFetch(upperSymbol);

        // 3. Update Cache
        await prisma.marketPrice.upsert({
            where: { symbol: upperSymbol },
            update: {
                price: price,
                lastUpdated: new Date(),
            },
            create: {
                symbol: upperSymbol,
                price: price,
                lastUpdated: new Date(),
            },
        });

        res.json({
            symbol: upperSymbol,
            price: price,
            lastUpdated: new Date(),
            source: 'yahoo'
        });

    } catch (error) {
        console.error('Error fetching price:', error);
        // Fallback to stale cache if API error
        try {
            const { symbol } = req.params;
            const cachedPrice = await prisma.marketPrice.findUnique({
                where: { symbol: symbol.toUpperCase() },
            });
            if (cachedPrice) {
                return res.json({
                    symbol: cachedPrice.symbol,
                    price: Number(cachedPrice.price),
                    lastUpdated: cachedPrice.lastUpdated,
                    source: 'cache-error-fallback'
                });
            }
        } catch (dbError) {
            console.error('Error fetching from cache fallback:', dbError);
        }

        res.status(500).json({ error: 'Failed to fetch price' });
    }
});

router.post('/batch', authenticateToken, async (req, res) => {
    try {
        const { symbols } = req.body;
        if (!Array.isArray(symbols) || symbols.length === 0) {
            return res.status(400).json({ error: 'Invalid symbols array' });
        }
        // BE-B9: cap the batch and accept only plain ticker characters, so nothing user-supplied
        // is spliced into the upstream URL unchecked.
        if (symbols.length > MAX_BATCH_SYMBOLS) {
            return res.status(400).json({ error: `A batch can hold at most ${MAX_BATCH_SYMBOLS} symbols` });
        }
        if (!symbols.every((symbol) => typeof symbol === 'string' && SYMBOL_PATTERN.test(symbol))) {
            return res.status(400).json({ error: 'Invalid symbol' });
        }

        const uniqueSymbols = [...new Set(symbols.map((s: string) => s.toUpperCase()))];
        const results: any[] = [];
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);

        // 1. Fetch existing from DB
        const cachedPrices = await prisma.marketPrice.findMany({
            where: { symbol: { in: uniqueSymbols } }
        });
        const cacheMap = new Map(cachedPrices.map(p => [p.symbol, p]));

        // 2. Identify stale/missing
        const toFetch: string[] = [];
        uniqueSymbols.forEach(sym => {
            const cached = cacheMap.get(sym);
            if (!cached || cached.lastUpdated < fifteenMinutesAgo) {
                toFetch.push(sym);
            } else {
                results.push({
                    symbol: cached.symbol,
                    price: Number(cached.price),
                    lastUpdated: cached.lastUpdated,
                    source: 'cache'
                });
            }
        });

        // 3. Fetch the stale symbols with bounded concurrency so one big batch cannot flood the upstream.
        const queues: string[][] = Array.from({ length: Math.min(PRICE_FETCH_CONCURRENCY, toFetch.length) }, () => []);
        toFetch.forEach((sym, index) => queues[index % queues.length].push(sym));

        const worker = async (queue: string[]) => {
            const out: any[] = [];
            for (const sym of queue) {
                try {
                    const { price } = await coalescedPriceFetch(sym);
                    const updated = await prisma.marketPrice.upsert({
                        where: { symbol: sym },
                        update: { price, lastUpdated: new Date() },
                        create: { symbol: sym, price, lastUpdated: new Date() }
                    });
                    out.push({
                        symbol: sym,
                        price: Number(updated.price),
                        lastUpdated: updated.lastUpdated,
                        source: 'yahoo'
                    });
                    continue;
                } catch (error) {
                    console.error(`Failed to fetch ${sym}:`, error instanceof Error ? error.message : 'unknown error');
                }
                // Fallback to stale cache if available
                const cached = cacheMap.get(sym);
                if (cached) {
                    out.push({
                        symbol: cached.symbol,
                        price: Number(cached.price),
                        lastUpdated: cached.lastUpdated,
                        source: 'cache-stale'
                    });
                } else {
                    out.push({ symbol: sym, error: 'Failed to fetch' });
                }
            }
            return out;
        };

        const apiResults = queues.length ? (await Promise.all(queues.map(worker))).flat() : [];
        results.push(...apiResults);

        res.json(results);

    } catch (error) {
        console.error('Batch price error:', error);
        res.status(500).json({ error: 'Failed to process batch prices' });
    }
});

export default router;
