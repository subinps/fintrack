import jwt from 'jsonwebtoken';

/**
 * Step-up authentication.
 *
 * A sensitive admin action needs proof that the human at the keyboard is still
 * the account holder, not just a stale browser session. The admin re-enters the
 * password (or an email OTP when the account has no password) and receives a
 * short-lived, purpose-bound token they must send back on the action itself:
 *
 *     X-Admin-Step-Up: <token>
 *
 * The token is a signed JWT bound to one user id, expires in ten minutes and is
 * rejected by every route except the step-up guard, so it cannot stand in for an
 * access token.
 */

export const STEP_UP_HEADER = 'x-admin-step-up';
export const STEP_UP_TTL_MS = 10 * 60 * 1000;

interface StepUpClaims {
    sub: string;
    type: 'admin-stepup';
}

function secret(): string {
    const value = process.env.JWT_SECRET;
    if (!value) throw new Error('JWT_SECRET environment variable is required');
    return value;
}

export function issueStepUpToken(userId: string): { token: string; expiresAt: string } {
    const token = jwt.sign({ sub: userId, type: 'admin-stepup' } satisfies StepUpClaims, secret(), {
        expiresIn: Math.floor(STEP_UP_TTL_MS / 1000),
    });
    return { token, expiresAt: new Date(Date.now() + STEP_UP_TTL_MS).toISOString() };
}

export function verifyStepUpToken(token: string | undefined, userId: string): boolean {
    if (!token) return false;
    try {
        const decoded = jwt.verify(token, secret()) as Partial<StepUpClaims>;
        return decoded.type === 'admin-stepup' && decoded.sub === userId;
    } catch {
        return false;
    }
}
