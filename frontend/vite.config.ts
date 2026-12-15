import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'node:os';
import path from 'path';

// The API and the MCP endpoint are served by the backend on 3005; the dev and the
// production preview servers both forward them, so the browser sees one origin and
// the MCP setup URL a key reports is the host the user actually opened.
const proxy = {
    '^/api/': {
        target: 'http://localhost:3005',
        changeOrigin: true,
        xfwd: true,
    },
    '^/mcp(?:/|$)': {
        target: 'http://localhost:3005',
        changeOrigin: true,
        xfwd: true,
    },
    '^/\\.well-known/': {
        target: 'http://localhost:3005',
        changeOrigin: true,
        xfwd: true,
    },
    '^/(?:register|authorize(?:/confirm)?|token|revoke|oauth/register)$': {
        target: 'http://localhost:3005',
        changeOrigin: true,
        xfwd: true,
    },
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
    // .env files count as well as the shell, so extra hosts can be set once in a local
    // .env file instead of in whatever process starts the dev server.
    const env = { ...loadEnv(mode, __dirname, 'VITE_'), ...process.env };

    // The cloud preview reaches the dev server through <workspace>.vercel.run. A leading
    // dot allows that domain and its subdomains only, never an arbitrary Host, so the
    // SEC-13 rule against a wildcard allowlist still holds.
    // The machine's own host name is added too: a cloud container asks for the dev server
    // by that name, and it is not a name an outside site can point back at this server.
    const allowedHosts = [
        ...(env.VITE_ALLOWED_HOSTS
            ? env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
            : []),
        '.vercel.run',
        os.hostname(),
    ];

    const devHost = env.VITE_DEV_HOST || '127.0.0.1';

    return {
        plugins: [react()],
        resolve: {
            alias: {
                '@': path.resolve(__dirname, './src'),
            },
        },
        build: {
            rollupOptions: {
                output: {
                    manualChunks(id) {
                        if (!id.includes('node_modules')) return;
                        if (id.includes('monaco-editor')) return 'monaco';
                        if (id.includes('pdfjs-dist')) return 'pdfjs';
                        if (id.includes('recharts') || id.includes('victory')) return 'charts';
                        if (id.includes('@radix-ui')) return 'radix';
                        if (id.includes('@tanstack')) return 'query';
                        if (id.includes('date-fns') || id.includes('/d3-')) return 'dates';
                    },
                },
            },
        },
        server: {
            host: devHost,
            ...(allowedHosts ? { allowedHosts } : {}),
            proxy,
        },
        preview: {
            host: devHost,
            ...(allowedHosts ? { allowedHosts } : {}),
            proxy,
        },
    };
});
