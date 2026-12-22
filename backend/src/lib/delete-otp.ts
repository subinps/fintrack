import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from './prisma';

const CHALLENGE_TTL_SECONDS = 10 * 60;
const MAX_OTP_ATTEMPTS = 5;

export type OtpChallengePurpose = 'delete_account' | 'reset_data' | 'hard_delete_account';

export interface OtpChallengeRecord {
    id: string;
    userId: string;
    purpose: string;
    codeHash: string;
    attempts: number;
    consumedAt: Date | null;
    expiresAt: Date;
}

export interface OtpChallengeStore {
    create: (data: { id: string; userId: string; purpose: string; codeHash: string; expiresAt: Date }) => Promise<void>;
    /** L16: issuing a new challenge kills every older live one for the purpose. */
    invalidatePrior?: (userId: string, purpose: string) => Promise<void>;
    findUnique: (id: string) => Promise<OtpChallengeRecord | null>;
    incrementAttempts: (id: string) => Promise<void>;
    /** Atomically increments attempts before verifying so concurrent guesses cannot bypass MAX_OTP_ATTEMPTS. */
    claimAttempt?: (id: string, maxAttempts: number) => Promise<boolean>;
    consume: (id: string, maxAttempts: number) => Promise<boolean>;
}

export const prismaOtpChallengeStore: OtpChallengeStore = {
    async invalidatePrior(userId, purpose) {
        await prisma.otpChallenge.updateMany({
            where: { userId, purpose, consumedAt: null },
            data: { consumedAt: new Date() },
        });
    },
    async create(data) {
        await prisma.otpChallenge.create({
            data: {
                id: data.id,
                userId: data.userId,
                purpose: data.purpose,
                codeHash: data.codeHash,
                attempts: 0,
                expiresAt: data.expiresAt,
            },
        });
    },
    async findUnique(id) {
        return prisma.otpChallenge.findUnique({ where: { id } });
    },
    async incrementAttempts(id) {
        await prisma.otpChallenge.updateMany({
            where: { id, consumedAt: null },
            data: { attempts: { increment: 1 } },
        });
    },
    async claimAttempt(id, maxAttempts) {
        const updated = await prisma.otpChallenge.updateMany({
            where: {
                id,
                consumedAt: null,
                attempts: { lt: maxAttempts },
            },
            data: { attempts: { increment: 1 } },
        });
        return updated.count === 1;
    },
    async consume(id, maxAttempts) {
        const updated = await prisma.otpChallenge.updateMany({
            where: {
                id,
                consumedAt: null,
                attempts: { lte: maxAttempts },
            },
            data: { consumedAt: new Date() },
        });
        return updated.count === 1;
    },
};

function getPurposeTokenType(purpose: OtpChallengePurpose): string {
    return purpose === 'delete_account' ? 'delete_account_otp' : purpose === 'reset_data' ? 'reset_data_otp' : 'hard_delete_account_otp';
}

function hashDeleteOtp(
    userId: string,
    code: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
): string {
    const tag = purpose === 'delete_account' ? 'delete-otp' : purpose === 'reset_data' ? 'reset-otp' : 'hard-delete-otp';
    return crypto.createHash('sha256').update(`${secret}:${tag}:${userId}:${code}`).digest('hex');
}

export function maskEmailAddress(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return '***';
    if (local.length <= 2) return `${local[0] ?? '*'}*@${domain}`;
    return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 2, 2), 6))}@${domain}`;
}

export async function generateDeleteAccountOtpChallenge(
    userId: string,
    email: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
    store: OtpChallengeStore = prismaOtpChallengeStore,
) {
    const code = String(crypto.randomInt(100000, 1000000));
    const jti = crypto.randomUUID();
    const codeHash = hashDeleteOtp(userId, code, secret, purpose);
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_SECONDS * 1000);

    // Only the newest challenge may ever verify: older live codes die here,
    // so parallel challenges cannot multiply the guessing budget (L16).
    await store.invalidatePrior?.(userId, purpose);
    await store.create({
        id: jti,
        userId,
        purpose,
        codeHash,
        expiresAt,
    });

    const challengeToken = jwt.sign(
        {
            type: getPurposeTokenType(purpose),
            userId,
            email,
            codeHash,
            jti,
        },
        secret,
        { algorithm: 'HS256', expiresIn: CHALLENGE_TTL_SECONDS },
    );

    return {
        code,
        challengeToken,
        maskedEmail: maskEmailAddress(email),
        expiresInSeconds: CHALLENGE_TTL_SECONDS,
    };
}

export class DeleteOtpError extends Error {
    constructor(
        public readonly statusCode: number,
        public readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

export async function verifyDeleteAccountOtpChallenge(
    userId: string,
    otp: string,
    challengeToken: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
    store: OtpChallengeStore = prismaOtpChallengeStore,
): Promise<void> {
    const cleanOtp = typeof otp === 'string' ? otp.replace(/\s+/g, '') : '';
    if (!/^\d{6}$/.test(cleanOtp)) {
        throw new DeleteOtpError(400, 'INVALID_OTP_FORMAT', 'Enter the 6-digit verification code sent to your email.');
    }
    if (!challengeToken || typeof challengeToken !== 'string') {
        throw new DeleteOtpError(400, 'OTP_CHALLENGE_MISSING', 'Request a verification code first.');
    }

    let decoded: { type?: string; userId?: string; codeHash?: string; jti?: string };
    try {
        decoded = jwt.verify(challengeToken, secret, { algorithms: ['HS256'] }) as typeof decoded;
    } catch {
        throw new DeleteOtpError(400, 'OTP_EXPIRED', 'Verification code expired. Request a new code.');
    }

    if (decoded.type !== getPurposeTokenType(purpose) || decoded.userId !== userId || !decoded.codeHash || !decoded.jti) {
        throw new DeleteOtpError(400, 'OTP_INVALID', 'Invalid verification challenge. Request a new code.');
    }

    const row = await store.findUnique(decoded.jti);
    if (!row || row.userId !== userId || row.purpose !== purpose) {
        throw new DeleteOtpError(400, 'OTP_INVALID', 'Verification challenge not found or invalidated. Request a new code.');
    }
    if (row.expiresAt.getTime() <= Date.now()) {
        throw new DeleteOtpError(400, 'OTP_EXPIRED', 'Verification code expired. Request a new code.');
    }
    if (row.consumedAt) {
        throw new DeleteOtpError(400, 'OTP_USED', 'Verification code has already been used. Request a new code.');
    }
    if (row.attempts >= MAX_OTP_ATTEMPTS) {
        throw new DeleteOtpError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new verification code.');
    }

    if (store.claimAttempt) {
        const claimedAttempt = await store.claimAttempt(row.id, MAX_OTP_ATTEMPTS);
        if (!claimedAttempt) {
            throw new DeleteOtpError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new verification code.');
        }
    }

    const expectedBuf = Buffer.from(row.codeHash, 'hex');
    const tokenBuf = Buffer.from(decoded.codeHash, 'hex');
    const actualBuf = Buffer.from(hashDeleteOtp(userId, cleanOtp, secret, purpose), 'hex');
    const matches =
        expectedBuf.length === actualBuf.length &&
        tokenBuf.length === expectedBuf.length &&
        expectedBuf.length > 0 &&
        crypto.timingSafeEqual(expectedBuf, actualBuf) &&
        crypto.timingSafeEqual(tokenBuf, actualBuf);

    if (!matches) {
        if (!store.claimAttempt) {
            await store.incrementAttempts(row.id);
        }
        throw new DeleteOtpError(400, 'OTP_MISMATCH', 'Incorrect verification code. Please check your email and try again.');
    }

    const consumed = await store.consume(row.id, MAX_OTP_ATTEMPTS);
    if (!consumed) {
        throw new DeleteOtpError(400, 'OTP_USED', 'Verification code has already been used or exceeded attempts. Request a new code.');
    }
}
