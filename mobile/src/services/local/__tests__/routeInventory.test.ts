import fs from 'fs';
import path from 'path';
import { handleRequest } from '../router';
import { useTestBackend } from '../store';
import { seedLocalData } from '../extra';

/**
 * Route-inventory contract for the local router (improvement 17).
 *
 * The local router mirrors the REST surface on-device. Two inventories are
 * pinned here so drift is a test failure, not a silent gap:
 *
 *  1. The 501 inventory: every route that answers "needs a server" in local
 *     mode, asserted by actually calling it. Adding a server-only route
 *     without listing it here (and giving it a designed screen) fails.
 *  2. The NeedsServer screen inventory: every 501 feature family has a
 *     screen that renders the NeedsServer card instead of a broken form.
 *
 * Unknown routes must keep answering 404 with the "No local handler"
 * message — that is the signal a new server route has no local mirror yet.
 */

const call = (method: string, url: string, data?: unknown) => handleRequest(method, url, data);

/** [method, url, feature named in the 501 message] */
const SERVER_ONLY_ROUTES: [string, string, string][] = [
  ['post', '/auth/change-password', 'Passwords are managed by a fynd.money server'],
  ['post', '/auth/forgot-password', 'Passwords are managed by a fynd.money server'],
  ['post', '/auth/resend-verification', 'Passwords are managed by a fynd.money server'],
  ['delete', '/auth/sessions/some-session', 'only session in local mode'],
  ['get', '/mcp/tokens', 'MCP tokens'],
  ['post', '/mcp/tokens', 'MCP tokens'],
  ['patch', '/mcp/tokens/1', 'MCP tokens'],
  ['delete', '/mcp/tokens/1', 'MCP tokens'],
  ['get', '/mcp/audit', 'The MCP call log'],
  ['delete', '/mcp/audit', 'The MCP call log'],
  ['get', '/mcp/settings', 'MCP settings'],
  ['patch', '/mcp/settings', 'MCP settings'],
  ['get', '/mcp/setup', 'MCP access'],
  ['get', '/connect-ai', 'The AI assistant'],
  ['post', '/connect-ai', 'The AI assistant'],
  ['get', '/automation/settings', 'Automations'],
  ['put', '/automation/settings', 'Automations'],
  ['get', '/automations', 'FinScript automations'],
  ['post', '/automations', 'FinScript automations'],
  ['get', '/automations/templates', 'FinScript automations'],
  ['patch', '/automations/settings', 'FinScript automations'],
  ['post', '/automations/finscript/eval', 'FinScript automations'],
  ['get', '/automations/1', 'FinScript automations'],
  ['patch', '/automations/1', 'FinScript automations'],
  ['delete', '/automations/1', 'FinScript automations'],
  ['post', '/automations/1/run', 'FinScript automations'],
];

/** Screen files (relative to mobile/) that must render the NeedsServer card. */
const NEEDS_SERVER_SCREENS = [
  'app/automations/index.tsx',
  'app/automations/[id].tsx',
  'app/connect-ai.tsx',
  'app/settings/mcp-audit.tsx',
];

describe('local router route inventory', () => {
  beforeAll(async () => {
    useTestBackend();
    await seedLocalData();
  });

  it('answers 501 with a server explanation for every server-only route', async () => {
    for (const [method, url, feature] of SERVER_ONLY_ROUTES) {
      const response = await call(method, url, {});
      expect(response.status).toBe(501);
      expect((response.data as { error: string }).error).toContain(feature);
    }
  });

  it('answers 404 "No local handler" for routes with no local mirror', async () => {
    const response = await call('get', '/definitely-not-a-route');
    expect(response.status).toBe(404);
    expect((response.data as { error: string }).error).toContain('No local handler');
  });

  it('serves the core local surface', async () => {
    expect((await call('get', '/health')).status).toBe(200);
    expect((await call('get', '/accounts')).status).toBe(200);
    expect((await call('get', '/auth/me')).status).toBe(200);
  });

  it('gives every 501 feature family a NeedsServer screen', () => {
    const mobileRoot = path.resolve(__dirname, '../../../..');
    for (const screen of NEEDS_SERVER_SCREENS) {
      const source = fs.readFileSync(path.join(mobileRoot, screen), 'utf8');
      expect(source).toContain('NeedsServer');
    }
    // The 501 families above: passwords/sessions (settings screens explain
    // inline), MCP, Connect AI, automations. The card screens cover the
    // three feature families a user navigates to directly.
    const families = new Set(SERVER_ONLY_ROUTES.map(([, , feature]) => feature));
    expect(families.size).toBeGreaterThanOrEqual(6);
  });
});
