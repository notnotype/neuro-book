/**
 * 护住手里的字（docs/specs/workbench/editor.md 输出 13–16、19）：正在用输入法选字、刚敲的字还没交出时，别处改了同一份文件、按了保存、点了
 * 别处，字都不丢。组字用 Chrome 的协议（`Input.imeSetComposition`）发，事件顺序与真实输入法相同。
 *
 * “别处”在同一个窗口里：另一屏的编辑器直接收一笔改动，不去点它——点过去浏览器会先结束组字，就不是要测的情形了。
 */

import {randomUUID} from "node:crypto";
import {readFileSync, watch} from "node:fs";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {CDPSession, Locator, Page} from "@playwright/test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.use({viewport: {width: 1600, height: 900}});

const BASE = "首段原文。\n\n二段原文。\n\n三段原文。\n\n末段原文。\n";

let tmp = "";
let project = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "editor-typing-guard");
    project = join(tmp, "Book");
    const state = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(project, ".nbook"), {recursive: true});
    await writeFile(join(project, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(project, "notes"), {recursive: true});
    await mkdir(join(state, "user"), {recursive: true});
    await writeFile(join(state, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: project}]}));
    // 手动保存：盘上的内容只由用例里的 Ctrl+S 决定。
    await writeFile(join(state, "settings.json"), JSON.stringify({"nbook.editor/autoSave": "off"}));
    server = await startProductServer(state);
});

test.afterAll(async () => {
    await server.stop();
    await rm(tmp, {recursive: true, force: true});
});

const disk = (name: string): Promise<string> => readFile(join(project, "notes", name), "utf8");
const pane = (page: Page, index: number): Locator => page.locator("[data-editor-group]").nth(index).locator("[data-editor-prose]:visible");
const paragraphs = (page: Page, index: number): Promise<string[]> => pane(page, index).locator("p").allTextContents();
const banner = (page: Page): Locator => page.locator("[data-editor-banner]");

/** 写好文件、打开它；`split` 时左右两屏都是它。 */
async function open(page: Page, name: string, text: string, split = false): Promise<CDPSession> {
    await writeFile(join(project, "notes", name), text);
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(async () => {
        const folder = page.locator('[data-explorer-row="project://notes"]');
        if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
        await page.locator(`[data-explorer-row="project://notes/${name}"]`).dblclick({timeout: 3000});
        await expect(page.locator("[data-editor-group-head-active] [data-editor-tab]").filter({hasText: name})).toBeVisible({timeout: 3000});
    }).toPass();
    await expect(page.locator("[data-editor-control]:visible")).toHaveCount(1);
    if (split) {
        await pane(page, 0).locator("p").first().click();
        await page.keyboard.press("Control+\\");
        await expect(page.locator("[data-editor-group]")).toHaveCount(2);
        await expect(pane(page, 1).locator("p").first()).toBeVisible();
    }
    return page.context().newCDPSession(page);
}

/** 光标放到第 `index` 屏第 `at` 段的末尾。 */
async function caretAtEnd(page: Page, index: number, at: number): Promise<void> {
    await pane(page, index).locator("p").nth(at).click();
    await expect(pane(page, index)).toBeFocused();
    await page.keyboard.press("End");
}

async function spell(cdp: CDPSession, pinyin: string): Promise<void> {
    for (let length = 1; length <= pinyin.length; length += 1) {
        await cdp.send("Input.imeSetComposition", {text: pinyin.slice(0, length), selectionStart: length, selectionEnd: length});
    }
}
const choose = (cdp: CDPSession, text: string): Promise<unknown> => cdp.send("Input.insertText", {text});

/** 在第 `index` 屏第 `at` 段的末尾加字，不动焦点。 */
const changeQuietly = (page: Page, index: number, at: number, text: string): Promise<void> => pane(page, index).evaluate((element, [target, added]) => {
    interface Tree { forEach(visit: (node: {readonly nodeSize: number}, offset: number, index: number) => void): void }
    const {view} = (element as unknown as {readonly editor: {readonly view: {readonly state: {readonly doc: Tree; readonly tr: {insertText(text: string, at: number): unknown}}; dispatch(transaction: unknown): void}}}).editor;
    let end = 0;
    view.state.doc.forEach((node, offset, position) => {
        if (position === target) end = offset + node.nodeSize - 1;
    });
    view.dispatch(view.state.tr.insertText(added, end));
}, [at, text] as const);

test("左屏正在选字，右屏改了别的段：拼音不消失，上屏后两边的字都在，左屏撤销只撤自己的", async ({page}) => {
    const cdp = await open(page, "split-compose.md", BASE, true);
    await caretAtEnd(page, 0, 3);
    await spell(cdp, "zhong");
    await changeQuietly(page, 1, 1, "【右】");
    // 右屏停手后交出、标签变成没保存：这时左屏原先会被换成新正文。
    await expect(page.locator("[data-editor-tab-dirty]").first()).toBeAttached();
    expect((await paragraphs(page, 0))[3]).toBe("末段原文。zhong");
    await choose(cdp, "中");
    const both = ["首段原文。", "二段原文。【右】", "三段原文。", "末段原文。中"];
    await expect.poll(() => paragraphs(page, 0)).toEqual(both);
    await expect.poll(() => paragraphs(page, 1)).toEqual(both);
    await page.keyboard.type("间");
    await expect.poll(() => paragraphs(page, 1)).toEqual([...both.slice(0, 3), "末段原文。中间"]);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await paragraphs(page, 0)).join("|")).not.toContain("间");
    expect((await paragraphs(page, 0))[1]).toBe("二段原文。【右】");
    await expect(banner(page)).toHaveCount(0);
});

test("刚敲的字还没交出时右屏改了别的段：接着敲，一个字不少", async ({page}) => {
    await open(page, "split-type.md", BASE, true);
    await caretAtEnd(page, 0, 3);
    await page.keyboard.type("abc");
    await changeQuietly(page, 1, 1, "【右】");
    await page.keyboard.type("de");
    const both = ["首段原文。", "二段原文。【右】", "三段原文。", "末段原文。abcde"];
    await expect.poll(() => paragraphs(page, 0)).toEqual(both);
    await expect.poll(() => paragraphs(page, 1)).toEqual(both);
    await page.keyboard.type("f");
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("split-type.md")).toBe(BASE.replace("二段原文。", "二段原文。【右】").replace("末段原文。", "末段原文。abcdef"));
});

test("两屏改了同一段：算冲突，左屏的字还在左屏、右屏的字还在正文里", async ({page}) => {
    const cdp = await open(page, "split-same.md", BASE, true);
    await caretAtEnd(page, 0, 3);
    await spell(cdp, "zhong");
    await changeQuietly(page, 1, 3, "【右】");
    await expect(page.locator("[data-editor-tab-dirty]").first()).toBeAttached();
    await choose(cdp, "中");
    await expect(banner(page).first()).toBeVisible();
    expect((await paragraphs(page, 0))[3]).toBe("末段原文。中");
    expect((await paragraphs(page, 1))[3]).toBe("末段原文。【右】");
});

test("正在选字时别的程序改了文件的别的段：上屏后两边都在，没有冲突，存得下", async ({page}) => {
    const cdp = await open(page, "outside.md", BASE);
    await caretAtEnd(page, 0, 3);
    await page.keyboard.type("我");
    await spell(cdp, "zhong");
    await writeFile(join(project, "notes", "outside.md"), BASE.replace("二段原文", "二段外部"));
    await choose(cdp, "中");
    await expect.poll(() => paragraphs(page, 0)).toEqual(["首段原文。", "二段外部。", "三段原文。", "末段原文。我中"]);
    await expect(banner(page)).toHaveCount(0);
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("outside.md")).toBe(BASE.replace("二段原文", "二段外部").replace("末段原文。", "末段原文。我中"));
});

for (const [kind, name] of [["稿纸", "save.md"], ["源码", "save.txt"]] as const) {
    test(`${kind}里正在选字时按 Ctrl+S：拼音不进文件，上屏之后自己存下`, async ({page}) => {
        const cdp = await open(page, name, "甲\n");
        await page.locator(kind === "稿纸" ? "[data-editor-prose]:visible p" : "[data-editor-monaco]:visible .view-line").first().click();
        await page.keyboard.press("End");
        // 每次落盘都看一眼写了什么：只看最后的内容，分不出中间有没有把拼音写进去过。
        const seen = new Set<string>();
        const watcher = watch(join(project, "notes"), () => void seen.add(readFileSync(join(project, "notes", name), "utf8")));
        try {
            await spell(cdp, "bao");
            await page.keyboard.press("Control+s");
            await spell(cdp, "baoo");
            await choose(cdp, "保");
            await expect.poll(() => disk(name)).toBe("甲保\n");
            await expect.poll(() => seen.has("甲保\n")).toBe(true);
        } finally {
            watcher.close();
        }
        expect([...seen].filter((text) => text.includes("bao"))).toEqual([]);
    });
}

test.describe("选字的那一行滚出视野后点别处", () => {
    const LONG = `${Array.from({length: 80}, (_unused, index) => `第${String(index)}段，她抬头看了一眼窗外的雨。`).join("\n\n")}\n`;
    const holding = async (page: Page, index: number, text: string): Promise<string[]> => (await paragraphs(page, index)).filter((paragraph) => paragraph.includes(text));

    async function scrollAway(page: Page, cdp: CDPSession): Promise<Locator> {
        await caretAtEnd(page, 0, 2);
        await spell(cdp, "zhong");
        const box = page.locator("[data-editor-group]").first().locator("[data-editor-control=markdown]:visible");
        await box.evaluate((element) => {
            element.scrollTop = 2400;
        });
        await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBe(2400);
        return box;
    }
    /** 正看着的那一段（第 60 段）离滚动容器顶边多远：上面的段落多折一行时滚动位置跟着变，看着的字不该动。 */
    const sight = (box: Locator): Promise<number> => box.evaluate((element) => {
        const paragraph = [...element.querySelectorAll("p")].find((candidate) => candidate.textContent?.startsWith("第60段"));
        return Math.round(paragraph!.getBoundingClientRect().top - element.getBoundingClientRect().top);
    });

    test("点另一屏：光标落在点到的那一段，原来那一屏停在滚到的地方", async ({page}) => {
        const cdp = await open(page, "click-pane.md", LONG, true);
        const box = await scrollAway(page, cdp);
        const before = await sight(box);
        await pane(page, 1).locator("p").nth(4).click();
        await page.keyboard.type("【点】");
        await expect.poll(() => holding(page, 1, "【点】")).toHaveLength(1);
        expect((await holding(page, 1, "【点】"))[0]).toContain("第4段");
        // 左屏换成并好的正文之后再看：右屏的字到了左屏，说明选字结束引起的滚动早该发生了。
        await expect.poll(() => holding(page, 0, "【点】")).toHaveLength(1);
        expect(Math.abs(await sight(box) - before)).toBeLessThanOrEqual(2);
        expect((await paragraphs(page, 0))[2]).toContain("zhong");
    });

    test("点同一份稿面：光标落在点到的那一段，稿面不动", async ({page}) => {
        const cdp = await open(page, "click-same.md", LONG);
        const box = await scrollAway(page, cdp);
        const before = await sight(box);
        const target = await pane(page, 0).evaluate((element) => {
            const paragraph = [...element.children].find((child) => child.getBoundingClientRect().top > 400);
            const rect = paragraph!.getBoundingClientRect();
            return {text: paragraph!.textContent ?? "", x: rect.left + 90, y: rect.top + rect.height / 2};
        });
        // 真实的 Chrome 收到鼠标按下时先让输入法结束选字、再把按下交给页面；协议发的鼠标不经过那一步，这里照那个次序自己发。
        await page.mouse.move(target.x, target.y);
        const mouse = (type: "mousePressed" | "mouseReleased"): Promise<unknown> => cdp.send("Input.dispatchMouseEvent", {type, x: target.x, y: target.y, button: "left", clickCount: 1});
        await Promise.all([choose(cdp, "zhong"), mouse("mousePressed"), mouse("mouseReleased")]);
        await page.keyboard.type("【点】");
        await expect.poll(async () => (await holding(page, 0, "【点】")).map((text) => text.replace("【点】", ""))).toEqual([target.text]);
        expect(Math.abs(await sight(box) - before)).toBeLessThanOrEqual(2);
        expect((await paragraphs(page, 0))[2]).toContain("zhong");
    });
});
