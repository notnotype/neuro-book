/**
 * `nb-radar` 离线测试夹具构造器（仅用于测试，不含断言）：
 * 生成符合真实二进制规范的 WOFF 1.0（`wOFF` + zlib `cmap` + `CFF ` Type 2）、
 * 起点 TrueType（SFNT `cmap` Format 12 + `post` v2.0）以及可控虚拟时钟。
 */

import {deflateSync} from "node:zlib";

import type {RadarClock} from "../http/client";

/** 摘自真实思源黑体（SourceHanSansSCNormal）的 8 个紧致 Type 2 CharString 字形字节码。 */
export const REAL_FANQIE_GLYPH_HEX = {
    "0": "f8b9f7a77e15f71d8be1f7128bf794088bf79135f70ffb1d8b08fb1e8b34fb0e8bfb92088bfb94e2fb12f71e8b088bcd15348b50ed8bf76e088bf76ac6ebe28b08e18bc52b8bfb6a088bfb6e5129358b080e",
    "1": "f8b9e48b15f81e8b058bcf05fb298b058bf92c054d8b0565745c7b4c80088b5605f7158b058bfcc505fb388b050e",
    "5": "f8b9f7977e15f70d8bf707e68bf733088bf73629d3fb0d8b085d8b697f6978089ff77205f7aa8b058bd105fbf28b0574fbe805b86f05b5a7ab9bbd8b08ea8bc94a8bfb00088bfb024245338b08348b55b361b608625505bc5acf5bf7068b080e",
    "我": "fa7cfa28f9161569b945d250bc08586905c757cf43ab5c086efb431568475c4b534f0879d17ddb80e508f7b68b058bca05fbbd8b0582e587eb8bf108468b058c289029933008fb7e8b058bf74a05c999c49bbb9b085bc2052e68fb3768fb1f7508937b95748e7b08c894cb96cb98088bfb3d05fb6e8b058b4c05f76e8b058bfb4a053377397a4e80089e4805c899d59bd89e088bfb6b058b798586798b087a8a508a4a8d089578976e8e7808dd8abf8eaa9608a896979f8bb9088bf77b05f74fb70586c7054e7d4e7d4f7e088bf73d05f7858b0598fb039e27a33708434839523661089b7d9f75967a08d6b4d5bfcdc508b9fb0bc942db8b08d38ba4bc97f738087992739a7d980885fb157e576f8b08558b5bcd65f70308d1d3c7dcb8e0080e",
    "上": "fa7cf889b1158bf82905f80d8b058bce05fc0d8b058bf7c905468b058bfda105fc0d8b058b4905fa0f8b058bcd050e",
    "国": "fa7cf8a2f753158bf74505f7628b058bc505fb628b058bf72b05f77c8b058bc705fc978b058b4f05f7718b058bfb2b05fb558b058b5105f7558b058bfb4505fb808b058b5205f8bb8b058bc405fb4df71715b168b75b9f6b08b8a60577ab5eba65ac08fc75fbca158bf94705f9408b058bfd4705fd83f985158bfdf605ce8b058bbe05f9408b058b5805d08b058bf9f6050e",
    "家": "fa7cf72ef93f15f94d8b058bfb2005ce8b058bf75e05fc098b057fa876b179a8084777059a75996e957208fc0c8b058bfb5e05cc8b05f9114b15535631483d590875c369c25aba08a59da39da19e08f7938b058bc505fcd78b058b5105f7808b052c48fb1f56fb136b08977f9d70927d08eba9f3b4e6bd089e779d769974083449fb3c42fb116d08977d9a73927c08f70bb1f730d2edcf08977194729372082730fb562cfb346608987c9a73927908f725b6f742e2f705e308963478406a7408787a7888708b08778b688d678e08967992718b7908ab89aa8aa28b08b68ca592a9a408c3b4a4f71267f715089c959d959c9708c1fb25ecfb0bf7165208959c9ea49a9708fb14bc28f7075cf71c08c3b0c4b5b9b0080e",
    "想": "fa7cf9d6f90815fb978b058bee05f7978b058bfb9015fb978b058bef05f7978b058bfb9215fb978b058bf005f7978b05cbf7fc15fc158b058bfc9805f8158b05fc756f15b95dc84aa86508bbb2056db04ec95cb708fbf5fbbb15b4c2abe4a1ce0851a105784b6835625608f794f78e158bf78d05b966c658a47208b0c00571a026d763a4088bc705f7358b058bc605fb358b058bf727054b8b058bfb2705fb4d8b058b5005f7408b055f223f2141560899809e77957c08c6bbc7dcb8e3088bfbaa05f746fb8d15518b80908ba4088bf737054a8b058bfb38058b43a679f38b08f7688b05e28ba0a894f70f08788e70957c97088725837d5a8b08f724f75915b34abe33a25708c9aa0571bd58e161ca080e",
} as const;

export function createManualRadarClock(initialMs: number = 1_798_270_000_000): RadarClock & {
    readonly elapsedSleeps: number[];
    advance(ms: number): void;
} {
    let current = initialMs;
    const elapsedSleeps: number[] = [];
    return {
        elapsedSleeps,
        now: () => current,
        advance(ms: number) {
            current += ms;
        },
        sleep(ms: number, signal?: AbortSignal): Promise<void> {
            if (signal?.aborted) {
                const err = new Error("The operation was aborted");
                err.name = "AbortError";
                return Promise.reject(err);
            }
            elapsedSleeps.push(ms);
            current += Math.max(0, ms);
            return Promise.resolve();
        },
    };
}

function buildCmapFormat12(entries: ReadonlyArray<{readonly codepoint: number; readonly glyphId: number}>): Uint8Array {
    const sorted = [...entries].sort((a, b) => a.codepoint - b.codepoint);
    const headerSize = 12; // cmap header (4) + 1 encoding record (8)
    const subtableSize = 16 + sorted.length * 12;
    const buf = new Uint8Array(headerSize + subtableSize);
    const view = new DataView(buf.buffer);

    view.setUint16(0, 0, false); // version
    view.setUint16(2, 1, false); // numTables = 1
    view.setUint16(4, 3, false); // platformID = Windows
    view.setUint16(6, 10, false); // encodingID = Unicode full repertoire
    view.setUint32(8, headerSize, false); // subtable offset

    const sub = headerSize;
    view.setUint16(sub, 12, false); // format 12
    view.setUint16(sub + 2, 0, false); // reserved
    view.setUint32(sub + 4, subtableSize, false);
    view.setUint32(sub + 8, 0, false); // language
    view.setUint32(sub + 12, sorted.length, false);

    for (let i = 0; i < sorted.length; i += 1) {
        const at = sub + 16 + i * 12;
        const item = sorted[i]!;
        view.setUint32(at, item.codepoint, false);
        view.setUint32(at + 4, item.codepoint, false);
        view.setUint32(at + 8, item.glyphId, false);
    }
    return buf;
}

function encodeCffIndex(items: readonly Uint8Array[]): Uint8Array {
    if (items.length === 0) {
        return new Uint8Array([0, 0]);
    }
    const totalPayload = items.reduce((sum, item) => sum + item.byteLength, 0);
    const buf = new Uint8Array(3 + (items.length + 1) * 4 + totalPayload);
    const view = new DataView(buf.buffer);
    view.setUint16(0, items.length, false);
    buf[2] = 4; // offSize = 4

    let offset = 1;
    let p = 3;
    for (let i = 0; i < items.length; i += 1) {
        view.setUint32(p, offset, false);
        p += 4;
        offset += items[i]!.byteLength;
    }
    view.setUint32(p, offset, false);
    p += 4;

    for (const item of items) {
        buf.set(item, p);
        p += item.byteLength;
    }
    return buf;
}

function buildMinimalCffTable(charStrings: readonly Uint8Array[], globalSubrs: readonly Uint8Array[] = []): Uint8Array {
    const header = new Uint8Array([1, 0, 4, 4]);
    const nameIdx = encodeCffIndex([new TextEncoder().encode("SourceHanSansSCNormal")]);
    const strIdx = encodeCffIndex([]);
    const gsubrIdx = encodeCffIndex(globalSubrs);

    // Top DICT uses fixed 5-byte int32 (op 29) + operator 17 (CharStrings offset) = 6 bytes
    const topDictPayloadLen = 6;
    const topDictIdxTotalLen = 3 + 2 * 4 + topDictPayloadLen;
    const charStringsOffset = header.byteLength + nameIdx.byteLength + topDictIdxTotalLen + strIdx.byteLength + gsubrIdx.byteLength;

    const topDict = new Uint8Array(6);
    topDict[0] = 29;
    new DataView(topDict.buffer).setInt32(1, charStringsOffset, false);
    topDict[5] = 17; // CharStrings operator
    const topDictIdx = encodeCffIndex([topDict]);
    const csIdx = encodeCffIndex(charStrings);

    const total = header.byteLength + nameIdx.byteLength + topDictIdx.byteLength + strIdx.byteLength + gsubrIdx.byteLength + csIdx.byteLength;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const part of [header, nameIdx, topDictIdx, strIdx, gsubrIdx, csIdx]) {
        out.set(part, pos);
        pos += part.byteLength;
    }
    return out;
}

/**
 * 构造合法的 WOFF 1.0（`wOFF` + zlib 压缩 `cmap` 与 `CFF ` 表）字节流。
 */
export function buildSyntheticFanqieWoff1(
    glyphs: ReadonlyArray<{readonly codepoint: number; readonly charString: Uint8Array}>,
    globalSubrs: readonly Uint8Array[] = [],
): Uint8Array {
    const notdef = new Uint8Array([14]); // endchar
    const charStrings = [notdef, ...glyphs.map((g) => g.charString)];
    const cmapEntries = glyphs.map((g, idx) => ({codepoint: g.codepoint, glyphId: idx + 1}));

    const origCmap = buildCmapFormat12(cmapEntries);
    const origCff = buildMinimalCffTable(charStrings, globalSubrs);
    const compCmap = new Uint8Array(deflateSync(origCmap));
    const compCff = new Uint8Array(deflateSync(origCff));

    const pad4 = (n: number): number => (n + 3) & ~3;
    const headerLen = 44;
    const dirLen = 2 * 20;
    const cffOffset = headerLen + dirLen;
    const cmapOffset = cffOffset + pad4(compCff.byteLength);
    const totalLen = cmapOffset + pad4(compCmap.byteLength);

    const woff = new Uint8Array(totalLen);
    const view = new DataView(woff.buffer);
    view.setUint32(0, 0x774f4646, false); // "wOFF"
    view.setUint32(4, 0x4f54544f, false); // "OTTO"
    view.setUint32(8, totalLen, false);
    view.setUint16(12, 2, false); // numTables = 2

    const ascii = new TextEncoder();
    // Table 0: "CFF "
    woff.set(ascii.encode("CFF "), 44);
    view.setUint32(48, cffOffset, false);
    view.setUint32(52, compCff.byteLength < origCff.byteLength ? compCff.byteLength : origCff.byteLength, false);
    view.setUint32(56, origCff.byteLength, false);
    view.setUint32(60, 0, false);

    // Table 1: "cmap"
    woff.set(ascii.encode("cmap"), 64);
    view.setUint32(68, cmapOffset, false);
    view.setUint32(72, compCmap.byteLength < origCmap.byteLength ? compCmap.byteLength : origCmap.byteLength, false);
    view.setUint32(76, origCmap.byteLength, false);
    view.setUint32(80, 0, false);

    woff.set(compCff.byteLength < origCff.byteLength ? compCff : origCff, cffOffset);
    woff.set(compCmap.byteLength < origCmap.byteLength ? compCmap : origCmap, cmapOffset);
    return woff;
}

/**
 * 构造合法的起点 `qd_anti_spider` TrueType（SFNT `cmap` Format 12 + `post` v2.0）字节流。
 */
export function buildSyntheticQidianTtf(
    mappings: ReadonlyArray<{readonly codepoint: number; readonly glyphName: string}>,
): Uint8Array {
    const cmapEntries = mappings.map((m, idx) => ({codepoint: m.codepoint, glyphId: idx + 1}));
    const cmap = buildCmapFormat12(cmapEntries);

    // post v2.0: 0 is .notdef (Mac idx 0), 1..N use custom Pascal names at index 258 + i
    const numGlyphs = mappings.length + 1;
    const ascii = new TextEncoder();
    const pascalChunks: Uint8Array[] = [];
    for (const m of mappings) {
        const bytes = ascii.encode(m.glyphName);
        const chunk = new Uint8Array(1 + bytes.byteLength);
        chunk[0] = bytes.byteLength;
        chunk.set(bytes, 1);
        pascalChunks.push(chunk);
    }
    const pascalLen = pascalChunks.reduce((s, c) => s + c.byteLength, 0);
    const post = new Uint8Array(34 + numGlyphs * 2 + pascalLen);
    const postView = new DataView(post.buffer);
    postView.setUint32(0, 0x00020000, false); // version 2.0
    postView.setUint16(32, numGlyphs, false);
    postView.setUint16(34, 0, false); // .notdef
    for (let i = 0; i < mappings.length; i += 1) {
        postView.setUint16(34 + (i + 1) * 2, 258 + i, false);
    }
    let pPos = 34 + numGlyphs * 2;
    for (const chunk of pascalChunks) {
        post.set(chunk, pPos);
        pPos += chunk.byteLength;
    }

    const headerLen = 12 + 2 * 16;
    const cmapOffset = headerLen;
    const postOffset = cmapOffset + cmap.byteLength;
    const ttf = new Uint8Array(postOffset + post.byteLength);
    const view = new DataView(ttf.buffer);
    view.setUint32(0, 0x00010000, false); // TrueType magic
    view.setUint16(4, 2, false); // numTables

    ttf.set(ascii.encode("cmap"), 12);
    view.setUint32(16, 0, false);
    view.setUint32(20, cmapOffset, false);
    view.setUint32(24, cmap.byteLength, false);

    ttf.set(ascii.encode("post"), 28);
    view.setUint32(32, 0, false);
    view.setUint32(36, postOffset, false);
    view.setUint32(40, post.byteLength, false);

    ttf.set(cmap, cmapOffset);
    ttf.set(post, postOffset);
    return ttf;
}
