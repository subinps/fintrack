import { logger } from '../lib/logger';
import { maskEmailAddress } from '../lib/delete-otp';
import { sendMail } from '../lib/mailer';
import { enqueue, isQueueStarted, QUEUES } from '../lib/queue';

/**
 * Hands an email to the pg-boss queue so SMTP latency (or an SMTP outage) never
 * sits inside a sign-up or password-reset request. With no queue running - tests,
 * or a single process started without the worker - it sends inline instead of
 * dropping the message, and still never throws.
 */
export async function queueEmail(to: string, subject: string, html: string): Promise<void> {
    if (isQueueStarted()) {
        const jobId = await enqueue(QUEUES.email, { to, subject, html });
        if (jobId) return;
        logger.warn({ to: maskEmailAddress(to) }, 'email queue unavailable; sending inline');
    }
    await sendMail(to, subject, html);
}
