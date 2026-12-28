import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
    getCanonicalRedirect,
    injectPageSeo,
    isNoindexRoute,
    isSpaRoute,
    looksLikeAssetPath,
    PUBLIC_PAGE_SEO,
    SITE_ORIGIN,
    SPA_ROUTES,
} from '../src/lib/spa-routes';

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

    it('matches the exact 6 routes in frontend/public/sitemap.xml', () => {
        const sitemap = fs.readFileSync(path.join(__dirname, '../../frontend/public/sitemap.xml'), 'utf8');
        const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
        const expected = Object.values(PUBLIC_PAGE_SEO).map((p) => `${SITE_ORIGIN}${p.canonicalPath}`);
        assert.deepEqual(locs.sort(), expected.sort());
    });

    it('serves self-referencing canonical, title, description, and og tags for the 6 public routes only', async () => {
        const indexHtml = fs.readFileSync(path.join(__dirname, '../../frontend/index.html'), 'utf8');
        assert.equal(/rel=["']canonical["']/i.test(indexHtml), false, 'base index.html must not hardcode a canonical');
        assert.equal(/property=["']og:url["']/i.test(indexHtml), false, 'base index.html must not hardcode og:url');

        const app = express();
        app.get('*', (req, res) => {
            const redirectTarget = getCanonicalRedirect(req.path);
            if (redirectTarget) {
                const qsIndex = req.originalUrl.indexOf('?');
                const suffix = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
                res.redirect(301, `${redirectTarget}${suffix}`);
                return;
            }
            if (isSpaRoute(req.path)) {
                if (isNoindexRoute(req.path)) res.setHeader('X-Robots-Tag', 'noindex');
                res.type('html').send(injectPageSeo(indexHtml, req.path));
                return;
            }
            res.status(404);
            res.setHeader('X-Robots-Tag', 'noindex');
            if (looksLikeAssetPath(req.path)) {
                res.type('text/plain').send('Not found');
                return;
            }
            res.type('html').send(injectPageSeo(indexHtml, req.path));
        });

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, resolve));
        const port = (server.address() as { port: number }).port;
        const get = (route: string) =>
            new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
                http.get({ hostname: '127.0.0.1', port, path: route }, (res) => {
                    let body = '';
                    res.on('data', (chunk) => (body += chunk));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
                }).on('error', reject);
            });

        try {
            for (const [route, seo] of Object.entries(PUBLIC_PAGE_SEO)) {
                const res = await get(route);
                assert.equal(res.status, 200, route);
                const expectedUrl = `${SITE_ORIGIN}${seo.canonicalPath}`;
                assert.ok(res.body.includes(`<link rel="canonical" href="${expectedUrl}" />`), `canonical for ${route}`);
                assert.ok(res.body.includes(`<title>${seo.title}</title>`), `title for ${route}`);
                assert.ok(res.body.includes(`<meta name="description" content="${seo.description}" />`), `description for ${route}`);
                assert.ok(res.body.includes(`<meta property="og:title" content="${seo.title}" />`), `og:title for ${route}`);
                assert.ok(res.body.includes(`<meta property="og:description" content="${seo.description}" />`), `og:description for ${route}`);
                assert.ok(res.body.includes(`<meta property="og:url" content="${expectedUrl}" />`), `og:url for ${route}`);
                assert.equal(res.headers['x-robots-tag'], undefined, `${route} should be indexable`);
            }

            // Trailing-slash variants redirect 301 to the non-slash canonical URL.
            for (const route of ['/api-docs', '/finscript', '/terms', '/privacy', '/delete-account']) {
                const res = await get(`${route}/`);
                assert.equal(res.status, 301, `${route}/ should 301 redirect`);
                assert.equal(res.headers.location, route, `${route}/ location`);
            }
            const withQuery = await get('/api-docs/?section=auth');
            assert.equal(withQuery.status, 301);
            assert.equal(withQuery.headers.location, '/api-docs?section=auth');

            // Duplicate landing aliases permanently redirect to /.
            for (const route of ['/landing', '/landing/', '/welcome', '/welcome/']) {
                const res = await get(route);
                assert.equal(res.status, 301, `${route} should 301 redirect to /`);
                assert.equal(res.headers.location, '/', `${route} location`);
            }
            const welcomeQuery = await get('/welcome?ref=email');
            assert.equal(welcomeQuery.status, 301);
            assert.equal(welcomeQuery.headers.location, '/?ref=email');

            // Auth and admin routes stay noindex with NO canonical pointing at homepage.
            for (const route of ['/login', '/admin', '/admin/users']) {
                const res = await get(route);
                assert.equal(res.status, 200, route);
                assert.equal(res.headers['x-robots-tag'], 'noindex', route);
                assert.equal(/rel=["']canonical["']/i.test(res.body), false, `${route} must not emit canonical`);
                assert.equal(/property=["']og:url["']/i.test(res.body), false, `${route} must not emit og:url`);
            }

            // Unknown path returns a real 404 with noindex and no canonical.
            const missing = await get('/does-not-exist');
            assert.equal(missing.status, 404);
            assert.equal(missing.headers['x-robots-tag'], 'noindex');
            assert.equal(/rel=["']canonical["']/i.test(missing.body), false);
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });
});
