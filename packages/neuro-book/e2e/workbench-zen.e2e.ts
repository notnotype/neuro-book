/**
 * 禅模式在真实 Chrome 与生产构建上的验收：进出与每一次开合时正在看的那一行不动、退出后布局原样、稿面上的批注与注音和菜单照常、
 * 顶条与目录抽屉盖在稿纸上不推正文、居中与只亮当前段不抢手动翻看与输入法、“回到刚才写的地方”认最后打字的位置、Escape 一次收一层。
 * 每个用例用自己的章，互不依赖。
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

let tmp = "";
let server: ProductServer;

/** 够滚几屏的一章；第三段带批注，第四段带注音。 */
const long = (name: string): string => `${Array.from({length: 60}, (_, index) => {
    if (index === 2) return `${name}第 2 段，他说<comment body="这句再收一点">灯塔亮着</comment>，没有回头。`;
    if (index === 3) return `${name}第 3 段，<ruby text="xiá">瑕</ruby>字上面有注音。`;
    return `${name}第 ${String(index)} 段，雨从傍晚一直下到夜里，街上的人都走空了，只有路口的灯还亮着，照着一地碎掉的水光。`;
}).join("\n\n")}\n`;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "workbench-zen");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const binder = join(projectDir, "manuscripts.binder");
    const names = ["旧账", "归途", "夜雨", "渡口", "长堤"];
    for (const [index, name] of names.entries()) await writeFile(join(binder, `0000${String(index + 4)}-${name}.md`), name === "长堤" ? long(name).replace("第 1 段，雨", "第 1 段，星瑕听着雨") : long(name));
    await writeFile(join(binder, "binder.xml"), `<binder nextId="9">\n<group title="卷一"><chapter id="1"/><chapter id="2"/><chapter id="3"/></group>\n<group title="卷二">${names.map((_, index) => `<chapter id="${String(index + 4)}"/>`).join("")}</group>\n</binder>\n`);
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const shell = (page: Page): Locator => page.locator("[data-workbench-shell]");
const bar = (page: Page): Locator => page.locator("[data-zen-bar]");
const directory = (page: Page): Locator => page.locator("[data-zen-directory]");
const prose = (page: Page): Locator => page.locator("[data-editor-prose]:visible");
const paragraph = (page: Page, index: number): Locator => prose(page).locator("> p").nth(index);
const zenAction = (page: Page): Locator => page.locator('[data-titlebar-scene-action="zen"]');

async function open(page: Page, chapter: string): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    // 机器忙的时候整页要十几秒才起得来。
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator(`[data-chapters-view] [data-chapter="${chapter}"]`).click();
    await expect(paragraph(page, 59)).toBeAttached();
}
async function enter(page: Page): Promise<void> {
    await page.keyboard.press("F9");
    await expect(bar(page)).toBeVisible();
    await expect(shell(page)).toHaveAttribute("data-zen", "");
}
/** 一段离窗口顶多远。 */
const topOf = (page: Page, index: number): Promise<number> => paragraph(page, index).evaluate((element) => element.getBoundingClientRect().top);
/** 两帧之后仍在原处：浏览器的滚动与布局都落定。 */
const frames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
async function stays(page: Page, index: number, top: number): Promise<void> {
    await frames(page);
    expect(Math.abs(await topOf(page, index) - top)).toBeLessThanOrEqual(1);
}
const scrollTop = (page: Page): Promise<number> => prose(page).evaluate((element) => element.closest("[data-editor-control]")?.scrollTop ?? -1);
async function scrollTo(page: Page, index: number): Promise<void> {
    await paragraph(page, index).evaluate((element) => element.scrollIntoView({block: "center"}));
    await frames(page);
}

/** 点进一段，直到光标真落在里面：刚打开时编辑器可能还没接上，第一下点了没选上。 */
async function clickInto(page: Page, index: number): Promise<void> {
    await expect(async () => {
        await paragraph(page, index).click();
        expect(await paragraph(page, index).evaluate((element) => element.contains(document.getSelection()?.anchorNode ?? null))).toBe(true);
    }).toPass();
}

test("平时稿纸变窄重新折行，正在看的那一行停在原来的高度：打开本章剧情，再关上", async ({page}) => {
    await page.setViewportSize({width: 1280, height: 900});
    await open(page, "4");
    await scrollTo(page, 20);
    await clickInto(page, 20);
    await frames(page);
    // 钉住的是光标那一行，不是这一段的头一行：段落自己会多折出几行。
    const caretTop = (): Promise<number> => page.evaluate(() => {
        const {focusNode, focusOffset} = getSelection()!;
        const range = document.createRange();
        range.setStart(focusNode!, focusOffset);
        return range.getBoundingClientRect().top;
    });
    const top = await caretTop();
    const width = async (): Promise<number> => (await prose(page).boundingBox())!.width;
    const before = await width();
    const cheat = page.locator('[data-titlebar-scene-action="cheat"]');
    await cheat.click();
    await expect.poll(width).toBeLessThan(before - 40);
    await expect.poll(async () => Math.abs(await caretTop() - top)).toBeLessThanOrEqual(2);
    await cheat.click();
    await expect.poll(width).toBe(before);
    await expect.poll(async () => Math.abs(await caretTop() - top)).toBeLessThanOrEqual(2);
});

test("进出禅模式时块按钮跟着稿纸走，一直在字的左边，不压在字上", async ({page}) => {
    await open(page, "4");
    await scrollTo(page, 20);
    await clickInto(page, 20);
    const gutter = page.locator("[data-markdown-gutter]:visible");
    /** 按钮的右缘离正文左缘多远，与离这一段第一行多高。 */
    const offset = async (): Promise<{gap: number; line: boolean}> => {
        const [button, text, block] = [(await gutter.boundingBox())!, (await prose(page).boundingBox())!, (await paragraph(page, 20).boundingBox())!];
        return {gap: Math.round(text.x - button.x - button.width), line: button.y > block.y - 12 && button.y < block.y + 24};
    };
    await expect.poll(offset).toEqual({gap: 14, line: true});
    await enter(page);
    // 纸面上平时不出；指针移到字左边的空白才出。
    await expect(gutter).toHaveCount(0);
    const text = (await prose(page).boundingBox())!;
    const block = (await paragraph(page, 20).boundingBox())!;
    await page.mouse.move(text.x + 80, block.y + 14);
    await expect(gutter).toHaveCount(0);
    await page.mouse.move(text.x - 40, block.y + 14);
    await expect.poll(offset).toEqual({gap: 14, line: true});
    await page.keyboard.press("F9");
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(offset).toEqual({gap: 14, line: true});
});

test("进出：只剩一张稿纸，正在看的那一行停在原处，退出后目录、标题栏与稿面原样；刷新回到平时的工作台", async ({page}) => {
    await open(page, "4");
    await scrollTo(page, 20);
    await paragraph(page, 20).click();
    const top = await topOf(page, 20);
    const island = await page.locator("[data-chapters-view]").boundingBox();
    const scrolled = await scrollTop(page);

    await zenAction(page).click();
    await expect(bar(page)).toBeVisible();
    await stays(page, 20, top);
    await expect(page.locator("[data-shell-titlebar]")).toHaveJSProperty("inert", true);
    await expect(page.locator("[data-editor-tab]:visible")).toHaveCount(0);
    await expect(page.locator("[data-companion-capsule]")).toBeHidden();
    // 四边都是桌面，收起的面板不露缝。
    const edges = await page.evaluate(() => [[0, 450], [innerWidth - 1, 450], [200, innerHeight - 1]].map(([x, y]) => document.elementFromPoint(x!, y!)?.closest("[data-chapters-view], [data-writing-companion], [data-shell-titlebar]") === null));
    expect(edges).toEqual([true, true, true]);
    await expect(prose(page)).toBeFocused();

    await page.keyboard.press("F9");
    await expect(bar(page)).toHaveCount(0);
    await stays(page, 20, top);
    expect(await page.locator("[data-chapters-view]").boundingBox()).toEqual(island);
    expect(Math.abs(await scrollTop(page) - scrolled)).toBeLessThanOrEqual(1);

    await enter(page);
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(page.locator("[data-chapters-view]")).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
});

test("顶条与抽屉都盖在稿纸上：目录、剧情、助手、查找、纸宽开合时那一行不动；从目录换章留在禅模式里", async ({page}) => {
    await open(page, "5");
    await scrollTo(page, 15);
    await paragraph(page, 15).click();
    await enter(page);
    const top = await topOf(page, 15);

    await page.mouse.move(5, 450);
    await expect(directory(page)).toHaveAttribute("data-open", "");
    await stays(page, 15, top);
    await page.keyboard.press("Escape");
    await expect(directory(page)).not.toHaveAttribute("data-open", "");
    await stays(page, 15, top);

    await page.mouse.move(720, 5);
    await page.locator("[data-zen-action]").click();
    const plot = page.locator('[data-leaf^="scene-float:"]');
    await expect(plot).toBeVisible();
    await stays(page, 15, top);
    // 剧情与助手能同时开，互不盖住；稿纸不挪。
    await page.locator("[data-zen-companion]").click();
    await expect(page.locator("[data-writing-companion]")).toHaveAttribute("data-mode", "float");
    await stays(page, 15, top);
    await expect(plot).toBeVisible();
    await expect.poll(async () => {
        const [above, below] = [(await plot.boundingBox())!, (await page.locator("[data-writing-companion]").boundingBox())!];
        return above.y + above.height <= below.y || above.x + above.width <= below.x;
    }).toBe(true);
    await page.locator("[data-zen-companion]").click();
    await expect(page.locator("[data-writing-companion]")).toHaveAttribute("data-mode", "collapsed");

    await page.locator("[data-zen-layout]").click();
    await page.locator("[data-zen-paper]").getByText("宽", {exact: true}).click();
    await expect(page.locator(".markdown-control-root[data-zen='wide']")).toBeVisible();
    await frames(page);
    await page.locator("[data-zen-paper]").getByText("标准", {exact: true}).click();
    await expect(page.locator(".markdown-control-root[data-zen='standard']")).toBeVisible();
    await stays(page, 15, top);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-zen-paper]")).toHaveCount(0);
    // 焦点回正文：接着就能写，顶条也不因焦点停在按钮上而赖着。
    await expect(prose(page)).toBeFocused();
    await expect(bar(page)).toHaveCount(1);

    await page.mouse.move(720, 5);
    await page.locator("[data-zen-directory-toggle]").click();
    await directory(page).locator('[data-chapter="6"]').click();
    await expect(page.locator("[data-zen-directory-toggle]")).toContainText("夜雨");
    await expect(prose(page)).toContainText("夜雨第 0 段");
    await page.mouse.move(720, 5);
    await page.locator("[data-zen-previous]").click();
    await expect(prose(page)).toContainText("归途第 0 段");
    await expect(shell(page)).toHaveAttribute("data-zen", "");
});

test("稿面还是同一个编辑器：注音、批注、选中菜单、查找照常；Escape 先关里面开着的，最后才退出", async ({page}) => {
    await open(page, "6");
    await enter(page);
    await expect(paragraph(page, 3).locator("rt")).toHaveText("xiá");
    await expect(paragraph(page, 2).locator("comment")).toHaveCSS("text-decoration-line", /underline/u);

    // 收起标记：线不画，注音照画，字不挪。
    const top = await topOf(page, 4);
    await page.keyboard.press("Alt+m");
    await expect(paragraph(page, 2).locator("comment")).toHaveCSS("text-decoration-line", "none");
    await expect(paragraph(page, 3).locator("rt")).toBeVisible();
    await stays(page, 4, top);
    await page.keyboard.press("Alt+m");

    await paragraph(page, 5).dblclick({position: {x: 130, y: 14}});
    await expect(page.locator("[data-markdown-selection-menu]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-markdown-selection-menu]")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(1);

    await page.keyboard.press("Control+f");
    const find = page.locator("[data-markdown-find]");
    await expect(find.locator("input").first()).toBeFocused();
    await page.keyboard.type("注音");
    await expect(page.locator("[data-markdown-find-status]")).toHaveText("1 / 1");
    // 查找条落在顶条下面，两样都够得着。
    await page.mouse.move(720, 5);
    await expect(bar(page)).toHaveAttribute("data-shown", "");
    const [findBox, barBox] = [await find.boundingBox(), await bar(page).boundingBox()];
    expect(findBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height);
    await paragraph(page, 5).click();
    await page.keyboard.press("Escape");
    await expect(find).toHaveCount(0);
    await expect(bar(page)).toHaveCount(1);

    // 查找关掉时选中正看着的那一处，选中菜单也算一层：先点掉选区。
    await paragraph(page, 5).click({position: {x: 130, y: 14}});
    await expect(page.locator("[data-markdown-selection-menu]")).toHaveCount(0);
    await page.mouse.move(720, 5);
    await page.locator("[data-zen-directory-toggle]").click();
    await prose(page).focus();
    await page.keyboard.press("Escape");
    await expect(directory(page)).not.toHaveAttribute("data-open", "");
    await expect(bar(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(bar(page)).toHaveCount(0);
});

test("顶条的“标记”弹层：最上面那个只在这一次里收着全部标记，和 Alt+M 是同一个；下面几个就是平时的设置；去设置再回来还在禅模式里", async ({page}) => {
    await open(page, "8");
    const marks = prose(page).locator(".nb-mark-name");
    const comment = paragraph(page, 2).locator("comment");
    await expect(marks.first()).toHaveText("星瑕");
    await enter(page);
    const button = page.locator("[data-zen-marks]");
    const menu = page.locator("[data-zen-marks-menu]");
    const row = (key: string): Locator => menu.locator(`[data-zen-marks-row="${key}"]`).getByRole("switch");
    await page.mouse.move(720, 5);
    await button.click();
    await expect(menu).toBeVisible();
    // 贴着按钮、右边对齐，不透明。
    const surface = page.locator(".zen-popover");
    await expect(surface).toHaveCSS("opacity", "1");
    const [from, to] = [(await button.boundingBox())!, (await surface.boundingBox())!];
    expect(to.y - (from.y + from.height)).toBeCloseTo(8, 0);
    expect(Math.abs(to.x + to.width - (from.x + from.width))).toBeLessThanOrEqual(1);
    expect(await surface.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toMatch(/rgba|\/ 0/u);

    await menu.locator("[data-zen-marks-all]").getByRole("switch").click();
    await expect(marks).toHaveCount(0);
    await expect(comment).toHaveCSS("text-decoration-line", "none");
    await expect(button).toContainText("已收起标记");
    await expect(row("nbook.canon.names")).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(prose(page)).toBeFocused();
    await expect(bar(page)).toHaveCount(1);
    await page.keyboard.press("Alt+m");
    await expect(marks.first()).toHaveText("星瑕");

    await page.mouse.move(720, 5);
    await button.click();
    await row("nbook.canon.names").click();
    await expect(marks).toHaveCount(0);
    await row("comments").click();
    await expect(comment).toHaveCSS("text-decoration-line", "none");
    await expect(page.locator(".markdown-control-root[data-marks-hidden]")).toHaveCount(0);
    await menu.locator("[data-zen-marks-settings]").click();
    // 拨的就是设置里的那两个。
    for (const key of ["nbook.canon/names.enabled", "nbook.markdown/marks.comments"]) await expect(page.locator(`[data-settings-row="${key}"]`).getByRole("switch")).not.toBeChecked();
    for (const key of ["nbook.canon/names.enabled", "nbook.markdown/marks.comments"]) await page.locator(`[data-settings-row="${key}"]`).getByRole("switch").click();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-settings-row="nbook.canon/names.enabled"]')).toHaveCount(0);
    await expect(bar(page)).toHaveCount(1);
    await expect(marks.first()).toHaveText("星瑕");
    await expect(comment).toHaveCSS("text-decoration-line", "underline");
});

test("顶条写着第几章、本章与今日的字数，写过才多出“本次”；F9 被占着时 Alt+Shift+Z 也能进出", async ({page}) => {
    await open(page, "5");
    await paragraph(page, 4).click();
    await page.keyboard.press("Alt+Shift+Z");
    await expect(bar(page)).toBeVisible();
    await expect(page.locator("[data-zen-directory-toggle]")).toHaveText(/^第 \d+ 章 · 归途$/u);
    const status = page.locator("[data-zen-status]");
    await expect(status).toHaveText(/^本章 \d+ 字 · 今日 \d+$/u);
    const before = Number(/本章 (\d+)/u.exec(await status.textContent() ?? "")![1]);
    await page.keyboard.press("End");
    await page.keyboard.type("又写四字");
    await expect(status).toHaveText(new RegExp(`^本章 ${String(before + 4)} 字本次 \\+4 · 今日`, "u"));
    await page.keyboard.press("Alt+Shift+Z");
    await expect(bar(page)).toHaveCount(0);
    await enter(page);
    await expect(page.locator("[data-zen-session]")).toHaveCount(0);
});

test("当前行居中：打字时那一行回到视平线；滚轮往前翻、输入法选字时都不抢；只亮当前段只压淡别的段", async ({page}) => {
    await open(page, "7");
    await scrollTo(page, 25);
    await paragraph(page, 25).click();
    await enter(page);
    await page.mouse.move(720, 5);
    await page.locator("[data-zen-layout]").click();
    await page.locator("[data-zen-center-line]").click();
    await page.locator("[data-zen-focus-paragraph]").click();
    await expect(page.locator(".markdown-control-root[data-zen-center][data-paragraph-focus]")).toBeVisible();
    await page.keyboard.press("Escape");
    await paragraph(page, 25).click();
    await page.keyboard.press("End");
    await page.keyboard.type("字");
    const caret = (): Promise<number> => page.evaluate(() => {
        const range = getSelection()!.getRangeAt(0).cloneRange();
        range.setStart(range.startContainer, Math.max(0, range.startOffset - 1));
        const box = range.getBoundingClientRect();
        return (box.top + box.bottom) / 2 / innerHeight;
    });
    await expect.poll(async () => Math.abs(await caret() - 0.58)).toBeLessThan(0.03);
    await expect(paragraph(page, 25)).toHaveCSS("opacity", "1");
    // 柔光垫在这一段底下，上下各多出一截；小针停在视平线上。
    const lamp = page.locator(".markdown-control__lamp > span");
    await expect(lamp).toHaveCSS("opacity", "0.85");
    await expect.poll(async () => {
        const [light, lit] = [(await lamp.boundingBox())!, (await paragraph(page, 25).boundingBox())!];
        return [Math.round(lit.y - light.y), Math.round(light.y + light.height - lit.y - lit.height)];
    }).toEqual([46, 46]);
    const sight = page.locator(".markdown-control__sight");
    await expect(sight).toHaveCSS("opacity", "1");
    expect(Math.abs((await sight.boundingBox())!.y / 900 - 0.58)).toBeLessThan(0.01);
    await expect.poll(() => paragraph(page, 30).evaluate((element) => Number(getComputedStyle(element).opacity))).toBeLessThan(0.5);

    // 组字：候选框跟着这一行，选字期间不滚。
    const before = await scrollTop(page);
    const cdp = await page.context().newCDPSession(page);
    for (const pinyin of ["y", "yu", "yus"]) await cdp.send("Input.imeSetComposition", {text: pinyin, selectionStart: pinyin.length, selectionEnd: pinyin.length});
    await frames(page);
    expect(await scrollTop(page)).toBe(before);
    await cdp.send("Input.insertText", {text: "雨水"});
    await cdp.detach();
    await expect(paragraph(page, 25)).toContainText("雨水");

    // 往前翻：停在翻到的地方，整页提亮；再打字才回来。
    await page.mouse.move(720, 500);
    await page.mouse.wheel(0, -1500);
    await expect.poll(() => scrollTop(page)).toBeLessThan(before - 1000);
    const away = await scrollTop(page);
    await expect(page.locator(".markdown-control-root[data-paragraph-focus='browsing']")).toBeVisible();
    await expect(lamp).toHaveCSS("opacity", "0");
    await expect(sight).toHaveCSS("opacity", "0");
    await frames(page);
    expect(await scrollTop(page)).toBe(away);
    await page.keyboard.type("接");
    await expect.poll(async () => Math.abs(await caret() - 0.58)).toBeLessThan(0.03);
});

test("回到刚才写的地方：认最后打字的位置，不认刚点过的；不盖住稿纸上的字", async ({page}) => {
    await open(page, "8");
    await scrollTo(page, 10);
    await clickInto(page, 10);
    await enter(page);
    await page.keyboard.press("End");
    await page.keyboard.type("写到这里");
    const back = page.locator("[data-return-to-writing]");
    await expect(back).toHaveCount(0);
    await scrollTo(page, 45);
    await paragraph(page, 45).click();
    await expect(back).toBeVisible();
    const [button, sheet] = [await back.boundingBox(), await paragraph(page, 45).boundingBox()];
    expect(button!.x).toBeGreaterThanOrEqual(sheet!.x + sheet!.width);
    await back.click();
    await expect(paragraph(page, 10)).toBeInViewport();
    await expect(back).toHaveCount(0);
    await page.keyboard.type("，接着写");
    await expect(paragraph(page, 10)).toContainText("写到这里，接着写");
});

test("分屏时只留活动的那一组，退出两组都回来；换到 IDE 模式就退出禅模式；窄窗口里稿纸与顶条都放得下", async ({page}) => {
    await open(page, "4");
    await paragraph(page, 1).click();
    const combobox = page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"});
    await expect(async () => {
        await page.keyboard.press("Control+Shift+P");
        await expect(combobox).toBeFocused({timeout: 500});
    }).toPass();
    await page.keyboard.type("向右拆分编辑器");
    await page.getByRole("option", {name: "向右拆分编辑器"}).first().click();
    await expect(prose(page)).toHaveCount(2);
    await prose(page).last().locator("> p").nth(1).click();
    await enter(page);
    await expect(prose(page)).toHaveCount(1);
    await page.keyboard.press("F9");
    await expect(prose(page)).toHaveCount(2);

    await enter(page);
    await page.setViewportSize({width: 600, height: 800});
    await page.mouse.move(300, 5);
    await expect(bar(page)).toHaveAttribute("data-shown", "");
    const box = await bar(page).boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(600);
    await expect(page.locator("[data-zen-exit]")).toBeInViewport({ratio: 1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(600);
    await page.locator("[data-zen-exit]").click();
    await expect(bar(page)).toHaveCount(0);
    await page.setViewportSize({width: 1440, height: 900});

    await enter(page);
    await expect(async () => {
        await page.keyboard.press("Control+Shift+P");
        await expect(combobox).toBeFocused({timeout: 500});
    }).toPass();
    await page.keyboard.type("切换场景 / IDE 模式");
    await page.getByRole("option", {name: "切换场景 / IDE 模式"}).first().click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
    await expect(bar(page)).toHaveCount(0);
});

test("设置里改禅模式的纸宽，进去就是那一档；在版面里改的也记进设置", async ({page}) => {
    await open(page, "4");
    await page.keyboard.press("Control+Comma");
    const dialog = page.locator("[data-settings-window]");
    await dialog.locator("[data-settings-nav='writing']").click();
    const row = dialog.locator("[data-settings-section='nbook.workbench.zen'] [data-settings-row='nbook.workbench/zenPaper']");
    await row.scrollIntoViewIfNeeded();
    await row.getByText("窄", {exact: true}).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await paragraph(page, 1).click();
    await enter(page);
    await expect(page.locator(".markdown-control-root[data-zen='narrow']")).toBeVisible();
    await page.mouse.move(720, 5);
    await page.locator("[data-zen-layout]").click();
    await page.locator("[data-zen-paper]").getByText("标准", {exact: true}).click();
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await prose(page).locator("> p").nth(1).click();
    await enter(page);
    await expect(page.locator(".markdown-control-root[data-zen='standard']")).toBeVisible();
});
