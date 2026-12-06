import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, createUser, prisma, startServer, stopServer, type TestUser } from './harness';
import { lastClosingPriceFromChart, tickerMatchesFromSearch } from '../src/lib/market-price';

/**
 * Guards the Yahoo Finance price source: how a chart payload maps to a closing price,
 * and that the route serves and refreshes the market price cache off the database.
 */

let user: TestUser;

before(async () => {
    await startServer();
    user = await createUser('prices');
});

after(async () => {
    await prisma.marketPrice.deleteMany({ where: { symbol: { in: ['AAPL', 'ZZZZTEST'] } } });
    await stopServer();
});

describe('last closing price from a Yahoo chart', () => {
    it('takes the newest bar with a close, skipping empty bars', () => {
        const result = lastClosingPriceFromChart({
            quotes: [
                { date: new Date('2026-11-27T00:00:00Z'), close: 271.1 },
                { date: new Date('2026-11-28T00:00:00Z'), close: 275.42 },
                { date: new Date('2026-11-29T00:00:00Z'), close: null },
            ],
            meta: { currency: 'USD', regularMarketPrice: 276 },
        });

        assert.equal(result.price, 275.42);
        assert.equal(result.asOf.toISOString(), '2026-11-28T00:00:00.000Z');
        assert.equal(result.currency, 'USD');
    });

    it('falls back to the market price when every bar is empty', () => {
        const asOf = new Date('2026-11-29T20:00:00Z');
        const result = lastClosingPriceFromChart({
            quotes: [{ date: new Date('2026-11-29T00:00:00Z'), close: null }],
            meta: { currency: 'INR', regularMarketPrice: 1369.1, regularMarketTime: asOf },
        });

        assert.equal(result.price, 1369.1);
        assert.equal(result.asOf, asOf);
    });

    it('throws instead of inventing a price when Yahoo has none', () => {
        assert.throws(
            () => lastClosingPriceFromChart({ quotes: [], meta: { currency: 'USD', regularMarketPrice: null } }),
            /no closing price/,
        );
    });
});

describe('GET /api/price/:symbol', () => {
    it('rejects a malformed symbol without calling the provider', async () => {
        const result = await api('/api/price/not%20a%20symbol', { token: user.token });
        assert.equal(result.status, 400);
        assert.equal(result.body.error, 'Invalid symbol');
    });

    it('serves a fresh cached close from PostgreSQL', async () => {
        await prisma.marketPrice.upsert({
            where: { symbol: 'AAPL' },
            update: { price: 275.42, lastUpdated: new Date() },
            create: { symbol: 'AAPL', price: 275.42, lastUpdated: new Date() },
        });

        const result = await api('/api/price/aapl', { token: user.token });

        assert.equal(result.status, 200);
        assert.equal(result.body.symbol, 'AAPL');
        assert.equal(result.body.price, 275.42);
        assert.equal(result.body.source, 'cache');
    });

    it('refreshes a stale symbol from Yahoo and persists the new close', async () => {
        const stale = new Date(Date.now() - 60 * 60 * 1000);
        await prisma.marketPrice.upsert({
            where: { symbol: 'AAPL' },
            update: { price: 1, lastUpdated: stale },
            create: { symbol: 'AAPL', price: 1, lastUpdated: stale },
        });

        const result = await api('/api/price/AAPL', { token: user.token });

        assert.equal(result.status, 200);
        assert.equal(result.body.source, 'yahoo');
        assert.ok(result.body.price > 1, `expected a refreshed price, got ${result.body.price}`);

        const stored = await prisma.marketPrice.findUnique({ where: { symbol: 'AAPL' } });
        assert.ok(stored && Number(stored.price) === result.body.price);
        assert.ok(stored.lastUpdated.getTime() > Date.now() - 60_000, 'cache row was written again');
    });

    it('falls back to the stale close when Yahoo cannot answer', async () => {
        const stale = new Date(Date.now() - 60 * 60 * 1000);
        await prisma.marketPrice.upsert({
            where: { symbol: 'ZZZZTEST' },
            update: { price: 12.5, lastUpdated: stale },
            create: { symbol: 'ZZZZTEST', price: 12.5, lastUpdated: stale },
        });

        const result = await api('/api/price/ZZZZTEST', { token: user.token });

        assert.equal(result.status, 200);
        assert.equal(result.body.price, 12.5);
        assert.equal(result.body.source, 'cache-error-fallback');
    });
});

describe('ticker search payload mapping', () => {
    it('keeps the fields the picker shows and upper-cases the symbol', () => {
        const matches = tickerMatchesFromSearch({
            quotes: [
                {
                    symbol: 'reliance.ns',
                    longname: 'Reliance Industries Limited',
                    shortname: 'RELIANCE INDUSTRIES',
                    exchDisp: 'NSE',
                    quoteType: 'EQUITY',
                },
                { symbol: 'BTC-USD', shortname: 'Bitcoin USD', exchDisp: 'CCC', quoteType: 'CRYPTOCURRENCY' },
            ],
        });

        assert.deepEqual(matches, [
            {
                symbol: 'RELIANCE.NS',
                name: 'Reliance Industries Limited',
                exchange: 'NSE',
                instrumentType: 'EQUITY',
            },
            { symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', instrumentType: 'CRYPTOCURRENCY' },
        ]);
    });

    it('drops news entries, rows without a symbol, duplicates and anything past the cap', () => {
        const quotes = [
            { symbol: 'INFY.NS', shortname: 'Infosys', quoteType: 'EQUITY' },
            { title: 'Infosys beats estimates', quoteType: 'NEWS' },
            { shortname: 'No ticker here', quoteType: 'EQUITY' },
            { symbol: 'infy.ns', shortname: 'Duplicate', quoteType: 'EQUITY' },
            ...Array.from({ length: 12 }, (_, index) => ({
                symbol: `T${index}.NS`,
                shortname: `Filler ${index}`,
                quoteType: 'EQUITY',
            })),
        ];

        const matches = tickerMatchesFromSearch({ quotes }, 5);

        assert.equal(matches.length, 5);
        assert.equal(matches[0].symbol, 'INFY.NS');
        assert.equal(matches.filter((match) => match.symbol === 'INFY.NS').length, 1);
        assert.ok(matches.every((match) => /^[A-Z0-9.-]+$/.test(match.symbol)));
    });

    it('answers an empty list for a payload with no quotes', () => {
        assert.deepEqual(tickerMatchesFromSearch({}), []);
        assert.deepEqual(tickerMatchesFromSearch(null), []);
        assert.deepEqual(tickerMatchesFromSearch({ quotes: 'not-an-array' }), []);
    });
});

describe('GET /api/price/search', () => {
    it('asks for search text', async () => {
        const result = await api('/api/price/search', { token: user.token });

        assert.equal(result.status, 400);
        assert.match(result.body.error, /at least one letter/i);
    });

    it('refuses a very long query', async () => {
        const result = await api(`/api/price/search?q=${'a'.repeat(49)}`, { token: user.token });

        assert.equal(result.status, 400);
    });

    it('requires a signed-in user', async () => {
        const result = await api('/api/price/search?q=reliance');

        assert.equal(result.status, 401);
    });

    it('returns Yahoo matches for a company name', async () => {
        const result = await api('/api/price/search?q=reliance', { token: user.token });

        assert.equal(result.status, 200);
        assert.equal(result.body.query, 'reliance');
        assert.ok(Array.isArray(result.body.results) && result.body.results.length > 0, 'expected at least one match');
        assert.ok(
            result.body.results.some((match: { symbol: string }) => match.symbol === 'RELIANCE.NS'),
            `expected RELIANCE.NS among ${result.body.results.map((match: { symbol: string }) => match.symbol).join(', ')}`,
        );
        assert.ok(result.body.results.every((match: { symbol?: unknown }) => typeof match.symbol === 'string'));
    });
});
