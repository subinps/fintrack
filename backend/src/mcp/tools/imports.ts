import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { canonicalSubType } from '../../lib/categories';
import { recordSubType } from '../../lib/category-store';
import { openingBalanceAccount } from '../../lib/opening-balance';
import { compileSafeRegex } from '../../lib/safe-regex';
import { formatPaise, rupeesToPaise } from '../../lib/money';
import {
    annotateRows,
    importKey,
    loadRuleMatcher,
    matchRules,
    normaliseRows,
    parseStatementAmount,
    readFile,
    suggestMapping,
    type ColumnMapping,
    type ImportMode,
} from '../../services/statements';
import { assertOwnedAccounts, emitTransactionPosted, LedgerError, overdraftWarnings, postTransaction } from '../../services/ledger';
import {
    accountFromRef,
    accountRef,
    assertAccountWritable,
    confirmLargeAmountInput,
    confirmOverdraftInput,
    type ToolContext,
} from '../lib';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

function readUpload(input: { filename: string; content_base64?: string; csv_text?: string }): { buffer: Buffer; originalname: string } {
    const buffer = input.content_base64
        ? Buffer.from(input.content_base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, ''), 'base64')
        : Buffer.from(input.csv_text ?? '', 'utf8');
    if (buffer.length === 0) throw new Error('Provide csv_text or content_base64.');
    if (buffer.length > MAX_IMPORT_BYTES) throw new Error('File exceeds 10 MB limit.');
    return { buffer, originalname: input.filename };
}

export function registerImportTools({ userId, token, read, write }: ToolContext) {
    read(
        'preview_statement_import',
        'Parse a CSV/XLSX/OFX bank statement (as csv_text or content_base64), auto-detect columns, flag duplicates/matches, and apply import rules without posting anything.',
        {
            account: accountRef,
            filename: z.string().trim().min(1).max(160).describe('e.g. statement.csv, statement.xlsx, bank.ofx'),
            csv_text: z.string().optional().describe('Raw CSV/TSV text content'),
            content_base64: z.string().optional().describe('Base64 file bytes for XLSX/OFX/CSV'),
            mode: z.enum(['ledger', 'statement']).optional().describe('Default ledger'),
            mapping: z.record(z.string(), z.unknown()).optional().describe('Optional explicit ColumnMapping override'),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const reading = await readFile(readUpload(input));
            const suggested = suggestMapping(reading.headers);
            const mapping = { ...suggested, ...(input.mapping ?? {}) } as ColumnMapping;
            const mode: ImportMode = input.mode ?? 'ledger';
            const parsed = normaliseRows(reading, mapping);
            const rows = await annotateRows(userId, account.id, parsed, mode);
            return {
                account: account.name,
                mode,
                headers: reading.headers,
                mapping,
                totalRows: rows.length,
                validRows: rows.filter((r) => !r.error).length,
                duplicates: rows.filter((r) => r.duplicate).length,
                matched: rows.filter((r) => r.match).length,
                rows: rows.slice(0, 500),
            };
        }
    );

    write(
        'commit_statement_import',
        'Post previewed statement rows into the ledger for an account, matching import rules and skipping duplicates by default.',
        {
            account: accountRef,
            mode: z.enum(['ledger', 'statement']).optional(),
            skip_duplicates: z.boolean().optional(),
            flip_signs: z.boolean().optional(),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
            rows: z
                .array(
                    z.object({
                        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                        description: z.string().min(1).max(200),
                        amount: z.string().min(1).max(40),
                        externalId: z.string().max(120).nullish(),
                        categoryAccountId: z.number().int().positive().nullish(),
                        matchSplitId: z.number().int().positive().nullish(),
                    }),
                )
                .min(1)
                .max(2000),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, undefined, { write: true });
            assertAccountWritable(token, account.id, account.name);
            const mode: ImportMode = input.mode ?? 'ledger';
            const skipDuplicates = input.skip_duplicates !== false;
            const flipSigns = input.flip_signs === true;

            const ensureUncategorised = async (type: 'EXPENSE' | 'INCOME') => {
                const name = type === 'EXPENSE' ? 'Uncategorised Expense' : 'Uncategorised Income';
                const found = await prisma.account.findFirst({ where: { userId, type, name, deletedAt: null }, select: { id: true } });
                if (found) return found.id;
                const created = await prisma.account.create({ data: { userId, name, type, subType: type === 'EXPENSE' ? 'Other Expense' : 'Other Income' }, select: { id: true } });
                return created.id;
            };

            const ruleMatcher = await loadRuleMatcher(userId);
            const knownKeys = new Set<string>();
            if (skipDuplicates) {
                const existing = await prisma.transaction.findMany({
                    where: { userId, idempotencyKey: { startsWith: `import:${account.id}:` } },
                    select: { idempotencyKey: true },
                });
                for (const row of existing) if (row.idempotencyKey) knownKeys.add(row.idempotencyKey);
            }

            const catIds = [...new Set(input.rows.map((r: any) => r.categoryAccountId).filter((id: any): id is number => id != null))] as number[];
            if (catIds.length > 0) await assertOwnedAccounts(userId, catIds);

            const result = { imported: 0, reconciled: 0, skipped: 0, failed: [] as { index: number; error: string }[], transactionIds: [] as number[] };
            const prepared: { index: number; row: any; paise: bigint; key: string; categoryId: number }[] = [];
            const occ = new Map<string, number>();

            for (let i = 0; i < input.rows.length; i += 1) {
                const row = input.rows[i];
                if (mode === 'statement' && row.matchSplitId) {
                    const updated = await prisma.transactionSplit.updateMany({
                        where: { id: row.matchSplitId, accountId: account.id, reconciledAt: null, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
                        data: { reconciledAt: new Date(), statementRunId: `statement:${new Date().toISOString().slice(0, 10)}` },
                    });
                    if (updated.count === 1) result.reconciled += 1;
                    else result.skipped += 1;
                    continue;
                }
                const parsedAmt = parseStatementAmount(row.amount);
                if (!parsedAmt) {
                    result.failed.push({ index: i, error: `Invalid amount "${row.amount}"` });
                    continue;
                }
                const paise = rupeesToPaise(parsedAmt) * (flipSigns ? -1n : 1n);
                if (paise === 0n) {
                    result.skipped += 1;
                    continue;
                }
                const baseKey = importKey(account.id, { ...row, amount: formatPaise(paise) });
                const n = occ.get(baseKey) ?? 0;
                occ.set(baseKey, n + 1);
                const key = importKey(account.id, { ...row, amount: formatPaise(paise) }, n);
                if (skipDuplicates && knownKeys.has(key)) {
                    result.skipped += 1;
                    continue;
                }
                const rule = ruleMatcher(row.description);
                const categoryId = row.categoryAccountId ?? rule?.accountId ?? (await ensureUncategorised(paise < 0n ? 'EXPENSE' : 'INCOME'));
                knownKeys.add(key);
                prepared.push({ index: i, row, paise, key, categoryId });
            }

            if (!input.confirm_overdraft && prepared.length > 0) {
                let running = 0n;
                let minDelta = 0n;
                for (const item of prepared) {
                    running += item.paise;
                    if (running < minDelta) minDelta = running;
                }
                if (minDelta < 0n) {
                    const warnings = await overdraftWarnings(prisma, userId, [{ accountId: account.id, amount: minDelta }]);
                    if (warnings.length > 0) {
                        throw new LedgerError(409, 'OVERDRAFT_CONFIRMATION_REQUIRED', 'This import would take a cash/bank account below zero. Confirm to post anyway.', { warnings, confirmField: 'confirm_overdraft' });
                    }
                }
            }

            for (const item of prepared) {
                try {
                    const created = await postTransaction({
                        userId,
                        description: item.row.description,
                        date: item.row.date,
                        source: 'IMPORT',
                        idempotencyKey: item.key,
                        confirmLargeAmount: input.confirm_large_amount === true,
                        confirmOverdraft: input.confirm_overdraft === true,
                        lines: [
                            { accountId: account.id, amount: item.paise },
                            { accountId: item.categoryId, amount: -item.paise },
                        ],
                    });
                    result.transactionIds.push(created.id);
                    result.imported += 1;
                    emitTransactionPosted({ id: created.id, userId, status: created.status });
                } catch (err) {
                    result.failed.push({ index: item.index, error: err instanceof Error ? err.message : 'Failed to post row' });
                }
            }

            return { ...result, _summary: `imported ${result.imported}, reconciled ${result.reconciled}, skipped ${result.skipped}` };
        }
    );

    read(
        'list_import_rules',
        'List auto-categorisation rules used during statement imports.',
        {},
        async () => {
            const rules = await prisma.importRule.findMany({
                where: { userId },
                orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
                include: { account: { select: { id: true, name: true, type: true } } },
            });
            return rules;
        }
    );

    write(
        'create_import_rule',
        'Create an auto-categorisation rule that assigns matching statement descriptions to an account.',
        {
            name: z.string().trim().min(1).max(80),
            match_type: z.enum(['CONTAINS', 'EXACT', 'STARTS_WITH', 'REGEX']),
            pattern: z.string().trim().min(1).max(200),
            account: accountRef,
            priority: z.number().int().min(0).max(1000).optional(),
            active: z.boolean().optional(),
        },
        async (input: any) => {
            if (input.match_type === 'REGEX' && !compileSafeRegex(input.pattern)) {
                throw new Error('Invalid or unsafe regex pattern.');
            }
            const account = await accountFromRef(userId, input.account, undefined, { write: true });
            const created = await prisma.importRule.create({
                data: {
                    userId,
                    name: input.name,
                    matchType: input.match_type,
                    pattern: input.pattern,
                    accountId: account.id,
                    priority: input.priority ?? 100,
                    active: input.active !== false,
                },
                include: { account: { select: { id: true, name: true, type: true } } },
            });
            return { ...created, _summary: `created import rule ${created.name}` };
        }
    );

    write(
        'update_import_rule',
        'Update an existing statement import rule.',
        {
            id: z.string().trim().min(1),
            name: z.string().trim().min(1).max(80).optional(),
            match_type: z.enum(['CONTAINS', 'EXACT', 'STARTS_WITH', 'REGEX']).optional(),
            pattern: z.string().trim().min(1).max(200).optional(),
            account: accountRef.optional(),
            priority: z.number().int().min(0).max(1000).optional(),
            active: z.boolean().optional(),
        },
        async (input: any) => {
            const existing = await prisma.importRule.findFirst({ where: { id: input.id, userId } });
            if (!existing) throw new LedgerError(404, 'RULE_NOT_FOUND', 'Import rule not found.');
            const nextMatchType = input.match_type ?? existing.matchType;
            const nextPattern = input.pattern ?? existing.pattern;
            if (nextMatchType === 'REGEX' && !compileSafeRegex(nextPattern)) {
                throw new Error('Invalid or unsafe regex pattern.');
            }
            const nextAccountId = input.account !== undefined ? (await accountFromRef(userId, input.account, undefined, { write: true })).id : existing.accountId;
            const updated = await prisma.importRule.update({
                where: { id: existing.id },
                data: {
                    name: input.name ?? existing.name,
                    matchType: nextMatchType,
                    pattern: nextPattern,
                    accountId: nextAccountId,
                    priority: input.priority ?? existing.priority,
                    active: input.active ?? existing.active,
                },
                include: { account: { select: { id: true, name: true, type: true } } },
            });
            return { ...updated, _summary: `updated import rule ${updated.name}` };
        }
    );

    write(
        'delete_import_rule',
        'Delete an import rule by id.',
        { id: z.string().trim().min(1) },
        async (input: any) => {
            const deleted = await prisma.importRule.deleteMany({ where: { id: input.id, userId } });
            if (deleted.count === 0) throw new LedgerError(404, 'RULE_NOT_FOUND', 'Import rule not found.');
            return { deleted: input.id, _summary: `deleted import rule ${input.id}` };
        }
    );

    read(
        'test_import_rule',
        'Test which active import rule matches a sample statement description.',
        { description: z.string().trim().min(1).max(300) },
        async (input: any) => ({ description: input.description, match: await matchRules(userId, input.description) })
    );

    read(
        'list_saved_views',
        'List saved transaction filter views.',
        {},
        async () => prisma.savedView.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } })
    );

    write(
        'create_saved_view',
        'Save a reusable transaction filter view.',
        {
            name: z.string().trim().min(1).max(80),
            filters: z.record(z.string(), z.unknown()),
        },
        async (input: any) => {
            const created = await prisma.savedView.create({
                data: { userId, name: input.name, filters: input.filters as any },
            });
            return { ...created, _summary: `saved view ${created.name}` };
        }
    );

    write(
        'update_saved_view',
        'Update a saved filter view.',
        {
            id: z.string().trim().min(1),
            name: z.string().trim().min(1).max(80).optional(),
            filters: z.record(z.string(), z.unknown()).optional(),
        },
        async (input: any) => {
            const existing = await prisma.savedView.findFirst({ where: { id: input.id, userId } });
            if (!existing) throw new Error('Saved view not found.');
            const updated = await prisma.savedView.update({
                where: { id: existing.id },
                data: {
                    name: input.name ?? existing.name,
                    filters: (input.filters ?? existing.filters) as any,
                },
            });
            return { ...updated, _summary: `updated saved view ${updated.name}` };
        }
    );

    write(
        'delete_saved_view',
        'Delete a saved transaction filter view.',
        { id: z.string().trim().min(1) },
        async (input: any) => {
            const deleted = await prisma.savedView.deleteMany({ where: { id: input.id, userId } });
            if (deleted.count === 0) throw new Error('Saved view not found.');
            return { deleted: input.id, _summary: `deleted saved view ${input.id}` };
        }
    );

    write(
        'import_accounts_file',
        'Import a chart of accounts from a CSV or XLSX file (csv_text or content_base64). Creates accounts and optional opening balances. Requires a DIRECT token.',
        {
            filename: z.string().trim().min(1).max(160).describe('e.g. accounts.csv or accounts.xlsx'),
            csv_text: z.string().optional(),
            content_base64: z.string().optional(),
            confirm_large_amount: confirmLargeAmountInput,
        },
        async (input: any) => {
            const reading = await readFile(readUpload(input));
            if (!reading.rows.length) throw new Error('That file has no rows under its header.');
            const norm = (v: string) => String(v ?? '').toLowerCase().replace(/[\s_.\-]+/g, ' ').trim().replace(/\s/g, '');
            const pick = (candidates: string[]) => {
                const cols = reading.headers.map(norm);
                for (const c of candidates) {
                    const idx = cols.indexOf(norm(c));
                    if (idx >= 0) return idx;
                }
                return -1;
            };
            const nameAt = pick(['name', 'account', 'accountname', 'account title', 'accounttitle', 'head']);
            const typeAt = pick(['type', 'group', 'accounttype', 'account type', 'head', 'headofaccount', 'category']);
            if (nameAt < 0) throw new Error('Add a column called "Name" or "Account" to the file.');
            const subTypeAt = pick(['subtype', 'sub type', 'subcategory', 'sub group', 'subgroup', 'group name']);
            const openingAt = pick(['openingbalance', 'opening balance', 'balance', 'opening', 'opbal']);

            const typeWords: Record<string, string> = {
                asset: 'ASSET', assets: 'ASSET', bank: 'ASSET', cash: 'ASSET', receivable: 'ASSET', receivables: 'ASSET',
                investment: 'ASSET', investments: 'ASSET', liability: 'LIABILITY', liabilities: 'LIABILITY',
                card: 'LIABILITY', 'credit card': 'LIABILITY', payable: 'LIABILITY', payables: 'LIABILITY',
                loan: 'LIABILITY', loans: 'LIABILITY', income: 'INCOME', revenue: 'INCOME',
                expense: 'EXPENSE', expenses: 'EXPENSE', equity: 'EQUITY', capital: 'EQUITY',
            };

            const existing = await prisma.account.findMany({ where: { userId, deletedAt: null }, select: { name: true, type: true } });
            const seen = new Set(existing.map((a) => `${a.name.toLowerCase()}|${a.type}`));
            const skipped: string[] = [];
            const errors: { row: number; message: string }[] = [];
            let created = 0;
            const max = Math.min(reading.rows.length, 2000);

            for (let index = 0; index < max; index += 1) {
                const row = reading.rows[index];
                const name = String(row[nameAt] ?? '').trim();
                if (!name) {
                    if (row.some((cell) => String(cell ?? '').trim())) errors.push({ row: index + 2, message: 'Missing account name.' });
                    continue;
                }
                if (name.length > 80) {
                    errors.push({ row: index + 2, message: `"${name.slice(0, 30)}..." is longer than 80 characters.` });
                    continue;
                }
                const rawType = String(row[typeAt] ?? '').toLowerCase().trim();
                const type = typeWords[rawType] ?? (['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'].includes(rawType.toUpperCase()) ? rawType.toUpperCase() : '');
                if (!type) {
                    errors.push({ row: index + 2, message: rawType ? `"${rawType}" is not an account group.` : 'Missing account group.' });
                    continue;
                }
                if (seen.has(`${name.toLowerCase()}|${type}`)) {
                    skipped.push(name);
                    continue;
                }
                const rawOpening = openingAt >= 0 ? String(row[openingAt] ?? '').trim() : '';
                const parsedOpening = rawOpening ? parseStatementAmount(rawOpening) : 0;
                if (rawOpening && parsedOpening === null) {
                    errors.push({ row: index + 2, message: `"${rawOpening}" is not a valid opening balance.` });
                    continue;
                }
                const opening = rawOpening ? rupeesToPaise(parsedOpening!) : 0n;
                const subType = subTypeAt >= 0 ? String(row[subTypeAt] ?? '').trim().slice(0, 60) || null : null;

                try {
                    await prisma.$transaction(async (tx) => {
                        const account = await tx.account.create({
                            data: { name, type, subType: canonicalSubType(type, subType), userId },
                        });
                        if (subType) await recordSubType(tx, { userId, type, subType, label: subType });
                        if (opening !== 0n) {
                            const equityAccount = await openingBalanceAccount(tx, { userId, excludeAccountId: account.id });
                            const sign = type === 'ASSET' || type === 'EXPENSE' ? 1n : -1n;
                            await postTransaction({
                                userId,
                                description: 'Opening Balance',
                                lines: [
                                    { accountId: account.id, amount: sign * opening },
                                    { accountId: equityAccount.id, amount: -sign * opening },
                                ],
                                actor: 'mcp',
                                source: 'IMPORT',
                                client: tx,
                                confirmLargeAmount: input.confirm_large_amount === true,
                                confirmOverdraft: true,
                            });
                        }
                    });
                    seen.add(`${name.toLowerCase()}|${type}`);
                    created += 1;
                } catch (err) {
                    errors.push({ row: index + 2, message: err instanceof Error ? err.message : 'Failed to create account.' });
                }
            }
            return { created, skipped, errors, truncated: reading.rows.length > max, _summary: `imported ${created} account(s)` };
        }
    );
}
