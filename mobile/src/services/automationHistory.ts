import * as FileSystem from 'expo-file-system';

const LOG_FILE = FileSystem.documentDirectory + 'automation_logs.json';

export interface AutomationLog {
    id: string;
    timestamp: string;
    notificationText: string;
    status: 'IGNORED' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'PARTIAL';
    result: string;
    transactionIds?: number[];
    details?: any;
}

export type RunDetailStatusTone =
    | 'drafted'
    | 'already_drafted'
    | 'needs_account'
    | 'skipped'
    | 'failed'
    | 'info';

export interface RunDetailRow {
    id: string;
    index?: string;
    source?: string;
    detail: string;
    action?: string;
    statusTone: RunDetailStatusTone;
    draftId?: number;
}

export interface ParsedRunDetail {
    headline?: string;
    rows: RunDetailRow[];
    isTable: boolean;
}

export function stripInlineMarkdown(raw: string): string {
    return raw
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function classifyRunDetailTone(text: string): RunDetailStatusTone {
    const clean = text.toLowerCase();
    if (/already\s+drafted/.test(clean)) return 'already_drafted';
    if (/needs?\s+account|missing\s+account|paid-from\s+account\s+not\s+mentioned/.test(clean)) {
        return 'needs_account';
    }
    if (/\b(fail|failed|error)\b/.test(clean)) return 'failed';
    if (/\b(drafted|created|posted|entry\s+drafted)\b/.test(clean)) return 'drafted';
    if (/\b(skip|skipped|ignored|promo|promotional|reminder|balance[- ]check|status\s+update|setup\s+alert|confirmation\s+only)\b/.test(clean)) {
        return 'skipped';
    }
    return 'info';
}

function extractReferencedDraftId(text: string): number | undefined {
    const match = /\bdraft\s*#(\d+)\b/i.exec(text);
    if (!match) return undefined;
    const id = Number(match[1]);
    return Number.isFinite(id) && id > 0 ? id : undefined;
}

function isMarkdownSeparatorLine(line: string): boolean {
    return /^\|?\s*[-:]{2,}\s*(?:\|\s*[-:]{2,}\s*)+\|?$/.test(line.trim());
}

function isMarkdownTableHeader(cells: string[]): boolean {
    if (cells.length < 2) return false;
    const joined = cells.join(' ').toLowerCase();
    const hits = [
        /\bapp\b|\bsource\b/.test(joined),
        /\bdetail|\bsummary|\bmessage/.test(joined),
        /\baction|\bstatus|\bresult/.test(joined),
    ].filter(Boolean).length;
    return hits >= 2;
}

function splitMarkdownCells(line: string): string[] {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map((cell) => stripInlineMarkdown(cell));
}

export function parseRunDetailRows(raw: string): ParsedRunDetail {
    const input = (raw ?? '').replace(/\r\n/g, '\n').trim();
    if (!input) return { rows: [], isTable: false };

    const rawLines = input.split('\n').map((l) => l.trim()).filter(Boolean);
    const hasTablePipe = rawLines.some((l) => l.startsWith('|') && l.split('|').length >= 3);

    if (hasTablePipe) {
        let headline: string | undefined;
        const rows: RunDetailRow[] = [];
        const tableLines: string[] = [];

        for (const line of rawLines) {
            if (isMarkdownSeparatorLine(line)) continue;
            if (line.startsWith('|')) {
                tableLines.push(line);
                continue;
            }
            if (tableLines.length > 0 && !tableLines[tableLines.length - 1].endsWith('|')) {
                tableLines[tableLines.length - 1] += ` ${line}`;
                continue;
            }
            const clean = stripInlineMarkdown(line);
            if (!clean) continue;
            if (!headline) {
                headline = clean;
            } else {
                rows.push({
                    id: `note_${rows.length}`,
                    detail: clean,
                    statusTone: classifyRunDetailTone(clean),
                    draftId: extractReferencedDraftId(clean),
                });
            }
        }

        for (const line of tableLines) {
            const cells = splitMarkdownCells(line).filter((c, i, arr) => !(i === arr.length - 1 && c === ''));
            if (cells.length === 0 || isMarkdownTableHeader(cells)) continue;

            let index: string | undefined;
            let source: string | undefined;
            let detail = '';
            let action: string | undefined;

            if (cells.length >= 4) {
                index = cells[0] || undefined;
                source = cells[1] || undefined;
                detail = cells[2] || '';
                action = cells.slice(3).join(' · ').trim() || undefined;
            } else if (cells.length === 3) {
                source = cells[0] || undefined;
                detail = cells[1] || '';
                action = cells[2] || undefined;
            } else if (cells.length === 2) {
                detail = cells[0] || '';
                action = cells[1] || undefined;
            } else {
                detail = cells[0] || '';
            }

            if (!detail && !action) continue;
            const toneSource = action ?? detail;
            rows.push({
                id: `row_${index ?? rows.length}`,
                index,
                source,
                detail,
                action,
                statusTone: classifyRunDetailTone(toneSource),
                draftId: extractReferencedDraftId(`${action ?? ''} ${detail}`),
            });
        }

        if (rows.length > 0) {
            return { headline, rows, isTable: true };
        }
    }

    const rows: RunDetailRow[] = rawLines
        .filter((line) => !isMarkdownSeparatorLine(line))
        .map((line, i) => {
            const clean = stripInlineMarkdown(line.replace(/^\s*[-*•]\s+/, ''));
            return {
                id: `line_${i}`,
                detail: clean,
                statusTone: classifyRunDetailTone(clean),
                draftId: extractReferencedDraftId(clean),
            };
        })
        .filter((row) => Boolean(row.detail));

    return { rows, isTable: false };
}

export function formatRunResultPreview(raw: string): string {
    const parsed = parseRunDetailRows(raw);
    if (parsed.isTable && parsed.rows.length > 0) {
        const counts = {
            drafted: 0,
            already_drafted: 0,
            needs_account: 0,
            skipped: 0,
            failed: 0,
        };
        for (const row of parsed.rows) {
            if (row.statusTone === 'drafted') counts.drafted += 1;
            else if (row.statusTone === 'already_drafted') counts.already_drafted += 1;
            else if (row.statusTone === 'needs_account') counts.needs_account += 1;
            else if (row.statusTone === 'skipped') counts.skipped += 1;
            else if (row.statusTone === 'failed') counts.failed += 1;
        }
        const parts: string[] = [];
        if (counts.drafted > 0) parts.push(`${counts.drafted} drafted`);
        if (counts.already_drafted > 0) parts.push(`${counts.already_drafted} already drafted`);
        if (counts.needs_account > 0) parts.push(`${counts.needs_account} needs account`);
        if (counts.failed > 0) parts.push(`${counts.failed} failed`);
        if (counts.skipped > 0) parts.push(`${counts.skipped} skipped`);
        if (parts.length > 0) return parts.join(' · ');
        return `${parsed.rows.length} alert(s) reviewed`;
    }
    if (parsed.rows.length === 0) return stripInlineMarkdown(raw ?? '');
    return parsed.rows.slice(0, 2).map((r) => r.detail).join(' · ');
}

export const AutomationHistoryService = {
    async getLogs(): Promise<AutomationLog[]> {
        try {
            const fileInfo = await FileSystem.getInfoAsync(LOG_FILE);
            if (!fileInfo.exists) return [];
            const content = await FileSystem.readAsStringAsync(LOG_FILE);
            const parsed = JSON.parse(content);
            if (!Array.isArray(parsed)) return [];
            // Drop malformed/legacy entries so screens can render safely.
            return parsed
                .filter(
                    (log): log is AutomationLog =>
                        Boolean(log) &&
                        typeof log === 'object' &&
                        typeof (log as AutomationLog).id === 'string' &&
                        typeof (log as AutomationLog).timestamp === 'string',
                )
                .map((log) => ({
                    ...log,
                    notificationText: typeof log.notificationText === 'string' ? log.notificationText : '',
                    result: typeof log.result === 'string' ? log.result : '',
                    status: ['IGNORED', 'PROCESSING', 'SUCCESS', 'FAILED', 'PARTIAL'].includes(log.status)
                        ? log.status
                        : 'IGNORED',
                    transactionIds: Array.isArray(log.transactionIds)
                        ? log.transactionIds.filter((id) => typeof id === 'number')
                        : undefined,
                }));
        } catch (error) {
            console.warn("Failed to read automation logs:", error);
            return [];
        }
    },

    async addLog(log: Omit<AutomationLog, 'id' | 'timestamp'>): Promise<AutomationLog | null> {
        try {
            const logs = await this.getLogs();
            const newLog: AutomationLog = {
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                ...log
            };
            // Keep only last 100 logs
            const updatedLogs = [newLog, ...logs].slice(0, 100);
            await FileSystem.writeAsStringAsync(LOG_FILE, JSON.stringify(updatedLogs));
            return newLog;
        } catch (error) {
            console.warn("Failed to write automation log:", error);
            return null;
        }
    },

    async linkTransactionToLog(logId: string | undefined, txId: number) {
        if (!logId || !Number.isFinite(txId) || txId <= 0) return;
        try {
            const logs = await this.getLogs();
            const updated = logs.map((entry) => {
                if (entry.id !== logId) return entry;
                const prevIds = Array.isArray(entry.transactionIds) ? entry.transactionIds : [];
                if (prevIds.includes(txId)) return entry;
                return {
                    ...entry,
                    status: 'SUCCESS' as const,
                    transactionIds: [txId, ...prevIds],
                };
            });
            await FileSystem.writeAsStringAsync(LOG_FILE, JSON.stringify(updated));
        } catch (error) {
            console.warn("Failed to link transaction to automation log:", error);
        }
    },

    async clearLogs() {
        try {
            await FileSystem.deleteAsync(LOG_FILE, { idempotent: true });
        } catch (error) {
            console.warn("Failed to clear automation logs:", error);
        }
    }
};
