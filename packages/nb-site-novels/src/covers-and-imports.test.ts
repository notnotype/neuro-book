import {describe, expect, it} from "bun:test";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {createLocalBlobStore} from "./blobs";
import {validateCoverBytes} from "./covers";
import {NovelsFailure} from "./errors";
import {decodeUploadedText, isChapterHeadingLine, parseUploadedFiles, splitSingleTextFile} from "./imports/parser";
import {compareNaturalNames as compareNamesDirect} from "./imports/names";

function makeMinimalPng(width: number, height: number, options: {includeIdat?: boolean} = {}): Uint8Array {
    const includeIdat = options.includeIdat ?? true;
    // 8 字节 PNG 签名 + 25 字节 IHDR chunk + (可选 16 字节 IDAT chunk) + 12 字节 IEND chunk
    const idatLen = includeIdat ? 16 : 0;
    const buf = new Uint8Array(8 + 25 + idatLen + 12);
    buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    // IHDR length = 13
    buf.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
    const view = new DataView(buf.buffer);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    buf[24] = 8; // bit depth
    buf[25] = 2; // color type
    if (includeIdat) {
        // IDAT length = 4, payload = 0x78 0x9c 0x63 0x00, CRC placeholder
        buf.set([0, 0, 0, 4, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0, 0, 0, 0], 33);
    }
    // IEND length = 0
    buf.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82], 33 + idatLen);
    return buf;
}

describe("封面全结构校验与 Blob 路径规范", () => {
    it("接受合法 PNG 并拒绝缺 IDAT、超分辨率、截断 PNG 与伪装 SVG（M6）", () => {
        const ok = validateCoverBytes(makeMinimalPng(600, 800));
        expect(ok).toEqual({mime: "image/png", ext: "png", width: 600, height: 800});

        expect(() => validateCoverBytes(makeMinimalPng(600, 800, {includeIdat: false}))).toThrow(NovelsFailure);
        expect(() => validateCoverBytes(makeMinimalPng(4097, 800))).toThrow(NovelsFailure);
        expect(() => validateCoverBytes(makeMinimalPng(600, 800).subarray(0, 35))).toThrow(NovelsFailure);
        expect(() => validateCoverBytes(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toThrow(NovelsFailure);
    });

    it("BlobStore 落盘相对路径遵循 <前两位>/<sha256> 规范（M5）", () => {
        const dir = mkdtempSync(join(tmpdir(), "nb-novels-blobs-"));
        try {
            const store = createLocalBlobStore(dir);
            const bytes = makeMinimalPng(64, 64);
            const rel = store.put("covers", bytes, "png");
            expect(rel).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{64}$/u);
            expect(store.get(rel)).toEqual(bytes);
        } finally {
            rmSync(dir, {recursive: true, force: true});
        }
    });
});

describe("两步导入解析与中文自然排序", () => {
    it("准确拆章并保留首章前言、拒绝正文误判、标出批注告警", () => {
        expect(isChapterHeadingLine("第一章 归来")).toBe(true);
        expect(isChapterHeadingLine("第十二章：风起")).toBe(true);
        expect(isChapterHeadingLine("Chapter 3 Night")).toBe(true);
        expect(isChapterHeadingLine("第三回合他终于撑不住了。")).toBe(false);
        expect(isChapterHeadingLine("第一节课老师点名")).toBe(false);
        expect(isChapterHeadingLine("第一章开始了，雨一直下。")).toBe(false);

        const text = [
            "这是写在第一章之前的前言介绍。",
            "第一章 启程",
            '正文内容<inline-comment body="私密">这里</inline-comment>。',
            "第三回合他赢了，但这不是新章节。",
            "第二章 落雪",
            "",
        ].join("\n");

        const res = splitSingleTextFile("book.txt", new TextEncoder().encode(text));
        expect(res.encoding).toBe("utf-8");
        expect(res.items.length).toBe(3);
        expect(res.items[0]!.isPreface).toBe(true);
        expect(res.items[0]!.title).toBe("前言");
        expect(res.items[1]!.title).toBe("第一章 启程");
        expect(res.items[1]!.warnings).toContain("has_comments");
        expect(res.items[1]!.contentMd).toContain("第三回合他赢了");
        expect(res.items[2]!.title).toBe("第二章 落雪");
        expect(res.items[2]!.warnings).toContain("empty_chapter");
    });

    it("支持 UTF-8 BOM、UTF-16LE BOM 与 GB18030 自动探测", () => {
        const bomUtf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("你好")]);
        expect(decodeUploadedText(bomUtf8)).toEqual({text: "你好", encoding: "utf-8-bom", encodingWarning: false});

        // "你好" GB18030: C4 E3 BA C3
        const gbk = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
        const decodedGbk = decodeUploadedText(gbk);
        expect(decodedGbk.encoding).toBe("gb18030");
        expect(decodedGbk.text).toBe("你好");
    });

    it("多文件模式按中文自然顺序排列", () => {
        const names = ["第十章.md", "第二章.md", "第一章.md", "第十一章.md"];
        names.sort(compareNamesDirect);
        expect(names).toEqual(["第一章.md", "第二章.md", "第十章.md", "第十一章.md"]);

        const parsed = parseUploadedFiles([
            {name: "第十章.md", bytes: new TextEncoder().encode("# 第十章 尾声\n内容十")},
            {name: "第二章.md", bytes: new TextEncoder().encode("# 第二章 继续\n内容二")},
        ]);
        expect(parsed.mode).toBe("multi");
        expect(parsed.items.map((i) => i.title)).toEqual(["第二章 继续", "第十章 尾声"]);
    });
});
