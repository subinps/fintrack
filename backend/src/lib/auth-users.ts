import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Prisma, type User } from '@prisma/client';
import { prisma } from './prisma';
import { normalizeTimeZone } from './dates';
import { getSignupModeSetting } from './admin-settings';

export type SignupMode = 'open' | 'first-user' | 'closed';

export class SignupDisabledError extends Error {
    readonly statusCode = 403;
    readonly code = 'SIGNUP_DISABLED';

    constructor(message = 'New registrations are disabled on this server.') {
        super(message);
        this.name = 'SignupDisabledError';
    }
}

export function getSignupMode(raw: string | undefined = process.env.ALLOW_SIGNUP): SignupMode {
    const normalized = (raw ?? '').trim().toLowerCase();
    if (normalized === 'closed' || normalized === 'false' || normalized === '0' || normalized === 'disabled' || normalized === 'no') {
        return 'closed';
    }
    if (normalized === 'open' || normalized === 'true' || normalized === '1' || normalized === 'yes') {
        return 'open';
    }
    return 'first-user';
}

export async function getEffectiveSignupMode(): Promise<SignupMode> {
    const override = await getSignupModeSetting();
    return override ?? getSignupMode();
}

export async function isSignupAllowed(): Promise<boolean> {
    // The admin panel can override the environment default at runtime.
    const mode = await getEffectiveSignupMode();
    if (mode === 'closed') return false;
    if (mode === 'open') return true;
    return (await prisma.user.count()) === 0;
}

export async function assertSignupAllowed(): Promise<void> {
    const mode = await getEffectiveSignupMode();
    if (mode === 'open') return;
    if (mode === 'first-user' && (await prisma.user.count()) === 0) return;
    throw new SignupDisabledError(
        mode === 'first-user'
            ? 'Registration is limited to the first owner account on this deployment.'
            : 'New registrations are disabled on this deployment.',
    );
}

export function normalizeEmail(raw: string): string {
    return raw.trim().toLowerCase();
}

/**
 * Splits a Gmail/Googlemail address into its dotless canonical local-part (keeping any +tag)
 * so `first.last@gmail.com` and `firstlast@gmail.com` resolve to the same fynd.money account.
 */
export function canonicalGmailLocal(rawEmail: string): string | null {
    const normalized = normalizeEmail(rawEmail);
    const atIndex = normalized.lastIndexOf('@');
    if (atIndex <= 0) return null;
    const local = normalized.slice(0, atIndex);
    const domain = normalized.slice(atIndex + 1);
    if (domain !== 'gmail.com' && domain !== 'googlemail.com') return null;

    const plusIndex = local.indexOf('+');
    const head = plusIndex >= 0 ? local.slice(0, plusIndex) : local;
    const tag = plusIndex >= 0 ? local.slice(plusIndex) : '';
    const dotless = head.replace(/\./g, '');
    if (!dotless) return null;
    return `${dotless}${tag}`;
}

/**
 * Finds an existing User regardless of email casing (PostgreSQL unique constraint is case-sensitive)
 * or Gmail dot variants (`a.b@gmail.com` vs `ab@gmail.com`). Prefers accounts with a password set
 * and older createdAt so pre-existing duplicate rows resolve deterministically without creating a third.
 */
export async function findUserByEmail(rawEmail: string): Promise<User | null> {
    const normalized = normalizeEmail(rawEmail);
    if (!normalized) return null;

    const direct = await prisma.user.findFirst({
        where: { email: { equals: normalized, mode: 'insensitive' } },
        orderBy: [{ hasPassword: 'desc' }, { createdAt: 'asc' }],
    });
    if (direct) return direct;

    const gmailLocal = canonicalGmailLocal(normalized);
    if (!gmailLocal) return null;

    const candidates = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT id
        FROM "User"
        WHERE LOWER(SPLIT_PART(email, '@', 2)) IN ('gmail.com', 'googlemail.com')
          AND CONCAT(
              REPLACE(LOWER(SPLIT_PART(SPLIT_PART(email, '@', 1), '+', 1)), '.', ''),
              CASE
                  WHEN POSITION('+' IN SPLIT_PART(email, '@', 1)) > 0
                  THEN LOWER(SUBSTRING(SPLIT_PART(email, '@', 1) FROM POSITION('+' IN SPLIT_PART(email, '@', 1))))
                  ELSE ''
              END
          ) = ${gmailLocal}
        ORDER BY "hasPassword" DESC, "createdAt" ASC
        LIMIT 1
    `);

    const matchId = candidates[0]?.id;
    if (!matchId) return null;
    return prisma.user.findUnique({ where: { id: matchId } });
}

export async function findOrCreateGoogleUser(
    email: string,
    name?: string | null,
    googleSub?: string | null,
    timezone?: string | null,
): Promise<User> {
    const normalizedEmail = normalizeEmail(email);
    const cleanSub = googleSub?.trim() || null;
    const displayName = ((name && name.trim()) || normalizedEmail.split('@')[0] || 'fynd.money User').slice(0, 120);

    // 1. Existing Google-linked user by immutable Google sub ID
    if (cleanSub) {
        const bySub = await prisma.user.findUnique({ where: { googleId: cleanSub } });
        if (bySub) {
            if (!bySub.isVerified) {
                return prisma.user.update({
                    where: { id: bySub.id },
                    data: { isVerified: true, verificationToken: null, verificationTokenExpiry: null },
                });
            }
            return bySub;
        }
    }

    // 2. Existing user matching email (case-insensitive / Gmail canonical) -> link without wiping password
    const existing = await findUserByEmail(normalizedEmail);
    if (existing) {
        const updateData: Prisma.UserUpdateInput = {};
        if (!existing.isVerified) {
            updateData.isVerified = true;
            updateData.verificationToken = null;
            updateData.verificationTokenExpiry = null;
        }
        if (cleanSub && !existing.googleId) {
            updateData.googleId = cleanSub;
        }
        if (Object.keys(updateData).length > 0) {
            return prisma.user.update({
                where: { id: existing.id },
                data: updateData,
            });
        }
        return existing;
    }

    // 3. Brand-new Google user: enforce registration control before creating a user row
    await assertSignupAllowed();
    const placeholderPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
    try {
        return await prisma.user.create({
            data: {
                email: normalizedEmail,
                name: displayName,
                password: placeholderPassword,
                hasPassword: false,
                googleId: cleanSub,
                timezone: normalizeTimeZone(timezone),
                isVerified: true,
            },
        });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            if (cleanSub) {
                const bySub = await prisma.user.findUnique({ where: { googleId: cleanSub } });
                if (bySub) return bySub;
            }
            const retry = await findUserByEmail(normalizedEmail);
            if (retry) return retry;
        }
        throw error;
    }
}
