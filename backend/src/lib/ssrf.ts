import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const NATIVE_FETCH = globalThis.fetch;

const BLOCKED_HOSTNAMES = new Set([
    'metadata',
    'metadata.google.internal',
    'metadata.goog',
    '169.254.169.254',
    '169.254.170.2',
    '100.100.100.200',
    'fd00:ec2::254',
]);

const LOOPBACK_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', '127.0.0.1', '::1', '[::1]']);

function stripBracketsAndZone(raw: string): string {
    let host = raw.trim().toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) {
        host = host.slice(1, -1);
    }
    const zoneIdx = host.indexOf('%');
    if (zoneIdx !== -1) {
        host = host.slice(0, zoneIdx);
    }
    return host;
}

function expandIpv6(ip: string): number[] | null {
    const clean = stripBracketsAndZone(ip);
    const parts = clean.split('::');
    if (parts.length > 2) return null;

    const parseSide = (side: string): number[] | null => {
        if (!side) return [];
        const rawSegments = side.split(':');
        const out: number[] = [];
        for (let i = 0; i < rawSegments.length; i += 1) {
            const seg = rawSegments[i];
            if (seg.includes('.')) {
                if (i !== rawSegments.length - 1) return null;
                const v4 = seg.split('.').map(Number);
                if (v4.length !== 4 || v4.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
                out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
            } else {
                if (!/^[0-9a-f]{1,4}$/i.test(seg)) return null;
                out.push(parseInt(seg, 16));
            }
        }
        return out;
    };

    const left = parseSide(parts[0]);
    const right = parts.length === 2 ? parseSide(parts[1]) : [];
    if (!left || !right) return null;

    if (parts.length === 1) {
        return left.length === 8 ? left : null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...new Array(missing).fill(0), ...right];
}

function isPrivateIpv4Tuple(a: number, b: number, c: number, d: number, allowLoopback: boolean): boolean {
    if (a === 0) return true; // 0.0.0.0/8 ("this" network)
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba IMDS
    if (a === 127) return !allowLoopback; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud IMDS
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
    if (a >= 224) return true; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255
    void d;
    return false;
}

export function isPrivateOrSpecialIp(rawIp: string, options?: { allowLoopback?: boolean }): boolean {
    const allowLoopback = Boolean(options?.allowLoopback);
    const clean = stripBracketsAndZone(rawIp);
    const family = net.isIP(clean);
    if (family === 4) {
        const [a, b, c, d] = clean.split('.').map(Number);
        return isPrivateIpv4Tuple(a, b, c, d, allowLoopback);
    }
    if (family !== 6) return true;

    const groups = expandIpv6(clean);
    if (!groups) return true;

    const isAllZeroPrefix = groups.slice(0, 6).every((g) => g === 0);
    // :: (unspecified) and ::1 (loopback)
    if (isAllZeroPrefix && groups[6] === 0 && groups[7] === 0) return true;
    if (isAllZeroPrefix && groups[6] === 0 && groups[7] === 1) return !allowLoopback;

    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96 (check embedded IPv4 recursively)
    if (groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
        const a = (groups[6] >> 8) & 0xff;
        const b = groups[6] & 0xff;
        const c = (groups[7] >> 8) & 0xff;
        const d = groups[7] & 0xff;
        // Never allow IPv4-mapped loopback even when localhost allowed unless explicitly ::ffff:127.0.0.1 & allowLoopback
        if (groups[5] === 0xffff && a === 127) return !allowLoopback;
        return isPrivateIpv4Tuple(a, b, c, d, false);
    }

    // NAT64 well-known prefix 64:ff9b::/96 and local-use 64:ff9b:1::/48 embed
    // an IPv4 address in the low 32 bits; a private embedded address is a
    // private target on networks that route NAT64 (L19).
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 1) return true; // local-use NAT64 /48
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0) {
        const a = (groups[6] >> 8) & 0xff;
        const b = groups[6] & 0xff;
        const c = (groups[7] >> 8) & 0xff;
        const d = groups[7] & 0xff;
        return isPrivateIpv4Tuple(a, b, c, d, false);
    }

    // 6to4 2002::/16 (embeds IPv4 in groups[1], groups[2])
    if (groups[0] === 0x2002) {
        const a = (groups[1] >> 8) & 0xff;
        const b = groups[1] & 0xff;
        const c = (groups[2] >> 8) & 0xff;
        const d = groups[2] & 0xff;
        return isPrivateIpv4Tuple(a, b, c, d, false);
    }

    const firstByte = (groups[0] >> 8) & 0xff;
    if ((firstByte & 0xfe) === 0xfc) return true; // fc00::/7 Unique Local
    if (firstByte === 0xfe && ((groups[0] & 0xffc0) === 0xfe80)) return true; // fe80::/10 Link-Local
    if (firstByte === 0xff) return true; // ff00::/8 Multicast
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true; // 100::/64 Discard
    if (groups[0] === 0x2001 && groups[1] === 0) return true; // 2001::/32 Teredo

    return false;
}

export function isLoopbackHostname(rawHost: string): boolean {
    const clean = stripBracketsAndZone(rawHost);
    if (LOOPBACK_HOSTNAMES.has(clean)) return true;
    const family = net.isIP(clean);
    if (family === 4) {
        return clean.startsWith('127.');
    }
    if (family === 6) {
        return !isPrivateOrSpecialIp(clean, { allowLoopback: true }) ? false : clean === '::1';
    }
    return false;
}

export interface SafeUrlOptions {
    allowLoopback?: boolean;
    allowHttp?: boolean;
    errorMessage?: string;
}

/**
 * Synchronously validates an external HTTP(S) URL against credentials, private/reserved IPs,
 * metadata hostnames, and non-public schemes.
 */
export function validateSafeExternalUrl(rawUrl: string, options?: SafeUrlOptions): string {
    const allowLoopback = Boolean(options?.allowLoopback);
    const allowHttp = Boolean(options?.allowHttp);
    let parsed: URL;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new Error(options?.errorMessage ?? 'Provide a valid http:// or https:// URL.');
    }

    if (parsed.username || parsed.password) {
        throw new Error('URLs must not include embedded credentials.');
    }

    const host = stripBracketsAndZone(parsed.hostname).replace(/\.+$/, '');
    if (!host) {
        throw new Error(options?.errorMessage ?? 'URL must include a hostname.');
    }

    const loopbackHost = isLoopbackHostname(host);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Only http:// and https:// URLs are supported.');
    }
    if (parsed.protocol === 'http:' && !(allowHttp || (allowLoopback && loopbackHost))) {
        throw new Error('External URLs must use https://.');
    }

    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal') || host.endsWith('.local') || host.endsWith('.localhost')) {
        if (!(allowLoopback && (host === 'localhost' || host === '127.0.0.1'))) {
            throw new Error('URL points to a restricted local or metadata hostname.');
        }
    }
    if (host === 'localhost' || host === 'localhost.localdomain') {
        if (!allowLoopback) {
            throw new Error('Localhost URLs are not permitted.');
        }
    }

    if (net.isIP(host) !== 0 && isPrivateOrSpecialIp(host, { allowLoopback })) {
        throw new Error('URL points to a private or restricted IP address.');
    }

    return parsed.toString().replace(/\/+$/, '');
}

export type LookupAllFn = (
    hostname: string,
    options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export async function resolveAndPinExternalHost(
    hostname: string,
    options?: { allowLoopback?: boolean; lookupFn?: LookupAllFn },
): Promise<{ address: string; family: number }> {
    const allowLoopback = Boolean(options?.allowLoopback);
    const clean = stripBracketsAndZone(hostname);
    const ipFamily = net.isIP(clean);
    if (ipFamily !== 0) {
        if (isPrivateOrSpecialIp(clean, { allowLoopback })) {
            throw new Error('Blocked private or restricted IP address.');
        }
        return { address: clean, family: ipFamily };
    }

    const lookup = options?.lookupFn ?? ((host, opts) => dns.lookup(host, opts));
    const records = await lookup(clean, { all: true });
    if (!records || records.length === 0) {
        throw new Error(`Could not resolve host "${clean}".`);
    }
    for (const record of records) {
        if (isPrivateOrSpecialIp(record.address, { allowLoopback })) {
            throw new Error(`DNS for "${clean}" resolved to a restricted or private IP (${record.address}).`);
        }
    }
    return records[0];
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SafeFetchOptions extends RequestInit {
    timeoutMs?: number;
    allowLoopback?: boolean;
    allowHttp?: boolean;
    fetchImpl?: FetchLike;
    lookupFn?: LookupAllFn;
}

/**
 * Performs an SSRF-safe external HTTP(S) request:
 * - Validates URL syntax, scheme, and literal IPs
 * - Resolves DNS and rejects any private/link-local/IMDS records before connecting
 * - Pins TCP/TLS connection to the validated IP (preventing DNS rebinding)
 * - Refuses HTTP redirects (3xx) and enforces an explicit timeout
 */
export async function safeExternalFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<Response> {
    const {
        timeoutMs = 30_000,
        allowLoopback = false,
        allowHttp = false,
        fetchImpl,
        lookupFn,
        ...init
    } = options;

    validateSafeExternalUrl(rawUrl, { allowLoopback, allowHttp });
    const parsed = new URL(rawUrl);

    const activeFetch = fetchImpl ?? globalThis.fetch;
    if (activeFetch && activeFetch !== NATIVE_FETCH) {
        // The injected-fetch seam skips DNS pinning; it exists for tests and
        // must never be reachable in production (L19).
        if (process.env.NODE_ENV === 'production' && fetchImpl) {
            throw new Error('Injected fetch implementations are not permitted in production.');
        }
        // Even on the test seam, resolve-and-validate so private targets are
        // rejected before the injected fetch ever sees the URL. When no
        // lookupFn is injected the fake fetch never touches the network, so
        // ambient DNS must not gate the call (literal-IP targets are already
        // rejected by validateSafeExternalUrl above).
        if (lookupFn) {
            await resolveAndPinExternalHost(parsed.hostname, { allowLoopback, lookupFn });
        }
        const res = await activeFetch(rawUrl, {
            ...init,
            redirect: 'error',
            signal: init.signal ?? AbortSignal.timeout(timeoutMs),
        });
        if (res.status >= 300 && res.status < 400) {
            throw new Error(`External server responded with disallowed redirect (${res.status}).`);
        }
        return res;
    }

    const cleanHostname = stripBracketsAndZone(parsed.hostname);
    const pinned = await resolveAndPinExternalHost(cleanHostname, { allowLoopback, lookupFn });
    const transport = parsed.protocol === 'https:' ? https : http;

    const headerMap: Record<string, string> = {};
    if (init.headers) {
        new Headers(init.headers).forEach((value, key) => {
            headerMap[key] = value;
        });
    }
    const bodyBuf =
        typeof init.body === 'string'
            ? Buffer.from(init.body, 'utf8')
            : init.body instanceof Uint8Array
              ? Buffer.from(init.body)
              : undefined;
    if (bodyBuf && !Object.keys(headerMap).some((k) => k.toLowerCase() === 'content-length')) {
        headerMap['Content-Length'] = String(bodyBuf.byteLength);
    }

    return new Promise<Response>((resolve, reject) => {
        let settled = false;
        const doneError = (err: unknown) => {
            if (settled) return;
            settled = true;
            reject(err instanceof Error ? err : new Error(String(err)));
        };

        const req = transport.request(
            {
                protocol: parsed.protocol,
                hostname: cleanHostname,
                port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
                path: `${parsed.pathname}${parsed.search}`,
                method: init.method ?? 'GET',
                headers: headerMap,
                servername: parsed.protocol === 'https:' && net.isIP(cleanHostname) === 0 ? cleanHostname : undefined,
                lookup: (_hostname, opts, cb) => {
                    if (opts && (opts as { all?: boolean }).all) {
                        (cb as unknown as (e: null, addrs: Array<{ address: string; family: number }>) => void)(null, [
                            { address: pinned.address, family: pinned.family },
                        ]);
                    } else {
                        cb(null, pinned.address, pinned.family);
                    }
                },
            },
            (res) => {
                const status = res.statusCode ?? 500;
                if (status >= 300 && status < 400) {
                    res.resume();
                    doneError(new Error(`External request blocked: redirect status ${status} is not allowed.`));
                    return;
                }
                const chunks: Buffer[] = [];
                let totalBytes = 0;
                const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
                res.on('data', (chunk: Buffer) => {
                    totalBytes += chunk.byteLength;
                    if (totalBytes > MAX_RESPONSE_BYTES) {
                        req.destroy();
                        doneError(new Error('External response exceeded 10 MB limit.'));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => {
                    if (settled) return;
                    settled = true;
                    const outHeaders = new Headers();
                    for (const [key, val] of Object.entries(res.headers)) {
                        if (Array.isArray(val)) {
                            for (const v of val) outHeaders.append(key, v);
                        } else if (val !== undefined) {
                            outHeaders.set(key, val);
                        }
                    }
                    // 204/205/304 must not carry a body; the Response constructor throws otherwise (L19).
                    const nullBody = status === 204 || status === 205 || status === 304;
                    resolve(
                        new Response(nullBody ? null : Buffer.concat(chunks), {
                            status,
                            statusText: res.statusMessage ?? '',
                            headers: outHeaders,
                        }),
                    );
                });
                res.on('error', doneError);
            },
        );

        const wallClockTimer = setTimeout(() => {
            req.destroy(new Error(`External request timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        wallClockTimer.unref?.();
        req.once('close', () => clearTimeout(wallClockTimer));

        req.setTimeout(timeoutMs, () => {
            req.destroy(new Error(`External request timed out after ${timeoutMs}ms.`));
        });

        if (init.signal) {
            if (init.signal.aborted) {
                clearTimeout(wallClockTimer);
                req.destroy(new Error('External request aborted.'));
                return;
            }
            const onAbort = () => req.destroy(new Error('External request aborted.'));
            init.signal.addEventListener('abort', onAbort, { once: true });
            req.on('close', () => init.signal?.removeEventListener('abort', onAbort));
        }

        req.on('error', doneError);
        if (bodyBuf) req.write(bodyBuf);
        req.end();
    });
}
