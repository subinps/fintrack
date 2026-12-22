import express, { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { authenticateToken } from '../middleware/auth';
import { mcpToolCatalog } from '../mcp/server';
import { readLimiter } from '../lib/validation';
import { collectRoutes } from '../lib/route-catalog';

const router = createAsyncRouter();

/**
 * The published tool list, without a session. The API reference page reads this
 * instead of hard-coding its tool table, so a tool added to the server shows up
 * in the docs and a tool removed from the server stops being advertised. Names
 * and access levels only: no descriptions, no token data.
 */
router.get('/mcp-tools', readLimiter, (_req, res) => {
    const tools = mcpToolCatalog()
        .map((tool) => ({ name: tool.name, access: tool.access }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const read = tools.filter((tool) => tool.access === 'read').length;

    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
        data: {
            tools,
            counts: { total: tools.length, read, write: tools.length - read },
        },
    });
});

/**
 * Every method and path the app answers, read off its own router stack. The
 * API reference compares its endpoint table with this list, so a route that
 * ships without documentation (or a documented route that was removed) shows
 * up on the page instead of failing at a client.
 */
function requireAuthInClosedProdCatalog(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
) {
    const publicCatalog = process.env.PUBLIC_API_CATALOG?.trim().toLowerCase() === 'true';
    if (process.env.NODE_ENV === 'production' && !publicCatalog) {
        return authenticateToken(req, res, next);
    }
    return next();
}

router.get('/routes', readLimiter, requireAuthInClosedProdCatalog, (req, res) => {
    const routes = collectRoutes(req.app);
    const publicCatalog = process.env.PUBLIC_API_CATALOG?.trim().toLowerCase() === 'true';
    const isAuthGated = process.env.NODE_ENV === 'production' && !publicCatalog;
    res.setHeader('Cache-Control', isAuthGated ? 'private, no-store' : 'public, max-age=300');
    res.json({ data: { routes, counts: { total: routes.length } } });
});

export default router;

