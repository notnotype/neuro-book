/**
 * 起点 PC 书库动态数字反爬字体（`qd_anti_spider/*.ttf`）零原生依赖解码器（radar.data-layer 输出 9）。
 *
 * 起点每次渲染 PC 书库页会生成一套随机码点（常落在西夏文区 `U+17000..18D8F` 或私用区）映射 `0..9` 与 `.`，
 * 但其 TrueType `post` v2.0 表保留了标准字形名（`zero..nine`、`period`）。
 * 本模块直接解析 SFNT 表目录、`cmap`（Format 4 / 12）与 `post` v2.0，对 `cmap` 展开规模与表边界设硬上限，
 * 并在无法解码时返回 `null`，确保西夏文或私用区密文绝不混入入库文本。
 */

import {TextDecoder as NodeTextDecoder} from "node:util";

const QIDIAN_FONT_HOST = "qdfepccdn.qidian.com";
const QIDIAN_FONT_PATH_RE = /^\/gtimg\/qd_anti_spider\/([A-Za-z0-9]+)\.ttf$/u;
export const QIDIAN_FONT_MAX_BYTES = 2 * 1024 * 1024;
export const CMAP_MAX_ENTRIES = 70_000;

/** 反爬密文常见码点区段：基本面私用区、西夏文区及辅助平面私用区。 */
const CIPHER_CODEPOINTS_RE = /[\uE000-\uF8FF\u{17000}-\u{18D8F}\u{F0000}-\u{10FFFF}]/gu;

const GLYPH_NAME_TO_DIGIT: Readonly<Record<string, string>> = {
    zero: "0",
    one: "1",
    two: "2",
    three: "3",
    four: "4",
    five: "5",
    six: "6",
    seven: "7",
    eight: "8",
    nine: "9",
    period: ".",
};

/** Apple TrueType `post` v2.0 标准 Macintosh 字形顺序表中数字与小数点的固定下标。 */
const MAC_STANDARD_DIGIT_GLYPHS: Readonly<Record<number, string>> = {
    17: "period",
    19: "zero",
    20: "one",
    21: "two",
    22: "three",
    23: "four",
    24: "five",
    25: "six",
    26: "seven",
    27: "eight",
    28: "nine",
};

export function containsCipherCodepoints(text: string): boolean {
    CIPHER_CODEPOINTS_RE.lastIndex = 0;
    return CIPHER_CODEPOINTS_RE.test(text);
}

export function stripCipherCodepoints(text: string): string {
    return text.replace(CIPHER_CODEPOINTS_RE, "").replace(/\s+/gu, " ").trim();
}

export function isAllowedQidianFontUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" && parsed.hostname === QIDIAN_FONT_HOST && QIDIAN_FONT_PATH_RE.test(parsed.pathname);
    } catch {
        return false;
    }
}

/**
 * 解析 SFNT（TrueType / OpenType）`cmap` 表（支持 Format 4 与 Format 12），返回 `Map<codepoint, glyphId>`。
 * 番茄 WOFF1 与起点 TTF 共用此解析函数。
 */
export function parseSfntCmapTable(cmap: Uint8Array, maxEntries: number = CMAP_MAX_ENTRIES): Map<number, number> {
    if (cmap.byteLength < 4) throw new Error("cmap table is truncated");
    const view = new DataView(cmap.buffer, cmap.byteOffset, cmap.byteLength);
    const numTables = view.getUint16(2, false);
    if (4 + numTables * 8 > cmap.byteLength) throw new Error("cmap encoding records exceed table bounds");

    const mapping = new Map<number, number>();
    const put = (codepoint: number, glyphId: number): void => {
        if (glyphId > 0 && !mapping.has(codepoint)) {
            mapping.set(codepoint, glyphId);
            if (mapping.size > maxEntries) {
                throw new Error(`cmap entry count exceeded safety limit (${String(maxEntries)})`);
            }
        }
    };

    for (let i = 0; i < numTables; i += 1) {
        const recordOffset = 4 + i * 8;
        const subOffset = view.getUint32(recordOffset + 4, false);
        if (subOffset + 4 > cmap.byteLength) throw new Error("cmap subtable offset out of bounds");
        const format = view.getUint16(subOffset, false);

        if (format === 12) {
            if (subOffset + 16 > cmap.byteLength) throw new Error("cmap format 12 header truncated");
            const numGroups = view.getUint32(subOffset + 12, false);
            if (subOffset + 16 + numGroups * 12 > cmap.byteLength) {
                throw new Error("cmap format 12 groups exceed table bounds");
            }
            for (let g = 0; g < numGroups; g += 1) {
                const at = subOffset + 16 + g * 12;
                const startChar = view.getUint32(at, false);
                const endChar = view.getUint32(at + 4, false);
                const startGlyphId = view.getUint32(at + 8, false);
                if (endChar < startChar || endChar - startChar > maxEntries) {
                    throw new Error("cmap format 12 group range is invalid or oversized");
                }
                for (let cp = startChar; cp <= endChar; cp += 1) {
                    put(cp, startGlyphId + (cp - startChar));
                }
            }
        } else if (format === 4) {
            if (subOffset + 14 > cmap.byteLength) throw new Error("cmap format 4 header truncated");
            const segCountX2 = view.getUint16(subOffset + 6, false);
            if (segCountX2 % 2 !== 0) throw new Error("cmap format 4 segCountX2 must be even");
            const segCount = segCountX2 / 2;
            const endCodeAt = subOffset + 14;
            const startCodeAt = endCodeAt + segCountX2 + 2;
            const idDeltaAt = startCodeAt + segCountX2;
            const idRangeOffsetAt = idDeltaAt + segCountX2;
            if (idRangeOffsetAt + segCountX2 > cmap.byteLength) {
                throw new Error("cmap format 4 segment arrays exceed table bounds");
            }
            for (let s = 0; s < segCount; s += 1) {
                const endCode = view.getUint16(endCodeAt + s * 2, false);
                const startCode = view.getUint16(startCodeAt + s * 2, false);
                const idDelta = view.getInt16(idDeltaAt + s * 2, false);
                const idRangeOffset = view.getUint16(idRangeOffsetAt + s * 2, false);
                if (startCode === 0xffff && endCode === 0xffff) continue;
                if (endCode < startCode) throw new Error("cmap format 4 segment endCode < startCode");
                for (let cp = startCode; cp <= endCode; cp += 1) {
                    let gid = 0;
                    if (idRangeOffset === 0) {
                        gid = (cp + idDelta) & 0xffff;
                    } else {
                        const glyphIndexAt = idRangeOffsetAt + s * 2 + idRangeOffset + (cp - startCode) * 2;
                        if (glyphIndexAt + 2 > cmap.byteLength) {
                            throw new Error("cmap format 4 glyphIdArray offset out of bounds");
                        }
                        const rawGid = view.getUint16(glyphIndexAt, false);
                        if (rawGid !== 0) gid = (rawGid + idDelta) & 0xffff;
                    }
                    put(cp, gid);
                }
            }
        }
    }

    return mapping;
}

function readPostV2GlyphNames(post: Uint8Array): readonly string[] {
    if (post.byteLength < 34) throw new Error("post table is truncated");
    const view = new DataView(post.buffer, post.byteOffset, post.byteLength);
    const version = view.getUint32(0, false);
    if (version !== 0x00020000) {
        throw new Error(`unsupported post table version 0x${version.toString(16)}`);
    }
    const numGlyphs = view.getUint16(32, false);
    if (34 + numGlyphs * 2 > post.byteLength) {
        throw new Error("post v2.0 glyphNameIndex exceeds table bounds");
    }
    const indices: number[] = [];
    for (let i = 0; i < numGlyphs; i += 1) {
        indices.push(view.getUint16(34 + i * 2, false));
    }

    const customNames: string[] = [];
    let cursor = 34 + numGlyphs * 2;
    const latin1 = new NodeTextDecoder("latin1");
    while (cursor < post.byteLength) {
        const len = post[cursor]!;
        if (cursor + 1 + len > post.byteLength) break;
        customNames.push(latin1.decode(post.subarray(cursor + 1, cursor + 1 + len)));
        cursor += 1 + len;
    }

    return indices.map((idx) => (idx < 258 ? (MAC_STANDARD_DIGIT_GLYPHS[idx] ?? "") : (customNames[idx - 258] ?? "")));
}

/**
 * 解析起点 `qd_anti_spider` TrueType 字体字节，返回 `Map<码点, "0".."9" | ".">`；
 * 字体超限、表越界、缺 `cmap`/`post` 或不含数字字形时抛英文诊断错误。
 */
export function parseQidianAntiSpiderFont(fontBytes: Uint8Array): Map<number, string> {
    if (fontBytes.byteLength < 12) throw new Error("TrueType font buffer is too short");
    if (fontBytes.byteLength > QIDIAN_FONT_MAX_BYTES) {
        throw new Error(`TrueType font exceeds maximum allowed size (${String(QIDIAN_FONT_MAX_BYTES)} bytes)`);
    }
    const view = new DataView(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength);
    const sfntVersion = view.getUint32(0, false);
    if (sfntVersion !== 0x00010000 && sfntVersion !== 0x74727565 && sfntVersion !== 0x4f54544f) {
        throw new Error(`invalid SFNT magic 0x${sfntVersion.toString(16)}`);
    }
    const numTables = view.getUint16(4, false);
    if (12 + numTables * 16 > fontBytes.byteLength) {
        throw new Error("SFNT table directory exceeds font buffer");
    }

    let cmapTable: Uint8Array | null = null;
    let postTable: Uint8Array | null = null;
    const ascii = new NodeTextDecoder("latin1");
    for (let i = 0; i < numTables; i += 1) {
        const rec = 12 + i * 16;
        const tag = ascii.decode(fontBytes.subarray(rec, rec + 4));
        const offset = view.getUint32(rec + 8, false);
        const length = view.getUint32(rec + 12, false);
        if (offset + length > fontBytes.byteLength) {
            throw new Error(`SFNT table ${tag.trim()} exceeds font buffer`);
        }
        if (tag === "cmap") cmapTable = fontBytes.subarray(offset, offset + length);
        else if (tag === "post") postTable = fontBytes.subarray(offset, offset + length);
    }

    if (cmapTable === null || postTable === null) {
        throw new Error("TrueType font is missing required cmap or post table");
    }

    const glyphNames = readPostV2GlyphNames(postTable);
    const cmap = parseSfntCmapTable(cmapTable);
    const digitMap = new Map<number, string>();
    for (const [cp, gid] of cmap.entries()) {
        const glyphName = glyphNames[gid];
        if (glyphName !== undefined && Object.hasOwn(GLYPH_NAME_TO_DIGIT, glyphName)) {
            digitMap.set(cp, GLYPH_NAME_TO_DIGIT[glyphName]!);
        }
    }
    if (digitMap.size === 0) {
        throw new Error("TrueType font contains no recognizable digit glyphs");
    }
    return digitMap;
}

/**
 * 将密文码点序列或含密文的字符串连同单位（`万字` / `字`）解码为整数总字数；
 * 任一码点未命中或解码后不是合法非负数值时返回 `null`，绝不半猜数值。
 */
export function decodeQidianWordCount(
    codesOrText: readonly number[] | string,
    unit: string,
    digitMap: ReadonlyMap<number, string>,
): number | null {
    const trimmedUnit = unit.trim();
    if (trimmedUnit !== "万字" && trimmedUnit !== "字") return null;
    const codepoints = typeof codesOrText === "string"
        ? Array.from(codesOrText).map((ch) => ch.codePointAt(0) ?? 0)
        : codesOrText;
    if (codepoints.length === 0) return null;

    let digits = "";
    for (const cp of codepoints) {
        const mapped = digitMap.get(cp);
        if (mapped === undefined) return null;
        digits += mapped;
    }
    if (!/^\d+(?:\.\d+)?$/u.test(digits)) return null;
    const numeric = Number(digits);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    return trimmedUnit === "万字" ? Math.round(numeric * 10_000) : Math.round(numeric);
}
