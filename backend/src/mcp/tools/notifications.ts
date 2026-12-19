import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { clearNotifications, listNotifications, markRead } from '../../services/notifications';
import { getPushPreferences, getPushStatus, updatePushPreferences } from '../../services/push';
import type { ToolContext } from '../lib';

export function registerNotificationTools({ userId, read, write }: ToolContext) {
    read(
        'list_notifications',
        'List recent in-app notifications (invites, bill reminders, budget alerts, split/automation updates).',
        { limit: z.number().int().min(1).max(100).optional() },
        async (input: any) => listNotifications(userId, input.limit ?? 20)
    );

    read(
        'get_unread_notification_count',
        'Count of unread notifications for the signed-in user.',
        {},
        async () => {
            const unread = await prisma.notification.count({ where: { userId, readAt: null } });
            return { unread };
        }
    );

    read(
        'get_notification_preferences',
        'Current notification and push category preferences.',
        {},
        async () => {
            const [preferences, push] = await Promise.all([getPushPreferences(userId), getPushStatus(userId)]);
            return { preferences, push };
        }
    );

    write(
        'update_notification_preferences',
        'Enable or disable push notifications globally or per category.',
        {
            enabled: z.boolean().optional(),
            splits: z.boolean().optional(),
            recurring: z.boolean().optional(),
            bills_due: z.boolean().optional(),
            budgets: z.boolean().optional(),
            automation: z.boolean().optional(),
        },
        async (input: any) => {
            const updated = await updatePushPreferences(userId, {
                ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
                ...(input.splits !== undefined ? { splits: input.splits } : {}),
                ...(input.recurring !== undefined ? { recurring: input.recurring } : {}),
                ...(input.bills_due !== undefined ? { billsDue: input.bills_due } : {}),
                ...(input.budgets !== undefined ? { budgets: input.budgets } : {}),
                ...(input.automation !== undefined ? { automation: input.automation } : {}),
            });
            return { ...updated, _summary: 'updated notification preferences' };
        }
    );

    write(
        'mark_notification_read',
        'Mark one notification as read.',
        { id: z.number().int().positive() },
        async (input: any) => {
            const updated = await markRead(userId, input.id);
            return { updated, _summary: `marked notification ${input.id} read` };
        }
    );

    write(
        'mark_all_notifications_read',
        'Mark all unread notifications as read.',
        {},
        async () => {
            const updated = await markRead(userId);
            return { updated, _summary: `marked ${updated} notification(s) read` };
        }
    );

    write(
        'delete_notification',
        'Delete a single notification by id.',
        { id: z.number().int().positive() },
        async (input: any) => {
            const deleted = await prisma.notification.deleteMany({ where: { id: input.id, userId } });
            return { deleted: deleted.count, _summary: `deleted notification ${input.id}` };
        }
    );

    write(
        'clear_notifications',
        'Clear all notifications for the signed-in user.',
        {},
        async () => {
            const deleted = await clearNotifications(userId);
            return { deleted, _summary: `cleared ${deleted} notification(s)` };
        }
    );
}
