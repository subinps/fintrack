import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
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
export default defineConfig({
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
                    if (id.includes('recharts') || id.includes('victory')) return 'charts';
                    if (id.includes('@radix-ui')) return 'radix';
                    if (id.includes('@tanstack')) return 'query';
                    if (id.includes('date-fns') || id.includes('/d3-')) return 'dates';
                },
            },
        },
    },
    server: {
        host: true,
        allowedHosts: true,
        proxy,
    },
    preview: {
        host: true,
        allowedHosts: true,
        proxy,
    },
});
