import express from 'express';
import { getAppVersions } from '../lib/admin-settings';

/**
 * Public, unauthenticated, cacheable update metadata.
 *
 * The mobile and web clients read this on launch to decide whether to nag
 * (soft prompt) or block (below the minimum supported version). It carries only
 * version strings and release notes - no user data, no feature flags.
 */
const router = express.Router();

router.get('/versions', async (_req, res) => {
    const versions = await getAppVersions();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
        platforms: versions,
        fetchedAt: new Date().toISOString(),
    });
});

export default router;
