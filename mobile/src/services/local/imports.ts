import { Db, ImportRuleDoc, ImportViewDoc, money, mutate, nextId, nextKey, paise, load } from './store';
import { ApiError, LARGE_AMOUNT_THRESHOLD_PAISE, createAccount, postLines } from './ledger';
import { canonicalSubType } from '../../lib/categories';
import { compileSafeRegex, MAX_RULE_PATTERN_LENGTH, testSafeRegex } from '../../lib/safeRegex';
import { decodeBase64ToBytes, xlsxBytesToCsv } from './xlsx';

export interface ParsedRow {
    index: number;
    date: string;
    description: string;
    amountPaise: number;
    balancePaise: number | null;
    externalId: string | null;
    error?: string;
}

const DATE_KEYS = ['date', 'transaction date', 'txn date', 'value date', 'posting date', 'posted'];
const DESCRIPTION_KEYS = ['description', 'narration', 'particulars', 'details', 'memo', 'payee', 'transaction'];
const AMOUNT_KEYS = ['amount', 'transaction amount', 'value'];
const DEBIT_KEYS = ['debit', 'withdrawal', 'withdrawals', 'dr', 'money out'];
const CREDIT_KEYS = ['credit', 'deposit', 'deposits', 'cr', 'money in'];
const BALANCE_KEYS = ['balance', 'closing balance', 'running balance'];
const ID_KEYS = ['reference', 'ref', 'transaction id', 'fitid', 'chq no', 'cheque'];

function splitCsvLine(line: string, delimiter: string): string[] {
    const cells: string[] = [];
    let current = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (quoted) {
            if (char === '"' && line[index + 1] === '"') {
                current += '"';
                index += 1;
            } else if (char === '"') {
                quoted = false;
            } else {
                current += char;
            }
        } else if (char === '"') {
            quoted = true;
        } else if (char === delimiter) {
            cells.push(current.trim());
            current = '';
        } else {
            current += char;
        }
    }
    cells.push(current.trim());
    return cells;
}

function detectDelimiter(header: string) {
    const candidates = [',', ';', '\t', '|'];
    return candidates.sort((a, b) => header.split(b).length - header.split(a).length)[0];
}

export function parseDate(text: string): string | null {
    const value = String(text ?? '').trim();
    if (!value) return null;
    const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const slashed = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (slashed) {
        let [, day, month, year] = slashed;
        if (year.length === 2) year = `20${year}`;
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
    const compact = value.match(/^(\d{4})(\d{2})(\d{2})/);
    if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return null;
}

export function parseAmount(text: string): number | null {
    const value = String(text ?? '').trim();
    if (!value) return null;
    const negative = /^\(.*\)$/.test(value) || /dr$/i.test(value);
    const cleaned = value.replace(/[^\d.-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '.') return null;
    const numeric = Number(cleaned);
    if (!Number.isFinite(numeric)) return null;
    return Math.round((negative ? -Math.abs(numeric) : numeric) * 100);
}

function pick(headers: string[], keys: string[]) {
    return headers.find((header) => keys.includes(header.trim().toLowerCase())) ?? null;
}

function splitCsvRecords(text: string): string[] {
    const records: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (quoted) {
            current += ch;
            if (ch === '"' && text[i + 1] === '"') {
                current += text[i + 1];
                i += 1;
            } else if (ch === '"') {
                quoted = false;
            }
            continue;
        }
        if (ch === '"') {
            quoted = true;
            current += ch;
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && text[i + 1] === '\n') i += 1;
            if (current.trim() !== '') records.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    if (current.trim() !== '') records.push(current);
    return records;
}

export function parseCsv(text: string, source: 'CSV' | 'XLSX' = 'CSV'): { headers: string[]; rows: ParsedRow[] } {
    const lines = splitCsvRecords(text);
    if (lines.length === 0) throw new ApiError(400, 'The file is empty');
    const delimiter = detectDelimiter(lines[0]);
    const headers = splitCsvLine(lines[0], delimiter).map((cell) => cell.replace(/^\ufeff/, ''));
    const dateKey = pick(headers, DATE_KEYS);
    const descriptionKey = pick(headers, DESCRIPTION_KEYS);
    if (!dateKey || !descriptionKey) throw new ApiError(400, 'Could not find a date and a description column');
    const amountKey = pick(headers, AMOUNT_KEYS);
    const debitKey = pick(headers, DEBIT_KEYS);
    const creditKey = pick(headers, CREDIT_KEYS);
    if (!amountKey && !debitKey && !creditKey) throw new ApiError(400, 'Could not find an amount, debit or credit column');
    const balanceKey = pick(headers, BALANCE_KEYS);
    const idKey = pick(headers, ID_KEYS);
    const column = (cells: string[], key: string | null) => (key ? cells[headers.indexOf(key)] ?? '' : '');

    const rows: ParsedRow[] = [];
    for (let index = 1; index < lines.length; index += 1) {
        const cells = splitCsvLine(lines[index], delimiter);
        const date = parseDate(column(cells, dateKey));
        const description = column(cells, descriptionKey).replace(/\s+/g, ' ').slice(0, 200);
        let amount: number | null = amountKey ? parseAmount(column(cells, amountKey)) : null;
        if (amount === null && (debitKey || creditKey)) {
            const debit = parseAmount(column(cells, debitKey));
            const credit = parseAmount(column(cells, creditKey));
            if (debit !== null && Math.abs(debit) > 0) amount = -Math.abs(debit);
            else if (credit !== null && Math.abs(credit) > 0) amount = Math.abs(credit);
        }
        const balance = balanceKey ? parseAmount(column(cells, balanceKey)) : null;
        const errors: string[] = [];
        if (!date) errors.push('Date not recognised');
        if (amount === null) errors.push('Amount not recognised');
        if (!description) errors.push('Description is empty');
        rows.push({
            index,
            date: date ?? new Date().toISOString().slice(0, 10),
            description,
            amountPaise: amount ?? 0,
            balancePaise: balance,
            externalId: idKey ? column(cells, idKey) || null : null,
            ...(errors.length ? { error: errors.join('; ') } : {}),
        });
    }
    void source;
    return { headers, rows };
}

export function parseOfx(text: string): { headers: string[]; rows: ParsedRow[] } {
    const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>)/gi) ?? [];
    if (blocks.length === 0) throw new ApiError(400, 'No transactions found in that OFX file');
    const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\r\n]*)`, 'i'))?.[1]?.trim() ?? '';
    const rows: ParsedRow[] = blocks.map((block, index) => {
        const posted = tag(block, 'DTPOSTED');
        const amount = parseAmount(tag(block, 'TRNAMT'));
        const description = (tag(block, 'NAME') || tag(block, 'MEMO') || 'Imported transaction').slice(0, 200);
        return {
            index: index + 1,
            date: parseDate(posted) ?? new Date().toISOString().slice(0, 10),
            description,
            amountPaise: amount ?? 0,
            balancePaise: null,
            externalId: tag(block, 'FITID') || null,
            ...(amount === null ? { error: 'Amount not recognised' } : {}),
        };
    });
    return { headers: ['date', 'description', 'amount'], rows };
}

export async function readUpload(upload: unknown): Promise<{ name: string; text: string; isXlsx?: boolean }> {
    if (!upload) throw new ApiError(400, 'Choose a file to import');
    if (typeof upload === 'string') return { name: 'statement.csv', text: upload, isXlsx: false };
    const record = upload as {
        content?: string;
        base64?: string;
        bytes?: Uint8Array | ArrayBuffer;
        filename?: string;
        name?: string;
        text?: () => Promise<string>;
        arrayBuffer?: () => Promise<ArrayBuffer>;
        uri?: string;
    };
    const name = record.filename ?? record.name ?? 'statement.csv';
    const lower = name.toLowerCase();
    const isXlsx = lower.endsWith('.xlsx');
    if (lower.endsWith('.xls')) {
        throw new ApiError(400, 'Legacy .xls files are not supported offline. Save as .xlsx or .csv and try again.');
    }
    if (isXlsx) {
        try {
            let bytes: Uint8Array;
            if (record.bytes instanceof Uint8Array) bytes = record.bytes;
            else if (record.bytes instanceof ArrayBuffer) bytes = new Uint8Array(record.bytes);
            else if (typeof record.base64 === 'string') bytes = decodeBase64ToBytes(record.base64);
            else if (typeof record.arrayBuffer === 'function') bytes = new Uint8Array(await record.arrayBuffer());
            else if (record.uri) {
                const fileSystem = require('expo-file-system');
                const encoding = fileSystem.EncodingType?.Base64 ?? 'base64';
                const b64 = await fileSystem.readAsStringAsync(record.uri, { encoding });
                bytes = decodeBase64ToBytes(b64);
            } else if (typeof record.content === 'string') {
                bytes = decodeBase64ToBytes(record.content);
            } else {
                throw new ApiError(400, 'That .xlsx file could not be read');
            }
            return { name, text: xlsxBytesToCsv(bytes), isXlsx: true };
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError(400, error instanceof Error ? error.message : 'Could not parse .xlsx spreadsheet');
        }
    }
    if (typeof record.content === 'string') return { name, text: record.content, isXlsx: false };
    if (typeof record.text === 'function') return { name, text: await record.text(), isXlsx: false };
    if (record.uri) {
        const fileSystem = require('expo-file-system');
        const text = await fileSystem.readAsStringAsync(record.uri);
        return { name, text, isXlsx: false };
    }
    throw new ApiError(400, 'That file could not be read');
}

function existingRows(data: Db, accountId: number) {
    const rows = new Map<string, number>();
    for (const transaction of data.transactions) {
        const splits = data.splits.filter((split) => split.transactionId === transaction.id && split.accountId === accountId);
        if (splits.length === 0) continue;
        const amount = splits.reduce((sum, split) => sum + split.amount, 0);
        const key = `${new Date(transaction.date).toISOString().slice(0, 10)}|${amount}|${transaction.description.trim().toLowerCase()}`;
        rows.set(key, transaction.id);
    }
    return rows;
}

function ruleFor(data: Db, description: string) {
    return data.importRules
        .filter((rule) => rule.active)
        .sort((a, b) => b.priority - a.priority)
        .find((rule) => {
            const haystack = description.toLowerCase();
            if (rule.matchType === 'EQUALS') return haystack === rule.pattern.toLowerCase();
            if (rule.matchType === 'REGEX') {
                return testSafeRegex(rule.pattern, description);
            }
            return haystack.includes(rule.pattern.toLowerCase());
        });
}

export async function previewImport(accountId: number, upload: unknown) {
    if (!Number.isFinite(accountId)) throw new ApiError(400, 'Choose an account first');
    const data = await load();
    if (!data.accounts.some((account) => account.id === accountId)) throw new ApiError(404, 'Account not found');
    const file = await readUpload(upload);
    const lower = file.name.toLowerCase();
    const isOfx = !file.isXlsx && (lower.endsWith('.ofx') || lower.endsWith('.qfx') || /<ofx/i.test(file.text.slice(0, 400)));
    const parsed = isOfx ? parseOfx(file.text) : parseCsv(file.text, file.isXlsx ? 'XLSX' : 'CSV');
    const duplicates = existingRows(data, accountId);

    const rows = parsed.rows.slice(0, 500).map((row) => {
        const key = `${row.date}|${row.amountPaise}|${row.description.trim().toLowerCase()}`;
        const duplicateId = duplicates.get(key) ?? null;
        const rule = ruleFor(data, row.description);
        const account = rule ? data.accounts.find((item) => item.id === rule.accountId) : null;
        return {
            index: row.index,
            date: row.date,
            description: row.description,
            amount: (row.amountPaise / 100).toFixed(2),
            balance: row.balancePaise === null ? null : (row.balancePaise / 100).toFixed(2),
            externalId: row.externalId,
            error: row.error,
            // H1: the preview is the human review point for imports, so rows
            // at/above ₹10 lakh are flagged for the UI to highlight.
            largeAmount: Math.abs(row.amountPaise) >= LARGE_AMOUNT_THRESHOLD_PAISE,
            duplicate: duplicateId ? { transactionId: duplicateId, description: row.description } : null,
            match: null,
            rule: rule && account ? { ruleId: rule.id, name: rule.name, accountId: account.id, accountName: account.name } : null,
        };
    });

    const valid = rows.filter((row) => !row.error);
    return {
        source: isOfx ? 'OFX' : file.isXlsx ? 'XLSX' : 'CSV',
        headers: parsed.headers,
        mapping: { date: 'date', description: 'description', amount: 'amount' },
        rows,
        summary: {
            count: rows.length,
            sum: (valid.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100).toFixed(2),
            duplicates: rows.filter((row) => row.duplicate).length,
            matched: rows.filter((row) => row.rule).length,
            invalid: rows.filter((row) => row.error).length,
            large: rows.filter((row) => row.largeAmount).length,
        },
    };
}

export async function commitImport(accountId: number, rows: { date: string; description: string; amount: string; externalId?: string | null }[]) {
    return mutate((data) => {
        if (!data.accounts.some((account) => account.id === accountId)) throw new ApiError(404, 'Account not found');
        if (!Array.isArray(rows) || rows.length === 0) throw new ApiError(400, 'There is nothing to import');
        const duplicates = existingRows(data, accountId);
        const ensureAccount = (name: string, type: 'EXPENSE' | 'INCOME') => {
            const existing = data.accounts.find((account) => account.type === type && account.name === name);
            if (existing) return existing;
            const created = { id: nextId(data, 'account'), name, type, subType: 'Other', currency: 'INR', isArchived: false, createdAt: new Date().toISOString() };
            data.accounts.push(created);
            return created;
        };

        let imported = 0;
        let skipped = 0;
        let failed = 0;
        for (const row of rows) {
            const date = parseDate(String(row.date ?? ''));
            const amount = Math.round(Number(String(row.amount).replace(/[^\d.-]/g, '')) * 100);
            if (!date || !Number.isFinite(amount) || amount === 0 || !row.description) {
                failed += 1;
                continue;
            }
            const key = `${date}|${amount}|${String(row.description).trim().toLowerCase()}`;
            if (duplicates.has(key) || (row.externalId && false)) {
                skipped += 1;
                continue;
            }
            const rule = ruleFor(data, String(row.description));
            const offset = rule ? data.accounts.find((account) => account.id === rule.accountId) : null;
            if (offset && offset.type !== 'ASSET') {
                postLines(
                    data,
                    { description: String(row.description).slice(0, 200), date, source: 'IMPORT' },
                    [
                        { accountId, amount },
                        { accountId: offset.id, amount: -amount },
                    ],
                    { confirmLargeAmount: true },
                );
            } else {
                const category = ensureAccount(amount > 0 ? 'Uncategorised income' : 'Uncategorised', amount > 0 ? 'INCOME' : 'EXPENSE');
                postLines(
                    data,
                    { description: String(row.description).slice(0, 200), date, source: 'IMPORT' },
                    [
                        { accountId, amount },
                        { accountId: category.id, amount: -amount },
                    ],
                    { confirmLargeAmount: true },
                );
            }
            duplicates.set(key, 0);
            imported += 1;
        }
        return { imported, skipped, failed, accountId };
    });
}

function serializeRule(data: Db, rule: ImportRuleDoc) {
    const account = data.accounts.find((row) => row.id === rule.accountId);
    return { ...rule, account: account ? { id: account.id, name: account.name, type: account.type } : { id: rule.accountId, name: 'Account', type: 'EXPENSE' } };
}

export async function listImportRules() {
    const data = await load();
    return data.importRules.sort((a, b) => b.priority - a.priority).map((rule) => serializeRule(data, rule));
}

export async function createImportRule(body: Record<string, unknown>) {
    const pattern = String(body.pattern ?? '').trim();
    if (!pattern) throw new ApiError(400, 'Pattern is required');
    const accountId = Number(body.accountId);
    return mutate((data) => {
        if (!data.accounts.some((account) => account.id === accountId)) throw new ApiError(400, 'Unknown account');
        const rule: ImportRuleDoc = {
            id: nextKey('ir'),
            name: String(body.name ?? pattern).trim() || pattern,
            matchType: body.matchType === 'EQUALS' || body.matchType === 'REGEX' ? (body.matchType as ImportRuleDoc['matchType']) : 'CONTAINS',
            pattern,
            accountId,
            priority: Number(body.priority ?? 0),
            active: body.active === undefined ? true : Boolean(body.active),
        };
        if (rule.pattern.length > MAX_RULE_PATTERN_LENGTH) {
            throw new ApiError(400, `Pattern cannot exceed ${MAX_RULE_PATTERN_LENGTH} characters`);
        }
        if (rule.matchType === 'REGEX') {
            const compiled = compileSafeRegex(rule.pattern);
            if (!compiled.ok) {
                throw new ApiError(400, compiled.error);
            }
        }
        data.importRules.push(rule);
        return serializeRule(data, rule);
    });
}

export async function updateImportRule(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        const rule = data.importRules.find((row) => row.id === id);
        if (!rule) throw new ApiError(404, 'Rule not found');
        const nextPattern = body.pattern !== undefined ? String(body.pattern) : rule.pattern;
        const nextType = body.matchType !== undefined ? (body.matchType as ImportRuleDoc['matchType']) : rule.matchType;
        if (nextPattern.length > MAX_RULE_PATTERN_LENGTH) {
            throw new ApiError(400, `Pattern cannot exceed ${MAX_RULE_PATTERN_LENGTH} characters`);
        }
        if (nextType === 'REGEX') {
            const compiled = compileSafeRegex(nextPattern);
            if (!compiled.ok) {
                throw new ApiError(400, compiled.error);
            }
        }
        if (body.name !== undefined) rule.name = String(body.name);
        if (body.pattern !== undefined) rule.pattern = nextPattern;
        if (body.matchType !== undefined) rule.matchType = nextType;
        if (body.accountId !== undefined) rule.accountId = Number(body.accountId);
        if (body.priority !== undefined) rule.priority = Number(body.priority);
        if (body.active !== undefined) rule.active = Boolean(body.active);
        return serializeRule(data, rule);
    });
}

export async function deleteImportRule(id: string) {
    return mutate((data) => {
        const before = data.importRules.length;
        data.importRules = data.importRules.filter((rule) => rule.id !== id);
        if (data.importRules.length === before) throw new ApiError(404, 'Rule not found');
        return { success: true };
    });
}

export async function testImportRules(body: Record<string, unknown>) {
    const data = await load();
    const samples = Array.isArray(body.descriptions)
        ? body.descriptions.map(String)
        : body.description
          ? [String(body.description)]
          : [];
    return samples.map((description) => {
        const matched = ruleFor(data, description);
        return {
            description,
            matched: Boolean(matched),
            rule: matched ? serializeRule(data, matched) : null,
        };
    });
}

export async function listImportViews() {
    const data = await load();
    return data.importViews ?? [];
}

export async function createImportView(body: Record<string, unknown>) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new ApiError(400, 'View name is required');
    return mutate((data) => {
        if (!data.importViews) data.importViews = [];
        const view: ImportViewDoc = {
            id: nextKey('iv'),
            name,
            columns: (body.columns as Record<string, string>) ?? {},
            dateFormat: body.dateFormat ? String(body.dateFormat) : null,
            createdAt: new Date().toISOString(),
        };
        data.importViews.push(view);
        return view;
    });
}

export async function updateImportView(id: string, body: Record<string, unknown>) {
    return mutate((data) => {
        if (!data.importViews) data.importViews = [];
        const view = data.importViews.find((v) => v.id === id);
        if (!view) throw new ApiError(404, 'Saved view not found');
        if (body.name !== undefined) view.name = String(body.name).trim() || view.name;
        if (body.columns !== undefined) view.columns = (body.columns as Record<string, string>) ?? {};
        if (body.dateFormat !== undefined) view.dateFormat = body.dateFormat ? String(body.dateFormat) : null;
        return view;
    });
}

export async function deleteImportView(id: string) {
    return mutate((data) => {
        if (!data.importViews) data.importViews = [];
        const before = data.importViews.length;
        data.importViews = data.importViews.filter((v) => v.id !== id);
        if (data.importViews.length === before) throw new ApiError(404, 'Saved view not found');
        return { success: true };
    });
}

export function totalOf(rows: ParsedRow[]) {
    return rows.reduce((sum, row) => sum + row.amountPaise, 0);
}

const ACCOUNT_GROUP_WORDS: Record<string, 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY'> = {
    asset: 'ASSET',
    assets: 'ASSET',
    liability: 'LIABILITY',
    liabilities: 'LIABILITY',
    debt: 'LIABILITY',
    income: 'INCOME',
    revenue: 'INCOME',
    expense: 'EXPENSE',
    expenses: 'EXPENSE',
    equity: 'EQUITY',
};

const normHeader = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ');

export async function importAccounts(upload: unknown) {
    const file = await readUpload(upload);
    if (/\.xls$/i.test(file.name)) {
        throw new ApiError(400, 'Legacy .xls files are not supported offline. Save as .xlsx or .csv and try again.');
    }
    const lines = splitCsvRecords(file.text.replace(/^\uFEFF/, ''));
    if (lines.length < 2) {
        throw new ApiError(400, 'Add a header row and at least one account row to the CSV file.');
    }

    const delimiter = detectDelimiter(lines[0]);
    const headerIdx = lines.slice(0, 10).findIndex((line) => {
        const cols = splitCsvLine(line, delimiter).map(normHeader);
        return (
            cols.some((c) => ['name', 'account', 'account name', 'ledger', 'title'].includes(c)) &&
            cols.some((c) => ['group', 'account group', 'type', 'kind', 'nature'].includes(c))
        );
    });
    if (headerIdx === -1) {
        throw new ApiError(400, 'Could not find "Name" and "Group" columns. Download the starter CSV template to check column names.');
    }

    const headers = splitCsvLine(lines[headerIdx], delimiter).map(normHeader);
    const findCol = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

    const nameCol = findCol(['name', 'account', 'account name', 'ledger', 'title']);
    let groupCol = findCol(['group', 'account group', 'kind', 'nature']);
    const typeCol = findCol(['type', 'sub type', 'subtype', 'category']);
    if (groupCol === -1) groupCol = typeCol;
    const subTypeCol = groupCol === typeCol ? -1 : typeCol;
    const balanceCol = findCol(['opening balance', 'opening', 'balance']);
    const symbolCol = findCol(['symbol', 'ticker']);
    const unitsCol = findCol(['units', 'quantity', 'qty']);

    const db = await load();
    const existingKeys = new Set(db.accounts.map((a) => `${a.name.trim().toLowerCase()}|${a.type}`));

    const created: { id: number; name: string; type: string; subType: string | null }[] = [];
    const skipped: { row: number; name: string; reason: string }[] = [];
    const errors: { row: number; message: string }[] = [];
    const dataRows = lines.slice(headerIdx + 1);

    for (let i = 0; i < dataRows.length; i += 1) {
        const rowNum = headerIdx + i + 2;
        const cells = splitCsvLine(dataRows[i], delimiter);
        const name = String(cells[nameCol] ?? '').trim();
        const rawGroup = String(cells[groupCol] ?? '').trim().toLowerCase();
        if (!name && !rawGroup) continue;
        if (!name) {
            errors.push({ row: rowNum, message: 'Missing account name' });
            continue;
        }
        const group = ACCOUNT_GROUP_WORDS[rawGroup];
        if (!group) {
            errors.push({
                row: rowNum,
                message: `Unknown group "${cells[groupCol] ?? ''}". Use Asset, Liability, Income, Expense or Equity.`,
            });
            continue;
        }

        const dedupKey = `${name.toLowerCase()}|${group}`;
        if (existingKeys.has(dedupKey)) {
            skipped.push({ row: rowNum, name, reason: 'Already exists' });
            continue;
        }

        const rawSub = subTypeCol >= 0 ? String(cells[subTypeCol] ?? '').trim() : '';
        const subType = canonicalSubType(group, rawSub) ?? undefined;
        const rawBal = balanceCol >= 0 ? String(cells[balanceCol] ?? '').replace(/[₹,\s]/g, '').trim() : '';
        const balanceNum = rawBal ? Math.abs(Number(rawBal)) : 0;
        const symbol = symbolCol >= 0 ? String(cells[symbolCol] ?? '').trim().toUpperCase() || undefined : undefined;
        const rawUnits = unitsCol >= 0 ? Number(String(cells[unitsCol] ?? '').replace(/,/g, '').trim()) : NaN;
        const units = Number.isFinite(rawUnits) && rawUnits > 0 ? rawUnits : undefined;

        const account = await createAccount({
            name,
            type: group,
            subType,
            openingBalance: Number.isFinite(balanceNum) && balanceNum > 0 ? String(balanceNum) : undefined,
            symbol,
            units,
        });
        existingKeys.add(dedupKey);
        created.push({ id: account.id, name: account.name, type: account.type, subType: account.subType });
    }

    return {
        source: 'CSV',
        created,
        skipped,
        errors,
        total: dataRows.length,
    };
}
