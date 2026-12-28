import {afterEach, describe, expect, test} from "bun:test";
import {chmod, mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {deflateSync} from "node:zlib";
import {publishArtifact} from "../src/core/artifact-ops.js";
import {artifactFileSet, readArtifact} from "../src/core/artifacts.js";
import {lintArtifactBoard} from "../src/core/board-lint.js";
import type {Warning} from "../src/core/errors.js";
import type {SessionCaller} from "../src/core/identity.js";
import {locateRepository} from "../src/core/repo.js";
import {cleanupFixtures, createFixture, git, type CliEnvelope} from "./git-fixture.js";

const restoreModes: string[] = [];
afterEach(async () => {
    for (const file of restoreModes.splice(0)) {
        try { await chmod(file, 0o644); } catch {}
    }
    await cleanupFixtures();
});

const TASK_DIR = ".agents/works/w00001-seed/tasks/t01-seed";
const DIR = `${TASK_DIR}/artifacts/review`;
const REF = {workId: "w00001-seed", taskId: "t01-seed", artifactId: "review"};
const bob: SessionCaller = {kind: "session", ref: {key: "external:bob", agent: "external", sessionId: null, label: "bob", parentSessionId: null, nestedSessionId: null}, via: "as", process: null, herdr: null};

/** 生成最小合法 PNG 字节，用于图片覆盖测试。 */
function pngBytes(fillByte = 0): Uint8Array {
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
    ihdrView.setUint32(0, 8);
    ihdrView.setUint32(4, 8);
    ihdr[8] = 8;
    ihdr[9] = 0;
    const raw = new Uint8Array(9 * 8);
    if (fillByte !== 0) for (let y = 0; y < 8; y += 1) raw[y * 9 + 1] = fillByte;
    const idat = deflateSync(raw, {level: 1});
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

type LintItem = {file: string; line: number | null; path?: string; questionId?: string | null; summary?: string};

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

describe("发布时的结构检查（只警告、绝不阻断发布）", () => {
    test("1. marks_after_last_question：最后一题后面未收折的标注报文件与行号；收进 details/archive、最后一题内、0 题板与跨文件子页不报", async () => {
        const fixture = await createFixture("lint-marks-after");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngBytes(1));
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
        expect(warningItems(res.json, "marks_after_last_question")).toEqual([
            expect.objectContaining({file: "index.html", line: 7}),
        ]);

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

    test("2. question_far_from_visual：原型与题隔开时报错；已答题、紧跟原型下方的几道短题、data-nbdev-text-only 与纯文字页不报", async () => {
        const fixture = await createFixture("lint-far-visual");
        await fixture.write(`${DIR}/demo.html`, "<!doctype html><title>原型</title><p>活原型</p>");
        await fixture.write(`${DIR}/img/shot.png`, "");
        await writeFile(join(fixture.main, DIR, "img/shot.png"), pngBytes(1));

        // 2a. 反例：原型在顶部、中间隔了说明节，后面放两道题 + 一道纯文字豁免题。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>脱节反例</title>",
            '<div class="top-stage" data-nbdev-embed="demo.html"></div>',
            '<section class="intro"><p>先讲一大段改前改后的背景差异说明</p></section>',
            '<section data-nbdev-question="q-far" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙"><h2>远离原型</h2></section>',
            '<section data-nbdev-question="q-far-2" data-nbdev-type="confirm"><h2>同样远离原型</h2></section>',
            '<section data-nbdev-question="q-text-ok" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙" data-nbdev-text-only><h2>纯文字豁免</h2></section>',
        ].join("\n"));
        const v1 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(v1.exitCode).toBe(0);
        expect(warningItems(v1.json, "question_far_from_visual").map((item) => [item.file, item.line, item.questionId])).toEqual([
            ["index.html", 4, "q-far"],
            ["index.html", 5, "q-far-2"],
        ]);

        // 2b. 已答的题在发新版时不再重复报 question_far_from_visual（未答的 q-far-2 仍报）。
        await fixture.cli(["answers", "record", "w00001", "t01", "review", "--set", "q-far=a", "--as", "bob", "--json"]);
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>脱节反例 v2</title>",
            '<div class="top-stage" data-nbdev-embed="demo.html"></div>',
            '<section class="intro"><p>先讲一大段改前改后的背景差异说明</p></section>',
            '<section data-nbdev-question="q-far" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙"><h2>远离原型</h2></section>',
            '<section data-nbdev-question="q-far-2" data-nbdev-type="confirm"><h2>同样远离原型</h2></section>',
        ].join("\n"));
        const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(v2.exitCode).toBe(0);
        expect(warningItems(v2.json, "question_far_from_visual").map((item) => item.questionId)).toEqual(["q-far-2"]);

        // 2c. 紧跟在同一个顶部原型（或一组图）下面的 3 道短决策题（如 w00066/t15/settings、w00022/t15/sessions-design）：不误报。
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>单原型紧跟短题</title>",
            '<section><div data-nbdev-embed="demo.html"></div></section>',
            '<section data-nbdev-question="s-q1" data-nbdev-type="single" data-nbdev-options="yes:定稿|fix:微调"><h2>1. 整体布局行吗？</h2></section>',
            '<section data-nbdev-question="s-q2" data-nbdev-type="confirm"><h2>2. 岗位松紧要不要去掉？</h2></section>',
            '<section data-nbdev-question="s-q3" data-nbdev-type="single" data-nbdev-options="merge:合并|keep:单页"><h2>3. 外部 Agent 放哪？</h2></section>',
        ].join("\n"));
        const v3 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(v3.exitCode).toBe(0);
        expect(warningCodes(v3.json)).not.toContain("question_far_from_visual");
    });

    test("3. duplicate_marks：同图框重叠或同分类同标签按第几条标注（marks[i]）报出；parallel 对照图不报", async () => {
        const fixture = await createFixture("lint-dup-marks");
        await fixture.write(`${DIR}/img/page.png`, "");
        await writeFile(join(fixture.main, DIR, "img/page.png"), pngBytes(1));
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
        expect(items.map((item) => [item.file, item.path, item.line])).toEqual([
            ["marks/a.marks.json", "marks[1]", null],
            ["marks/b.marks.json", "marks[0]", null],
        ]);
    });

    test("4. custom_image_viewer：内联与外链脚本自写看图层报文件与行号；正则里的引号不击穿注释；含 <dialog> 或 data-nbdev-no-zoom 不报", async () => {
        const fixture = await createFixture("lint-custom-viewer");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngBytes(1));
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
        expect(warningItems(res.json, "custom_image_viewer")).toEqual(expect.arrayContaining([
            expect.objectContaining({file: "index.html", line: 9}),
            expect.objectContaining({file: "viewer.js", line: 2}),
        ]));

        // 正则里的引号 + 注释里的 Lightbox 不误报（t29 review v1 prototype/app.js:187）。
        await fixture.write(`${DIR}/viewer.js`, [
            'const esc = (s) => String(s).replace(/"/g, "&quot;");',
            "// ---- Build Lightbox Gallery ----",
            'document.body.addEventListener("click", () => {});',
        ].join("\n"));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>正则不误报</title>",
            '<section data-nbdev-question="q1" data-nbdev-type="confirm"><h2>看图</h2><img src="img/a.png" alt="a"></section>',
            '<script src="viewer.js"></script>',
        ].join("\n"));
        const safeRegex = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(safeRegex.exitCode).toBe(0);
        expect(warningCodes(safeRegex.json)).not.toContain("custom_image_viewer");
    });

    test("5. custom_choice_missing_other：自绘选择题缺出口报行号；含 other/__other__ 或“都不合适”出口+输入框、确认题与普通板不报", async () => {
        const fixture = await createFixture("lint-custom-other");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngBytes(1));
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>自绘缺其他</title>",
            '<body data-nbdev-ui="custom">',
            '<section data-nbdev-question="q-miss" data-nbdev-type="single">',
            '  <h2>缺出口（只有候选和备注框）</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="b">乙</button>',
            '  <textarea placeholder="备注不算选项"></textarea>',
            "</section>",
            '<section data-nbdev-question="q-none-escape" data-nbdev-type="single">',
            '  <h2>有都不合适出口加输入框（如 w00066/t11）</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="none">都不合适，写在下面</button>',
            '  <textarea placeholder="写想法"></textarea>',
            "</section>",
            '<section data-nbdev-question="q-none-no-input" data-nbdev-type="single">',
            '  <h2>只有都不合适但没输入框</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="none">都不合适</button>',
            "</section>",
            '<section data-nbdev-question="q-builtin" data-nbdev-type="multi">',
            '  <h2>有内建其他</h2><img src="img/a.png">',
            '  <button data-nbdev-option="a">甲</button><button data-nbdev-option="b">乙</button>',
            '  <button data-pick-val="__other__">其他，按我说的来</button>',
            "</section>",
            '<section data-nbdev-question="q-confirm" data-nbdev-type="confirm"><h2>确认题</h2><img src="img/a.png"></section>',
            "</body>",
        ].join("\n"));

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(res.exitCode).toBe(0);
        expect(warningItems(res.json, "custom_choice_missing_other").map((item) => [item.file, item.line, item.questionId])).toEqual([
            ["index.html", 3, "q-miss"],
            ["index.html", 13, "q-none-no-input"],
        ]);
    });

    test("6. reused_question_id：静图/选项重画沿用旧题号报行号；right-final 与 filter-review 式的 <template> 子页改动未换题号也要报", async () => {
        // 6a. 传统静图与选项变化（复现 sheet v2 与原地覆写图片）
        {
            const fixture = await createFixture("lint-reused-static");
            await fixture.write(`${DIR}/img/hero.png`, "");
            await writeFile(join(fixture.main, DIR, "img/hero.png"), pngBytes(1));
            await fixture.write(`${DIR}/img/keep.png`, "");
            await writeFile(join(fixture.main, DIR, "img/keep.png"), pngBytes(2));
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
            ].join("\n"));
            expect((await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"])).exitCode).toBe(0);
            expect((await fixture.cli([
                "answers", "record", "w00001", "t01", "review",
                "--set", "sheet-look=__other__", "--comment", "sheet-look=都不好看",
                "--set", "q-img-redraw=ok", "--set", "q-untouched=a",
                "--as", "bob", "--json",
            ])).exitCode).toBe(0);

            await writeFile(join(fixture.main, DIR, "img/hero.png"), pngBytes(99));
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
            ].join("\n"));
            await git(fixture.main, "add", "--", `${DIR}/index.html`, `${DIR}/img/hero.png`);
            await git(fixture.main, "commit", "--quiet", "-m", "redraw before publish");

            const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
            expect(v2.exitCode).toBe(0);
            expect(warningItems(v2.json, "reused_question_id").map((item) => [item.file, item.line, item.questionId])).toEqual([
                ["index.html", 2, "sheet-look"],
                ["index.html", 6, "q-img-redraw"],
            ]);
        }

        // 6b. right-final 写法：原型放在 <template><div data-nbdev-embed="draft.html"></div></template>，脚本挂到 #host；改了 draft.html 没换题号必须提醒。
        {
            const fixture = await createFixture("lint-reused-right-final");
            const rfDir = `${TASK_DIR}/artifacts/right-final`;
            await fixture.write(`${rfDir}/draft.html`, "<!doctype html><title>右侧栏 v1</title><div>第一版右侧栏</div>");
            await fixture.write(`${rfDir}/index.html`, [
                "<!doctype html><title>右侧栏：合成稿</title>",
                '<main><section data-nbdev-question="rf-ok" data-nbdev-type="single" data-nbdev-label="右侧栏合成稿">',
                "  <h2>右侧栏合成稿：标题不再跳，行吗？</h2>",
                '  <div id="host"></div>',
                '  <div data-nbdev-option="ok">行，写融合清单</div><div data-nbdev-option="other">其他，按我说的来</div>',
                "</section></main>",
                '<script>window.nbdev?.embed(document.getElementById("host"), "draft.html");</script>',
                '<template><div data-nbdev-embed="draft.html"></div></template>',
            ].join("\n"));
            expect((await fixture.cli(["artifact", "publish", "w00001", "t01", "right-final", "--kind", "design", "--as", "bob", "--json"])).exitCode).toBe(0);
            expect((await fixture.cli(["answers", "record", "w00001", "t01", "right-final", "--set", "rf-ok=other", "--comment", "rf-ok=改一下标题", "--as", "bob", "--json"])).exitCode).toBe(0);

            await fixture.write(`${rfDir}/draft.html`, "<!doctype html><title>右侧栏 v2</title><div>重画后的右侧栏</div>");
            const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "right-final", "--as", "bob", "--json"]);
            expect(v2.exitCode).toBe(0);
            expect(warningItems(v2.json, "reused_question_id")).toEqual([
                expect.objectContaining({file: "index.html", line: 2, questionId: "rf-ok"}),
            ]);
        }

        // 6c. filter-review 写法：双 .host 由脚本挂 filter.html，<template> 声明引用；改了 filter.html 没换题号必须提醒。
        {
            const fixture = await createFixture("lint-reused-filter-review");
            const flDir = `${TASK_DIR}/artifacts/filter-review`;
            await fixture.write(`${flDir}/filter.html`, "<!doctype html><title>筛选 v1</title><div>第一版筛选栏</div>");
            await fixture.write(`${flDir}/index.html`, [
                "<!doctype html><title>筛选只占一行</title>",
                '<main><section data-nbdev-question="fl-pick" data-nbdev-type="single" data-nbdev-label="单行筛选">',
                "  <h2>每一项都带图标，用哪种？</h2>",
                '  <div data-nbdev-option="a">线条图标</div><div class="crop"><div class="host" data-k="a"></div></div>',
                '  <div data-nbdev-option="b">带底图标</div><div class="crop"><div class="host" data-k="b"></div></div>',
                '  <div data-nbdev-option="other">其他，按我说的来</div>',
                "</section></main>",
                '<script>document.querySelectorAll(".host").forEach((h) => window.nbdev?.embed(h, "filter.html"));</script>',
                '<template><div data-nbdev-embed="filter.html"></div></template>',
            ].join("\n"));
            expect((await fixture.cli(["artifact", "publish", "w00001", "t01", "filter-review", "--kind", "design", "--as", "bob", "--json"])).exitCode).toBe(0);
            expect((await fixture.cli(["answers", "record", "w00001", "t01", "filter-review", "--set", "fl-pick=a", "--as", "bob", "--json"])).exitCode).toBe(0);

            await fixture.write(`${flDir}/filter.html`, "<!doctype html><title>筛选 v2</title><div>重画后的筛选栏</div>");
            const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "filter-review", "--as", "bob", "--json"]);
            expect(v2.exitCode).toBe(0);
            expect(warningItems(v2.json, "reused_question_id")).toEqual([
                expect.objectContaining({file: "index.html", line: 2, questionId: "fl-pick"}),
            ]);
        }
    });

    test("7. 坏输入绝不阻断发布（复查报告 1.1 全覆盖）：目录占位、无权限被忽略文件、12000 层嵌套 DOM 与 git 超时都照常发布", async () => {
        // 1a/1b/1c：img 与 script 指向真实目录（EISDIR）
        {
            const fixture = await createFixture("lint-bad-dirs");
            await mkdir(join(fixture.main, DIR, "img"), {recursive: true});
            await mkdir(join(fixture.main, DIR, "sub", "app.js"), {recursive: true});
            await fixture.write(`${DIR}/index.html`, [
                "<!doctype html><title>目录占位</title>",
                '<section data-nbdev-question="q1" data-nbdev-type="confirm">',
                '  <h2>图</h2><img src="img"><img src="img/">',
                "</section>",
                '<script src="sub/app.js"></script>',
            ].join("\n"));
            const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
            expect(res.exitCode).toBe(0);
        }

        // 1d/1e：被 .gitignore 忽略且 chmod 000 的图片与外链脚本（EACCES）
        if (process.platform !== "win32" && typeof process.getuid === "function" && process.getuid() !== 0) {
            const fixture = await createFixture("lint-bad-eacces");
            await fixture.write(`${DIR}/.gitignore`, "*.secret.*\n");
            await fixture.write(`${DIR}/a.secret.png`, "secret");
            await fixture.write(`${DIR}/a.secret.js`, "console.log('secret');");
            const pngPath = join(fixture.main, DIR, "a.secret.png");
            const jsPath = join(fixture.main, DIR, "a.secret.js");
            await chmod(pngPath, 0o000);
            await chmod(jsPath, 0o000);
            restoreModes.push(pngPath, jsPath);
            await fixture.write(`${DIR}/index.html`, [
                "<!doctype html><title>无权限被忽略文件</title>",
                '<section data-nbdev-question="q1" data-nbdev-type="confirm"><h2>图</h2><img src="a.secret.png"></section>',
                '<script src="a.secret.js"></script>',
            ].join("\n"));
            const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
            expect(res.exitCode).toBe(0);
        }

        // 4b：12,000 层嵌套 DOM（不能 RangeError 爆栈，也不能慢到超时）
        {
            const fixture = await createFixture("lint-deep-dom");
            const depth = 12_000;
            const deepHtml = [
                "<!doctype html><title>超深页面</title>",
                '<section data-nbdev-question="q1" data-nbdev-type="confirm"><h2>深页面</h2></section>',
                `${"<div>".repeat(depth)}底${"</div>".repeat(depth)}`,
            ].join("\n");
            await fixture.write(`${DIR}/index.html`, deepHtml);
            const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
            expect(res.exitCode).toBe(0);
        }

        // 5：git 读取历史超时 -> 给提醒写明哪一步没查成，不抛错不挂死
        {
            const fixture = await createFixture("lint-git-timeout");
            await fixture.write(`${DIR}/index.html`, '<!doctype html><title>超时测试</title><section data-nbdev-question="q1" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙"><h2>一</h2></section>');
            const context = await locateRepository(fixture.main);
            await publishArtifact(context, {workRef: "w00001", taskRef: "t01", artifactId: "review", kind: "design"}, {caller: bob, herdr: null});
            await fixture.cli(["answers", "record", "w00001", "t01", "review", "--set", "q1=a", "--as", "bob", "--json"]);
            const snap = await readArtifact(fixture.main, REF);
            const fileSet = await artifactFileSet(fixture.main, REF, {entry: "index.html", seeds: []});
            const slowGit = join(fixture.main, "slow-git.sh");
            await writeFile(slowGit, "#!/bin/sh\nsleep 2\n", {mode: 0o755});
            const warnings = await lintArtifactBoard({
                mainRoot: fixture.main,
                ref: REF,
                fileSet,
                marksByFile: new Map(),
                previous: snap.latest,
                previousPublish: snap.latest,
                answeredIds: new Set(["q1"]),
                questions: snap.latest!.questions,
                gitBinary: slowGit,
                gitTimeoutMs: 50,
            });
            expect(warnings.some((w) => w.code === "board_lint_incomplete" && w.message.includes("旧题号"))).toBe(true);
        }
    }, 30_000);

    test("8. 普通文本输出按 file:line 或 file (marks[i]) 缩进列出明细，且退出码为 0", async () => {
        const fixture = await createFixture("lint-human-output");
        await fixture.write(`${DIR}/img/a.png`, "");
        await writeFile(join(fixture.main, DIR, "img/a.png"), pngBytes(1));
        await fixture.write(`${DIR}/marks/a.marks.json`, marksJson([
            {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "主区"},
            {category: "r", box: {x: 10, y: 10, w: 20, h: 20}, label: "重叠"},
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
        expect(res.stderr).toContain("警告 [duplicate_marks]");
        expect(res.stderr).toContain("  marks/a.marks.json (marks[1]) ");
    });

    test("9. data-nbdev-lab 活画布适配（t30 Phase 1）：视为视觉材料、不报 missing_reference、换组件或场景沿用已答旧题号触发 reused_question_id", async () => {
        const fixture = await createFixture("lint-lab-embed");
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>Lab 活画布评审板</title>",
            '<section data-nbdev-question="row-look" data-nbdev-type="single" data-nbdev-options="ok:定稿|tweak:再调">',
            "  <h2>设置行真机样式行吗</h2>",
            '  <div data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-vp="480x240" data-cw="auto"></div>',
            "</section>",
        ].join("\n"));

        const v1 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--kind", "design", "--as", "bob", "--json"]);
        expect(v1.exitCode).toBe(0);
        const v1Warnings = warningCodes(v1.json);
        expect(v1Warnings).not.toContain("question_far_from_visual");
        expect(v1Warnings).not.toContain("missing_reference");
        expect(v1Warnings).not.toContain("reference_outside_artifact");

        // 回答后再把场景从 modified 换成 error 却沿用旧题号 -> 必须提醒 reused_question_id。
        expect((await fixture.cli(["answers", "record", "w00001", "t01", "review", "--set", "row-look=ok", "--as", "bob", "--json"])).exitCode).toBe(0);
        await fixture.write(`${DIR}/index.html`, [
            "<!doctype html><title>Lab 活画布评审板 v2</title>",
            '<section data-nbdev-question="row-look" data-nbdev-type="single" data-nbdev-options="ok:定稿|tweak:再调">',
            "  <h2>设置行真机样式行吗</h2>",
            '  <div data-nbdev-lab="SettingsFieldRow" data-scene="error" data-vp="480x240" data-cw="auto"></div>',
            "</section>",
        ].join("\n"));
        const v2 = await fixture.cli(["artifact", "publish", "w00001", "t01", "review", "--as", "bob", "--json"]);
        expect(v2.exitCode).toBe(0);
        expect(warningItems(v2.json, "reused_question_id")).toEqual([
            expect.objectContaining({file: "index.html", line: 2, questionId: "row-look"}),
        ]);
    });
});
