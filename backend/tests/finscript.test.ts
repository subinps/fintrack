import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkFinScript, isFinScript, runFinScript, runFinScriptInWorker, type FinScriptEnv } from '../src/services/finscript';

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

    it('reads the account name from an account record in a post line', () => {
        const posts: unknown[] = [];
        const env = makeEnv({ post: (entry) => posts.push(entry) });
        const result = runFinScript(
            [
                '#finScript',
                'let bank = accounts[0]',
                'post("Sweep", [',
                '  { account: bank, amount: -500000 },',
                '  { account: "Rent Wallet", amount: 500000 },',
                '])',
            ].join('\n'),
            env
        );
        assert.equal(result.error, null);
        assert.equal((posts[0] as { lines: { account: string }[] }).lines[0].account, 'HDFC Sweep-In');

        const missing = runScript('#finScript\npost("X", [\n  { account: { }, amount: -1 },\n  { account: "B", amount: 1 },\n])');
        assert.match(missing.error ?? '', /needs an account name/);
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
            '#finScript - automation: weekend sweep',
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

describe('finScript: control flow', () => {
    it('runs while loops with break and continue', () => {
        const result = runScript([
            '#finScript',
            'let total = 0',
            'let i = 0',
            'while i < 10',
            '  i = i + 1',
            '  if i == 3',
            '    continue',
            '  end',
            '  if i == 6',
            '    break',
            '  end',
            '  total = total + i',
            'end',
            'log(text(total))',
        ].join('\n'));
        assert.equal(result.error, null);
        assert.deepEqual(result.logs, ['12']);
    });

    it('defines functions, returns values and may be called before their line', () => {
        const result = runScript([
            '#finScript',
            'log(text(share(2500, 10000)))',
            'fn share(part, total)',
            '  if total == 0',
            '    return 0',
            '  end',
            '  return round(part / total * 100, 1)',
            'end',
            'log(text(share(0, 0)))',
        ].join('\n'));
        assert.equal(result.error, null);
        assert.deepEqual(result.logs, ['25', '0']);
    });

    it('stops runaway recursion with a readable error', () => {
        const result = runScript([
            '#finScript',
            'fn loop(n)',
            '  return loop(n + 1)',
            'end',
            'loop(0)',
        ].join('\n'));
        assert.match(result.error ?? '', /Too many nested calls/);
    });

    it('rejects break outside a loop', () => {
        const result = runScript('#finScript\nbreak');
        assert.match(result.error ?? '', /only works inside a loop/);
    });
});

describe('finScript: text and helpers', () => {
    it('interpolates expressions inside strings', () => {
        const result = runScript([
            '#finScript',
            'let amount = 250000',
            'log("Rent is {formatINR(amount)} today {today()}")',
            'log("Literal brace: \\{not code}")',
        ].join('\n'));
        assert.equal(result.error, null);
        assert.equal(result.logs[0], 'Rent is ₹2,500.00 today 2026-12-03');
        assert.equal(result.logs[1], 'Literal brace: {not code}');
    });

    it('handles money, lists, records and dates', () => {
        const result = runScript([
            '#finScript',
            'assert(paise(450) == 45000)',
            'assert(rupees(45000) == 450)',
            'assert(percent(2500, 10000) == 25)',
            'let rows = [{ name: "Food", amount: 300 }, { name: "Rent", amount: 1200 }]',
            'assert(sumBy(rows, "amount") == 1500)',
            'assert(first(sortBy(rows, "amount")).name == "Food")',
            'assert(len(where(rows, "name", "Rent")) == 1)',
            'assert(join(map(rows, "name"), "/") == "Food/Rent")',
            'assert(daysBetween("2026-01-01", "2026-01-31") == 30)',
            'assert(endOfMonth("2026-02-10") == "2026-02-28")',
            'assert(monthName(3) == "March")',
            'assert(dayName("2026-12-03") == "Thursday")',
        ].join('\n'));
        assert.equal(result.error, null);
    });
});

describe('finScript: actions and whole-app data', () => {
    it('spend, earn and transfer build balanced entries', () => {
        const posts: { description: string; lines: { account: string; amountPaise: bigint }[] }[] = [];
        const result = runScript(
            [
                '#finScript',
                'spend("HDFC Card", "Groceries Expense", paise(450), "Lunch")',
                'earn("HDFC Sweep-In", "Salary", paise(80000))',
                'transfer("HDFC Sweep-In", "Rent Wallet", paise(500))',
            ].join('\n'),
            makeEnv({ post: (entry) => posts.push(entry) })
        );
        assert.equal(result.error, null);
        assert.equal(posts.length, 3);
        assert.deepEqual(posts[0].lines.map((line) => line.account), ['Groceries Expense', 'HDFC Card']);
        assert.equal(posts[1].lines[0].amountPaise, 8000000n);
        assert.equal(posts[2].lines[0].account, 'Rent Wallet');
        assert.equal(posts[2].lines[1].amountPaise, -50000n);
        for (const entry of posts) {
            assert.equal(entry.lines.reduce((sum, line) => sum + line.amountPaise, 0n), 0n);
        }
    });

    it('reads goals, loans, cards, investments and net worth', () => {
        const result = runScript(
            [
                '#finScript',
                'assert(len(goals) == 1)',
                'assert(goal("Goa trip").remainingPaise == 2000000)',
                'assert(loan("Car loan").daysToDue == 4)',
                'assert(cards[0].utilisationPercent == 42)',
                'assert(investment("Index Fund").gainPaise == 500000)',
                'assert(netWorth().netWorthPaise == 1200000)',
                'assert(recurring[0].frequency == "MONTHLY")',
            ].join('\n'),
            makeEnv({
                goals: [
                    {
                        name: 'Goa trip',
                        targetPaise: 5000000,
                        savedPaise: 3000000,
                        remainingPaise: 2000000,
                        percentComplete: 60,
                        status: 'ACTIVE',
                        targetDate: '2027-01-01',
                        monthsLeft: 13,
                        requiredMonthlyPaise: 153846,
                        account: 'Rent Wallet',
                    },
                ],
                loans: [
                    {
                        name: 'Car loan',
                        principalPaise: 6000000,
                        outstandingPaise: 2500000,
                        interestRate: 9.2,
                        emiPaise: 350000,
                        monthsRemaining: 8,
                        nextDue: '2026-12-07',
                        daysToDue: 4,
                        progressPercent: 58,
                    },
                ],
                cards: [
                    {
                        name: 'HDFC Card',
                        outstandingPaise: 1250000,
                        creditLimitPaise: 3000000,
                        availablePaise: 1750000,
                        utilisationPercent: 42,
                        minimumDuePaise: 62500,
                        nextDue: '2026-12-18',
                        daysToDue: 15,
                    },
                ],
                investments: [
                    {
                        name: 'Index Fund',
                        symbol: 'NIFTY',
                        units: 10,
                        investedPaise: 1000000,
                        valuePaise: 1500000,
                        gainPaise: 500000,
                        gainPercent: 50,
                        weightPercent: 100,
                    },
                ],
                recurring: [
                    { name: 'Rent', amountPaise: -2400000, frequency: 'MONTHLY', nextDate: '2027-01-01', account: 'HDFC Sweep-In', active: true },
                ],
                netWorth: { assetsPaise: 6000000, liabilitiesPaise: 4800000, netWorthPaise: 1200000 },
            })
        );
        assert.equal(result.error, null);
    });

    it('contributes to a goal through its linked account', () => {
        const posts: { lines: { account: string; amountPaise: bigint }[] }[] = [];
        const result = runScript(
            '#finScript\ngoalContribute("Goa trip", paise(1000), "HDFC Sweep-In")',
            makeEnv({
                post: (entry) => posts.push(entry),
                goals: [
                    {
                        name: 'Goa trip',
                        targetPaise: 5000000,
                        savedPaise: 3000000,
                        remainingPaise: 2000000,
                        percentComplete: 60,
                        status: 'ACTIVE',
                        targetDate: null,
                        monthsLeft: null,
                        requiredMonthlyPaise: null,
                        account: 'Rent Wallet',
                    },
                ],
            })
        );
        assert.equal(result.error, null);
        assert.deepEqual(posts[0].lines.map((line) => line.account), ['Rent Wallet', 'HDFC Sweep-In']);
    });

    it('summarises spending and notifies through the host', () => {
        const sent: { title: string; message: string }[] = [];
        const result = runScript(
            [
                '#finScript',
                'let rows = spending(30)',
                'assert(len(rows) == 2)',
                'assert(rows[0].name == "Rent Expense")',
                'notify("Digest", "Biggest: " + rows[0].name)',
            ].join('\n'),
            makeEnv({
                notify: (entry) => sent.push(entry),
                accounts: [
                    { name: 'HDFC Sweep-In', type: 'ASSET', subType: 'BANK', balancePaise: 250_000_00 },
                    { name: 'Groceries Expense', type: 'EXPENSE', subType: 'FOOD', balancePaise: 210_000 },
                    { name: 'Rent Expense', type: 'EXPENSE', subType: 'HOUSING', balancePaise: 2_400_000 },
                ],
            })
        );
        assert.equal(result.error, null);
        assert.equal(result.notifications.length, 1);
        assert.equal(sent[0].title, 'Digest');
    });

    it('projects the balance from recurring rules', () => {
        const result = runScript(
            [
                '#finScript',
                'let days = forecast(60)',
                'assert(len(days) == 2)',
                'assert(days[0].balancePaise == 29000000 - 2400000)',
            ].join('\n'),
            makeEnv({
                recurring: [
                    { name: 'Rent', amountPaise: -2400000, frequency: 'MONTHLY', nextDate: '2026-12-03', account: 'HDFC Sweep-In', active: true },
                    { name: 'Paused', amountPaise: -100, frequency: 'MONTHLY', nextDate: '2026-12-05', account: 'HDFC Sweep-In', active: false },
                ],
            })
        );
        assert.equal(result.error, null);
    });

    it('accumulates with let inside a loop instead of shadowing the outer variable', () => {
        const logs: string[] = [];
        const result = runFinScript(
            [
                '#finScript',
                'let total = 0',
                'for n in [1, 2, 3]',
                '  let total = total + n',
                'end',
                'log(text(total))',
            ].join('\n'),
            makeEnv({ log: (message) => logs.push(message) })
        );
        assert.equal(result.error, null);
        assert.deepEqual(logs, ['6']);
    });

    it('still rejects redeclaring a name in the same block', () => {
        const result = runScript('#finScript\nlet x = 1\nlet x = 2');
        assert.match(result.error ?? '', /already defined here/);
    });

    it('exposes event.transaction and transaction() for round-up goal automations', () => {
        const posts: FinScriptPost[] = [];
        const env = makeEnv({
            accounts: [
                { name: 'Slice Savings Bank', type: 'ASSET', subType: 'Bank', balancePaise: 500000 },
                { name: 'Emergency Goal Vault', type: 'ASSET', subType: 'Savings', balancePaise: 100000 },
                { name: 'Dining', type: 'EXPENSE', subType: 'Food', balancePaise: 0 },
            ],
            goals: [
                {
                    name: 'Emergency Fund',
                    targetPaise: 500000,
                    savedPaise: 100000,
                    remainingPaise: 400000,
                    percentComplete: 20,
                    status: 'ON_TRACK',
                    targetDate: null,
                    monthsLeft: null,
                    requiredMonthlyPaise: null,
                    account: 'Emergency Goal Vault',
                },
            ],
            transactions: [
                {
                    id: 77,
                    date: '2026-12-06',
                    description: 'Cafe Coffee',
                    lines: [
                        { account: 'Dining', amountPaise: 23000 },
                        { account: 'Slice Savings Bank', amountPaise: -23000 },
                    ],
                },
            ],
            event: { type: 'transaction.created', transactionId: 77 },
            post: (entry) => posts.push(entry),
        });

        const result = runFinScript(
            [
                '#finScript',
                'let tx = event.transaction',
                'assert(tx != null and transaction().id == 77)',
                'let paidPaise = 0',
                'for line in tx.lines',
                '  if lower(line.account) == lower("Slice Savings Bank") and line.amountPaise < 0',
                '    paidPaise = paidPaise + (-line.amountPaise)',
                '  end',
                'end',
                'let stepPaise = paise(50)',
                'let rem = paidPaise % stepPaise',
                'if rem > 0',
                '  let roundUpPaise = stepPaise - rem',
                '  goalContribute("Emergency Fund", roundUpPaise, "Slice Savings Bank")',
                'end',
            ].join('\n'),
            env
        );

        assert.equal(result.error, null);
        assert.equal(posts.length, 1);
        assert.deepEqual(posts[0].lines, [
            { account: 'Emergency Goal Vault', amountPaise: 2000n },
            { account: 'Slice Savings Bank', amountPaise: -2000n },
        ]);
    });

    it('isolates objects from JS prototype chain lookups and prototype pollution (SEC-09)', () => {
        const result = runScript(
            [
                '#finScript',
                'let o = { a: 1 }',
                'assert(o.__proto__ == null)',
                'assert(o.constructor == null)',
                'assert(o.toString == null)',
                'log(o.__proto__)',
            ].join('\n'),
        );
        assert.equal(result.error, null);
        assert.deepEqual(result.logs, ['nothing']);

        const indexProto = runScript('#finScript\nlet o = { a: 1 }\nlet v = o["__proto__"]');
        assert.ok(indexProto.error, 'indexing __proto__ on object should fail');

        const mutateProto = runScript('#finScript\nlet v = { }\nvars.__proto__ = { polluted: 1 }');
        assert.ok(mutateProto.error, 'mutating vars.__proto__ should be rejected');
        assert.equal(({} as Record<string, unknown>).polluted, undefined);
    });

    it('enforces string and array growth caps to prevent doubling OOM (SEC-09)', () => {
        const strOom = runScript(
            [
                '#finScript',
                'let s = "aaaaaaaaaaaaaaaa"',
                'let i = 0',
                'while i < 24',
                '  s = s + s',
                '  i = i + 1',
                'end',
            ].join('\n'),
        );
        assert.ok(strOom.error, 'expected string length cap error');
        assert.match(strOom.error!, /long|length|memory|limit/i);

        const arrOom = runScript(
            [
                '#finScript',
                'let a = [1, 2, 3, 4]',
                'let i = 0',
                'while i < 16',
                '  a = a + a',
                '  i = i + 1',
                'end',
            ].join('\n'),
        );
        assert.ok(arrOom.error, 'expected array length cap error');
        assert.match(arrOom.error!, /long|length|items|limit/i);
    });

    it('rejects deeply nested expressions and oversized sources without crashing the stack (SEC-09)', () => {
        const nested = `${'('.repeat(3000)}1${')'.repeat(3000)}`;
        const checked = checkFinScript(`#finScript\nlet x = ${nested}`);
        assert.equal(checked.ok, false);
        assert.match(checked.error, /deep|nest/i);
        assert.doesNotMatch(checked.error, /Maximum call stack/i);

        const oversized = `#finScript\nlet x = "${'a'.repeat(150_000)}"`;
        const oversizedCheck = checkFinScript(oversized);
        assert.equal(oversizedCheck.ok, false);
        assert.match(oversizedCheck.error, /large|long|size|limit/i);
    });

    it('charges weighted step costs for expensive list operations like sort/unique (SEC-09)', () => {
        const res = runScript(
            [
                '#finScript',
                'let big = range(0, 5000)',
                'let i = 0',
                'while i < 200',
                '  let s = sort(big)',
                '  i = i + 1',
                'end',
            ].join('\n'),
        );
        assert.ok(res.error, 'repeated 5000-item sort should exceed step budget');
        assert.match(res.error!, /budget|step|time/i);
    });

    it('hard-kills an infinite loop in a worker thread after timeoutMs (SEC-09)', async () => {
        const started = Date.now();
        const res = await runFinScriptInWorker(
            [
                '#finScript',
                'let i = 0',
                'while true',
                '  i = i + 1',
                'end',
            ].join('\n'),
            makeEnv(),
            { timeoutMs: 80, maxSteps: 50_000_000, maxWallMs: 60_000 },
        );
        const elapsed = Date.now() - started;
        assert.ok(res.error, 'infinite loop should fail via worker hard timeout');
        assert.match(res.error!, /time limit|terminated|timeout/i);
        assert.ok(elapsed < 4_000, `expected worker termination well under 4s, got ${elapsed}ms`);
    });
});
