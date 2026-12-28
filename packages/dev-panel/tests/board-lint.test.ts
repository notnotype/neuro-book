import {afterEach, describe, expect, test} from "bun:test";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {deflateSync} from "node:zlib";
import type {Warning} from "../src/core/errors.js";
import {cleanupFixtures, createFixture, git, type CliEnvelope} from "./git-fixture.js";

afterEach(async () => {
    await cleanupFixtures();
});

const TASK_DIR = ".agents/works/w00001-seed/tasks/t01-seed";
const DIR = `${TASK_DIR}/artifacts/review`;

/** 生成合法的 PNG 字节（`image-meta` 与浏览器都认得出），用来测不同像素宽高的检查。 */
function pngWithSize(width: number, height: number, fillByte = 0): Uint8Array {
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crcTable[n] = c >>> 0;
    }
    const crc32 = (buf: Uint8Array) => {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Uint8Array) => {
        const out = new Uint8Array(12 + data.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, data.length);
        for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
        out.set(data, 8);
        view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
        return out;
    };
    const ihdr = new Uint8Array(13);
    const ihdrView = new DataView(ihdr.buffer);
    ihdrView.setUint32(0, width);
    ihdrView.setUint32(4, height);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 0; // grayscale (1 byte per pixel, compresses to tiny size)
    const raw = new Uint8Array((width + 1) * height);
    if (fillByte !== 0) {
        for (let y = 0; y < height; y += 1) raw[y * (width + 1) + 1] = fillByte;
    }
    const idat = deflateSync(raw, {level: 1});
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
    const total = parts.reduce((sum, p) => sum + p.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

type LintItem = {file: string; line: number | null; questionId?: string | null; summary?: string};

function warningItems(envelope: CliEnvelope | null, code: string): LintItem[] {
    const found = envelope?.warnings.filter((w: Warning) => w.code === code) ?? [];
    return found.flatMap((w) => {
        const items = (w.details as {items?: LintItem[]} | undefined)?.items;
        return Array.isArray(items) ? items : [];
    });
}

function warningCodes(envelope: CliEnvelope | null): string[] {
    return (envelope?.warnings ?? []).map((w) => w.code);
}

function marksJson(marks: Array<{category: string; box: {x: number; y: number; w: number; h: number}; label: string}>, numbering?: "continue" | "parallel"): string {
    return JSON.stringify({
        categories: [
            {id: "g", name: "绿", color: "#0b7a53"},
            {id: "r", name: "红", color: "#c2203f"},
        ],
        ...(numbering ? {numbering} : {}),
        marks,
    }, null, 2);
}

describe("发布时的 7 项结构检查（只警告、不拦发布，带文件与行号）", () => {
    test("1. marks_after_last_question：最后一题后面未收折的标注报文件与行号；收进 details/archive、在最后一题内、0 题板与跨文件子页不报", async () => {
        const fixture = await createFixture("lint-marks-after");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngWithSize(1000, 700));
        await fixture.write(`${DIR}/marks/a.marks.json`, marksJson([
            {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "第一处"},
        ]));
        await fixture.write(`${DIR}/marks/b.marks.json`, marksJson([
            {category: "r", box: {x: 60, y: 10, w: 20, h: 20}, label: "页尾漏折"},
        ]));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>评审板</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙">',
            "  <h2>第 1 题</h2>",
            '  <figure data-nbdev-marks="marks/a.marks.json"><img src="img/a.png" alt="甲"></figure>',
            "</section>",
            '<section class="tail">',
            '  <figure data-nbdev-marks="marks/b.marks.json"><img src="img/a.png" alt="乙"></figure>',
            "</section>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        expect(warningCodes(res.json)).toContain("marks_after_last_question");
        expect(warningItems(res.json, "marks_after_last_question")).toEqual([
            expect.objectContaining({file: "index.html", line: 7}),
        ]);

        // 豁免：收进 <details> 与 [data-nbdev-archive]，且跨文件子页有标注不与主入口混算。
        await fixture.write(`${DIR}/sub.html`, [
            "<!doctype html><title>子页</title>",
            '<figure data-nbdev-marks="marks/b.marks.json"><img src="img/a.png" alt="子页"></figure>',
        ].join("\n"));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>评审板</title>",
            '<a href="sub.html">子页</a>',
            '<section data-nbdev-question="q1" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙">',
            "  <h2>第 1 题</h2>",
            '  <figure data-nbdev-marks="marks/a.marks.json"><img src="img/a.png" alt="甲"></figure>',
            "</section>",
            '<details><summary>记录</summary><figure data-nbdev-marks="marks/b.marks.json"><img src="img/a.png" alt="收折"></figure></details>',
            '<div data-nbdev-archive><figure data-nbdev-marks="marks/b.marks.json"><img src="img/a.png" alt="归档"></figure></div>',
        ].join("\n"));
        const ok = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(ok.exitCode).toBe(0);
        expect(warningCodes(ok.json)).not.toContain("marks_after_last_question");
    });

    test("2. question_far_from_visual：顶上原型底下堆题、单题塞太多图或字数过多均报行号；data-nbdev-text-only、紧邻画面与纯文字页不报", async () => {
        const fixture = await createFixture("lint-far-visual");
        await fixture.write(`${DIR}/demo.html`, "<!doctype html><title>原型</title><p>活原型</p>");
        await fixture.write(`${DIR}/img/shot.png`, "");
        await writeFile(join(fixture.main, DIR, "img/shot.png"), pngWithSize(1000, 700));
        const manyImgs = Array.from({length: 11}, () => '<img src="img/shot.png" alt="图">').join("");
        const longProse = "这是一段很长的背景说明文字用于测试跨多屏阅读脱节。".repeat(60);

        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>脱节反例</title>",
            '<div class="top-stage" data-nbdev-embed="demo.html"></div>',
            '<section class="intro"><p>先讲背景</p></section>',
            '<section data-nbdev-question="q-far" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙"><h2>远离原型</h2></section>',
            '<section data-nbdev-question="q-text-ok" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙" data-nbdev-text-only><h2>纯文字豁免</h2></section>',
            `<section data-nbdev-question="q-many" data-nbdev-type="confirm"><h2>塞 11 张未分组图</h2>${manyImgs}</section>`,
            `<section data-nbdev-question="q-long" data-nbdev-type="confirm"><h2>长文跨多屏</h2><img src="img/shot.png" alt="图"><p>${longProse}</p></section>`,
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        const items = warningItems(res.json, "question_far_from_visual");
        expect(items.map((item) => [item.file, item.line, item.questionId])).toEqual([
            ["index.html", 4, "q-far"],
            ["index.html", 6, "q-many"],
            ["index.html", 7, "q-long"],
        ]);

        // 紧邻画面的板 + 显式纯文字题 + 选项内分组多图：零警告。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>紧邻正例</title>",
            '<section data-nbdev-question="q-ok" data-nbdev-type="single">',
            "  <h2>选哪套</h2>",
            '  <div data-nbdev-option="a"><h3>甲</h3><img src="img/shot.png"><img src="img/shot.png"><img src="img/shot.png"><img src="img/shot.png"></div>',
            '  <div data-nbdev-option="b"><h3>乙</h3><img src="img/shot.png"><img src="img/shot.png"><img src="img/shot.png"><img src="img/shot.png"></div>',
            "</section>",
            '<section data-nbdev-question="q-text-ok" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙" data-nbdev-text-only><h2>命名选哪个</h2></section>',
        ].join("\n"));
        const clean = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(clean.exitCode).toBe(0);
        expect(warningCodes(clean.json)).not.toContain("question_far_from_visual");
    });

    test("3. duplicate_marks：同图框重叠或同分类同标签报 marks.json 文件与行号；parallel 对照图不报", async () => {
        const fixture = await createFixture("lint-dup-marks");
        await fixture.write(`${DIR}/img/page.png`, "");
        await writeFile(join(fixture.main, DIR, "img/page.png"), pngWithSize(1000, 700));
        await fixture.write(`${DIR}/marks/a.marks.json`, marksJson([
            {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "主区白纸"},
            {category: "r", box: {x: 11, y: 10, w: 20, h: 20}, label: "几乎同一个框"},
        ]));
        await fixture.write(`${DIR}/marks/b.marks.json`, marksJson([
            {category: "g", box: {x: 60, y: 60, w: 15, h: 15}, label: "主区白纸"},
        ]));
        await fixture.write(`${DIR}/marks/parallel.marks.json`, marksJson([
            {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "主区白纸"},
        ], "parallel"));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>重复标注</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm">',
            "  <h2>核对</h2>",
            '  <figure data-nbdev-marks="marks/a.marks.json"><img src="img/page.png" alt="a"></figure>',
            '  <figure data-nbdev-marks="marks/b.marks.json"><img src="img/page.png" alt="b"></figure>',
            '  <figure data-nbdev-marks="marks/parallel.marks.json"><img src="img/page.png" alt="对照"></figure>',
            "</section>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        const items = warningItems(res.json, "duplicate_marks");
        // a.marks.json 第 2 条（IoU >= 0.7）与 b.marks.json 第 1 条（同 category+label）被报出；parallel.marks.json 豁免不报。
        expect(items.map((item) => item.file)).toEqual(["marks/a.marks.json", "marks/b.marks.json"]);
        expect(items.every((item) => typeof item.line === "number" && item.line > 1)).toBe(true);
    });

    test("4. custom_image_viewer：内联脚本与外链 .js 自写看图层报出文件与行号；含 <dialog> 或 data-nbdev-no-zoom 不报", async () => {
        const fixture = await createFixture("lint-custom-viewer");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngWithSize(1000, 700));
        await fixture.write(`${DIR}/viewer.js`, [
            "// 自定义脚本",
            'const overlay = document.getElementById("imageViewer");',
            'document.querySelectorAll("img").forEach((img) => {',
            '  img.addEventListener("click", () => overlay.classList.add("open"));',
            "});",
        ].join("\n"));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>自写看图层</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm">',
            '  <h2>看图</h2><img src="img/a.png" alt="a">',
            "</section>",
            '<div id="imageViewer"></div>',
            '<script src="viewer.js"></script>',
            "<script>",
            "function init() {",
            '  const lb = document.getElementById("lightbox");',
            '  document.body.addEventListener("click", () => lb.classList.add("open"));',
            "}",
            "</script>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        expect(warningCodes(res.json)).toContain("custom_image_viewer");
        const items = warningItems(res.json, "custom_image_viewer");
        expect(items).toEqual(expect.arrayContaining([
            expect.objectContaining({file: "index.html", line: 9}),
            expect.objectContaining({file: "viewer.js", line: 2}),
        ]));

        // 加 <dialog> 或 data-nbdev-no-zoom 后不报。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>用原生 dialog</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm">',
            '  <h2>看图</h2><img src="img/a.png" alt="a">',
            "</section>",
            '<dialog id="imageViewer"></dialog>',
            '<script src="viewer.js"></script>',
        ].join("\n"));
        const ok = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(ok.exitCode).toBe(0);
        expect(warningCodes(ok.json)).not.toContain("custom_image_viewer");
    });

    test("5. image_too_small：标 3+ 处的低清源图、裁图过小、大图硬缩、compare 并排 >=3 张整屏图报行号；data-nbdev-small-ok、小图标与手机 1:1 图不报", async () => {
        const fixture = await createFixture("lint-small-img");
        await fixture.write(`${DIR}/img/tiny-src.png`, "");
        await writeFile(join(fixture.main, DIR, "img/tiny-src.png"), pngWithSize(480, 320));
        await fixture.write(`${DIR}/img/wide.png`, "");
        await writeFile(join(fixture.main, DIR, "img/wide.png"), pngWithSize(1440, 900));
        await fixture.write(`${DIR}/img/phone.png`, "");
        await writeFile(join(fixture.main, DIR, "img/phone.png"), pngWithSize(390, 844));
        await fixture.write(`${DIR}/img/icon.png`, "");
        await writeFile(join(fixture.main, DIR, "img/icon.png"), pngWithSize(48, 48));
        await fixture.write(`${DIR}/marks/three.marks.json`, marksJson([
            {category: "g", box: {x: 5, y: 5, w: 15, h: 15}, label: "一"},
            {category: "g", box: {x: 35, y: 5, w: 15, h: 15}, label: "二"},
            {category: "g", box: {x: 65, y: 5, w: 15, h: 15}, label: "三"},
        ]));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>小图反例</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm">',
            "  <h2>看图</h2>",
            '  <figure data-nbdev-marks="marks/three.marks.json"><img src="img/tiny-src.png" alt="低清标3处"></figure>',
            '  <img src="img/wide.png" width="300" alt="大图硬缩">',
            '  <img src="img/tiny-src.png" data-nbdev-crop="0,0,25,25" alt="裁出来只有120px">',
            '  <div data-nbdev-compare><img src="img/wide.png"><img src="img/wide.png"><img src="img/wide.png"></div>',
            '  <img src="img/wide.png" width="300" data-nbdev-small-ok alt="写明豁免">',
            '  <img src="img/phone.png" style="max-width: 390px" alt="手机1:1">',
            '  <img src="img/icon.png" width="48" alt="小图标">',
            "</section>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        const items = warningItems(res.json, "image_too_small");
        expect(items.map((item) => [item.file, item.line])).toEqual([
            ["index.html", 4],
            ["index.html", 5],
            ["index.html", 6],
            ["index.html", 7],
        ]);
    });

    test("6. custom_choice_missing_other：自绘单/多选题缺“其他，按我说的来”报行号；非自绘、带 other/__other__ 与确认/文字题不报", async () => {
        const fixture = await createFixture("lint-custom-other");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngWithSize(1000, 700));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>自绘缺其他</title>",
            '<body data-nbdev-ui="custom">',
            '<section data-nbdev-question="q-miss" data-nbdev-type="single">',
            '  <h2>缺其他</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="b">乙</button>',
            '  <textarea placeholder="备注不算选项"></textarea>',
            "</section>",
            '<section data-nbdev-question="q-builtin" data-nbdev-type="multi">',
            '  <h2>有内建其他</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="b">乙</button>',
            '  <button data-pick-val="__other__">其他，按我说的来</button>',
            "</section>",
            '<section data-nbdev-question="q-explicit" data-nbdev-type="single">',
            '  <h2>有显式 other</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="other">按我说的来</button>',
            "</section>",
            '<section data-nbdev-question="q-confirm" data-nbdev-type="confirm">',
            '  <h2>确认题不需要其他</h2><img src="img/a.png">',
            "</section>",
            "</body>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        const items = warningItems(res.json, "custom_choice_missing_other");
        expect(items.map((item) => [item.file, item.line, item.questionId])).toEqual([
            ["index.html", 3, "q-miss"],
        ]);

        // 普通非自绘板由平台自动补“其他，按我说的来”，不报。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>普通板</title>",
            '<section data-nbdev-question="q-normal" data-nbdev-type="single">',
            '  <h2>普通单选</h2><img src="img/a.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
        ].join("\n"));
        const normal = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(normal.exitCode).toBe(0);
        expect(warningCodes(normal.json)).not.toContain("custom_choice_missing_other");
    });

    test("7. reused_question_id：已答题重画画面或换选项却沿用旧题号报行号（含先提交再发布与原地覆写图片）；未答题、未改画面与换新题号不报", async () => {
        const fixture = await createFixture("lint-reused-qid");
        await fixture.write(`${DIR}/img/hero.png`, "");
        await writeFile(join(fixture.main, DIR, "img/hero.png"), pngWithSize(1000, 700, 1));
        await fixture.write(`${DIR}/img/keep.png`, "");
        await writeFile(join(fixture.main, DIR, "img/keep.png"), pngWithSize(1000, 700, 2));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>第 1 版</title>",
            '<section data-nbdev-question="sheet-look" data-nbdev-type="single">',
            '  <h2>选哪种画法</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="dock">底条展开</div><div data-nbdev-option="paper">白纸双列</div>',
            "</section>",
            '<section data-nbdev-question="q-img-redraw" data-nbdev-type="single">',
            '  <h2>主视觉行吗</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="ok">行</div><div data-nbdev-option="other">按我说的来</div>',
            "</section>",
            '<section data-nbdev-question="q-untouched" data-nbdev-type="single">',
            '  <h2>不动这题</h2><img src="img/keep.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
            '<section data-nbdev-question="q-unanswered" data-nbdev-type="single">',
            '  <h2>还没答的题</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
        ].join("\n"));

        const v1 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(v1.exitCode).toBe(0);

        // 模拟开发者答了前三题（sheet-look 选 __other__，类似 sheet v1；q-img-redraw 选 ok；q-untouched 选 a），q-unanswered 未答。
        const ans = await fixture.cli([
            "answers", "record", "w00001", "t01", "review",
            "--set", "sheet-look=__other__",
            "--comment", "sheet-look=都不好看",
            "--set", "q-img-redraw=ok",
            "--set", "q-untouched=a",
            "--as", "bob", "--json",
        ]);
        expect(ans.exitCode).toBe(0);

        // 重画：sheet-look 换了选项、q-img-redraw 的 hero.png 原地覆盖新字节、q-untouched 不动、q-unanswered 也改了图；先 git commit 再发布（复现 sheet v2 顺序）。
        await writeFile(join(fixture.main, DIR, "img/hero.png"), pngWithSize(1000, 700, 99));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>第 2 版</title>",
            '<section data-nbdev-question="sheet-look" data-nbdev-type="single">',
            '  <h2>重画后选哪种样子</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="all-open">选项按钮版</div><div data-nbdev-option="radio-row">单选圈版</div>',
            "</section>",
            '<section data-nbdev-question="q-img-redraw" data-nbdev-type="single">',
            '  <h2>主视觉行吗</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="ok">行</div><div data-nbdev-option="other">按我说的来</div>',
            "</section>",
            '<section data-nbdev-question="q-untouched" data-nbdev-type="single">',
            '  <h2>不动这题</h2><img src="img/keep.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
            '<section data-nbdev-question="q-unanswered" data-nbdev-type="single">',
            '  <h2>还没答的题</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
        ].join("\n"));
        await git(fixture.main, "add", "--", `${DIR}/index.html`, `${DIR}/img/hero.png`);
        await git(fixture.main, "commit", "--quiet", "-m", "redraw board before publish");

        const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(v2.exitCode).toBe(0);
        const items = warningItems(v2.json, "reused_question_id");
        expect(items.map((item) => [item.file, item.line, item.questionId])).toEqual([
            ["index.html", 2, "sheet-look"],
            ["index.html", 6, "q-img-redraw"],
        ]);

        // 换新题号后发布：不再触发 reused_question_id。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>第 3 版</title>",
            '<section data-nbdev-question="sheet-pick" data-nbdev-type="single">',
            '  <h2>重画后选哪种样子</h2><img src="img/hero.png">',
            '  <div data-nbdev-option="all-open">选项按钮版</div><div data-nbdev-option="radio-row">单选圈版</div>',
            "</section>",
            '<section data-nbdev-question="q-untouched" data-nbdev-type="single">',
            '  <h2>不动这题</h2><img src="img/keep.png">',
            '  <div data-nbdev-option="a">甲</div><div data-nbdev-option="b">乙</div>',
            "</section>",
        ].join("\n"));
        const v3 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(v3.exitCode).toBe(0);
        expect(warningCodes(v3.json)).not.toContain("reused_question_id");
    });

    test("普通文本输出在警告行下缩进列出文件与行号明细，且照常发布成功（退出码 0）", async () => {
        const fixture = await createFixture("lint-human-output");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngWithSize(1000, 700));
        await fixture.write(`${DIR}/marks/a.marks.json`, marksJson([
            {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "页尾标注"},
        ]));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>文本输出</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm"><h2>第 1 题</h2><img src="img/a.png"></section>',
            '<figure data-nbdev-marks="marks/a.marks.json"><img src="img/a.png"></figure>',
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob"]);
        expect(res.exitCode).toBe(0);
        expect(res.stderr).toContain("警告 [marks_after_last_question]");
        expect(res.stderr).toContain("  index.html:3 ");
    });
});
