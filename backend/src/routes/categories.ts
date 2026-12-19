import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { CATEGORY_TYPES } from '../lib/default-categories';
import { canonicalSubType, defaultCategoryRows, isSystemCategory, slug, systemFeature } from '../lib/categories';

const router = createAsyncRouter();

const isKnownType = (type: string) => CATEGORY_TYPES.includes(type);

/** Seed the default categories once per user; later renames/deletes are respected. */
async function seedDefaultsOnce(userId: string) {
    // Claim + insert in one transaction: a crash between them must not leave
    // the user marked seeded with no categories.
    await prisma.$transaction(async (tx) => {
        const claimed = await tx.user.updateMany({
            where: { id: userId, categoriesSeeded: false },
            data: { categoriesSeeded: true },
        });
        if (claimed.count === 0) return;
        const rows = defaultCategoryRows().map((row) => ({ ...row, userId }));
        await tx.category.createMany({ data: rows, skipDuplicates: true });
    });
}

const locked = (type: string, key: string) => isSystemCategory(type, key);
const lockMessage = (type: string, key: string) => {
    const plural = type === 'ASSET' || type === 'LIABILITY';
    return `${plural ? 'These categories power' : 'This category powers'} ${systemFeature(type, key)}. ${
        'Rename or remove it there instead.'
    }`;
};

// Get all categories (defaults included)
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        await seedDefaultsOnce(req.user!.id);
        const categories = await prisma.category.findMany({
            where: { userId: req.user?.id },
            orderBy: [{ type: 'asc' }, { name: 'asc' }],
        });
        res.json(categories);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Create category
router.post('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { name, type } = req.body;

        if (!name || !type) {
            return res.status(400).json({ error: 'Name and Type are required' });
        }
        if (!isKnownType(type)) {
            return res.status(400).json({ error: `Type must be one of ${CATEGORY_TYPES.join(', ')}` });
        }

        const label = String(name).trim();
        const key = canonicalSubType(type, label);
        if (!key) {
            return res.status(400).json({ error: 'Name is required' });
        }

        const category = await prisma.category.create({
            data: {
                name: label,
                key,
                type,
                isSystem: locked(type, key),
                userId: req.user!.id,
            },
        });
        res.json(category);
    } catch (error: any) {
        if (error?.code === 'P2002') {
            return res.status(409).json({ error: 'That category already exists', code: 'DUPLICATE_CATEGORY' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Edit category: rename and/or change type. Accounts using the old name follow the rename.
router.patch('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parsePositiveIntId(req.params.id);
        if (id === null) return res.status(400).json({ error: 'Invalid category id' });
        const { name, type } = req.body;
        const userId = req.user!.id;

        const existing = await prisma.category.findFirst({ where: { id, userId } });
        if (!existing) {
            return res.status(404).json({ error: 'Category not found' });
        }

        const nextName = name === undefined ? existing.name : String(name).trim();
        const nextType = type === undefined ? existing.type : String(type);
        if (!nextName) {
            return res.status(400).json({ error: 'Name is required' });
        }
        if (!isKnownType(nextType)) {
            return res.status(400).json({ error: `Type must be one of ${CATEGORY_TYPES.join(', ')}` });
        }

        if (existing.isSystem || locked(existing.type, existing.key)) {
            const renaming = nextName !== existing.name;
            const retyping = nextType !== existing.type;
            if (renaming || retyping) {
                return res.status(409).json({ error: lockMessage(existing.type, existing.key), code: 'CATEGORY_LOCKED' });
            }
        }

        // Retyping a category that accounts already use changes how those
        // accounts classify (feature mapping, reports); require explicit
        // confirmation naming the impact.
        if (nextType !== existing.type && req.body?.confirmTypeChange !== true) {
            const accountCount = await prisma.account.count({
                where: { userId, type: existing.type, subType: existing.key, deletedAt: null },
            });
            if (accountCount > 0) {
                return res.status(409).json({
                    error: `${accountCount} account(s) use this category. Changing its type reclassifies them; re-send with confirmTypeChange true to proceed.`,
                    code: 'CATEGORY_TYPE_CHANGE_CONFIRMATION_REQUIRED',
                    details: { accountCount, confirmField: 'confirmTypeChange' },
                });
            }
        }

        const nextKey = canonicalSubType(nextType, nextName) ?? slug(nextName);

        const updated = await prisma.$transaction(async (tx) => {
            const category = await tx.category.update({
                where: { id },
                data: { name: nextName, key: nextKey, type: nextType, isSystem: locked(nextType, nextKey) },
            });

            // Keep accounts (and the pickers built from them) in step with the rename.
            const previous = [...new Set([existing.key, existing.name, slug(existing.name)])];
            if (nextName !== existing.name || nextKey !== existing.key) {
                await tx.account.updateMany({
                    where: { userId, type: existing.type, subType: { in: previous } },
                    data: { subType: nextKey, ...(nextType !== existing.type ? { type: nextType } : {}) },
                });
            } else if (nextType !== existing.type) {
                await tx.account.updateMany({
                    where: { userId, type: existing.type, subType: { in: previous } },
                    data: { type: nextType },
                });
            }

            return category;
        });

        res.json(updated);
    } catch (error: any) {
        if (error?.code === 'P2002') {
            return res.status(409).json({ error: 'A category with that name already exists for this type', code: 'DUPLICATE_CATEGORY' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete category
router.delete('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { id } = req.params;
        const category = await prisma.category.findFirst({ where: { id: parseInt(id), userId: req.user!.id } });
        if (!category) {
            return res.status(404).json({ error: 'Category not found' });
        }
        if (category.isSystem || locked(category.type, category.key)) {
            return res.status(409).json({ error: lockMessage(category.type, category.key), code: 'CATEGORY_LOCKED' });
        }
        await prisma.category.delete({ where: { id: category.id } });
        res.json({ message: 'Category deleted' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

export default router;
