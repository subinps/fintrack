/** Per-route document titles and social meta (L25). */

export const SITE_NAME = 'fynd.money';
export const SITE_ORIGIN = 'https://fynd.money';
export const REPO_URL = 'https://github.com/subinps/fintrack';

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'fynd.money - finds where your money went.',
    description:
      'fynd.money finds where your money went: double-entry personal ledger, live net worth, budgets, AI receipt drafting and account balances on your own server.',
  },
  '/landing': {
    title: 'fynd.money - finds where your money went.',
    description:
      'fynd.money finds where your money went: double-entry personal ledger, live net worth, budgets, AI receipt drafting and account balances on your own server.',
  },
  '/welcome': {
    title: 'fynd.money - finds where your money went.',
    description:
      'fynd.money finds where your money went: double-entry personal ledger, live net worth, budgets, AI receipt drafting and account balances on your own server.',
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
};

export function routeMeta(pathname: string): { title: string; description: string } {
  if (pathname.startsWith('/admin')) {
    return { title: 'Admin · fynd.money', description: 'fynd.money administration.' };
  }
  return ROUTE_META[pathname] ?? ROUTE_META['/'];
}

function setMeta(selector: string, attribute: string, value: string): void {
  const node = document.head.querySelector(selector);
  if (node) node.setAttribute(attribute, value);
}

/** Sets document.title plus description/OG/Twitter/canonical for the route. */
export function applyRouteMeta(pathname: string): void {
  if (typeof document === 'undefined') return;
  const { title, description } = routeMeta(pathname);
  document.title = title;
  const canonical = `${SITE_ORIGIN}${pathname === '/' ? '/' : pathname}`;
  setMeta('meta[name="description"]', 'content', description);
  setMeta('meta[property="og:title"]', 'content', title);
  setMeta('meta[property="og:description"]', 'content', description);
  setMeta('meta[property="og:url"]', 'content', canonical);
  setMeta('meta[name="twitter:title"]', 'content', title);
  setMeta('meta[name="twitter:description"]', 'content', description);
  setMeta('link[rel="canonical"]', 'href', canonical);
}

export function setDocumentTitle(title: string): void {
  if (typeof document !== 'undefined') document.title = title;
}
