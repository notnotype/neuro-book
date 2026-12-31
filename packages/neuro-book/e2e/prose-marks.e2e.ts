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
    // 第 2 章换掉样本的正文，留下样本里标过的几句原话：挤在一行的、下一行全是读音的、带粗体又折行的。
    2: `她说完就走。压在蛋糕旁边的那张卡，星瑾没去碰那张卡。淡金色的长发拢进帽子，第二条，好像也不太对。\n\n${"<ruby>灯<rt>dēng</rt></ruby>影在墙上晃，".repeat(9)}“你走的那几年，一个电话都没有。”${"<ruby>雨<rt>yǔ</rt></ruby>声大起来，".repeat(9)}\n`,
    4: "**星**瑕推开门，星瑾没有抬头。\n\n“你回来了。”星瑾说：“我以为‘明天’才到。”\n\n<ruby>星<rt>xīng</rt></ruby><ruby>瑕<rt>xiá</rt></ruby>把<ruby>彗<rt>huì</rt></ruby>星<ruby>徽章<rt>huīzhāng</rt></ruby>放在桌上，又看了一眼星瑾，灯影在墙上晃了晃，两个人谁也没有先开口，雨声一点一点大起来。\n\n他说：“半句没说完\n\n“好。”她应了一声。\n",
    5: "星瑕走了。\n",
    6: "星瑕与星瑾。\n",
    7: "他端来一小碟<ruby>榨菜<rt>zhà cài</rt></ruby>放下。**再添一碗<ruby>粥<rt>zhōu</rt></ruby>吧。**\n",
} as const;

let tmp = "";
let settingsFile = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "prose-marks");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const binder = join(projectDir, "manuscripts.binder");
    for (const [id, text] of Object.entries(CHAPTERS)) await writeFile(join(binder, id === "2" ? "00002-用钱说话.md" : `0000${id}-第${id}章.md`), text);
    await writeFile(join(binder, "binder.xml"), "<binder nextId=\"8\">\n<group title=\"卷一 入学\"><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/></group>\n<group title=\"卷二 回家\"><chapter id=\"4\"/><chapter id=\"5\"/><chapter id=\"6\"/><chapter id=\"7\"/></group>\n</binder>\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    settingsFile = join(stateRoot, "settings.json");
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
const layout = (page: Page): Promise<number[]> => editor(page).evaluate((root) => {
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
    return [...rects, ...blocks].flat();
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
    const plain = await layout(page);
    expect(plain.length).toBe(marked.length);
    // 一段文字切成几个元素后，横向取整会差零点一像素；行高、行位变了远不止这么多。
    expect(Math.max(...plain.map((value, index) => Math.abs(value - marked[index]!)))).toBeLessThanOrEqual(0.2);
});

test("开关段首空两格，注音的词前后的字距不变：缩进只推这一段的第一行，不进注音里", async ({page}) => {
    await openChapter(page, "7");
    /** 每个注音的词与它左边、右边那个字隔多远。 */
    const gaps = (): Promise<number[][]> => editor(page).locator("ruby").evaluateAll((items) => items.map((item) => {
        const edge = (node: Node, at: number): DOMRect => {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + 1);
            return range.getBoundingClientRect();
        };
        const word = document.createRange();
        word.selectNodeContents(item.querySelector(".nb-ruby-base")!);
        const box = word.getBoundingClientRect();
        const [before, after] = [item.previousSibling!, item.nextSibling!];
        return [box.left - edge(before, before.textContent!.length - 1).right, edge(after, 0).left - box.right].map(Math.round);
    }));
    const first = (): Promise<string> => editor(page).locator("p").first().evaluate((item) => getComputedStyle(item).textIndent);
    await expect.poll(first).not.toBe("0px");
    const on = await gaps();
    expect(on).toHaveLength(2);
    // 读音比字宽一点时探到两边的字上方，不把它们推开。
    expect(on.flat().filter((gap) => Math.abs(gap) > 1)).toEqual([]);
    await writeFile(settingsFile, JSON.stringify({"nbook.editor/markdown.firstLineIndent": false}));
    try {
        await expect.poll(first).toBe("0px");
        expect(await gaps()).toEqual(on);
    } finally {
        await rm(settingsFile, {force: true});
    }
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

    // 设置里没打开的，在随手开关里点一下就打开。
    await button(page).click();
    await menu(page).locator("[data-annotation-row=\"nbook.canon.names\"] button").first().click();
    await expect(washes(page)).toHaveText(["星瑕", "星瑾"]);
});

const card = (page: Page): Locator => page.locator("[data-annotation-card]");

/** 光标那一行与卡片在竖直方向上有没有压着；卡片在稿纸一侧时不会。 */
const coversCaret = (page: Page): Promise<boolean> => page.evaluate(() => {
    const range = getSelection()!.getRangeAt(0).cloneRange();
    range.setStart(range.startContainer, Math.max(0, range.startOffset - 1));
    const caret = range.getBoundingClientRect();
    const box = document.querySelector("[data-annotation-card]")!.getBoundingClientRect();
    return box.top < caret.bottom && box.bottom > caret.top && box.left < caret.right && box.right > caret.left;
});

test("停在名字上出小卡片：写着简介，不挡光标那一行与这一行的读音，一打字就收", async ({page}) => {
    await openChapter(page, "4");
    const second = editor(page).locator("p").nth(1);
    await second.click();
    await page.keyboard.press("End");
    const name = editor(page).locator("p").nth(2).locator(".nb-mark-wash").first();
    await name.hover();
    await expect(card(page)).toHaveAttribute("data-state", "ready");
    await expect(card(page)).toContainText("星瑕");
    await expect(page.locator("[data-annotation-card-lead]")).not.toBeEmpty();
    const box = (await card(page).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(280);
    expect(box.height).toBeLessThanOrEqual(160);
    expect(await coversCaret(page)).toBe(false);
    const readings = await editor(page).locator("p").nth(2).locator("rt").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON() as {top: number; bottom: number; left: number; right: number}));
    expect(readings.some((rect) => rect.top < box.y + box.height && rect.bottom > box.y && rect.left < box.x + box.width && rect.right > box.x)).toBe(false);

    await page.keyboard.type("嗯");
    await expect(card(page)).toHaveCount(0);

    // 从名字移到卡片上、点“打开条目”。
    await editor(page).locator("p").nth(3).hover();
    await name.hover();
    await expect(card(page)).toHaveAttribute("data-state", "ready");
    await page.locator("[data-annotation-card-open]").click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toContainText("星瑕");
});

test("小卡片缺省在稿纸右侧，不盖正文；窗口窄了放不下，出在名字旁边", async ({page}) => {
    await openChapter(page, "6");
    const name = washes(page).first();
    for (const [width, side] of [[1440, "right"], [1100, "below"]] as const) {
        await page.setViewportSize({width, height: 900});
        await editor(page).locator("p").first().hover({position: {x: 400, y: 5}});
        await expect(card(page)).toHaveCount(0);
        await name.hover();
        await expect(page.locator("[data-placed]")).toHaveAttribute("data-placed", side);
    }
});

test("暗色里标记换成暗色那一套颜色：台词比纸面亮，看得清", async ({page}) => {
    await openChapter(page, "4");
    await expect(inks(page).first()).toBeVisible();
    const inkOf = (): Promise<string> => inks(page).first().evaluate((item) => getComputedStyle(item).getPropertyValue("--nb-mark-ink").trim());
    const before = await page.locator("html").getAttribute("data-nb-appearance");
    const seen = {[before!]: await inkOf()};
    await page.evaluate((now) => document.documentElement.setAttribute("data-nb-appearance", now), before === "dark" ? "light" : "dark");
    seen[before === "dark" ? "light" : "dark"] = await inkOf();
    expect(seen).toEqual({light: "#1f5f58", dark: "#9fd2c6"});
});

const notes = (page: Page): Locator => page.locator("[data-editor-control=\"markdown\"] [data-prose-note]:visible");

/** 行下的小字摆得对不对：在自己那句话最后一行的下面、不出栏、互不压着、不压在读音上。交回不对的地方。 */
const misplaced = (page: Page): Promise<string[]> => page.locator("[data-editor-control=\"markdown\"]:visible").evaluate((control) => {
    const problems: string[] = [];
    const column = control.querySelector(".ProseMirror")!.getBoundingClientRect();
    const readings = [...control.querySelectorAll("rt")].map((item) => item.getBoundingClientRect());
    const lines = [...control.querySelectorAll(".nb-mark-note")].flatMap((item) => [...item.getClientRects()]);
    const boxes = [...control.querySelectorAll<HTMLElement>("[data-prose-note]")].map((item) => ({text: item.textContent ?? "", box: item.getBoundingClientRect()}));
    const crosses = (a: DOMRect, b: DOMRect): boolean => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    for (const [index, {text, box}] of boxes.entries()) {
        if (box.left < column.left - 5 || box.right > column.right + 5) problems.push(`出栏：${text}`);
        if (!lines.some((line) => box.top > (line.top + line.bottom) / 2 && box.top < line.bottom + 6)) problems.push(`不在画线的那一行下面：${text}`);
        if (boxes.some((other, at) => at > index && crosses(box, other.box))) problems.push(`压着别的小字：${text}`);
        if (readings.some((reading) => crosses(box, reading))) problems.push(`压着读音：${text}`);
    }
    return problems;
});

test("行下的小字：伏笔与信错了的写在自己那一行下面，开关它们一个字都不挪；挤、窄、不缩进时也摆得下", async ({page}) => {
    await openChapter(page, "2");
    await expect(notes(page).filter({hasText: "星瑾以为哥哥那几年不想回家"})).toHaveCount(1);
    await expect(notes(page).filter({hasText: "埋下"}).first()).toBeVisible();
    expect(await misplaced(page)).toEqual([]);
    // 线只用文字装饰画，告诫是虚线。
    const drawn = await editor(page).locator(".nb-mark-note").evaluateAll((items) => items.map((item) => getComputedStyle(item)).map(({textDecorationLine, textDecorationStyle}) => `${textDecorationLine} ${textDecorationStyle}`));
    expect(new Set(drawn)).toEqual(new Set(["underline solid", "underline dashed"]));

    const marked = await layout(page);
    await button(page).click();
    for (const id of ["nbook.plot.knowing", "nbook.plot.foreshadow"]) await menu(page).locator(`[data-annotation-row="${id}"] button`).first().click();
    await expect(notes(page)).toHaveCount(0);
    await expect(editor(page).locator(".nb-mark-note")).toHaveCount(0);
    const plain = await layout(page);
    expect(Math.max(...plain.map((value, index) => Math.abs(value - marked[index]!)))).toBeLessThanOrEqual(0.2);
    await menu(page).locator("[data-annotations-reset]").click();
    await page.keyboard.press("Escape");
    await expect(notes(page).first()).toBeVisible();

    for (const settings of [{"nbook.editor/markdown.firstLineIndent": false}, {"nbook.editor/markdown.fontSize": 22}, {}]) {
        await writeFile(settingsFile, JSON.stringify(settings));
        for (const width of [1440, 900, 700]) {
            await page.setViewportSize({width, height: 900});
            await expect.poll(() => misplaced(page)).toEqual([]);
            await expect(notes(page).first()).toBeVisible();
        }
    }
    await rm(settingsFile, {force: true});
});

test("行下的小字跟着打字走；点它出说明、不动光标", async ({page}) => {
    await openChapter(page, "2");
    const first = editor(page).locator("p").first();
    const plant = notes(page).filter({hasText: "第 3 章回收"}).first();
    await expect(plant).toBeVisible();
    await first.click();
    await page.keyboard.press("Home");
    await page.keyboard.type("雨停了，天还没亮，巷子里一个人也没有。她站在门口听了一会儿。");
    await expect.poll(() => misplaced(page)).toEqual([]);
    const caret = await page.evaluate(() => getSelection()!.focusOffset);
    await plant.click();
    await expect(card(page)).toHaveAttribute("data-state", "ready");
    await expect(card(page)).toContainText("那张卡");
    // 写清哪章埋、哪章收，挨着小字出。
    await expect(card(page)).toContainText("第 3 章，还没写");
    const [note, shown] = [(await plant.boundingBox())!, (await card(page).boundingBox())!];
    expect(Math.abs(shown.x - note.x)).toBeLessThan(24);
    expect(Math.min(Math.abs(shown.y - note.y - note.height), Math.abs(note.y - shown.y - shown.height))).toBeLessThan(48);
    expect(await page.evaluate(() => getSelection()!.focusOffset)).toBe(caret);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    // 段落里还有下一行的那一条也点得到。
    await notes(page).filter({hasText: "以为"}).first().click();
    await expect(card(page)).toHaveAttribute("data-state", "ready");
});
