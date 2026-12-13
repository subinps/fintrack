import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, startServer, stopServer } from './harness';
import { mcpToolCatalog } from '../src/mcp/server';
import {
    MAX_FAILED_LOGIN_ENTRIES,
    clearFailedLogins,
    getFailedLoginCount,
    recordLoginFailure,
} from '../src/routes/auth';
import { coalescedPriceFetch } from '../src/routes/price';

describe('PERF-11 runtime memoization, bounds & singleflight', () => {
    before(async () => {
        await startServer();
    });

    after(async () => {
        clearFailedLogins();
        await stopServer();
    });

    it('serves mcpToolCatalog from memoized cache after first build', async () => {
        const first = mcpToolCatalog();
        const t0 = performance.now();
        for (let i = 0; i < 100; i += 1) {
            const next = mcpToolCatalog();
            assert.equal(next.length, first.length);
        }
        const elapsedMs = performance.now() - t0;
        console.log(`[PERF-11 measurement] mcpToolCatalog x100 = ${elapsedMs.toFixed(4)}ms`);

        assert.strictEqual(mcpToolCatalog(), first);

        const res = await api<{ data: { counts: { total: number } } }>('/api/catalog/mcp-tools');
        assert.equal(res.status, 200);
        assert.equal(res.body.data.counts.total, first.length);
    });

    it('bounds failedLogins map to MAX_FAILED_LOGIN_ENTRIES while evicting idle/expired entries', () => {
        clearFailedLogins();
        const now = Date.now();
        for (let i = 0; i < MAX_FAILED_LOGIN_ENTRIES + 500; i += 1) {
            recordLoginFailure(`attacker-${i}@example.com`, now + i);
        }
        assert.ok(
            getFailedLoginCount() <= MAX_FAILED_LOGIN_ENTRIES,
            `Expected <= ${MAX_FAILED_LOGIN_ENTRIES}, got ${getFailedLoginCount()}`
        );
        clearFailedLogins();
    });

    it('coalesces concurrent price fetches for the same symbol via singleflight', async () => {
        let upstreamCalls = 0;
        const slowFetcher = async (_sym: string) => {
            upstreamCalls += 1;
            await new Promise((resolve) => setTimeout(resolve, 40));
            return { price: 1234.5 };
        };
        const results = await Promise.all(
            Array.from({ length: 20 }, () => coalescedPriceFetch('INFY', slowFetcher)),
        );
        assert.equal(upstreamCalls, 1);
        assert.ok(results.every((r) => r.price === 1234.5));
    });
});
