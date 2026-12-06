import type { Application } from 'express';

export interface RouteEntry {
    method: string;
    path: string;
}

/** Express 4 keeps a mount path as a regexp; turn it back into `/api/accounts`. */
function mountFromRegexp(regexp: RegExp | undefined): string {
    if (!regexp) return '';
    const source = regexp.source
        .replace(/^\^/, '')
        .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
        .replace(/\(\?=\\\/\|\$\)$/, '')
        .replace(/\\\//g, '/')
        .replace(/\$$/, '');
    return source === '' || source === '/' ? '' : source;
}

function join(prefix: string, path: string): string {
    const clean = path === '/' ? '' : path;
    const full = `${prefix}${clean}`;
    return full === '' ? '/' : full;
}

function walk(stack: any[], prefix: string, out: RouteEntry[]): void {
    for (const layer of stack) {
        if (layer.route) {
            for (const method of Object.keys(layer.route.methods ?? {})) {
                if (method === '_all') continue;
                out.push({ method: method.toUpperCase(), path: join(prefix, layer.route.path) });
            }
            continue;
        }
        if (layer.name === 'router' && layer.handle?.stack) {
            walk(layer.handle.stack, `${prefix}${mountFromRegexp(layer.regexp)}`, out);
        }
    }
}

/**
 * Every method and path the running app actually answers, read off the Express
 * router stack. The API reference compares its table with this, so a route that
 * exists but is undocumented (or the other way round) is visible rather than
 * discovered by a client.
 */
export function collectRoutes(app: Application): RouteEntry[] {
    const out: RouteEntry[] = [];
    const stack = (app as unknown as { _router?: { stack: any[] } })._router?.stack ?? [];
    walk(stack, '', out);

    const seen = new Set<string>();
    return out
        .filter((entry) => {
            const key = `${entry.method} ${entry.path}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .sort((a, b) => (a.path === b.path ? a.method.localeCompare(b.method) : a.path.localeCompare(b.path)));
}
