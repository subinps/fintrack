// The suite is written against node:test (see package.json "test"). This maps that
// API onto vitest's when the files are run with vitest instead, so both runners work.
const api = globalThis as unknown as Record<string, (...args: any[]) => any>;

export const describe = (...args: any[]) => api.describe(...args);
export const it = (...args: any[]) => api.it(...args);
export const before = (...args: any[]) => api.beforeAll(...args);
export const after = (...args: any[]) => api.afterAll(...args);
export const beforeEach = (...args: any[]) => api.beforeEach(...args);
export const afterEach = (...args: any[]) => api.afterEach(...args);
export const test = it;
