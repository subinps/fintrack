import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkFinScript, isFinScript, runFinScript, type FinScriptEnv } from '../src/services/finscript';

function makeEnv(overrides: Partial<FinScriptEnv> = {}): FinScriptEnv {
    return {
        vars: {},
        secrets: {},
        accounts: [
            { name: 'HDFC Sweep-In', type: 'ASSET', subType: 'BANK', balancePaise: 250_000_00 },
            { name: 'Rent Wallet', type: 'ASSET', subType: 'WALLET', balancePaise: 40_000_00 },
            { name: 'HDFC Card', type: 'LIABILITY', subType: 'CARD', balancePaise: -12_500_00 },
        ],
        budgets: [
            { name: 'Groceries', percentUsed: 92, pace: 'OVER', spentPaise: 920_000, limitPaise: 1_000_000, remainingPaise: 80_000, daysLeft: 6 },
        ],
        transactions: [
            {
                id: 1,
                date: '2026-12-01',
                description: 'BigBasket weekly order',
                lines: [
                    { account: 'HDFC Card', amountPaise: -210_000 },
                    { account: 'Groceries Expense', amountPaise: 210_000 },
                ],
            },
            {
                id: 2,
                date: '2026-11-15',
                description: 'House rent November',
                lines: [
                    { account: 'HDFC Sweep-In', amountPaise: -2_400_000 },
                    { account: 'Rent Expense', amountPaise: 2_400_000 },
                ],
            },
        ],
        event: { type: 'MANUAL' },
        today: '2026-12-03',
        log: () => {},
        post: () => {},
        ...overrides,
    };
}

function runScript(source: string, env: FinScriptEnv = makeEnv()) {
    return runFinScript(source, env);
}

describe('finScript', () => {
    it('flags the directive', () => {
        assert.equal(isFinScript('#finScript\nlog(1)'), true);
        assert.equal(isFinScript('  #finscript\nlog(1)'), true);
        assert.equal(isFinScript('const x = 1'), false);
    });

    it('does arithmetic, comparison and precedence', () => {
        const result = runScript('#finScript\nlet x = 2 + 3 * 4\nassert(x == 14)\nassert((2 + 3) * 4 == 20)\nassert(7 % 3 == 1)');
        assert.equal(result.error, null);
    });

    it('supports text concatenation, interpolation-free building and methods', () => {
        const logs: string[] = [];
        const env = makeEnv({ log: (message) => logs.push(message) });
        const result = runFinScript('#finScript\nlog("Hello " + "world")\nlog("BIG".lower())\nassert("BigBasket".contains("basket"))', env);
        assert.equal(result.error, null);
        assert.deepEqual(logs, ['Hello world', 'big']);
    });

    it('reads dotted fields and array length', () => {
        const result = runScript('#finScript\nlet card = accounts[0]\nassert(card.name == "HDFC Sweep-In")\nassert(accounts.length == 3)\nassert(budgets[0].percentUsed == 92)');
        assert.equal(result.error, null);
    });

    it('loops with for and accumulates', () => {
        const result = runScript([
            '#finScript',
            'let total = 0',
            'for t in transactions({ contains: "rent" })',
            '  total = total + t.lines[0].amountPaise',
            'end',
            'assert(total == -2400000)',
        ].join('\n'));
        assert.equal(result.error, null);
    });

    it('runs if / else if / else', () => {
        const result = runScript([
            '#finScript',
            'let used = budgets[0].percentUsed',
            'if used >= 100',
            '  log("over")',
            'else if used >= 80',
            '  log("watch")',
            'else',
            '  log("fine")',
            'end',
        ].join('\n'));
        assert.equal(result.error, null);
        const logs: string[] = [];
        runFinScript('#finScript\nlet used = 92\nif used >= 100\n  log("over")\nelse if used >= 80\n  log("watch")\nelse\n  log("fine")\nend', makeEnv({ log: (m) => logs.push(m) }));
        assert.deepEqual(logs, ['watch']);
    });

    it('captures balanced posts and rejects unbalanced ones', () => {
        const posts: unknown[] = [];
        const env = makeEnv({ post: (entry) => posts.push(entry) });
        const result = runFinScript(
            [
                '#finScript',
                'post("Sweep", [',
                '  { account: "HDFC Sweep-In", amount: -500000 },',
                '  { account: "Rent Wallet", amount: 500000 },',
                '])',
            ].join('\n'),
            env
        );
        assert.equal(result.error, null);
        assert.equal(result.posts.length, 1);
        assert.equal(result.posts[0].lines[0].account, 'HDFC Sweep-In');

        const bad = runScript('#finScript\npost("Oops", [\n  { account: "A", amount: -100 },\n  { account: "B", amount: 90 },\n])');
        assert.match(bad.error ?? '', /sum to zero/);
    });

    it('exposes balance(), budget(), today() and secrets', () => {
        const result = runScript('#finScript\nassert(balance("hdfc sweep-in") == 25000000)\nassert(budget("groceries").pace == "OVER")\nassert(today() == "2026-12-03")\nassert(secrets.apiKey == "s3cret")', makeEnv({ secrets: { apiKey: 's3cret' } }));
        assert.equal(result.error, null);
    });

    it('formats INR amounts', () => {
        const logs: string[] = [];
        const env = makeEnv({ log: (m) => logs.push(m) });
        runFinScript('#finScript\nlog(formatINR(123456789))\nlog(formatINR(-4200))', env);
        assert.deepEqual(logs, ['₹12,34,567.89', '-₹42.00']);
    });

    it('reports errors with line numbers and keeps earlier logs', () => {
        const logs: string[] = [];
        const env = makeEnv({ log: (m) => logs.push(m) });
        const result = runFinScript('#finScript\nlog("before")\nassert(false, "stop here")', env);
        assert.match(result.error ?? '', /Line 3: stop here/);
        assert.deepEqual(result.logs, ['before']);
    });

    it('rejects unknown names, functions and writes to runtime data', () => {
        assert.match(runScript('#finScript\nlog(mystery)').error ?? '', /Unknown name "mystery"/);
        assert.match(runScript('#finScript\nhttp("nope")').error ?? '', /Unknown function "http"/);
        assert.match(runScript('#finScript\naccounts[0] = 5').error ?? '', /can be assigned/);
    });

    it('enforces the step budget and nesting depth', () => {
        const result = runScript('#finScript\nlet i = 0\nfor t in transactions({})\n  i = i + 1\nend');
        assert.equal(result.error, null); // plain loop is fine

        // deeply nested ifs: the parser must give up instead of blowing the stack
        const deep = ['#finScript', 'let i = 0', ...Array.from({ length: 100 }, () => 'if 1 == 1'), '  i = 1', ...Array.from({ length: 100 }, () => 'end')].join('\n');
        const deepResult = runScript(deep);
        assert.match(deepResult.error ?? '', /nested too deeply|step budget/);
    });

    it('lets scripts write into vars', () => {
        const result = runScript('#finScript\nvars.sweptPaise = 500000\nassert(vars.sweptPaise == 500000)');
        assert.equal(result.error, null);
    });

    it('parses multi-line post() calls and comments', () => {
        const check = checkFinScript([
            '#finScript — automation: weekend sweep',
            '// sweep everything above the buffer',
            'post("Sweep", [',
            '  { account: "HDFC Sweep-In", amount: -100 },  // debit',
            '  { account: "Rent Wallet", amount: 100 },',
            '])',
        ].join('\n'));
        assert.equal(check.ok, true);
    });

    it('checkFinScript reports the first syntax error', () => {
        const check = checkFinScript('#finScript\nlet = 3');
        assert.equal(check.ok, false);
        assert.match(check.error, /Line 2/);
    });

    it('keeps transactions(), len(), round(), number() and text() honest', () => {
        const result = runScript([
            '#finScript',
            'assert(len(transactions({})) == 2)',
            'assert(len(transactions({ since: "2026-12-01" })) == 1)',
            'assert(transactions({ account: "HDFC Card" }).length == 1)',
            'assert(len("abcd") == 4)',
            'assert(round(1.005 * 100) == 100)',
            'assert(number("42") + 1 == 43)',
            'assert(text(42) + "!" == "42!")',
        ].join('\n'));
        assert.equal(result.error, null);
    });

    it('concatenates lists with + and reads missing record fields as null', () => {
        const result = runScript([
            '#finScript',
            'let liquid = []',
            'for a in accounts',
            '  liquid = liquid + [a.name]',
            'end',
            'assert(len(liquid) == 3)',
            'assert(liquid[0] == "HDFC Sweep-In")',
            'let extra = [1, 2] + [3]',
            'assert(len(extra) == 3)',
            'assert(extra[2] == 3)',
            'assert(vars.absent == null)',
            'assert(vars.missing == null)',
        ].join('\n'));
        assert.equal(result.error, null);
    });
});
