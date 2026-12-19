/**
 * 主工作台的状态切换动效（`packages/nb-ui/docs/design-language.md` 的“状态切换总表”）在真实 Chrome 里的验收：标签抽上来与补位、
 * 排版工具条的展开、设置换分区，各看中间帧、半路折返与终态，减弱动效时没有位移。
 *
 * 时长令牌放慢到一分钟，再把动画拨到要看的进度、读几何：中间帧不靠赶时间，机器忙时也一样。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

let tmp = "";
let server: ProductServer;

const FILES = {"notes/a.md": "甲\n", "notes/b-second.md": "乙\n", "notes/c-the-third.md": "丙\n"};

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "workbench-motion");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(projectDir, "notes"), {recursive: true});
    for (const [path, text] of Object.entries(FILES)) await writeFile(join(projectDir, path), text);
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const tabs = (page: Page) => page.locator("[data-editor-tab]");
const tab = (page: Page, name: string) => tabs(page).filter({hasText: name});
const frame = (page: Page, name: string) => page.locator(".nb-tab-frame").filter({has: tab(page, name)});
const content = (page: Page) => page.locator("[data-editor-group-active] [data-editor-content]");
const toolbar = (page: Page) => page.locator("[data-editor-group-active] .markdown-toolbar");
const toolbarToggle = (page: Page) => page.locator("[data-editor-toolbar-toggle]");

/** 打开三个文件，`c-the-third.md` 是活动标签；够宽，三个标签在同一行。 */
async function openThree(page: Page): Promise<void> {
    await page.setViewportSize({width: 1800, height: 900});
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    const folder = page.locator('[data-explorer-row="project://notes"]');
    await expect(folder).toBeVisible();
    if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
    for (const path of Object.keys(FILES)) {
        await page.locator(`[data-explorer-row="project://${path}"]`).dblclick();
        await expect(tab(page, path.slice("notes/".length))).toHaveAttribute("aria-selected", "true");
    }
    await expect(content(page).locator("[data-editor-prose]:visible")).toContainText("丙");
    // 第一次打开作品时的“欢迎”不要；打开它们时的动画放完再量。
    await tab(page, "欢迎").click({button: "middle"});
    await expect(tabs(page)).toHaveCount(3);
    await content(page).hover();
    await finish(page);
}

const slowDown = (page: Page) => page.addStyleTag({content: ":root { --motion-fast: 60000ms !important; --motion-base: 60000ms !important; --motion-move: 60000ms !important; }"});

/** 把进行中的动画停在各自的 `progress` 处；返回过渡或动画着的属性名。 */
const freeze = (page: Page, progress: number): Promise<string[]> => page.evaluate((at) => {
    const properties = new Set<string>();
    for (const animation of document.getAnimations()) {
        const timing = animation.effect?.getTiming();
        if (timing === undefined || typeof timing.duration !== "number" || timing.iterations === Infinity) continue;
        animation.pause();
        animation.currentTime = timing.duration * at;
        for (const step of (animation.effect as KeyframeEffect).getKeyframes()) for (const name of Object.keys(step)) properties.add(name);
    }
    return [...properties].filter((name) => !["offset", "computedOffset", "easing", "composite"].includes(name));
}, progress);
const finish = (page: Page): Promise<void> => page.evaluate(() => {
    for (const animation of document.getAnimations()) if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
});

async function box(target: Locator): Promise<{x: number; y: number; width: number; height: number}> {
    const rect = await target.evaluate((element) => {
        const {x, y, width, height} = element.getBoundingClientRect();
        return {x, y, width, height};
    });
    return rect;
}

/** 选中的那张纸在自己的外框里还差多少没升到位（像素）。 */
const rising = (page: Page, name: string): Promise<number> => frame(page, name).evaluate((element) => (element.querySelector(".nb-tab-stack__page") as Element).getBoundingClientRect().top - element.getBoundingClientRect().top);
const right = (rect: {x: number; width: number}): number => rect.x + rect.width;

test("标签：关掉中间一个，它立刻离开、沉下去的影子不算标签，后面的滑过来补位；新打开的从下面升上来", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openThree(page);
    await slowDown(page);
    const [second, third] = [await box(frame(page, "b-second.md")), await box(frame(page, "c-the-third.md"))];

    await tab(page, "b-second.md").click({button: "middle"});
    await expect(tab(page, "b-second.md")).toHaveCount(0);
    await expect(tabs(page)).toHaveCount(2);
    await freeze(page, 0.1);
    await expect(page.locator(".nb-tab-stack__ghosts > *")).toHaveCount(1);
    const sliding = await box(frame(page, "c-the-third.md"));
    expect(sliding.x).toBeLessThan(third.x - 1);
    await finish(page);
    await expect(page.locator(".nb-tab-stack__ghosts > *")).toHaveCount(0);
    // 指针还在标签栏里：补上来的右边对齐刚关掉的那张；离开之后才重新摆匀。
    expect(right(await box(frame(page, "c-the-third.md")))).toBeCloseTo(right(second), 0);
    expect(sliding.x).toBeGreaterThan((await box(frame(page, "c-the-third.md"))).x + 1);
    await content(page).hover();
    await finish(page);
    expect((await box(frame(page, "c-the-third.md"))).x).toBeCloseTo(second.x, 0);

    await page.locator('[data-explorer-row="project://notes/b-second.md"]').dblclick();
    await expect(tab(page, "b-second.md")).toHaveAttribute("aria-selected", "true");
    await freeze(page, 0.1);
    const row = (await box(page.locator("[data-editor-tabs]"))).y;
    const entering = (await box(frame(page, "b-second.md"))).y;
    await finish(page);
    const landed = (await box(frame(page, "b-second.md"))).y;
    expect(entering).toBeGreaterThan(landed + 1);
    expect(landed).toBeGreaterThanOrEqual(row);
});

test("换标签：新的那张从下面抽上来，正文跟着从下面升上来并淡入；半路点回去从此刻的样子折返，终态不留位移", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openThree(page);
    await slowDown(page);
    const body = await box(content(page));
    expect(await rising(page, "c-the-third.md")).toBe(0);

    await tab(page, "a.md").click();
    await expect(tab(page, "a.md")).toHaveAttribute("aria-selected", "true");
    await freeze(page, 0.1);
    const halfway = await rising(page, "a.md");
    expect(halfway).toBeGreaterThan(1);
    expect(halfway).toBeLessThan((await box(frame(page, "a.md"))).height - 1);
    const lifting = await box(content(page));
    expect(lifting.y).toBeGreaterThan(body.y + 1);
    expect(lifting.y).toBeLessThan(body.y + 40);
    expect([lifting.x, lifting.width]).toEqual([body.x, body.width]);
    expect(Number(await content(page).evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);

    await tab(page, "c-the-third.md").click();
    await expect(tab(page, "c-the-third.md")).toHaveAttribute("aria-selected", "true");
    await freeze(page, 0);
    expect(await rising(page, "a.md")).toBeCloseTo(halfway, 0);
    await finish(page);
    expect(await rising(page, "c-the-third.md")).toBe(0);
    expect(await box(content(page))).toEqual(body);
});

test("排版工具条：展开时按高度长出来、正文跟着让开；半路收起从此刻的高度折返；开着换标签时直接到位", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openThree(page);
    await slowDown(page);
    const before = await box(content(page));

    await toolbarToggle(page).click();
    await expect(toolbar(page)).toHaveCount(1);
    await freeze(page, 0.1);
    const opening = await box(toolbar(page));
    expect(opening.height).toBeGreaterThan(2);
    const pushed = await box(content(page));
    expect(pushed.y).toBeGreaterThan(before.y + 2);
    // 宽度不变，长文不会重新折行。
    expect(pushed.width).toBe(before.width);

    await toolbarToggle(page).click();
    await expect(toolbarToggle(page)).toHaveAttribute("aria-pressed", "false");
    await freeze(page, 0);
    expect((await box(toolbar(page))).height).toBeCloseTo(opening.height, 0);
    await finish(page);
    await expect(toolbar(page)).toHaveCount(0);
    expect(await box(content(page))).toEqual(before);

    await toolbarToggle(page).click();
    await expect(toolbar(page)).toHaveCount(1);
    await finish(page);
    const open = await box(content(page));
    expect(open.y).toBeGreaterThan(pushed.y);
    await tab(page, "a.md").click();
    await expect(content(page).locator("[data-editor-prose]:visible")).toContainText("甲");
    expect(await freeze(page, 0)).not.toContain("gridTemplateRows");
    // 正文自己在升上来；工具条没有从 0 长出来，所以落定的位置与高度一开始就定了。
    expect((await box(content(page))).height).toBe(open.height);
    await finish(page);
    expect(await box(content(page))).toEqual(open);
    await toolbarToggle(page).click();
    await finish(page);
});

test("设置换分区：选中块滑到新的一项，内容从同一个方向挪进来并淡入，终态不留位移", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openThree(page);
    await page.keyboard.press("Control+,");
    const nav = page.locator("[data-settings-nav]:not([aria-disabled=\"true\"])");
    await expect(nav.first()).toBeVisible();
    await nav.first().click();
    await finish(page);
    await slowDown(page);
    const navMarker = page.locator(".settings-window__nav-marker");
    const section = page.locator(".settings-window [data-settings-section]");
    const [from, top] = [await box(navMarker), (await box(section)).y];

    await nav.nth(2).click();
    await expect(nav.nth(2)).toHaveAttribute("aria-current", "page");
    await freeze(page, 0.1);
    const halfway = await box(navMarker);
    expect(halfway.y).toBeGreaterThan(from.y + 1);
    expect(halfway.y).toBeLessThan((await box(nav.nth(2))).y - 1);
    expect((await box(section)).y).toBeGreaterThan(top);
    await finish(page);
    expect(await box(navMarker)).toEqual(await box(nav.nth(2)));
    expect((await box(section)).y).toBeCloseTo(top, 0);

    await nav.first().click();
    await expect(nav.first()).toHaveAttribute("aria-current", "page");
    await freeze(page, 0.1);
    expect((await box(section)).y).toBeLessThan(top);
    await finish(page);
});

test("减弱动效：标签、工具条都直接到位，没有位移动画，正文仍淡入", async ({page}) => {
    await page.emulateMedia({reducedMotion: "reduce"});
    await openThree(page);
    // 只放慢留给透明度的两档：位移的令牌由库归零，不去动它。
    const slowed = await page.addStyleTag({content: ":root { --motion-fast: 60000ms !important; --motion-base: 60000ms !important; }"});
    const moving = ["transform", "width", "gridTemplateRows"];

    await tab(page, "a.md").click();
    await expect(tab(page, "a.md")).toHaveAttribute("aria-selected", "true");
    const switched = await freeze(page, 0.1);
    expect(switched).toContain("opacity");
    expect(switched.filter((name) => moving.includes(name))).toEqual([]);
    expect(await rising(page, "a.md")).toBe(0);

    const second = await box(frame(page, "b-second.md"));
    await tab(page, "b-second.md").click({button: "middle"});
    await expect(tab(page, "b-second.md")).toHaveCount(0);
    await expect(page.locator(".nb-tab-stack__ghosts > *")).toHaveCount(0);
    expect(right(await box(frame(page, "c-the-third.md")))).toBeCloseTo(right(second), 0);
    await content(page).hover();
    await expect.poll(async () => Math.round((await box(frame(page, "c-the-third.md"))).x)).toBe(Math.round(second.x));

    await toolbarToggle(page).click();
    await expect(toolbar(page)).toHaveCount(1);
    const height = (await box(toolbar(page))).height;
    await finish(page);
    expect((await box(toolbar(page))).height).toBe(height);
    // 收起时高度的过渡是 0、只剩淡出：Vue 按时长等，不按事件等，所以用原来的时长收尾。
    await slowed.evaluate((element) => (element as HTMLStyleElement).remove());
    await toolbarToggle(page).click();
    await expect(toolbar(page)).toHaveCount(0);
});
