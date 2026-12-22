import pino from 'pino';

export const logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    base: { service: 'fynd-api' },
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-refresh-token"]',
            'req.headers["x-api-key"]',
            'req.headers["x-admin-secret"]',
            'req.headers["x-step-up"]',
            'req.headers["x-admin-step-up"]',
            'res.headers["set-cookie"]',
            'req.body.password',
            'req.body.apiKey',
            '*.password',
            '*.passwordHash',
            '*.token',
            '*.refreshToken',
            '*.accessToken',
            '*.apiKey',
            '*.secret',
            '*.otp',
            '*.challengeToken',
            '*.encryptionKey',
            '*.encryptedSecrets',
            '*.codeVerifier',
        ],
        censor: '[redacted]',
    },
});
