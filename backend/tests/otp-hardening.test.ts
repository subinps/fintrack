import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { api, BASE_URL, createUser, env as harnessEnv, prisma, startServer, stopServer, type TestUser } from './harness';
import { sendMailDetailed } from '../src/lib/mailer';
import { logger } from '../src/lib/logger';

interface CapturedMail {
    raw: string;
    subject: string;
}

function startMockSmtp(): Promise<{ port: number; mails: CapturedMail[]; close: () => Promise<void> }> {
    const mails: CapturedMail[] = [];
    const server = net.createServer((socket) => {
        let inData = false;
        let buffer = '';
        let mailData = '';
        socket.write('220 mock-smtp ESMTP\r\n');
        socket.on('data', (chunk) => {
            buffer += chunk.toString('utf8');
            if (inData) {
                const endIdx = buffer.indexOf('\r\n.\r\n');
                if (endIdx !== -1) {
                    mailData += buffer.slice(0, endIdx);
                    buffer = buffer.slice(endIdx + 5);
                    inData = false;
                    const subjMatch = mailData.match(/^Subject:\s*(.+)$/im);
                    mails.push({ raw: mailData, subject: subjMatch?.[1]?.trim() ?? '' });
                    mailData = '';
                    socket.write('250 OK\r\n');
                }
                return;
            }
            let nl: number;
            while ((nl = buffer.indexOf('\r\n')) !== -1) {
                const line = buffer.slice(0, nl);
                buffer = buffer.slice(nl + 2);
                const upper = line.toUpperCase();
                if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
                    socket.write('250-mock-smtp\r\n250 OK\r\n');
                } else if (upper.startsWith('AUTH')) {
                    socket.write('235 Authentication succeeded\r\n');
                } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO') || upper.startsWith('NOOP') || upper.startsWith('RSET')) {
                    socket.write('250 OK\r\n');
                } else if (upper === 'DATA') {
                    inData = true;
                    mailData = '';
                    socket.write('354 Start mail input\r\n');
                    break;
                } else if (upper === 'QUIT') {
                    socket.write('221 Bye\r\n');
                    socket.end();
                    return;
                } else {
                    socket.write('250 OK\r\n');
                }
            }
        });
    });

    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            const port = typeof addr === 'object' && addr ? addr.port : 0;
            resolve({
                port,
                mails,
                close: () => new Promise<void>((res) => server.close(() => res())),
            });
        });
    });
}

describe('SEC-11 OTP DB backing, rate limits, query secret rejection, and mailer redaction', () => {
    let smtp: Awaited<ReturnType<typeof startMockSmtp>>;
    let user: TestUser;

    before(async () => {
        smtp = await startMockSmtp();
        harnessEnv.SMTP_HOST = '127.0.0.1';
        harnessEnv.SMTP_PORT = String(smtp.port);
        harnessEnv.SMTP_USER = '';
        harnessEnv.SMTP_PASS = '';
        harnessEnv.SMTP_FROM = 'noreply@fynd.money';
        await startServer();
        user = await createUser('otp-sec11');
    });

    after(async () => {
        delete harnessEnv.SMTP_FROM;
        await stopServer();
        await smtp.close();
    });

    it('keeps OTP out of email subjects, ignores req.query OTP/tokens, and blocks multi-worker replay via DB', async () => {
        const otpRes = await api('/api/auth/reset-data/send-otp', {
            method: 'POST',
            token: user.token,
        });
        assert.equal(otpRes.status, 200, JSON.stringify(otpRes.body));
        const { challengeToken } = otpRes.body as { challengeToken: string };
        assert.ok(challengeToken);

        // Wait briefly for SMTP socket delivery
        for (let i = 0; i < 20 && smtp.mails.length === 0; i += 1) {
            await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(smtp.mails.length >= 1, 'expected OTP email to be delivered');
        const sent = smtp.mails[smtp.mails.length - 1];
        const normalizedRaw = sent.raw.replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
        const codeMatch = normalizedRaw.match(/Verification code\s*:?\s*(\d{6})/i);
        assert.ok(codeMatch, 'expected 6-digit OTP in email body');
        const code = codeMatch[1];

        // 1. Email subject must NOT contain the 6-digit OTP code
        assert.equal(sent.subject.includes(code), false, `OTP leaked in email subject: "${sent.subject}"`);

        // 2. Submitting otp/challengeToken via req.query must be rejected (400 VERIFICATION_REQUIRED)
        const queryOtpRes = await api(
            `/api/auth/reset-data?otp=${encodeURIComponent(code)}&challengeToken=${encodeURIComponent(challengeToken)}`,
            { method: 'POST', token: user.token, body: {} },
        );
        assert.equal(queryOtpRes.status, 400, JSON.stringify(queryOtpRes.body));

        // 3. GET /api/auth/sessions must ignore query currentRefreshToken, and honor x-refresh-token header
        const freshLogin = await api<{ accessToken: string; refreshToken: string }>('/api/auth/login', {
            method: 'POST',
            body: { email: user.email, password: user.password },
        });
        assert.equal(freshLogin.status, 200);
        assert.ok(freshLogin.body.refreshToken);

        const querySess = await api(`/api/auth/sessions?currentRefreshToken=${encodeURIComponent(freshLogin.body.refreshToken)}`, {
            token: freshLogin.body.accessToken,
        });
        assert.equal(querySess.status, 200);
        assert.equal(querySess.body.some((s: any) => s.isCurrent), false, 'must not match query currentRefreshToken');

        const headerSess = await api('/api/auth/sessions', {
            token: freshLogin.body.accessToken,
            headers: { 'x-refresh-token': freshLogin.body.refreshToken },
        });
        assert.equal(headerSess.status, 200);
        assert.equal(headerSess.body.some((s: any) => s.isCurrent), true, 'expected x-refresh-token header to mark current session');

        // 4. Consume OTP once via body; deleting/restarting or replaying must fail with OTP_USED
        const okReset = await api('/api/auth/reset-data', {
            method: 'POST',
            token: user.token,
            body: { otp: code, challengeToken },
        });
        assert.equal(okReset.status, 200, JSON.stringify(okReset.body));

        // Verify persisted consumedAt in OtpChallenge table (and not just per-process Map!)
        const payloadPart = JSON.parse(Buffer.from(challengeToken.split('.')[1], 'base64url').toString('utf8')) as { jti: string };
        const stored = await (prisma as any).otpChallenge?.findUnique?.({ where: { id: payloadPart.jti } });
        assert.ok(stored && stored.consumedAt, 'expected OtpChallenge row persisted & consumed in PostgreSQL');

        const replayRes = await api('/api/auth/reset-data', {
            method: 'POST',
            token: user.token,
            body: { otp: code, challengeToken },
        });
        assert.equal(replayRes.status, 400);
    });

    it('strictly rate-limits send-otp including successful 200 responses', async () => {
        const abuseUser = await createUser('otp-bomb');
        const statuses: number[] = [];
        for (let i = 0; i < 6; i += 1) {
            const res = await fetch(`${BASE_URL}/api/auth/delete-account/send-otp`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${abuseUser.token}` },
            });
            statuses.push(res.status);
        }
        assert.ok(statuses.includes(429), `expected 429 after rapid send-otp calls, got ${statuses.join(',')}`);
    });

    it('redacts recipient email and subject in mailer logs when SMTP fails or is missing', async () => {
        const logged: any[] = [];
        const origWarn = logger.warn.bind(logger);
        (logger as any).warn = (obj: unknown, msg?: string) => {
            logged.push({ obj, msg });
        };
        const origHost = process.env.SMTP_HOST;
        delete process.env.SMTP_HOST;
        try {
            await sendMailDetailed('sensitive-user@private.example', 'fynd.money verification code: 987654', '<p>Hi</p>');
            const serialized = JSON.stringify(logged);
            assert.equal(serialized.includes('sensitive-user@private.example'), false, 'raw email must be redacted in mailer log');
            assert.equal(serialized.includes('987654'), false, 'sensitive subject must not be logged');
        } finally {
            (logger as any).warn = origWarn;
            if (origHost !== undefined) process.env.SMTP_HOST = origHost;
        }
    });
});
