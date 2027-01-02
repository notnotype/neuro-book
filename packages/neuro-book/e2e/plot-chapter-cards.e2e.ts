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

test.describe.configure({mode: "serial", timeout: 180_000});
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
const toggle = (page: Page): Locator => page.locator('[data-scene-action="cheat"]');
const boxOf = async (target: Locator) => (await target.boundingBox())!;

/** 写作景里开着第 2 章，右边是它的“本章剧情”。 */
/** 整页起来了。机器忙的时候要十几秒，打开和刷新以后都先等它，别算进后面的断言里。 */
const opened = (page: Page): Promise<void> => expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", {timeout: 60_000});

async function openChapterTwo(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await opened(page);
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
    const sizeOf = (target: Locator) => target.evaluate((element) => [(element as HTMLElement).offsetWidth, (element as HTMLElement).offsetHeight]);
    const [inPanel, rows] = [await sizeOf(page.locator('[data-scene-card="nbook.plot.chapter-beats"]')), await panel(page).locator("[data-cheat-beat]").count()];
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 16, at.y + 8, {steps: 3});
    // 拿在手里的就是那张卡：一样大、一条不少；放下以后也还是这么大。
    await expect(card(page, "beats").locator("[data-cheat-beat]")).toHaveCount(rows);
    expect(await sizeOf(card(page, "beats"))).toEqual(inPanel);
    await page.mouse.move(560, 300, {steps: 12});
    await page.mouse.up();
    await expect(card(page, "beats")).toBeVisible();
    expect(await sizeOf(card(page, "beats"))).toEqual(inPanel);
    expect((await boxOf(paper)).width).toBe(width);

    // 面板关掉，浮着的卡照常；换章时跟着换。
    await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await expect(card(page, "beats")).toBeVisible();
    await page.locator('[data-chapter="1"]').first().click();
    await expect(card(page, "beats")).toHaveAttribute("data-cheat-chapter", "1");

    const placed = await boxOf(card(page, "beats"));
    await page.reload();
    await opened(page);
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

test("从菜单逐张浮出八张：每张的头都露着、拖得动，和栏里的卡一样宽", async ({page}) => {
    await openChapterTwo(page);
    const column = await page.locator('[data-scene-card="nbook.plot.chapter-beats"]').evaluate((element) => (element as HTMLElement).offsetWidth);
    const names = ["beats", "outline", "relations", "knowing", "present", "wants", "seeds", "due"];
    await openPlaces(page);
    for (const at of names.keys()) {
        await page.getByRole("menuitemcheckbox").nth(at).click();
        await expect(page.locator("[data-plot-card]")).toHaveCount(at + 1);
        if (await page.getByRole("menuitemcheckbox").count() === 0) await openPlaces(page);
    }
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.locator("[data-plot-card]")).toHaveCount(names.length);
    expect(await page.locator("[data-plot-card]").evaluateAll((cards) => cards.map((element) => (element as HTMLElement).offsetWidth))).toEqual(names.map(() => column));
    // 拖一下就提到最上面，会压住别的：从后浮出来的往前拖。
    for (const name of [...names].reverse()) {
        const from = await boxOf(card(page, name));
        const at = {x: from.x + from.width * 0.34, y: from.y + 8};
        expect(await page.evaluate(({x, y}) => document.elementFromPoint(x, y)?.closest("[data-plot-card]")?.getAttribute("data-plot-card"), at)).toBe(name);
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.mouse.move(at.x - 9, at.y + 12, {steps: 4});
        await page.mouse.up();
        await expect.poll(async () => Math.round((await boxOf(card(page, name))).y - from.y)).toBe(12);
    }
    await openPlaces(page);
    await page.getByRole("menuitem", {name: "全部收回"}).click();
    await expect(page.locator("[data-plot-card]")).toHaveCount(0);
});

test("浮着的节拍里写整章注释：Escape 先只离开输入框，字留着；记下以后能撤回", async ({page}) => {
    await openChapterTwo(page);
    await openPlaces(page);
    await page.getByRole("menuitemcheckbox", {name: "节拍"}).click();
    const beatsCard = card(page, "beats");
    await expect(beatsCard).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    const notes = beatsCard.locator("[data-cheat-beats-foot] [data-note-body]");
    await expect(notes).toHaveCount(0);
    await page.locator("[data-cheat-more]:visible").click();
    await page.getByRole("menuitem", {name: "记一句作者注释"}).click();
    const box = beatsCard.locator("[data-note-text]");
    await expect(box).toBeFocused();
    // 不用 keyboard.type：刚聚焦就直接塞进中文，Chrome 会把光标留在开头；真实按键没有这回事。
    await box.fill("整章雨声不断");
    await page.keyboard.press("Escape");
    await expect(box).not.toBeFocused();
    await expect(beatsCard).toBeVisible();
    await expect(box).toHaveValue("整章雨声不断");
    await box.click();
    await page.keyboard.press("Control+Enter");
    await expect(notes).toHaveText(["整章雨声不断"]);
    await beatsCard.locator("[data-cheat-undo]").click();
    await expect(notes).toHaveCount(0);

    await openPlaces(page);
    await page.getByRole("menuitem", {name: "全部收回"}).click();
    await expect(page.locator("[data-plot-card]")).toHaveCount(0);
});

test("在节拍里写的注释：收起后仍紧跟在那一条下面，撤回和重做即时同步", async ({page}) => {
    await openChapterTwo(page);
    const row = panel(page).locator("[data-cheat-beat]").first();
    await row.locator("[data-cheat-toggle]").click();
    await row.locator('[data-cheat-act="note"]').click();
    await expect(row.locator("[data-note-text]")).toBeFocused();
    await row.locator("[data-note-text]").fill("这里压着写");
    await row.locator("[data-note-save]").click();
    await expect(row.locator("[data-note-body]")).toHaveText(["这里压着写"]);
    // 收起节拍行后，已写的注释依然紧跟在这条下面展示。
    await row.locator("[data-cheat-toggle]").click();
    await expect(row.locator("[data-note-body]")).toHaveText(["这里压着写"]);
    // 点按钮记下以后焦点还在面板里：接着按的撤回、重做都有反应。
    await page.keyboard.press("Control+z");
    await expect(row.locator("[data-note-body]")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+z");
    await expect(row.locator("[data-note-body]")).toHaveText(["这里压着写"]);
    await panel(page).locator("[data-cheat-undo]").click();
    await expect(row.locator("[data-note-body]")).toHaveCount(0);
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

test("粗纲和节拍可以同时拖出来浮着，刷新后不报错、不丢卡，收回时各自回到自己那一页", async ({page}) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    await openChapterTwo(page);
    await expect(panel(page).locator('[data-cheat-pane="beats"]')).toBeVisible();
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-heading]")).toHaveText("节拍");

    // 先把节拍卡拖出来浮着。
    const beatsHead = page.locator('[data-scene-detach="nbook.plot.chapter-beats"]').first();
    const beatsFrom = await boxOf(beatsHead);
    await page.mouse.move(beatsFrom.x + beatsFrom.width * 0.62, beatsFrom.y + beatsFrom.height / 2);
    await page.mouse.down();
    await page.mouse.move(580, 240, {steps: 12});
    await page.mouse.up();
    await expect(card(page, "beats")).toBeVisible();
    await expect(card(page, "beats").locator("[data-cheat-heading]")).toHaveText("节拍");

    // 切到粗纲页，再把粗纲卡拖出来浮着：两张卡同时浮着对着看。
    await page.locator('[data-tab-value="draft"]:visible').click();
    await expect(panel(page).locator("[data-cheat-draft-sheet]")).toBeVisible();
    const draftHead = page.locator('[data-scene-detach="nbook.plot.chapter-draft"]').first();
    const draftFrom = await boxOf(draftHead);
    await page.mouse.move(draftFrom.x + draftFrom.width * 0.62, draftFrom.y + draftFrom.height / 2);
    await page.mouse.down();
    await page.mouse.move(260, 240, {steps: 12});
    await page.mouse.up();
    await expect(page.locator("[data-plot-chapter-draft]")).toBeVisible();
    await expect(card(page, "beats")).toBeVisible();
    await expect(panel(page).locator('[data-cheat-away="draft"]')).toBeVisible();

    // 刷新页面：存下的双浮窗摆法稳当地恢复，不报错、不丢卡。
    await page.reload();
    await opened(page);
    await expect(card(page, "beats")).toBeVisible();
    await expect(page.locator("[data-plot-chapter-draft]")).toBeVisible();
    expect(errors).toEqual([]);

    // 收回粗纲：回到粗纲页，节拍仍浮着。
    if (await toggle(page).getAttribute("aria-pressed") !== "true") await toggle(page).click();
    await page.locator('[data-tab-value="draft"]:visible').click();
    await panel(page).locator('[data-cheat-away="draft"]').click();
    await expect(page.locator("[data-plot-chapter-draft]")).toHaveCount(0);
    await expect(panel(page).locator("[data-cheat-draft-sheet]")).toBeVisible();
    await expect(card(page, "beats")).toBeVisible();

    // 收回节拍：回到节拍页。
    await openPlaces(page);
    await page.getByRole("menuitem", {name: "全部收回"}).click();
    await expect(page.locator("[data-plot-card]")).toHaveCount(0);
    await page.locator('[data-tab-value="beats"]:visible').click();
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-beat]").first()).toBeVisible();
    expect(errors).toEqual([]);
});

test("五页卡顶同高同基线、卡片同宽，右栏最窄时仍同高且底栏严格单行", async ({page}) => {
    await openChapterTwo(page);
    const PAGES = ["draft", "beats", "outline", "people", "seeds"] as const;
    const spread = (heads: Awaited<ReturnType<typeof measureHeads>>, key: "top" | "headingTop" | "width"): number => Math.max(...PAGES.map((name) => heads[name]![key])) - Math.min(...PAGES.map((name) => heads[name]![key]));
    const measureHeads = async (): Promise<Record<string, {height: number; top: number; headingTop: number; width: number}>> => {
        const result: Record<string, {height: number; top: number; headingTop: number; width: number}> = {};
        for (const tabValue of PAGES) {
            const tabBtn = page.locator(`[data-tab-value="${tabValue}"]:visible`);
            if (await tabBtn.count() > 0 && await tabBtn.getAttribute("role") === "tab") {
                await tabBtn.click();
            } else {
                await page.locator("[data-cheat-tab-picker]:visible").click();
                const labels = {draft: "粗纲", beats: "节拍", outline: "细纲", people: "人物", seeds: "伏笔"} as const;
                await page.getByRole("menuitemradio", {name: labels[tabValue]}).click();
            }
            await expect(panel(page).locator("[data-cheat-pane]")).toHaveAttribute("data-cheat-pane", tabValue);
            // 等待该页第一张卡的卡头可读（非占位态）。
            const headSelector = tabValue === "draft"
                ? "[data-cheat-draft-sheet] [data-cheat-head]"
                : tabValue === "beats" || tabValue === "outline"
                    ? `[data-cheat-${tabValue}-sheet] [data-cheat-head]`
                    : `[data-cheat-${tabValue}] .cp-head`;
            const head = panel(page).locator(headSelector).first();
            await expect(head).toBeVisible();
            const info = await head.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const title = el.querySelector("h2, [data-cheat-heading], span") ?? el;
                const tr = title.getBoundingClientRect();
                return {height: Math.round(r.height), top: Math.round(r.top), headingTop: Math.round(tr.top + tr.height / 2), width: Math.round(r.width)};
            });
            result[tabValue] = info;
        }
        return result;
    };

    const wide = await measureHeads();
    expect(PAGES.map((name) => wide[name]!.height)).toEqual([44, 44, 44, 44, 44]);
    expect(spread(wide, "width")).toBe(0);
    expect(spread(wide, "top")).toBeLessThanOrEqual(1);
    expect(spread(wide, "headingTop")).toBeLessThanOrEqual(2);

    // 卡头只有页名和条数；只开着一章时不写是哪一章，也没有换章的下拉。
    await page.locator('[data-tab-value="beats"]:visible').click();
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-heading]")).toHaveText("节拍");
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-head-chapter]")).toHaveCount(0);
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-head] button[aria-haspopup]")).toHaveCount(0);
    await expect(panel(page).locator("[data-cheat-beats-sheet] [data-cheat-sheet-count]")).toContainText("条");

    // 把右栏缩到最窄（240px）：页签自动藏字只显图标，完整平铺不收进下拉菜单。
    const sash = page.locator('[role="separator"][aria-label*="chapter-cheat"]:visible').first();
    await expect(sash).toBeVisible();
    await sash.focus();
    await page.keyboard.press("End");
    await expect.poll(async () => (await boxOf(panel(page))).width).toBeLessThanOrEqual(245);
    const tabs = page.locator("[data-cheat-tabs]:visible");
    await expect(tabs).toHaveAttribute("data-tab-mode", "icon");
    await expect(page.locator("[data-cheat-tab-picker]:visible")).toHaveCount(0);
    await expect(tabs.locator('[role="tab"]')).toHaveCount(6);
    await expect(tabs.locator('[data-tab-value="beats"]')).toHaveAttribute("aria-label", /节拍/u);
    await expect(tabs.locator('[data-tab-value="canon"]')).toHaveAttribute("aria-label", /设定/u);

    const narrow = await measureHeads();
    expect(PAGES.map((name) => narrow[name]!.height)).toEqual([44, 44, 44, 44, 44]);
    expect(spread(narrow, "width")).toBe(0);

    // 切回节拍页，核对最窄右栏下底栏严格单行、按钮完整可见不折行。
    await tabs.locator('[data-tab-value="beats"]').click();
    await expect(panel(page).locator("[data-cheat-pane]")).toHaveAttribute("data-cheat-pane", "beats");
    const dock = panel(page).locator(".cp-dock");
    await expect(dock).toBeVisible();
    const dockBox = await boxOf(dock);
    expect(dockBox.height).toBeLessThanOrEqual(48);
    const state = dock.locator(".cp-dock__state").first();
    if (await state.count() > 0 && await state.isVisible()) {
        const stateBox = await boxOf(state);
        expect(stateBox.height).toBeLessThanOrEqual(28);
    }
});

test("细纲页：出场的人、逐条节拍、秘密与还要守住的、变化都在；在这里写的注释，节拍页上是同一条", async ({page}) => {
    await openChapterTwo(page);
    const rows = await panel(page).locator("[data-cheat-beat]").count();
    await page.locator('[data-tab-value="outline"]:visible').click();
    const sheet = panel(page).locator("[data-cheat-outline-sheet]");
    await expect(sheet.locator("[data-cheat-outline-beat]")).toHaveCount(rows);
    await expect(sheet.locator("[data-cheat-outline-group]").first()).toContainText("星瑕");
    // 卷首暖杏卡片收拢「不能说破」与全章待守秘密，展开可见“哥哥就是星瑕”。
    await expect(sheet.locator("[data-cheat-guarded]").first()).toContainText("不能说破");
    await sheet.locator("[data-cheat-guarded]").first().click();
    await expect(sheet.locator("[data-cheat-secrets]").first()).toContainText("哥哥就是星瑕");
    // 场底“本场记账”默认收拢为一行微注，展开后揭示与变化明细都在。
    const ledgerToggle = sheet.locator("[data-cheat-ledger-toggle]").first();
    await expect(ledgerToggle).toBeVisible();
    await ledgerToggle.click();
    await expect(sheet.locator('[data-cheat-ledger="secrets"]').first()).toContainText("那几年哥哥是被软禁");
    await expect(sheet.locator('[data-cheat-ledger="changes"]').first()).toContainText("存款");
    // 发给写手的内容收为细纲卡尾一行极简入口，点开平滑展开面板内抽屉。
    const briefBar = panel(page).locator("[data-chapter-brief]");
    await expect(briefBar).toBeVisible();
    const [above, below] = [await boxOf(sheet), await boxOf(briefBar)];
    expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
    expect(Math.round(below.width)).toBe(Math.round(above.width));
    await briefBar.locator("button").first().click();
    const briefDrawer = panel(page).locator("[data-brief-drawer]");
    await expect(briefDrawer).toBeVisible();
    await expect(briefDrawer.locator("[data-brief-text]")).toBeVisible();
    await briefDrawer.locator("[data-brief-close]").click();
    await expect(briefDrawer).toHaveCount(0);
    // 底栏和节拍页一样：写正文，或者有几条可能写过了就先对上正文；同屏只有这一个主按钮。
    await expect(panel(page).locator('[data-cheat-next="prose"], [data-cheat-next="match"]')).toHaveCount(1);

    const beat = sheet.locator("[data-cheat-outline-beat]").first();
    await beat.hover();
    await beat.locator('[data-note-open="beat"]').click();
    await beat.locator("[data-note-text]").fill("从细纲里写的一句");
    await page.keyboard.press("Control+Enter");
    await expect(beat.locator("[data-note-body]")).toHaveText(["从细纲里写的一句"]);
    const id = await beat.getAttribute("data-cheat-outline-beat");
    await page.locator('[data-tab-value="beats"]:visible').click();
    const row = panel(page).locator(`[data-cheat-beat="${id!}"]`);
    await expect(row.locator("[data-note-body]")).toHaveText(["从细纲里写的一句"]);
    await panel(page).locator("[data-cheat-undo]").click();
    await expect(row.locator("[data-note-body]")).toHaveCount(0);
});

test("面板跟着正文走：切标签、点到分屏的另一栏都换章；开着两章才在页名后写章名；正文全关了留着刚看的那一章", async ({page}) => {
    await openChapterTwo(page);
    const head = panel(page).locator("[data-cheat-beats-sheet] [data-cheat-head]");
    const named = panel(page).locator("[data-cheat-beats-sheet] [data-cheat-head-chapter]");
    await page.locator('[data-tab-value="beats"]:visible').click();
    await expect(named).toHaveCount(0);
    await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    // 两栏都是第 2 章：还是一章，不写。
    await expect(named).toHaveCount(0);
    await page.locator('[data-chapter="1"]').first().click();
    await expect(panel(page)).toHaveAttribute("data-cheat-chapter", "1");
    await expect(named).toBeVisible();
    await expect(head.locator("button")).toHaveCount(0);
    const first = await named.innerText();
    await page.locator("[data-editor-group]:not([data-editor-group-active]) [data-editor-prose] p").first().click();
    await expect(panel(page)).toHaveAttribute("data-cheat-chapter", "2");
    await expect(named).not.toHaveText(first);

    for (let guard = 0; guard < 10 && await page.locator("[data-editor-tab-close]").count() > 0; guard += 1) await page.locator("[data-editor-tab-close]").first().click();
    await expect(page.locator("[data-editor-prose]")).toHaveCount(0);
    await expect(panel(page)).toHaveAttribute("data-cheat-chapter", /^[12]$/u);
    await expect(panel(page).locator("[data-cheat-beat]").first()).toBeVisible();
});

test("卡头点一下不动；拿起来从原处接着走、抓住的那一点回到手下，放回去落在原处：大小、圆角、字的位置都不跳", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openChapterTwo(page);
    await page.locator('[data-tab-value="beats"]:visible').click();
    const head = panel(page).locator('[data-scene-detach="nbook.plot.chapter-beats"]');
    await expect(head).toBeVisible();
    const from = await boxOf(head);
    interface Frame {readonly held: boolean; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly radius: string; readonly scale: number; readonly row: readonly [number, number, number, number]}
    /** 逐帧记下此刻画着的那张卡：面板里的或手里的。 */
    const record = (): Promise<void> => page.evaluate(() => {
        const store = window as unknown as {frames: unknown[]; recording: boolean};
        store.frames = [];
        store.recording = true;
        const step = (): void => {
            if (!store.recording) return;
            const float = document.querySelector<HTMLElement>('.nb-grid-frame[data-leaf="scene-float:nbook.plot.chapter-beats"]');
            const shown = float ?? document.querySelector<HTMLElement>('[data-scene-card="nbook.plot.chapter-beats"]');
            const body = float === null ? shown : document.querySelector('[data-content-leaf="scene-float:nbook.plot.chapter-beats"]');
            const row = body?.querySelector("[data-cheat-beat]")?.getBoundingClientRect();
            if (shown !== null && shown !== undefined) {
                const box = shown.getBoundingClientRect();
                const {borderTopLeftRadius, scale} = getComputedStyle(shown);
                store.frames.push({held: float !== null, x: box.x, y: box.y, width: box.width, height: box.height, radius: borderTopLeftRadius, scale: scale === "none" ? 1 : Number(scale), row: row === undefined ? [0, 0, 0, 0] : [row.x - box.x, row.y - box.y, row.width, row.height]});
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    });
    const frames = (): Promise<Frame[]> => page.evaluate(() => {
        const store = window as unknown as {frames: Frame[]; recording: boolean};
        store.recording = false;
        return store.frames;
    });
    /** 换了画法的那一帧前后：位置、大小、圆角、第一条节拍的位置都接得上（取整差不到一个像素）。 */
    const joined = (before: Frame, after: Frame): void => {
        for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(after[key] - before[key]), key).toBeLessThan(1);
        expect(Math.abs(Number.parseFloat(after.radius) - Number.parseFloat(before.radius)), "圆角").toBeLessThan(0.1);
        for (const [i, value] of after.row.entries()) expect(Math.abs(value - before.row[i]!), `节拍的第 ${String(i)} 个量`).toBeLessThan(1);
    };

    for (const at of [{x: from.x + 40, y: from.y + 20}, {x: from.x + from.width - 20, y: from.y + 30}]) {
        await page.mouse.move(at.x, at.y);
        await record();
        await page.mouse.down();
        await page.mouse.move(at.x + 1, at.y + 1);
        await page.mouse.up();
        // 过了起步距离才算拖：这一下里没有一帧挪过。
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const still = await frames();
        expect(new Set(still.map(({held, x, y, width, height}) => JSON.stringify([held, x, y, width, height]))).size).toBe(1);

        // 上面那一下停在偏一个像素的地方：挪回来再按，抓住的才是 `at`。
        await page.mouse.move(at.x, at.y);
        await record();
        await page.mouse.down();
        await page.mouse.move(at.x - 120, at.y + 50, {steps: 40});
        const target = {x: at.x - 120, y: at.y + 50};
        const held = page.locator('.nb-grid-frame[data-leaf="scene-float:nbook.plot.chapter-beats"]');
        // 补完起步那一段以后，抓住的那一点就在手下。
        await expect.poll(async () => {
            const box = await held.boundingBox();
            const scale = await held.evaluate((element) => Number(getComputedStyle(element).scale));
            return box === null ? null : [Math.round(Math.abs(box.x + (at.x - from.x) * scale - target.x)), Math.round(Math.abs(box.y + (at.y - from.y) * scale - target.y)), scale];
        }).toEqual([0, 0, 1.018]);
        const lift = await frames();
        const first = lift.findIndex((frame) => frame.held);
        joined(lift[first - 1]!, lift[first]!);

        // 拖回面板上面松手：滑进原处才换回面板里的那张。
        await page.mouse.move(at.x + 6, at.y + 40, {steps: 8});
        await expect(panel(page).locator("[data-scene-slot][data-returning]")).toBeVisible();
        await record();
        await page.mouse.up();
        await expect(page.locator("[data-plot-card]")).toHaveCount(0);
        const landed = await frames();
        const last = landed.findLastIndex((frame) => frame.held);
        joined(landed[last]!, landed[last + 1]!);
        expect(Math.round(landed[last + 1]!.y)).toBe(Math.round(from.y));
    }
});

test.describe("触屏", () => {
    test.use({hasTouch: true, viewport: {width: 1180, height: 480}});

    test("按住面板里的卡头拖得出来，不被当成滚动", async ({page}) => {
        await openChapterTwo(page);
        await page.locator('[data-tab-value="beats"]').click();
        const head = panel(page).locator('[data-scene-detach="nbook.plot.chapter-beats"]').first();
        await expect(head).toBeVisible();
        // 节拍这一页在矮视口里自己能滚，浏览器才会来抢这个手势。
        await expect.poll(() => panel(page).locator("[data-cheat-scroll]").evaluate((area) => area.scrollHeight > area.clientHeight)).toBe(true);
        const from = await boxOf(head);
        const at = {x: Math.round(from.x + from.width * 0.62), y: Math.round(from.y + 18)};
        const touch = await page.context().newCDPSession(page);
        await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [at]});
        // 外面看不出按够了没有：原地轻轻晃（手指总会抖一点），晃到拿起来为止。
        let step = 0;
        await expect(async () => {
            step += 1;
            await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: at.x - step % 2, y: at.y}]});
            await expect(card(page, "beats")).toBeVisible({timeout: 50});
        }).toPass();
        for (let i = 1; i <= 10; i++) await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: at.x - i * 42, y: at.y + i * 9}]});
        await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        await expect(card(page, "beats")).toBeVisible();
        await expect.poll(async () => (await boxOf(card(page, "beats"))).x).toBeLessThan(from.x - 300);
        await openPlaces(page);
        await page.getByRole("menuitem", {name: "全部收回"}).click();
        await expect(page.locator("[data-plot-card]")).toHaveCount(0);
    });
});
