import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearTokens, getAccessToken, setAccessToken } from '../api';
import {
  clearStoredAiState,
  defaultStoredAiConfig,
  loadStoredAiConfig,
  saveAiThread,
  saveStoredAiConfig,
  saveStoredMemories,
} from '../../hooks/useAiAgent';
import { sanitizeNotificationHref } from '../../components/NotificationBell';

describe('SEC-13 frontend storage, URL sanitization, SW, and Vite config hardening', () => {
  const localMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const prevLocal = (globalThis as { localStorage?: unknown }).localStorage;
  const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage;

  beforeEach(() => {
    localMap.clear();
    sessionMap.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => localMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        localMap.delete(k);
      },
      clear: () => {
        localMap.clear();
      },
    };
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        sessionMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        sessionMap.delete(k);
      },
      clear: () => {
        sessionMap.clear();
      },
    };
    clearTokens();
    clearStoredAiState();
  });

  afterEach(() => {
    clearTokens();
    clearStoredAiState();
    if (prevLocal === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevLocal;
    if (prevSession === undefined) delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    else (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSession;
  });

  it('keeps JWT accessToken out of localStorage while holding it in memory', () => {
    setAccessToken('jwt-in-memory-secret');
    expect(getAccessToken()).toBe('jwt-in-memory-secret');
    expect(localMap.get('accessToken')).toBeUndefined();
    expect(localMap.get('refreshToken')).toBeUndefined();
  });

  it('never writes plaintext BYOK API keys, memories, or chat threads to browser web storage', () => {
    const cfg = defaultStoredAiConfig();
    cfg.entries.openrouter.apiKey = 'sk-or-secret-browser-test';
    saveStoredAiConfig(cfg);
    saveStoredMemories(['HDFC Savings balance info']);
    saveAiThread([{ id: 'm1', role: 'user', content: 'Balance check ₹50,000' }]);

    const dumpedLocal = JSON.stringify(Array.from(localMap.entries()));
    const dumpedSession = JSON.stringify(Array.from(sessionMap.entries()));
    expect(dumpedLocal).not.toContain('sk-or-secret-browser-test');
    expect(dumpedLocal).not.toContain('HDFC Savings');
    expect(dumpedSession).not.toContain('Balance check');
    expect(loadStoredAiConfig().entries.openrouter.apiKey).toBe('');
  });

  it('rejects javascript:/data:/protocol-relative notification hrefs', () => {
    expect(sanitizeNotificationHref('javascript:alert(1)')).toBeNull();
    expect(sanitizeNotificationHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeNotificationHref('//evil.attacker.example/steal')).toBeNull();
    expect(sanitizeNotificationHref('/?tab=shared')).toBe('/?tab=shared');
    expect(sanitizeNotificationHref('https://fynd.money/docs')).toBe('https://fynd.money/docs');
  });

  it('bypasses /register in sw.js and avoids wildcard host exposure in vite.config.ts', () => {
    const sw = fs.readFileSync(path.resolve(__dirname, '../../../public/sw.js'), 'utf8');
    expect(sw).toContain('/register');
    expect(sw).toContain('/login');

    const viteConfig = fs.readFileSync(path.resolve(__dirname, '../../../vite.config.ts'), 'utf8');
    expect(viteConfig).not.toMatch(/allowedHosts:\s*true/);
  });
});
