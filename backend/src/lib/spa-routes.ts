/**
 * Which GET paths are real fynd.money pages (SEO / Soft 404 fix).
 *
 * The SPA shell used to answer every unmatched GET with HTTP 200, so Google
 * classified dead URLs as Soft 404s and could not trust the real pages'
 * status either. The server now serves the shell with 200 only for routes
 * the React router actually registers; anything else gets a real 404 (the
 * shell still renders the NotFound page for humans).
 *
 * Keep SPA_ROUTES in sync with the <Route> list in frontend/src/App.tsx.
 */

export const SPA_ROUTES: ReadonlySet<string> = new Set([
    '/',
    '/login',
    '/verify-email',
    '/forgot-password',
    '/reset-password',
    '/email-verified',
    '/auth/google',
    '/terms',
    '/privacy',
    '/delete-account',
    '/landing',
    '/welcome',
    '/api-docs',
    '/finscript',
    '/guide',
    '/docs',
    '/faq',
]);

/** Real pages that must never be indexed: auth flows and the admin panel. */
export const NOINDEX_ROUTES: ReadonlySet<string> = new Set([
    '/login',
    '/verify-email',
    '/forgot-password',
    '/reset-password',
    '/email-verified',
    '/auth/google',
]);

function normalize(pathname: string): string {
    if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
    return pathname;
}

export function isSpaRoute(pathname: string): boolean {
    const path = normalize(pathname);
    if (SPA_ROUTES.has(path)) return true;
    // AdminApp is mounted at /admin/* in App.tsx.
    return path === '/admin' || path.startsWith('/admin/');
}

export function isNoindexRoute(pathname: string): boolean {
    const path = normalize(pathname);
    if (NOINDEX_ROUTES.has(path)) return true;
    return path === '/admin' || path.startsWith('/admin/');
}

/** True for paths that look like files (assets, images), not app routes. */
export function looksLikeAssetPath(pathname: string): boolean {
    const lastSegment = pathname.split('/').pop() ?? '';
    return /\.[a-z0-9]+$/i.test(lastSegment);
}
