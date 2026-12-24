import api from './api';

/**
 * Client for /api/admin/*. Rides the shared axios instance so token refresh,
 * 401 handling and the base URL are consistent across the app.
 */

export interface AdminIdentity {
    admin: { id: string; email: string };
    role: 'ADMIN';
    stepUp: { password: boolean; emailOtp: boolean; windowMinutes: number; lastStrongAuthAt: string | null };
}

export interface AdminUserRow {
    id: string;
    email: string;
    name: string | null;
    role: 'USER' | 'ADMIN';
    status: 'ACTIVE' | 'SUSPENDED';
    isVerified: boolean;
    hasPassword: boolean;
    automationPaused?: boolean;
    createdAt: string;
    suspendedAt: string | null;
    suspendedReason: string | null;
    lastActiveAt: string | null;
}

export interface AdminUserPage {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    users: AdminUserRow[];
}

export interface AdminUserDetail {
    user: AdminUserRow & { timezone: string | null; automationPaused?: boolean };
    counts: {
        accounts: number;
        transactions: number;
        attachments: number;
        attachmentBytes: number;
        sessions: number;
        personalAccessTokens: number;
        aiToolCalls: number;
        automations?: number;
        recurringRules?: number;
        splitGroups?: number;
        unreadNotifications?: number;
    };
    sessions: Array<{ id: string; device: string | null; ip: string | null; lastActive: string; createdAt: string }>;
}

export interface DatabaseSnapshot {
    sizeBytes: number | null;
    tableCount: number;
    activeConnections: number;
    idleConnections: number;
    waitingConnections: number;
    maxConnections: number | null;
    cacheHitRatio: number | null;
}

export interface DashboardStats {
    range: { days: number; from: string; to: string };
    today: {
        from: string;
        to: string;
        signups: number;
        requests: number;
        errors: number;
        errorRate: number;
        p95: number | null;
        pendingMetrics?: number;
        queue: { running: boolean; queued: number; active: number; failed: number; lagSeconds: number | null };
        aiToolCalls: number;
        aiToolFailures: number;
    };
    users: { total: number; verified: number; active: number; suspended: number; dau: number; wau: number; mau: number };
    engagement?: {
        transactionsTotal: number;
        transactions24h: number;
        draftsCount: number;
        accountsTotal: number;
        splitGroupsTotal: number;
        automationsTotal: number;
        automationRuns24h: number;
        automationFailures24h: number;
        aiConfiguredUsers: number;
        activeSessions: number;
        activePersonalTokens: number;
        activeWebhooks: number;
    };
    database?: DatabaseSnapshot;
    signups: {
        series: Array<{ date: string; count: number }>;
        registeredByMethod: { email: number; google: number };
    };
    platforms: Array<{ platform: string; devices: number }>;
    storage: { provider?: string; r2Configured?: boolean; totalBytes: number; attachmentCount: number };
    recentActivity: Array<{ id: string; action: string; actorEmail: string; createdAt: string }>;
}

export interface AuditEntry {
    id: string;
    actorId: string | null;
    actorEmail: string;
    action: string;
    targetType: string | null;
    targetId: string | null;
    targetUserId: string | null;
    targetEmail: string | null;
    metadata: Record<string, unknown> | null;
    ip: string | null;
    createdAt: string;
}

export interface AuditPage {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    entries: AuditEntry[];
}

export interface TrafficSummary {
    from: string;
    to: string;
    pendingInMemory?: number;
    totals: { requests: number; errors: number; errorRate: number; p50: number | null; p95: number | null; p99: number | null };
    byMinute: Array<{ bucketStart: string; requests: number; errors: number }>;
    byStatusClass: Array<{ statusClass: string; requests: number }>;
    byRoute: Array<{ route: string; requests: number; errors: number; p95: number | null }>;
}

export interface QueueChannelDetail {
    name: string;
    queued: number;
    active: number;
    failed: number;
    total: number;
    lagSeconds: number | null;
}

export interface R2ProbeSummary {
    configured: boolean;
    bucket: string | null;
    endpointHost: string | null;
    prefix: string | null;
    reachable?: boolean;
    latencyMs?: number | null;
    liveObjectCount?: number | null;
    liveBytes?: number | null;
    sampleTruncated?: boolean;
    checkedAt?: string;
    error?: string | null;
}

export interface ServerHealth {
    status: 'ok' | 'degraded';
    uptimeSeconds: number;
    version: string | null;
    node: string;
    platform: string;
    hostname: string;
    loadAverage: number[];
    memory: { rss: number; heapUsed: number; heapTotal: number };
    database: { ok: boolean; latencyMs: number };
    dbStats?: DatabaseSnapshot | null;
    queues?: { running: boolean; queues: QueueChannelDetail[] };
    storage: {
        provider: string;
        r2?: R2ProbeSummary;
        disk: { availableBytes: number | null; totalBytes: number | null; path: string } | null;
    };
    environment?: {
        nodeEnv: string;
        encryptionKeySet: boolean;
        r2Configured: boolean;
        smtpConfigured: boolean;
        googleOAuthConfigured: boolean;
        adminIpRestricted: boolean;
        workerInline: boolean;
    };
}

export interface AdminSettings {
    signupMode: 'open' | 'first-user' | 'closed';
    signupModeSource: 'panel' | 'env';
    envSignupMode: 'open' | 'first-user' | 'closed';
    allowedSignupModes: Array<'open' | 'first-user' | 'closed'>;
    maintenanceMode: boolean;
    appVersions: Record<'web' | 'android' | 'ios', { min: string; latest: string; notes: string }>;
    retention: { metricsDays: number; auditDays: number };
    retentionLimits: { metricsDays: { min: number; max: number }; auditDays: { min: number; max: number } };
    adminAllowedIps: string[];
}

export interface StorageSummary {
    provider: 'r2' | 'disk' | string;
    totalBytes: number;
    attachmentCount: number;
    byMimeType: Array<{ mimeType: string; bytes: number; count: number }>;
    linking: {
        transactionLinked: number;
        splitLinked: number;
        unlinked: number;
        missingStorageKey: number;
    };
    topUsers: Array<{
        userId: string;
        email: string | null;
        name: string | null;
        status: string | null;
        bytes: number;
        attachments: number;
    }>;
    disk: { availableBytes: number | null; totalBytes: number | null; path: string } | null;
    localDiskFiles: { path: string; files: number; bytes: number; truncated: boolean };
    r2: R2ProbeSummary;
}

export interface DatabaseInsights {
    engine: {
        dbName: string;
        version: string;
        databaseBytes: number | null;
        tableBytes: number;
        indexBytes: number;
        deadTuples: number;
        cacheHitRatio: number | null;
        commits: number;
        rollbacks: number;
        deadlocks: number;
        connections: { active: number; idle: number; waiting: number; max: number | null };
    };
    tables: Array<{
        schema: string;
        table: string;
        liveRows: number;
        deadRows: number;
        tableBytes: number;
        indexBytes: number;
        totalBytes: number;
        lastVacuum: string | null;
        lastAutovacuum: string | null;
        lastAnalyze: string | null;
    }>;
    volumes: {
        transactions: number;
        draftTransactions: number;
        transactions24h: number;
        transactions7d: number;
        accounts: number;
        categories: number;
        budgets: number;
        goals: number;
        splitGroups: number;
        splitExpenses: number;
        automations: number;
        activeAutomations: number;
        automationRuns24h: number;
        automationFailures24h: number;
        recurringRules: number;
        activeRecurringRules: number;
        sessions: number;
        staleSessions: number;
        otpChallenges: number;
        expiredOtpChallenges: number;
        personalAccessTokens: number;
        mcpOAuthClients: number;
        mcpOAuthCodes: number;
        expiredMcpCodes: number;
        notifications: number;
        unreadNotifications: number;
        webhookEndpoints: number;
        aiConfiguredUsers: number;
    };
    topMcpTools: Array<{ tool: string; calls: number }>;
}

export type RetentionScope = 'metrics' | 'audit' | 'sessions' | 'otp' | 'oauth';

const withStepUp = (stepUpToken?: string | null) =>
    stepUpToken ? { headers: { 'X-Admin-Step-Up': stepUpToken } } : {};

export const adminApi = {
    me: async (): Promise<AdminIdentity> => (await api.get('/admin/me')).data,
    stepUp: async (body: { password?: string; otp?: string; challengeId?: string; action: string; targetId?: string }) =>
        (await api.post<{ stepUpToken: string; expiresAt: string }>('/admin/step-up', body)).data,
    requestOtp: async (binding?: { action: string; targetId?: string }) =>
        (await api.post<{ challengeId: string; maskedEmail: string; expiresInSeconds: number }>('/admin/step-up/otp', binding ?? {})).data,
    dashboard: async (days = 30): Promise<DashboardStats> => (await api.get('/admin/dashboard/stats', { params: { days } })).data,
    users: async (params: {
        page?: number;
        pageSize?: number;
        search?: string;
        role?: string;
        status?: string;
        verified?: string;
        authMethod?: string;
        sort?: string;
        order?: string;
    }): Promise<AdminUserPage> => (await api.get('/admin/users', { params })).data,
    user: async (id: string): Promise<AdminUserDetail> => (await api.get(`/admin/users/${id}`)).data,
    suspendUser: async (id: string, reason: string, stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/suspend`, { reason }, withStepUp(stepUpToken))).data,
    reactivateUser: async (id: string, stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/reactivate`, {}, withStepUp(stepUpToken))).data,
    verifyUser: async (id: string, stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/verify`, {}, withStepUp(stepUpToken))).data,
    toggleUserAutomations: async (id: string, paused: boolean, stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/automations`, { paused }, withStepUp(stepUpToken))).data,
    changeRole: async (id: string, role: 'USER' | 'ADMIN', stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/role`, { role }, withStepUp(stepUpToken))).data,
    revokeSessions: async (id: string, stepUpToken: string) =>
        (await api.post(`/admin/users/${id}/revoke-sessions`, {}, withStepUp(stepUpToken))).data,
    deleteUser: async (id: string, stepUpToken: string) => (await api.delete(`/admin/users/${id}`, withStepUp(stepUpToken))).data,
    auditLog: async (params: { page?: number; pageSize?: number; action?: string }): Promise<AuditPage> =>
        (await api.get('/admin/audit-log', { params })).data,
    settings: async (): Promise<AdminSettings> => (await api.get('/admin/settings')).data,
    updateSettings: async (body: unknown, stepUpToken?: string) =>
        (await api.patch('/admin/settings', body, withStepUp(stepUpToken))).data,
    traffic: async (hours: number): Promise<TrafficSummary> => (await api.get('/admin/metrics/traffic', { params: { hours } })).data,
    flushMetrics: async (): Promise<{ ok: boolean; flushed: number }> => (await api.post('/admin/metrics/flush')).data,
    storage: async (refresh = false): Promise<StorageSummary> =>
        (await api.get('/admin/storage', { params: refresh ? { refresh: '1' } : undefined })).data,
    database: async (): Promise<DatabaseInsights> => (await api.get('/admin/database')).data,
    serverHealth: async (): Promise<ServerHealth> => (await api.get('/admin/server/health')).data,
    triggerQueue: async (name: string, stepUpToken: string): Promise<{ ok: boolean; queue: string; jobId: string }> =>
        (await api.post(`/admin/queues/${name}/trigger`, {}, withStepUp(stepUpToken))).data,
    runRetention: async (
        stepUpToken: string,
        scopes?: RetentionScope[]
    ): Promise<{ ok: boolean; metricsRemoved: number; auditRemoved: number; sessionsRemoved: number; otpRemoved: number; oauthRemoved: number }> =>
        (await api.post('/admin/retention/run', scopes ? { scopes } : {}, withStepUp(stepUpToken))).data,
};

export function isStepUpRequired(error: unknown): boolean {
    const axiosError = error as { response?: { status?: number; data?: { code?: string } } };
    return axiosError.response?.status === 403 && axiosError.response?.data?.code === 'STEP_UP_REQUIRED';
}

export interface StepUpBinding {
    action: string;
    targetId?: string;
}

/** The binding a 403 STEP_UP_REQUIRED response asks for, when it names one. */
export function stepUpBindingHint(error: unknown): StepUpBinding | null {
    const data = (
        error as {
            response?: {
                data?: {
                    action?: string;
                    targetId?: string;
                    binding?: { action?: string; targetId?: string };
                    stepUp?: { action?: string; targetId?: string };
                };
            };
        }
    )?.response?.data;
    const hint = data?.stepUp ?? data?.binding ?? data;
    return hint?.action ? { action: hint.action, targetId: hint.targetId } : null;
}

export function errorMessage(error: unknown, fallback: string): string {
    const axiosError = error as { response?: { data?: { error?: string } } };
    return axiosError.response?.data?.error ?? fallback;
}
