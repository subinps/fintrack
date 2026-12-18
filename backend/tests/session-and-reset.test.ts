import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifyDeviceKind, cleanIpDisplay, extractClientIp, parseSessionDeviceName } from '../src/lib/session-device';
import { resetUserFinancialData } from '../src/lib/reset-user-data';

describe('session device & IP helpers', () => {
    it('strips ::ffff: IPv4-mapped IPv6 prefixes and ::1 cleanly', () => {
        assert.equal(cleanIpDisplay('::ffff:10.0.1.20'), '10.0.1.20');
        assert.equal(cleanIpDisplay('::ffff:203.0.113.42'), '203.0.113.42');
        assert.equal(cleanIpDisplay('::1'), '127.0.0.1');
        assert.equal(cleanIpDisplay('203.0.113.42:51234'), '203.0.113.42');
    });

    it('extracts public forwarded IP over ::ffff: proxy IP when available', () => {
        const ipFromProxy = extractClientIp({
            ip: '::ffff:10.0.1.20',
            headers: { 'x-forwarded-for': '49.36.120.11, 10.0.1.20' },
            socket: {} as any,
        });
        assert.equal(ipFromProxy, '49.36.120.11');

        const directLan = extractClientIp({
            ip: '::ffff:10.0.1.20',
            headers: {},
            socket: {} as any,
        });
        assert.equal(directLan, '10.0.1.20');
    });

    it('parses mobile client header, okhttp fallback, and browser user agents without Unknown Device', () => {
        assert.equal(
            parseSessionDeviceName({ headers: { 'x-device-name': 'Pixel 8 · Android 15 (fynd.money App)' } }),
            'Pixel 8 · Android 15 (fynd.money App)',
        );
        assert.equal(
            parseSessionDeviceName({ headers: { 'user-agent': 'okhttp/4.12.0' } }),
            'Android App',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                },
            }),
            'Chrome on Windows',
        );
    });

    it('parses major desktop, mobile, and native UAs accurately without AGPL ua-parser-js', () => {
        const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        assert.equal(pkg.dependencies?.['ua-parser-js'], undefined, 'AGPL ua-parser-js must not be a production dependency');
        assert.equal(pkg.devDependencies?.['@types/ua-parser-js'], undefined, '@types/ua-parser-js should be removed');

        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
                },
            }),
            'Safari on macOS',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
                },
            }),
            'Apple iPhone · Safari on iOS',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
                },
            }),
            'Firefox on Linux',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
                },
            }),
            'Google Pixel 8 · Chrome on Android',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
                },
            }),
            'Edge on Windows',
        );
        assert.equal(
            parseSessionDeviceName({
                headers: {
                    'user-agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Pixel 8 Build/AP1A)',
                },
            }),
            'Google Pixel 8 · Android App',
        );
    });

    it('classifies device kinds accurately for mobile and desktop labels', () => {
        assert.equal(classifyDeviceKind('Pixel 8 · Android 15 (fynd.money App)'), 'mobile');
        assert.equal(classifyDeviceKind('iPhone · iOS 18 (fynd.money App)'), 'mobile');
        assert.equal(classifyDeviceKind('Chrome on Windows'), 'desktop');
    });
});

describe('resetUserFinancialData', () => {
    it('deletes recurring occurrences before transactions and resets categoriesSeeded', async () => {
        const ops: string[] = [];
        const stub = (name: string) => ({
            deleteMany: async () => {
                ops.push(`${name}.deleteMany`);
                return { count: 0 };
            },
            findMany: async () => [],
            updateMany: async () => ({ count: 0 }),
        });

        const fakeDb = {
            attachment: { findMany: async () => [] },
            $transaction: async (fn: (tx: any) => Promise<void>) => {
                const tx = {
                    recurringOccurrence: stub('recurringOccurrence'),
                    recurringRule: stub('recurringRule'),
                    attachment: stub('attachment'),
                    transactionHistory: stub('transactionHistory'),
                    splitCounterAccount: stub('splitCounterAccount'),
                    splitExpense: stub('splitExpense'),
                    splitShare: stub('splitShare'),
                    splitSettlement: stub('splitSettlement'),
                    splitAdjustmentEntry: stub('splitAdjustmentEntry'),
                    splitGroup: stub('splitGroup'),
                    budgetPlan: stub('budgetPlan'),
                    budget: stub('budget'),
                    goal: stub('goal'),
                    importRule: stub('importRule'),
                    savedView: stub('savedView'),
                    automation: stub('automation'),
                    notification: stub('notification'),
                    taxProfile: stub('taxProfile'),
                    transaction: stub('transaction'),
                    account: stub('account'),
                    category: stub('category'),
                    netWorthSnapshot: stub('netWorthSnapshot'),
                    user: {
                        update: async (args: any) => {
                            ops.push(`user.update:${args.data.categoriesSeeded}`);
                            return {};
                        },
                    },
                };
                await fn(tx);
            },
        } as any;

        await resetUserFinancialData('user-123', fakeDb);

        assert.ok(ops.indexOf('recurringOccurrence.deleteMany') < ops.indexOf('transaction.deleteMany'));
        assert.ok(ops.indexOf('transaction.deleteMany') < ops.indexOf('account.deleteMany'));
        assert.ok(ops.includes('splitGroup.deleteMany'));
        assert.ok(ops.includes('budgetPlan.deleteMany'));
        assert.ok(ops.includes('user.update:false'));
    });
});
