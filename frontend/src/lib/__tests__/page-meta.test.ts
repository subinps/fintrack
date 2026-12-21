import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_URL, routeMeta, routeRobots } from '../page-meta';

describe('routeMeta (L25)', () => {
  it('gives distinct titles per route', () => {
    expect(routeMeta('/finscript').title).toContain('finScript');
    expect(routeMeta('/api-docs').title).toContain('API');
    expect(routeMeta('/login').title).toContain('Sign in');
    expect(routeMeta('/admin/users').title).toContain('Admin');
    expect(routeMeta('/terms').title).not.toBe(routeMeta('/privacy').title);
  });

  it('points source links at the real repository (L26)', () => {
    expect(REPO_URL).toBe('https://github.com/subinps/fintrack');
  });

  it('gives unknown paths 404 meta instead of the homepage meta (Soft 404 fix)', () => {
    expect(routeMeta('/no-such-page').title).toContain('Page not found');
    expect(routeMeta('/no-such-page').title).not.toBe(routeMeta('/').title);
  });

  it('noindexes auth, admin and unknown routes; public pages stay indexable', () => {
    expect(routeRobots('/login')).toBe('noindex');
    expect(routeRobots('/reset-password')).toBe('noindex');
    expect(routeRobots('/admin/users')).toBe('noindex');
    expect(routeRobots('/no-such-page')).toBe('noindex');
    expect(routeRobots('/')).toBe('index');
    expect(routeRobots('/api-docs')).toBe('index');
    expect(routeRobots('/finscript')).toBe('index');
    expect(routeRobots('/privacy')).toBe('index');
  });
});

describe('routing guards (H14/H15/M51/M56)', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf8');

  it('App registers a catch-all 404 route', () => {
    expect(read('App.tsx')).toContain('path="*"');
    expect(read('pages/NotFoundPage.tsx')).toContain('Page not found');
  });

  it('Dashboard syncs the tab to the URL and drops the inert Tabs wrapper', () => {
    const dashboard = read('pages/Dashboard.tsx');
    expect(dashboard).toContain("next.set('tab', id)");
    expect(dashboard).not.toContain('<Tabs value={activeTab}');
    expect(dashboard).toContain('setDocumentTitle');
  });

  it('editorial shells scroll to hash targets and link the real repo', () => {
    const shell = read('components/editorial/EditorialShell.tsx');
    expect(shell).toContain('useHashScroll()');
    expect(shell).toContain('REPO_URL');
    expect(shell).not.toContain("const REPO = 'https://fynd.money'");
  });
});
