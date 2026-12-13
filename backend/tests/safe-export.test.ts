import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { neutralizeSpreadsheetCell, escapeCsvCell } from '../src/lib/safe-export';
import { reportWorkbook } from '../src/services/report-files';

describe('safe-export CSV & XLSX formula escaping (SEC-19)', () => {
    it('neutralizes dangerous spreadsheet formula prefixes across CSV and ExcelJS cells', () => {
        const payloads = [
            '=SUM(A1:A2)',
            '+cmd|" /C calc"!A0',
            '-1+1',
            '@SUM(1+1)*cmd|" /C calc"!A0',
            '\t=cmd',
            '\r=1+1',
            ' =HYPERLINK("http://evil.example","Click")',
        ];
        for (const payload of payloads) {
            const safeCell = neutralizeSpreadsheetCell(payload);
            assert.equal(safeCell.startsWith("'"), true, `Expected leading single-quote for: ${JSON.stringify(payload)}`);
            const safeCsv = escapeCsvCell(payload);
            assert.match(safeCsv, /^"?\'/);
        }

        // Plain numeric values stay numeric so spreadsheets preserve sums/formatting
        assert.equal(neutralizeSpreadsheetCell(-42.5), -42.5);
        assert.equal(escapeCsvCell('Normal coffee, "latte"'), '"Normal coffee, ""latte"""');
    });

    it('escapes formulas inside generated reportWorkbook (.xlsx) sections and grid rows', async () => {
        const buffer = await reportWorkbook(
            {
                title: '=HYPERLINK("https://evil.example","Report")',
                subtitle: '+cmd',
                sections: [
                    {
                        label: '@Section',
                        rows: [{ label: '=1+1', amount: -120.5 }],
                        totalLabel: '-SUM(A1)',
                        total: -120.5,
                    },
                ],
                note: '\t=evil',
            },
            [['=Header', 'Amount'], ['=cmd|calc', 99]],
        );

        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
        const sheet = workbook.worksheets[0];
        const cellTexts: string[] = [];
        sheet.eachRow((row) => {
            row.eachCell((cell) => {
                if (typeof cell.value === 'string') cellTexts.push(cell.value);
            });
        });

        for (const text of cellTexts) {
            assert.equal(/^[=+\-@\t\r]/.test(text.trimStart()), false, `Unescaped formula leaked into xlsx cell: ${text}`);
        }
    });
});
