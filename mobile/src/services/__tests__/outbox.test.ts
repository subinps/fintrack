import { memoryKv, setPersistentKvForTests } from '../persistentKv';
import {
    clearOutbox,
    enqueueOutbox,
    listOutbox,
    replayOutbox,
    resetOutboxCacheForTests,
    type OutboxEntry,
} from '../outbox';

describe('H13: persisted mutation outbox', () => {
    beforeEach(async () => {
        setPersistentKvForTests(memoryKv());
        resetOutboxCacheForTests();
        await clearOutbox();
    });

    afterAll(() => {
        setPersistentKvForTests(null);
    });

    it('enqueues while offline and replays exactly once on reconnect', async () => {
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'Train chai' },
            idempotencyKey: 'tx_test_1',
        });
        expect(await listOutbox()).toHaveLength(1);

        const sent: OutboxEntry[] = [];
        const result = await replayOutbox(async (entry) => {
            sent.push(entry);
        });
        expect(result.sent).toBe(1);
        expect(sent[0].idempotencyKey).toBe('tx_test_1');
        expect(await listOutbox()).toHaveLength(0);
    });

    it('survives an app kill: entries reload from storage with the same idempotency key', async () => {
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'Persisted' },
            idempotencyKey: 'tx_test_persist',
        });
        resetOutboxCacheForTests();
        const entries = await listOutbox();
        expect(entries).toHaveLength(1);
        expect(entries[0].idempotencyKey).toBe('tx_test_persist');
    });

    it('dedupes re-enqueue of the same submission key', async () => {
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'v1' },
            idempotencyKey: 'tx_same',
        });
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'v2' },
            idempotencyKey: 'tx_same',
        });
        const entries = await listOutbox();
        expect(entries).toHaveLength(1);
        expect((entries[0].body as { description: string }).description).toBe('v2');
    });

    it('retries transient failures with backoff and the same key (timeout-after-commit cannot duplicate)', async () => {
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'Flaky' },
            idempotencyKey: 'tx_flaky',
        });
        const keysSeen: string[] = [];
        let calls = 0;
        const sender = async (entry: OutboxEntry) => {
            calls += 1;
            keysSeen.push(entry.idempotencyKey);
            if (calls === 1) throw new Error('Network Error');
        };
        const t0 = Date.now() + 1000;
        const first = await replayOutbox(sender, { now: t0 });
        expect(first.sent).toBe(0);
        expect(first.remaining).toBe(1);

        const [entry] = await listOutbox();
        expect(entry.attempts).toBe(1);
        expect(entry.nextAttemptAt).toBeGreaterThan(t0);

        // Not due yet: no second attempt.
        await replayOutbox(sender, { now: t0 + 1 });
        expect(calls).toBe(1);

        // Due again: succeeds with the identical idempotency key.
        const second = await replayOutbox(sender, { now: entry.nextAttemptAt });
        expect(second.sent).toBe(1);
        expect(keysSeen).toEqual(['tx_flaky', 'tx_flaky']);
        expect(await listOutbox()).toHaveLength(0);
    });

    it('parks permanent 4xx failures as failed instead of retrying forever', async () => {
        await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: { description: 'Bad' },
            idempotencyKey: 'tx_bad',
        });
        const failure = Object.assign(new Error('Request failed'), {
            response: { status: 409, data: { error: 'Confirm large amount', code: 'LARGE_AMOUNT_CONFIRMATION_REQUIRED' } },
        });
        const result = await replayOutbox(async () => {
            throw failure;
        });
        expect(result.failed).toBe(1);
        const [entry] = await listOutbox();
        expect(entry.status).toBe('failed');
        expect(entry.lastErrorCode).toBe('LARGE_AMOUNT_CONFIRMATION_REQUIRED');
    });
});
