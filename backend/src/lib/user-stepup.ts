import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { DeleteOtpError, generateDeleteAccountOtpChallenge, verifyDeleteAccountOtpChallenge, type OtpChallengePurpose } from './delete-otp';
import { renderAuthEmail } from './email';
import { sendMailDetailed } from './mailer';

/**
 * User-level step-up for destructive ledger actions (C3 hard delete): the
 * caller must re-prove identity with their password or a one-time email OTP,
 * mirroring the delete-account / reset-data credential check in auth routes.
 */
export type StepUpResult = { ok: true } | { ok: false; statusCode: number; error: string; code: string };

const jwtSecret = (): string => {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET environment variable is required');
    return secret;
};

export async function verifyUserStepUp(
    userId: string,
    body: { password?: unknown; otp?: unknown; challengeToken?: unknown },
    purpose: OtpChallengePurpose,
): Promise<StepUpResult> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, password: true, hasPassword: true },
    });
    if (!user) return { ok: false, statusCode: 404, error: 'User not found', code: 'USER_NOT_FOUND' };

    const password = typeof body.password === 'string' ? body.password : '';
    const otp = typeof body.otp === 'string' ? body.otp : '';
    const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken : '';

    if (password.length > 0) {
        if (!user.hasPassword) {
            return { ok: false, statusCode: 400, code: 'NO_PASSWORD_SET', error: 'Your account uses Google sign-in and has no password yet. Verify with an email OTP instead.' };
        }
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return { ok: false, statusCode: 400, code: 'INVALID_PASSWORD', error: 'Incorrect password. Please try again.' };
        return { ok: true };
    }

    if (otp.trim().length > 0 || challengeToken.length > 0) {
        try {
            await verifyDeleteAccountOtpChallenge(userId, otp, challengeToken, jwtSecret(), purpose);
            return { ok: true };
        } catch (err) {
            if (err instanceof DeleteOtpError) return { ok: false, statusCode: err.statusCode, error: err.message, code: err.code };
            throw err;
        }
    }

    return {
        ok: false,
        statusCode: 403,
        code: 'STEP_UP_REQUIRED',
        error: user.hasPassword ? 'Confirm your identity with your password or an email OTP to continue.' : 'Confirm your identity with an email OTP to continue.',
    };
}

export async function sendUserStepUpOtp(userId: string, purpose: OtpChallengePurpose, actionLabel: string) {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, hasPassword: true },
    });
    if (!user) return { ok: false as const, statusCode: 404, error: 'User not found', code: 'USER_NOT_FOUND' };

    const { code, challengeToken, maskedEmail, expiresInSeconds } = await generateDeleteAccountOtpChallenge(user.id, user.email, jwtSecret(), purpose);
    const emailHtml = renderAuthEmail({
        badge: actionLabel,
        tone: 'danger',
        preheader: `Your fynd.money verification code is ready.`,
        title: actionLabel,
        greeting: `Hi ${user.name},`,
        paragraphs: [
            `We received a request to ${actionLabel.toLowerCase()}.`,
            'Enter the 6-digit code below in fynd.money to confirm. This action cannot be undone.',
        ],
        otpCode: code,
        otpLabel: 'Verification code',
        expiryNotice: 'This verification code expires in 10 minutes and can only be used once.',
        securityNote: 'If you did not request this action, ignore this email and consider changing your password.',
    });
    const delivery = await sendMailDetailed(user.email, `fynd.money verification code: ${actionLabel}`, emailHtml);
    if (!delivery.ok) {
        const hint = user.hasPassword ? ' You can verify with your password instead.' : ' Configure SMTP on the server or create a password in Profile first.';
        return { ok: false as const, statusCode: 503, error: `Could not send verification email (${delivery.error || 'SMTP unavailable'}).${hint}`, code: 'EMAIL_SEND_FAILED' };
    }
    return { ok: true as const, challengeToken, maskedEmail, expiresInSeconds };
}
