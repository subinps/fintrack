import { AppState } from 'react-native';
import api from '../lib/api';
import { generateIdempotencyKey } from '../lib/idempotency';
import { persistentKv } from './persistentKv';
import { isOnline, subscribeOnline } from './connectivity';

/**
 * Persisted mutation outbox for server mode (H13). A write that fails because
 * the network is gone (or the request timed out after possibly committing)
 * is stored on-device with its idempotency key and replayed on reconnect —
 * the key makes the replay safe even when the original request did commit.
 */

export type OutboxKind = 'transaction-create' | 'transaction-update';

export interface OutboxEntry {
    id: string;
    kind: OutboxKind;
    method: 'post' | 'put';
    url: string;
    body: unknown;
    idempotencyKey: string;
    createdAt: string;
    attempts: number;
    nextAttemptAt: number;
    status: 'pending' | 'failed';
    lastError?: string;
    lastErrorCode?: string;
}

const OUTBOX_KEY = 'fynd.outbox.v1';
const MAX_BACKOFF_MS = 5 * 60_000;
const BASE_BACKOFF_MS = 5_000;

let cache: OutboxEntry[] | null = null;
let loading: Promise<OutboxEntry[]> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
    listeners.forEach((listener) => {
        try {
            listener();
        } catch {
            // Ignore listener errors.
        }
    });
}

export function subscribeOutbox(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

async function loadOutbox(): Promise<OutboxEntry[]> {
    if (cache) return cache;
    if (loading) return loading;
    loading = (async () => {
        try {
            const raw = await persistentKv().getItem(OUTBOX_KEY);
            const parsed = raw ? (JSON.parse(raw) as unknown) : [];
            // A malformed entry would wedge every flush; keep only entries
            // with the fields the sender dereferences unconditionally.
            cache = Array.isArray(parsed)
                ? (parsed as OutboxEntry[]).filter(
                      (entry) =>
                          Boolean(entry) &&
                          typeof entry === 'object' &&
                          typeof entry.id === 'string' &&
                          typeof entry.url === 'string' &&
                          typeof entry.idempotencyKey === 'string' &&
                          (entry.method === 'post' || entry.method === 'put'),
                  )
                : [];
        } catch {
            cache = [];
        } finally {
            loading = null;
        }
        return cache;
    })();
    return loading;
}

async function saveOutbox(): Promise<void> {
    await persistentKv().setItem(OUTBOX_KEY, JSON.stringify(cache ?? []));
    notify();
}

export async function listOutbox(): Promise<OutboxEntry[]> {
    return [...(await loadOutbox())];
}

export function pendingOutboxCountSync(): number {
    return (cache ?? []).filter((entry) => entry.status === 'pending').length;
}

const MAX_OUTBOX_ENTRIES = 500;
let outboxWriteChain: Promise<unknown> = Promise.resolve();
function withOutboxLock<T>(task: () => Promise<T>): Promise<T> {
    const next = outboxWriteChain.then(task, task);
    outboxWriteChain = next.catch(() => undefined);
    return next;
}

export async function enqueueOutbox(input: {
    kind: OutboxKind;
    method: 'post' | 'put';
    url: string;
    body: unknown;
    idempotencyKey: string;
}): Promise<OutboxEntry> {
    return withOutboxLock(async () => {
        const entries = await loadOutbox();
        // One queue slot per submission: re-enqueueing the same key (e.g. the
        // user retries while offline) updates the payload instead of duplicating.
        const existing = entries.find((entry) => entry.idempotencyKey === input.idempotencyKey);
        if (existing) {
            existing.body = input.body;
            existing.status = 'pending';
            existing.nextAttemptAt = Date.now();
            await saveOutbox();
            return existing;
        }
        const entry: OutboxEntry = {
            id: generateIdempotencyKey('outbox'),
            kind: input.kind,
            method: input.method,
            url: input.url,
            body: input.body,
            idempotencyKey: input.idempotencyKey,
            createdAt: new Date().toISOString(),
            attempts: 0,
            nextAttemptAt: Date.now(),
            status: 'pending',
        };
        const pendingCount = entries.filter((row) => row.status === 'pending').length;
        if (pendingCount >= MAX_OUTBOX_ENTRIES) {
            throw new Error('Offline sync queue is full. Connect to the internet to sync pending changes.');
        }
        // Keep failed entries bounded without letting them permanently block new offline writes.
        while (entries.length >= MAX_OUTBOX_ENTRIES * 2) {
            const oldestFailedIdx = entries.findIndex((row) => row.status === 'failed');
            if (oldestFailedIdx === -1) break;
            entries.splice(oldestFailedIdx, 1);
        }
        entries.push(entry);
        await saveOutbox();
        return entry;
    });
}

export async function retryFailedOutboxEntries(): Promise<number> {
    return withOutboxLock(async () => {
        const entries = await loadOutbox();
        let retried = 0;
        for (const entry of entries) {
            if (entry.status === 'failed') {
                entry.status = 'pending';
                entry.nextAttemptAt = Date.now();
                retried += 1;
            }
        }
        if (retried > 0) await saveOutbox();
        return retried;
    });
}

export async function clearFailedOutboxEntries(): Promise<number> {
    return withOutboxLock(async () => {
        const entries = await loadOutbox();
        const next = entries.filter((entry) => entry.status !== 'failed');
        const removed = entries.length - next.length;
        if (removed > 0) {
            cache = next;
            await saveOutbox();
        }
        return removed;
    });
}

export async function removeOutboxEntry(id: string): Promise<void> {
    return withOutboxLock(async () => {
        const entries = await loadOutbox();
        cache = entries.filter((entry) => entry.id !== id);
        await saveOutbox();
    });
}

export async function clearOutbox(): Promise<void> {
    return withOutboxLock(async () => {
        cache = [];
        await persistentKv().removeItem(OUTBOX_KEY);
        notify();
    });
}

/** Test seam: drop the in-memory cache so the next read comes from storage. */
export function resetOutboxCacheForTests(): void {
    cache = null;
    loading = null;
}

function errorStatus(error: unknown): number | undefined {
    return (error as { response?: { status?: number } })?.response?.status;
}

function errorCode(error: unknown): string | undefined {
    return (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
}

function errorMessageOf(error: unknown): string {
    const server = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
    if (server) return server;
    return error instanceof Error ? error.message : 'Send failed';
}

/** 4xx (except 408/429) will fail identically on retry: park it as failed for the user to see. */
function isPermanentFailure(error: unknown): boolean {
    const status = errorStatus(error);
    if (status === undefined) return false;
    if (status === 408 || status === 429) return false;
    return status >= 400 && status < 500;
}

export type OutboxSender = (entry: OutboxEntry) => Promise<void>;

let replaying = false;

/**
 * Replay due entries oldest-first. Stops at the first transient failure so
 * ordering is preserved; permanent failures are parked as `failed` and the
 * rest of the queue continues.
 */
export async function replayOutbox(
    sender: OutboxSender,
    opts: { now?: number; onSent?: (entry: OutboxEntry) => void } = {},
): Promise<{ sent: number; failed: number; remaining: number }> {
    if (replaying) return { sent: 0, failed: 0, remaining: pendingOutboxCountSync() };
    replaying = true;
    let sent = 0;
    let failed = 0;
    try {
        const now = opts.now ?? Date.now();
        const entries = await loadOutbox();
        const due = entries
            .filter((entry) => entry.status === 'pending' && entry.nextAttemptAt <= now)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        for (const entry of due) {
            try {
                await sender(entry);
                cache = (cache ?? []).filter((row) => row.id !== entry.id);
                sent += 1;
                opts.onSent?.(entry);
                await saveOutbox();
            } catch (error) {
                entry.attempts += 1;
                entry.lastError = errorMessageOf(error);
                entry.lastErrorCode = errorCode(error);
                if (isPermanentFailure(error)) {
                    entry.status = 'failed';
                    failed += 1;
                    await saveOutbox();
                    continue;
                }
                const backoff = Math.min(BASE_BACKOFF_MS * 2 ** entry.attempts, MAX_BACKOFF_MS);
                entry.nextAttemptAt = now + backoff;
                await saveOutbox();
                break;
            }
        }
        return { sent, failed, remaining: pendingOutboxCountSync() };
    } finally {
        replaying = false;
    }
}

let successHandler: (() => void) | null = null;

/** The layout registers cache invalidation here so replays refresh visible data. */
export function setOutboxSuccessHandler(handler: (() => void) | null): void {
    successHandler = handler;
}

let autoStarted = false;

/**
 * Wire automatic replay: on reconnect, on app foreground, and on a slow
 * timer (backoff deadlines pass while the app sits open). The sender goes
 * through the shared api client, so auth refresh and the Idempotency-Key
 * header ride along.
 */
export function startOutboxAutoReplay(): void {
    if (autoStarted) return;
    autoStarted = true;
    const sender: OutboxSender = async (entry) => {
        await api.request({
            method: entry.method,
            url: entry.url,
            data: entry.body,
            headers: { 'Idempotency-Key': entry.idempotencyKey },
        });
    };
    const kick = () => {
        if (!isOnline()) return;
        void replayOutbox(sender, { onSent: () => successHandler?.() }).catch(() => undefined);
    };
    subscribeOnline(kick);
    AppState.addEventListener('change', (state) => {
        if (state === 'active') kick();
    });
    setInterval(kick, 30_000);
    void loadOutbox().then(kick);
}
