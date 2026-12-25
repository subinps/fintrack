import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isNoindexRoute, isSpaRoute, looksLikeAssetPath, SPA_ROUTES } from '../src/lib/spa-routes';

describe('SPA route classification (Soft 404 fix)', () => {
    it('recognises every registered React route as a real page', () => {
        for (const route of ['/', '/login', '/terms', '/privacy', '/api-docs', '/finscript', '/guide', '/docs', '/faq', '/auth/google']) {
            assert.equal(isSpaRoute(route), true, route);
        }
        assert.equal(isSpaRoute('/admin'), true);
        assert.equal(isSpaRoute('/admin/users'), true);
        assert.equal(isSpaRoute('/terms/'), true, 'trailing slash normalises');
    });

    it('treats unknown paths as not-a-page so the server can answer a real 404', () => {
        for (const route of ['/nope', '/old-fintrack-page', '/dashboard', '/adminx', '/api-docs/extra']) {
            assert.equal(isSpaRoute(route), false, route);
        }
    });

    it('marks auth and admin routes noindex, public pages indexable', () => {
        for (const route of ['/login', '/reset-password', '/verify-email', '/auth/google', '/admin', '/admin/users']) {
            assert.equal(isNoindexRoute(route), true, route);
        }
        for (const route of ['/', '/api-docs', '/finscript', '/guide', '/docs', '/faq', '/terms', '/privacy', '/delete-account']) {
            assert.equal(isNoindexRoute(route), false, route);
        }
    });

    it('detects asset-like paths so missing files do not get an HTML body', () => {
        assert.equal(looksLikeAssetPath('/assets/index-oldhash.js'), true);
        assert.equal(looksLikeAssetPath('/favicon.ico'), true);
        assert.equal(looksLikeAssetPath('/api-docs'), false);
        assert.equal(looksLikeAssetPath('/'), false);
    });

    it('stays in sync with the <Route> list in frontend/src/App.tsx', () => {
        const appTsx = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.tsx'), 'utf8');
        const registered = [...appTsx.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);
        for (const route of registered) {
            if (route === '*') continue;
            if (route === '/admin/*') {
                assert.equal(isSpaRoute('/admin'), true);
                continue;
            }
            assert.equal(SPA_ROUTES.has(route), true, `App.tsx route ${route} missing from SPA_ROUTES`);
        }
    });
});
