import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import {
    canonicalGmailLocal,
    findOrCreateGoogleUser,
    findUserByEmail,
    normalizeEmail,
} from '../src/lib/auth-users';
import {
    getHtmlEmail,
    renderAuthEmail,
    renderVerificationResultPage,
} from '../src/lib/email';

describe('auth email normalization & linking helpers', () => {
    const origAllowSignup = process.env.ALLOW_SIGNUP;
    const originalFindFirst = prisma.user.findFirst;
    const originalFindUnique = prisma.user.findUnique;
    const originalCreate = prisma.user.create;
    const originalUpdate = prisma.user.update;
    const originalQueryRaw = prisma.$queryRaw;

    afterEach(() => {
        if (origAllowSignup === undefined) delete process.env.ALLOW_SIGNUP;
        else process.env.ALLOW_SIGNUP = origAllowSignup;
        prisma.user.findFirst = originalFindFirst;
        prisma.user.findUnique = originalFindUnique;
        prisma.user.create = originalCreate;
        prisma.user.update = originalUpdate;
        prisma.$queryRaw = originalQueryRaw;
    });

    it('normalizes email case and Gmail dot aliases while preserving +tags and non-Gmail dots', () => {
        assert.equal(normalizeEmail('  Alex.Mercer@Gmail.COM '), 'alex.mercer@gmail.com');
        assert.equal(canonicalGmailLocal('Alex.M.E@gmail.com'), 'alexme');
        assert.equal(canonicalGmailLocal('alex.mercer+fynd@googlemail.com'), 'alexmercer+fynd');
        assert.equal(canonicalGmailLocal('first.last@company.com'), null);
    });

    it('links an existing email-password user when signing in with Google instead of creating a duplicate', async () => {
        let createCalled = false;
        let updatedData: Record<string, unknown> | null = null;
        const existingUser = {
            id: 'user-1',
            email: 'alex@example.com',
            name: 'Alex',
            password: 'bcrypt-hash-from-signup',
            hasPassword: true,
            googleId: null,
            isVerified: false,
            verificationToken: 'tok',
            verificationTokenExpiry: new Date(),
        };

        prisma.user.findUnique = (async () => null) as unknown as typeof prisma.user.findUnique;
        prisma.user.findFirst = (async () => existingUser) as unknown as typeof prisma.user.findFirst;
        prisma.user.create = (async () => {
            createCalled = true;
            return existingUser;
        }) as unknown as typeof prisma.user.create;
        prisma.user.update = (async (args: { data: Record<string, unknown> }) => {
            updatedData = args.data;
            return { ...existingUser, ...args.data };
        }) as unknown as typeof prisma.user.update;

        const linked = await findOrCreateGoogleUser('Alex@example.com', 'Alex', 'google-sub-123');
        assert.equal(createCalled, false);
        assert.equal(linked.id, 'user-1');
        assert.equal(linked.hasPassword, true);
        assert.equal(linked.googleId, 'google-sub-123');
        assert.equal(linked.isVerified, true);
        assert.deepEqual(updatedData, {
            isVerified: true,
            verificationToken: null,
            verificationTokenExpiry: null,
            googleId: 'google-sub-123',
        });
    });

    it('creates brand-new Google users with hasPassword=false so email auth asks them to set a password', async () => {
        process.env.ALLOW_SIGNUP = 'open';
        let createdData: Record<string, unknown> | null = null;

        prisma.user.findUnique = (async () => null) as unknown as typeof prisma.user.findUnique;
        prisma.user.findFirst = (async () => null) as unknown as typeof prisma.user.findFirst;
        prisma.$queryRaw = (async () => []) as unknown as typeof prisma.$queryRaw;
        prisma.user.create = (async (args: { data: Record<string, unknown> }) => {
            createdData = args.data;
            return { id: 'user-google', ...args.data };
        }) as unknown as typeof prisma.user.create;

        const created = await findOrCreateGoogleUser('New.User@gmail.com', 'New User', 'google-sub-999');
        assert.equal(created.id, 'user-google');
        assert.equal(createdData?.email, 'new.user@gmail.com');
        assert.equal(createdData?.hasPassword, false);
        assert.equal(createdData?.googleId, 'google-sub-999');
        assert.equal(createdData?.isVerified, true);
    });

    it('falls back to Gmail canonical query when exact insensitive lookup misses a dot variant', async () => {
        const gmailUser = { id: 'gmail-1', email: 'john.doe@gmail.com', hasPassword: true };
        let lookupId: string | undefined;

        prisma.user.findFirst = (async () => null) as unknown as typeof prisma.user.findFirst;
        prisma.$queryRaw = (async () => [{ id: 'gmail-1' }]) as unknown as typeof prisma.$queryRaw;
        prisma.user.findUnique = (async (args: { where: { id?: string } }) => {
            lookupId = args.where.id;
            return gmailUser;
        }) as unknown as typeof prisma.user.findUnique;

        const found = await findUserByEmail('johndoe@gmail.com');
        assert.equal(lookupId, 'gmail-1');
        assert.equal(found?.id, 'gmail-1');
    });
});

describe('email templates & verification result pages', () => {
    it('renders structured auth emails without escaping <br> tags into raw entities and blocks unsafe URLs', () => {
        const html = getHtmlEmail(
            'Verify <script>alert(1)</script>',
            'Hi Alex,<br><br>Click below to verify.',
            'Verify',
            'javascript:alert(1)',
        );
        assert.equal(html.includes('&lt;br&gt;'), false);
        assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
        assert.equal(html.includes('javascript:alert(1)'), false);

        const rich = renderAuthEmail({
            badge: 'Create password',
            title: 'Create your fynd.money password',
            greeting: 'Hi Alex,',
            paragraphs: ['Line one.\nLine two.'],
            buttonText: 'Create Password',
            buttonUrl: 'https://fynd.example/reset-password?token=abc&mode=setup',
            expiryNotice: 'Expires in 1 hour.',
        });
        assert.equal(rich.includes('CREATE PASSWORD'.toLowerCase()) || rich.includes('Create password'), true);
        assert.equal(rich.includes('Line one.<br>Line two.'), true);
        assert.equal(rich.includes('https://fynd.example/reset-password?token=abc&amp;mode=setup'), true);
        assert.equal(rich.includes('Expires in 1 hour.'), true);

        const otpEmail = renderAuthEmail({
            badge: 'Security check',
            tone: 'amber',
            title: 'Verify this action',
            greeting: 'Hi Alex,',
            paragraphs: ['Enter the 6-digit code below.'],
            otpCode: '482910',
            otpLabel: 'Security verification code',
            expiryNotice: 'Expires in 10 minutes.',
        });
        assert.equal(otpEmail.includes('482910'), true);
        assert.equal(otpEmail.includes('Security verification code'), true);
        assert.equal(otpEmail.includes('#fbbf24'), true);
        assert.equal(otpEmail.includes('Expires in 10 minutes.'), true);

        const dangerEmail = renderAuthEmail({
            badge: 'Account deletion',
            tone: 'danger',
            title: 'Confirm account deletion',
            paragraphs: ['Confirm deletion.'],
            otpCode: '<script>1</script>',
        });
        assert.equal(dangerEmail.includes('#f87171'), true);
        assert.equal(dangerEmail.includes('<script>1</script>'), false);
        assert.equal(dangerEmail.includes('&lt;script&gt;1&lt;/script&gt;'), true);
    });

    it('renders CSP-safe verification result pages for verified, expired, resent, and invalid links', () => {
        const verified = renderVerificationResultPage({
            status: 'verified',
            loginUrl: 'https://fynd.example/login',
        });
        assert.equal(verified.includes('Your email is verified'), true);
        assert.equal(verified.includes('fyndmoney://auth/login'), true);

        const expired = renderVerificationResultPage({
            status: 'expired',
            loginUrl: 'https://fynd.example/login',
            resendToken: 'tok-123',
        });
        assert.equal(expired.includes('<form method="POST" action="/api/auth/verify/resend">'), true);
        assert.equal(expired.includes('<script'), false);

        const invalid = renderVerificationResultPage({
            status: 'invalid',
            loginUrl: 'https://fynd.example/login',
        });
        assert.equal(invalid.includes('Verification link invalid'), true);
    });
});
