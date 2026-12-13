const LEADING_FORMULA_RE = /^(?:[\t\r]|\s*[=+\-@])/;
const STRICT_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;

export function neutralizeSpreadsheetCell(value: number): number;
export function neutralizeSpreadsheetCell(value: string): string;
export function neutralizeSpreadsheetCell(value: unknown): string | number;
export function neutralizeSpreadsheetCell(value: unknown): string | number {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
    }
    const text = String(value ?? '');
    return LEADING_FORMULA_RE.test(text) ? `'${text}` : text;
}

export function safeLedgerExportNumber(value: unknown): string | number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value ?? '').trim();
    if (!text) return '';
    if (STRICT_NUMBER_RE.test(text)) return Number(text);
    return neutralizeSpreadsheetCell(text);
}

export function escapeCsvCell(value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
    }
    const text = neutralizeSpreadsheetCell(String(value ?? ''));
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function safeWorksheetName(title: string, fallback = 'Report'): string {
    const cleaned = String(title ?? '')
        .replace(/[*?:\\/[\]]+/g, ' ')
        .replace(/^'+|'+$/g, '')
        .trim()
        .slice(0, 31)
        .trim();
    return cleaned || fallback;
}
