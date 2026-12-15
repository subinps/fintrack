import api from './api';

/**
 * Client for /api/admin/*. It rides the same axios instance as the rest of the
 * app, so token refresh, 401 handling and the base URL are already correct.
 *
 * Sensitive calls take a step-up token from `confirmIdentity`; the backend
 * refuses them with 403 STEP_UP_REQUIRED otherwise.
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
    user: AdminUserRow & { timezone: string | null };
    counts: {
        accounts: number;
        transactions: number;
        attachments: number;
        attachmentBytes: number;
        sessions: number;
        personalAccessTokens: number;
        aiToolCalls: number;
    };
    sessions: Array<{ id: string; device: string | null; ip: string | null; lastActive: string; createdAt: string }>;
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
        queue: { running: boolean; queued: number; active: number; failed: number; lagSeconds: number | null };
        aiToolCalls: number;
        aiToolFailures: number;
    };
    users: { total: number; verified: number; active: number; suspended: number; dau: number; wau: number; mau: number };
    signups: {
        series: Array<{ date: string; count: number }>;
        registeredByMethod: { email: number; google: number };
    };
    platforms: Array<{ platform: string; devices: number }>;
    storage: { totalBytes: number; attachmentCount: number };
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
    totals: { requests: number; errors: number; errorRate: number; p50: number | null; p95: number | null; p99: number | null };
    byMinute: Array<{ bucketStart: string; requests: number; errors: number }>;
    byStatusClass: Array<{ statusClass: string; requests: number }>;
    byRoute: Array<{ route: string; requests: number; errors: number; p95: number | null }>;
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
    storage: { provider: string; disk: { availableBytes: number | null; totalBytes: number | null; path: string } | null };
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
    provider: string;
    totalBytes: number;
    attachmentCount: number;
    topUsers: Array<{ userId: string; bytes: number; attachments: number }>;
    disk: { availableBytes: number | null; totalBytes: number | null; path: string } | null;
}

const withStepUp = (stepUpToken?: string | null) =>
    stepUpToken ? { headers: { 'X-Admin-Step-Up': stepUpToken } } : {};

export const adminApi = {
    me: async (): Promise<AdminIdentity> => (await api.get('/admin/me')).data,
    stepUp: async (body: { password?: string; otp?: string; challengeId?: string }) =>
        (await api.post<{ stepUpToken: string; expiresAt: string }>('/admin/step-up', body)).data,
    requestOtp: async () =>
        (await api.post<{ challengeId: string; maskedEmail: string; expiresInSeconds: number }>('/admin/step-up/otp')).data,
    dashboard: async (days = 30): Promise<DashboardStats> => (await api.get('/admin/dashboard/stats', { params: { days } })).data,
    users: async (params: { page?: number; pageSize?: number; search?: string; role?: string; status?: string; sort?: string; order?: string }): Promise<AdminUserPage> =>
        (await api.get('/admin/users', { params })).data,
    user: async (id: string): Promise<AdminUserDetail> => (await api.get(`/admin/users/${id}`)).data,
    suspendUser: async (id: string, reason: string) => (await api.post(`/admin/users/${id}/suspend`, { reason })).data,
    reactivateUser: async (id: string) => (await api.post(`/admin/users/${id}/reactivate`)).data,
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
    storage: async (): Promise<StorageSummary> => (await api.get('/admin/storage')).data,
    serverHealth: async (): Promise<ServerHealth> => (await api.get('/admin/server/health')).data,
    runRetention: async (stepUpToken: string) => (await api.post('/admin/retention/run', {}, withStepUp(stepUpToken))).data,
};

export function isStepUpRequired(error: unknown): boolean {
    const axiosError = error as { response?: { status?: number; data?: { code?: string } } };
    return axiosError.response?.status === 403 && axiosError.response?.data?.code === 'STEP_UP_REQUIRED';
}

export function errorMessage(error: unknown, fallback: string): string {
    const axiosError = error as { response?: { data?: { error?: string } } };
    return axiosError.response?.data?.error ?? fallback;
}
