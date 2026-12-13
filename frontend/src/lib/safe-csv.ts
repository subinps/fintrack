const LEADING_FORMULA_RE = /^(?:[\t\r]|\s*[=+\-@])/;

/**
 * Escapes a single CSV cell for RFC 4180 compliance and neutralizes leading
 * formula tokens (=, +, -, @, tab, CR) to mitigate spreadsheet formula injection (SEC-19).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  let text = String(value ?? '');
  if (LEADING_FORMULA_RE.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsvLine(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',');
}
