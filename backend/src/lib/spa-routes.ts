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
    '/plan',
]);

/** Real pages that must never be indexed: auth flows and the admin panel. */
export const NOINDEX_ROUTES: ReadonlySet<string> = new Set([
    '/login',
    '/verify-email',
    '/forgot-password',
    '/reset-password',
    '/email-verified',
    '/auth/google',
    '/plan',
]);

export const SITE_ORIGIN = 'https://fynd.money';

export interface PublicPageSeo {
    canonicalPath: string;
    title: string;
    description: string;
}

/**
 * Exact set of the 6 public sitemap routes that receive self-referencing
 * canonical, og:url, title, and description tags in the initial HTML served
 * by the backend. Keep in sync with frontend/public/sitemap.xml.
 */
export const PUBLIC_PAGE_SEO: Readonly<Record<string, PublicPageSeo>> = {
    '/': {
        canonicalPath: '/',
        title: 'fynd.money - finds where your money went.',
        description:
            'fynd.money finds where your money went: double-entry personal ledger, live net worth, budgets, AI receipt drafting and account balances on your own server.',
    },
    '/api-docs': {
        canonicalPath: '/api-docs',
        title: 'API Docs - fynd.money',
        description:
            'REST API, authentication, webhooks, and MCP integration documentation for the fynd.money double-entry personal finance ledger.',
    },
    '/finscript': {
        canonicalPath: '/finscript',
        title: 'FinScript - fynd.money',
        description:
            'Write deterministic money automations in FinScript for fynd.money: triggers, formulas, dry-run testing, and scheduled rules.',
    },
    '/terms': {
        canonicalPath: '/terms',
        title: 'Terms of Service - fynd.money',
        description:
            'Terms of service governing your use of fynd.money, including accounts, data ownership, and self-hosted operation.',
    },
    '/privacy': {
        canonicalPath: '/privacy',
        title: 'Privacy Policy - fynd.money',
        description:
            'How fynd.money collects, stores, protects, and deletes your personal financial data across web and mobile apps.',
    },
    '/delete-account': {
        canonicalPath: '/delete-account',
        title: 'Delete Account - fynd.money',
        description:
            'How to permanently delete your fynd.money account and remove all associated financial data from our servers.',
    },
};

function escapeHtmlAttr(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalize(pathname: string): string {
    if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
    return pathname;
}

export function getPublicPageSeo(pathname: string): PublicPageSeo | null {
    const path = normalize(pathname);
    return PUBLIC_PAGE_SEO[path] ?? null;
}

/**
 * Returns the canonical target path for redirects:
 * - Duplicate landing aliases (/landing, /welcome) 301-redirect to "/".
 * - Trailing-slash variants of the 6 public sitemap routes (e.g. "/api-docs/" -> "/api-docs")
 *   301-redirect to the non-slash URL to keep canonicals consistent.
 */
export function getCanonicalRedirect(pathname: string): string | null {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname;
    if (normalized === '/landing' || normalized === '/welcome') return '/';
    if (pathname.length <= 1 || !pathname.endsWith('/')) return null;
    return PUBLIC_PAGE_SEO[normalized] ? normalized : null;
}

/**
 * Injects per-route canonical, title, description, og:*, and twitter:* tags
 * into the raw SPA HTML shell for the 6 public sitemap routes only.
 * For all other routes (auth, admin, app, 404), removes any canonical / og:url
 * tags so non-public routes never canonicalise to the homepage.
 */
export function injectPageSeo(html: string, pathname: string): string {
    // Strip any existing canonical and og:url tags so nothing leaks across routes.
    let out = html
        .replace(/\s*<link\b[^>]*rel=["']canonical["'][^>]*\/?>/gi, '')
        .replace(/\s*<meta\b[^>]*property=["']og:url["'][^>]*\/?>/gi, '');

    const seo = getPublicPageSeo(pathname);
    if (!seo) return out;

    const canonicalUrl = `${SITE_ORIGIN}${seo.canonicalPath}`;
    const safeTitle = escapeHtmlText(seo.title);
    const safeTitleAttr = escapeHtmlAttr(seo.title);
    const safeDescAttr = escapeHtmlAttr(seo.description);

    out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
    out = out.replace(
        /<meta\b[^>]*name=["']description["'][^>]*\/?>/i,
        `<meta name="description" content="${safeDescAttr}" />\n        <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    );
    out = out.replace(
        /<meta\b[^>]*property=["']og:title["'][^>]*\/?>/i,
        `<meta property="og:title" content="${safeTitleAttr}" />`,
    );
    out = out.replace(
        /<meta\b[^>]*property=["']og:description["'][^>]*\/?>/i,
        `<meta property="og:description" content="${safeDescAttr}" />\n        <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    );
    out = out.replace(
        /<meta\b[^>]*name=["']twitter:title["'][^>]*\/?>/i,
        `<meta name="twitter:title" content="${safeTitleAttr}" />`,
    );
    out = out.replace(
        /<meta\b[^>]*name=["']twitter:description["'][^>]*\/?>/i,
        `<meta name="twitter:description" content="${safeDescAttr}" />`,
    );

    return out;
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
