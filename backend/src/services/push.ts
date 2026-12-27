import axios from 'axios';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;

export interface PushPreferences {
    enabled: boolean;
    splits: boolean;
    recurring: boolean;
    billsDue: boolean;
    recurringIncome: boolean;
    recurringTransfer: boolean;
    budgets: boolean;
    automation: boolean;
}

export type PushCategoryKey = keyof Omit<PushPreferences, 'enabled'>;

export const DEFAULT_PUSH_PREFS: PushPreferences = {
    enabled: true,
    splits: true,
    recurring: true,
    billsDue: true,
    recurringIncome: false,
    recurringTransfer: false,
    budgets: true,
    automation: true,
};

export interface PushDispatchPayload {
    userId: string;
    notificationId?: number;
    type: string;
    title: string;
    body: string;
    href?: string | null;
}

interface ExpoPushMessage {
    to: string;
    sound: 'default';
    title: string;
    body: string;
    channelId: string;
    priority?: 'default' | 'normal' | 'high';
    data: {
        notificationId?: number;
        type: string;
        href?: string | null;
        route: string;
    };
}

interface ExpoPushTicket {
    status: 'ok' | 'error';
    id?: string;
    message?: string;
    details?: {
        error?: string;
    };
}

export function normalizePushPreferences(raw: unknown): PushPreferences {
    const record = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    return {
        enabled: typeof record.enabled === 'boolean' ? record.enabled : DEFAULT_PUSH_PREFS.enabled,
        splits: typeof record.splits === 'boolean' ? record.splits : DEFAULT_PUSH_PREFS.splits,
        recurring: typeof record.recurring === 'boolean' ? record.recurring : DEFAULT_PUSH_PREFS.recurring,
        billsDue: typeof record.billsDue === 'boolean' ? record.billsDue : DEFAULT_PUSH_PREFS.billsDue,
        recurringIncome: typeof record.recurringIncome === 'boolean' ? record.recurringIncome : DEFAULT_PUSH_PREFS.recurringIncome,
        recurringTransfer: typeof record.recurringTransfer === 'boolean' ? record.recurringTransfer : DEFAULT_PUSH_PREFS.recurringTransfer,
        budgets: typeof record.budgets === 'boolean' ? record.budgets : DEFAULT_PUSH_PREFS.budgets,
        automation: typeof record.automation === 'boolean' ? record.automation : DEFAULT_PUSH_PREFS.automation,
    };
}

export function preferenceKeyForNotificationType(type: string): PushCategoryKey | null {
    const normalized = type.trim().toLowerCase();
    if (normalized.startsWith('split_')) return 'splits';
    if (normalized === 'recurring_reminder') return 'billsDue';
    if (normalized.startsWith('recurring')) return 'recurring';
    if (normalized === 'budget') return 'budgets';
    if (normalized === 'automation' || normalized === 'job_failed') return 'automation';
    return null;
}

export function channelForNotificationType(type: string): string {
    const category = preferenceKeyForNotificationType(type);
    switch (category) {
        case 'splits':
            return 'splits';
        case 'billsDue':
            return 'bills';
        case 'recurring':
            return 'recurring';
        case 'budgets':
            return 'budgets';
        default:
            return 'general';
    }
}

export function routeForNotification(type: string, href?: string | null): string {
    const normalized = type.trim().toLowerCase();
    const rawHref = (href ?? '').trim();
    const [rawPath = '', rawQuery = ''] = rawHref.split('#')[0].split('?');
    const pathLower = rawPath.toLowerCase();
    const params = new URLSearchParams(rawQuery);
    const txIdRaw = Number(params.get('draft') ?? params.get('tx'));
    const txId = Number.isInteger(txIdRaw) && txIdRaw > 0 ? txIdRaw : null;

    if (normalized === 'parsed_alert' || normalized === 'notification_parsed' || normalized === 'share_draft') {
        return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions?view=drafts';
    }
    if (normalized === 'share_needs_input' || normalized === 'share_error') {
        return '/automation/share-history';
    }
    if (normalized === 'share_needs_ai') return '/automation/engine-cloud';
    if (normalized.startsWith('split_')) return '/splits';
    if (normalized === 'recurring_confirm') {
        return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions?view=drafts';
    }
    if (normalized === 'recurring_posted') {
        return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions';
    }
    if (normalized === 'recurring_failed' || normalized === 'recurring_reminder' || normalized.startsWith('recurring')) {
        return '/recurring';
    }
    if (normalized === 'budget') return '/(tabs)/plan';
    if (normalized === 'automation_failed' || normalized === 'automation_disabled') {
        return '/automation?tab=history&filter=FAILED';
    }
    if (normalized === 'automation' || normalized === 'job_failed') {
        return '/automation';
    }
    if (normalized === 'security') {
        return rawHref.toLowerCase().includes('connect-ai') || rawHref.toLowerCase().includes('mcp')
            ? '/connect-ai'
            : '/settings';
    }
    if (normalized === 'transaction') {
        return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions';
    }
    if (normalized === 'account') return '/(tabs)/accounts';
    if (normalized === 'networth') return '/(tabs)/';
    if (normalized === 'price' || normalized === 'investment') return '/(tabs)/investments';
    if (normalized === 'debt') return '/(tabs)/debts';
    if (normalized === 'goal') return '/(tabs)/plan';

    if (rawHref) {
        const tab = (params.get('tab') ?? '').toLowerCase();
        if (txId && (pathLower.startsWith('/edit-transaction/') || tab === 'transactions')) {
            return `/edit-transaction/${txId}`;
        }
        if (pathLower === '/splits' || tab === 'shared' || pathLower.includes('split')) return '/splits';
        if (pathLower === '/recurring' || tab === 'recurring') return '/recurring';
        if (pathLower === '/settings' || tab === 'profile' || tab === 'settings') return '/settings';
        if (pathLower === '/connect-ai' || tab === 'connect-ai') return '/connect-ai';
        if (pathLower === '/ai-agent' || tab === 'ai-agent') return '/ai-agent';
        if (pathLower === '/automation' || tab === 'automations') return '/automation';
        if (tab === 'transactions') return '/(tabs)/transactions';
        if (tab === 'budgets' || tab === 'goals' || pathLower.includes('plan')) return '/(tabs)/plan';
        if (tab === 'accounts') return '/(tabs)/accounts';
        if (tab === 'investments') return '/(tabs)/investments';
        if (tab === 'debts') return '/(tabs)/debts';
    }

    return '/notifications';
}

export function isExpoPushToken(token: string): boolean {
    const trimmed = token.trim();
    return (
        (trimmed.startsWith('ExponentPushToken[') || trimmed.startsWith('ExpoPushToken[')) &&
        trimmed.endsWith(']') &&
        trimmed.length > 20
    );
}

export async function getPushPreferences(userId: string): Promise<PushPreferences> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { pushPrefs: true },
    });
    return normalizePushPreferences(user?.pushPrefs);
}

export async function updatePushPreferences(
    userId: string,
    patch: Partial<PushPreferences>
): Promise<PushPreferences> {
    const current = await getPushPreferences(userId);
    const next: PushPreferences = {
        ...current,
        ...patch,
    };
    await prisma.user.update({
        where: { id: userId },
        data: { pushPrefs: next as unknown as Prisma.InputJsonValue },
    });
    return next;
}

export class PushTokenOwnershipError extends Error {
    constructor() {
        super('This push token is registered to another account');
        this.name = 'PushTokenOwnershipError';
    }
}

interface RegisterPushTokenDb {
    pushToken: Pick<typeof prisma.pushToken, 'findUnique' | 'upsert'>;
    notification: Pick<typeof prisma.notification, 'create'>;
}

export async function registerPushToken(
    userId: string,
    input: { token: string; platform?: string; deviceName?: string | null },
    db: RegisterPushTokenDb = prisma
) {
    const token = input.token.trim();
    if (!isExpoPushToken(token)) {
        throw new Error('Invalid Expo push token format');
    }

    // Possession of the token string is not ownership proof: a token that is
    // still actively enabled on another account is never silently reassigned.
    // Once the previous account logs out or turns push off (enabled: false),
    // the next account on that same device can safely claim the token.
    const existing = await db.pushToken.findUnique({
        where: { token },
        select: { userId: true, enabled: true },
    });
    if (existing && existing.userId !== userId && existing.enabled) {
        await db.notification
            .create({
                data: {
                    userId: existing.userId,
                    type: 'security',
                    title: 'Push token reassignment blocked',
                    body: 'Another account tried to claim a push token that is still active on this device. Your notifications were not moved. Using multiple phones on your own account works normally.',
                    href: '/settings',
                },
            })
            .catch(() => undefined);
        throw new PushTokenOwnershipError();
    }

    return db.pushToken.upsert({
        where: { token },
        create: {
            userId,
            token,
            platform: (input.platform || 'unknown').slice(0, 32),
            deviceName: input.deviceName?.slice(0, 120) ?? null,
            enabled: true,
            lastError: null,
        },
        update: {
            userId,
            platform: (input.platform || 'unknown').slice(0, 32),
            deviceName: input.deviceName?.slice(0, 120) ?? null,
            enabled: true,
            lastError: null,
        },
        select: {
            id: true,
            platform: true,
            deviceName: true,
            enabled: true,
            updatedAt: true,
        },
    });
}

export async function unregisterPushToken(userId: string, token?: string) {
    if (token?.trim()) {
        await prisma.pushToken.updateMany({
            where: { userId, token: token.trim() },
            data: { enabled: false },
        });
        return;
    }

    await prisma.pushToken.updateMany({
        where: { userId },
        data: { enabled: false },
    });
}

function shouldSendForPrefs(prefs: PushPreferences, type: string): boolean {
    if (!prefs.enabled) return false;
    const key = preferenceKeyForNotificationType(type);
    if (!key) return true;
    return prefs[key];
}

export async function sendExpoPushMessages(
    messages: ExpoPushMessage[],
    httpPost: (url: string, data: unknown, config?: Record<string, unknown>) => Promise<{ data: unknown }> = axios.post,
    persist: boolean = true
): Promise<{ sent: number; failed: number; errors: string[] }> {
    if (messages.length === 0) return { sent: 0, failed: 0, errors: [] };
    if (process.env.NODE_ENV === 'test' && httpPost === axios.post) {
        return { sent: messages.length, failed: 0, errors: [] };
    }

    let sent = 0;
    let failed = 0;
    const errors: string[] = [];
    const now = new Date();
    const invalidTokens: string[] = [];
    const sentTokens: string[] = [];
    const tokenErrors = new Map<string, string>();
    const accessToken = process.env.EXPO_ACCESS_TOKEN?.trim();

    for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
        const chunk = messages.slice(i, i + EXPO_BATCH_SIZE);
        try {
            const headers: Record<string, string> = {
                Accept: 'application/json',
                'Accept-encoding': 'gzip, deflate',
                'Content-Type': 'application/json',
            };
            if (accessToken) {
                headers.Authorization = `Bearer ${accessToken}`;
            }

            const response = await httpPost(EXPO_PUSH_URL, chunk, {
                headers,
                timeout: 10_000,
            });

            const body = response?.data as { data?: ExpoPushTicket[] } | undefined;
            const tickets = Array.isArray(body?.data) ? body.data : [];

            for (let idx = 0; idx < chunk.length; idx++) {
                const ticket = tickets[idx];
                const token = chunk[idx].to;
                if (!ticket || ticket.status === 'ok') {
                    sent += 1;
                    sentTokens.push(token);
                    continue;
                }

                failed += 1;
                const errorCode = ticket.details?.error;
                const reason = [errorCode, ticket.message].filter(Boolean).join(': ') || 'Expo push rejected';
                if (!errors.includes(reason)) errors.push(reason);

                if (errorCode === 'DeviceNotRegistered') {
                    invalidTokens.push(token);
                } else {
                    tokenErrors.set(token, reason.slice(0, 250));
                    logger.warn({ tokenPrefix: token.slice(0, 12), errorCode }, 'Expo push ticket error');
                }
            }
        } catch (err) {
            failed += chunk.length;
            const errMessage = err instanceof Error ? err.message : 'Expo push HTTP request failed';
            if (!errors.includes(errMessage)) errors.push(errMessage);
            for (const msg of chunk) {
                tokenErrors.set(msg.to, errMessage.slice(0, 250));
            }
            logger.error({ err }, 'Expo push HTTP request failed');
        }
    }

    if (persist && sentTokens.length > 0) {
        await prisma.pushToken
            .updateMany({
                where: { token: { in: sentTokens } },
                data: { lastSentAt: now, lastError: null },
            })
            .catch(() => undefined);
    }

    if (persist && invalidTokens.length > 0) {
        await prisma.pushToken
            .updateMany({
                where: { token: { in: invalidTokens } },
                data: { enabled: false, lastError: 'DeviceNotRegistered' },
            })
            .catch(() => undefined);
    }

    if (persist && tokenErrors.size > 0) {
        const grouped = new Map<string, string[]>();
        for (const [token, lastError] of tokenErrors.entries()) {
            const list = grouped.get(lastError) ?? [];
            list.push(token);
            grouped.set(lastError, list);
        }
        await Promise.all(
            Array.from(grouped.entries()).map(([lastError, tokens]) =>
                prisma.pushToken
                    .updateMany({
                        where: { token: { in: tokens } },
                        data: { lastError },
                    })
                    .catch(() => undefined)
            )
        );
    }

    return { sent, failed, errors };
}

export async function sendPushForNotification(payload: PushDispatchPayload): Promise<void> {
    try {
        const [user, tokens] = await Promise.all([
            prisma.user.findUnique({
                where: { id: payload.userId },
                select: { pushPrefs: true },
            }),
            prisma.pushToken.findMany({
                where: { userId: payload.userId, enabled: true },
                select: { token: true },
            }),
        ]);

        if (tokens.length === 0) return;

        const prefs = normalizePushPreferences(user?.pushPrefs);
        if (!shouldSendForPrefs(prefs, payload.type)) return;

        const channelId = channelForNotificationType(payload.type);
        const route = routeForNotification(payload.type, payload.href);
        const messages: ExpoPushMessage[] = tokens
            .map((t) => t.token)
            .filter(isExpoPushToken)
            .map((token) => ({
                to: token,
                sound: 'default',
                title: payload.title,
                body: payload.body,
                channelId,
                priority: channelId === 'splits' || channelId === 'bills' ? 'high' : 'default',
                data: {
                    notificationId: payload.notificationId,
                    type: payload.type,
                    href: payload.href ?? null,
                    route,
                },
            }));

        await sendExpoPushMessages(messages);
    } catch (err) {
        logger.error({ err, userId: payload.userId }, 'sendPushForNotification failed');
    }
}

export async function getPushStatus(userId: string) {
    const tokens = await prisma.pushToken.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        select: {
            id: true,
            platform: true,
            deviceName: true,
            enabled: true,
            lastError: true,
            lastSentAt: true,
            updatedAt: true,
        },
    });

    const activeTokens = tokens.filter((t) => t.enabled);
    const latestError = tokens.find((t) => Boolean(t.lastError))?.lastError ?? null;
    const lastSentAt = tokens
        .map((t) => t.lastSentAt)
        .filter((d): d is Date => d instanceof Date)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    return {
        tokenCount: tokens.length,
        activeTokenCount: activeTokens.length,
        latestError,
        lastSentAt,
        tokens,
    };
}

export async function sendTestPush(
    userId: string
): Promise<{ tokens: number; sent: number; failed: number; errors: string[] }> {
    const tokens = await prisma.pushToken.findMany({
        where: { userId, enabled: true },
        select: { token: true },
    });

    const validTokens = tokens.map((t) => t.token).filter(isExpoPushToken);
    if (validTokens.length === 0) {
        return { tokens: 0, sent: 0, failed: 0, errors: [] };
    }

    const messages: ExpoPushMessage[] = validTokens.map((token) => ({
        to: token,
        sound: 'default',
        title: 'fynd.money Push Active',
        body: 'Push notifications are configured for splits, recurring payments, and bills due.',
        channelId: 'general',
        priority: 'high',
        data: {
            type: 'TEST_PUSH',
            route: '/notifications',
        },
    }));

    const result = await sendExpoPushMessages(messages);
    return {
        tokens: validTokens.length,
        sent: result.sent,
        failed: result.failed,
        errors: result.errors,
    };
}
