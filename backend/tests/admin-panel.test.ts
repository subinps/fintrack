import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, createUser, prisma, startServer, stopServer, type TestUser } from './harness';

/**
 * Admin panel contract: who may call it, what it refuses, what it writes down,
 * and what it must never expose.
 *
 * The suite also acts as the integration smoke test for the whole router - every
 * endpoint here is a real HTTP call against the real server and database.
 */

const ADMIN_ROUTES: Array<{ method: string; path: string }> = [
    { method: 'GET', path: '/api/admin/me' },
    { method: 'GET', path: '/api/admin/dashboard/stats' },
    { method: 'GET', path: '/api/admin/users' },
    { method: 'GET', path: '/api/admin/audit-log' },
    { method: 'GET', path: '/api/admin/settings' },
    { method: 'GET', path: '/api/admin/metrics/traffic' },
    { method: 'GET', path: '/api/admin/database' },
    { method: 'GET', path: '/api/admin/storage' },
    { method: 'GET', path: '/api/admin/server/health' },
];

async function promote(user: TestUser): Promise<void> {
    await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
}

async function stepUp(user: TestUser, action: string, targetId?: string): Promise<string> {
    const response = await api<{ stepUpToken: string }>('/api/admin/step-up', {
        method: 'POST',
        token: user.token,
        body: { password: user.password, action, targetId },
    });
    assert.equal(response.status, 200, `step-up failed: ${JSON.stringify(response.body)}`);
    return response.body.stepUpToken;
}

describe('admin panel: authorization, audit trail and safety rails', () => {
    let admin: TestUser;
    let member: TestUser;

    before(async () => {
        await startServer();
        admin = await createUser('admin');
        member = await createUser('member');
        await promote(admin);
        await prisma.systemSetting.deleteMany({});
        await prisma.systemSetting.deleteMany({ where: { key: 'maintenance_mode' } });
    });

    after(async () => {
        await prisma.systemSetting.deleteMany({});
        await prisma.user.updateMany({ where: { id: { in: [admin.id, member.id] } }, data: { status: 'ACTIVE', role: 'USER' } });
        await stopServer();
    });

    it('refuses every admin route without a token and with a normal user token', async () => {
        for (const route of ADMIN_ROUTES) {
            const anonymous = await api(route.path, { method: route.method });
            assert.equal(anonymous.status, 401, `${route.method} ${route.path} should require a token, got ${anonymous.status}`);

            const asMember = await api(route.path, { method: route.method, token: member.token });
            assert.equal(asMember.status, 403, `${route.method} ${route.path} should reject a non-admin, got ${asMember.status}`);
            assert.equal((asMember.body as { code?: string }).code, 'FORBIDDEN');
        }
    });

    it('answers every admin route for an admin', async () => {
        for (const route of ADMIN_ROUTES) {
            const response = await api(route.path, { method: route.method, token: admin.token });
            assert.equal(response.status, 200, `${route.method} ${route.path} failed: ${JSON.stringify(response.body)}`);
        }
    });

    it('keeps the public app-versions endpoint open and free of user data', async () => {
        const response = await api('/api/app/versions');
        assert.equal(response.status, 200);
        const body = response.body as { platforms: Record<string, { min: string; latest: string }> };
        assert.ok(body.platforms.web && body.platforms.android && body.platforms.ios);
        assert.equal(JSON.stringify(body).includes('@example.com'), false);
    });

    it('never returns hashes, tokens or financial rows in user payloads', async () => {
        const list = await api<{ users: Array<Record<string, unknown>> }>('/api/admin/users', { token: admin.token });
        assert.equal(list.status, 200);
        const serialized = JSON.stringify(list.body.users);
        for (const forbidden of ['password', 'encrypted', 'aiConfig', 'token']) {
            assert.equal(serialized.includes(forbidden), false, `user list leaked ${forbidden}`);
        }

        const detail = await api<{ user: Record<string, unknown>; counts: Record<string, number> }>(`/api/admin/users/${member.id}`, {
            token: admin.token,
        });
        assert.equal(detail.status, 200);
        assert.equal(JSON.stringify(detail.body).includes('Sup3rSecret'), false);
        assert.equal('transactions' in detail.body.user, false);
        assert.equal(typeof detail.body.counts.transactions, 'number');
    });

    it('caps pagination and ignores unknown sort columns', async () => {
        const huge = await api<{ pageSize: number; users: unknown[] }>('/api/admin/users?pageSize=5000', { token: admin.token });
        assert.equal(huge.status, 200);
        assert.equal(huge.body.pageSize, 100);
        assert.ok(huge.body.users.length <= 100);

        const bogusSort = await api('/api/admin/users?sort=password&order=asc', { token: admin.token });
        assert.equal(bogusSort.status, 200, 'an unknown sort column must fall back, not error');

        const negative = await api<{ page: number }>('/api/admin/users?page=-3&pageSize=0', { token: admin.token });
        assert.equal(negative.status, 200);
        assert.equal(negative.body.page, 1);
    });

    it('requires step-up for role changes, session revocation and deletion', async () => {
        const noStepUp = await api(`/api/admin/users/${member.id}/role`, {
            method: 'POST',
            token: admin.token,
            body: { role: 'ADMIN' },
        });
        assert.equal(noStepUp.status, 403);
        assert.equal((noStepUp.body as { code?: string }).code, 'STEP_UP_REQUIRED');

        const forged = await api(`/api/admin/users/${member.id}/role`, {
            method: 'POST',
            token: admin.token,
            body: { role: 'ADMIN' },
            headers: { 'X-Admin-Step-Up': 'not-a-token' },
        });
        assert.equal(forged.status, 403);

        const revoked = await api(`/api/admin/users/${member.id}/revoke-sessions`, { method: 'POST', token: admin.token });
        assert.equal(revoked.status, 403);

        const token = await stepUp(admin, 'user.role_change', member.id);
        const promoted = await api(`/api/admin/users/${member.id}/role`, {
            method: 'POST',
            token: admin.token,
            body: { role: 'ADMIN' },
            headers: { 'X-Admin-Step-Up': token },
        });
        assert.equal(promoted.status, 200);
        const row = await prisma.user.findUniqueOrThrow({ where: { id: member.id }, select: { role: true } });
        assert.equal(row.role, 'ADMIN');

        const demoted = await api(`/api/admin/users/${member.id}/role`, {
            method: 'POST',
            token: admin.token,
            body: { role: 'USER' },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.role_change', member.id) },
        });
        assert.equal(demoted.status, 200);
    });

    it('a step-up token is not a session token', async () => {
        const token = await stepUp(admin, 'user.suspend', member.id);
        const response = await api('/api/accounts', { token });
        assert.equal(response.status, 403, 'a step-up JWT must be rejected by authenticateToken');
    });

    it('suspension bites on the next request and is written to the audit log', async () => {
        const suspend = await api(`/api/admin/users/${member.id}/suspend`, {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.suspend', member.id) },
            body: { reason: 'chargeback investigation' },
        });
        assert.equal(suspend.status, 200);

        const blocked = await api('/api/accounts', { token: member.token });
        assert.equal(blocked.status, 403, 'a suspended user keeps a valid JWT only until the next request');
        assert.equal((blocked.body as { code?: string }).code, 'ACCOUNT_SUSPENDED');

        const login = await api('/api/auth/login', { method: 'POST', body: { email: member.email, password: member.password } });
        assert.equal(login.status, 403);

        const audit = await api<{ entries: Array<{ action: string; targetEmail: string | null; metadata: unknown }> }>(
            '/api/admin/audit-log?action=user.suspend',
            { token: admin.token }
        );
        assert.equal(audit.status, 200);
        const entry = audit.body.entries.find((row) => row.targetEmail === member.email);
        assert.ok(entry, 'suspend must leave an audit row naming the target');
        assert.equal(JSON.stringify(entry?.metadata).includes('Sup3rSecret'), false);

        const reactivate = await api(`/api/admin/users/${member.id}/reactivate`, {
            method: 'POST',
token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.reactivate', member.id) },
        });
        assert.equal(reactivate.status, 200);
        // Suspension revoked every credential (H4): the pre-suspend token is
        // dead, a fresh login works.
        const stale = await api('/api/accounts', { token: member.token });
        assert.equal(stale.status, 401);
        const relogin = await api<{ accessToken: string }>('/api/auth/login', {
            method: 'POST',
            body: { email: member.email, password: member.password },
        });
        assert.equal(relogin.status, 200);
        const back = await api('/api/accounts', { token: relogin.body.accessToken });
        assert.equal(back.status, 200);
    });

    it('refuses self-suspension, self-deletion and deleting another admin', async () => {
        const self = await api(`/api/admin/users/${admin.id}/suspend`, {
            method: 'POST',
token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.suspend', admin.id) },
        });
        assert.equal(self.status, 400);
        assert.equal((self.body as { code?: string }).code, 'SELF_ACTION');

        const selfDelete = await api(`/api/admin/users/${admin.id}`, {
            method: 'DELETE',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.deleted', admin.id) },
        });
        assert.equal(selfDelete.status, 400);

        await promote(member);
        const deleteAdmin = await api(`/api/admin/users/${member.id}`, {
            method: 'DELETE',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.deleted', member.id) },
        });
        assert.equal(deleteAdmin.status, 409);
        assert.equal((deleteAdmin.body as { code?: string }).code, 'TARGET_IS_ADMIN');
        await prisma.user.update({ where: { id: member.id }, data: { role: 'USER' } });
    });

    it('never leaves the deployment without an admin', async () => {
        // Other suites may have promoted admins in the shared test DB; make
        // this admin the only one so the LAST_ADMIN guard is what answers.
        await prisma.user.updateMany({ where: { role: 'ADMIN', id: { not: admin.id } }, data: { role: 'USER' } });
        const otherAdmins = await prisma.user.count({ where: { role: 'ADMIN', id: { not: admin.id } } });
        assert.equal(otherAdmins, 0);

        const demoteSelf = await api(`/api/admin/users/${admin.id}/role`, {
            method: 'POST',
            token: admin.token,
            body: { role: 'USER' },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.role_change', admin.id) },
        });
        assert.equal(demoteSelf.status, 409);
        assert.equal((demoteSelf.body as { code?: string }).code, 'LAST_ADMIN');

        const suspendSelf = await api(`/api/admin/users/${admin.id}/suspend`, {
            method: 'POST',
token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.suspend', admin.id) },
        });
        assert.equal(suspendSelf.status, 400);
    });

    it('deletes a member through the shared cascade path', async () => {
        const throwaway = await createUser('throwaway');
        const response = await api(`/api/admin/users/${throwaway.id}`, {
            method: 'DELETE',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.deleted', throwaway.id) },
        });
        assert.equal(response.status, 200, JSON.stringify(response.body));
        const gone = await prisma.user.findUnique({ where: { id: throwaway.id } });
        assert.equal(gone, null);
    });

    it('gates signup-mode and maintenance changes behind step-up, and applies them at once', async () => {
        const withoutStepUp = await api('/api/admin/settings', {
            method: 'PATCH',
            token: admin.token,
            body: { maintenanceMode: true },
        });
        assert.equal(withoutStepUp.status, 403);

        const maintenance = await api('/api/admin/settings', {
            method: 'PATCH',
            token: admin.token,
            body: { maintenanceMode: true },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'settings.update', 'maintenanceMode') },
        });
        assert.equal(maintenance.status, 200);

        const blocked = await api('/api/accounts', { token: member.token });
        assert.equal(blocked.status, 503);
        assert.equal((blocked.body as { code?: string }).code, 'MAINTENANCE_MODE');

        const adminStillWorks = await api('/api/accounts', { token: admin.token });
        assert.equal(adminStillWorks.status, 200, 'admins must keep access to switch maintenance off');

        const health = await api('/health/live');
        assert.equal(health.status, 200, 'probes must never be blocked by maintenance mode');
        assert.equal((health.body as { status?: string }).status, 'ok');

        const off = await api('/api/admin/settings', {
            method: 'PATCH',
            token: admin.token,
            body: { maintenanceMode: false },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'settings.update', 'maintenanceMode') },
        });
        assert.equal(off.status, 200);

        const closed = await api('/api/admin/settings', {
            method: 'PATCH',
            token: admin.token,
            body: { signupMode: 'closed' },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'settings.update', 'signupMode') },
        });
        assert.equal(closed.status, 200);
        const registration = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'late', email: `late-${Date.now()}@example.com`, password: 'Sup3rSecret!' },
        });
        assert.equal(registration.status, 403, 'the panel signup mode must win over the env default');

        const reopened = await api('/api/admin/settings', {
            method: 'PATCH',
            token: admin.token,
            body: { signupMode: 'open' },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'settings.update', 'signupMode') },
        });
        assert.equal(reopened.status, 200);
    });

    it('exposes traffic and dashboard shapes the panel renders', async () => {
        const traffic = await api<{ totals: { requests: number; p95: number | null }; byRoute: unknown[] }>(
            '/api/admin/metrics/traffic?hours=1',
            { token: admin.token }
        );
        assert.equal(traffic.status, 200);
        assert.equal(typeof traffic.body.totals.requests, 'number');
        assert.ok(Array.isArray(traffic.body.byRoute));

        const before = Date.now();
        const dashboard = await api<{
            users: { total: number };
            signups: { series: unknown[] };
            today: {
                from: string;
                to: string;
                signups: number;
                requests: number;
                errors: number;
                errorRate: number;
                p95: number | null;
                queue: { running: boolean; queued: number; active: number; failed: number; lagSeconds: number | null };
                aiToolCalls: number;
                aiToolFailures: number;
            };
        }>('/api/admin/dashboard/stats?days=7', { token: admin.token });
        assert.equal(dashboard.status, 200);
        assert.ok(dashboard.body.users.total >= 1);
        assert.equal(dashboard.body.signups.series.length, 8, 'seven days back plus today');

        // The overview band reads these six figures; a shape change must break here, not in the browser.
        const today = dashboard.body.today;
        assert.equal(typeof today.signups, 'number');
        assert.equal(typeof today.requests, 'number');
        assert.equal(typeof today.errors, 'number');
        assert.equal(typeof today.errorRate, 'number');
        assert.equal(typeof today.aiToolCalls, 'number');
        assert.equal(typeof today.aiToolFailures, 'number');
        assert.equal(typeof today.queue.running, 'boolean');
        assert.equal(typeof today.queue.queued, 'number');
        assert.equal(typeof today.queue.active, 'number');
        assert.equal(typeof today.queue.failed, 'number');
        assert.ok(today.p95 === null || typeof today.p95 === 'number');

        const from = new Date(today.from).getTime();
        const to = new Date(today.to).getTime();
        assert.ok(from >= before - 25 * 60 * 60 * 1000, 'the window starts within the last day');
        assert.ok(to - from <= 25 * 60 * 60 * 1000, 'the window is a day long');
        assert.ok(today.aiToolFailures <= today.aiToolCalls, 'failures are a subset of calls');
        assert.ok(today.errors <= today.requests, 'errors are a subset of requests');
    });

    it('exposes database usage, Cloudflare R2 storage probe, and operational controls', async () => {
        const dbRes = await api<{
            engine: { dbName: string; version: string; databaseBytes: number | null; connections: { active: number; idle: number } };
            tables: Array<{ schema: string; table: string; liveRows: number; totalBytes: number }>;
            volumes: { transactions: number; accounts: number; sessions: number; otpChallenges: number };
            topMcpTools: unknown[];
        }>('/api/admin/database', { token: admin.token });
        assert.equal(dbRes.status, 200);
        assert.ok(dbRes.body.engine.dbName);
        assert.ok(Array.isArray(dbRes.body.tables));
        assert.equal(typeof dbRes.body.volumes.transactions, 'number');
        assert.ok(Array.isArray(dbRes.body.topMcpTools));

        const storageRes = await api<{
            provider: string;
            totalBytes: number;
            attachmentCount: number;
            byMimeType: unknown[];
            linking: { transactionLinked: number; splitLinked: number; unlinked: number; missingStorageKey: number };
            r2: { configured: boolean; reachable: boolean };
            localDiskFiles: { files: number; bytes: number };
        }>('/api/admin/storage', { token: admin.token });
        assert.equal(storageRes.status, 200);
        assert.ok(Array.isArray(storageRes.body.byMimeType));
        assert.equal(typeof storageRes.body.linking.unlinked, 'number');
        assert.equal(typeof storageRes.body.r2.configured, 'boolean');
        assert.equal(typeof storageRes.body.localDiskFiles.files, 'number');
        assert.equal(JSON.stringify(storageRes.body).includes('secretAccessKey'), false);

        const flushRes = await api<{ ok: boolean; flushed: number }>('/api/admin/metrics/flush', {
            method: 'POST',
            token: admin.token,
        });
        assert.equal(flushRes.status, 200);
        assert.equal(flushRes.body.ok, true);

        const verifyRes = await api<{ ok: boolean; isVerified: boolean }>(`/api/admin/users/${member.id}/verify`, {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.verify', member.id) },
        });
        assert.equal(verifyRes.status, 200);
        assert.equal(verifyRes.body.isVerified, true);

        const pauseAuto = await api<{ ok: boolean; automationPaused: boolean }>(`/api/admin/users/${member.id}/automations`, {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.automations_toggle', member.id) },
            body: { paused: true },
        });
        assert.equal(pauseAuto.status, 200);
        assert.equal(pauseAuto.body.automationPaused, true);

        const unpauseAuto = await api<{ ok: boolean; automationPaused: boolean }>(`/api/admin/users/${member.id}/automations`, {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'user.automations_toggle', member.id) },
            body: { paused: false },
        });
        assert.equal(unpauseAuto.status, 200);
        assert.equal(unpauseAuto.body.automationPaused, false);

        const retentionRes = await api<{
            ok: boolean;
            metricsRemoved: number;
            otpRemoved: number;
            sessionsRemoved: number;
            oauthRemoved: number;
        }>('/api/admin/retention/run', {
            method: 'POST',
            token: admin.token,
            body: { scopes: ['metrics', 'otp', 'sessions', 'oauth'] },
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'retention.run', 'retention') },
        });
        assert.equal(retentionRes.status, 200);
        assert.equal(retentionRes.body.ok, true);

        // Queue trigger requires step-up and validates queue name
        const badQueue = await api('/api/admin/queues/not-a-real-queue/trigger', {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': await stepUp(admin, 'queue.trigger', 'not-a-real-queue') },
        });
        assert.equal(badQueue.status, 400);
    });
});
