import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { sendMail } from '../lib/mailer';
import { renderAuthEmail, type EmailTone } from '../lib/email';
import { resolveWebOrigin } from '../lib/request-origin';
import { sendPushForNotification } from './push';

function notificationEmailMeta(type: string): { badge: string; tone: EmailTone; securityNote: string; buttonText: string } {
    const normalized = type.trim().toLowerCase();
    if (
        normalized.includes('security') ||
        normalized.includes('token') ||
        normalized.includes('mcp') ||
        normalized.includes('session') ||
        normalized.includes('auth') ||
        normalized.includes('password') ||
        normalized.includes('login')
    ) {
        return {
            badge: 'Security alert',
            tone: 'amber',
            buttonText: 'Review security settings',
            securityNote:
                'If you did not perform this action, revoke unrecognized tokens or sessions in fynd.money Settings and change your password immediately.',
        };
    }
    if (normalized.includes('budget')) {
        return {
            badge: 'Budget alert',
            tone: 'amber',
            buttonText: 'View budgets',
            securityNote: 'You received this alert because email notifications are enabled for this event on fynd.money.',
        };
    }
    if (normalized.includes('recurring')) {
        return {
            badge: 'Recurring',
            tone: 'emerald',
            buttonText: 'Review recurring',
            securityNote: 'You received this alert for an automated or scheduled rule in your fynd.money account.',
        };
    }
    if (normalized.includes('split')) {
        return {
            badge: 'Shared split',
            tone: 'emerald',
            buttonText: 'Open shared splits',
            securityNote: 'You received this alert for activity in a shared group on fynd.money.',
        };
    }
    return {
        badge: 'Account alert',
        tone: 'emerald',
        buttonText: 'Open fynd.money',
        securityNote: 'You received this alert from your fynd.money account.',
    };
}

function notificationActionUrl(href?: string | null): string | undefined {
    if (!href) return undefined;
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('/') && !href.startsWith('//')) {
        return `${resolveWebOrigin().replace(/\/+$/, '')}${href}`;
    }
    return undefined;
}

export interface NotifyInput {
    userId: string;
    type: string;
    title: string;
    body: string;
    href?: string | null;
    /** Send an email as well; reserved for things a user must not miss. */
    email?: boolean;
}

export async function createNotification(input: NotifyInput) {
    const notification = await prisma.notification.create({
        data: {
            userId: input.userId,
            type: input.type,
            title: input.title,
            body: input.body,
            href: input.href ?? null,
        },
    });

    logger.info({ notificationId: notification.id, userId: input.userId, type: input.type }, 'notification created');

    if (input.email) {
        const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { email: true, name: true } });
        if (user?.email) {
            const meta = notificationEmailMeta(input.type);
            const buttonUrl = notificationActionUrl(input.href) ?? `${resolveWebOrigin().replace(/\/+$/, '')}/`;
            const html = renderAuthEmail({
                badge: meta.badge,
                tone: meta.tone,
                preheader: input.body.slice(0, 140),
                title: input.title,
                greeting: user.name ? `Hi ${user.name},` : undefined,
                paragraphs: input.body
                    .split(/\n{2,}/)
                    .map((p) => p.trim())
                    .filter(Boolean),
                buttonText: meta.buttonText,
                buttonUrl,
                securityNote: meta.securityNote,
            });
            await sendMail(user.email, input.title, html);
        }
    }
    void sendPushForNotification({
        userId: input.userId,
        notificationId: notification.id,
        type: input.type,
        title: input.title,
        body: input.body,
        href: input.href ?? null,
    });

    return notification;
}

export async function listNotifications(userId: string, limit = 20) {
    const [items, unread] = await Promise.all([
        prisma.notification.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: limit,
        }),
        prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
}

export async function markRead(userId: string, id?: number) {
    const result = await prisma.notification.updateMany({
        where: { userId, readAt: null, ...(id ? { id } : {}) },
        data: { readAt: new Date() },
    });
    return result.count;
}

/** Remove one notification, or every one when no id is given. */
export async function clearNotifications(userId: string, id?: number) {
    const result = await prisma.notification.deleteMany({
        where: { userId, ...(id ? { id } : {}) },
    });
    return result.count;
}
