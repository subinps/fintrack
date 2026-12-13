import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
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
import mcpRoutes, { requestOrigin } from './routes/mcp';
import { buildMcpOAuthRouter } from './routes/mcp-oauth';
import automationRoutes from './routes/automations';
import reconciliationRoutes from './routes/reconciliation';
import importRoutes from './routes/imports';
import attachmentRoutes from './routes/attachments';
import reportRoutes from './routes/reports';
import taxRoutes from './routes/tax';
import investmentRoutes from './routes/investments';
import loanRoutes from './routes/loans';
import splitRoutes from './routes/splits';
import insightRoutes from './routes/insights';
import catalogRoutes from './routes/catalog';
import aiRoutes from './routes/ai';
import { buildMcpServer } from './mcp/server';
import { authenticatePersonalToken } from './services/tokens';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { logger } from './lib/logger';
import { LedgerError } from './services/ledger';
import { startWorker } from './jobs';
import { registerBudgetAlertHandlers } from './jobs/budget-alerts';
import { registerAutomationEventHandlers } from './services/automation';
import { stopQueue } from './lib/queue';

const execAsync = promisify(exec);

// Budget thresholds must fire in the API process too (tests and single-process deploys skip the worker).
registerBudgetAlertHandlers();

// Ledger-event automations run wherever ledger events are emitted, not only in the worker.
registerAutomationEventHandlers();

// Strict Env Validation
const requiredEnv = ['JWT_SECRET', 'DATABASE_URL'];
const missingEnv = requiredEnv.filter(env => !process.env[env]);

if (missingEnv.length > 0) {
    logger.error(`CRITICAL: Missing required environment variables: ${missingEnv.join(', ')}`);
    process.exit(1);
}

// Email is optional outside production: a local or single-device install runs
// without an SMTP relay, and the mailer degrades to no-op sends.
const smtpEnv = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
const missingSmtp = smtpEnv.filter(env => !process.env[env]);
if (missingSmtp.length > 0) {
    if (process.env.NODE_ENV === 'production') {
        logger.error(`CRITICAL: Missing required environment variables: ${missingSmtp.join(', ')}`);
        process.exit(1);
    }
    logger.warn(`SMTP is not configured (${missingSmtp.join(', ')}): verification and reset emails will not be sent.`);
}

// A short or placeholder signing key can be brute-forced offline from any token
// the app has issued, so a weak key must never reach production. Developers and
// tests keep booting with a loud warning instead of a hard stop.
const jwtSecretValue = process.env.JWT_SECRET ?? '';
const weakSecretReasons: string[] = [];
if (jwtSecretValue.length < 32) weakSecretReasons.push(`JWT_SECRET is ${jwtSecretValue.length} characters; use at least 32 random bytes`);
if (/your_super_secret|change_?me|secret_key_here|example/i.test(jwtSecretValue)) weakSecretReasons.push('JWT_SECRET still looks like a placeholder value');
if (weakSecretReasons.length > 0) {
    const message = `Weak JWT_SECRET: ${weakSecretReasons.join('; ')}`;
    if (process.env.NODE_ENV === 'production') {
        logger.error(`CRITICAL: ${message}`);
        process.exit(1);
    }
    logger.warn(`${message}. Acceptable for local development only.`);
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(helmet());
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
app.use(express.json());
app.use(cookieParser());
app.use(pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/api/health' },
}));

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // limit each IP to 1000 requests per windowMs
    message: 'Too many requests from this IP, please try again later.'
});
app.use('/api/', limiter);

// OAuth 2.1 metadata, Dynamic Client Registration, authorize/consent, token & revocation for MCP clients (ChatGPT, etc.).
app.use(buildMcpOAuthRouter());

// MCP endpoint: AI clients authenticate with a personal token or OAuth Bearer token.
// Stateless streamable HTTP: one transport and server per request.
const mcpCors = cors({
    exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'],
});
app.options('/mcp', mcpCors);

app.post('/mcp', mcpCors, async (req, res) => {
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
            error: { code: -32001, message: 'Missing or invalid Fynd Money token. Create one in Settings › Connect AI or connect via OAuth.' },
            id: null,
        });
        return;
    }

    const server = buildMcpServer(token, req.ip);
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

app.get('/mcp', mcpCors, async (req, res) => {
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
            if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        },
    }));
}

// Routes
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

// Anything that doesn't match the above, send back index.html
if (process.env.NODE_ENV === 'production') {
    app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(__dirname, '../public/index.html'));
    });
}

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof LedgerError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    logger.error({ err }, 'unhandled request error');
    res.status(500).json({ error: 'Something went wrong!' });
});

async function deployMigrations() {
    // Applying migrations from inside the API process races every time it runs in
    // more than one instance: N boots checking the same `_prisma_migrations` table.
    // Production treats this as a release step (the Dockerfile CMD runs it before
    // node). Development keeps the convenience; set RUN_MIGRATIONS_ON_BOOT=false to
    // turn it off there too.
    if (process.env.RUN_MIGRATIONS_ON_BOOT === 'false'
        || (process.env.NODE_ENV === 'production' && process.env.RUN_MIGRATIONS_ON_BOOT !== 'true')) {
        logger.info('Skipping migrations at boot; run "npx prisma migrate deploy" as a release step.');
        return;
    }

    logger.info('Applying database migrations...');
    try {
        const { stdout, stderr } = await execAsync('npx prisma migrate deploy');
        if (stdout) logger.info({ output: stdout.trim() }, 'prisma migrate deploy');
        if (stderr) logger.warn({ output: stderr.trim() }, 'prisma migrate deploy warning');
    } catch (error) {
        logger.error({ err: error }, 'failed to apply database migrations');
        logger.error('IMPORTANT: Run "npx prisma migrate deploy" manually and check the database connection.');
        // We do not exit the process, allowing the app to start even if migrations fail (e.g. if DB is unreachable temporarily)
    }
}

async function main() {
    // Express 4 does not forward rejected promises from async route handlers, and an
    // unhandled rejection ends the process. Log it so one bad payload cannot take the
    // API down; the handler-level catches still answer the request with a 4xx/5xx.
    process.on('unhandledRejection', (reason) => {
        logger.error({ err: reason }, 'unhandled promise rejection');
    });

    await deployMigrations();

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

    const shutdown = async (signal: string) => {
        logger.info({ signal }, 'shutting down');
        server.close();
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
