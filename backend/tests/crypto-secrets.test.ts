import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { decryptSecrets, encryptSecrets, SecretsDecryptError } from '../src/services/automation';
import { signSplitInviteToken, verifySplitInviteToken } from '../src/lib/split-invite-token';
import { validateRuntimeEnv } from '../src/lib/env';

describe('secret handling & key separation (SEC-08)', () => {
    const origJwt = process.env.JWT_SECRET;
    const origEnc = process.env.ENCRYPTION_KEY;
    const origDb = process.env.DATABASE_URL;
    const origNodeEnv = process.env.NODE_ENV;

    afterEach(() => {
        if (origJwt === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = origJwt;

        if (origEnc === undefined) delete process.env.ENCRYPTION_KEY;
        else process.env.ENCRYPTION_KEY = origEnc;

        if (origDb === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = origDb;

        if (origNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = origNodeEnv;
    });

    it('fails closed in encryptSecrets and decryptSecrets when ENCRYPTION_KEY is missing even if JWT_SECRET is set', () => {
        delete process.env.ENCRYPTION_KEY;
        process.env.JWT_SECRET = 'jwt-secret-still-present-32-characters-long';
        assert.throws(() => encryptSecrets({ apiKey: 'secret-1' }), /ENCRYPTION_KEY/);
        // L20: decrypt failure is loud, never a silent {}.
        assert.throws(() => decryptSecrets('AAAA', 'BBBB'), SecretsDecryptError);
    });

    it('separates ENCRYPTION_KEY from JWT_SECRET so rotating JWT_SECRET preserves encrypted secrets', () => {
        process.env.JWT_SECRET = 'jwt-secret-one-at-least-32-characters-long';
        process.env.ENCRYPTION_KEY = 'enc-key-dedicated-at-least-32-characters-long';

        const { encryptedSecrets, secretsIv } = encryptSecrets({ apiKey: 'sk-test-123' });
        process.env.JWT_SECRET = 'jwt-secret-rotated-at-least-32-characters-long';

        const decrypted = decryptSecrets(encryptedSecrets, secretsIv);
        assert.deepEqual(decrypted, { apiKey: 'sk-test-123' });
    });

    it('rejects legacy SHA256(JWT_SECRET) and HKDF(JWT_SECRET) ciphertexts without legacy fallback', () => {
        const legacyJwt = 'legacy-jwt-secret-at-least-32-characters-long';
        process.env.JWT_SECRET = legacyJwt;
        process.env.ENCRYPTION_KEY = 'new-dedicated-encryption-key-32-chars-long';

        const iv = crypto.randomBytes(12);
        const legacyKey = crypto.createHash('sha256').update(legacyJwt).digest();
        const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv);
        const body = Buffer.concat([cipher.update(JSON.stringify({ apiKey: 'legacy-key' }), 'utf8'), cipher.final()]);
        const tag = cipher.getAuthTag();

        // L20: legacy-key ciphertexts are rejected loudly, not as {}.
        assert.throws(
            () => decryptSecrets(Buffer.concat([body, tag]).toString('base64'), iv.toString('base64')),
            SecretsDecryptError,
        );
    });

    it('refuses dev-secret fallback and legacy raw JWT verification in split invite tokens', () => {
        delete process.env.JWT_SECRET;
        assert.throws(() => signSplitInviteToken({ groupId: 'g1', memberId: 'm1', userId: 'u1' }), /JWT_SECRET/);

        const forgedDev = jwt.sign(
            { type: 'split_invite', groupId: 'g1', memberId: 'm1', userId: 'u1' },
            'dev-secret',
            { algorithm: 'HS256', expiresIn: '7d' },
        );
        assert.equal(verifySplitInviteToken(forgedDev), null);

        process.env.JWT_SECRET = 'jwt-secret-at-least-32-characters-long';
        const rawJwtSigned = jwt.sign(
            { type: 'split_invite', groupId: 'g1', memberId: 'm1', userId: 'u1' },
            process.env.JWT_SECRET,
            { algorithm: 'HS256', expiresIn: '7d' },
        );
        assert.equal(verifySplitInviteToken(rawJwtSigned), null);
    });

    it('requires JWT_SECRET and production ENCRYPTION_KEY in validateRuntimeEnv', () => {
        delete process.env.JWT_SECRET;
        delete process.env.ENCRYPTION_KEY;
        process.env.NODE_ENV = 'production';
        process.env.DATABASE_URL = 'postgresql://localhost/test';
        const missing = validateRuntimeEnv({ requireSmtpInProd: false });
        assert.equal(missing.ok, false);
        assert.ok(missing.errors.some((e) => e.includes('JWT_SECRET')));
        assert.ok(missing.errors.some((e) => e.includes('ENCRYPTION_KEY')));
    });
});
