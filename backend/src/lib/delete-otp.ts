import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const CHALLENGE_TTL_SECONDS = 10 * 60;
const MAX_OTP_ATTEMPTS = 5;

interface ChallengeState {
    attempts: number;
    consumed: boolean;
    expiresAt: number;
}

const challengeStates = new Map<string, ChallengeState>();

function pruneChallengeStates(now = Date.now()) {
    if (challengeStates.size < 250) return;
    for (const [jti, entry] of challengeStates.entries()) {
        if (entry.expiresAt <= now) {
            challengeStates.delete(jti);
        }
    }
}

export type OtpChallengePurpose = 'delete_account' | 'reset_data';

function getPurposeTokenType(purpose: OtpChallengePurpose): string {
    return purpose === 'delete_account' ? 'delete_account_otp' : 'reset_data_otp';
}

function hashDeleteOtp(
    userId: string,
    code: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
): string {
    const tag = purpose === 'delete_account' ? 'delete-otp' : 'reset-otp';
    return crypto.createHash('sha256').update(`${secret}:${tag}:${userId}:${code}`).digest('hex');
}

export function maskEmailAddress(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return email;
    if (local.length <= 2) return `${local[0] ?? '*'}*@${domain}`;
    return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 2, 2), 6))}@${domain}`;
}

export function generateDeleteAccountOtpChallenge(
    userId: string,
    email: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
) {
    const code = String(crypto.randomInt(100000, 1000000));
    const jti = crypto.randomUUID();
    const expiresAt = Date.now() + CHALLENGE_TTL_SECONDS * 1000;
    pruneChallengeStates();
    challengeStates.set(jti, { attempts: 0, consumed: false, expiresAt });

    const challengeToken = jwt.sign(
        {
            type: getPurposeTokenType(purpose),
            userId,
            email,
            codeHash: hashDeleteOtp(userId, code, secret, purpose),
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

export function verifyDeleteAccountOtpChallenge(
    userId: string,
    otp: string,
    challengeToken: string,
    secret: string,
    purpose: OtpChallengePurpose = 'delete_account',
): void {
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

    const state = challengeStates.get(decoded.jti);
    if (state) {
        if (state.consumed) {
            throw new DeleteOtpError(400, 'OTP_USED', 'Verification code has already been used. Request a new code.');
        }
        if (state.attempts >= MAX_OTP_ATTEMPTS) {
            throw new DeleteOtpError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new verification code.');
        }
    }

    const expectedBuf = Buffer.from(decoded.codeHash, 'hex');
    const actualBuf = Buffer.from(hashDeleteOtp(userId, cleanOtp, secret, purpose), 'hex');
    const matches =
        expectedBuf.length === actualBuf.length &&
        expectedBuf.length > 0 &&
        crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!matches) {
        const entry = state ?? { attempts: 0, consumed: false, expiresAt: Date.now() + CHALLENGE_TTL_SECONDS * 1000 };
        entry.attempts += 1;
        challengeStates.set(decoded.jti, entry);
        throw new DeleteOtpError(400, 'OTP_MISMATCH', 'Incorrect verification code. Please check your email and try again.');
    }

    const entry = state ?? { attempts: 0, consumed: true, expiresAt: Date.now() + CHALLENGE_TTL_SECONDS * 1000 };
    entry.consumed = true;
    challengeStates.set(decoded.jti, entry);
}
