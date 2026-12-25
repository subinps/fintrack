import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Reset a user's password directly on the server when SMTP is not configured.
 * Also marks the account verified and revokes existing sessions.
 *
 * Works in both local dev and the slim production Docker container:
 *   node scripts/reset-password.mjs owner@example.com "new-strong-password"
 */
async function main() {
    const [email, newPassword] = process.argv.slice(2);
    if (!email || !newPassword) {
        console.error('Usage: node scripts/reset-password.mjs <email> <new-password>');
        process.exitCode = 1;
        return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
        console.error('Password must be between 8 and 72 characters.');
        process.exitCode = 1;
        return;
    }

    const user = await prisma.user.findFirst({
        where: { email: { equals: email.trim().toLowerCase(), mode: 'insensitive' } },
        select: { id: true, email: true, tokenVersion: true },
    });
    if (!user) {
        console.error(`No account with the email ${email}`);
        process.exitCode = 1;
        return;
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction(async (tx) => {
        await tx.user.update({
            where: { id: user.id },
            data: {
                password: hashedPassword,
                hasPassword: true,
                isVerified: true,
                verificationToken: null,
                verificationTokenExpiry: null,
                resetToken: null,
                resetTokenExpiry: null,
                tokenVersion: { increment: 1 },
            },
        });
        await tx.session.deleteMany({ where: { userId: user.id } });
        await tx.adminAuditLog.create({
            data: {
                actorId: null,
                actorEmail: 'cli',
                action: 'user.password_reset',
                targetType: 'user',
                targetId: user.id,
                targetUserId: user.id,
                targetEmail: user.email,
                metadata: { via: 'scripts/reset-password.mjs' },
            },
        });
    });

    console.log(`Password updated and existing sessions revoked for ${user.email}`);
}

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
