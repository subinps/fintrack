export default {
    test: {
        globals: true,
        include: ['tests/**/*.test.ts'],
        alias: {
            'node:test': new URL('./tests/node-test-shim.ts', import.meta.url).pathname,
        },
        fileParallelism: false,
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
};
