import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { authenticateToken, type AuthRequest } from '../src/middleware/auth';
import { normaliseRows, suggestMapping } from '../src/services/statements';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-critical-fixes';

function runAuth(token: string) {
    return new Promise<{ status: number | null; body: unknown; userId: string | undefined }>((resolve) => {
        const req = { headers: { authorization: `Bearer ${token}` } } as AuthRequest;
        let status: number | null = null;
        let body: unknown = null;
        const res = {
            status(code: number) {
                status = code;
                return this;
            },
            json(payload: unknown) {
                body = payload;
                resolve({ status, body, userId: req.user?.id });
                return this;
            },
        } as never;
        void authenticateToken(req, res, () => resolve({ status, body, userId: req.user?.id }));
    });
}

describe('C1: authenticateToken only accepts real access tokens', () => {
    const secret = process.env.JWT_SECRET!;

    it('accepts an access token with id and email', async () => {
        const token = jwt.sign({ id: 'user-1', email: 'a@example.com', type: 'access' }, secret, { algorithm: 'HS256' });
        const result = await runAuth(token);
        assert.equal(result.status, null);
        assert.equal(result.userId, 'user-1');
    });

    it('rejects a public google_state token (no user id)', async () => {
        const token = jwt.sign({ type: 'google_state', redirect: 'fyndmoney://auth/google', nonce: 'x' }, secret, { algorithm: 'HS256' });
        const result = await runAuth(token);
        assert.equal(result.status, 403);
        assert.equal(result.userId, undefined);
    });

    it('rejects google_exchange, mcp_oauth_req and mcp_google_ctx tokens', async () => {
        for (const payload of [
            { type: 'google_exchange', userId: 'user-1', email: 'a@example.com' },
            { type: 'mcp_oauth_req', clientId: 'c1' },
            { type: 'mcp_google_ctx', requestToken: 'x' },
        ]) {
            const token = jwt.sign(payload, secret, { algorithm: 'HS256' });
            const result = await runAuth(token);
            assert.equal(result.status, 403, `${payload.type} must not become a session`);
            assert.equal(result.userId, undefined);
        }
    });

    it('rejects refresh and admin-stepup tokens', async () => {
        for (const payload of [
            { id: 'user-1', email: 'a@example.com', type: 'refresh', jti: 'j1' },
            { sub: 'user-1', type: 'admin-stepup' },
        ]) {
            const token = jwt.sign(payload, secret, { algorithm: 'HS256' });
            const result = await runAuth(token);
            assert.equal(result.status, 403);
        }
    });

    it('rejects an access-shaped token with a missing or empty id', async () => {
        for (const payload of [
            { email: 'a@example.com', type: 'access' },
            { id: '', email: 'a@example.com', type: 'access' },
            { id: 'user-1', type: 'access' },
        ]) {
            const token = jwt.sign(payload, secret, { algorithm: 'HS256' });
            const result = await runAuth(token);
            assert.equal(result.status, 403);
            assert.equal(result.userId, undefined);
        }
    });

    it('rejects a typeless token even with id and email', async () => {
        const token = jwt.sign({ id: 'user-1', email: 'a@example.com' }, secret, { algorithm: 'HS256' });
        const result = await runAuth(token);
        assert.equal(result.status, 403);
    });
});

describe('C4: statement import header mapping', () => {
    it('maps a generic Date/Description/Amount CSV to the Amount column, not Description', () => {
        const mapping = suggestMapping(['Date', 'Description', 'Amount']);
        assert.equal(mapping.date, 'Date');
        assert.equal(mapping.description, 'Description');
        assert.equal(mapping.amount, 'Amount');
        assert.equal(mapping.credit, undefined);
        assert.equal(mapping.debit, undefined);
    });

    it('parses the QA CSV amounts as +10.00 and -5.00, never crore-scale', () => {
        const reading = {
            source: 'CSV' as const,
            headers: ['Date', 'Description', 'Amount'],
            rows: [
                ['2026-12-18', 'QA-20261218 import credit', '10.00'],
                ['2026-12-18', 'QA-20261218 import debit', '-5.00'],
            ],
        };
        const rows = normaliseRows(reading, suggestMapping(reading.headers));
        assert.equal(rows[0].error, undefined);
        assert.equal(rows[0].amount, '10.00');
        assert.equal(rows[1].amount, '-5.00');
    });

    it('maps separate Debit/Credit columns and nets them correctly', () => {
        const headers = ['Txn Date', 'Narration', 'Debit', 'Credit', 'Balance'];
        const mapping = suggestMapping(headers);
        assert.equal(mapping.debit, 'Debit');
        assert.equal(mapping.credit, 'Credit');
        assert.equal(mapping.amount, undefined);
        assert.equal(mapping.balance, 'Balance');

        const rows = normaliseRows(
            {
                source: 'CSV',
                headers,
                rows: [
                    ['2026-12-18', 'Salary', '', '50000', '60000'],
                    ['2026-12-18', 'Rent', '15000', '', '45000'],
                ],
            },
            mapping,
        );
        assert.equal(rows[0].amount, '50000.00');
        assert.equal(rows[1].amount, '-15000.00');
    });

    it('maps "Credit Amount"/"Debit Amount" to credit/debit, not the signed amount column', () => {
        const mapping = suggestMapping(['Date', 'Particulars', 'Debit Amount', 'Credit Amount']);
        assert.equal(mapping.debit, 'Debit Amount');
        assert.equal(mapping.credit, 'Credit Amount');
        assert.equal(mapping.amount, undefined);
    });

    it('still honours whole-word Dr/Cr headers', () => {
        const mapping = suggestMapping(['Date', 'Description', 'Dr', 'Cr']);
        assert.equal(mapping.debit, 'Dr');
        assert.equal(mapping.credit, 'Cr');
        assert.equal(mapping.description, 'Description');
    });

    it('never claims the same column for two fields', () => {
        const mapping = suggestMapping(['Date', 'Description', 'Amount', 'Balance']);
        const claimed = [mapping.date, mapping.description, mapping.amount, mapping.debit, mapping.credit, mapping.balance, mapping.externalId]
            .filter((value): value is string => Boolean(value));
        assert.equal(new Set(claimed).size, claimed.length);
    });

    // CodeRabbit review on PR #7 (18 Dec 2026): regressions from the
    // word-boundary matcher, fixed without reopening the C4 hole.
    it('recognises concatenated DebitAmount/CreditAmount headers', () => {
        const headers = ['Date', 'Narration', 'DebitAmount', 'CreditAmount'];
        const mapping = suggestMapping(headers);
        assert.equal(mapping.debit, 'DebitAmount');
        assert.equal(mapping.credit, 'CreditAmount');
        assert.equal(mapping.amount, undefined);

        const rows = normaliseRows(
            {
                source: 'CSV',
                headers,
                rows: [
                    ['2026-12-18', 'Salary', '', '50000'],
                    ['2026-12-18', 'Rent', '15000', ''],
                ],
            },
            mapping,
        );
        assert.equal(rows[0].amount, '50000.00');
        assert.equal(rows[1].amount, '-15000.00');
    });

    it('reserves "Reference Number" as the external ID, not the description', () => {
        const mapping = suggestMapping(['Date', 'Reference Number', 'Debit', 'Credit']);
        assert.equal(mapping.externalId, 'Reference Number');
        assert.equal(mapping.description, '');
    });

    it('preserves compact TxnID headers as the external ID', () => {
        const mapping = suggestMapping(['TxnID', 'Date', 'Description', 'Amount']);
        assert.equal(mapping.externalId, 'TxnID');
        assert.equal(mapping.amount, 'Amount');
    });

    it('treats a combined "Amount (Dr/Cr)" column as a signed amount, never debit alone', () => {
        const headers = ['Date', 'Memo', 'Amount (Dr/Cr)'];
        const mapping = suggestMapping(headers);
        assert.equal(mapping.amount, 'Amount (Dr/Cr)');
        assert.equal(mapping.debit, undefined);
        assert.equal(mapping.credit, undefined);

        const rows = normaliseRows(
            {
                source: 'CSV',
                headers,
                rows: [
                    ['2026-12-18', 'Refund', '10.00 Cr'],
                    ['2026-12-18', 'Fee', '4.00 Dr'],
                ],
            },
            mapping,
        );
        assert.equal(rows[0].amount, '10.00');
        assert.equal(rows[1].amount, '-4.00');
    });

    it('keeps "Closing Balance Amount" as the balance, not the amount', () => {
        const mapping = suggestMapping(['Date', 'Description', 'Amount', 'Closing Balance Amount']);
        assert.equal(mapping.amount, 'Amount');
        assert.equal(mapping.balance, 'Closing Balance Amount');
    });
});
