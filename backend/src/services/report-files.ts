import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma';
import { neutralizeSpreadsheetCell, safeWorksheetName } from '../lib/safe-export';

/**
 * Downloadable spreadsheets: a formatted report export and the account-import
 * template. Both are written with exceljs so the file opens with real styles,
 * number formats and dropdown lists instead of a plain text grid.
 */

const ACCENT = 'FF1A8CF0';
const INK = 'FF0F172A';
const BAND = 'FFE8F1FB';
const HAIRLINE = 'FFD7DEE8';
const MUTED = 'FF64748B';

export interface ReportSheetRow {
    label: string;
    amount: number | null;
}

export interface ReportSheetSection {
    label: string;
    rows: ReportSheetRow[];
    totalLabel?: string;
    total?: number | null;
}

export interface ReportSheet {
    title: string;
    subtitle: string;
    columns?: [string, string];
    sections: ReportSheetSection[];
    note?: string;
}

const money = '#,##0.00';

/** When the UI sends a plain grid, it becomes one banded table instead of sections. */
type TableRows = (string | number)[][] | undefined;

const writeTable = (page: ExcelJS.Worksheet, rows: NonNullable<TableRows>): number => {
    if (!rows.length) return 4;
    const [header, ...body] = rows;
    const headerRow = page.getRow(4);
    headerRow.values = header.map((cell) => neutralizeSpreadsheetCell(String(cell)));
    styleHeaderRow(headerRow);
    let cursor = 5;
    for (const row of body) {
        const line = page.getRow(cursor);
        row.forEach((cell, index) => {
            const target = line.getCell(index + 1);
            if (typeof cell === 'number') {
                target.value = cell;
                target.numFmt = money;
                target.alignment = { horizontal: 'right' };
            } else {
                target.value = neutralizeSpreadsheetCell(cell);
            }
            target.border = { bottom: { style: 'hair', color: { argb: HAIRLINE } } };
        });
        cursor += 1;
    }
    return cursor + 1;
};

const styleHeaderRow = (row: ExcelJS.Row) => {
    row.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
        cell.alignment = { vertical: 'middle' };
        cell.border = { bottom: { style: 'thin', color: { argb: ACCENT } } };
    });
    row.height = 22;
};

/** A report as an .xlsx: title block, one banded block per statement section. */
export async function reportWorkbook(sheet: ReportSheet, rows?: TableRows): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'fynd.money';
    workbook.created = new Date();
    const page = workbook.addWorksheet(safeWorksheetName(sheet.title), {
        views: [{ state: 'frozen', ySplit: 3 }],
        pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.6, right: 0.6, top: 0.7, bottom: 0.7, header: 0.3, footer: 0.3 } },
    });
    page.columns = [{ width: 46 }, { width: 20 }];

    const title = page.getCell('A1');
    title.value = neutralizeSpreadsheetCell(sheet.title);
    title.font = { bold: true, size: 18, color: { argb: INK } };
    title.alignment = { vertical: 'middle' };
    page.mergeCells('A1:B1');
    page.getRow(1).height = 30;

    const subtitle = page.getCell('A2');
    subtitle.value = neutralizeSpreadsheetCell(sheet.subtitle);
    subtitle.font = { size: 11, color: { argb: MUTED } };
    page.mergeCells('A2:B2');

    page.getCell('A3').border = { bottom: { style: 'medium', color: { argb: ACCENT } } };
    page.getCell('B3').border = { bottom: { style: 'medium', color: { argb: ACCENT } } };

    const safeLeftHeader = neutralizeSpreadsheetCell(sheet.columns?.[0] ?? 'Account');
    const safeRightHeader = neutralizeSpreadsheetCell(sheet.columns?.[1] ?? 'Amount (INR)');
    const safeTitleForFooter = safeWorksheetName(sheet.title, 'Report');
    const finalize = async (noteCursor: number) => {
        if (sheet.note) {
            const note = page.getRow(noteCursor);
            note.getCell(1).value = neutralizeSpreadsheetCell(sheet.note);
            note.getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };
            page.mergeCells(`A${noteCursor}:B${noteCursor}`);
        }
        page.headerFooter.oddFooter = `&L${safeLeftHeader} · ${safeTitleForFooter}&RPage &P of &N`;
        const buffer = await workbook.xlsx.writeBuffer();
        return Buffer.from(buffer as ArrayBuffer);
    };

    if (rows?.length) {
        const noteRow = writeTable(page, rows);
        return finalize(noteRow);
    }
    let cursor = 4;

    for (const section of sheet.sections) {
        const band = page.getRow(cursor);
        band.getCell(1).value = neutralizeSpreadsheetCell(section.label);
        band.getCell(2).value = safeRightHeader;
        band.getCell(1).font = { bold: true, size: 11, color: { argb: INK } };
        band.getCell(2).font = { bold: true, size: 11, color: { argb: INK } };
        band.eachCell((cell) => {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
            cell.alignment = { vertical: 'middle' };
        });
        band.getCell(1).alignment = { vertical: 'middle' };
        band.height = 20;
        cursor += 1;

        for (const row of section.rows) {
            const line = page.getRow(cursor);
            line.getCell(1).value = neutralizeSpreadsheetCell(row.label);
            line.getCell(1).alignment = { indent: 1, vertical: 'middle' };
            if (row.amount !== null) {
                const cell = line.getCell(2);
                cell.value = row.amount;
                cell.numFmt = money;
                cell.alignment = { horizontal: 'right' };
            }
            line.getCell(1).border = { bottom: { style: 'hair', color: { argb: HAIRLINE } } };
            line.getCell(2).border = { bottom: { style: 'hair', color: { argb: HAIRLINE } } };
            cursor += 1;
        }

        if (section.totalLabel) {
            const total = page.getRow(cursor);
            total.getCell(1).value = neutralizeSpreadsheetCell(section.totalLabel);
            if (section.total !== undefined && section.total !== null) {
                total.getCell(2).value = section.total;
                total.getCell(2).numFmt = money;
                total.getCell(2).alignment = { horizontal: 'right' };
            }
            total.eachCell((cell) => {
                cell.font = { bold: true, color: { argb: INK } };
                cell.border = { top: { style: 'thin', color: { argb: INK } }, bottom: { style: 'double', color: { argb: INK } } };
            });
            cursor += 1;
        }

        cursor += 1;
    }

    return finalize(cursor);
}

export const IMPORT_GROUPS = ['Asset', 'Liability', 'Income', 'Expense', 'Equity'];
export const IMPORT_KINDS = ['Bank', 'Cash', 'Wallet', 'Credit card', 'Loan', 'Investment', 'Mutual fund', 'Other'];
export const IMPORT_TEMPLATE_ROWS = 200;

/**
 * The account-import template: header row, a dropdown of the five groups, a
 * dropdown of the kinds and the user's own categories, and an opening balance
 * column. Options live on a hidden sheet and are wired up as named ranges,
 * because Excel only honours cross-sheet validation through a name.
 */
export async function accountsTemplate(userId: string): Promise<Buffer> {
    const categories = await prisma.account.findMany({
        where: { userId, type: { in: ['INCOME', 'EXPENSE'] } },
        select: { name: true },
        orderBy: { name: 'asc' },
        take: 120,
    });

    const kinds = [...new Set([...IMPORT_KINDS, ...categories.map((category) => category.name)])];

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'fynd.money';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Accounts', {
        views: [{ state: 'frozen', ySplit: 4 }],
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
    });
    sheet.columns = [{ width: 34 }, { width: 16 }, { width: 26 }, { width: 20 }];

    const title = sheet.getCell('A1');
    title.value = 'Account import template';
    title.font = { bold: true, size: 16, color: { argb: INK } };
    sheet.mergeCells('A1:D1');
    sheet.getRow(1).height = 28;

    const help = sheet.getCell('A2');
    help.value = `One account per row. Group: ${IMPORT_GROUPS.join(', ')}. Type: pick from the list — for income and expense rows this is the category the account belongs to. Opening balance is optional.`;
    help.font = { size: 10, color: { argb: MUTED } };
    help.alignment = { wrapText: true, vertical: 'top' };
    sheet.mergeCells('A2:D2');
    sheet.getRow(2).height = 32;

    const headers = sheet.getRow(4);
    headers.getCell(1).value = 'Name';
    headers.getCell(2).value = 'Group';
    headers.getCell(3).value = 'Type';
    headers.getCell(4).value = 'Opening balance';
    styleHeaderRow(headers);

    const lastRow = 4 + IMPORT_TEMPLATE_ROWS;
    for (let row = 5; row <= lastRow; row += 1) {
        sheet.getCell(`D${row}`).numFmt = money;
    }

    const lists = workbook.addWorksheet('Lists', { state: 'hidden' });
    lists.getCell('A1').value = 'Group';
    lists.getCell('B1').value = 'Type';
    IMPORT_GROUPS.forEach((group, index) => {
        lists.getCell(`A${index + 2}`).value = group;
    });
    kinds.forEach((kind, index) => {
        lists.getCell(`B${index + 2}`).value = neutralizeSpreadsheetCell(kind);
    });
    lists.getColumn(1).width = 18;
    lists.getColumn(2).width = 30;

    workbook.definedNames.add(`Lists!$A$2:$A$${IMPORT_GROUPS.length + 1}`, 'AccountGroups');
    workbook.definedNames.add(`Lists!$B$2:$B$${kinds.length + 1}`, 'AccountKinds');

    const groupValidation = {
        type: 'list' as const,
        allowBlank: false,
        formulae: ['AccountGroups'],
        showErrorMessage: true,
        errorTitle: 'Pick a group',
        error: `Use one of: ${IMPORT_GROUPS.join(', ')}.`,
    };
    const kindValidation = {
        type: 'list' as const,
        allowBlank: true,
        formulae: ['AccountKinds'],
        showErrorMessage: false,
    };
    for (let row = 5; row <= lastRow; row += 1) {
        sheet.getCell(`B${row}`).dataValidation = groupValidation;
        sheet.getCell(`C${row}`).dataValidation = kindValidation;
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
}
