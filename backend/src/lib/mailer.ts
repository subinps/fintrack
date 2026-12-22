import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { logger } from './logger';
import { maskEmailAddress } from './delete-otp';

// nodemailer v10 exports its types instead of declaring a global namespace.
let transporter: Transporter | null = null;

const getTransporter = (): Transporter | null => {
    if (!process.env.SMTP_HOST) return null;
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT) || 465,
            secure: Number(process.env.SMTP_PORT || 465) === 465,
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
            auth: process.env.SMTP_USER
                ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
                : undefined,
        });
    }
    return transporter;
};

/**
 * Best-effort email. Notification delivery must never fail the job that produced it,
 * so every error is logged and swallowed.
 */
export interface SendMailResult {
    ok: boolean;
    error?: string;
}

function htmlToPlainText(html: string): string {
    return html
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|tr|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&middot;/gi, '·')
        .replace(/&copy;/gi, '©')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export async function sendMailDetailed(to: string, subject: string, html: string): Promise<SendMailResult> {
    const mailer = getTransporter();
    if (!mailer) {
        logger.warn({ to: maskEmailAddress(to) }, 'SMTP is not configured; skipped notification email');
        return {
            ok: false,
            error: 'Email service (SMTP) is not configured on the server.',
        };
    }
    try {
        await mailer.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to,
            subject,
            text: htmlToPlainText(html),
            html,
        });
        return { ok: true };
    } catch (error: any) {
        const message = typeof error?.message === 'string' && error.message.trim()
            ? error.message.trim()
            : 'Failed to send email via SMTP server.';
        logger.error({ err: error, to: maskEmailAddress(to) }, 'failed to send notification email');
        return { ok: false, error: message };
    }
}

export async function sendMail(to: string, subject: string, html: string): Promise<boolean> {
    const result = await sendMailDetailed(to, subject, html);
    return result.ok;
}
