import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { handleRequest } from './local/router';

/**
 * Local ("no server") transport. Same shape as the REST API, executed against
 * the on-device store so every screen works offline.
 */
function localPath(url: string): string {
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
    const search = queryAt >= 0 ? path.slice(queryAt) : '';
    const trimmed = pathname.replace(/^\/api(?=\/|$)/, '');
    return `${trimmed || '/'}${search}`;
}

export const mockApi = {
    async handleRequest(config: InternalAxiosRequestConfig): Promise<{ data: unknown; status: number }> {
        const method = (config.method ?? 'get').toLowerCase();
        const url = localPath(String(config.url ?? ''));
        const response = await handleRequest(method, url, config.data);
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
