/**
 * 番茄小说 WOFF 1.0（`wOFF` + CFF Type 2）零原生依赖 PUA 反爬字体解码器（radar.data-layer 输出 8）。
 *
 * 番茄 CDN 对每个动态 `.woff2` 字体均同步托管同路径 `.woff`（zlib deflate 封装的 OpenType CFF）。
 * 本模块仅使用内置 `node:zlib`（`inflateSync`）与 `node:crypto`，解出 `cmap` 与 `CFF ` 表，
 * 将每个字形的 Type 2 CharString 展开子例程、剥离字宽与 hinting 指令后归一化为几何轮廓指令序列并求 SHA-256 指纹，
 * 对照思源黑体（SourceHanSansSCNormal）轮廓指纹字典生成 `PUA 码点 → 明文字符` 映射表，
 * 支持与明文详情交叉自检后写入 `<StateRoot>/radar/fonts/<sha256>.json`（上限 64 KiB、最多保留 32 份）。
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {TextDecoder as NodeTextDecoder} from "node:util";
import {inflateSync} from "node:zlib";

import {FANQIE_CFF_CONTOUR_DICT} from "./fanqie-seed-dict";
import {CMAP_MAX_ENTRIES, parseSfntCmapTable} from "./qidian-ttf";

const WOFF1_SIGNATURE = 0x774f4646; // "wOFF"
const WOFF2_SIGNATURE = 0x774f4632; // "wOF2"
export const WOFF1_MAX_FONT_BYTES = 4 * 1024 * 1024;
export const WOFF1_MAX_TABLE_BYTES = 4 * 1024 * 1024;
export const FONT_CACHE_MAX_FILE_BYTES = 64 * 1024;
export const FONT_CACHE_MAX_ENTRIES = 32;

export interface Woff1GlyphContour {
    readonly codepoint: number;
    readonly glyphId: number;
    readonly contourHash: string;
}

export interface DecodedWoff1Font {
    readonly fontSha256: string;
    readonly mapping: Map<number, string>;
    readonly unmappedGlyphs: readonly Woff1GlyphContour[];
    readonly totalPuaCodepoints: number;
}

export interface PuaTextDecodeResult {
    readonly text: string;
    readonly unmappedCodepoints: readonly number[];
}

/** 将番茄 `@font-face` 中的 `.woff2` 地址转换为同源 `.woff`（WOFF 1.0）地址。 */
export function toFanqieWoff1Url(fontUrl: string): string {
    return fontUrl.replace(/\.woff2(?=($|[?#]))/iu, ".woff");
}

export function isPuaCodepoint(cp: number): boolean {
    return (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0x10ffff);
}

/** 从番茄榜单或阅读页 HTML 提取首选 `.woff`（或可转换的 `.woff2`）字体 URL。 */
export function extractFanqieFontUrlFromHtml(html: string): string | null {
    const woff1Match = /https:\/\/[a-z0-9.-]+\/obj\/awesome-font\/[^\s"'()]+\.woff(?![0-9])/iu.exec(html);
    if (woff1Match !== null) return woff1Match[0];
    const woff2Match = /https:\/\/[a-z0-9.-]+\/obj\/awesome-font\/[^\s"'()]+\.woff2/iu.exec(html);
    return woff2Match !== null ? toFanqieWoff1Url(woff2Match[0]) : null;
}

interface CffIndexResult {
    readonly items: readonly Uint8Array[];
    readonly nextOffset: number;
}

function readCffIndex(cff: Uint8Array, offset: number): CffIndexResult {
    if (offset + 2 > cff.byteLength) throw new Error("CFF INDEX header out of bounds");
    const view = new DataView(cff.buffer, cff.byteOffset, cff.byteLength);
    const count = view.getUint16(offset, false);
    if (count === 0) return {items: [], nextOffset: offset + 2};
    if (offset + 3 > cff.byteLength) throw new Error("CFF INDEX offSize out of bounds");
    const offSize = cff[offset + 2]!;
    if (offSize < 1 || offSize > 4) throw new Error(`invalid CFF INDEX offSize ${String(offSize)}`);

    const offsetsStart = offset + 3;
    const offsetsBytes = (count + 1) * offSize;
    if (offsetsStart + offsetsBytes > cff.byteLength) throw new Error("CFF INDEX offset array out of bounds");

    const offsets: number[] = [];
    let p = offsetsStart;
    for (let i = 0; i <= count; i += 1) {
        let value = 0;
        for (let b = 0; b < offSize; b += 1) {
            value = (value * 256) + cff[p + b]!;
        }
        offsets.push(value);
        p += offSize;
    }

    const dataBase = p - 1;
    const lastOffset = offsets[count]!;
    if (dataBase + lastOffset > cff.byteLength) throw new Error("CFF INDEX data payload out of bounds");

    const items: Uint8Array[] = [];
    for (let i = 0; i < count; i += 1) {
        const start = offsets[i]!;
        const end = offsets[i + 1]!;
        if (end < start || start < 1) throw new Error("CFF INDEX offsets are not monotonic");
        items.push(cff.subarray(dataBase + start, dataBase + end));
    }
    return {items, nextOffset: dataBase + lastOffset};
}

function parseCffDict(dict: Uint8Array): Map<number, readonly number[]> {
    const entries = new Map<number, readonly number[]>();
    const view = new DataView(dict.buffer, dict.byteOffset, dict.byteLength);
    let operands: number[] = [];
    let i = 0;
    const nibbles = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "E", "E-", "", "-", ""];

    while (i < dict.byteLength) {
        const b0 = dict[i]!;
        if (b0 <= 21) {
            let op = b0;
            i += 1;
            if (b0 === 12) {
                if (i >= dict.byteLength) throw new Error("truncated two-byte CFF DICT operator");
                op = (12 << 8) | dict[i]!;
                i += 1;
            }
            entries.set(op, operands);
            operands = [];
        } else if (b0 === 28) {
            if (i + 3 > dict.byteLength) throw new Error("truncated int16 in CFF DICT");
            operands.push(view.getInt16(i + 1, false));
            i += 3;
        } else if (b0 === 29) {
            if (i + 5 > dict.byteLength) throw new Error("truncated int32 in CFF DICT");
            operands.push(view.getInt32(i + 1, false));
            i += 5;
        } else if (b0 === 30) {
            i += 1;
            let numText = "";
            let finished = false;
            while (i < dict.byteLength && !finished) {
                const byte = dict[i]!;
                i += 1;
                for (const nib of [byte >> 4, byte & 0x0f]) {
                    if (nib === 0x0f) {
                        finished = true;
                        break;
                    }
                    numText += nibbles[nib] ?? "";
                }
            }
            operands.push(Number(numText));
        } else if (b0 >= 32 && b0 <= 246) {
            operands.push(b0 - 139);
            i += 1;
        } else if (b0 >= 247 && b0 <= 250) {
            if (i + 2 > dict.byteLength) throw new Error("truncated positive two-byte operand in CFF DICT");
            operands.push((b0 - 247) * 256 + dict[i + 1]! + 108);
            i += 2;
        } else if (b0 >= 251 && b0 <= 254) {
            if (i + 2 > dict.byteLength) throw new Error("truncated negative two-byte operand in CFF DICT");
            operands.push(-(b0 - 251) * 256 - dict[i + 1]! - 108);
            i += 2;
        } else {
            i += 1;
        }
    }
    return entries;
}

function subrBias(subrCount: number): number {
    if (subrCount < 1240) return 107;
    if (subrCount < 33900) return 1131;
    return 32768;
}

/**
 * 将 CFF Type 2 CharString 字节码展开所有本地/全局子例程，剥离字宽与 stem/hintmask 指令，
 * 归一化为绝对坐标的 `M/L/C` 几何轮廓序列字符串（乘 100 取整，消除浮点表示差异）。
 */
export function normalizeCffType2CharString(
    charString: Uint8Array,
    localSubrs: readonly Uint8Array[] = [],
    globalSubrs: readonly Uint8Array[] = [],
): string {
    const lBias = subrBias(localSubrs.length);
    const gBias = subrBias(globalSubrs.length);
    const stack: number[] = [];
    const commands: string[] = [];
    let stemCount = 0;
    let firstStackCleared = false;
    let x = 0;
    let y = 0;
    let steps = 0;

    const clearOptionalWidth = (expectedParityMod2: boolean, singleArg = false): void => {
        if (firstStackCleared) return;
        firstStackCleared = true;
        if (singleArg) {
            if (stack.length > 1) stack.shift();
        } else if (expectedParityMod2 && stack.length % 2 !== 0) {
            stack.shift();
        }
    };

    const moveTo = (dx: number, dy: number): void => {
        x += dx;
        y += dy;
        commands.push(`M${String(Math.round(x * 100))},${String(Math.round(y * 100))}`);
    };

    const lineTo = (dx: number, dy: number): void => {
        x += dx;
        y += dy;
        commands.push(`L${String(Math.round(x * 100))},${String(Math.round(y * 100))}`);
    };

    const curveTo = (dx1: number, dy1: number, dx2: number, dy2: number, dx3: number, dy3: number): void => {
        const x1 = x + dx1;
        const y1 = y + dy1;
        const x2 = x1 + dx2;
        const y2 = y1 + dy2;
        x = x2 + dx3;
        y = y2 + dy3;
        commands.push(
            `C${String(Math.round(x1 * 100))},${String(Math.round(y1 * 100))},${String(Math.round(x2 * 100))},${String(Math.round(y2 * 100))},${String(Math.round(x * 100))},${String(Math.round(y * 100))}`,
        );
    };

    const execute = (buf: Uint8Array, depth: number): "return" | "endchar" | "done" => {
        if (depth > 16) throw new Error("CFF Type 2 subroutine recursion depth exceeded 16");
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        let i = 0;
        while (i < buf.byteLength) {
            steps += 1;
            if (steps > 16_384) throw new Error("CFF Type 2 instruction step budget exceeded");
            const b0 = buf[i]!;
            i += 1;

            if (b0 === 28) {
                if (i + 2 > buf.byteLength) throw new Error("truncated int16 in CFF CharString");
                stack.push(view.getInt16(i, false));
                i += 2;
            } else if (b0 >= 32 && b0 <= 246) {
                stack.push(b0 - 139);
            } else if (b0 >= 247 && b0 <= 250) {
                if (i >= buf.byteLength) throw new Error("truncated +2B number in CFF CharString");
                stack.push((b0 - 247) * 256 + buf[i]! + 108);
                i += 1;
            } else if (b0 >= 251 && b0 <= 254) {
                if (i >= buf.byteLength) throw new Error("truncated -2B number in CFF CharString");
                stack.push(-(b0 - 251) * 256 - buf[i]! - 108);
                i += 1;
            } else if (b0 === 255) {
                if (i + 4 > buf.byteLength) throw new Error("truncated fixed 16.16 in CFF CharString");
                stack.push(view.getInt32(i, false) / 65536);
                i += 4;
            } else if (b0 === 1 || b0 === 3 || b0 === 18 || b0 === 23) {
                clearOptionalWidth(true);
                stemCount += stack.length >> 1;
                stack.length = 0;
            } else if (b0 === 19 || b0 === 20) {
                clearOptionalWidth(true);
                stemCount += stack.length >> 1;
                stack.length = 0;
                i += (stemCount + 7) >> 3;
                if (i > buf.byteLength) throw new Error("CFF hintmask/cntrmask exceeds CharString bounds");
            } else if (b0 === 21) {
                clearOptionalWidth(true);
                moveTo(stack[0] ?? 0, stack[1] ?? 0);
                stack.length = 0;
            } else if (b0 === 22) {
                clearOptionalWidth(false, true);
                moveTo(stack[0] ?? 0, 0);
                stack.length = 0;
            } else if (b0 === 4) {
                clearOptionalWidth(false, true);
                moveTo(0, stack[0] ?? 0);
                stack.length = 0;
            } else if (b0 === 5) {
                for (let k = 0; k + 1 < stack.length; k += 2) {
                    lineTo(stack[k]!, stack[k + 1]!);
                }
                stack.length = 0;
            } else if (b0 === 6 || b0 === 7) {
                let horizontal = b0 === 6;
                for (let k = 0; k < stack.length; k += 1) {
                    if (horizontal) lineTo(stack[k]!, 0);
                    else lineTo(0, stack[k]!);
                    horizontal = !horizontal;
                }
                stack.length = 0;
            } else if (b0 === 8) {
                for (let k = 0; k + 5 < stack.length; k += 6) {
                    curveTo(stack[k]!, stack[k + 1]!, stack[k + 2]!, stack[k + 3]!, stack[k + 4]!, stack[k + 5]!);
                }
                stack.length = 0;
            } else if (b0 === 24) {
                let k = 0;
                for (; k + 5 < stack.length - 2; k += 6) {
                    curveTo(stack[k]!, stack[k + 1]!, stack[k + 2]!, stack[k + 3]!, stack[k + 4]!, stack[k + 5]!);
                }
                lineTo(stack[k] ?? 0, stack[k + 1] ?? 0);
                stack.length = 0;
            } else if (b0 === 25) {
                let k = 0;
                for (; k + 1 < stack.length - 6; k += 2) {
                    lineTo(stack[k]!, stack[k + 1]!);
                }
                curveTo(
                    stack[k] ?? 0,
                    stack[k + 1] ?? 0,
                    stack[k + 2] ?? 0,
                    stack[k + 3] ?? 0,
                    stack[k + 4] ?? 0,
                    stack[k + 5] ?? 0,
                );
                stack.length = 0;
            } else if (b0 === 26) {
                let k = 0;
                let dx1 = 0;
                if (stack.length % 4 !== 0) {
                    dx1 = stack[k] ?? 0;
                    k += 1;
                }
                for (; k + 3 < stack.length; k += 4) {
                    curveTo(dx1, stack[k]!, stack[k + 1]!, stack[k + 2]!, 0, stack[k + 3]!);
                    dx1 = 0;
                }
                stack.length = 0;
            } else if (b0 === 27) {
                let k = 0;
                let dy1 = 0;
                if (stack.length % 4 !== 0) {
                    dy1 = stack[k] ?? 0;
                    k += 1;
                }
                for (; k + 3 < stack.length; k += 4) {
                    curveTo(stack[k]!, dy1, stack[k + 1]!, stack[k + 2]!, stack[k + 3]!, 0);
                    dy1 = 0;
                }
                stack.length = 0;
            } else if (b0 === 30 || b0 === 31) {
                let vertical = b0 === 30;
                let k = 0;
                while (k + 3 < stack.length) {
                    const hasTrailing = k + 5 === stack.length;
                    const extra = hasTrailing ? (stack[k + 4] ?? 0) : 0;
                    if (vertical) {
                        curveTo(0, stack[k]!, stack[k + 1]!, stack[k + 2]!, stack[k + 3]!, extra);
                    } else {
                        curveTo(stack[k]!, 0, stack[k + 1]!, stack[k + 2]!, extra, stack[k + 3]!);
                    }
                    k += hasTrailing ? 5 : 4;
                    vertical = !vertical;
                }
                stack.length = 0;
            } else if (b0 === 10) {
                const subrIdx = Math.trunc(stack.pop() ?? 0) + lBias;
                const sub = localSubrs[subrIdx];
                if (sub === undefined) throw new Error(`invalid CFF local subroutine index ${String(subrIdx)}`);
                if (execute(sub, depth + 1) === "endchar") return "endchar";
            } else if (b0 === 29) {
                const subrIdx = Math.trunc(stack.pop() ?? 0) + gBias;
                const sub = globalSubrs[subrIdx];
                if (sub === undefined) throw new Error(`invalid CFF global subroutine index ${String(subrIdx)}`);
                if (execute(sub, depth + 1) === "endchar") return "endchar";
            } else if (b0 === 11) {
                return "return";
            } else if (b0 === 14) {
                clearOptionalWidth(true);
                stack.length = 0;
                return "endchar";
            } else if (b0 === 12) {
                if (i >= buf.byteLength) throw new Error("truncated 2-byte escape in CFF CharString");
                const b1 = buf[i]!;
                i += 1;
                if (b1 === 34 && stack.length >= 7) {
                    curveTo(stack[0]!, 0, stack[1]!, stack[2]!, stack[3]!, 0);
                    curveTo(stack[4]!, 0, stack[5]!, -stack[2]!, stack[6]!, 0);
                } else if (b1 === 35 && stack.length >= 12) {
                    curveTo(stack[0]!, stack[1]!, stack[2]!, stack[3]!, stack[4]!, stack[5]!);
                    curveTo(stack[6]!, stack[7]!, stack[8]!, stack[9]!, stack[10]!, stack[11]!);
                } else if (b1 === 36 && stack.length >= 9) {
                    curveTo(stack[0]!, stack[1]!, stack[2]!, stack[3]!, stack[4]!, 0);
                    curveTo(stack[5]!, 0, stack[6]!, stack[7]!, stack[8]!, -(stack[1]! + stack[3]! + stack[7]!));
                } else if (b1 === 37 && stack.length >= 11) {
                    const dx = stack[0]! + stack[2]! + stack[4]! + stack[6]! + stack[8]!;
                    const dy = stack[1]! + stack[3]! + stack[5]! + stack[7]! + stack[9]!;
                    curveTo(stack[0]!, stack[1]!, stack[2]!, stack[3]!, stack[4]!, stack[5]!);
                    if (Math.abs(dx) > Math.abs(dy)) {
                        curveTo(stack[6]!, stack[7]!, stack[8]!, stack[9]!, stack[10]!, -dy);
                    } else {
                        curveTo(stack[6]!, stack[7]!, stack[8]!, stack[9]!, -dx, stack[10]!);
                    }
                }
                stack.length = 0;
            }
        }
        return "done";
    };

    execute(charString, 0);
    return commands.join(";");
}

export function hashContourPath(canonicalPath: string): string {
    return createHash("sha256").update(canonicalPath).digest("hex").slice(0, 16);
}

function readPrivateLocalSubrs(cff: Uint8Array, privateSpec: readonly number[] | undefined): readonly Uint8Array[] {
    if (privateSpec === undefined || privateSpec.length < 2) return [];
    const privSize = privateSpec[0]!;
    const privOffset = privateSpec[1]!;
    if (privSize <= 0) return [];
    if (privOffset < 0 || privOffset + privSize > cff.byteLength) {
        throw new Error("CFF Private DICT exceeds table bounds");
    }
    const privDict = parseCffDict(cff.subarray(privOffset, privOffset + privSize));
    const subrsRelOffset = privDict.get(19)?.[0];
    if (subrsRelOffset === undefined) return [];
    return readCffIndex(cff, privOffset + subrsRelOffset).items;
}

function readFdSelect(cff: Uint8Array, offset: number, glyphCount: number): readonly number[] {
    if (offset >= cff.byteLength) throw new Error("CFF FDSelect offset out of bounds");
    const format = cff[offset]!;
    if (format === 0) {
        if (offset + 1 + glyphCount > cff.byteLength) throw new Error("CFF FDSelect format 0 truncated");
        const out: number[] = [];
        for (let g = 0; g < glyphCount; g += 1) out.push(cff[offset + 1 + g]!);
        return out;
    }
    if (format === 3) {
        const view = new DataView(cff.buffer, cff.byteOffset, cff.byteLength);
        if (offset + 3 > cff.byteLength) throw new Error("CFF FDSelect format 3 header truncated");
        const nRanges = view.getUint16(offset + 1, false);
        if (offset + 3 + nRanges * 3 + 2 > cff.byteLength) throw new Error("CFF FDSelect format 3 ranges truncated");
        const out = new Array<number>(glyphCount).fill(0);
        for (let r = 0; r < nRanges; r += 1) {
            const at = offset + 3 + r * 3;
            const first = view.getUint16(at, false);
            const fd = cff[at + 2]!;
            const nextFirst = view.getUint16(at + 3, false);
            for (let g = first; g < Math.min(nextFirst, glyphCount); g += 1) {
                out[g] = fd;
            }
        }
        return out;
    }
    throw new Error(`unsupported CFF FDSelect format ${String(format)}`);
}

/**
 * 解包 WOFF 1.0 字体并提取所有映射码点的归一化轮廓哈希列表。
 */
export function extractWoff1GlyphContours(woffBytes: Uint8Array): {
    readonly fontSha256: string;
    readonly glyphs: readonly Woff1GlyphContour[];
} {
    if (woffBytes.byteLength < 44) throw new Error("WOFF1 font buffer is too short");
    if (woffBytes.byteLength > WOFF1_MAX_FONT_BYTES) {
        throw new Error(`WOFF1 font exceeds safety size limit (${String(WOFF1_MAX_FONT_BYTES)} bytes)`);
    }
    const view = new DataView(woffBytes.buffer, woffBytes.byteOffset, woffBytes.byteLength);
    const sig = view.getUint32(0, false);
    if (sig === WOFF2_SIGNATURE) {
        throw new Error("received WOFF2 (wOF2); switch URL extension from .woff2 to .woff for zero-native-dependency WOFF1 decoding");
    }
    if (sig !== WOFF1_SIGNATURE) {
        throw new Error(`invalid WOFF1 signature 0x${sig.toString(16)}`);
    }

    const numTables = view.getUint16(12, false);
    if (44 + numTables * 20 > woffBytes.byteLength) {
        throw new Error("WOFF1 table directory exceeds buffer bounds");
    }

    let cmapBytes: Uint8Array | null = null;
    let cffBytes: Uint8Array | null = null;
    const latin1 = new NodeTextDecoder("latin1");

    for (let i = 0; i < numTables; i += 1) {
        const rec = 44 + i * 20;
        const tag = latin1.decode(woffBytes.subarray(rec, rec + 4));
        if (tag !== "cmap" && tag !== "CFF ") continue;
        const offset = view.getUint32(rec + 4, false);
        const compLength = view.getUint32(rec + 8, false);
        const origLength = view.getUint32(rec + 12, false);
        if (origLength > WOFF1_MAX_TABLE_BYTES) {
            throw new Error(`WOFF1 table ${tag.trim()} decompressed size exceeds safety cap`);
        }
        if (offset + compLength > woffBytes.byteLength) {
            throw new Error(`WOFF1 table ${tag.trim()} payload exceeds buffer bounds`);
        }
        const rawSlice = woffBytes.subarray(offset, offset + compLength);
        const maxInflateBytes = Math.min(origLength, WOFF1_MAX_TABLE_BYTES) + 1;
        const tableData = compLength < origLength
            ? new Uint8Array(inflateSync(rawSlice, {maxOutputLength: maxInflateBytes}))
            : rawSlice;
        if (tableData.byteLength !== origLength) {
            throw new Error(`WOFF1 table ${tag.trim()} decompressed length mismatch`);
        }
        if (tag === "cmap") cmapBytes = tableData;
        else cffBytes = tableData;
    }

    if (cmapBytes === null || cffBytes === null) {
        throw new Error("WOFF1 font is missing required cmap or CFF table");
    }

    const fontSha256 = createHash("sha256").update(woffBytes).digest("hex");
    const cmap = parseSfntCmapTable(cmapBytes, CMAP_MAX_ENTRIES);

    if (cffBytes.byteLength < 4 || cffBytes[0] !== 1) {
        throw new Error("unsupported CFF major version");
    }
    const hdrSize = cffBytes[2]!;
    const nameIndex = readCffIndex(cffBytes, hdrSize);
    const topDictIndex = readCffIndex(cffBytes, nameIndex.nextOffset);
    if (topDictIndex.items.length === 0) throw new Error("CFF Top DICT INDEX is empty");
    const stringIndex = readCffIndex(cffBytes, topDictIndex.nextOffset);
    const globalSubrIndex = readCffIndex(cffBytes, stringIndex.nextOffset);

    const topDict = parseCffDict(topDictIndex.items[0]!);
    const charStringsOffset = topDict.get(17)?.[0];
    if (charStringsOffset === undefined) throw new Error("CFF Top DICT missing CharStrings offset");
    const charStringsIndex = readCffIndex(cffBytes, charStringsOffset);

    const fdArrayOffset = topDict.get((12 << 8) | 36)?.[0];
    const fdSelectOffset = topDict.get((12 << 8) | 37)?.[0];

    let fdLocalSubrs: readonly (readonly Uint8Array[])[] | null = null;
    let fdSelect: readonly number[] | null = null;
    let defaultLocalSubrs: readonly Uint8Array[] = [];

    if (fdArrayOffset !== undefined && fdSelectOffset !== undefined) {
        const fdDictIndex = readCffIndex(cffBytes, fdArrayOffset);
        fdLocalSubrs = fdDictIndex.items.map((fdBuf) => {
            const fdDict = parseCffDict(fdBuf);
            return readPrivateLocalSubrs(cffBytes, fdDict.get(18));
        });
        fdSelect = readFdSelect(cffBytes, fdSelectOffset, charStringsIndex.items.length);
    } else {
        defaultLocalSubrs = readPrivateLocalSubrs(cffBytes, topDict.get(18));
    }

    const glyphContourHashByGid = new Map<number, string>();
    const glyphs: Woff1GlyphContour[] = [];

    for (const [codepoint, glyphId] of cmap.entries()) {
        let contourHash = glyphContourHashByGid.get(glyphId);
        if (contourHash === undefined) {
            const cs = charStringsIndex.items[glyphId];
            if (cs === undefined) throw new Error(`cmap references out-of-range CFF glyphId ${String(glyphId)}`);
            const localSubrs = fdLocalSubrs !== null && fdSelect !== null
                ? (fdLocalSubrs[fdSelect[glyphId] ?? 0] ?? [])
                : defaultLocalSubrs;
            const canonical = normalizeCffType2CharString(cs, localSubrs, globalSubrIndex.items);
            contourHash = hashContourPath(canonical);
            glyphContourHashByGid.set(glyphId, contourHash);
        }
        glyphs.push({codepoint, glyphId, contourHash});
    }

    return {fontSha256, glyphs};
}

/**
 * 解码番茄 WOFF 1.0 字体：返回 `PUA 码点 → 明文字符` 映射及任何未在指纹字典中命中的字形清单。
 */
export function decodeFanqieWoff1Font(
    woffBytes: Uint8Array,
    extraContourDict?: Readonly<Record<string, string>>,
): DecodedWoff1Font {
    const {fontSha256, glyphs} = extractWoff1GlyphContours(woffBytes);
    const mapping = new Map<number, string>();
    const unmappedGlyphs: Woff1GlyphContour[] = [];
    let totalPuaCodepoints = 0;

    for (const item of glyphs) {
        if (isPuaCodepoint(item.codepoint)) totalPuaCodepoints += 1;
        const hit = extraContourDict?.[item.contourHash] ?? FANQIE_CFF_CONTOUR_DICT[item.contourHash];
        if (hit !== undefined) {
            mapping.set(item.codepoint, hit);
        } else {
            unmappedGlyphs.push(item);
        }
    }

    return {fontSha256, mapping, unmappedGlyphs, totalPuaCodepoints};
}

/**
 * 使用映射表解码含 PUA 码点的文本；未命中的 PUA 码点保留原位并在 `unmappedCodepoints` 中返回，
 * 绝不把未知码点静默猜成任意汉字（radar.data-layer 输出 8）。
 */
export function decodeFanqiePuaText(text: string, mapping: ReadonlyMap<number, string>): PuaTextDecodeResult {
    if (text === "") return {text: "", unmappedCodepoints: []};
    const unmapped: number[] = [];
    let out = "";
    for (const ch of text) {
        const cp = ch.codePointAt(0)!;
        if (isPuaCodepoint(cp)) {
            const mapped = mapping.get(cp);
            if (mapped !== undefined) {
                out += mapped;
            } else {
                if (!unmapped.includes(cp)) unmapped.push(cp);
                out += ch;
            }
        } else {
            out += ch;
        }
    }
    return {text: out, unmappedCodepoints: unmapped};
}

/**
 * 双通道交叉自检（radar.data-layer 输出 8）：
 * 用候选映射表解码一段含 PUA 的文本（如列表页书名），核对与明文接口返回的对应字段逐字一致且至少命中 1 个 PUA 字符。
 */
export function verifyFontMappingWithPlaintext(
    puaText: string,
    expectedPlaintext: string,
    mapping: ReadonlyMap<number, string>,
): boolean {
    let sawPua = false;
    for (const ch of puaText) {
        if (isPuaCodepoint(ch.codePointAt(0)!)) {
            sawPua = true;
            break;
        }
    }
    if (!sawPua) return false;
    const decoded = decodeFanqiePuaText(puaText, mapping);
    return decoded.unmappedCodepoints.length === 0 && decoded.text.trim() === expectedPlaintext.trim();
}

/**
 * 状态根下的反爬字体映射缓存（`<StateRoot>/radar/fonts/<sha256>.json`）：
 * 单文件上限 64 KiB，按最近修改时间最多保留 32 份（radar.data-layer 副作用与数据）。
 */
export class RadarFontCache {
    private readonly fontsDir: string;
    private readonly memory = new Map<string, Map<number, string>>();

    constructor(radarDir: string) {
        this.fontsDir = join(radarDir, "fonts");
    }

    get(fontSha256: string): Map<number, string> | null {
        if (!/^[a-f0-9]{64}$/u.test(fontSha256)) return null;
        const cached = this.memory.get(fontSha256);
        if (cached !== undefined) return cached;

        const filePath = join(this.fontsDir, `${fontSha256}.json`);
        if (!existsSync(filePath)) return null;
        try {
            const st = statSync(filePath);
            if (st.size > FONT_CACHE_MAX_FILE_BYTES) return null;
            const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
                readonly fontSha256?: unknown;
                readonly verified?: unknown;
                readonly entries?: unknown;
            };
            if (parsed.fontSha256 !== fontSha256 || parsed.verified !== true || typeof parsed.entries !== "object" || parsed.entries === null) {
                return null;
            }
            const map = new Map<number, string>();
            for (const [cpStr, charVal] of Object.entries(parsed.entries as Record<string, unknown>)) {
                const cp = Number(cpStr);
                if (Number.isInteger(cp) && cp > 0 && typeof charVal === "string" && charVal.length > 0 && charVal.length <= 2) {
                    map.set(cp, charVal);
                }
            }
            if (map.size === 0) return null;
            this.memory.set(fontSha256, map);
            return map;
        } catch {
            return null;
        }
    }

    saveVerified(fontSha256: string, mapping: ReadonlyMap<number, string>): void {
        if (!/^[a-f0-9]{64}$/u.test(fontSha256) || mapping.size === 0) return;
        const entries: Record<string, string> = {};
        const sorted = [...mapping.entries()].sort((a, b) => a[0] - b[0]);
        for (const [cp, ch] of sorted) {
            entries[String(cp)] = ch;
        }
        const json = `${JSON.stringify({schema: "nb-radar-font-cache/v1", fontSha256, verified: true, entries}, null, 2)}\n`;
        const byteLen = Buffer.byteLength(json, "utf8");
        if (byteLen > FONT_CACHE_MAX_FILE_BYTES) return;

        mkdirSync(this.fontsDir, {recursive: true});
        const targetPath = join(this.fontsDir, `${fontSha256}.json`);
        const tmpPath = join(this.fontsDir, `.tmp-${fontSha256}-${String(process.pid)}.json`);
        writeFileSync(tmpPath, json, "utf8");
        renameSync(tmpPath, targetPath);
        this.memory.set(fontSha256, new Map(mapping));
        this.evictOldFiles();
    }

    private evictOldFiles(): void {
        try {
            const files = readdirSync(this.fontsDir)
                .filter((name) => /^[a-f0-9]{64}\.json$/u.test(name))
                .map((name) => {
                    const fullPath = join(this.fontsDir, name);
                    return {name, fullPath, mtimeMs: statSync(fullPath).mtimeMs};
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs);

            for (const victim of files.slice(FONT_CACHE_MAX_ENTRIES)) {
                const sha = victim.name.slice(0, 64);
                this.memory.delete(sha);
                rmSync(victim.fullPath, {force: true});
            }
        } catch {
            // 缓存淘汰失败不影响当前请求结果。
        }
    }
}
