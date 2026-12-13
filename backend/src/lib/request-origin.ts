import type express from 'express';

const HOST_PATTERN = /^(?:\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::\d{1,5})?$/i;

export type OriginRequestLike = {
    headers: Record<string, string | string[] | undefined>;
    protocol: string;
    get?: (name: string) => string | undefined;
    socket?: { remoteAddress?: string | undefined } | null;
    app?: { get?: (key: string) => unknown } | null;
};

/** Validates and normalizes an HTTP Host header value (rejecting credentials, slashes, or invalid ports). */
export function safeHost(value: string | string[] | undefined): string | null {
    const first = Array.isArray(value) ? value[0] : value;
    if (!first || typeof first !== 'string') return null;
    const host = first.split(',')[0].trim().toLowerCase();
    if (!HOST_PATTERN.test(host)) return null;
    const portMatch = host.match(/:(\d+)$/);
    if (portMatch) {
        const port = Number(portMatch[1]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    }
    return host;
}

function stripPort(host: string): string {
    if (host.startsWith('[')) {
        const end = host.indexOf(']');
        return end !== -1 ? host.slice(0, end + 1) : host;
    }
    const colon = host.indexOf(':');
    return colon !== -1 ? host.slice(0, colon) : host;
}

function parseConfiguredHosts(): string[] {
    const entries: string[] = [];
    const rawAllowed = process.env.ALLOWED_HOSTS ?? '';
    for (const part of rawAllowed.split(',')) {
        const trimmed = part.trim().toLowerCase();
        if (trimmed) entries.push(trimmed);
    }
    for (const envVar of [process.env.PUBLIC_URL, process.env.APP_URL, process.env.FRONTEND_URL, process.env.GOOGLE_CALLBACK_URL]) {
        if (!envVar) continue;
        try {
            const parsed = new URL(envVar);
            entries.push(parsed.host.toLowerCase());
            entries.push(parsed.hostname.toLowerCase());
        } catch {
            // ignore invalid env URL here
        }
    }
    return entries;
}

function isAllowedHost(host: string): boolean {
    const hostname = stripPort(host).toLowerCase();
    if (process.env.NODE_ENV !== 'production') {
        if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
            return true;
        }
    }
    const allowed = parseConfiguredHosts();
    for (const entry of allowed) {
        if (entry === host || entry === hostname) return true;
        if (entry.startsWith('*.')) {
            const suffix = entry.slice(1); // includes leading '.'
            if (hostname.endsWith(suffix) && hostname.length > suffix.length) {
                return true;
            }
        }
    }
    return false;
}

function isProxyTrustedForRequest(req: OriginRequestLike): boolean {
    const trustSetting = req.app?.get?.('trust proxy');
    if (!trustSetting || trustSetting === 0 || trustSetting === 'false') {
        return false;
    }
    const trustFn = req.app?.get?.('trust proxy fn');
    if (typeof trustFn === 'function') {
        const remoteAddress = req.socket?.remoteAddress;
        if (typeof remoteAddress === 'string' && remoteAddress.length > 0) {
            try {
                return Boolean((trustFn as (ip: string, hop: number) => boolean)(remoteAddress, 0));
            } catch {
                return false;
            }
        }
    }
    return Boolean(trustSetting);
}

function headerString(headers: OriginRequestLike['headers'], name: string): string {
    const raw = headers[name];
    return Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
}

function isHttpsProtocol(req: OriginRequestLike, proxyTrusted: boolean): boolean {
    if (req.protocol === 'https') return true;
    if (!proxyTrusted) return false;
    const protoHeader = headerString(req.headers, 'x-forwarded-proto')
        .split(',')[0]
        .trim()
        .toLowerCase();
    if (protoHeader === 'https') return true;
    const sslHeader = headerString(req.headers, 'x-forwarded-ssl').trim().toLowerCase();
    if (sslHeader === 'on') return true;
    const cfVisitor = headerString(req.headers, 'cf-visitor');
    if (cfVisitor.includes('"https"')) return true;
    return false;
}

/**
 * Resolves the request's public origin only from validated, allowlisted hosts.
 * Forwarded headers (`X-Forwarded-Host`, `X-Forwarded-Proto`) are ignored unless
 * Express `trust proxy` explicitly trusts the peer AND the host is allowlisted.
 */
export function resolveRequestOrigin(req: OriginRequestLike | express.Request): string | null {
    const proxyTrusted = isProxyTrustedForRequest(req);
    const forwardedHost = proxyTrusted ? safeHost(req.headers['x-forwarded-host']) : null;
    const directHost = safeHost(typeof req.get === 'function' ? req.get('host') : req.headers.host);

    const candidateHost =
        forwardedHost && isAllowedHost(forwardedHost)
            ? forwardedHost
            : directHost && isAllowedHost(directHost)
                ? directHost
                : null;

    if (!candidateHost) return null;

    const proto = isHttpsProtocol(req, proxyTrusted) ? 'https' : 'http';
    try {
        return new URL(`${proto}://${candidateHost}`).origin;
    } catch {
        return null;
    }
}

export function resolveApiOrigin(req?: OriginRequestLike | express.Request): string {
    const raw =
        process.env.PUBLIC_URL ||
        process.env.APP_URL ||
        (req ? resolveRequestOrigin(req) : null) ||
        'http://localhost:3005';
    return raw.replace(/\/+$/, '');
}

export function resolveWebOrigin(req?: OriginRequestLike | express.Request): string {
    const raw =
        process.env.FRONTEND_URL ||
        process.env.APP_URL ||
        (req ? resolveRequestOrigin(req) : null) ||
        'http://localhost:5173';
    return raw.replace(/\/+$/, '');
}
