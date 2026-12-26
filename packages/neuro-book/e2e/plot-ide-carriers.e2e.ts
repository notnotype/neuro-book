/**
 * IDE 模式全书剧情载体（F-1/F-2/F-3）与原生 `nb-layout`「本章剧情」视图在真实 Chrome 与生产构建上的端到端验收：
 * 使用 `scripts/canon-sample.ts --plot` 生成真实星瑕样本，验证正文顶栏快捷入口、本章剧情随正文章节同步、
 * F-1 准全屏沉浸大画布浮层（因果网 / 章节编排 / 双视图对照联动）、Esc 优先关编辑窗再退回正文光标、
 * 右分屏对照（F-2）与活页夹章节右键直达（0 console errors / 0 page errors）。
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

test("IDE 写正文顶栏入口、本章剧情随章同步、F-1 大画布三视图与 Esc 退回、F-2 右分屏与活页夹右键直达", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");

    // 1. 打开第 3 章正文，核对顶栏快捷动作（剧情画布 + 本章剧情）就位
    await openChapterProse(page, "00003");
    const titleActions = page.locator("[data-editor-group-head-active] [data-editor-title-actions]");
    await expect(titleActions).toBeVisible();
    const canvasBtn = titleActions.getByRole("button", {name: "剧情画布"});
    const cheatBtn = titleActions.getByRole("button", {name: "本章剧情"});
    await expect(canvasBtn).toBeVisible();
    await expect(cheatBtn).toBeVisible();

    // 2. 点击「本章剧情」打开原生 nb-layout 视图，核对自动跟随第 3 章真实拍卡
    await cheatBtn.click();
    const cheatView = page.locator("[data-plot-chapter-cheat]");
    await expect(cheatView).toBeVisible({timeout: 10_000});
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "3", {timeout: 10_000});
    await expect(cheatView.locator("[data-cheat-beat]").first()).toBeVisible({timeout: 10_000});

    // 切到第 1 章正文：本章剧情应自动同步到第 1 章
    await openChapterProse(page, "00001");
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "1", {timeout: 10_000});

    // 切回第 3 章正文
    await openChapterProse(page, "00003");
    await expect(cheatView).toHaveAttribute("data-cheat-chapter", "3", {timeout: 10_000});

    // 3. 点击顶栏「剧情画布」呼出 F-1 准全屏沉浸大画布浮层，不打乱底层编辑器标签
    const editorGroupsBefore = await page.locator("[data-editor-group]").count();
    await canvasBtn.click();
    const overlay = page.locator("[data-plot-canvas-overlay]");
    await expect(overlay).toBeVisible();
    const overlayNet = overlay.locator("[data-beat-net]");
    await expect(overlayNet).toBeVisible();
    await expect(overlayNet).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    expect(await page.locator("[data-editor-group]").count()).toBe(editorGroupsBefore);

    // 4. 浮层内切「章节编排」
    const modeSwitch = overlay.locator("[data-plot-canvas-modes]");
    await modeSwitch.getByRole("radio", {name: "章节编排"}).click();
    const overlayArrange = overlay.locator("[data-story-beat-arrange]");
    await expect(overlayArrange).toBeVisible();
    await expect(overlayArrange).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});

    // 5. 浮层内切「双视图对照」，点击一侧拍卡，另一侧同步选中高亮
    await modeSwitch.getByRole("radio", {name: "双视图对照"}).click();
    const dualNet = overlay.locator("[data-plot-canvas-pane='causal-net'] [data-beat-net]");
    const dualArrange = overlay.locator("[data-plot-canvas-pane='arrange'] [data-story-beat-arrange]");
    await expect(dualNet).toBeVisible();
    await expect(dualArrange).toBeVisible();
    await expect(dualNet).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    await expect(dualArrange).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});

    const firstArrangeRow = overlay.locator("[data-plot-canvas-pane='arrange'] [data-ba-row]").first();
    await expect(firstArrangeRow).toBeVisible();
    const clickedBeatId = await firstArrangeRow.getAttribute("data-ba-beat");
    expect(clickedBeatId).toBeTruthy();
    await firstArrangeRow.click();
    await expect(dualNet).toHaveAttribute("data-selected", clickedBeatId!, {timeout: 10_000});

    // 6. 双击打开「编辑这一拍」后按 Esc：先关编辑窗，大浮层保留；再按 Esc 关闭大浮层
    await firstArrangeRow.dblclick();
    const editWin = page.locator("[data-bn-edit]");
    await expect(editWin).toBeVisible({timeout: 10_000});
    // 让焦点回到浮层壳上按 Esc（确保不卡在输入框内）
    await overlay.locator("[data-plot-canvas-head]").click();
    await page.keyboard.press("Escape");
    await expect(editWin).toBeHidden();
    await expect(overlay).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(overlay).toBeHidden();

    // 7. 再次呼出浮层，点「右分屏对照」退回真实 nb-layout 左正文 + 右剧情分屏
    await canvasBtn.click();
    await expect(overlay).toBeVisible();
    await overlay.locator("[data-plot-canvas-split-right]").click();
    await expect(overlay).toBeHidden();
    await expect(page.locator("[data-editor-group]")).toHaveCount(2, {timeout: 10_000});
    await expect(page.locator("[data-editor-group] [data-story-beat-arrange], [data-editor-group] [data-beat-net]").first()).toBeVisible({timeout: 15_000});

    // 8. 活页夹右键章节直达「在章节编排中查看本章」
    const ch2Row = page.locator('[data-explorer-row^="project://manuscripts.binder/00002-"]').first();
    await ch2Row.click({button: "right"});
    const menuItem = page.getByRole("menuitem", {name: "在章节编排中查看本章"});
    await expect(menuItem).toBeVisible({timeout: 5000});
    await menuItem.click();
    await expect(page.locator("[data-story-beat-arrange]")).toBeVisible({timeout: 15_000});
});

test("写作景里还没打开正文就点“并排打开编排”：打开这一章的稿面，编排在它旁边，不离开写作景", async ({page}) => {
    const fresh = await startAt(join(tmp, "fresh-state"), join(tmp, "Fresh"));
    try {
        await page.goto(new URL("/?project=book", fresh.url).href);
        const titlebar = page.locator("[data-workbench-titlebar]");
        await titlebar.locator('[data-titlebar-scene-action="cheat"]').click();
        const cheat = page.locator("[data-plot-chapter-cheat]");
        await cheat.locator("[data-cheat-pick-chapter]").first().click();
        await expect(cheat).toHaveAttribute("data-cheat-chapter", "1");
        await expect(page.locator("[data-editor-prose]")).toHaveCount(0);
        await cheat.locator("[data-cheat-split-arrange]").click();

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
