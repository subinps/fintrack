import YahooFinance from 'yahoo-finance2';
import { logger } from './logger';

/**
 * Yahoo Finance lookups for tickers held as account symbols (AAPL, RELIANCE.NS, BTC-USD).
 * The daily chart is used instead of the quote endpoint: it needs no crumb/cookie handshake
 * and its last daily bar is the last closing price Yahoo publishes for the symbol.
 */
const yahooFinance = new YahooFinance({
    suppressNotices: ['yahooSurvey'],
    versionCheck: false,
});

const LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

export interface ClosingPrice {
    /** Last closing price in the symbol's own currency. */
    price: number;
    /** Session the close belongs to (Yahoo's bar timestamp, in UTC). */
    asOf: Date;
    currency: string | null;
}

export interface ChartSnapshot {
    quotes: Array<{ date: Date; close: number | null }>;
    meta?: {
        currency?: string | null;
        regularMarketPrice?: number | null;
        regularMarketTime?: Date | null;
        symbol?: string | null;
        longName?: string | null;
        shortName?: string | null;
        fullExchangeName?: string | null;
        exchangeName?: string | null;
        instrumentType?: string | null;
    };
}

function positive(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Picks the last usable close out of a chart payload; split out so it can be tested without network. */
export function lastClosingPriceFromChart(snapshot: ChartSnapshot): ClosingPrice {
    const currency = snapshot.meta?.currency ?? null;

    for (let i = snapshot.quotes.length - 1; i >= 0; i -= 1) {
        const bar = snapshot.quotes[i];
        if (positive(bar.close)) return { price: bar.close, asOf: bar.date, currency };
    }

    const marketPrice = snapshot.meta?.regularMarketPrice;
    if (positive(marketPrice)) {
        return { price: marketPrice, asOf: snapshot.meta?.regularMarketTime ?? new Date(), currency };
    }

    throw new Error('Yahoo Finance returned no closing price');
}

export async function fetchLastClosingPrice(symbol: string): Promise<ClosingPrice> {
    const chart = await yahooFinance.chart(
        symbol,
        { period1: new Date(Date.now() - LOOKBACK_MS), interval: '1d' },
        { fetchOptions: { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) } },
    );

    try {
        return lastClosingPriceFromChart(chart);
    } catch (error) {
        logger.warn({ symbol, err: error }, 'yahoo chart had no usable close');
        throw error;
    }
}

export interface SymbolProfile {
    /** Ticker exactly as Yahoo resolves it, upper-cased. */
    symbol: string;
    name: string | null;
    currency: string | null;
    exchange: string | null;
    instrumentType: string | null;
    price: number | null;
}

/**
 * Confirms a ticker exists on Yahoo Finance and returns what it is, so the form can show
 * "Reliance Industries Limited · NSE · INR ₹1,341.60" before the investment is saved.
 * Works for equities (RELIANCE.NS), crypto (BTC-USD) and funds (0P0000YWL1.BO).
 */
export async function lookupSymbol(symbol: string): Promise<SymbolProfile> {
    const chart = await yahooFinance.chart(
        symbol,
        { period1: new Date(Date.now() - LOOKBACK_MS), interval: '1d' },
        { fetchOptions: { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) } },
    );
    const meta = chart.meta;
    const price = positive(meta?.regularMarketPrice) ? meta.regularMarketPrice : null;

    return {
        symbol: (meta?.symbol || symbol).toUpperCase(),
        name: meta?.longName || meta?.shortName || null,
        currency: meta?.currency || null,
        exchange: meta?.fullExchangeName || meta?.exchangeName || null,
        instrumentType: meta?.instrumentType || null,
        price,
    };
}
