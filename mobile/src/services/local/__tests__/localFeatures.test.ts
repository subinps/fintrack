import zlib from 'zlib';
import { executeLocalTool, LOCAL_TOOL_DEFINITIONS } from '../../localAiTools';
import {
    createLocalAutomation,
    isCronExpression,
    isScheduleDue,
    rehearseLocalFinScript,
    runLocalAutomation,
    shouldRunCron,
    sweepDueLocalAutomations,
    updateAutomationSettings,
} from '../automations';
import { checkFinScript, runFinScript } from '../finscript';
import { importAccounts, previewImport } from '../imports';
import { createAccount, createTransaction, listAccounts, registerLedgerEventListener } from '../ledger';
import { emitLocalAutomationEvent } from '../automations';
import { useTestBackend } from '../store';
import { seedLocalData } from '../extra';
import { parseXlsxRows, xlsxBytesToCsv } from '../xlsx';

function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        crc ^= buf[i];
        for (let bit = 0; bit < 8; bit += 1) {
            crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; content: string; deflate?: boolean }[]): Uint8Array {
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, 'utf8');
        const raw = Buffer.from(entry.content, 'utf8');
        const method = entry.deflate ? 8 : 0;
        const data = entry.deflate ? zlib.deflateRawSync(raw) : raw;
        const crc = crc32(raw);

        const local = Buffer.alloc(30 + nameBuf.length);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        nameBuf.copy(local, 30);
        locals.push(local, data);

        const central = Buffer.alloc(46 + nameBuf.length);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(method, 10);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(raw.length, 24);
        central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        nameBuf.copy(central, 46);
        centrals.push(central);

        offset += local.length + data.length;
    }

    const cdBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);

    return new Uint8Array(Buffer.concat([...locals, cdBuf, eocd]));
}

describe('local FinScript engine', () => {
    it('evaluates expressions, loops, and stops runaway scripts via step limit', () => {
        expect(checkFinScript('#finScript\nlet x = 1 + 2\nlog(text(x))')).toEqual({ ok: true });

        const okRun = runFinScript(
            '#finScript\nlet total = 0\nfor n in range(1, 5)\n  total = total + n\nend\nlog(text(total))',
            {
                vars: {},
                secrets: {},
                accounts: [],
                budgets: [],
                transactions: [],
                event: { type: 'MANUAL' },
                today: '2026-12-21',
                log: () => undefined,
                post: () => undefined,
            },
        );
        expect(okRun.error).toBeNull();
        expect(okRun.logs).toEqual(['10']);

        const runaway = runFinScript(
            '#finScript\nwhile true\n  let x = 1\nend',
            {
                vars: {},
                secrets: {},
                accounts: [],
                budgets: [],
                transactions: [],
                event: { type: 'MANUAL' },
                today: '2026-12-21',
                log: () => undefined,
                post: () => undefined,
            },
            { maxSteps: 200 },
        );
        expect(runaway.error).toBeTruthy();
    });
});

describe('local automations engine', () => {
    beforeEach(async () => {
        useTestBackend();
        await seedLocalData();
        registerLedgerEventListener(emitLocalAutomationEvent);
    });

    it('validates cron expressions and detects due schedules', () => {
        expect(isCronExpression('0 9 * * 1')).toBe(true);
        expect(isCronExpression('bad cron')).toBe(false);
        expect(shouldRunCron('0 9 * * *', new Date('2026-12-21T09:00:00Z'), 'UTC')).toBe(true);
        expect(shouldRunCron('0 9 * * *', new Date('2026-12-21T09:01:00Z'), 'UTC')).toBe(false);
        expect(isScheduleDue('0 9 * * *', '2026-12-20T09:05:00Z', new Date('2026-12-21T09:15:00Z'), 'UTC')).toBe(true);
        expect(isScheduleDue('0 9 * * *', '2026-12-21T09:05:00Z', new Date('2026-12-21T09:15:00Z'), 'UTC')).toBe(false);
    });

    it('posts balanced entries on manual run and fires EVENT rules without infinite recursion', async () => {
        const bank = await createAccount({ name: 'Test Bank', type: 'ASSET', subType: 'Bank', openingBalance: '1000' });
        const jar = await createAccount({ name: 'Roundup Jar', type: 'ASSET', subType: 'Savings', openingBalance: '0' });
        const food = await createAccount({ name: 'Test Food', type: 'EXPENSE', subType: 'Food' });

        const rule = await createLocalAutomation({
            name: 'Auto roundup',
            triggerType: 'EVENT',
            triggerConfig: { events: ['transaction.created'] },
            variables: { from: bank.name, to: jar.name },
            isActive: true,
            script: `#finScript
if event.transaction != null
  post("Auto save", [
    { account: vars.from, amount: -1000 },
    { account: vars.to, amount: 1000 }
  ], { date: today() })
  log("Saved 10")
end`,
        });

        await createTransaction({
            description: 'Coffee',
            date: '2026-12-21',
            status: 'COMPLETED',
            splits: [
                { accountId: food.id, amount: 50 },
                { accountId: bank.id, amount: -50 },
            ],
        });

        const accountsAfter = await listAccounts();
        const jarAfter = accountsAfter.find((a) => a.id === jar.id);
        expect(jarAfter?.balance).toBe('1000');

        const rehearsal = await rehearseLocalFinScript('#finScript\nlog("dry")');
        expect(rehearsal.logs).toEqual(['dry']);
        expect(rehearsal.dryRun).toBe(true);

        const ran = await runLocalAutomation({ automationId: rule.id, trigger: 'MANUAL', dryRun: true });
        expect(ran.status).toBe('DRY_RUN');

        const paused = await updateAutomationSettings({ paused: true });
        expect(paused.paused).toBe(true);
        const sweptWhilePaused = await sweepDueLocalAutomations();
        expect(sweptWhilePaused.ran).toBe(0);
    });

    it('fails atomically when a FinScript post is unbalanced', async () => {
        const bank = await createAccount({ name: 'Atomic Bank', type: 'ASSET', subType: 'Bank', openingBalance: '100' });
        const rule = await createLocalAutomation({
            name: 'Bad post',
            triggerType: 'MANUAL',
            triggerConfig: {},
            script: `#finScript
post("Oops", [{ account: "${bank.name}", amount: -100 }, { account: "${bank.name}", amount: 50 }], { date: today() })`,
            variables: {},
            isActive: false,
        });
        const result = await runLocalAutomation({ automationId: rule.id, trigger: 'MANUAL' });
        expect(result.status).toBe('FAILED');
        expect(result.error).toMatch(/must sum to zero|unbalanced/i);
        expect(result.transactionIds).toHaveLength(0);
    });
});

describe('local offline XLSX reader and imports', () => {
    beforeEach(async () => {
        useTestBackend();
        await seedLocalData();
    });

    it('parses deflated and stored .xlsx entries with shared strings and Excel serial dates', async () => {
        const sharedStrings =
            '<?xml version="1.0" encoding="UTF-8"?>' +
            '<sst><si><t>Date</t></si><si><t>Description</t></si><si><t>Amount</t></si><si><t>Swiggy Dinner</t></si></sst>';
        const sheet =
            '<?xml version="1.0" encoding="UTF-8"?>' +
            '<worksheet><sheetData>' +
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
            '<row r="2"><c r="A2"><v>46377</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>-450.50</v></c></row>' +
            '</sheetData></worksheet>';

        const xlsxBytes = buildZip([
            { name: 'xl/sharedStrings.xml', content: sharedStrings, deflate: true },
            { name: 'xl/worksheets/sheet1.xml', content: sheet, deflate: true },
        ]);

        const rows = parseXlsxRows(xlsxBytes);
        expect(rows).toEqual([
            ['Date', 'Description', 'Amount'],
            ['2026-12-21', 'Swiggy Dinner', '-450.50'],
        ]);
        expect(xlsxBytesToCsv(xlsxBytes)).toContain('Swiggy Dinner');

        const bank = await createAccount({ name: 'HDFC XLSX', type: 'ASSET', subType: 'Bank' });
        const preview = await previewImport(bank.id, {
            name: 'statement.xlsx',
            base64: Buffer.from(xlsxBytes).toString('base64'),
        });
        expect(preview.source).toBe('XLSX');
        expect(preview.rows).toHaveLength(1);
        expect(preview.rows[0].description).toBe('Swiggy Dinner');
        expect(preview.rows[0].date).toBe('2026-12-21');
        expect(preview.rows[0].amount).toBe('-450.50');
    });

    it('imports accounts from an .xlsx workbook offline', async () => {
        const sheet =
            '<worksheet><sheetData>' +
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Group</t></is></c></row>' +
            '<row r="2"><c r="A2" t="inlineStr"><is><t>Wallet XLSX</t></is></c><c r="B2" t="inlineStr"><is><t>Asset</t></is></c></row>' +
            '</sheetData></worksheet>';
        const xlsxBytes = buildZip([{ name: 'xl/worksheets/sheet1.xml', content: sheet, deflate: false }]);
        const result = await importAccounts({ name: 'accounts.xlsx', bytes: xlsxBytes });
        expect(result.created).toHaveLength(1);
        expect(result.created[0].name).toBe('Wallet XLSX');
    });

    it('rejects corrupt non-zip .xlsx input cleanly', () => {
        expect(() => parseXlsxRows(new Uint8Array([1, 2, 3, 4]))).toThrow(/valid \.xlsx/i);
    });
});

describe('expanded local AI tools', () => {
    beforeEach(async () => {
        useTestBackend();
        await seedLocalData();
    });

    it('exposes and executes new local read and sandbox tools', async () => {
        const toolNames = new Set(LOCAL_TOOL_DEFINITIONS.map((t) => t.name));
        for (const expected of [
            'list_goals',
            'contribute_goal',
            'list_recurring',
            'recurring_forecast',
            'list_loans',
            'list_cards',
            'list_investments',
            'get_profit_and_loss',
            'get_balance_sheet',
            'get_insights',
            'list_notifications',
            'list_import_rules',
            'list_automations',
            'eval_finscript',
            'approve_draft',
            'void_transaction',
        ]) {
            expect(toolNames.has(expected)).toBe(true);
        }

        for (const name of [
            'list_goals',
            'list_recurring',
            'recurring_forecast',
            'list_loans',
            'list_cards',
            'list_investments',
            'get_balance_sheet',
            'get_insights',
            'list_notifications',
            'list_import_rules',
            'list_automations',
        ]) {
            const res = await executeLocalTool(name, {}, 'DRAFT');
            expect(res.isError).toBe(false);
        }

        const pnl = await executeLocalTool('get_profit_and_loss', { from: '2026-01-01', to: '2026-12-31' }, 'DRAFT');
        expect(pnl.isError).toBe(false);

        const evalRes = await executeLocalTool('eval_finscript', { script: '#finScript\nlog("tool ok")' }, 'DRAFT');
        expect(evalRes.isError).toBe(false);
        expect((evalRes.result as { logs: string[] }).logs).toEqual(['tool ok']);
    });
});
