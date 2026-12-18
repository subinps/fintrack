import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/lib/prisma';
import { authenticateToken } from '../src/middleware/auth';
import automationsRouter from '../src/routes/automations';

describe('automations sweep tenant isolation (SEC-12)', () => {
    const origAutomationFindMany = prisma.automation.findMany;
    const origAutomationFindFirst = prisma.automation.findFirst;
    const origUserFindUnique = prisma.user.findUnique;

    afterEach(() => {
        (prisma.automation as any).findMany = origAutomationFindMany;
        (prisma.automation as any).findFirst = origAutomationFindFirst;
        (prisma.user as any).findUnique = origUserFindUnique;
    });

    it('POST /api/automations/sweep scopes scheduled automations to the caller userId only', async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';
        const attackerId = 'user-attacker';
        const token = jwt.sign({ id: attackerId, email: 'attacker@example.com' , type: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256' });

        const capturedWheres: Array<Record<string, any>> = [];
        let victimTriggered = false;

        const mockAutomations = [
            { id: 'auto-victim', userId: 'user-victim', triggerConfig: { cron: '* * * * *' } },
        ];

        (prisma.automation as any).findMany = async (args: any) => {
            capturedWheres.push(args?.where ?? {});
            return mockAutomations.filter((row) => !args?.where?.userId || row.userId === args.where.userId);
        };
        (prisma.automation as any).findFirst = async (args: any) => {
            if (args?.where?.id === 'auto-victim') victimTriggered = true;
            return null;
        };
        (prisma.user as any).findUnique = async () => ({ automationPaused: false });

        const app = express();
        app.use(express.json());
        app.use('/api/automations', authenticateToken, automationsRouter);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        try {
            const res = await fetch(`http://127.0.0.1:${port}/api/automations/sweep`, {
                method: 'POST',
                headers: { authorization: `Bearer ${token}` },
            });
            const body = (await res.json()) as { data?: { ran?: number; failed?: number } };
            assert.equal(res.status, 200);
            assert.equal(victimTriggered, false, 'victim scheduled automation must never be evaluated or triggered by another user');
            assert.equal(capturedWheres[0]?.userId, attackerId);
            assert.equal(body.data?.ran, 0);
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });
});
