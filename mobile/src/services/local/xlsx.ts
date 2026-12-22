/**
 * Pure-TypeScript, zero-dependency `.xlsx` reader for offline local mode.
 *
 * Works identically on Hermes (iOS/Android), Expo Web, and Jest/Node without
 * native modules or Node's `zlib`. Enforces strict archive, decompression,
 * and worksheet bounds to defend against zip bombs and malformed spreadsheets.
 */

const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 128;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;
const MAX_ROWS = 5_000;
const MAX_COLS = 100;
const MAX_SHARED_STRINGS = 100_000;

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64ToBytes(input: string): Uint8Array {
    const clean = input.replace(/\s+/g, '');
    if (!clean) return new Uint8Array(0);
    if (clean.length * 0.75 > MAX_ARCHIVE_BYTES + 4) {
        throw new Error('Spreadsheet file is too large (max 8 MB).');
    }
    const lookup = new Int16Array(128).fill(-1);
    for (let i = 0; i < BASE64_CHARS.length; i += 1) lookup[BASE64_CHARS.charCodeAt(i)] = i;
    const len = clean.length;
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const out = new Uint8Array(Math.floor((len * 3) / 4) - padding);
    let outIdx = 0;
    for (let i = 0; i < len; i += 4) {
        const c0 = clean.charCodeAt(i);
        const c1 = clean.charCodeAt(i + 1);
        const c2 = clean.charCodeAt(i + 2);
        const c3 = clean.charCodeAt(i + 3);
        const b0 = c0 < 128 ? lookup[c0] : -1;
        const b1 = c1 < 128 ? lookup[c1] : -1;
        const b2 = c2 === 61 ? 0 : c2 < 128 ? lookup[c2] : -1;
        const b3 = c3 === 61 ? 0 : c3 < 128 ? lookup[c3] : -1;
        if (b0 < 0 || b1 < 0 || b2 < 0 || b3 < 0) {
            throw new Error('Invalid base64 data in spreadsheet file.');
        }
        const n = (b0 << 18) | (b1 << 12) | (b2 << 6) | b3;
        if (outIdx < out.length) out[outIdx++] = (n >> 16) & 0xff;
        if (outIdx < out.length) out[outIdx++] = (n >> 8) & 0xff;
        if (outIdx < out.length) out[outIdx++] = n & 0xff;
    }
    return out;
}

function decodeUtf8(bytes: Uint8Array): string {
    if (typeof TextDecoder !== 'undefined') {
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    let out = '';
    for (let i = 0; i < bytes.length; ) {
        const b = bytes[i++];
        if (b < 0x80) out += String.fromCharCode(b);
        else if ((b & 0xe0) === 0xc0 && i < bytes.length) {
            out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
        } else if ((b & 0xf0) === 0xe0 && i + 1 < bytes.length) {
            const c = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
            out += String.fromCharCode(c);
        } else if ((b & 0xf8) === 0xf0 && i + 2 < bytes.length) {
            const cp =
                ((b & 0x07) << 18) |
                ((bytes[i++] & 0x3f) << 12) |
                ((bytes[i++] & 0x3f) << 6) |
                (bytes[i++] & 0x3f);
            const adj = cp - 0x10000;
            out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
        } else {
            out += '\ufffd';
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// RFC 1951 DEFLATE raw inflater (stored, fixed Huffman, dynamic Huffman)
// ---------------------------------------------------------------------------

interface HuffmanTree {
    counts: Int32Array;
    symbols: Int32Array;
    maxBits: number;
}

const MAX_BITS = 15;
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function buildHuffman(lengths: number[]): HuffmanTree {
    const counts = new Int32Array(MAX_BITS + 1);
    let maxBits = 0;
    for (let i = 0; i < lengths.length; i += 1) {
        const len = lengths[i];
        if (len > MAX_BITS) throw new Error('Invalid DEFLATE Huffman code length');
        counts[len] += 1;
        if (len > maxBits) maxBits = len;
    }
    const offsets = new Int32Array(MAX_BITS + 1);
    for (let bits = 1; bits < MAX_BITS; bits += 1) {
        offsets[bits + 1] = offsets[bits] + counts[bits];
    }
    const symbols = new Int32Array(lengths.length);
    for (let sym = 0; sym < lengths.length; sym += 1) {
        const len = lengths[sym];
        if (len !== 0) {
            symbols[offsets[len]++] = sym;
        }
    }
    return { counts, symbols, maxBits };
}

const FIXED_LIT_TREE = (() => {
    const lens: number[] = [];
    for (let i = 0; i <= 143; i += 1) lens.push(8);
    for (let i = 144; i <= 255; i += 1) lens.push(9);
    for (let i = 256; i <= 279; i += 1) lens.push(7);
    for (let i = 280; i <= 287; i += 1) lens.push(8);
    return buildHuffman(lens);
})();

const FIXED_DIST_TREE = buildHuffman(new Array(32).fill(5));

function inflateRaw(data: Uint8Array, maxOutBytes: number): Uint8Array {
    let bytePos = 0;
    let bitBuf = 0;
    let bitCount = 0;

    const readBits = (n: number): number => {
        while (bitCount < n) {
            if (bytePos >= data.length) throw new Error('Unexpected end of compressed spreadsheet data');
            bitBuf |= data[bytePos++] << bitCount;
            bitCount += 8;
        }
        const val = bitBuf & ((1 << n) - 1);
        bitBuf >>>= n;
        bitCount -= n;
        return val;
    };

    const alignByte = () => {
        bitBuf = 0;
        bitCount = 0;
    };

    const decodeSymbol = (tree: HuffmanTree): number => {
        let code = 0;
        let first = 0;
        let index = 0;
        for (let len = 1; len <= tree.maxBits; len += 1) {
            code |= readBits(1);
            const count = tree.counts[len];
            if (code - count < first) {
                return tree.symbols[index + (code - first)];
            }
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        throw new Error('Corrupt DEFLATE Huffman stream');
    };

    const chunks: Uint8Array[] = [];
    let out = new Uint8Array(Math.min(Math.max(data.length * 2, 1024), maxOutBytes));
    let outLen = 0;
    let totalLen = 0;

    const ensureOut = (extra: number) => {
        if (totalLen + extra > maxOutBytes) {
            throw new Error('Spreadsheet expands beyond allowed size limit.');
        }
        if (outLen + extra <= out.length) return;
        chunks.push(out.subarray(0, outLen));
        totalLen += outLen;
        outLen = 0;
        const nextSize = Math.min(Math.max(out.length * 2, extra, 4096), maxOutBytes - totalLen);
        out = new Uint8Array(nextSize);
    };

    const pushByte = (b: number) => {
        if (outLen >= out.length) ensureOut(1);
        out[outLen++] = b;
    };

    // Keep a 32 KiB sliding window for cross-chunk back-references.
    const window = new Uint8Array(32768);
    let winPos = 0;
    const emitByte = (b: number) => {
        window[winPos] = b;
        winPos = (winPos + 1) & 32767;
        pushByte(b);
    };

    let bfinal = 0;
    while (bfinal === 0) {
        bfinal = readBits(1);
        const btype = readBits(2);
        if (btype === 0) {
            alignByte();
            if (bytePos + 4 > data.length) throw new Error('Truncated stored DEFLATE block');
            const len = data[bytePos] | (data[bytePos + 1] << 8);
            const nlen = data[bytePos + 2] | (data[bytePos + 3] << 8);
            bytePos += 4;
            if ((len ^ 0xffff) !== nlen) throw new Error('Invalid stored DEFLATE block header');
            if (bytePos + len > data.length) throw new Error('Truncated stored DEFLATE payload');
            ensureOut(len);
            for (let i = 0; i < len; i += 1) emitByte(data[bytePos++]);
        } else if (btype === 1 || btype === 2) {
            let litTree = FIXED_LIT_TREE;
            let distTree = FIXED_DIST_TREE;
            if (btype === 2) {
                const hlit = readBits(5) + 257;
                const hdist = readBits(5) + 1;
                const hclen = readBits(4) + 4;
                if (hlit > 286 || hdist > 30) throw new Error('Invalid dynamic Huffman table header');
                const codeLens = new Array(19).fill(0);
                for (let i = 0; i < hclen; i += 1) codeLens[CODE_LEN_ORDER[i]] = readBits(3);
                const clTree = buildHuffman(codeLens);
                const combined: number[] = [];
                while (combined.length < hlit + hdist) {
                    const sym = decodeSymbol(clTree);
                    if (sym < 16) {
                        combined.push(sym);
                    } else if (sym === 16) {
                        if (combined.length === 0) throw new Error('Invalid Huffman repeat symbol');
                        const prev = combined[combined.length - 1];
                        const rep = readBits(2) + 3;
                        for (let r = 0; r < rep; r += 1) combined.push(prev);
                    } else if (sym === 17) {
                        const rep = readBits(3) + 3;
                        for (let r = 0; r < rep; r += 1) combined.push(0);
                    } else if (sym === 18) {
                        const rep = readBits(7) + 11;
                        for (let r = 0; r < rep; r += 1) combined.push(0);
                    } else {
                        throw new Error('Invalid Huffman code-length symbol');
                    }
                }
                if (combined.length > hlit + hdist) throw new Error('Huffman table length overflow');
                litTree = buildHuffman(combined.slice(0, hlit));
                distTree = buildHuffman(combined.slice(hlit));
            }

            while (true) {
                const sym = decodeSymbol(litTree);
                if (sym < 256) {
                    if (totalLen + outLen + 1 > maxOutBytes) {
                        throw new Error('Spreadsheet expands beyond allowed size limit.');
                    }
                    emitByte(sym);
                } else if (sym === 256) {
                    break;
                } else {
                    const lenIdx = sym - 257;
                    if (lenIdx < 0 || lenIdx >= LEN_BASE.length) throw new Error('Invalid DEFLATE length symbol');
                    const length = LEN_BASE[lenIdx] + (LEN_EXTRA[lenIdx] ? readBits(LEN_EXTRA[lenIdx]) : 0);
                    const distSym = decodeSymbol(distTree);
                    if (distSym < 0 || distSym >= DIST_BASE.length) throw new Error('Invalid DEFLATE distance symbol');
                    const distance = DIST_BASE[distSym] + (DIST_EXTRA[distSym] ? readBits(DIST_EXTRA[distSym]) : 0);
                    if (totalLen + outLen + length > maxOutBytes) {
                        throw new Error('Spreadsheet expands beyond allowed size limit.');
                    }
                    for (let i = 0; i < length; i += 1) {
                        const srcByte = window[(winPos - distance) & 32767];
                        emitByte(srcByte);
                    }
                }
            }
        } else {
            throw new Error('Unsupported DEFLATE block type');
        }
    }

    chunks.push(out.subarray(0, outLen));
    totalLen += outLen;
    const result = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
}

// ---------------------------------------------------------------------------
// Bounded ZIP reader
// ---------------------------------------------------------------------------

function readU16(buf: Uint8Array, pos: number): number {
    return buf[pos] | (buf[pos + 1] << 8);
}

function readU32(buf: Uint8Array, pos: number): number {
    return (buf[pos] | (buf[pos + 1] << 8) | (buf[pos + 2] << 16) | (buf[pos + 3] << 24)) >>> 0;
}

function unzipEntries(archive: Uint8Array): Map<string, Uint8Array> {
    if (archive.length > MAX_ARCHIVE_BYTES) {
        throw new Error('Spreadsheet file is too large (max 8 MB).');
    }
    if (archive.length < 22) {
        throw new Error('That file does not look like a valid .xlsx spreadsheet.');
    }

    let eocdOffset = -1;
    const minOffset = Math.max(0, archive.length - 65557);
    for (let i = archive.length - 22; i >= minOffset; i -= 1) {
        if (readU32(archive, i) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) {
        throw new Error('That file does not look like a valid .xlsx spreadsheet.');
    }

    const totalEntries = readU16(archive, eocdOffset + 10);
    const cdOffset = readU32(archive, eocdOffset + 16);
    if (totalEntries > MAX_ENTRIES) {
        throw new Error('Spreadsheet archive contains too many entries.');
    }

    const entries = new Map<string, Uint8Array>();
    let totalUncompressed = 0;
    let cursor = cdOffset;

    for (let i = 0; i < totalEntries; i += 1) {
        if (cursor + 46 > archive.length || readU32(archive, cursor) !== 0x02014b50) {
            throw new Error('Corrupt .xlsx archive central directory.');
        }
        const method = readU16(archive, cursor + 10);
        const compressedSize = readU32(archive, cursor + 20);
        const uncompressedSize = readU32(archive, cursor + 24);
        const nameLen = readU16(archive, cursor + 28);
        const extraLen = readU16(archive, cursor + 30);
        const commentLen = readU16(archive, cursor + 32);
        const localOffset = readU32(archive, cursor + 42);
        const name = decodeUtf8(archive.subarray(cursor + 46, cursor + 46 + nameLen));
        cursor += 46 + nameLen + extraLen + commentLen;

        // Only inflate entries needed for reading cell values from the first worksheet.
        const wanted =
            name === 'xl/sharedStrings.xml' ||
            name === 'xl/workbook.xml' ||
            name === 'xl/_rels/workbook.xml.rels' ||
            /^xl\/worksheets\/sheet\d+\.xml$/i.test(name);
        if (!wanted) continue;

        if (uncompressedSize > MAX_ENTRY_BYTES || totalUncompressed + uncompressedSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
            throw new Error('Spreadsheet expands beyond allowed size limit.');
        }
        if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO) {
            throw new Error('Spreadsheet compression ratio exceeds safe limit.');
        }
        if (localOffset + 30 > archive.length || readU32(archive, localOffset) !== 0x04034b50) {
            throw new Error('Corrupt .xlsx local file header.');
        }
        const localNameLen = readU16(archive, localOffset + 26);
        const localExtraLen = readU16(archive, localOffset + 28);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > archive.length) {
            throw new Error('Truncated .xlsx archive entry.');
        }
        const slice = archive.subarray(dataStart, dataEnd);

        let content: Uint8Array;
        if (method === 0) {
            content = slice;
        } else if (method === 8) {
            content = inflateRaw(slice, Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_UNCOMPRESSED_BYTES - totalUncompressed));
        } else {
            throw new Error(`Unsupported .xlsx compression method (${method}).`);
        }

        totalUncompressed += content.length;
        if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
            throw new Error('Spreadsheet expands beyond allowed size limit.');
        }
        entries.set(name, content);
    }

    return entries;
}

// ---------------------------------------------------------------------------
// Minimal XML parser for Excel sharedStrings + worksheet rows
// ---------------------------------------------------------------------------

const MAX_DECODED_CSV_CHARS = 8_000_000;

function decodeXmlEntities(text: string): string {
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
        if (entity === 'amp') return '&';
        if (entity === 'lt') return '<';
        if (entity === 'gt') return '>';
        if (entity === 'quot') return '"';
        if (entity === 'apos') return "'";
        if (entity.startsWith('#x')) {
            const cp = parseInt(entity.slice(2), 16);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
        }
        if (entity.startsWith('#')) {
            const cp = parseInt(entity.slice(1), 10);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
        }
        return match;
    });
}

function parseSharedStrings(xml: string): string[] {
    const strings: string[] = [];
    const siRegex = /<si\b[^<>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(xml)) !== null) {
        if (strings.length >= MAX_SHARED_STRINGS) {
            throw new Error(`Spreadsheet has too many shared strings (max ${MAX_SHARED_STRINGS}).`);
        }
        const inner = siMatch[1];
        const tRegex = /<t\b[^<>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        let combined = '';
        while ((tMatch = tRegex.exec(inner)) !== null) {
            combined += decodeXmlEntities(tMatch[1]);
        }
        strings.push(combined);
    }
    return strings;
}

function colRefToIndex(ref: string): number {
    const letters = ref.match(/^[A-Za-z]+/)?.[0].toUpperCase();
    if (!letters) return -1;
    let idx = 0;
    for (let i = 0; i < letters.length; i += 1) {
        idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
}

function normalizeScientificNumeric(raw: string): string {
    const trimmed = raw.trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+$/.test(trimmed)) return trimmed;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return trimmed;
    const abs = Math.abs(num);
    if (abs >= 1e20) return trimmed;
    if (Number.isInteger(num)) return String(num);
    return num.toFixed(6).replace(/\.?0+$/, '');
}

function maybeExcelDate(value: string, isDateHeader: boolean, use1904Epoch: boolean): string {
    if (!isDateHeader) return value;
    const num = Number(value);
    if (!Number.isFinite(num) || num < (use1904Epoch ? 18_000 : 20_000) || num > 80_000) return value;
    // Excel 1900 epoch uses 1899-12-30 (accounts for Excel's 1900 leap-year bug);
    // Excel 1904 (Mac) epoch starts at 1904-01-01.
    const epochMs = use1904Epoch ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const ms = epochMs + Math.round(num * 86_400_000);
    return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Linear-time XML element scanner for `<row>` and `<c>` tags.
 * Immune to ReDoS on unclosed tags and keeps self-closing `<c r="A2"/>`
 * cells from ever consuming the next cell.
 */
function forEachXmlElement(
    xml: string,
    tagName: string,
    visitor: (attrs: string, body: string) => void,
): void {
    const openToken = `<${tagName}`;
    const closeToken = `</${tagName}>`;
    let cursor = 0;
    while (cursor < xml.length) {
        const start = xml.indexOf(openToken, cursor);
        if (start === -1) break;
        const afterName = xml[start + openToken.length];
        if (afterName !== undefined && afterName !== '>' && afterName !== '/' && !/\s/.test(afterName)) {
            cursor = start + openToken.length;
            continue;
        }
        const tagEnd = xml.indexOf('>', start + openToken.length);
        if (tagEnd === -1) break;
        const nextOpen = xml.indexOf(openToken, start + openToken.length);
        const selfClosing = xml[tagEnd - 1] === '/';
        const attrsEnd = selfClosing ? tagEnd - 1 : tagEnd;
        const attrs = xml.slice(start + openToken.length, attrsEnd);
        if (selfClosing) {
            visitor(attrs, '');
            cursor = tagEnd + 1;
            continue;
        }
        const closeIdx = xml.indexOf(closeToken, tagEnd + 1);
        if (closeIdx === -1 || (nextOpen !== -1 && nextOpen < closeIdx && (xml[nextOpen + openToken.length] === '>' || xml[nextOpen + openToken.length] === '/' || /\s/.test(xml[nextOpen + openToken.length] ?? '')))) {
            // Malformed/unclosed element: advance past this opening tag without quadratic rescanning.
            cursor = tagEnd + 1;
            continue;
        }
        visitor(attrs, xml.slice(tagEnd + 1, closeIdx));
        cursor = closeIdx + closeToken.length;
    }
}

function parseWorksheetXml(xml: string, sharedStrings: string[], use1904Epoch: boolean): string[][] {
    const rows: string[][] = [];
    let dateCols = new Set<number>();
    let totalDecodedChars = 0;

    forEachXmlElement(xml, 'row', (_rowAttrs, rowBody) => {
        const cells: string[] = [];
        let fallbackCol = 0;

        forEachXmlElement(rowBody, 'c', (attrs, body) => {
            const ref = attrs.match(/\br="([^"]+)"/)?.[1] ?? '';
            const colIdx = ref ? colRefToIndex(ref) : fallbackCol;
            if (colIdx < 0) return;
            if (colIdx >= MAX_COLS) {
                throw new Error(`Spreadsheet exceeds maximum column limit (${MAX_COLS}).`);
            }
            fallbackCol = colIdx + 1;
            const cellType = attrs.match(/\bt="([^"]+)"/)?.[1] ?? '';

            let value = '';
            if (cellType === 'inlineStr') {
                const tRegex = /<t\b[^<>]*>([\s\S]*?)<\/t>/g;
                let tm: RegExpExecArray | null;
                while ((tm = tRegex.exec(body)) !== null) value += decodeXmlEntities(tm[1]);
            } else {
                const vMatch = body.match(/<v\b[^<>]*>([\s\S]*?)<\/v>/);
                const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
                if (cellType === 's') {
                    const idx = Number(rawVal);
                    value = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
                } else if (cellType === 'b') {
                    value = rawVal === '1' ? 'true' : 'false';
                } else {
                    value = normalizeScientificNumeric(rawVal);
                }
            }

            const finalVal = maybeExcelDate(value.trim(), rows.length > 0 && dateCols.has(colIdx), use1904Epoch);
            totalDecodedChars += finalVal.length + 1;
            if (totalDecodedChars > MAX_DECODED_CSV_CHARS) {
                throw new Error('Spreadsheet expands beyond allowed text size limit.');
            }
            while (cells.length < colIdx) cells.push('');
            cells[colIdx] = finalVal;
        });

        if (cells.some((c) => c !== '')) {
            if (rows.length >= MAX_ROWS) {
                throw new Error(`Spreadsheet exceeds maximum row limit (${MAX_ROWS}).`);
            }
            if (rows.length === 0) {
                dateCols = new Set(
                    cells
                        .map((h, i) => (/date|posted/i.test(h) ? i : -1))
                        .filter((i) => i >= 0),
                );
            }
            rows.push(cells);
        }
    });

    return rows;
}

function escapeCsvCell(value: string): string {
    if (/[",\r\n]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
}

function isDate1904Workbook(workbookXml: string): boolean {
    const match = workbookXml.match(/<workbookPr\b([^<>]*)\/?>/i);
    if (!match) return false;
    const attr = match[1].match(/\bdate1904="([^"]+)"/i)?.[1]?.trim().toLowerCase();
    return attr === '1' || attr === 'true';
}

function pickFirstSheetXml(entries: Map<string, Uint8Array>): Uint8Array {
    const wbBytes = entries.get('xl/workbook.xml');
    const relsBytes = entries.get('xl/_rels/workbook.xml.rels');
    if (wbBytes && relsBytes) {
        const wbXml = decodeUtf8(wbBytes);
        const relsXml = decodeUtf8(relsBytes);
        const firstSheetMatch = wbXml.match(/<sheet\b([^<>]*)\/?>/i);
        const rId = firstSheetMatch?.[1].match(/\br:id="([^"]+)"/i)?.[1];
        if (rId) {
            const relRegex = /<Relationship\b([^<>]*)\/?>/gi;
            let relMatch: RegExpExecArray | null;
            while ((relMatch = relRegex.exec(relsXml)) !== null) {
                const attrs = relMatch[1];
                if (attrs.match(/\bId="([^"]+)"/i)?.[1] !== rId) continue;
                const rawTarget = attrs.match(/\bTarget="([^"]+)"/i)?.[1];
                if (!rawTarget) break;
                const clean = rawTarget.replace(/^\/+/, '');
                const resolved = clean.startsWith('xl/') ? clean : `xl/${clean}`;
                const hit = entries.get(resolved);
                if (hit) return hit;
                break;
            }
        }
    }
    if (entries.has('xl/worksheets/sheet1.xml')) {
        return entries.get('xl/worksheets/sheet1.xml')!;
    }
    const sheets = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort();
    if (sheets.length === 0) {
        throw new Error('Could not find any worksheet inside the .xlsx file.');
    }
    return entries.get(sheets[0])!;
}

/** Parses an `.xlsx` byte buffer into a 2D array of cell strings (first sheet). */
export function parseXlsxRows(bytes: Uint8Array): string[][] {
    const entries = unzipEntries(bytes);
    const sharedXml = entries.get('xl/sharedStrings.xml');
    const sharedStrings = sharedXml ? parseSharedStrings(decodeUtf8(sharedXml)) : [];
    const wbBytes = entries.get('xl/workbook.xml');
    const use1904Epoch = wbBytes ? isDate1904Workbook(decodeUtf8(wbBytes)) : false;
    const sheetXml = decodeUtf8(pickFirstSheetXml(entries));
    return parseWorksheetXml(sheetXml, sharedStrings, use1904Epoch);
}

/** Converts an `.xlsx` byte buffer into RFC 4180 CSV text for the local CSV importer. */
export function xlsxBytesToCsv(bytes: Uint8Array): string {
    const rows = parseXlsxRows(bytes);
    let out = '';
    for (let i = 0; i < rows.length; i += 1) {
        if (i > 0) out += '\n';
        out += rows[i].map(escapeCsvCell).join(',');
        if (out.length > MAX_DECODED_CSV_CHARS) {
            throw new Error('Spreadsheet expands beyond allowed text size limit.');
        }
    }
    return out;
}
