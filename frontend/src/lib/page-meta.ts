/** Per-route document titles and social meta. */

export const SITE_NAME = 'fynd.money';
export const SITE_ORIGIN = 'https://fynd.money';
export const REPO_URL = 'https://github.com/subinps/fintrack';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=money.fynd.app';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'fynd.money - finds where your money went.',
    description:
      'Double-entry personal finance on web & Android: live net worth, rollover envelopes & income budget plans, AI receipt scanning, shared bills, and MCP tools for AI assistants.',
  },
  '/landing': {
    title: 'fynd.money - finds where your money went.',
    description:
      'Double-entry personal finance on web & Android: live net worth, rollover envelopes & income budget plans, AI receipt scanning, shared bills, and MCP tools for AI assistants.',
  },
  '/welcome': {
    title: 'fynd.money - finds where your money went.',
    description:
      'Double-entry personal finance on web & Android: live net worth, rollover envelopes & income budget plans, AI receipt scanning, shared bills, and MCP tools for AI assistants.',
  },
  '/login': {
    title: 'Sign in · fynd.money',
    description: 'Sign in to your fynd.money ledger.',
  },
  '/api-docs': {
    title: 'API reference · fynd.money',
    description: 'The fynd.money REST and MCP API reference: endpoints, paise payloads, error codes and live checks.',
  },
  '/finscript': {
    title: 'finScript manual · fynd.money',
    description: 'The finScript manual: automation language reference, examples and a live sandbox for your ledger.',
  },
  '/guide': {
    title: 'User guide · Fynd.Money',
    description: 'Plain-English guide to every feature of Fynd.Money: accounts, transactions, budgets, goals, recurring bills, splits, imports, reconciliation, investments, debts, tax, reports, FinScript automations, MCP connections, the phone app and self-hosting.',
  },
  '/docs': {
    title: 'User guide · Fynd.Money',
    description: 'Plain-English guide to every feature of Fynd.Money: accounts, transactions, budgets, goals, recurring bills, splits, imports, reconciliation, investments, debts, tax, reports, FinScript automations, MCP connections, the phone app and self-hosting.',
  },
  '/faq': {
    title: 'FAQ & user guide · Fynd.Money',
    description: 'Frequently asked questions and a complete plain-English guide to every feature in Fynd.Money.',
  },
  '/terms': {
    title: 'Terms of service · fynd.money',
    description: 'Terms of service for fynd.money hosted service, mobile app, and PolyForm Noncommercial 1.0.0 source-available software.',
  },
  '/privacy': {
    title: 'Privacy policy · fynd.money',
    description: 'How fynd.money handles personal data, mobile permissions, receipt storage, BYOK AI keys, and account deletion.',
  },
  '/delete-account': {
    title: 'Delete account · fynd.money',
    description: 'Instructions to permanently delete your fynd.money account and associated data in-app, by email, or locally on your device.',
  },
  '/forgot-password': {
    title: 'Reset your password · fynd.money',
    description: 'Request a password reset link for your fynd.money account.',
  },
  '/reset-password': {
    title: 'Set a new password · fynd.money',
    description: 'Set a new password for your fynd.money account.',
  },
  '/verify-email': {
    title: 'Verify your email · fynd.money',
    description: 'Verify the email address on your fynd.money account.',
  },
  '/email-verified': {
    title: 'Email verified · fynd.money',
    description: 'Your fynd.money email address is verified.',
  },
  '/auth/google': {
    title: 'Sign in · fynd.money',
    description: 'Sign in to your fynd.money ledger.',
  },
};

/** Auth flows and admin are real pages but must never be indexed. */
const NOINDEX_ROUTES = new Set([
  '/login',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/email-verified',
  '/auth/google',
]);

export function isKnownRoute(pathname: string): boolean {
  return pathname in ROUTE_META || pathname === '/admin' || pathname.startsWith('/admin/');
}

export function routeRobots(pathname: string): 'index' | 'noindex' {
  if (!isKnownRoute(pathname)) return 'noindex';
  if (NOINDEX_ROUTES.has(pathname)) return 'noindex';
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'noindex';
  return 'index';
}

export function routeMeta(pathname: string): { title: string; description: string } {
  if (pathname.startsWith('/admin')) {
    return { title: 'Admin · fynd.money', description: 'fynd.money administration.' };
  }
  // Unknown paths render the 404 page; their meta must say so instead of
  // borrowing the homepage's (one of the signals behind Soft 404 reports).
  return (
    ROUTE_META[pathname] ?? {
      title: 'Page not found · fynd.money',
      description: 'Nothing lives at this address on fynd.money.',
    }
  );
}

function setMeta(selector: string, attribute: string, value: string): void {
  const node = document.head.querySelector(selector);
  if (node) node.setAttribute(attribute, value);
}

const PUBLIC_CANONICAL_PATHS = new Set([
  '/',
  '/api-docs',
  '/finscript',
  '/terms',
  '/privacy',
  '/delete-account',
]);

/** Sets document.title plus description/OG/Twitter/canonical for the route. */
export function applyRouteMeta(pathname: string): void {
  if (typeof document === 'undefined') return;
  const { title, description } = routeMeta(pathname);
  document.title = title;
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname;
  const canonicalPath = normalized === '/landing' || normalized === '/welcome' ? '/' : normalized;
  const canonical = PUBLIC_CANONICAL_PATHS.has(canonicalPath) ? `${SITE_ORIGIN}${canonicalPath}` : null;
  setMeta('meta[name="description"]', 'content', description);
  setMeta('meta[property="og:title"]', 'content', title);
  setMeta('meta[property="og:description"]', 'content', description);
  setMeta('meta[name="twitter:title"]', 'content', title);
  setMeta('meta[name="twitter:description"]', 'content', description);
  const ogUrl = document.head.querySelector('meta[property="og:url"]');
  const canonicalLink = document.head.querySelector('link[rel="canonical"]');
  if (canonical) {
    if (ogUrl) {
      ogUrl.setAttribute('content', canonical);
    } else {
      const node = document.createElement('meta');
      node.setAttribute('property', 'og:url');
      node.setAttribute('content', canonical);
      document.head.appendChild(node);
    }
    if (canonicalLink) {
      canonicalLink.setAttribute('href', canonical);
    } else {
      const node = document.createElement('link');
      node.setAttribute('rel', 'canonical');
      node.setAttribute('href', canonical);
      document.head.appendChild(node);
    }
  } else {
    ogUrl?.remove();
    canonicalLink?.remove();
  }
  let robots = document.head.querySelector('meta[name="robots"]');
  if (!robots) {
    robots = document.createElement('meta');
    robots.setAttribute('name', 'robots');
    document.head.appendChild(robots);
  }
  robots.setAttribute('content', routeRobots(pathname));
}

export function setDocumentTitle(title: string): void {
  if (typeof document !== 'undefined') document.title = title;
}
