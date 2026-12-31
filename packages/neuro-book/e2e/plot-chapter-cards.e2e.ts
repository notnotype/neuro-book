/**
 * 写作景里的“本章剧情”在真实 Chrome 与生产构建上的验收（docs/specs/plot/author-ui.md 输出 35、36、39，docs/specs/ui/workbench-shell.md 输出 46 的
 * “从右侧视图里分出来的一面”）：卡片拿出来单独摆、关面板与换章刷新后还在、一次收回；拖条目换次序；作者注释写、看、撤回。
 * 每条用例都把自己写进作品的改动撤回，几条共用一个服务也互不影响。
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

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-chapter-cards");
    const project = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", project], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: project}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const panel = (page: Page): Locator => page.locator("[data-plot-chapter-cheat]");
const card = (page: Page, name: string): Locator => page.locator(`[data-plot-card="${name}"]`);
const toggle = (page: Page): Locator => page.locator('[data-titlebar-scene-action="cheat"]');
const boxOf = async (target: Locator) => (await target.boundingBox())!;

/** 写作景里开着第 2 章，右边是它的“本章剧情”。 */
async function openChapterTwo(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator('[data-chapter="2"]').first().click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeVisible();
    if (await toggle(page).getAttribute("aria-pressed") !== "true") await toggle(page).click();
    await expect(panel(page)).toHaveAttribute("data-cheat-chapter", "2");
}

/** “更多”里“单独摆”的子菜单。 */
async function openPlaces(page: Page): Promise<void> {
    await page.locator("[data-cheat-more]:visible").click();
    await page.getByRole("menuitem", {name: "单独摆"}).press("ArrowRight");
}

test("节拍拖出来单独摆：稿纸不变窄，关面板、换章、刷新以后还在，能一次收回", async ({page}) => {
    await openChapterTwo(page);
    const paper = page.locator("[data-editor-prose]").first();
    const width = (await boxOf(paper)).width;
    const head = page.locator('[data-scene-detach="nbook.plot.chapter-beats"]').first();
    await expect(head).toBeVisible();
    const from = await boxOf(head);
    const at = {x: from.x + from.width * 0.62, y: from.y + from.height / 2};
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 16, at.y + 8, {steps: 3});
    await page.mouse.move(560, 300, {steps: 12});
    await page.mouse.up();
    await expect(card(page, "beats")).toBeVisible();
    expect((await boxOf(paper)).width).toBe(width);

    // 面板关掉，浮着的卡照常；换章时跟着换。
    await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await expect(card(page, "beats")).toBeVisible();
    await page.locator('[data-chapter="1"]').first().click();
    await expect(card(page, "beats")).toHaveAttribute("data-cheat-chapter", "1");

    const placed = await boxOf(card(page, "beats"));
    await page.reload();
    await expect(card(page, "beats")).toBeVisible();
    await expect.poll(async () => {
        const now = await boxOf(card(page, "beats"));
        return [Math.round(now.x - placed.x), Math.round(now.y - placed.y)];
    }).toEqual([0, 0]);

    await toggle(page).click();
    await openPlaces(page);
    await page.getByRole("menuitem", {name: "全部收回"}).click();
    await expect(page.locator("[data-plot-card]")).toHaveCount(0);
    await expect(panel(page).locator("[data-cheat-beat]").first()).toBeVisible();
});

test("浮着的细纲里写整章注释：Escape 先只离开输入框，字留着；记下以后能撤回", async ({page}) => {
    await openChapterTwo(page);
    await openPlaces(page);
    await page.getByRole("menuitemcheckbox", {name: "细纲"}).click();
    const outline = card(page, "outline");
    await expect(outline).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    const notes = outline.locator("[data-cheat-outline-foot] [data-note-body]");
    await expect(notes).toHaveCount(0);
    await outline.locator('[data-note-open="chapter"]').click();
    const box = outline.locator("[data-note-text]");
    await expect(box).toBeFocused();
    // 不用 keyboard.type：刚聚焦就直接塞进中文，Chrome 会把光标留在开头；真实按键没有这回事。
    await box.fill("整章雨声不断");
    await page.keyboard.press("Escape");
    await expect(box).not.toBeFocused();
    await expect(outline).toBeVisible();
    await expect(box).toHaveValue("整章雨声不断");
    await box.click();
    await page.keyboard.press("Control+Enter");
    await expect(notes).toHaveText(["整章雨声不断"]);
    await outline.locator("[data-cheat-undo]").click();
    await expect(notes).toHaveCount(0);

    await openPlaces(page);
    await page.getByRole("menuitem", {name: "全部收回"}).click();
    await expect(page.locator("[data-plot-card]")).toHaveCount(0);
});

test("在展开的节拍里写的注释，细纲页跟在同一条下面", async ({page}) => {
    await openChapterTwo(page);
    const row = panel(page).locator("[data-cheat-beat]").first();
    const beat = (await row.getAttribute("data-cheat-beat"))!;
    await row.locator("[data-cheat-toggle]").click();
    await row.locator('[data-cheat-act="note"]').click();
    await expect(row.locator("[data-note-text]")).toBeFocused();
    await row.locator("[data-note-text]").fill("这里压着写");
    await row.locator("[data-note-save]").click();
    await expect(row.locator("[data-note-body]")).toHaveText(["这里压着写"]);
    await page.locator('[data-tab-value="outline"]').click();
    const below = panel(page).locator(`[data-cheat-outline-beat="${beat}"] [data-note-body]`);
    await expect(below).toHaveText(["这里压着写"]);
    await panel(page).locator("[data-cheat-undo]").click();
    await expect(below).toHaveCount(0);
});

test("拖条目换次序：松手落进让开的位置，撤回以后还原", async ({page}) => {
    await openChapterTwo(page);
    const rows = panel(page).locator("[data-cheat-beat]");
    await expect(rows.first()).toBeVisible();
    const order = () => rows.evaluateAll((all) => all.map((row) => row.getAttribute("data-cheat-beat")));
    const before = await order();
    const from = await boxOf(rows.nth(0).locator("[data-cheat-grip]"));
    const next = await boxOf(rows.nth(1));
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, from.y + from.height / 2 + 10, {steps: 3});
    await page.mouse.move(x, next.y + next.height / 2, {steps: 12});
    await page.mouse.up();
    await expect.poll(order).toEqual([before[1], before[0], ...before.slice(2)]);
    await panel(page).locator("[data-cheat-undo]").click();
    await expect.poll(order).toEqual(before);
});
