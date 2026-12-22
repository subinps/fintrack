import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma';
import { loadSafeWorkbook, MAX_IMPORT_ROWS } from '../lib/safe-xlsx';
import { compileSafeRegex, MAX_RULE_INPUT_LENGTH } from '../lib/safe-regex';
import { formatPaise, rupeesToPaise } from '../lib/money';

/**
 * Statement and ledger-file parsing (Phase 5).
 * Everything here works on strings; money is converted to paise at the edge and
 * posted by the ledger service so the single write path is preserved.
 */

export type FileSource = 'CSV' | 'OFX' | 'XLSX';
export type ImportMode = 'ledger' | 'statement';

export interface ColumnMapping {
    date: string;
    description: string;
    amount?: string;
    debit?: string;
    credit?: string;
    balance?: string;
    externalId?: string;
}

export interface ParsedRow {
    index: number;
    date: string;
    description: string;
    amount: string;
    balance?: string | null;
    externalId?: string | null;
    error?: string;
}

export interface PreviewRow extends ParsedRow {
    duplicate: { transactionId: number; description: string } | null;
    match: {
        splitId: number;
        transactionId: number;
        description: string;
        score: number;
        /** Signed paise difference (split - row) when the match is within tolerance but not exact. */
        tolerancePaise?: string;
        /** True when the match amount differs and needs explicit user confirmation (M32). */
        requiresConfirmation?: boolean;
    } | null;
    rule: { ruleId: string; name: string; accountId: number; accountName: string } | null;
    /** H1: |amount| >= ₹10 lakh — the commit needs confirmLargeAmount. */
    largeAmount?: boolean;
}

/** M32: statement-to-ledger amount tolerance (bank rounding/fees), in paise. */
export const MATCH_TOLERANCE_PAISE = 100n;

export interface Reading {
    source: FileSource;
    headers: string[];
    rows: string[][];
}

const HEADER_SYNONYMS: Record<keyof ColumnMapping, string[]> = {
    date: ['date', 'transaction date', 'posting date', 'posted', 'value date', 'txn date', 'trans date', 'book date'],
    description: ['description', 'narration', 'details', 'particulars', 'memo', 'payee', 'name', 'transaction details', 'remarks', 'reference'],
    amount: ['amount', 'transaction amount', 'value', 'amt', 'net amount'],
    debit: ['debit', 'withdrawal', 'withdrawals', 'debit amount', 'debitamount', 'paid out', 'outflow', 'dr'],
    credit: ['credit', 'deposit', 'deposits', 'credit amount', 'creditamount', 'paid in', 'inflow', 'cr'],
    balance: ['balance', 'closing balance', 'running balance', 'bal'],
    externalId: ['id', 'transaction id', 'txnid', 'reference number', 'ref no', 'cheque no', 'fitid', 'utr'],
};

const normaliseHeader = (value: string): string =>
    value
        // Split camelCase/acronym boundaries so compact headers like
        // "DebitAmount" and "TxnID" match their spaced synonyms.
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Best-effort mapping from a file's header row to the columns we need.
 *
 * Matching is word-boundary aware and each column can be claimed only once.
 * The previous substring match let the credit synonym 'cr' claim the
 * "Description" column (des*cr*iption), so amounts were parsed out of the
 * description text and a generic Date/Description/Amount CSV imported
 * crore-scale entries. Short synonyms (cr, dr, id, amt, bal) therefore only
 * match a whole header or a whole word inside it, never part of a word.
 * Debit/credit are claimed before amount so "Credit Amount" maps to credit,
 * not to the signed amount column.
 */
export function suggestMapping(headers: string[]): ColumnMapping {
    const normalised = headers.map(normaliseHeader);
    const claimed = new Set<number>();

    const matchesKey = (header: string, key: string): boolean => {
        if (header === key) return true;
        const words = header.split(' ');
        if (!key.includes(' ')) return words.includes(key);
        // Multi-word synonym: must appear as a whole phrase, not straddling words.
        return ` ${header} `.includes(` ${key} `);
    };

    const pick = (keys: string[]): string | undefined => {
        for (const key of keys) {
            const exact = normalised.findIndex((header, index) => !claimed.has(index) && header === key);
            if (exact >= 0) {
                claimed.add(exact);
                return headers[exact];
            }
        }
        for (const key of keys) {
            const partial = normalised.findIndex((header, index) => !claimed.has(index) && matchesKey(header, key));
            if (partial >= 0) {
                claimed.add(partial);
                return headers[partial];
            }
        }
        return undefined;
    };

    const date = pick(HEADER_SYNONYMS.date);
    // Reserve exact identifier headers before fuzzy description matching:
    // "Reference Number" must stay the external ID (ext: import key), not be
    // claimed by description's 'reference' synonym.
    const externalId = pick(HEADER_SYNONYMS.externalId);
    const description = pick(HEADER_SYNONYMS.description);
    // A combined debit/credit column ("Amount (Dr/Cr)") is a signed amount:
    // claim it as amount before either side can take it, so a credit value is
    // never silently negated by the debit-minus-credit normalisation.
    // parseStatementAmount reads the Dr/Cr suffix sign per row.
    let amount: string | undefined;
    const combined = normalised.findIndex((header, index) => {
        if (claimed.has(index)) return false;
        const words = header.split(' ');
        const debitSide = words.includes('dr') || words.includes('debit');
        const creditSide = words.includes('cr') || words.includes('credit');
        return debitSide && creditSide;
    });
    if (combined >= 0) {
        claimed.add(combined);
        amount = headers[combined];
    }
    const debit = pick(HEADER_SYNONYMS.debit);
    const credit = pick(HEADER_SYNONYMS.credit);
    // Balance before amount: "Closing Balance Amount" is a balance, not the
    // signed amount column.
    const balance = pick(HEADER_SYNONYMS.balance);
    amount ??= pick(HEADER_SYNONYMS.amount);

    const firstUnclaimed = headers.find((_, index) => !claimed.has(index));
    const mapping: ColumnMapping = {
        date: date ?? firstUnclaimed ?? headers[0] ?? '',
        // Never reuse a reserved column as the description: an empty mapping
        // lets the preview ask the user instead of silently importing IDs
        // or amounts as descriptions.
        description: description ?? (date ? firstUnclaimed : undefined) ?? '',
        amount,
        debit,
        credit,
        balance,
        externalId,
    };
    if (!mapping.amount && !mapping.debit && !mapping.credit) {
        mapping.amount = headers[2] ?? '';
    }
    return mapping;
}

function detectDelimiter(sample: string): string {
    const candidates = [',', ';', '\t', '|'];
    const scored = candidates.map((delimiter) => ({
        delimiter,
        count: (sample.split(delimiter).length ?? 0) - 1,
    }));
    scored.sort((a, b) => b.count - a.count);
    return scored[0].count > 0 ? scored[0].delimiter : ',';
}

/** RFC 4180 CSV reader: quoted fields, embedded commas/newlines, CRLF. */
export function parseCsv(text: string): string[][] {
    const clean = text.replace(/^\uFEFF/, '');
    const delimiter = detectDelimiter(clean.split(/\r?\n/)[0] ?? '');
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;

    for (let i = 0; i < clean.length; i += 1) {
        const char = clean[i];
        if (quoted) {
            if (char === '"') {
                if (clean[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else {
                    quoted = false;
                }
            } else {
                field += char;
            }
            continue;
        }
        if (char === '"') {
            quoted = true;
        } else if (char === delimiter) {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && clean[i + 1] === '\n') i += 1;
            row.push(field);
            field = '';
            if (row.some((cell) => cell.trim() !== '')) {
                rows.push(row);
                if (rows.length > MAX_IMPORT_ROWS + 1) {
                    throw new Error(`Statement exceeds maximum limit of ${MAX_IMPORT_ROWS} rows.`);
                }
            }
            row = [];
        } else {
            field += char;
        }
    }
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    return rows;
}

const OFX_TAG = (block: string, tag: string): string | null => {
    const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
    return match ? match[1].trim() : null;
};

export function parseOfx(text: string): string[][] {
    const rows: string[][] = [['Date', 'Description', 'Amount', 'FitId']];
    const blocks = text.split(/<STMTTRN>/i).slice(1);
    if (blocks.length > MAX_IMPORT_ROWS) {
        throw new Error(`OFX statement exceeds maximum limit of ${MAX_IMPORT_ROWS} rows.`);
    }
    for (const block of blocks) {
        const rawDate = OFX_TAG(block, 'DTPOSTED') ?? '';
        const amount = OFX_TAG(block, 'TRNAMT') ?? '';
        const description = OFX_TAG(block, 'NAME') ?? OFX_TAG(block, 'MEMO') ?? '';
        const fitId = OFX_TAG(block, 'FITID') ?? '';
        const iso = rawDate && rawDate.length >= 8
            ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
            : rawDate;
        rows.push([iso, description.replace(/&amp;/g, '&'), amount, fitId]);
    }
    return rows;
}

/** Flattens a worksheet to strings, one array per row, dates as ISO days. */
export function sheetToRows(sheet: ExcelJS.Worksheet): string[][] {
    if (sheet.rowCount > MAX_IMPORT_ROWS + 1) {
        throw new Error(`Spreadsheet exceeds maximum limit of ${MAX_IMPORT_ROWS} rows.`);
    }
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length > MAX_IMPORT_ROWS + 1) {
            throw new Error(`Spreadsheet exceeds maximum limit of ${MAX_IMPORT_ROWS} rows.`);
        }
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, column) => {
            if (cell.type === ExcelJS.ValueType.Date && cell.value instanceof Date) {
                cells[column - 1] = cell.value.toISOString().slice(0, 10);
            } else {
                cells[column - 1] = (cell.text ?? '').toString().trim();
            }
        });
        for (let i = 0; i < cells.length; i += 1) if (cells[i] === undefined) cells[i] = '';
        rows.push(cells);
    });
    return rows;
}

/** Reads CSV, XLSX or OFX/QFX into a header row plus raw rows. */
export async function readFile(file: { buffer: Buffer; originalname: string }): Promise<Reading> {
    const name = (file.originalname || '').toLowerCase();
    if (name.endsWith('.xls') && !name.endsWith('.xlsx')) {
        throw new Error('Legacy .xls files are not supported - save the sheet as .xlsx or CSV and upload it again.');
    }
    if (name.endsWith('.xlsx')) {
        const workbook = await loadSafeWorkbook(file.buffer);
        const sheet = workbook.worksheets[0];
        if (!sheet) throw new Error('The spreadsheet has no sheets.');
        const nonEmpty = sheetToRows(sheet).filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
        if (nonEmpty.length === 0) throw new Error('The spreadsheet is empty.');
        const [headers, ...dataRows] = nonEmpty;
        return { source: 'XLSX', headers: headers.map((cell) => String(cell ?? '').trim()), rows: dataRows.map((row) => row.map((cell) => String(cell ?? '').trim())) };
    }
    const text = file.buffer.toString('utf8');
    if (name.endsWith('.ofx') || name.endsWith('.qfx') || /<OFX>/i.test(text.slice(0, 400))) {
        const rows = parseOfx(text);
        return { source: 'OFX', headers: rows[0], rows: rows.slice(1) };
    }
    const rows = parseCsv(text);
    if (rows.length === 0) throw new Error('The file is empty.');
    return { source: 'CSV', headers: rows[0].map((cell) => cell.trim()), rows: rows.slice(1) };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const pad = (value: number) => String(value).padStart(2, '0');

/** Accepts 2026-04-01, 01/04/2026, 04-01-2026, 1 Apr 2026, ISO timestamps and Excel serials. */
export function parseStatementDate(value: string): string | null {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);

    const iso = /^\d{4}-\d{2}-\d{2}T/.test(raw) ? new Date(raw) : null;
    if (iso && !Number.isNaN(iso.getTime())) return iso.toISOString().slice(0, 10);

    const numeric = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (numeric) {
        let [, first, second, third] = numeric;
        let year = Number(third.length === 2 ? `20${third}` : third);
        let day = Number(first);
        let month = Number(second);
        if (day > 12 && month <= 12) {
            // already day-first
        } else if (month > 12 && day <= 12) {
            [day, month] = [month, day];
        }
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            return `${year}-${pad(month)}-${pad(day)}`;
        }
        return null;
    }

    const named = raw.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{2,4})$/);
    if (named) {
        const month = MONTHS.indexOf(named[2].slice(0, 3).toLowerCase()) + 1;
        const year = Number(named[3].length === 2 ? `20${named[3]}` : named[3]);
        if (month > 0) return `${year}-${pad(month)}-${pad(Number(named[1]))}`;
    }

    const serial = Number(raw);
    if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
        const millis = Math.round((serial - 25569) * 86400 * 1000);
        return new Date(millis).toISOString().slice(0, 10);
    }

    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return null;
}

/** "₹1,234.50" -> "1234.50"; "(200)" -> "-200"; "-" or "" -> null. */
export function parseStatementAmount(value: string | undefined | null): string | null {
    if (value === undefined || value === null) return null;
    let text = String(value).trim();
    if (!text) return null;
    // M30: direction markers first — Indian exports encode sign as a Dr/Cr
    // suffix or a trailing minus, both of which the old stripper destroyed.
    let suffixNegative: boolean | null = null;
    const suffix = text.match(/(dr|cr)\.?$/i);
    if (suffix && /\d/.test(text.slice(0, suffix.index))) {
        suffixNegative = suffix[1].toLowerCase() === 'dr';
        text = text.slice(0, suffix.index).trim();
    }
    if (text.length > 1 && text.endsWith('-')) {
        suffixNegative = true;
        text = text.slice(0, -1).trim();
    }
    let raw = text.replace(/[₹$€£,\s]/g, '').replace(/[^\d.\-()]/g, '');
    if (!raw || raw === '-' || raw === '.') return null;
    let negative = false;
    if (/^\(.*\)$/.test(raw)) {
        negative = true;
        raw = raw.slice(1, -1);
    }
    if (raw.startsWith('-')) {
        negative = true;
        raw = raw.slice(1);
    }
    if (raw.endsWith('-')) {
        negative = true;
        raw = raw.slice(0, -1);
    }
    if (suffixNegative !== null) negative = suffixNegative;
    if (!/^\d*\.?\d*$/.test(raw) || raw === '') return null;
    const paise = rupeesToPaise(raw);
    return formatPaise(negative ? -paise : paise);
}

const cell = (row: string[], headers: string[], column?: string): string => {
    if (!column) return '';
    const index = headers.indexOf(column);
    return index >= 0 ? String(row[index] ?? '').trim() : '';
};

/** Turns raw rows into dated, signed amounts using the chosen mapping. */
export function normaliseRows(reading: Reading, mapping: ColumnMapping): ParsedRow[] {
    return reading.rows.map((row, index) => {
        const date = parseStatementDate(cell(row, reading.headers, mapping.date));
        const description = cell(row, reading.headers, mapping.description) || '(no description)';
        const debit = parseStatementAmount(cell(row, reading.headers, mapping.debit));
        const credit = parseStatementAmount(cell(row, reading.headers, mapping.credit));
        let amount: string | null = null;
        if (debit || credit) {
            const debitRaw = debit ? rupeesToPaise(debit) : 0n;
            const creditRaw = credit ? rupeesToPaise(credit) : 0n;
            const debitPaise = debitRaw < 0n ? -debitRaw : debitRaw;
            const creditPaise = creditRaw < 0n ? -creditRaw : creditRaw;
            const net = creditPaise - debitPaise;
            amount = net === 0n ? null : formatPaise(net);
        } else {
            amount = parseStatementAmount(cell(row, reading.headers, mapping.amount));
        }
        const balance = parseStatementAmount(cell(row, reading.headers, mapping.balance));
        const externalId = cell(row, reading.headers, mapping.externalId) || null;

        const result: ParsedRow = {
            index,
            date: date ?? '',
            description,
            amount: amount ?? '',
            balance,
            externalId,
        };
        if (!date) result.error = 'Date could not be read';
        else if (!amount) result.error = 'Amount could not be read';
        return result;
    });
}

const normaliseText = (value: string): string =>
    value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

const similarity = (left: string, right: string): number => {
    const a = new Set(normaliseText(left).split(' ').filter(Boolean));
    const b = new Set(normaliseText(right).split(' ').filter(Boolean));
    if (a.size === 0 || b.size === 0) return 0;
    let shared = 0;
    a.forEach((word) => {
        if (b.has(word)) shared += 1;
    });
    return shared / Math.max(a.size, b.size);
};

const daysApart = (left: string, right: string): number => {
    const a = Date.parse(`${left}T00:00:00Z`);
    const b = Date.parse(`${right}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
    return Math.abs(a - b) / 86_400_000;
};

/** First active rule (lowest priority number wins) whose pattern matches the description. */
export type ImportRuleMatcher = (description: string) => { ruleId: string; name: string; accountId: number; accountName: string } | null;

function compileRuleMatcher(rule: { matchType: string; pattern: string }): (description: string, haystack: string) => boolean {
    if (rule.matchType === 'EQUALS' || rule.matchType === 'EXACT') {
        const target = rule.pattern.toLowerCase().trim();
        return (_description, haystack) => haystack.trim() === target;
    }
    if (rule.matchType === 'STARTS_WITH') {
        const prefix = rule.pattern.toLowerCase();
        return (_description, haystack) => haystack.trimStart().startsWith(prefix);
    }
    if (rule.matchType === 'REGEX') {
        const compiled = compileSafeRegex(rule.pattern);
        if (!compiled.ok) return () => false;
        return (description) => compiled.regex.test(description.slice(0, MAX_RULE_INPUT_LENGTH));
    }
    const needle = rule.pattern.toLowerCase();
    return (_description, haystack) => haystack.includes(needle);
}

/**
 * Load the user's active rules once and return a synchronous matcher (BE-A11: the import loop
 * used to re-query every rule for every row).
 */
export async function loadRuleMatcher(userId: string): Promise<ImportRuleMatcher> {
    const rules = await prisma.importRule.findMany({
        where: { userId, active: true },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        include: { account: { select: { id: true, name: true } } },
    });
    const compiled = rules.map((rule) => ({
        rule,
        matches: compileRuleMatcher(rule),
    }));
    return (description: string) => {
        const haystack = description.toLowerCase();
        for (const { rule, matches } of compiled) {
            if (matches(description, haystack)) {
                return { ruleId: rule.id, name: rule.name, accountId: rule.accountId, accountName: rule.account.name };
            }
        }
        return null;
    };
}

export async function matchRules(
    userId: string,
    description: string
): Promise<{ ruleId: string; name: string; accountId: number; accountName: string } | null> {
    return (await loadRuleMatcher(userId))(description);
}

/**
 * Annotates parsed rows with the existing transaction they duplicate, the
 * unreconciled ledger line they match (statement mode), and the category the
 * import rules would pick.
 */
export async function annotateRows(
    userId: string,
    accountId: number,
    rows: ParsedRow[],
    mode: ImportMode
): Promise<PreviewRow[]> {
    const valid = rows.filter((row) => !row.error);
    if (valid.length === 0) return rows.map((row) => ({ ...row, duplicate: null, match: null, rule: null }));

    const dates = valid.map((row) => row.date).filter(Boolean).sort();
    const from = new Date(`${dates[0]}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 7);
    const to = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
    to.setUTCDate(to.getUTCDate() + 7);

    const [existing, rules] = await Promise.all([
        prisma.transactionSplit.findMany({
            where: {
                accountId,
                // M32/M16: only COMPLETED splits can match or duplicate a statement row.
                transaction: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: from, lte: to } },
            },
            include: { transaction: { select: { id: true, date: true, description: true, status: true, idempotencyKey: true } } },
        }),
        prisma.importRule.findMany({
            where: { userId, active: true },
            orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
            include: { account: { select: { id: true, name: true } } },
        }),
    ]);

    const compiledRules = rules.map((candidate) => ({
        candidate,
        matches: compileRuleMatcher(candidate),
    }));

    const annotated: PreviewRow[] = [];
    // M32: each existing split can be claimed by at most one statement row.
    const consumed = new Set<number>();
    for (const row of rows) {
        if (row.error) {
            annotated.push({ ...row, duplicate: null, match: null, rule: null, largeAmount: false });
            continue;
        }
        const rowPaise = rupeesToPaise(row.amount);
        const largeAmount = (rowPaise < 0n ? -rowPaise : rowPaise) >= 100_000_000n;
        const candidates = existing.filter((split: { id: number }) => !consumed.has(split.id));

        let duplicate: PreviewRow['duplicate'] = null;
        let match: PreviewRow['match'] = null;

        // M32: a FITID/external-id match is a duplicate regardless of description.
        if (row.externalId) {
            const fitidKey = importKey(accountId, row);
            const fitidHit = candidates.find((split: { transaction: { idempotencyKey: string | null } }) => split.transaction.idempotencyKey === fitidKey);
            if (fitidHit) {
                duplicate = { transactionId: fitidHit.transaction.id, description: fitidHit.transaction.description };
                consumed.add(fitidHit.id);
            }
        }

        if (!duplicate) {
            type Scored = { split: (typeof candidates)[number]; gap: number; sim: number; score: number; diff: bigint };
            const scored: Scored[] = [];
            for (const split of candidates) {
                const diff = split.amount - rowPaise;
                const absDiff = diff < 0n ? -diff : diff;
                if (absDiff > MATCH_TOLERANCE_PAISE) continue;
                const iso = split.transaction.date.toISOString().slice(0, 10);
                const gap = daysApart(iso, row.date);
                const sim = similarity(split.transaction.description, row.description);
                const score = Math.round(100 - gap * 8 + sim * 20 - (absDiff > 0n ? 15 : 0));
                scored.push({ split, gap, sim, score, diff });
            }
            const duplicateCandidate = scored
                .filter((c) => c.diff === 0n && c.gap <= 1 && c.sim >= 0.34)
                .sort((a, b) => b.sim - a.sim || a.gap - b.gap)[0];
            if (duplicateCandidate) {
                duplicate = { transactionId: duplicateCandidate.split.transaction.id, description: duplicateCandidate.split.transaction.description };
                consumed.add(duplicateCandidate.split.id);
            } else if (mode === 'statement') {
                const matchCandidate = scored
                    .filter((c) => !c.split.reconciledAt && c.gap <= 5)
                    .sort((a, b) => b.score - a.score)[0];
                if (matchCandidate) {
                    match = {
                        splitId: matchCandidate.split.id,
                        transactionId: matchCandidate.split.transaction.id,
                        description: matchCandidate.split.transaction.description,
                        score: Math.max(0, Math.min(100, matchCandidate.score)),
                        ...(matchCandidate.diff !== 0n
                            ? { tolerancePaise: matchCandidate.diff.toString(), requiresConfirmation: true }
                            : {}),
                    };
                    consumed.add(matchCandidate.split.id);
                }
            }
        }

        let rule: PreviewRow['rule'] = null;
        const haystack = row.description.toLowerCase();
        for (const { candidate, matches } of compiledRules) {
            if (matches(row.description, haystack)) {
                rule = { ruleId: candidate.id, name: candidate.name, accountId: candidate.account.id, accountName: candidate.account.name };
                break;
            }
        }

        annotated.push({ ...row, duplicate, match, rule, largeAmount });
    }
    return annotated;
}

/** Deterministic key so re-importing the same file posts nothing twice. */
export function importKey(
    accountId: number,
    row: { date: string; amount: string; description: string; externalId?: string | null },
    occurrence = 0,
): string {
    const base = row.externalId
        ? `ext:${row.externalId}`
        : `row:${row.date}:${row.amount}:${normaliseText(row.description)}`;
    // M29: identical legitimate rows get distinct keys via an occurrence
    // suffix; long bases are hashed instead of truncated (prefix collisions).
    const suffix = !row.externalId && occurrence > 0 ? `#${occurrence}` : '';
    const key = `import:${accountId}:${base}${suffix}`;
    if (key.length <= 220) return key;
    const hash = createHash('sha256').update(base).digest('hex').slice(0, 64);
    return `import:${accountId}:h:${hash}${suffix}`;
}
