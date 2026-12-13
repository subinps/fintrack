import { logger } from './logger';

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
        warnings.push(
            'ENCRYPTION_KEY is not set; deriving at-rest encryption subkey via HKDF from JWT_SECRET. Configure a dedicated ENCRYPTION_KEY (32+ chars) so JWT_SECRET rotation does not affect stored secrets.',
        );
    } else {
        const weak = checkSecretStrength('ENCRYPTION_KEY', encryptionKey);
        if (weak) {
            if (isProd) errors.push(weak);
            else warnings.push(`${weak}. Acceptable for local development only.`);
        }
    }

    const allowSignup = process.env.ALLOW_SIGNUP?.trim();
    if (!allowSignup && isProd) {
        warnings.push(
            'ALLOW_SIGNUP is not set; defaulting to open registration. Set ALLOW_SIGNUP=first-user for single-owner instances or ALLOW_SIGNUP=closed to disable signups.',
        );
    } else if (allowSignup) {
        const valid = ['open', 'true', '1', 'yes', 'first-user', 'first_user', 'single', 'bootstrap', 'closed', 'false', '0', 'disabled', 'no'];
        if (!valid.includes(allowSignup.toLowerCase())) {
            warnings.push(`Unrecognized ALLOW_SIGNUP="${allowSignup}"; expected open, first-user, or closed (falling back to open).`);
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

    if (options?.requireSmtpInProd !== false) {
        const missingSmtp = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter((key) => !process.env[key]);
        if (missingSmtp.length > 0) {
            if (isProd) {
                errors.push(`Missing required environment variables: ${missingSmtp.join(', ')}`);
            } else {
                warnings.push(`SMTP is not configured (${missingSmtp.join(', ')}): verification and reset emails will not be sent.`);
            }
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
