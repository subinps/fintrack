import crypto from 'node:crypto';

const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;

function isDevOAuthRedirectsEnabled(): boolean {
    if (process.env.NODE_ENV !== 'production') return true;
    const raw = process.env.ALLOW_DEV_OAUTH_REDIRECTS?.trim().toLowerCase();
    return raw === 'true' || raw === '1' || raw === 'yes';
}

function isLoopbackHostname(hostname: string): boolean {
    const clean = hostname.toLowerCase();
    return clean === 'localhost' || clean === '127.0.0.1' || clean === '[::1]';
}

function getExplicitRedirectAllowlist(): string[] {
    const raw = process.env.ALLOWED_OAUTH_REDIRECTS ?? '';
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * Validates whether a Google OAuth final redirect URI is safe.
 * - Always permits the native app scheme `fyndmoney://auth/google`.
 * - Permits Expo Go (`exp://`, `exps://`) and loopback (`localhost`, `127.0.0.1`, `[::1]`)
 *   ONLY in non-production environments or when `ALLOW_DEV_OAUTH_REDIRECTS=true`.
 * - Permits explicit origins matching `APP_URL`, `FRONTEND_URL`, `PUBLIC_URL`, `extraOrigins`,
 *   or exact prefix matches from `ALLOWED_OAUTH_REDIRECTS`.
 */
export function isAllowedGoogleRedirect(target: string, extraOrigins: string[] = []): boolean {
    if (!target || target.length > 2048 || /[\r\n\0]/.test(target)) return false;

    const explicitAllowlist = getExplicitRedirectAllowlist();
    for (const entry of explicitAllowlist) {
        if (target === entry || target.startsWith(`${entry}/`) || target.startsWith(`${entry}?`)) {
            return true;
        }
    }

    let parsed: URL;
    try {
        parsed = new URL(target);
    } catch {
        return false;
    }

    if (parsed.username || parsed.password) return false;

    const protocol = parsed.protocol.toLowerCase();

    if (protocol === 'fyndmoney:') {
        // Accept only fyndmoney://auth/google (or fyndmoney:///auth/google)
        const combined = parsed.hostname
            ? `/${parsed.hostname}${parsed.pathname}`
            : parsed.pathname;
        return combined === '/auth/google';
    }

    if (protocol === 'exp:' || protocol === 'exps:') {
        return isDevOAuthRedirectsEnabled();
    }

    if (protocol !== 'http:' && protocol !== 'https:') {
        return false;
    }

    if (isLoopbackHostname(parsed.hostname)) {
        if (isDevOAuthRedirectsEnabled()) return true;
        // In production without ALLOW_DEV_OAUTH_REDIRECTS, loopback still requires explicit env match below
    }

    const allowedOrigins = [
        process.env.APP_URL,
        process.env.FRONTEND_URL,
        process.env.PUBLIC_URL,
        ...extraOrigins,
    ]
        .filter((raw): raw is string => Boolean(raw))
        .flatMap((raw) => {
            try {
                return [new URL(raw).origin];
            } catch {
                return [];
            }
        });

    return allowedOrigins.includes(parsed.origin);
}

export function isValidPkceChallenge(challenge: string): boolean {
    return PKCE_CHALLENGE_RE.test(challenge);
}

export function verifyGooglePkceChallenge(expectedChallenge: string, codeVerifier: string): boolean {
    if (!isValidPkceChallenge(expectedChallenge)) return false;
    if (typeof codeVerifier !== 'string' || codeVerifier.length < 43 || codeVerifier.length > 128) {
        return false;
    }
    if (!/^[A-Za-z0-9._~-]+$/.test(codeVerifier)) return false;
    const computed = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const a = Buffer.from(computed);
    const b = Buffer.from(expectedChallenge);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
