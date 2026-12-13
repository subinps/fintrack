import type express from 'express';
import { UAParser } from 'ua-parser-js';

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
export function extractClientIp(req: Pick<express.Request, 'ip' | 'headers' | 'socket'>): string {
    const directIp = cleanIpDisplay(req.ip || req.socket?.remoteAddress || '');

    if (!isPrivateOrLoopback(directIp)) {
        return directIp;
    }

    const headerCandidates = [
        req.headers?.['cf-connecting-ip'],
        req.headers?.['x-real-ip'],
        req.headers?.['x-forwarded-for'],
    ];

    for (const raw of headerCandidates) {
        if (!raw) continue;
        const first = Array.isArray(raw) ? raw[0] : String(raw).split(',')[0];
        const cleaned = cleanIpDisplay(first);
        if (cleaned !== 'Unknown IP' && !isPrivateOrLoopback(cleaned)) {
            return cleaned;
        }
    }

    // Fall back to the cleaned forwarded IP if direct is localhost/Unknown, else direct
    for (const raw of headerCandidates) {
        if (!raw) continue;
        const first = Array.isArray(raw) ? raw[0] : String(raw).split(',')[0];
        const cleaned = cleanIpDisplay(first);
        if (cleaned !== 'Unknown IP') {
            return cleaned;
        }
    }

    return directIp;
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
            if (/android/i.test(ua)) return 'Android (Fynd Money App)';
            if (/ios|iphone|ipad|darwin|cfnetwork/i.test(ua)) return 'iOS (Fynd Money App)';
            return 'Fynd Money App';
        }
        if (/expo/i.test(ua)) {
            if (/android/i.test(ua)) return 'Android (Expo App)';
            if (/ios|iphone|ipad|darwin/i.test(ua)) return 'iOS (Expo App)';
            return 'Mobile (Expo App)';
        }
        if (/okhttp|dalvik/i.test(ua)) {
            const parser = new UAParser(ua);
            const res = parser.getResult();
            const model = [res.device.vendor, res.device.model].filter(Boolean).join(' ');
            return model ? `${model} · Android App` : 'Android App';
        }
        if (/cfnetwork|darwin/i.test(ua) && !/mozilla|safari|chrome/i.test(ua)) {
            return 'iOS App';
        }
    }

    if (ua) {
        const parser = new UAParser(ua);
        const result = parser.getResult();
        const device = [result.device.vendor, result.device.model].filter(Boolean).join(' ').trim();
        const browser = result.browser.name?.trim();
        const osName = result.os.name?.trim() || chPlatform || undefined;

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
        return chPlatform ? `${chPlatform} (Fynd Money App)` : 'Fynd Money Mobile App';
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
        lower.includes('fynd money app') ||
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
