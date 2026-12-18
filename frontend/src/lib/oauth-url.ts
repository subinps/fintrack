/**
 * Guards for URLs the app navigates to or hands to other clients.
 *
 * Server-provided redirect URLs are never trusted blindly (L29): an OAuth
 * start link must be https and land on an allowlisted host before the
 * browser is sent there. The MCP endpoint shown to AI clients must be the
 * https form of the site origin (P2-8), never an http URL the server
 * happened to build from a forwarded-proto header.
 */

export function isAllowedOAuthRedirect(rawUrl: string | null | undefined, allowedHosts: string[]): boolean {
  if (!rawUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return allowedHosts.some((host) => parsed.hostname === host);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * The MCP endpoint to show and copy: the server's path on this site's
 * origin, forced to https everywhere except local development, where the
 * dev server genuinely speaks http.
 */
export function secureMcpEndpoint(
  serverUrl?: string | null,
  origin: string = typeof window !== 'undefined' ? window.location.origin : 'https://fynd.money',
): string {
  let parsed: URL;
  try {
    parsed = new URL(serverUrl || '/mcp', origin);
  } catch {
    parsed = new URL('/mcp', origin);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) parsed.protocol = 'https:';
  return parsed.toString();
}
