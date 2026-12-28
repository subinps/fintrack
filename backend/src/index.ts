import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import compression from 'compression';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';

dotenv.config();

import authRoutes from './routes/auth';
import billingRoutes from './routes/billing';
import adminRoutes from './routes/admin';
import appRoutes from './routes/app';
import accountRoutes from './routes/accounts';
import transactionRoutes from './routes/transactions';
import priceRoutes from './routes/price';
import analyticsRoutes from './routes/analytics';
import categoryRoutes from './routes/categories';
import userDataRoutes from './routes/user_data';
import healthRoutes from './routes/health';
import notificationRoutes from './routes/notifications';
import networthRoutes from './routes/networth';
import recurringRoutes from './routes/recurring';
import budgetRoutes from './routes/budgets';
import budgetPlanRoutes from './routes/budget-plans';
import goalRoutes from './routes/goals';
import { authenticateToken } from './middleware/auth';
import { maintenanceGuard } from './middleware/admin';
import { metricsMiddleware, flushMetrics, pruneMetrics } from './lib/admin-metrics';
import { getCanonicalRedirect, injectPageSeo, isNoindexRoute, isSpaRoute, looksLikeAssetPath } from './lib/spa-routes';
import { startAuthCacheSync } from './lib/admin-access';
import { startTokenVersionSync } from './lib/token-version';
import { startSettingsSync, getRetention } from './lib/admin-settings';
import { prisma } from './lib/prisma';
import { ensureDbInvariants } from './lib/db-invariants';
import mcpRoutes, { requestOrigin } from './routes/mcp';
import { buildMcpOAuthRouter } from './routes/mcp-oauth';
import automationRoutes from './routes/automations';
import reconciliationRoutes from './routes/reconciliation';
import importRoutes from './routes/imports';
import attachmentRoutes from './routes/attachments';
import storageRoutes from './routes/storage';
import reportRoutes from './routes/reports';
import taxRoutes from './routes/tax';
import investmentRoutes from './routes/investments';
import loanRoutes from './routes/loans';
import splitRoutes from './routes/splits';
import insightRoutes from './routes/insights';
import catalogRoutes from './routes/catalog';
import aiRoutes from './routes/ai';
import { buildMcpServer } from './mcp/server';
import { normalizeToolMode, parseToolPacksQuery } from './mcp/tool-packs';
import { authenticatePersonalToken } from './services/tokens';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { logger } from './lib/logger';
import { assertRuntimeEnv } from './lib/env';
import { globalErrorHandler } from './lib/async-handler';
import { startWorker, stopWorker } from './jobs';
import { registerBudgetAlertHandlers } from './jobs/budget-alerts';
import { registerAutomationEventHandlers } from './services/automation';
import { stopQueue } from './lib/queue';

const execAsync = promisify(exec);

// Budget thresholds must fire in the API process too (tests and single-process deploys skip the worker).
registerBudgetAlertHandlers();

// Ledger-event automations run wherever ledger events are emitted, not only in the worker.
registerAutomationEventHandlers();

// Strict Env Validation
assertRuntimeEnv();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            // Allow Razorpay Standard/Subscriptions Checkout modal (iframe + API + script)
            'script-src': ["'self'", 'https://checkout.razorpay.com'],
            'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
            'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', 'https://checkout.razorpay.com'],
            'img-src': ["'self'", 'data:', 'https://*.razorpay.com'],
        },
    },
}));
// Number of proxy hops to trust. Behind one reverse proxy this is 1; deployed
// bare this must be 0, otherwise X-Forwarded-For lets a client pick its own IP
// and step around the per-IP rate limiter. Default to loopback only: nginx/PM2
// on the same host still works, while a direct client can no longer spoof it.
const trustProxyEnv = process.env.TRUST_PROXY;
const trustProxy = trustProxyEnv === undefined
    ? 'loopback'
    : trustProxyEnv.trim().toLowerCase() === 'true'
        ? true
        : trustProxyEnv.trim().toLowerCase() === 'false'
            ? false
            : /^\d+$/.test(trustProxyEnv.trim())
                ? Number(trustProxyEnv.trim())
                : trustProxyEnv.trim();
app.set('trust proxy', trustProxy);
app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173', // Restrict to frontend domain if set
    credentials: true
}));
// Compress JSON and text assets. Dashboard JSON is the largest payload this API
// sends and it is highly repetitive, so gzip/brotli pays for itself.
app.use(compression());
// Rate Limiting (placed before large body parsers and auth so abusive callers are throttled cheaply)
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // limit each IP to 1000 requests per windowMs
    message: 'Too many requests from this IP, please try again later.'
});
const mcpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { jsonrpc: '2.0', error: { code: -32000, message: 'Too many MCP requests from this IP.' }, id: null },
});
app.use('/api/', limiter);

// AI agent endpoints accept up to 3 base64 receipt images; keep general JSON bodies tightly bounded.
// Authenticate first: every /api/ai route requires a token, and serialising 16 MB for an
// unauthenticated caller is free memory and CPU for an attacker (RSEC-01).
app.use('/api/ai', authenticateToken, express.json({ limit: '16mb' }));
app.use(
    express.json({
        limit: '1mb',
        verify: (req, _res, buf) => {
            if ((req as express.Request).originalUrl?.startsWith('/api/billing/razorpay/webhook')) {
                (req as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
            }
        },
    }),
);
app.use(cookieParser());
app.use(pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/api/health' },
}));

// Admin panel telemetry and the maintenance gate sit ahead of MCP and API routes.
app.use(metricsMiddleware);
app.use(maintenanceGuard);

// OAuth 2.1 metadata, Dynamic Client Registration, authorize/consent, token & revocation for MCP clients (ChatGPT, etc.).
app.use(buildMcpOAuthRouter());

// MCP endpoint: AI clients authenticate with a personal token or OAuth Bearer token.
// Stateless streamable HTTP: one transport and server per request.
const mcpCors = cors({
    exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'],
});
app.options('/mcp', mcpCors);

app.post('/mcp', mcpLimiter, mcpCors, async (req, res) => {
    const header = req.headers.authorization ?? '';
    const bearer = Array.isArray(header) ? header[0] : header;
    const raw = bearer.startsWith('Bearer ') ? bearer.slice(7) : String(req.headers['x-api-key'] ?? '');
    const token = raw ? await authenticatePersonalToken(raw).catch(() => null) : null;

    if (!token) {
        const origin = requestOrigin(req);
        res.setHeader(
            'WWW-Authenticate',
            `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="read write:transactions"`
        );
        res.status(401).json({
            jsonrpc: '2.0',
            error: { code: -32001, message: 'Missing or invalid fynd.money token. Create one in Settings › Connect AI or connect via OAuth.' },
            id: null,
        });
        return;
    }

    const modeParam = typeof req.query.mode === 'string' && req.query.mode.trim() ? normalizeToolMode(req.query.mode) : undefined;
    const packsParam = parseToolPacksQuery(req.query.packs);
    const server = buildMcpServer(token, req.ip, undefined, { mode: modeParam, packs: packsParam });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
        transport.close().catch(() => undefined);
        server.close().catch(() => undefined);
    });

    try {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    } catch (error) {
        logger.error({ err: error }, 'MCP request failed');
        if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
});

app.get('/mcp', mcpLimiter, mcpCors, async (req, res) => {
    const header = req.headers.authorization ?? '';
    const bearer = Array.isArray(header) ? header[0] : header;
    const raw = bearer.startsWith('Bearer ') ? bearer.slice(7) : String(req.headers['x-api-key'] ?? '');
    const token = raw ? await authenticatePersonalToken(raw).catch(() => null) : null;
    if (!token) {
        const origin = requestOrigin(req);
        res.setHeader(
            'WWW-Authenticate',
            `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="read write:transactions"`
        );
        res.status(401).json({
            jsonrpc: '2.0',
            error: { code: -32001, message: 'Authentication required' },
            id: null,
        });
        return;
    }
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST for MCP requests' }, id: null });
});

// Serve static files from the React frontend app. Vite emits content-hashed
// filenames, so those may be cached forever; index.html must not be, or a deploy
// strands clients on chunk names that no longer exist.
if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(__dirname, '../public'), {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
                res.setHeader('Cache-Control', 'no-cache');
            }
        },
    }));
}

// Routes
app.use('/api/app', appRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/price', priceRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/user', userDataRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/networth', networthRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/budget-plans', budgetPlanRoutes);
app.use('/api/goals', goalRoutes);
app.use('/api/mcp', mcpRoutes);
app.use('/api/automations', automationRoutes);
app.use('/api/reconciliation', reconciliationRoutes);
app.use('/api/import', importRoutes);
app.use('/api/attachments', attachmentRoutes);
app.use('/api/storage', storageRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/tax', taxRoutes);
app.use('/api/investments', investmentRoutes);
app.use('/api/loans', loanRoutes);
app.use('/api/splits', splitRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api', insightRoutes);

// Health is served both at /health (spec, for uptime probes) and /api/health (existing clients).
app.use('/health', healthRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/catalog', catalogRoutes);

// Unknown API routes answer JSON. Without this they fell through to the SPA
// shell below, so `GET /api/typo` returned 200 HTML and clients parsed a page.
app.use(['/api', '/api/*', '/mcp', '/mcp/*'], (_req, res) => {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
});

// SPA shell for real frontend routes; a real 404 for everything else.
// Answering every unmatched GET with 200 + index.html made Google report
// Soft 404s (the React NotFound page rendered, but the status said 200).
// Unknown paths still receive the shell so humans see the NotFound page -
// only the status (and an X-Robots-Tag) now tells the truth. Missing asset
// files get a plain 404 instead of an HTML body. Auth and admin routes are
// real pages but carry X-Robots-Tag: noindex.
if (process.env.NODE_ENV === 'production') {
    const indexFile = path.join(__dirname, '../public/index.html');
    let cachedIndexHtml: string | null = null;
    const readIndexHtml = (): string => {
        if (cachedIndexHtml !== null) return cachedIndexHtml;
        cachedIndexHtml = fs.readFileSync(indexFile, 'utf8');
        return cachedIndexHtml;
    };

    app.get('*', (req, res) => {
        const redirectTarget = getCanonicalRedirect(req.path);
        if (redirectTarget) {
            const qsIndex = req.originalUrl.indexOf('?');
            const suffix = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
            res.redirect(301, `${redirectTarget}${suffix}`);
            return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        if (isSpaRoute(req.path)) {
            if (isNoindexRoute(req.path)) res.setHeader('X-Robots-Tag', 'noindex');
            res.type('html').send(injectPageSeo(readIndexHtml(), req.path));
            return;
        }
        res.status(404);
        res.setHeader('X-Robots-Tag', 'noindex');
        if (looksLikeAssetPath(req.path)) {
            res.type('text/plain').send('Not found');
            return;
        }
        res.type('html').send(injectPageSeo(readIndexHtml(), req.path));
    });
}

// Global Error Handler
app.use(globalErrorHandler);

async function syncDatabaseSchema() {
    if (process.env.RUN_MIGRATIONS_ON_BOOT === 'false'
        || (process.env.NODE_ENV === 'production' && process.env.RUN_MIGRATIONS_ON_BOOT !== 'true')) {
        logger.info('Skipping schema sync at boot; run "npx prisma db push --skip-generate" as a release step.');
        await ensureDbInvariants(prisma).catch((error) => {
            logger.warn({ err: error }, 'could not verify database invariants at boot');
        });
        return;
    }

    logger.info('Syncing database schema...');
    try {
        const { stdout, stderr } = await execAsync('npx prisma db push --skip-generate');
        if (stdout) logger.info({ output: stdout.trim() }, 'prisma db push');
        if (stderr) logger.warn({ output: stderr.trim() }, 'prisma db push warning');
        await ensureDbInvariants(prisma);
    } catch (error) {
        logger.error({ err: error }, 'failed to sync database schema');
        logger.error('IMPORTANT: Run "npx prisma db push --skip-generate" manually and check the database connection.');
    }
}

async function main() {
    process.on('unhandledRejection', (reason) => {
        logger.error({ err: reason }, 'unhandled promise rejection');
    });

    await syncDatabaseSchema();

    if (process.env.RUN_WORKER_INLINE !== 'false') {
        try {
            await startWorker();
        } catch (error) {
            logger.error({ err: error }, 'worker failed to start; API will run without background jobs');
        }
    }

    const server = app.listen(PORT, () => {
        logger.info({ port: PORT }, 'server listening');
    });

    // Bound every socket: one slow query otherwise holds a connection until the
    // OS gives up (Node's default request timeout is five minutes).
    server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS ?? 30_000);
    server.headersTimeout = Number(process.env.HEADERS_TIMEOUT_MS ?? 35_000);
    server.keepAliveTimeout = 65_000;

    // Admin telemetry: flush request rollups every minute, prune by retention
    // hourly, and keep the auth/settings caches fresh for multi-instance setups.
    startAuthCacheSync();
    startTokenVersionSync();
    startSettingsSync();
    const metricsFlush = setInterval(() => {
        void flushMetrics();
    }, 60_000);
    metricsFlush.unref?.();
    const retentionSweep = setInterval(() => {
        void (async () => {
            try {
                const retention = await getRetention();
                await pruneMetrics(retention.metricsDays);
                await prisma.adminAuditLog.deleteMany({
                    where: { createdAt: { lt: new Date(Date.now() - retention.auditDays * 24 * 60 * 60 * 1000) } },
                });
            } catch (error) {
                logger.warn({ err: error }, 'retention sweep failed');
            }
        })();
    }, 60 * 60 * 1000);
    retentionSweep.unref?.();

    const shutdown = async (signal: string) => {
        logger.info({ signal }, 'shutting down');
        server.close();
        await stopWorker();
        await stopQueue();
        process.exit(0);
    };
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
    logger.error({ err: error }, 'fatal startup error');
    process.exit(1);
});
