import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { handleRequest } from './local/router';

/**
 * Local ("no server") transport. Same shape as the REST API, executed against
 * the on-device store so every screen works offline.
 */
function appendParams(search: string, params: unknown): string {
    if (!params || typeof params !== 'object') return search;
    const usp = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    for (const [key, rawValue] of Object.entries(params as Record<string, unknown>)) {
        if (rawValue === undefined || rawValue === null) continue;
        if (Array.isArray(rawValue)) {
            for (const entry of rawValue) {
                if (entry !== undefined && entry !== null) usp.append(key, String(entry));
            }
        } else {
            usp.set(key, String(rawValue));
        }
    }
    const qs = usp.toString();
    return qs ? `?${qs}` : '';
}

function localPath(url: string, params?: unknown): string {
    let path = url;
    if (/^https?:\/\//i.test(path)) {
        try {
            const parsed = new URL(path);
            path = `${parsed.pathname}${parsed.search}`;
        } catch {
            // Keep the raw value; the router will report it.
        }
    }
    const queryAt = path.indexOf('?');
    const pathname = queryAt >= 0 ? path.slice(0, queryAt) : path;
    const search = appendParams(queryAt >= 0 ? path.slice(queryAt) : '', params);
    const trimmed = pathname.replace(/^\/api(?=\/|$)/, '');
    return `${trimmed || '/'}${search}`;
}

export const mockApi = {
    async handleRequest(config: InternalAxiosRequestConfig): Promise<{ data: unknown; status: number }> {
        const method = (config.method ?? 'get').toLowerCase();
        const url = localPath(String(config.url ?? ''), config.params);
        const headers: Record<string, string> = {};
        const rawHeaders = config.headers as unknown as Record<string, unknown> | undefined;
        if (rawHeaders) {
            for (const [key, value] of Object.entries(rawHeaders)) {
                if (typeof value === 'string') headers[key.toLowerCase()] = value;
            }
        }
        const response = await handleRequest(method, url, config.data, headers);
        if (response.status >= 400) {
            const message = (response.data as { error?: string } | null)?.error ?? `Request failed (${response.status})`;
            const axiosResponse = {
                data: response.data,
                status: response.status,
                statusText: response.status === 404 ? 'Not Found' : 'Error',
                headers: {},
                config,
            } as AxiosResponse;
            throw new AxiosError(message, 'ERR_BAD_REQUEST', config, null, axiosResponse);
        }
        return { data: response.data, status: response.status };
    },
};
