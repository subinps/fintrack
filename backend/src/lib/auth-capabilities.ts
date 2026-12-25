import { getEffectiveSignupMode, isSignupAllowed, type SignupMode } from './auth-users';

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);
const FALSY = new Set(['0', 'false', 'no', 'off']);

function parseBoolEnv(raw: string | undefined): boolean | undefined {
    const normalized = raw?.trim().toLowerCase();
    if (!normalized) return undefined;
    if (TRUTHY.has(normalized)) return true;
    if (FALSY.has(normalized)) return false;
    return undefined;
}

/**
 * True when an outbound SMTP host is configured. Username/password are optional
 * so self-hosters can point SMTP_HOST at a local relay like Mailpit/MailHog.
 */
export function isSmtpConfigured(): boolean {
    return Boolean(process.env.SMTP_HOST?.trim());
}

/**
 * Whether missing SMTP should abort startup in NODE_ENV=production.
 * Defaults to false so self-hosters can run without email infrastructure;
 * hosted deployments should set SMTP_REQUIRED=true to fail closed.
 */
export function isSmtpRequiredInProd(): boolean {
    return parseBoolEnv(process.env.SMTP_REQUIRED) === true;
}

/**
 * True when server-side Google OAuth sign-in (authorization code flow) is enabled.
 */
export function isGoogleOAuthConfigured(): boolean {
    return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

/**
 * True when Google ID token verification is possible (only client id needed).
 */
export function isGoogleIdTokenConfigured(): boolean {
    return Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
}

/**
 * Whether newly registered password accounts must verify their email before login.
 *
 * - Explicit EMAIL_VERIFICATION_REQUIRED=true/false always wins.
 * - Otherwise, verification is enabled whenever SMTP is configured.
 * - Without SMTP, first-user/closed self-host deployments auto-verify so the owner
 *   is never locked out; open multi-user instances keep verification enabled to
 *   prevent arbitrary email squatting unless the operator explicitly opts out.
 */
export function isEmailVerificationRequired(signupMode: SignupMode): boolean {
    const explicit = parseBoolEnv(process.env.EMAIL_VERIFICATION_REQUIRED);
    if (explicit !== undefined) return explicit;
    if (isSmtpConfigured()) return true;
    return signupMode === 'open';
}

export interface AuthCapabilities {
    smtpConfigured: boolean;
    emailVerificationRequired: boolean;
    googleEnabled: boolean;
    googleIdTokenEnabled: boolean;
    signupAllowed: boolean;
    signupMode: SignupMode;
    passwordResetAvailable: boolean;
    emailOtpAvailable: boolean;
}

export async function getAuthCapabilities(): Promise<AuthCapabilities> {
    const smtpConfigured = isSmtpConfigured();
    const signupMode = await getEffectiveSignupMode().catch(() => 'first-user' as SignupMode);
    const signupAllowed = await isSignupAllowed().catch(() => true);
    return {
        smtpConfigured,
        emailVerificationRequired: isEmailVerificationRequired(signupMode),
        googleEnabled: isGoogleOAuthConfigured(),
        googleIdTokenEnabled: isGoogleIdTokenConfigured(),
        signupAllowed,
        signupMode,
        passwordResetAvailable: smtpConfigured,
        emailOtpAvailable: smtpConfigured,
    };
}
