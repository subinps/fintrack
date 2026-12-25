import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    isEmailVerificationRequired,
    isGoogleIdTokenConfigured,
    isGoogleOAuthConfigured,
    isSmtpConfigured,
    isSmtpRequiredInProd,
} from '../src/lib/auth-capabilities';
import { validateRuntimeEnv } from '../src/lib/env';

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
    const previous: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(vars)) {
        previous[key] = process.env[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    try {
        fn();
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

describe('self-host auth capabilities and runtime env', () => {
    it('auto-verifies non-open signups when SMTP is omitted and keeps verification when SMTP is configured', () => {
        withEnv(
            { SMTP_HOST: undefined, EMAIL_VERIFICATION_REQUIRED: undefined },
            () => {
                assert.equal(isSmtpConfigured(), false);
                assert.equal(isEmailVerificationRequired('first-user'), false);
                assert.equal(isEmailVerificationRequired('closed'), false);
                assert.equal(isEmailVerificationRequired('open'), true);
            },
        );

        withEnv(
            { SMTP_HOST: 'smtp.example.com', EMAIL_VERIFICATION_REQUIRED: undefined },
            () => {
                assert.equal(isSmtpConfigured(), true);
                assert.equal(isEmailVerificationRequired('first-user'), true);
                assert.equal(isEmailVerificationRequired('open'), true);
            },
        );

        withEnv(
            { SMTP_HOST: undefined, EMAIL_VERIFICATION_REQUIRED: 'false' },
            () => {
                assert.equal(isEmailVerificationRequired('open'), false);
            },
        );

        withEnv(
            { SMTP_HOST: 'smtp.example.com', EMAIL_VERIFICATION_REQUIRED: 'false' },
            () => {
                assert.equal(isEmailVerificationRequired('first-user'), false);
            },
        );
    });

    it('detects optional Google OAuth flags cleanly', () => {
        withEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }, () => {
            assert.equal(isGoogleOAuthConfigured(), false);
            assert.equal(isGoogleIdTokenConfigured(), false);
        });
        withEnv({ GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: undefined }, () => {
            assert.equal(isGoogleOAuthConfigured(), false);
            assert.equal(isGoogleIdTokenConfigured(), true);
        });
        withEnv({ GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'secret' }, () => {
            assert.equal(isGoogleOAuthConfigured(), true);
            assert.equal(isGoogleIdTokenConfigured(), true);
        });
    });

    it('allows production boot without SMTP by default, and fails when SMTP_REQUIRED=true', () => {
        const strongSecret = 'a'.repeat(40);
        const otherSecret = 'b'.repeat(40);
        withEnv(
            {
                NODE_ENV: 'production',
                DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
                JWT_SECRET: strongSecret,
                ENCRYPTION_KEY: otherSecret,
                PUBLIC_URL: 'https://money.example.com',
                ALLOW_SIGNUP: 'first-user',
                SMTP_HOST: undefined,
                SMTP_USER: undefined,
                SMTP_PASS: undefined,
                SMTP_REQUIRED: undefined,
                EMAIL_VERIFICATION_REQUIRED: undefined,
            },
            () => {
                assert.equal(isSmtpRequiredInProd(), false);
                const res = validateRuntimeEnv();
                assert.equal(res.ok, true);
                assert.equal(res.errors.length, 0);
                assert.ok(res.warnings.some((w) => w.includes('SMTP is not configured')));
            },
        );

        withEnv(
            {
                NODE_ENV: 'production',
                DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
                JWT_SECRET: strongSecret,
                ENCRYPTION_KEY: otherSecret,
                PUBLIC_URL: 'https://money.example.com',
                SMTP_HOST: undefined,
                SMTP_REQUIRED: 'true',
            },
            () => {
                assert.equal(isSmtpRequiredInProd(), true);
                const res = validateRuntimeEnv();
                assert.equal(res.ok, false);
                assert.ok(res.errors.some((e) => e.includes('SMTP_HOST')));
            },
        );
    });
});
