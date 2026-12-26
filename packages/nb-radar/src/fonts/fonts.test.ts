import {afterEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {deflateSync} from "node:zlib";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {
    containsCipherCodepoints,
    decodeQidianWordCount,
    isAllowedQidianFontUrl,
    parseQidianAntiSpiderFont,
    stripCipherCodepoints,
} from "./qidian-ttf";
import {
    decodeFanqiePuaText,
    decodeFanqieWoff1Font,
    extractFanqieFontUrlFromHtml,
    extractWoff1GlyphContours,
    FONT_CACHE_MAX_ENTRIES,
    hashContourPath,
    normalizeCffType2CharString,
    RadarFontCache,
    toFanqieWoff1Url,
    verifyFontMappingWithPlaintext,
} from "./woff1-cff";
import {buildSyntheticFanqieWoff1, buildSyntheticQidianTtf, REAL_FANQIE_GLYPH_HEX} from "../testing/font-fixtures";

const tempDirs: string[] = [];

afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
        await rm(dir, {recursive: true, force: true});
    }
});

describe("零原生依赖反爬字体解码（Spec radar.data-layer 输出 8、9、场景 3）", () => {
    it("番茄 WOFF1 CFF 轮廓指纹解码：即使 PUA 码点表完全打乱，仍按思源黑体几何轮廓 100% 还原明文", () => {
        // 使用与线上完全不同的全新打乱 PUA 码点（0xE910..0xE917），验证不依赖固定码表位置
        const shuffledWoff = buildSyntheticFanqieWoff1([
            {codepoint: 0xe910, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["想"], "hex"))},
            {codepoint: 0xe911, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["我"], "hex"))},
            {codepoint: 0xe912, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["上"], "hex"))},
            {codepoint: 0xe913, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["国"], "hex"))},
            {codepoint: 0xe914, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["家"], "hex"))},
            {codepoint: 0xe915, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["1"], "hex"))},
            {codepoint: 0xe916, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["0"], "hex"))},
            {codepoint: 0xe917, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["5"], "hex"))},
        ]);

        const decodedFont = decodeFanqieWoff1Font(shuffledWoff);
        expect(decodedFont.unmappedGlyphs).toHaveLength(0);
        expect(decodedFont.mapping.size).toBe(8);

        const puaTitle = "系统\ue910害\ue911，\ue911选择\ue912交\ue913\ue914";
        const plainTitle = "系统想害我，我选择上交国家";
        expect(verifyFontMappingWithPlaintext(puaTitle, plainTitle, decodedFont.mapping)).toBe(true);

        const textRes = decodeFanqiePuaText(puaTitle, decodedFont.mapping);
        expect(textRes.unmappedCodepoints).toEqual([]);
        expect(textRes.text).toBe(plainTitle);

        const numRes = decodeFanqiePuaText("\ue915\ue916\ue917", decodedFont.mapping);
        expect(numRes.text).toBe("105");
    });

    it("CFF Type 2 子例程展开与 hinting 剥离不变性：带字宽、hstem 与 callgsubr 的字节码产出相同轮廓指纹", () => {
        // 平面矩形：rmoveto(10, 20), hlineto(50), vlineto(30), endchar
        // CFF 单字节编码：val + 139 -> 10=149, 20=159, 50=189, 30=169
        const flatCs = new Uint8Array([149, 159, 21, 189, 6, 169, 7, 14]);
        // 带字宽(500 -> 247, 104)、hstem(0, 10 -> 139, 149, 1) 与全局子例程 0 (idx - 107 = -107 -> 32)
        const gsubr0 = new Uint8Array([189, 6, 169, 7, 11]); // hlineto(50), vlineto(30), return
        const subroutinizedCs = new Uint8Array([247, 104, 139, 149, 1, 149, 159, 21, 32, 29, 14]);

        const pathFlat = normalizeCffType2CharString(flatCs);
        const pathSubr = normalizeCffType2CharString(subroutinizedCs, [], [gsubr0]);
        expect(pathSubr).toBe(pathFlat);
        expect(hashContourPath(pathSubr)).toBe(hashContourPath(pathFlat));
    });

    it("未知字形严禁胡猜汉字，并支持磁盘缓存写入与最多保留 32 份淘汰", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "font-cache");
        tempDirs.push(tmp);

        // 自定义三角形轮廓（不在思源黑体字典内）
        const unknownCs = new Uint8Array([149, 159, 21, 189, 169, 5, 14]);
        const woff = buildSyntheticFanqieWoff1([{codepoint: 0xe888, charString: unknownCs}]);
        const decoded = decodeFanqieWoff1Font(woff);
        expect(decoded.unmappedGlyphs).toHaveLength(1);
        expect(decoded.mapping.has(0xe888)).toBe(false);

        const res = decodeFanqiePuaText("玄幻\ue888说", decoded.mapping);
        expect(res.unmappedCodepoints).toEqual([0xe888]);
        expect(containsCipherCodepoints(res.text)).toBe(true);

        const cache = new RadarFontCache(tmp);
        for (let i = 0; i < FONT_CACHE_MAX_ENTRIES + 4; i += 1) {
            const sha = i.toString(16).padStart(64, "a");
            cache.saveVerified(sha, new Map([[0xe000 + i, "测"]]));
        }
        const latestSha = (FONT_CACHE_MAX_ENTRIES + 3).toString(16).padStart(64, "a");
        expect(cache.get(latestSha)?.get(0xe000 + FONT_CACHE_MAX_ENTRIES + 3)).toBe("测");

        expect(toFanqieWoff1Url("https://lf6-awef.bytetos.com/obj/awesome-font/c/abc.woff2")).toBe(
            "https://lf6-awef.bytetos.com/obj/awesome-font/c/abc.woff",
        );
        expect(
            extractFanqieFontUrlFromHtml('@font-face{src:url("https://lf6-awef.bytetos.com/obj/awesome-font/c/abc.woff2")}'),
        ).toBe("https://lf6-awef.bytetos.com/obj/awesome-font/c/abc.woff");
    });

    it("起点 TTF 数字反爬字体解码：支持西夏文区码点与白名单域名校验，码点缺失时返回 null 且彻底剥离乱码", () => {
        const ttf = buildSyntheticQidianTtf([
            {codepoint: 0x187b0, glyphName: "two"},
            {codepoint: 0x187b1, glyphName: "six"},
            {codepoint: 0x187b2, glyphName: "period"},
            {codepoint: 0x187b3, glyphName: "one"},
            {codepoint: 0x187b4, glyphName: "four"},
        ]);
        const digitMap = parseQidianAntiSpiderFont(ttf);
        expect(decodeQidianWordCount([0x187b0, 0x187b1, 0x187b2, 0x187b3, 0x187b4], "万字", digitMap)).toBe(261_400);
        // 含未映射码点时绝不返回残缺数字
        expect(decodeQidianWordCount([0x187b0, 0x187ff], "万字", digitMap)).toBeNull();

        expect(isAllowedQidianFontUrl("https://qdfepccdn.qidian.com/gtimg/qd_anti_spider/AbC12345.ttf")).toBe(true);
        expect(isAllowedQidianFontUrl("http://qdfepccdn.qidian.com/gtimg/qd_anti_spider/AbC12345.ttf")).toBe(false);
        expect(isAllowedQidianFontUrl("https://evil.example.com/gtimg/qd_anti_spider/AbC12345.ttf")).toBe(false);

        const dirty = `玄鉴\u{187b0}仙族\ue50b`;
        expect(containsCipherCodepoints(dirty)).toBe(true);
        expect(stripCipherCodepoints(dirty)).toBe("玄鉴仙族");
    });

    it("WOFF1 表解压强制限制 maxOutputLength，拦截谎报 origLength 的 deflate 压缩炸弹（MF-2）", () => {
        const bombCompressed = deflateSync(Buffer.alloc(128 * 1024, 0));
        expect(bombCompressed.byteLength).toBeLessThan(1024);

        const fakeOrigLen = 256;
        const headerAndDirBytes = 44 + 2 * 20;
        const totalSize = headerAndDirBytes + bombCompressed.byteLength * 2;
        const buf = new Uint8Array(totalSize);
        const view = new DataView(buf.buffer);

        // wOFF signature = 0x774F4646, numTables = 2 ("cmap" + "CFF ")
        view.setUint32(0, 0x774f4646, false);
        view.setUint32(8, totalSize, false);
        view.setUint16(12, 2, false);

        const writeTagAndEntry = (entryIndex: number, tag: string, dataOffset: number) => {
            const rec = 44 + entryIndex * 20;
            for (let i = 0; i < 4; i += 1) {
                buf[rec + i] = tag.charCodeAt(i);
            }
            view.setUint32(rec + 4, dataOffset, false);
            view.setUint32(rec + 8, bombCompressed.byteLength, false);
            view.setUint32(rec + 12, fakeOrigLen, false);
            buf.set(bombCompressed, dataOffset);
        };

        writeTagAndEntry(0, "cmap", headerAndDirBytes);
        writeTagAndEntry(1, "CFF ", headerAndDirBytes + bombCompressed.byteLength);

        expect(() => extractWoff1GlyphContours(buf)).toThrow();
    });
});
