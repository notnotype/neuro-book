/**
 * 正文两边拖宽把手在真实 Chrome 与生产构建上的验收（docs/specs/workbench/editor.md 输出 52）：焦点、命中与输入法这些要浏览器才算数
 * 的部分；手势到字数的换算另由 `MeasureHandles.dom.test.ts` 覆盖。样本同 prose-marks。
 */

import {execFile} from "node:child_process";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.use({viewport: {width: 1440, height: 900}});

const PARAGRAPH = "星瑕推开门，星瑾没有抬头，灯影在墙上晃了晃，两个人谁也没有先开口。";

let tmp = "";
let settingsFile = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "markdown-measure");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const binder = join(projectDir, "manuscripts.binder");
    for (const id of ["4", "5", "6"]) await writeFile(join(binder, `0000${id}-第${id}章.md`), `${Array.from({length: 6}, () => PARAGRAPH).join("\n\n")}\n\n走了。\n`);
    await writeFile(join(binder, "binder.xml"), "<binder nextId=\"7\">\n<group title=\"卷一\"><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/><chapter id=\"4\"/><chapter id=\"5\"/><chapter id=\"6\"/></group>\n</binder>\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    settingsFile = join(stateRoot, "settings.json");
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.beforeEach(async () => {
    await rm(settingsFile, {force: true});
});

const editor = (page: Page): Locator => page.locator("[data-editor-control=\"markdown\"] .ProseMirror:visible");
const control = (page: Page): Locator => page.locator(".markdown-control-root:visible");
const handle = (page: Page, side: "left" | "right"): Locator => page.locator(`[data-measure-handle="${side}"]:visible`);
const label = (page: Page): Locator => page.locator("[data-measure-label]");
const chars = (page: Page): Promise<string> => control(page).evaluate((root) => (root as HTMLElement).style.getPropertyValue("--markdown-line-chars"));
const written = async (key: string): Promise<unknown> => (JSON.parse(await readFile(settingsFile, "utf8").catch(() => "{}")) as Record<string, unknown>)[key];

async function openChapter(page: Page, id: string): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator(`[data-chapters-view] [data-chapter="${id}"]`).click();
    await expect(editor(page)).toBeVisible();
    await expect(handle(page, "right")).toHaveCount(1);
}

/** 按住一边的把手横着挪 `by` 像素，不松手。 */
async function hold(page: Page, side: "left" | "right", by: number): Promise<void> {
    const box = (await handle(page, side).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, 450];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by, y, {steps: 6});
}

test("版心把手：焦点在章节目录或资源管理器时拖动按 Esc，值不变；禅模式里这一下 Esc 不退出禅模式", async ({page}) => {
    await openChapter(page, "4");
    const before = await chars(page);
    await page.locator("[data-chapters-view] [data-chapter=\"4\"]").click();
    await hold(page, "left", 80);
    await expect(label(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(label(page)).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(() => chars(page)).toBe(before);
    expect(await written("nbook.editor/markdown.lineWidth")).toBeUndefined();

    // 对照：同样的拖法不按 Esc 会写下去。
    await hold(page, "left", 80);
    await page.mouse.up();
    await expect.poll(() => written("nbook.editor/markdown.lineWidth")).toBeLessThan(Number(before));

    await page.locator("[data-shell-titlebar] [data-titlebar-mode-switch] [data-value=\"ide\"]").click();
    await page.locator("[data-explorer-row]").first().click();
    const ide = await chars(page);
    await hold(page, "left", 80);
    await expect(label(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect.poll(() => chars(page)).toBe(ide);

    await page.locator("[data-shell-titlebar] [data-titlebar-mode-switch] [data-value=\"scene\"]").click();
    await editor(page).click();
    await page.keyboard.press("F9");
    await expect(control(page)).toHaveAttribute("data-zen", "standard");
    await hold(page, "left", 80);
    await expect(label(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(label(page)).toHaveCount(0);
    await expect(control(page)).toHaveAttribute("data-zen", "standard");
    expect(await written("nbook.workbench/zenLineChars")).toBeUndefined();
});

test("版心把手：拖到放不下时停在放得下的字数并记下它；设得比放得下的多时，点一下、抖一下、往外拖都不改", async ({page}) => {
    await page.setViewportSize({width: 1000, height: 900});
    await openChapter(page, "5");
    await hold(page, "right", 500);
    await expect(label(page)).toContainText("到头了");
    const fits = Number(/\d+/u.exec(await label(page).innerText())![0]);
    await page.mouse.up();
    expect(fits).toBeGreaterThan(20);
    expect(fits).toBeLessThan(46);
    await expect.poll(() => written("nbook.editor/markdown.lineWidth")).toBe(fits);

    await writeFile(settingsFile, JSON.stringify({"nbook.editor/markdown.lineWidth": 46}));
    await expect.poll(() => chars(page)).toBe("46");
    for (const by of [0, 4, -4, 200]) {
        await hold(page, "right", by);
        await page.mouse.up();
    }
    // 前面几下都不写；往里拖得动，写下的从看到的宽度起算。
    expect(await written("nbook.editor/markdown.lineWidth")).toBe(46);
    await page.locator("[data-annotations-button]:visible").click();
    await expect(page.locator("[data-annotations-fits]")).toHaveText(`这里放得下 ${String(fits)} 字`);
    await page.keyboard.press("Escape");
    await hold(page, "right", -40);
    await page.mouse.up();
    await expect.poll(() => written("nbook.editor/markdown.lineWidth")).toBeLessThan(fits);
});

test("版心把手：贴着正文与页边照常单击与选字，在把手上单击把光标放到行尾", async ({page}) => {
    await openChapter(page, "6");
    const before = await chars(page);
    const last = editor(page).locator("p").last();
    const line = (await last.boundingBox())!;
    const prose = (await editor(page).boundingBox())!;
    const right = prose.x + prose.width;
    const caretAtEnd = (): Promise<boolean> => last.evaluate((item) => {
        const selection = getSelection()!;
        return item.contains(selection.anchorNode) && selection.anchorOffset === selection.anchorNode!.textContent!.length;
    });
    const rail = (await handle(page, "right").boundingBox())!;
    for (const x of [right + 4, rail.x + rail.width / 2, right + 30]) {
        await editor(page).locator("p").first().click({position: {x: 10, y: 8}});
        expect(await caretAtEnd()).toBe(false);
        await page.mouse.click(x, line.y + line.height / 2);
        await expect.poll(caretAtEnd).toBe(true);
    }
    for (const gap of [6, 30]) {
        await editor(page).locator("p").first().click({position: {x: 10, y: 8}});
        const first = (await editor(page).locator("p").first().boundingBox())!;
        await page.mouse.move(right + gap, first.y + 8);
        await page.mouse.down();
        await page.mouse.move(right - 200, first.y + 8, {steps: 6});
        await page.mouse.up();
        expect(await page.evaluate(() => getSelection()!.toString().length)).toBeGreaterThan(3);
    }
    expect(await chars(page)).toBe(before);
    expect(await written("nbook.editor/markdown.lineWidth")).toBeUndefined();
});

test("版心把手：名字小卡开着时拖动，版心照常跟着走，卡片不留在原地", async ({page}) => {
    await openChapter(page, "4");
    const before = Number(await chars(page));
    await editor(page).locator(".nb-mark-wash").first().hover();
    await expect(page.locator("[data-annotation-card]")).toHaveAttribute("data-state", "ready");
    await hold(page, "right", -90);
    await expect.poll(async () => Number(/\d+/u.exec(await label(page).innerText())?.[0])).toBeLessThan(before);
    await expect(page.locator("[data-annotation-card]")).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(() => chars(page).then(Number)).toBeLessThan(before);
});

test("版心把手：输入法组字中拖动，组字不丢、只上屏一次", async ({page}) => {
    await openChapter(page, "5");
    const before = Number(await chars(page));
    await editor(page).locator("p").last().click();
    await page.keyboard.press("End");
    const session = await page.context().newCDPSession(page);
    await session.send("Input.imeSetComposition", {text: "nihao", selectionStart: 5, selectionEnd: 5});
    await expect(editor(page)).toContainText("走了。nihao");
    await hold(page, "right", -90);
    await expect(label(page)).toBeVisible();
    await page.mouse.up();
    await expect.poll(() => chars(page).then(Number)).toBeLessThan(before);
    await session.send("Input.insertText", {text: "你好"});
    await expect(editor(page).locator("p").last()).toHaveText("走了。你好");
});
