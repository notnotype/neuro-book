/**
 * 正文标记在真实 Chrome 与生产构建上的验收（docs/specs/workbench/prose-marks.md 的“验收与 Smoke”）：样本作品的真实世界给名字，
 * 排版、注音与颜色由浏览器算。样本同 chapter-writing；每个用例写不同的章，互不依赖。
 */

import {execFile} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.use({viewport: {width: 1440, height: 900}});

const CHAPTERS = {
    4: "**星**瑕推开门，星瑾没有抬头。\n\n“你回来了。”星瑾说：“我以为‘明天’才到。”\n\n<ruby>星<rt>xīng</rt></ruby><ruby>瑕<rt>xiá</rt></ruby>把<ruby>彗<rt>huì</rt></ruby>星<ruby>徽章<rt>huīzhāng</rt></ruby>放在桌上，又看了一眼星瑾，灯影在墙上晃了晃，两个人谁也没有先开口，雨声一点一点大起来。\n\n他说：“半句没说完\n\n“好。”她应了一声。\n",
    5: "星瑕走了。\n",
    6: "星瑕与星瑾。\n",
} as const;

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "prose-marks");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const binder = join(projectDir, "manuscripts.binder");
    for (const [id, text] of Object.entries(CHAPTERS)) await writeFile(join(binder, `0000${id}-第${id}章.md`), text);
    await writeFile(join(binder, "binder.xml"), "<binder nextId=\"7\">\n<group title=\"卷一 入学\"><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/></group>\n<group title=\"卷二 回家\"><chapter id=\"4\"/><chapter id=\"5\"/><chapter id=\"6\"/></group>\n</binder>\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const editor = (page: Page): Locator => page.locator("[data-editor-control=\"markdown\"] .ProseMirror:visible");
const washes = (page: Page): Locator => editor(page).locator(".nb-mark-wash");
const inks = (page: Page): Locator => editor(page).locator(".nb-mark-ink");
const button = (page: Page): Locator => page.locator("[data-annotations-button]:visible");
const menu = (page: Page): Locator => page.locator("[data-annotations-menu]");

async function openChapter(page: Page, id: string): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator(`[data-chapters-view] [data-chapter="${id}"]`).click();
    await expect(editor(page)).toBeVisible();
}

/** 每个字的横竖位置与每段、每个读音的盒子：标记改了排版就会不一样。 */
const layout = (page: Page): Promise<unknown> => editor(page).evaluate((root) => {
    const rects: number[][] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        for (let at = 0; at < (node.textContent ?? "").length; at += 1) {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + 1);
            const box = range.getBoundingClientRect();
            rects.push([box.left, box.top, box.width, box.height].map((value) => Math.round(value * 10) / 10));
        }
    }
    const blocks = [...root.querySelectorAll("p, rt, ruby")].map((item) => {
        const box = item.getBoundingClientRect();
        return [box.top, box.height].map((value) => Math.round(value * 10) / 10);
    });
    return {rects, blocks};
});

test("名字跨粗体、跨注音都标出来，对话只染成对引号里的字；开关标记，每个字与读音的位置都不变", async ({page}) => {
    await openChapter(page, "4");
    // 两种画法各有一段叠着，断言合起来的字。
    await expect.poll(async () => (await washes(page).allInnerTexts()).join("|").replaceAll(/\s|[a-zāáǎàīíǐì]/gu, "")).toBe("星|瑕|星瑾|星瑾|星|瑕|星瑾");
    await expect(inks(page)).toHaveText(["你回来了。", "我以为‘明天’才到。", "好。"]);
    // 淡底真的有颜色，注音行里不从字框顶上画起。
    const styles = await washes(page).evaluateAll((items) => items.map((item) => {
        const style = getComputedStyle(item);
        return {color: style.backgroundColor, image: style.backgroundImage, size: style.backgroundSize};
    }));
    expect(styles.filter(({image}) => image === "none").every(({color}) => /\/ 0\.\d+\)|, 0\.\d+\)/u.test(color))).toBe(true);
    expect(styles.filter(({image}) => image !== "none").length).toBeGreaterThan(0);

    const marked = await layout(page);
    await button(page).click();
    await menu(page).locator("[data-annotations-all]").click();
    await expect(washes(page)).toHaveCount(0);
    await expect(inks(page)).toHaveCount(0);
    expect(await layout(page)).toEqual(marked);
});

test("打字跟着标、撤销只退打的字；文件里没有标记", async ({page}) => {
    await openChapter(page, "5");
    await expect(washes(page)).toHaveText(["星瑕"]);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("星瑾说：“等我”");
    await expect(washes(page)).toHaveText(["星瑕", "星瑾"]);
    await expect(inks(page)).toHaveText(["等我"]);
    await page.keyboard.press("Control+z");
    await expect(editor(page)).toHaveText("星瑕走了。");
    await expect(washes(page)).toHaveText(["星瑕"]);
});

test("藏起一类只管这个标签页：关掉再打开又标出来；去设置关掉，正文跟着撤", async ({page}) => {
    await openChapter(page, "6");
    await expect(washes(page)).toHaveText(["星瑕", "星瑾"]);
    await button(page).click();
    await menu(page).locator("[data-annotation-row=\"nbook.canon.names\"] button").first().click();
    await expect(washes(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.locator("[data-editor-tab][aria-selected=\"true\"]").press("Delete");
    await expect(editor(page)).toHaveCount(0);
    await page.locator("[data-chapters-view] [data-chapter=\"6\"]").click();
    await expect(washes(page)).toHaveText(["星瑕", "星瑾"]);

    await button(page).click();
    await menu(page).locator("[data-annotations-settings]").click();
    const setting = page.locator("[data-settings-row=\"nbook.canon/names.enabled\"]");
    await expect(setting).toBeVisible();
    await setting.getByRole("switch").click();
    await page.keyboard.press("Escape");
    await expect(washes(page)).toHaveCount(0);
});
