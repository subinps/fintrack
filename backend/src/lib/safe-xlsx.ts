import zlib from 'node:zlib';
import ExcelJS from 'exceljs';

export const MAX_XLSX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
export const MAX_XLSX_ENTRIES = 200;
export const MAX_XLSX_COMPRESSION_RATIO = 200;
export const MAX_IMPORT_ROWS = 10_000;

/**
 * Validates an `.xlsx` buffer as a bounded ZIP archive by inspecting the Central Directory
 * and inflating compressed entries with an explicit `maxOutputLength` budget before handing
 * the buffer to ExcelJS (preventing zip-bomb / header-spoofing OOM attacks).
 */
export function assertSafeZipArchive(buffer: Buffer): void {
    if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
        throw new Error('Invalid XLSX archive.');
    }
    if (buffer.readUInt32LE(0) !== 0x04034b50) {
        throw new Error('Invalid XLSX archive header.');
    }

    // Locate End of Central Directory (PK\x05\x06) within max comment window (64 KB + 22 bytes)
    // and ensure the comment ends exactly at EOF to prevent parser differentials.
    const minSearch = Math.max(0, buffer.length - 65557);
    let eocdOffset = -1;
    for (let pos = buffer.length - 22; pos >= minSearch; pos -= 1) {
        if (buffer.readUInt32LE(pos) === 0x06054b50) {
            const commentLength = buffer.readUInt16LE(pos + 20);
            if (pos + 22 + commentLength === buffer.length) {
                eocdOffset = pos;
                break;
            }
        }
    }
    if (eocdOffset === -1) {
        throw new Error('Invalid XLSX archive: missing end of central directory.');
    }

    const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

    if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
        throw new Error('ZIP64 spreadsheets exceed supported size limits.');
    }
    if (totalEntries === 0 || totalEntries > MAX_XLSX_ENTRIES) {
        throw new Error(`Spreadsheet entry count (${totalEntries}) exceeds limit (${MAX_XLSX_ENTRIES}).`);
    }
    if (cdOffset + cdSize > buffer.length || cdOffset + cdSize > eocdOffset) {
        throw new Error('Corrupt XLSX central directory bounds.');
    }

    let cursor = cdOffset;
    let totalUncompressed = 0;
    const seenNames = new Set<string>();

    for (let index = 0; index < totalEntries; index += 1) {
        if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
            throw new Error('Corrupt XLSX central directory entry.');
        }

        const flags = buffer.readUInt16LE(cursor + 8);
        const method = buffer.readUInt16LE(cursor + 10);
        const compressedSize = buffer.readUInt32LE(cursor + 20);
        const declaredUncompressed = buffer.readUInt32LE(cursor + 24);
        const nameLen = buffer.readUInt16LE(cursor + 28);
        const extraLen = buffer.readUInt16LE(cursor + 30);
        const commentLen = buffer.readUInt16LE(cursor + 32);
        const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

        if (cursor + 46 + nameLen > buffer.length) {
            throw new Error('Corrupt XLSX central directory filename bounds.');
        }
        const entryName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
        if (seenNames.has(entryName)) {
            throw new Error('Duplicate archive entry detected in XLSX file.');
        }
        seenNames.add(entryName);

        if ((flags & 1) !== 0) {
            throw new Error('Encrypted XLSX files are not supported.');
        }
        if (method !== 0 && method !== 8) {
            throw new Error(`Unsupported XLSX compression method (${method}).`);
        }
        if (declaredUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
            throw new Error('Spreadsheet entry exceeds uncompressed size limit (20 MB).');
        }
        if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            throw new Error('Corrupt XLSX local file header.');
        }

        const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > buffer.length) {
            throw new Error('Corrupt XLSX compressed entry bounds.');
        }

        const remainingBudget = MAX_XLSX_UNCOMPRESSED_BYTES - totalUncompressed;
        let actualUncompressed = 0;
        let content: Buffer;
        const slice = buffer.subarray(dataStart, dataEnd);

        if (method === 0) {
            actualUncompressed = slice.length;
            if (actualUncompressed > remainingBudget) {
                throw new Error('Spreadsheet uncompressed content exceeds limit (20 MB).');
            }
            content = slice;
        } else {
            try {
                content = zlib.inflateRawSync(slice, { maxOutputLength: remainingBudget });
                actualUncompressed = content.length;
            } catch (error) {
                const code = (error as NodeJS.ErrnoException)?.code;
                if (code === 'ERR_BUFFER_TOO_LARGE' || /cannot create a buffer larger|buffer length/i.test(String(error))) {
                    throw new Error('Spreadsheet uncompressed content exceeds limit (20 MB).');
                }
                throw new Error('Corrupt deflated stream in XLSX archive.');
            }
        }

        if (actualUncompressed !== declaredUncompressed) {
            throw new Error('Corrupt XLSX archive: entry size mismatch.');
        }

        if (/\.(xml|rels)$/i.test(entryName)) {
            const text = content.toString('utf8');
            if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) {
                throw new Error('Unsafe XML declarations are not permitted in XLSX files.');
            }
        }

        totalUncompressed += actualUncompressed;
        if (totalUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
            throw new Error('Spreadsheet uncompressed content exceeds limit (20 MB).');
        }

        cursor += 46 + nameLen + extraLen + commentLen;
    }

    if (totalUncompressed > 1024 * 1024 && totalUncompressed / Math.max(1, buffer.length) > MAX_XLSX_COMPRESSION_RATIO) {
        throw new Error('Spreadsheet compression ratio exceeds safe limit.');
    }
}

/** Validates ZIP/uncompressed bounds before loading an `.xlsx` workbook via ExcelJS. */
export async function loadSafeWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
    assertSafeZipArchive(buffer);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    return workbook;
}
