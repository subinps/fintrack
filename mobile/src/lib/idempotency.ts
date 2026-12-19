import { getSecureRandomBytes } from './secureRandom';

/**
 * Client-generated idempotency keys (M44/H13). One key is minted per user
 * submission and reused across every retry of that submission — direct post,
 * timeout retry, and outbox replay — so the server (and the local ledger)
 * can return the original transaction instead of posting a duplicate.
 */
export function generateIdempotencyKey(prefix = 'tx'): string {
    const bytes = getSecureRandomBytes(16);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}_${hex}`;
}
