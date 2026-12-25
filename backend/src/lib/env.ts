import { logger } from './logger';
import { getSignupMode } from './auth-users';
import { isEmailVerificationRequired, isSmtpConfigured, isSmtpRequiredInProd } from './auth-capabilities';

export interface EnvValidationResult {
    ok: boolean;
    errors: string[];
    warnings: string[];
}

const WEAK_PLACEHOLDER_RE = /your_super_secret|change_?me|secret_key_here|example|dev-secret|fynd-dev-secret/i;

function checkSecretStrength(name: string, value: string): string | null {
    const reasons: string[] = [];
    if (value.length < 32) reasons.push(`${name} is ${value.length} characters; use at least 32 random bytes`);
    if (WEAK_PLACEHOLDER_RE.test(value)) reasons.push(`${name} still looks like a placeholder value`);
    return reasons.length > 0 ? `Weak ${name}: ${reasons.join('; ')}` : null;
}

/**
 * Validates required runtime secrets and configuration for both API and worker
 * processes. Fails closed on missing secrets, and in production rejects weak keys.
 */
export function validateRuntimeEnv(options?: { requireSmtpInProd?: boolean }): EnvValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const isProd = process.env.NODE_ENV === 'production';

    for (const key of ['JWT_SECRET', 'DATABASE_URL']) {
        if (!process.env[key]) {
            errors.push(`Missing required environment variable: ${key}`);
        }
    }

    const jwtSecret = process.env.JWT_SECRET ?? '';
    if (jwtSecret) {
        const weak = checkSecretStrength('JWT_SECRET', jwtSecret);
        if (weak) {
            if (isProd) errors.push(weak);
            else warnings.push(`${weak}. Acceptable for local development only.`);
        }
    }

    const encryptionKey = process.env.ENCRYPTION_KEY ?? '';
    if (!encryptionKey) {
        if (isProd) {
            errors.push('Missing required environment variable: ENCRYPTION_KEY');
        } else {
            warnings.push(
                'ENCRYPTION_KEY is not set; encrypting or reading synced AI settings and automation secrets requires ENCRYPTION_KEY (32+ random bytes).',
            );
        }
    } else {
        const weak = checkSecretStrength('ENCRYPTION_KEY', encryptionKey);
        if (weak) {
            if (isProd) errors.push(weak);
            else warnings.push(`${weak}. Acceptable for local development only.`);
        }
    }

    const allowSignup = process.env.ALLOW_SIGNUP?.trim();
    if (allowSignup) {
        const valid = ['open', 'true', '1', 'yes', 'first-user', 'first_user', 'single', 'bootstrap', 'closed', 'false', '0', 'disabled', 'no'];
        if (!valid.includes(allowSignup.toLowerCase())) {
            warnings.push(`Unrecognized ALLOW_SIGNUP="${allowSignup}"; expected first-user, open, or closed (falling back to first-user).`);
        }
    }

    if (isProd) {
        const hasCanonicalOrigin = Boolean(process.env.PUBLIC_URL?.trim() || process.env.APP_URL?.trim() || process.env.FRONTEND_URL?.trim());
        const hasAllowedHosts = Boolean(process.env.ALLOWED_HOSTS?.trim());
        if (!hasCanonicalOrigin && !hasAllowedHosts) {
            warnings.push(
                'None of PUBLIC_URL, APP_URL, FRONTEND_URL, or ALLOWED_HOSTS is set in production; request origin resolution will fall back to localhost defaults instead of trusting unallowlisted Host / X-Forwarded-Host headers.',
            );
        }
    }

    const requireSmtp = options?.requireSmtpInProd ?? isSmtpRequiredInProd();
    const smtpConfigured = isSmtpConfigured();
    if (!smtpConfigured) {
        if (isProd && requireSmtp) {
            errors.push('Missing required environment variable: SMTP_HOST (SMTP_REQUIRED=true)');
        } else {
            const signupMode = getSignupMode();
            const verifyRequired = isEmailVerificationRequired(signupMode);
            warnings.push(
                verifyRequired
                    ? 'SMTP is not configured: outbound emails, password resets, and email OTP are disabled. Because ALLOW_SIGNUP=open, new signups remain unverified unless you configure SMTP or set EMAIL_VERIFICATION_REQUIRED=false.'
                    : 'SMTP is not configured: outbound emails, password resets, and email OTP are disabled. New accounts auto-verify and sensitive actions use your password.',
            );
        }
    } else if (process.env.SMTP_USER?.trim() && !process.env.SMTP_PASS?.trim()) {
        if (isProd && requireSmtp) {
            errors.push('Missing required environment variable: SMTP_PASS (SMTP_USER is set)');
        } else {
            warnings.push('SMTP_USER is set without SMTP_PASS; authenticated SMTP relays will fail to send mail.');
        }
    }

    return { ok: errors.length === 0, errors, warnings };
}

export function assertRuntimeEnv(options?: { requireSmtpInProd?: boolean }): void {
    const result = validateRuntimeEnv(options);
    for (const warning of result.warnings) logger.warn(warning);
    for (const error of result.errors) logger.error(`CRITICAL: ${error}`);
    if (!result.ok) {
        process.exit(1);
    }
}
