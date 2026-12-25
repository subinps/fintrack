import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES } from '../src/lib/error-codes';

/**
 * Docs-vs-code parity (audit: "Docs vs code mismatches" 1 and 3).
 *
 * The public API docs once published five error codes the backend never
 * returns, and `.env.example` silently missed six variables the code reads.
 * These tests make both classes of drift a test failure instead of a
 * documentation bug report:
 *
 *  1. Every string error code returned anywhere in `backend/src` appears in
 *     the canonical registry (`src/lib/error-codes.ts`) with a status the
 *     code actually uses, and every registry entry is returned somewhere.
 *  2. The frontend docs list (`ERROR_CODES` in
 *     `frontend/src/lib/docs/api-reference.ts`) mirrors the registry exactly.
 *  3. Every environment variable read in `backend/src` is documented in
 *     `backend/.env.example`.
 *
 * Extraction is deliberately syntactic (the same approach as the route
 * catalog parity checks): codes are string literals at known emission
 * shapes - `LedgerError(status, 'CODE', …)`, `res.status(n).json({ code })`,
 * `badRequest(res, …, 'CODE')`, rate-limiter messages, `{ statusCode, code }`
 * result objects, and any remaining `code: 'CODE'` literal. MCP's numeric
 * JSON-RPC codes are a different protocol surface and are not matched.
 */

const REPO_ROOT = path.resolve(__dirname, '../..');
const BACKEND_SRC = path.join(REPO_ROOT, 'backend/src');
const REGISTRY_FILE = path.join(BACKEND_SRC, 'lib/error-codes.ts');

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(full);
        return entry.name.endsWith('.ts') ? [full] : [];
    });
}

/** code -> set of HTTP statuses it is returned with (empty = status not statically known). */
function extractReturnedCodes(): Map<string, Set<number>> {
    const found = new Map<string, Set<number>>();
    const record = (code: string, status?: number) => {
        const statuses = found.get(code) ?? new Set<number>();
        if (status !== undefined) statuses.add(status);
        found.set(code, statuses);
    };

    for (const file of sourceFiles(BACKEND_SRC)) {
        if (file === REGISTRY_FILE) continue;
        const text = fs.readFileSync(file, 'utf8');

        for (const match of text.matchAll(/(?:LedgerError|DeleteOtpError)\(\s*(\d+)\s*,\s*'([A-Z_]+)'/g)) {
            record(match[2], Number(match[1]));
        }
        // `new LedgerError(status, 'CODE', …)` rethrows with a preserved status.
        for (const match of text.matchAll(/LedgerError\(\s*status\s*,\s*'([A-Z_]+)'/g)) {
            record(match[1]);
        }
        for (const match of text.matchAll(/\berror\(res,\s*(\d+),[^;]*?,\s*'([A-Z_]+)'\)/g)) {
            record(match[2], Number(match[1]));
        }
        for (const match of text.matchAll(/badRequest\(res,\s*(?:'[^']*'|"[^"]*"|`[^`]*`|[^,]+?),\s*'([A-Z_]+)'/g)) {
            record(match[1], 400);
        }
        for (const match of text.matchAll(/message:\s*\{\s*error:[^}]*?code:\s*'([A-Z_]+)'/g)) {
            record(match[1], 429);
        }
        // `res.status(n).json({ …, code: 'CODE' })`: window to the next res.status call.
        const statusCalls = [...text.matchAll(/res\.status\((\d+)\)/g)];
        statusCalls.forEach((call, index) => {
            const start = call.index ?? 0;
            const end = Math.min(statusCalls[index + 1]?.index ?? text.length, start + 500);
            const window = text.slice(start, end);
            const code = /code:\s*'([A-Z_]+)'/.exec(window);
            if (code) record(code[1], Number(call[1]));
        });
        // `{ statusCode: n, …, code: 'CODE' }` result objects (auth verification flow).
        for (const match of text.matchAll(/statusCode:\s*(\d+)([\s\S]{0,120}?)code:\s*'([A-Z_]+)'/g)) {
            if (!match[2].includes('}')) record(match[3], Number(match[1]));
        }
        // Any other `code: 'CODE'` literal must still be a documented code.
        for (const match of text.matchAll(/code:\s*'([A-Z_]+)'/g)) {
            record(match[1]);
        }
    }
    return found;
}

function extractFrontendDocsCodes(): { code: string; status: number }[] {
    const text = fs.readFileSync(path.join(REPO_ROOT, 'frontend/src/lib/docs/api-reference.ts'), 'utf8');
    const block = /export const ERROR_CODES[\s\S]*?\n\];/.exec(text);
    assert.ok(block, 'frontend ERROR_CODES list exists');
    return [...block[0].matchAll(/\{\s*code:\s*'([A-Z_]+)',\s*status:\s*(\d+),/g)].map((match) => ({
        code: match[1],
        status: Number(match[2]),
    }));
}

describe('error-code parity (docs mismatch 1)', () => {
    const returned = extractReturnedCodes();
    const registry = new Map(ERROR_CODES.map((entry) => [entry.code, entry.status]));

    it('documents every code the backend returns, with a status it uses', () => {
        const missing: string[] = [];
        const wrongStatus: string[] = [];
        for (const [code, statuses] of returned) {
            const documented = registry.get(code);
            if (documented === undefined) {
                missing.push(code);
            } else if (statuses.size > 0 && !statuses.has(documented)) {
                wrongStatus.push(`${code}: documented ${documented}, returned with ${[...statuses].join('/')}`);
            }
        }
        assert.deepEqual(missing.sort(), [], 'codes returned by backend/src but missing from src/lib/error-codes.ts');
        assert.deepEqual(wrongStatus.sort(), [], 'documented status is not a status the code is returned with');
    });

    it('registers no code that nothing returns', () => {
        const phantom = ERROR_CODES.map((entry) => entry.code).filter((code) => !returned.has(code));
        assert.deepEqual(phantom.sort(), [], 'registry entries no code path returns');
    });

    it('keeps the public API docs list identical to the registry', () => {
        const docs = extractFrontendDocsCodes();
        assert.deepEqual(
            docs.map((entry) => `${entry.code} ${entry.status}`).sort(),
            ERROR_CODES.map((entry) => `${entry.code} ${entry.status}`).sort(),
            'frontend ERROR_CODES must mirror backend/src/lib/error-codes.ts',
        );
    });
});

describe('env-var parity (docs mismatch 3)', () => {
    it('documents every variable backend/src reads in backend/.env.example', () => {
        const used = new Set<string>();
        for (const file of sourceFiles(BACKEND_SRC)) {
            const text = fs.readFileSync(file, 'utf8');
            for (const match of text.matchAll(/process\.env\.([A-Z_][A-Z0-9_]*)/g)) used.add(match[1]);
            // Indirect reads through the int-env helpers (`envPositiveInt('X', …)`,
            // retention `days('X', …)`) and the key arrays in lib/env.ts.
            for (const match of text.matchAll(/(?:envPositiveInt|days)\(\s*'([A-Z_][A-Z0-9_]*)'/g)) used.add(match[1]);
            for (const match of text.matchAll(/\[\s*'([A-Z_][A-Z0-9_]*)'(?:\s*,\s*'([A-Z_][A-Z0-9_]*)')+\s*\]\.filter\(\(key\) => !process\.env\[key\]\)/g)) {
                used.add(match[1]);
                if (match[2]) used.add(match[2]);
            }
            for (const match of text.matchAll(/for \(const key of \[([^\]]+)\]\) \{\s*\n?\s*if \(!process\.env\[key\]\)/g)) {
                for (const name of match[1].matchAll(/'([A-Z_][A-Z0-9_]*)'/g)) used.add(name[1]);
            }
        }

        const example = fs.readFileSync(path.join(REPO_ROOT, 'backend/.env.example'), 'utf8');
        const documented = new Set([...example.matchAll(/^([A-Z_][A-Z0-9_]*)=/gm)].map((match) => match[1]));

        const undocumented = [...used].filter((name) => !documented.has(name)).sort();
        assert.deepEqual(undocumented, [], 'variables read in backend/src but absent from backend/.env.example');
    });
});
