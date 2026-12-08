import type express from 'express';

export function resolveRequestOrigin(req: express.Request): string | null {
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const host = forwardedHost || req.get('host');
    if (!host) return null;
    try {
        return new URL(`${forwardedProto || req.protocol}://${host}`).origin;
    } catch {
        return null;
    }
}

export function resolveApiOrigin(req?: express.Request): string {
    const raw =
        process.env.PUBLIC_URL ||
        process.env.APP_URL ||
        (req ? resolveRequestOrigin(req) : null) ||
        'http://localhost:3005';
    return raw.replace(/\/+$/, '');
}

export function resolveWebOrigin(req?: express.Request): string {
    const raw =
        process.env.FRONTEND_URL ||
        process.env.APP_URL ||
        (req ? resolveRequestOrigin(req) : null) ||
        'http://localhost:5173';
    return raw.replace(/\/+$/, '');
}
