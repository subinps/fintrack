import type { NextFunction, Request, RequestHandler, Response, RouterOptions } from 'express';
import { Router } from 'express';
import { LedgerError } from '../services/ledger';
import { logger } from './logger';

/**
 * Wraps an Express 4 route handler or middleware so rejected promises and synchronous
 * throws forward to Express's global error middleware instead of hanging requests.
 */
export function asyncHandler<P = Record<string, string>, ResBody = any, ReqBody = any, ReqQuery = any>(
    fn: (req: Request<P, ResBody, ReqBody, ReqQuery>, res: Response<ResBody>, next: NextFunction) => unknown,
): RequestHandler<P, ResBody, ReqBody, ReqQuery> {
    return (req, res, next) => {
        try {
            const result = fn(req, res, next);
            if (result && typeof (result as Promise<unknown>).catch === 'function') {
                (result as Promise<unknown>).catch(next);
            }
        } catch (err) {
            next(err);
        }
    };
}

function wrapArg(arg: unknown): unknown {
    if (typeof arg !== 'function') return arg;
    // Preserve 4-argument Express error middleware `(err, req, res, next)` and sub-routers.
    if (arg.length >= 4 || typeof (arg as { handle?: unknown }).handle === 'function') {
        return arg;
    }
    return asyncHandler(arg as RequestHandler);
}

/**
 * Drop-in replacement for `express.Router()` whose route/middleware methods wrap
 * handlers in `asyncHandler` automatically for Express 4 safety.
 */
export function createAsyncRouter(options?: RouterOptions): Router {
    const router = Router(options);
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all', 'use'] as const) {
        const original = (router as any)[method].bind(router);
        (router as any)[method] = (...args: unknown[]) => original(...args.map(wrapArg));
    }
    return router;
}

/**
 * Shared Express global error handler: maps domain errors, malformed JSON bodies (400),
 * and oversized payloads (413) safely without leaking stack traces.
 */
export function globalErrorHandler(err: any, _req: Request, res: Response, next: NextFunction) {
    if (res.headersSent) {
        return next(err);
    }
    if (err instanceof LedgerError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
        return res.status(400).json({ error: 'Invalid JSON request body', code: 'INVALID_JSON' });
    }
    if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
        return res.status(413).json({ error: 'Request payload too large', code: 'PAYLOAD_TOO_LARGE' });
    }
    logger.error({ err }, 'unhandled request error');
    return res.status(500).json({ error: 'Something went wrong!' });
}
