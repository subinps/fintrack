import type express from 'express';

/**
 * Normalize an IP address string for session display:
 * strips IPv4-mapped IPv6 prefixes (`::ffff:10.0.1.20` -> `10.0.1.20`),
 * converts `::1` -> `127.0.0.1`, and trims whitespace / ports if present.
 */
export function cleanIpDisplay(rawIp?: string | null): string {
    if (!rawIp) return 'Unknown IP';
    let ip = String(rawIp).trim();
    if (!ip) return 'Unknown IP';

    // Handle comma-separated lists (e.g. forwarded chains)
    if (ip.includes(',')) {
        ip = ip.split(',')[0].trim();
    }

    // Strip IPv4-mapped IPv6 prefix ::ffff:10.0.1.20
    if (ip.toLowerCase().startsWith('::ffff:')) {
        ip = ip.slice(7);
    }

    if (ip === '::1') {
        return '127.0.0.1';
    }

    // Strip optional IPv4 :port suffix (e.g. "203.0.113.5:43122")
    const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
    if (ipv4WithPort) {
        ip = ipv4WithPort[1];
    }

    return ip || 'Unknown IP';
}

function isPrivateOrLoopback(ip: string): boolean {
    const cleaned = cleanIpDisplay(ip);
    return (
        cleaned === '127.0.0.1' ||
        cleaned === 'Unknown IP' ||
        cleaned.startsWith('10.') ||
        cleaned.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(cleaned) ||
        cleaned.startsWith('fc') ||
        cleaned.startsWith('fd') ||
        cleaned.startsWith('fe80:')
    );
}

/**
 * Extract the cleanest client IP from an Express request for session display.
 * Prefers proxy forwarding headers when `req.ip` is a loopback or private
 * Docker/reverse-proxy address (`::ffff:10.0.1.20`), and always strips `::ffff:`.
 */
function parseForwardedChain(raw: string | string[] | undefined): string[] {
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : [raw];
    return list
        .flatMap((entry) => String(entry).split(','))
        .map((part) => cleanIpDisplay(part))
        .filter((ip) => ip !== 'Unknown IP');
}

export function extractClientIp(
    req: Pick<express.Request, 'ip' | 'headers' | 'socket'> & {
        app?: { get?: (key: string) => unknown };
    },
): string {
    const directIp = cleanIpDisplay(req.ip || req.socket?.remoteAddress || '');

    if (!isPrivateOrLoopback(directIp)) {
        return directIp;
    }

    // Honor forwarding headers only when Express trust proxy allows it.
    if (req.app?.get) {
        const trustProxy = req.app.get('trust proxy');
        if (!trustProxy) {
            return directIp;
        }
        if (trustProxy === 'loopback') {
            const socketPeer = cleanIpDisplay(req.socket?.remoteAddress || req.ip || '');
            if (socketPeer !== '127.0.0.1') {
                return directIp;
            }
        }
    }

    // Only trust CF-Connecting-IP when explicitly deployed behind Cloudflare.
    if (process.env.TRUST_CF_HEADERS === 'true') {
        const cfIps = parseForwardedChain(req.headers?.['cf-connecting-ip']);
        if (cfIps.length > 0) return cfIps[cfIps.length - 1];
    }

    // For X-Forwarded-For chains, walk right-to-left so a client-supplied leftmost
    // value cannot spoof 127.0.0.1 or another IP ahead of proxy-appended hops.
    const xffIps = parseForwardedChain(req.headers?.['x-forwarded-for']);
    for (let i = xffIps.length - 1; i >= 0; i -= 1) {
        if (!isPrivateOrLoopback(xffIps[i])) return xffIps[i];
    }

    const realIps = parseForwardedChain(req.headers?.['x-real-ip']);
    if (realIps.length > 0 && !isPrivateOrLoopback(realIps[realIps.length - 1])) {
        return realIps[realIps.length - 1];
    }

    if (realIps.length > 0) return realIps[realIps.length - 1];
    if (xffIps.length > 0) return xffIps[xffIps.length - 1];

    return directIp;
}

/**
 * Security-sensitive client IP extractor for network allowlists (e.g. ADMIN_ALLOWED_IPS).
 * Relies strictly on Express's hop-counted `req.ip` (and CF-Connecting-IP only when
 * TRUST_CF_HEADERS=true) so untrusted headers cannot spoof loopback access.
 */
export function extractSecurityClientIp(
    req: Pick<express.Request, 'ip' | 'headers' | 'socket'> & {
        app?: { get?: (key: string) => unknown };
    },
): { ip: string; hasForwardedHeaders: boolean } {
    const hasForwardedHeaders = Boolean(
        req.headers?.['x-forwarded-for'] ||
            req.headers?.['x-real-ip'] ||
            req.headers?.['cf-connecting-ip'] ||
            req.headers?.['forwarded'],
    );
    const trustProxy = req.app?.get ? Boolean(req.app.get('trust proxy')) : false;
    if (trustProxy && process.env.TRUST_CF_HEADERS === 'true') {
        const cfIps = parseForwardedChain(req.headers?.['cf-connecting-ip']);
        if (cfIps.length > 0) return { ip: cfIps[cfIps.length - 1], hasForwardedHeaders };
    }
    const ip = cleanIpDisplay(req.ip || req.socket?.remoteAddress || '');
    return { ip, hasForwardedHeaders };
}

function sanitizeDeviceHeader(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    return cleaned.length >= 2 ? cleaned : null;
}

function stripQuoted(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.replace(/^["']+|["']+$/g, '').trim();
    return cleaned || null;
}

function parseAndroidModel(ua: string): string | undefined {
    const match = /\bAndroid\b[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?(?:;|\))/i.exec(ua);
    const raw = match?.[1]?.trim();
    if (!raw || /^(?:wv|K|U|Mobile|Linux)$/i.test(raw)) return undefined;
    if (/^Pixel\b/i.test(raw)) return `Google ${raw}`;
    if (/^SM-/i.test(raw)) return `Samsung ${raw}`;
    if (/^(?:Redmi|POCO)\b/i.test(raw)) return `Xiaomi ${raw}`;
    return raw;
}

function parseUserAgent(ua: string): { device?: string; browser?: string; osName?: string } {
    let device: string | undefined;
    if (/\biPhone\b/i.test(ua)) device = 'Apple iPhone';
    else if (/\biPad\b/i.test(ua)) device = 'Apple iPad';
    else if (/\biPod\b/i.test(ua)) device = 'Apple iPod';
    else device = parseAndroidModel(ua);

    let osName: string | undefined;
    if (/\b(?:iPhone|iPad|iPod)\b/i.test(ua)) osName = 'iOS';
    else if (/\bAndroid\b/i.test(ua)) osName = 'Android';
    else if (/\bWindows NT\b/i.test(ua)) osName = 'Windows';
    else if (/\b(?:Macintosh|Mac OS X)\b/i.test(ua)) osName = 'macOS';
    else if (/\bCrOS\b/i.test(ua)) osName = 'Chrome OS';
    else if (/\bLinux\b/i.test(ua)) osName = 'Linux';

    let browser: string | undefined;
    if (/\b(?:Edg|EdgA|EdgiOS)\//i.test(ua)) browser = 'Edge';
    else if (/\b(?:OPR|Opera)\//i.test(ua)) browser = 'Opera';
    else if (/\bSamsungBrowser\//i.test(ua)) browser = 'Samsung Browser';
    else if (/\b(?:Firefox|FxiOS)\//i.test(ua)) browser = 'Firefox';
    else if (/\b(?:Chrome|CriOS)\//i.test(ua)) browser = 'Chrome';
    else if (/\bSafari\//i.test(ua)) browser = 'Safari';

    return { device, browser, osName };
}

/**
 * Parse a human-friendly device label from request headers + User-Agent.
 * Recognizes native mobile headers (`X-Device-Name`, `okhttp`, `CFNetwork`, `Expo`)
 * as well as desktop/mobile web browsers and Client Hints (`Sec-CH-UA-Platform`).
 */
export function parseSessionDeviceName(req: Pick<express.Request, 'headers'>): string {
    const explicit = sanitizeDeviceHeader(req.headers?.['x-device-name']);
    if (explicit) {
        return explicit;
    }

    const ua = typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'].trim() : '';
    const appPlatform = sanitizeDeviceHeader(req.headers?.['x-app-platform'])?.toLowerCase();
    const chPlatform = stripQuoted(req.headers?.['sec-ch-ua-platform']);

    // Native HTTP clients used by React Native / Expo when X-Device-Name is absent (older builds)
    if (ua) {
        if (/fynd/i.test(ua)) {
            if (/android/i.test(ua)) return 'Android (fynd.money App)';
            if (/ios|iphone|ipad|darwin|cfnetwork/i.test(ua)) return 'iOS (fynd.money App)';
            return 'fynd.money App';
        }
        if (/expo/i.test(ua)) {
            if (/android/i.test(ua)) return 'Android (Expo App)';
            if (/ios|iphone|ipad|darwin/i.test(ua)) return 'iOS (Expo App)';
            return 'Mobile (Expo App)';
        }
        if (/okhttp|dalvik/i.test(ua)) {
            const { device } = parseUserAgent(ua);
            return device ? `${device} · Android App` : 'Android App';
        }
        if (/cfnetwork|darwin/i.test(ua) && !/mozilla|safari|chrome/i.test(ua)) {
            return 'iOS App';
        }
    }

    if (ua) {
        const parsed = parseUserAgent(ua);
        const device = parsed.device;
        const browser = parsed.browser;
        const osName = parsed.osName || chPlatform || undefined;

        if (browser && osName && device) {
            return `${device} · ${browser} on ${osName}`;
        }
        if (browser && osName) {
            return `${browser} on ${osName}`;
        }
        if (device && osName) {
            return `${device} · ${osName}`;
        }
        if (browser) return browser;
        if (osName) return appPlatform === 'mobile' ? `${osName} App` : osName;
    }

    if (appPlatform === 'mobile') {
        return chPlatform ? `${chPlatform} (fynd.money App)` : 'fynd.money Mobile App';
    }
    if (chPlatform) {
        return `Web Browser on ${chPlatform}`;
    }

    return 'Unknown Device';
}

export function classifyDeviceKind(device?: string | null): 'mobile' | 'desktop' | 'unknown' {
    const lower = (device || '').toLowerCase();
    if (!lower || lower === 'unknown device') return 'unknown';
    if (
        lower.includes('mobile') ||
        lower.includes('android') ||
        lower.includes('iphone') ||
        lower.includes('ipad') ||
        lower.includes('ios') ||
        lower.includes('expo') ||
        lower.includes('fynd.money app') ||
        lower.includes('pixel') ||
        lower.includes('samsung') ||
        lower.includes('oneplus') ||
        lower.includes('xiaomi') ||
        lower.includes('redmi')
    ) {
        return 'mobile';
    }
    return 'desktop';
}
