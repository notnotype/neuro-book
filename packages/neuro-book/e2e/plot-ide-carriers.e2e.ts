/**
 * IDE 模式全书剧情载体与原生 `nb-layout`「本章剧情」视图在真实 Chrome 与生产构建上的端到端验收：
 * 使用 `scripts/canon-sample.ts --plot` 生成真实星瑕样本，验证正文顶栏快捷入口、本章剧情随正文章节同步、
 * 顶栏按钮的对称开关与按下状态、全书剧情双视图的开与关、活页夹章节右键直达（0 console errors / 0 page errors）。
 */

import {execFile} from "node:child_process";
import {cp, mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;
let projectId = "";

async function startAt(stateRoot: string, projectDir: string): Promise<ProductServer> {
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    return startProductServer(stateRoot);
}

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-ide-carriers");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    ({projectId} = JSON.parse(stdout) as {projectId: string});
    await cp(projectDir, join(tmp, "Fresh"), {recursive: true});
    server = await startAt(stateRoot, projectDir);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

async function openChapterProse(page: Page, prefix: string): Promise<void> {
    const binderRow = page.locator('[data-explorer-row="project://manuscripts.binder"]');
    await expect(binderRow).toBeVisible({timeout: 15_000});
    const chapterRow = page.locator(`[data-explorer-row^="project://manuscripts.binder/${prefix}-"]`).first();
    if (!(await chapterRow.isVisible())) {
        await binderRow.click();
        await expect(chapterRow).toBeVisible({timeout: 10_000});
    }
    await chapterRow.click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeVisible({timeout: 15_000});
}

test("IDE 写正文顶栏入口：本章剧情随章同步、对称开关、全书剧情双视图开与关、活页夹右键直达", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");

    await openChapterProse(page, "00003");
    const titleActions = page.locator("[data-editor-group-head-active] [data-editor-title-actions]");
    const cheatBtn = titleActions.getByRole("button", {name: "本章剧情"});
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "false");

    // 1. 打开「本章剧情」，跟随第 3 章
    await cheatBtn.click();
    const cheatView = page.locator("[data-plot-chapter-cheat]");
    await expect(cheatView).toBeVisible({timeout: 10_000});
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "3", {timeout: 10_000});
    await expect(cheatView.locator("[data-cheat-beat]").first()).toBeVisible({timeout: 10_000});
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "true");

    await openChapterProse(page, "00001");
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "1", {timeout: 10_000});
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await openChapterProse(page, "00003");
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "3", {timeout: 10_000});
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);

    // 2. 对称开关：点按钮关闭分屏回到正文、再开、手动关闭分屏标签页后按钮弹起、再开再关
    const splitCheatBtn = page.locator("[data-editor-title-actions]").getByRole("button", {name: "本章剧情"});
    await expect(splitCheatBtn).toHaveAttribute("aria-pressed", "true");
    await splitCheatBtn.click();
    await expect(cheatView).toBeHidden();
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "false");

    await cheatBtn.click();
    await expect(cheatView).toBeVisible();
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", {name: "关闭 本章剧情"}).click();
    await expect(cheatView).toBeHidden();
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "false");
    await cheatBtn.click();
    await expect(cheatView).toBeVisible();
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "true");
    await cheatBtn.click();
    await expect(cheatView).toBeHidden();
    await expect(cheatBtn).toHaveAttribute("aria-pressed", "false");

    // 3. 全书剧情双视图：打开两张画布，再点收掉第二张
    const dualItem = page.getByRole("menuitemcheckbox", {name: "全书剧情双视图"});
    await titleActions.locator("[data-title-actions-more]").click();
    await expect(dualItem).toHaveAttribute("aria-checked", "false");
    await dualItem.click();
    await expect(page.locator("[data-editor-group] [data-beat-net]")).toBeVisible({timeout: 20_000});
    await expect(page.locator("[data-editor-group] [data-story-beat-arrange]")).toBeVisible({timeout: 20_000});
    await page.locator("[data-editor-group-head-active] [data-editor-title-actions] [data-title-actions-more]").click();
    await expect(dualItem).toHaveAttribute("aria-checked", "true");
    await dualItem.click();
    await expect.poll(async () => await page.locator("[data-beat-net]:visible").count() + await page.locator("[data-story-beat-arrange]:visible").count()).toBe(1);

    // 4. 活页夹右键章节直达「在章节编排中查看本章」
    const ch2Row = page.locator('[data-explorer-row^="project://manuscripts.binder/00002-"]').first();
    await ch2Row.click({button: "right"});
    const menuItem = page.getByRole("menuitem", {name: "在章节编排中查看本章"});
    await expect(menuItem).toBeVisible({timeout: 5000});
    await menuItem.click();
    await expect(page.locator("[data-story-beat-arrange]")).toBeVisible({timeout: 15_000});
});

test("写作景里还没打开正文就点“并排看编排”：打开这一章的稿面，编排在它旁边，不离开写作景", async ({page}) => {
    const fresh = await startAt(join(tmp, "fresh-state"), join(tmp, "Fresh"));
    try {
        await page.goto(new URL("/?project=book", fresh.url).href);
        const titlebar = page.locator("[data-workbench-titlebar]");
        await titlebar.locator('[data-titlebar-scene-action="cheat"]').click();
        const cheat = page.locator("[data-plot-chapter-cheat]");
        await cheat.locator("[data-cheat-pick-chapter]").first().click();
        // 点了就是打开那一章的正文，面板跟着它走；正文关掉以后面板留着刚看的那一章。
        await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeVisible();
        await expect(cheat).toHaveAttribute("data-cheat-chapter", "1");
        // 第一个标签是欢迎页，刚打开的正文排在最后。
        await page.locator("[data-editor-tab-close]").last().click();
        await expect(page.locator("[data-editor-prose]")).toHaveCount(0);
        await expect(cheat).toHaveAttribute("data-cheat-chapter", "1");
        await page.locator('[data-tab-value="people"]').click();
        await page.locator("[data-cheat-more]:visible").click();
        await page.getByRole("menuitem", {name: "去别处看"}).click();
        await page.getByRole("menuitem", {name: "并排看编排"}).click();

        await expect(page.locator("[data-story-beat-arrange]")).toBeVisible({timeout: 15_000});
        const prose = page.locator("[data-editor-prose]").first();
        await expect(prose).toBeVisible();
        await expect(page.locator("[data-workbench-scene]")).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
        const [left, right] = [await prose.boundingBox(), await page.locator("[data-story-beat-arrange]").boundingBox()];
        expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 1);
    } finally {
        expect(await fresh.stop()).toBe(0);
    }
});
