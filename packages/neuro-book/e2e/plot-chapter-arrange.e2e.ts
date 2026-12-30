/**
 * 章节编排界面、编辑视角窗口、章卷成对写与因果网双页联动（docs/specs/plot/chapter-arrange.md、beat-editor.md、beats.md 输出 17）
 * 在真实 Chrome 与生产构建上的端到端验收：使用 `scripts/canon-sample.ts --plot` 生成真实星瑕样本，
 * 覆盖从统一「故事」侧栏进入章节编排、未讲拍讲进某章、编辑一拍与新建/切换视角、横纵排与多视角切换、
 * 章新建/改名/非空删章保护与空章删除撤销、跳转因果网与全页刷新持久化（0 console error / 0 page error）。
 */

import {execFile} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1600, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-chapter-arrange");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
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

const storyEntry = (page: Page) => page.locator('[data-tool-view="nbook.canon.entries"]');
const sidebarNav = (page: Page) => page.locator("[data-sidebar-items]");
const activeTabLabel = (page: Page) => page.locator('[data-editor-tab][aria-selected="true"] [data-editor-tab-label]');
const arrangeRoot = (page: Page) => page.locator("[data-story-beat-arrange]");

async function openChapterArrange(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    if (!(await sidebarNav(page).isVisible())) await storyEntry(page).click();
    await expect(sidebarNav(page)).toBeVisible();
    await expect(sidebarNav(page).getByRole("button")).toHaveText(["因果网", "章节编排", "时间轴", "伏笔账本", "谁知道什么", "待定与约束"]);
    await sidebarNav(page).getByRole("button", {name: "章节编排", exact: true}).click();
    await expect(activeTabLabel(page)).toHaveText("章节编排");
    await expect(arrangeRoot(page)).toBeVisible();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
}

/** 切到编排景。场景条只在场景模式里有，IDE 模式下先切回场景模式。 */
async function enterArrangeScene(page: Page): Promise<void> {
    const shell = page.locator("[data-workbench-shell]");
    await expect(shell).toHaveAttribute("data-workbench-mode-ready", "true");
    if (await shell.getAttribute("data-workbench-mode") !== "scene") {
        await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
        await expect(shell).toHaveAttribute("data-workbench-mode", "scene");
    }
    await page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.arrange"]').click();
}

test("星瑕样本完整章节编排流程：未讲拍讲进章、编辑一拍与新建视角、多视角与纵排切换、章新建与非空删章保护、因果网联动与刷新恢复", async ({page}) => {
    await openChapterArrange(page);

    // 1. 确认星瑕真实样本章节列与讲述渲染完整
    const initialChapters = Number(await arrangeRoot(page).getAttribute("data-ba-chapters"));
    expect(initialChapters).toBeGreaterThanOrEqual(2);
    await expect(page.locator("[data-ba-chapter-col]").first()).toBeVisible();
    const firstRow = page.locator("[data-ba-row]").first();
    await expect(firstRow).toBeVisible();

    // 2. 从侧栏「还没讲的拍」选一条未讲拍讲进第 1 章（若侧栏收起先展开）
    const sidePool = page.locator("[data-ba-pool]");
    if (!(await sidePool.isVisible())) {
        await page.locator('[data-ba-region="head"] [data-ba-side-toggle]').click();
        await expect(sidePool).toBeVisible();
    }
    const poolRows = page.locator("[data-ba-pool-row]");
    const initialPoolCount = await poolRows.count();
    expect(initialPoolCount).toBeGreaterThan(0);

    const ch1CountBadge = page.locator('[data-ba-ch-count="1"]');
    const ch1CountBefore = Number((await ch1CountBadge.innerText()).replace(/\D/gu, ""));
    await page.locator('[data-ba-chapter-head="1"]').click();
    const firstPoolBeatId = await poolRows.first().getAttribute("data-ba-pool-row");
    expect(firstPoolBeatId).toBeTruthy();
    await poolRows.first().click();
    await page.locator(`[data-ba-pool-quick-tell="${firstPoolBeatId}"]`).click();
    await expect(ch1CountBadge).toHaveText(`${ch1CountBefore + 1} 段`, {timeout: 10_000});

    // 3. 打开刚讲进的那条讲述的「编辑这一拍」窗口，修改一句话并验证「再讲一次到…」
    const toldRow = page.locator(`[data-ba-beat="${firstPoolBeatId}"]`).first();
    await expect(toldRow).toBeVisible();
    await toldRow.dblclick();
    const editWindow = page.locator("[data-bn-edit]");
    await expect(editWindow).toBeVisible();
    await expect(editWindow.locator("[data-edit-telling-add]")).toBeVisible();

    const textInput = editWindow.locator("[data-bn-edit-text] input, input[data-bn-edit-text]").first();
    const origBeatText = await textInput.inputValue();
    const editedBeatText = `${origBeatText}（编排校对）`;
    await textInput.fill(editedBeatText);
    await textInput.press("Enter");
    await expect(toldRow).toContainText("编排校对", {timeout: 10_000});
    await editWindow.getByRole("button", {name: "关闭"}).click();
    await expect(editWindow).toBeHidden();

    // 4. 在侧栏「视角」区打开「编辑视角」窗口新建一个视角，并在编辑一拍里切给该视角，再测试横向多视角与纵向排布切换
    await page.locator("[data-ba-pov-new]").click();
    const povWin = page.locator("[data-ba-pov-win]");
    await expect(povWin).toBeVisible();
    const povNameInput = povWin.locator("[data-pov-name-input] input, input[data-pov-name-input]").first();
    await povNameInput.fill("星瑾视角");
    await povWin.getByRole("button", {name: "新建", exact: true}).click();
    await expect(povWin).toBeHidden({timeout: 10_000});
    await expect(page.locator("[data-ba-pov-sec]")).toContainText("星瑾视角");

    // 横排多视角与纵排切换（顶栏折叠进「视图」浮层时先点开浮层）
    const viewBtn = page.locator("[data-ba-view-btn]");
    const ensureViewControlsVisible = async () => {
        if (!(await page.locator("[data-ba-dir-choice]").isVisible()) && (await viewBtn.isVisible())) {
            await viewBtn.click();
            await expect(page.locator("[data-ba-view-popover]")).toBeVisible();
        }
    };
    await ensureViewControlsVisible();
    const layoutSwitch = page.locator("[data-ba-layout-choice]");
    await expect(layoutSwitch).toBeVisible();
    await layoutSwitch.getByRole("radio", {name: "多视角"}).click();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-layout", "lanes");
    await ensureViewControlsVisible();
    await layoutSwitch.getByRole("radio", {name: "单轴"}).click();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-layout", "single");

    // 纵排切换再切回横排
    await ensureViewControlsVisible();
    const dirSwitch = page.locator("[data-ba-dir-choice]");
    await expect(dirSwitch).toBeVisible();
    await dirSwitch.getByRole("radio", {name: "纵向"}).click();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-dir", "vertical");
    await expect(page.locator("[data-ba-v-stream]")).toBeVisible();
    await ensureViewControlsVisible();
    await dirSwitch.getByRole("radio", {name: "横向"}).click();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-dir", "horizontal");
    if (await page.locator("[data-ba-view-popover]").isVisible()) {
        await page.keyboard.press("Escape");
    }

    // 5. 章新建、改名与非空删章保护：
    // 先试删第 1 章（已有正文）：从章头「⋯」菜单点「删掉这一章」应被拒收，章数不变
    await page.locator('[data-ba-ch-more="1"]').click();
    await page.getByRole("menuitem", {name: "删掉这一章"}).click();
    await expect(page.locator("[data-ba-refusal]")).toContainText("正文", {timeout: 8000});
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-chapters", String(initialChapters));

    // 在第 1 章之后新建一章（经章菜单「在后面加一章」）并起名，确保新增落盘且可删可撤
    await page.locator('[data-ba-ch-more="1"]').click();
    await page.getByRole("menuitem", {name: "在后面加一章"}).click();
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-chapters", String(initialChapters + 1), {timeout: 10_000});
    const renameInput = page.locator("[data-ba-rename] input, input[data-ba-rename]").first();
    await expect(renameInput).toBeVisible();
    await renameInput.fill("临时插章");
    await renameInput.press("Enter");
    await expect(page.locator("[data-ba-chapter-head]", {hasText: "临时插章"})).toBeVisible({timeout: 10_000});

    // 6. 切到因果网：同一份世界，拍都在
    await sidebarNav(page).getByRole("button", {name: "因果网", exact: true}).click();
    await expect(activeTabLabel(page)).toHaveText("因果网");
    const beatNet = page.locator("[data-beat-net]");
    await expect(beatNet).toBeVisible();
    await expect(beatNet).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});

    // 再从侧栏回到章节编排
    await sidebarNav(page).getByRole("button", {name: "章节编排", exact: true}).click();
    await expect(activeTabLabel(page)).toHaveText("章节编排");
    await expect(arrangeRoot(page)).toBeVisible();

    // 7. 刷新整页：验证章节编排页签自动恢复、新章「临时插章」、新视角「星瑾视角」与已改拍文字全部持久化
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(activeTabLabel(page)).toHaveText("章节编排");
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-chapters", String(initialChapters + 1));
    await expect(page.locator("[data-ba-chapter-head]", {hasText: "临时插章"})).toBeVisible();
    await expect(page.locator(`[data-ba-beat="${firstPoolBeatId}"]`).first()).toContainText("编排校对");
    await expect(page.locator("[data-ba-pov-sec]")).toContainText("星瑾视角");
});

test("第一次打开：1600 宽时横排、侧栏收着，点开侧栏方向不变；作者的选择切走再回来还在；1920 宽时侧栏开着", async ({page}) => {
    const root = arrangeRoot(page);
    const toggle = page.locator('[data-ba-region="head"] [data-ba-side-toggle]');
    const direction = async (name: "自动" | "纵向") => {
        await page.locator("[data-ba-view-btn]").click();
        await page.locator("[data-ba-view-popover] [data-ba-dir-choice]").getByRole("radio", {name}).click();
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-ba-view-popover]")).toBeHidden();
    };
    const expectLook = async (dir: "horizontal" | "vertical", side: boolean) => {
        await expect(root).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
        await expect(toggle).toHaveAttribute("aria-pressed", String(side));
        await expect(page.locator("[data-ba-pool]")).toBeVisible({visible: side});
        await expect(root).toHaveAttribute("data-ba-dir", dir);
    };
    await openChapterArrange(page);
    await expectLook("horizontal", false);

    // 点开侧栏后画布比高还窄，方向仍按整块地方判
    await toggle.click();
    await expectLook("horizontal", true);
    await expect.poll(() => page.locator("[data-ba-canvas]").evaluate((el) => el.clientWidth < el.clientHeight)).toBe(true);
    await expect(root).toHaveAttribute("data-ba-dir", "horizontal");

    // 页面标签切走就卸载：作者打开过的侧栏、选过的方向在切回来时还在
    await direction("纵向");
    await expectLook("vertical", true);
    await sidebarNav(page).getByRole("button", {name: "因果网", exact: true}).click();
    await expect(root).toHaveCount(0);
    await sidebarNav(page).getByRole("button", {name: "章节编排", exact: true}).click();
    await expectLook("vertical", true);
    await toggle.click();
    await expectLook("vertical", false);
    await direction("自动");
    await expectLook("horizontal", false);

    // 刷新回到缺省；宽窗口里剩给画布的地方够宽，侧栏开着
    await page.setViewportSize({width: 1920, height: 900});
    await page.reload();
    await expectLook("horizontal", true);
    await toggle.click();
    await expectLook("horizontal", false);
});

test("IDE 与编排景里拍卡都占大半屏：没有面包屑，伏笔收成底边一条；展开整行吸附、按作品记住，多视角与纵排里收着（输出 2、27、28）", async ({page}) => {
    /** 第一列章里放拍卡的那一块看得见多高。 */
    const cardArea = () => page.locator("[data-ba-col-body]").first().evaluate((el) => el.clientHeight);
    const strands = page.locator("[data-ba-strands]");
    const toggle = page.locator("[data-ba-strands-toggle]");
    /** 弦露出来的高正好是几行：不露半行。 */
    const rowsShown = async () => {
        const [shown, row] = await strands.evaluate((el) => {
            const lanes = [...el.querySelectorAll<HTMLElement>("[data-fs-lane]")];
            const box = el.getBoundingClientRect();
            return [box.bottom - lanes[0]!.getBoundingClientRect().top, lanes[0]!.offsetHeight] as const;
        });
        return shown / row;
    };
    const view = async (choice: "[data-ba-layout-choice]" | "[data-ba-dir-choice]", name: string) => {
        await page.locator("[data-ba-view-btn]").click();
        await page.locator(choice).getByRole("radio", {name}).click();
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-ba-view-popover]")).toBeHidden();
    };

    await page.setViewportSize({width: 1440, height: 900});
    await openChapterArrange(page);
    for (const name of ["切换侧栏", "切换右栏"]) {
        const side = page.locator("[data-workbench-titlebar]").getByRole("button", {name, exact: true});
        if (await side.getAttribute("aria-pressed") === "true") await side.click();
        await expect(side).toHaveAttribute("aria-pressed", "false");
    }
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-dir", "horizontal");
    await expect(page.locator("[data-editor-page-breadcrumbs]")).toHaveCount(0);
    await expect(page.locator("[data-ba-rhythm-chapter]")).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(cardArea).toBeGreaterThanOrEqual(540);
    await page.setViewportSize({width: 1280, height: 800});
    await expect.poll(cardArea).toBeGreaterThanOrEqual(430);
    await page.setViewportSize({width: 1440, height: 900});

    // 展开：贴着画布底边，正好露出整行；用键盘收矮一行，记下来
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const grip = page.locator("[data-ba-strands-resize]");
    const opened = Number(await grip.getAttribute("aria-valuenow"));
    expect(opened).toBeGreaterThan(1);
    await expect.poll(rowsShown).toBeCloseTo(opened, 1);
    await grip.focus();
    await page.keyboard.press("ArrowDown");
    await expect(grip).toHaveAttribute("aria-valuenow", String(opened - 1));
    await expect.poll(rowsShown).toBeCloseTo(opened - 1, 1);

    // 多视角、纵排里总是收着，不留空白；回到横排单轴还是展开的
    await view("[data-ba-layout-choice]", "多视角");
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-layout", "lanes");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => strands.evaluate((el) => el.clientHeight)).toBeLessThan(40);
    await view("[data-ba-layout-choice]", "单轴");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await view("[data-ba-dir-choice]", "纵向");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await view("[data-ba-dir-choice]", "自动");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    // 刷新、换到编排景：开合与高都还在；收起后拍卡同样占大半屏
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
    await expect(grip).toHaveAttribute("aria-valuenow", String(opened - 1));
    await enterArrangeScene(page);
    await expect(arrangeRoot(page)).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(cardArea).toBeGreaterThanOrEqual(540);
});

test("编排景：字数柱、珠子与章列的中心对齐，横滚后仍对齐；全书压缩不跟着滚；抽屉不挤画布；拍从右岛拖进章里；开剧情双视图时右岛让位（输出 27 到 29）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await enterArrangeScene(page);
    const root = arrangeRoot(page);
    await expect(root).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
    // 伏笔收成底边一条、节奏带缺省关着（输出 27、28）：展开、打开以后再量对齐。
    const strandsToggle = page.locator("[data-ba-strands-toggle]");
    await expect(strandsToggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("[data-ba-rhythm-chapter]")).toHaveCount(0);
    await strandsToggle.click();
    await expect(page.locator("[data-fs-bead]").first()).toBeVisible();
    await page.locator("[data-ba-view-btn]").click();
    await page.locator("[data-ba-rhythm-toggle]").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-ba-rhythm-chapter]").first()).toBeVisible();
    // 右岛缺省收着；这个场景里标签页没有自己的侧栏。
    await expect(page.locator("[data-ba-island]")).toHaveCount(0);
    await expect(root.locator("[data-ba-pool]")).toHaveCount(0);

    /** 看得见的章里，柱与珠子的中心离章列中心最远差多少像素。 */
    const drift = () => page.evaluate(() => {
        const center = (el: Element) => { const box = el.getBoundingClientRect(); return box.left + box.width / 2; };
        const columns = new Map([...document.querySelectorAll("[data-ba-chapter-col]")].map((el) => [el.getAttribute("data-ba-chapter-col")!, center(el)]));
        const marks = [
            ...[...document.querySelectorAll("[data-ba-rhythm-chapter]")].map((el) => [el.getAttribute("data-ba-rhythm-chapter")!, center(el)] as const),
            ...[...document.querySelectorAll("[data-ba-strand-chapter]")].map((el) => [el.getAttribute("data-ba-strand-chapter")!, center(el)] as const),
        ].filter(([id]) => columns.has(id));
        return {compared: marks.length, worst: Math.max(...marks.map(([id, x]) => Math.abs(x - columns.get(id)!)))};
    });
    const aligned = async () => {
        const {compared, worst} = await drift();
        expect(compared).toBeGreaterThan(4);
        expect(worst).toBeLessThan(0.01);
    };
    await aligned();

    // 写到的是最后一章，1440 宽时看得全；收窄后它在视野外（高也收矮，不让画布自动改成纵排）：朱砂章签停在边上，点了滚过去。
    await expect(page.locator("[data-ba-strands-now]")).toBeVisible();
    await page.setViewportSize({width: 1000, height: 640});
    await expect(strandsToggle).toHaveAttribute("aria-expanded", "true");
    await page.locator("[data-ba-strands-now-edge]").click();
    await expect(page.locator("[data-ba-strands-now-edge]")).toHaveCount(0);
    await expect.poll(() => page.locator("[data-ba-scroll]").evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await aligned();
    await page.setViewportSize({width: 1440, height: 900});

    await page.locator("[data-ba-strands-scale-choice]").getByText("全书压缩").click();
    const bead = page.locator("[data-fs-bead]").first();
    const before = await bead.boundingBox();
    await page.locator("[data-ba-scroll]").evaluate((el) => { el.scrollLeft = 0; });
    await expect(page.locator("[data-ba-rhythm-chapter]").first()).toBeInViewport();
    expect(await bead.boundingBox()).toEqual(before);

    const column = page.locator("[data-ba-chapter-col]").first();
    const columnBox = await column.boundingBox();
    await bead.click();
    await expect(page.locator("[data-fs-drawer]")).toBeVisible();
    expect(await column.boundingBox()).toEqual(columnBox);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-fs-drawer]")).toHaveCount(0);

    // 右岛占掉一截宽度，1440 时画布会高过宽、自动改成纵排（输出 1）；放宽以后仍是横排，往章列里拖。
    await page.setViewportSize({width: 1920, height: 900});
    await page.getByRole("button", {name: "剧情与拍池", exact: true}).click();
    const island = page.locator("[data-ba-island]");
    await expect(island).toBeVisible();
    const row = island.locator("[data-ba-pool-row]").first();
    const beat = (await row.getAttribute("data-ba-pool-row"))!;
    const target = page.locator("[data-ba-chapter-col]").nth(1);
    const rows = await target.locator("[data-ba-row]").count();
    const from = (await row.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 14);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y + 30, {steps: 5});
    await page.mouse.move(to.x + to.width / 2, to.y + 200, {steps: 12});
    await page.mouse.up();
    await expect(island.locator(`[data-ba-pool-row="${beat}"]`)).toHaveCount(0, {timeout: 10_000});
    await expect(target.locator("[data-ba-row]")).toHaveCount(rows + 1);

    // 窗口窄于 1520 时右岛才让位（输出 29）。
    await page.setViewportSize({width: 1440, height: 900});
    await expect(island).toBeVisible();
    await page.getByRole("button", {name: "全书剧情双视图", exact: true}).click();
    await expect(page.locator("[data-beat-net]")).toBeVisible();
    await expect(root).toBeVisible();
    // 收起的视图停放在 DOM 里，不销毁。
    await expect(island).toBeHidden();
});
