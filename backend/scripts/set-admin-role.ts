import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Give an account admin access (or take it away) without the panel, for the case
 * where a self-hoster has no admin left.
 *
 *   npx ts-node scripts/set-admin-role.ts owner@example.com ADMIN
 *   npx ts-node scripts/set-admin-role.ts owner@example.com USER
 */
async function main() {
    const [email, roleRaw = 'ADMIN'] = process.argv.slice(2);
    const role = roleRaw.toUpperCase();
    if (!email || !['ADMIN', 'USER'].includes(role)) {
        console.error('Usage: npx ts-node scripts/set-admin-role.ts <email> [ADMIN|USER]');
        process.exitCode = 1;
        return;
    }

    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, email: true, role: true } });
    if (!user) {
        console.error(`No account with the email ${email}`);
        process.exitCode = 1;
        return;
    }
    if (role === 'USER' && user.role === 'ADMIN') {
        const remaining = await prisma.user.count({ where: { role: 'ADMIN', id: { not: user.id } } });
        if (remaining === 0) {
            console.error('Refusing to remove the only admin. Promote another account first.');
            process.exitCode = 1;
            return;
        }
    }

    await prisma.user.update({ where: { id: user.id }, data: { role } });
    await prisma.adminAuditLog.create({
        data: {
            actorId: null,
            actorEmail: 'cli',
            action: 'user.role_change',
            targetType: 'user',
            targetId: user.id,
            targetUserId: user.id,
            targetEmail: user.email,
            metadata: { from: user.role, to: role, via: 'scripts/set-admin-role.ts' },
        },
    });
    console.log(`${user.email}: ${user.role} -> ${role}`);
}

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
