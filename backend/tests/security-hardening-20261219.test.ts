import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
    assertDraftMayUpdate,
    assertMoneyOutAllowed,
    draftDenial,
    effectiveRecurringMode,
    isDraftToken,
    postingStatus,
    type ToolContext,
} from '../src/mcp/lib';
import type { AuthenticatedToken } from '../src/services/tokens';
import { backoffMsForFailures } from '../src/lib/login-attempts';
import { parseBulkIds, parsePositiveIntId } from '../src/lib/id';
import {
    decryptSecretValue,
    decryptSecrets,
    decryptSecretsAny,
    encryptSecretValue,
    encryptSecrets,
    SecretsDecryptError,
} from '../src/services/automation';
import { validateSafeExternalUrl } from '../src/lib/ssrf';
import { maskCredentials, readCappedDownload } from '../src/lib/storage-providers';
import { tokenExpiryFrom } from '../src/routes/mcp';
import { classifyChatModel, probeProviderHealth } from '../src/services/llm-providers';
import { adminBinding, issueStepUpToken, SINGLE_USE_ADMIN_ACTIONS, verifyStepUpToken } from '../src/lib/admin-stepup';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-chars-long!!';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test-encryption-key-at-least-32-chars!!';

function ctx(token: Partial<AuthenticatedToken>): ToolContext {
    return {
        userId: 'u1',
        token: {
            tokenId: 't1',
            userId: 'u1',
            scope: 'read_write',
            accountAllowList: [],
            writeMode: 'DRAFT',
            ...token,
        } as AuthenticatedToken,
        read: true,
        write: true,
    };
}

describe('C2/H3 MCP write policy (pure)', () => {
    it('postingStatus follows the token write mode', () => {
        assert.equal(postingStatus(ctx({ writeMode: 'DRAFT' }).token), 'DRAFT');
        assert.equal(postingStatus(ctx({ writeMode: 'DIRECT' }).token), 'COMPLETED');
        assert.equal(isDraftToken(ctx({ writeMode: 'DRAFT' }).token), true);
    });

    it('DRAFT tokens are denied destructive and state-changing tools', () => {
        const draft = ctx({ writeMode: 'DRAFT' }).token;
        for (const tool of ['delete_transaction', 'run_recurring_now', 'create_budget', 'create_goal', 'delete_goal', 'record_split_settlement']) {
            assert.ok(draftDenial(draft, tool, {}), `${tool} should be denied for DRAFT`);
        }
        assert.equal(draftDenial(draft, 'create_transaction', {}), null);
        assert.equal(draftDenial(ctx({ writeMode: 'DIRECT' }).token, 'delete_transaction', {}), null);
    });

    it('DRAFT tokens cannot create AUTO_POST rules or AUTO split groups', () => {
        const draft = ctx({ writeMode: 'DRAFT' }).token;
        assert.ok(draftDenial(draft, 'update_recurring', { mode: 'AUTO_POST' }));
        assert.equal(draftDenial(draft, 'update_recurring', { mode: 'CONFIRM' }), null);
        assert.ok(draftDenial(draft, 'create_shared_group', { posting: 'AUTO' }));
        assert.ok(draftDenial(draft, 'update_transaction', { status: 'COMPLETED' }));
        assert.ok(draftDenial(draft, 'update_transaction', { status: 'VOIDED' }));
        assert.equal(effectiveRecurringMode(draft, 'AUTO_POST'), 'CONFIRM');
        assert.equal(effectiveRecurringMode(ctx({ writeMode: 'DIRECT' }).token, 'AUTO_POST'), 'AUTO_POST');
    });

    it('DRAFT tokens cannot edit or complete COMPLETED/VOIDED transactions', () => {
        const draft = ctx({ writeMode: 'DRAFT' }).token;
        assert.throws(() => assertDraftMayUpdate(draft, 'COMPLETED', undefined), /draft-only/);
        assert.throws(() => assertDraftMayUpdate(draft, 'VOIDED', undefined), /draft-only/);
        assert.doesNotThrow(() => assertDraftMayUpdate(draft, 'DRAFT', undefined));
        assert.doesNotThrow(() => assertDraftMayUpdate(ctx({ writeMode: 'DIRECT' }).token, 'COMPLETED', undefined));
    });

    it('every money-out leg must be allowlisted (H3)', () => {
        const restricted = ctx({ accountAllowList: [5] }).token;
        assert.doesNotThrow(() => assertMoneyOutAllowed(restricted, [{ accountId: 5, amount: -100n }, { accountId: 9, amount: 100n }]));
        assert.throws(() => assertMoneyOutAllowed(restricted, [{ accountId: 9, amount: -100n }, { accountId: 5, amount: 100n }]), /may not take money/);
        // Empty allowlist = all accounts (pre-existing semantics preserved).
        assert.doesNotThrow(() => assertMoneyOutAllowed(ctx({ accountAllowList: [] }).token, [{ accountId: 9, amount: -100n }]));
    });
});

describe('M3 login backoff (pure)', () => {
    it('locks after five failures, then doubling backoff capped at 15 minutes', () => {
        assert.equal(backoffMsForFailures(1), 0);
        assert.equal(backoffMsForFailures(4), 0);
        assert.equal(backoffMsForFailures(5), 30_000);
        assert.equal(backoffMsForFailures(6), 60_000);
        assert.equal(backoffMsForFailures(7), 120_000);
        assert.equal(backoffMsForFailures(20), 15 * 60_000);
    });
});

describe('L3/L7 strict id parsing', () => {
    it('parsePositiveIntId accepts only whole positive integers', () => {
        assert.equal(parsePositiveIntId('12'), 12);
        assert.equal(parsePositiveIntId(12), 12);
        assert.equal(parsePositiveIntId('12abc'), null);
        assert.equal(parsePositiveIntId('12.5'), null);
        assert.equal(parsePositiveIntId('0'), null);
        assert.equal(parsePositiveIntId('-3'), null);
        assert.equal(parsePositiveIntId(''), null);
        assert.equal(parsePositiveIntId(undefined), null);
        assert.equal(parsePositiveIntId('99999999999999999999'), null);
    });

    it('parseBulkIds rejects malformed items and never reads "12abc" as 12', () => {
        const { valid, invalid } = parseBulkIds(['12abc', 12, '7', 7, 'x', -1]);
        assert.deepEqual(valid, [12, 7]);
        assert.deepEqual(invalid, ['12abc', 'x', -1]);
    });
});

describe('L20 secrets encryption (AAD + key versioning)', () => {
    it('round-trips under the right context and fails under a swapped one', () => {
        const { encryptedSecrets, secretsIv } = encryptSecrets({ apiKey: 'sk-1' }, 'user:u1');
        assert.deepEqual(decryptSecretsAny(encryptedSecrets, secretsIv, ['user:u1']), { apiKey: 'sk-1' });
        assert.throws(() => decryptSecretsAny(encryptedSecrets, secretsIv, ['user:other']), SecretsDecryptError);
    });

    it('decrypt failure throws instead of returning {}', () => {
        assert.throws(() => decryptSecrets('AAAA', 'BBBB'), SecretsDecryptError);
    });

    it('legacy v1 ciphertext (no AAD, bare base64) still decrypts', () => {
        const key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(process.env.ENCRYPTION_KEY!, 'utf8'), Buffer.alloc(0), Buffer.from('fynd-secrets-aes256gcm-v1', 'utf8'), 32));
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        const data = Buffer.concat([cipher.update(JSON.stringify({ a: 1 }), 'utf8'), cipher.final()]);
        const legacy = Buffer.concat([data, cipher.getAuthTag()]).toString('base64');
        assert.deepEqual(decryptSecrets(legacy, iv.toString('base64')), { a: 1 });
    });

    it('webhook secret values round-trip and legacy plaintext passes through (M8)', () => {
        const { encrypted, iv } = encryptSecretValue('whsec-123', 'webhook:ep1');
        assert.equal(decryptSecretValue(encrypted, iv, 'webhook:ep1'), 'whsec-123');
        assert.throws(() => decryptSecretValue(encrypted, iv, 'webhook:ep2'), SecretsDecryptError);
        assert.equal(decryptSecretValue('legacy-plain', null, 'webhook:ep1'), 'legacy-plain');
    });
});

describe('L19 SSRF NAT64', () => {
    it('blocks NAT64-embedded private addresses', () => {
        assert.throws(() => validateSafeExternalUrl('https://[64:ff9b::a9fe:a9fe]/x'));
        assert.throws(() => validateSafeExternalUrl('https://[64:ff9b:1::1]/x'));
        assert.throws(() => validateSafeExternalUrl('https://[64:ff9b::c0a8:101]/x'));
        // NAT64 embedding a public address stays allowed.
        assert.doesNotThrow(() => validateSafeExternalUrl('https://[64:ff9b::808:808]/x'));
    });
});

describe('L8 credential masking + capped downloads', () => {
    it('masks to at most the last two characters', () => {
        const masked = maskCredentials({ apiKey: 'sk_live_abcdefghij', token: 'tok-123456' });
        assert.equal(masked.apiKey, '••••ij');
        assert.equal(masked.token, '••••56');
        assert.ok(!JSON.stringify(masked).includes('abcdefgh'));
    });

    it('aborts a download that exceeds the cap', async () => {
        const big = new Response(new Uint8Array(2048), { headers: { 'content-length': '2048' } });
        await assert.rejects(() => readCappedDownload(big, 1024), /larger than/);
        const small = new Response(new Uint8Array([1, 2, 3]));
        assert.equal((await readCappedDownload(small, 1024)).byteLength, 3);
    });
});

describe('M6 token expiry defaults', () => {
    it('defaults to 90 days, caps at 365, never unbounded', () => {
        const now = Date.now();
        const def = tokenExpiryFrom(undefined)!.getTime() - now;
        assert.ok(Math.abs(def - 90 * 86_400_000) < 5_000);
        const capped = tokenExpiryFrom(10_000)!.getTime() - now;
        assert.ok(Math.abs(capped - 365 * 86_400_000) < 5_000);
        assert.equal(tokenExpiryFrom(null)!.getTime() - tokenExpiryFrom(undefined)!.getTime() < 5_000, true);
    });
});

describe('P1-2 chat-model capability + health probe', () => {
    it('rejects definite non-chat families', () => {
        assert.equal(classifyChatModel('openai', 'text-embedding-3-small').chatCapable, false);
        assert.equal(classifyChatModel('gemini', 'gemini-embedding-001').chatCapable, false);
        assert.equal(classifyChatModel('openai', 'whisper-1').chatCapable, false);
        assert.equal(classifyChatModel('openai', 'gpt-4.1-mini').chatCapable, true);
        assert.equal(classifyChatModel('gemini', 'gemini-2.5-flash').chatCapable, true);
    });

    it('probe reports UNVERIFIED without a key and READY when the provider answers', async () => {
        const noKey = await probeProviderHealth({ provider: 'openai', model: 'gpt-4.1-mini' });
        assert.equal(noKey.status, 'UNVERIFIED');
        const fakeFetch = async () =>
            new Response(
                JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        process.env.ALLOW_LOCAL_LLM = 'true';
        const ready = await probeProviderHealth(
            { provider: 'openai_compatible', apiKey: 'sk-test', model: 'llama-3.3-70b', baseUrl: 'http://127.0.0.1:11434/v1' },
            fakeFetch as never,
        );
        assert.equal(ready.status, 'READY');
        const badModel = await probeProviderHealth({ provider: 'openai', apiKey: 'sk-test', model: 'text-embedding-3-small' });
        assert.equal(badModel.status, 'UNREACHABLE');
    });
});

describe('M10/L9 bound step-up tokens (non-DB paths)', () => {
    it('admin bindings are action+target and destructive actions are single-use', () => {
        assert.deepEqual(adminBinding('user.deleted', 'u9'), { action: 'user.deleted', targetId: 'u9', singleUse: true });
        assert.equal(SINGLE_USE_ADMIN_ACTIONS.has('user.deleted'), true);
        assert.equal(SINGLE_USE_ADMIN_ACTIONS.has('settings.retention_decrease'), true);
        assert.equal(SINGLE_USE_ADMIN_ACTIONS.has('user.suspend'), false);
    });

    it('a token minted for one binding does not satisfy another', async () => {
        const { token } = await issueStepUpToken('u1', { action: 'user.suspend', targetId: 'u2' });
        // Wrong target: rejected before any DB claim.
        assert.equal(
            await verifyStepUpToken(token, 'u1', { action: 'user.suspend', targetId: 'u3' }),
            false,
        );
        // Wrong action: rejected.
        assert.equal(
            await verifyStepUpToken(token, 'u1', { action: 'user.deleted', targetId: 'u2', singleUse: true }),
            false,
        );
        // Right binding, non-single-use: accepted.
        assert.equal(
            await verifyStepUpToken(token, 'u1', { action: 'user.suspend', targetId: 'u2' }),
            true,
        );
        // Legacy unbound tokens are rejected outright.
        const legacy = jwt.sign({ id: 'u1', type: 'step_up' }, process.env.JWT_SECRET!, { expiresIn: '5m' });
        assert.equal(
            await verifyStepUpToken(legacy, 'u1', { action: 'user.suspend', targetId: 'u2' }),
            false,
        );
    });
});
