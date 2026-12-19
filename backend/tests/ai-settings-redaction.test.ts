import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import aiRoutes from '../src/routes/ai';
import { prisma } from '../src/lib/prisma';

describe('SEC-13 backend AI settings redaction & server-side key resolution', () => {
    const savedJwt = process.env.JWT_SECRET;
    const savedEnc = process.env.ENCRYPTION_KEY;
    const origFindUnique = prisma.user.findUnique;
    const origUpdate = prisma.user.update;
    let server: http.Server;
    let baseUrl = '';
    let token = '';
    let storedRow: { aiConfigEncrypted: string | null; aiConfigIv: string | null } = {
        aiConfigEncrypted: null,
        aiConfigIv: null,
    };

    before(async () => {
        process.env.JWT_SECRET = 'test-secret-key-at-least-32-chars-long-sec13';
        process.env.ENCRYPTION_KEY = 'test-encryption-key-at-least-32-chars-sec13';
        token = jwt.sign({ id: 'user-sec13', email: 'sec13@example.com' , type: 'access' }, process.env.JWT_SECRET, { expiresIn: '5m' });
        const app = express();
        app.use(express.json());
        app.use('/api/ai', aiRoutes);
        await new Promise<void>((resolve) => {
            server = app.listen(0, '127.0.0.1', () => {
                const addr = server.address();
                if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
                resolve();
            });
        });
    });

    afterEach(() => {
        prisma.user.findUnique = origFindUnique;
        prisma.user.update = origUpdate;
    });

    after(async () => {
        if (savedJwt === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = savedJwt;
        if (savedEnc === undefined) delete process.env.ENCRYPTION_KEY;
        else process.env.ENCRYPTION_KEY = savedEnc;
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('never returns plaintext API keys from GET or PUT /api/ai/settings and preserves saved keys on __KEEP__', async () => {
        storedRow = { aiConfigEncrypted: null, aiConfigIv: null };
        prisma.user.findUnique = (async () => storedRow) as any;
        prisma.user.update = (async ({ data }: any) => {
            storedRow = { aiConfigEncrypted: data.aiConfigEncrypted, aiConfigIv: data.aiConfigIv };
            return storedRow;
        }) as any;

        const putRes = await fetch(`${baseUrl}/api/ai/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                provider: 'openrouter',
                writePolicy: 'CONFIRM',
                writeMode: 'DRAFT',
                entries: {
                    gemini: { apiKey: '', model: 'gemini-2.5-flash', visionModel: 'gemini-2.5-flash', baseUrl: '' },
                    openrouter: { apiKey: 'sk-or-v1-super-secret-9988', model: 'openrouter/free', visionModel: 'openrouter/free', baseUrl: '' },
                    nvidia: { apiKey: '', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', visionModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b', baseUrl: '' },
                    openai: { apiKey: '', model: 'gpt-4.1-mini', visionModel: 'gpt-4.1-mini', baseUrl: '' },
                    anthropic: { apiKey: '', model: 'claude-sonnet-4-20250514', visionModel: 'claude-sonnet-4-20250514', baseUrl: '' },
                    openai_compatible: { apiKey: '', model: 'llama-3.3-70b-versatile', visionModel: 'llama-3.2-90b-vision-preview', baseUrl: '' },
                },
                memories: ['Salary hits HDFC'],
            }),
        });
        assert.equal(putRes.status, 200);
        const putJson = (await putRes.json()) as { data: any };
        assert.equal(JSON.stringify(putJson).includes('sk-or-v1-super-secret-9988'), false, 'PUT response leaked plaintext key');
        assert.equal(putJson.data.entries.openrouter.apiKey, '');
        assert.equal(putJson.data.entries.openrouter.hasApiKey, true);

        const getRes = await fetch(`${baseUrl}/api/ai/settings`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(getRes.status, 200);
        const getJson = (await getRes.json()) as { data: any };
        assert.equal(JSON.stringify(getJson).includes('sk-or-v1-super-secret-9988'), false, 'GET /settings leaked plaintext key');
        assert.equal(getJson.data.entries.openrouter.apiKey, '');
        assert.equal(getJson.data.entries.openrouter.hasApiKey, true);
        assert.ok(String(getJson.data.entries.openrouter.maskedApiKey).includes('9988'));

        // Updating models with __KEEP__ retains encrypted server key without exposing it
        const updateRes = await fetch(`${baseUrl}/api/ai/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                provider: 'openrouter',
                writePolicy: 'AUTO',
                writeMode: 'DRAFT',
                entries: {
                    gemini: { apiKey: '', model: 'gemini-2.5-flash', visionModel: 'gemini-2.5-flash', baseUrl: '' },
                    openrouter: { apiKey: '__KEEP__', model: 'openrouter/free', visionModel: 'openrouter/free', baseUrl: '' },
                    nvidia: { apiKey: '', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', visionModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b', baseUrl: '' },
                    openai: { apiKey: '', model: 'gpt-4.1-mini', visionModel: 'gpt-4.1-mini', baseUrl: '' },
                    anthropic: { apiKey: '', model: 'claude-sonnet-4-20250514', visionModel: 'claude-sonnet-4-20250514', baseUrl: '' },
                    openai_compatible: { apiKey: '', model: 'llama-3.3-70b-versatile', visionModel: 'llama-3.2-90b-vision-preview', baseUrl: '' },
                },
                memories: [],
            }),
        });
        assert.equal(updateRes.status, 200);
        const updateJson = (await updateRes.json()) as { data: any };
        assert.equal(updateJson.data.entries.openrouter.hasApiKey, true);
        assert.ok(String(updateJson.data.entries.openrouter.maskedApiKey).includes('9988'));
    });
});
