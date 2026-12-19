import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from './prisma';

/**
 * Step-up authentication, bound to one action and target (M10, L9, M6).
 *
 * A sensitive action needs proof the human at the keyboard is still the
 * account holder, not just a stale 15-minute access token. The user re-enters
 * their password (or an emailed OTP for Google-only accounts) naming the
 * action they are about to take, and receives a five-minute token bound to
 * (user, action, target):
 *
 *     X-Step-Up: <token>          (user actions, e.g. MCP token creation)
 *     X-Admin-Step-Up: <token>    (admin panel actions)
 *
 * A token minted for one action or target is rejected for any other.
 * Destructive actions additionally make the token single-use: its jti is
 * claimed atomically in OtpChallenge on first presentation.
 */

export const STEP_UP_HEADER = 'x-admin-step-up';
export const USER_STEP_UP_HEADER = 'x-step-up';
export const STEP_UP_TTL_MS = 5 * 60 * 1000;

export type StepUpKind = 'admin-stepup' | 'user-stepup';

export interface StepUpBinding {
    action: string;
    targetId?: string | null;
    /** Destructive actions consume the token on first use. */
    singleUse?: boolean;
}

interface StepUpClaims {
    sub: string;
    type: StepUpKind;
    act: string;
    tgt: string;
    jti: string;
    su: boolean;
}

function secret(): string {
    const value = process.env.JWT_SECRET;
    if (!value) throw new Error('JWT_SECRET environment variable is required');
    return value;
}

const USE_PURPOSE = 'stepup_use';
const useHash = (jti: string) => crypto.createHash('sha256').update(`stepup-use:${jti}`).digest('hex');

export async function issueBoundStepUpToken(
    kind: StepUpKind,
    userId: string,
    binding: StepUpBinding,
): Promise<{ token: string; expiresAt: string }> {
    const jti = crypto.randomUUID();
    const claims: StepUpClaims = {
        sub: userId,
        type: kind,
        act: binding.action,
        tgt: binding.targetId ?? '',
        jti,
        su: Boolean(binding.singleUse),
    };
    if (claims.su) {
        // The claim row exists from issuance; consuming flips consumedAt once.
        await prisma.otpChallenge.create({
            data: {
                id: jti,
                userId,
                purpose: USE_PURPOSE,
                codeHash: useHash(jti),
                expiresAt: new Date(Date.now() + STEP_UP_TTL_MS),
            },
        });
    }
    const token = jwt.sign(claims, secret(), { expiresIn: Math.floor(STEP_UP_TTL_MS / 1000) });
    return { token, expiresAt: new Date(Date.now() + STEP_UP_TTL_MS).toISOString() };
}

export interface StepUpVerification {
    ok: boolean;
    reason?: 'missing' | 'invalid' | 'wrong_action' | 'wrong_target' | 'already_used';
}

/**
 * Verifies a step-up token for exactly this action and target. Single-use
 * tokens are claimed atomically here, so a replay — even a concurrent one —
 * is rejected.
 */
export async function verifyBoundStepUpToken(
    kind: StepUpKind,
    token: string | undefined,
    userId: string,
    binding: StepUpBinding,
): Promise<StepUpVerification> {
    if (!token) return { ok: false, reason: 'missing' };
    let decoded: Partial<StepUpClaims>;
    try {
        decoded = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as Partial<StepUpClaims>;
    } catch {
        return { ok: false, reason: 'invalid' };
    }
    if (decoded.type !== kind || decoded.sub !== userId || !decoded.jti) return { ok: false, reason: 'invalid' };
    if (decoded.act !== binding.action) return { ok: false, reason: 'wrong_action' };
    if ((decoded.tgt ?? '') !== (binding.targetId ?? '')) return { ok: false, reason: 'wrong_target' };
    if (decoded.su) {
        const claimed = await prisma.otpChallenge.updateMany({
            where: { id: decoded.jti, userId, purpose: USE_PURPOSE, consumedAt: null, expiresAt: { gt: new Date() } },
            data: { consumedAt: new Date() },
        });
        if (claimed.count !== 1) return { ok: false, reason: 'already_used' };
    }
    return { ok: true };
}
