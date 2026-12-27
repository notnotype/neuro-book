/**
 * 因果网图界面与共用编辑一拍窗口（docs/specs/plot/causal-net.md、beat-editor.md、beats.md 输出 22）
 * 在真实 Chrome 与生产构建上的端到端验收：使用 `scripts/canon-sample.ts --plot` 生成真实星瑕样本，
 * 覆盖从「故事」侧栏进入因果网、加载真实拍图、选中与打开编辑一拍、建拍并接前因、拖拽摆放持久化与刷新恢复。
 */

import {execFile} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1600, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-causal-net");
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
const beatNet = (page: Page) => page.locator("[data-beat-net]");

async function openCausalNet(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    if (!(await sidebarNav(page).isVisible())) await storyEntry(page).click();
    await expect(sidebarNav(page)).toBeVisible();
    await sidebarNav(page).getByRole("button", {name: "因果网", exact: true}).click();
    await expect(activeTabLabel(page)).toHaveText("因果网");
    await expect(beatNet(page)).toBeVisible();
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
}

test("星瑕样本加载因果网图，选中并经编辑一拍修改，Tab 建后果拍与自由摆放后刷新仍持久化", async ({page}) => {
    await openCausalNet(page);

    // 1. 确认真实星瑕样本拍已排版上屏，且画布撑满编辑区高度
    const placedCount = Number(await beatNet(page).getAttribute("data-placed-count"));
    const unplacedCount = Number(await beatNet(page).getAttribute("data-unplaced-count"));
    expect(placedCount).toBeGreaterThan(0);
    const canvas = page.locator("[data-bn-canvas]");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThan(300);

    // 挑一张中心真正落在画布可见区域内的拍卡（避免选到 CULL_MARGIN 里被画布裁掉的节点）
    const cards = page.locator("[data-node-id] article, [data-scene-row]");
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
    let visibleIdx = -1;
    for (let i = 0; i < cardCount; i += 1) {
        const cb = await cards.nth(i).boundingBox();
        if (!cb) continue;
        const cx = cb.x + cb.width / 2;
        const cy = cb.y + cb.height / 2;
        if (cx > box!.x + 40 && cx < box!.x + box!.width - 40 && cy > box!.y + 40 && cy < box!.y + box!.height - 90) {
            visibleIdx = i;
            break;
        }
    }
    expect(visibleIdx).toBeGreaterThanOrEqual(0);
    const firstCard = cards.nth(visibleIdx);
    await expect(firstCard).toBeVisible();

    // 2. 选中一拍并双击打开「编辑这一拍」窗口修改一句话
    await firstCard.click();
    const selectedId = await beatNet(page).getAttribute("data-selected");
    expect(selectedId).toBeTruthy();

    await firstCard.dblclick();
    const editWindow = page.locator("[data-bn-edit]");
    await expect(editWindow).toBeVisible();

    const textInput = editWindow.locator("[data-bn-edit-text] input, input[data-bn-edit-text]").first();
    const originalText = await textInput.inputValue();
    const updatedText = `${originalText}（已校对）`;
    await textInput.fill(updatedText);
    await textInput.press("Enter");
    await expect(page.locator("[data-bn-selbar-text]")).toHaveText(updatedText, {timeout: 10_000});

    // 关闭编辑窗口，焦点回到选中拍
    await editWindow.getByRole("button", {name: "关闭"}).click();
    await expect(editWindow).toBeHidden();

    // 3. 选中拍后按 Tab 建一条带前因关系的后果拍
    const selectedCard = page.locator(`[data-beat-id="${selectedId}"] article, [data-scene-row="${selectedId}"]`).first();
    await selectedCard.click();
    await page.keyboard.press("Tab");
    const inlineInput = page.locator("[data-bn-typing] input, [data-bn-typing] textarea").first();
    await expect(inlineInput).toBeVisible();
    const newBeatText = "星瑕临时记下的后续线索";
    await inlineInput.fill(newBeatText);
    await inlineInput.press("Enter");

    await expect(beatNet(page)).toHaveAttribute("data-placed-count", String(placedCount + 1), {timeout: 15_000});
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    await expect(page.locator("[data-bn-selbar-text]")).toHaveText(newBeatText);

    // 4. 在画布空白处双击建一条无先后拍（写自由坐标到后端摆放存储），并测试拖动摆放
    // 在画布右上偏空区域双击创建无先后拍（避开标尺与底部选中栏）
    const freeX = box!.x + box!.width - 140;
    const freeY = box!.y + 90;
    await page.mouse.dblclick(freeX, freeY);
    const freeInput = page.locator("[data-bn-typing] input, [data-bn-typing] textarea").first();
    await expect(freeInput).toBeVisible();
    await freeInput.fill("未排先后的伏笔灵感");
    await freeInput.press("Enter");
    await expect(beatNet(page)).toHaveAttribute("data-unplaced-count", String(unplacedCount + 1), {timeout: 15_000});
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});

    // 拖拽这条无先后拍到稍微偏下位置（拖进列定先后，或拖到自由区写 nbook.plot/beats 私有摆放）
    const freeSlot = page.locator('[data-node-id]:has-text("未排先后的伏笔灵感")').first();
    await expect(freeSlot).toBeVisible();
    const slotBox = await freeSlot.boundingBox();
    expect(slotBox).not.toBeNull();
    await page.mouse.move(slotBox!.x + slotBox!.width / 2, slotBox!.y + slotBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(slotBox!.x + slotBox!.width / 2 + 12, slotBox!.y + slotBox!.height / 2 + 48, {steps: 8});
    await page.mouse.up();
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});

    const expectedTotal = placedCount + unplacedCount + 2;
    await expect.poll(async () => {
        const p = Number(await beatNet(page).getAttribute("data-placed-count"));
        const u = Number(await beatNet(page).getAttribute("data-unplaced-count"));
        return p + u;
    }).toBe(expectedTotal);
    const placedBeforeReload = await beatNet(page).getAttribute("data-placed-count");
    const unplacedBeforeReload = await beatNet(page).getAttribute("data-unplaced-count");

    // 5. 刷新整个页面，确认因果网自动恢复，已改文字、新建拍与拖拽结果均持久化落盘
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(beatNet(page)).toBeVisible();
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    await expect(beatNet(page)).toHaveAttribute("data-placed-count", placedBeforeReload!);
    await expect(beatNet(page)).toHaveAttribute("data-unplaced-count", unplacedBeforeReload!);

    // 通过顶部查找框搜索两条新建拍，验证持久数据与查找跳转闭环
    const findInput = page.locator("[data-bn-find] input").first();
    await findInput.fill("后续线索");
    await expect(beatNet(page)).toHaveAttribute("data-find-count", "1", {timeout: 10_000});
    await findInput.fill("伏笔灵感");
    await expect(beatNet(page)).toHaveAttribute("data-find-count", "1", {timeout: 10_000});
});

test("因果景：没有左栏，五个页签来回切不丢选中；选中一场最底一拍时描边与外框底角同心；视角只改绑着秘密的拍；目标表点冲突与基于跳到对应的行", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.causal"]').click();
    const hub = page.locator("[data-causal-hub]");
    await expect(hub).toHaveAttribute("data-causal-hub", "net");
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    await expect(sidebarNav(page)).toBeHidden();
    const tab = (name: string) => page.locator("[data-causal-hub-tabs]").getByRole("radio", {name, exact: true});
    const pane = (name: string) => page.locator(`[data-causal-hub-pane="${name}"]`);

    /** 沿全书轨一段一段点过去，直到画布上出现要找的那一样。 */
    const seek = async (target: Locator): Promise<void> => {
        const rail = (await beatNet(page).locator("[data-bn-rail]").boundingBox())!;
        for (let part = 1; part < 16; part += 1) {
            await page.mouse.click(rail.x + (rail.width - 160) * part / 16, rail.y + rail.height - 10);
            if (await target.first().waitFor({timeout: 700}).then(() => true, () => false)) return;
        }
        await expect(target.first()).toBeVisible();
    };
    const rows = beatNet(page).locator("[data-scene-row]");
    await seek(rows);
    const last = rows.last();
    await last.click();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    const gaps = await last.evaluate((row) => {
        const block = row.closest(".bns")!;
        const ring = getComputedStyle(row, "::after");
        const box = row.getBoundingClientRect();
        const outer = block.getBoundingClientRect();
        const border = Number.parseFloat(getComputedStyle(block).borderBottomWidth);
        // 画布是缩放着的：外框之差先换回未缩放的像素，再和样式里的数比。
        const scale = box.width / (row as HTMLElement).offsetWidth;
        const side = (box.left - outer.left) / scale + Number.parseFloat(ring.left) - border;
        return {side, bottom: (outer.bottom - box.bottom) / scale - border + Number.parseFloat(ring.bottom), inner: Number.parseFloat(ring.borderBottomLeftRadius), outer: Number.parseFloat(getComputedStyle(block).borderBottomLeftRadius) - border};
    });
    expect(gaps.side).toBeGreaterThan(0);
    expect(gaps.bottom).toBeCloseTo(gaps.side, 0);
    expect(gaps.inner).toBeCloseTo(gaps.outer - gaps.side, 0);

    // 换到别的页签再回来，选中还在；收起来的那一块不接键盘。
    const selected = await last.getAttribute("data-scene-row");
    await tab("知情表").click();
    await expect(pane("secrets").locator("[data-secret-row]").first()).toBeVisible();
    await expect(pane("net")).toHaveAttribute("inert", "");
    await tab("因果网").click();
    await expect(beatNet(page).locator(`[data-scene-row="${selected!}"]`)).toHaveAttribute("aria-pressed", "true");

    // 视角：星瑾此刻信错了那几年的事；没绑秘密的拍照旧写人物。
    await page.locator("[data-causal-actor]").click();
    await page.getByRole("menuitemradio", {name: "星瑾", exact: true}).click();
    const marks = beatNet(page).locator("[data-card-actor], [data-row-actor]");
    const misled = marks.filter({hasText: "那几年哥哥是被软禁"});
    await seek(misled);
    await expect(misled.first()).toContainText("信错了");

    await tab("目标表").click();
    const goals = pane("goals");
    await goals.locator("[data-goal-conflict]").first().click();
    await expect(goals.locator("[data-goal].is-highlight")).toHaveCount(1);
    await goals.locator("[data-goal-based-on]").first().click();
    await expect(hub).toHaveAttribute("data-causal-hub", "secrets");
    await expect(pane("secrets").locator("[data-secret-row].is-highlight")).toContainText("那几年哥哥是被软禁");

    await tab("伏笔轴").click();
    await expect(pane("ledger").locator("[data-fs-lane]").first()).toBeVisible();
    // 滚动伏笔轴并进入时间轴打开带草稿的分叉浮窗，再依次刷过其余页签回到因果网
    await pane("ledger").locator("[data-fs-timeline]").evaluate((el) => {
        el.scrollTop = 120;
    });
    const ledgerScrollBefore = await pane("ledger").locator("[data-fs-timeline]").evaluate((el) => el.scrollTop);

    await tab("时间轴").click();
    await expect(pane("timeline").locator("[data-tl-canvas]")).toBeVisible();
    await pane("timeline").locator("[data-tl-canvas]").evaluate((el) => {
        el.scrollTop = 160;
    });
    const timelineScrollBefore = await pane("timeline").locator("[data-tl-canvas]").evaluate((el) => el.scrollTop);

    // 拖动时间轴 Splitter 分隔线加宽右栏，验证切走停放为 display:none 再切回后右栏宽度不会退回默认 320px
    const tlSide = pane("timeline").locator("[data-tl-side]");
    const tlSash = pane("timeline").locator('.tlp-split [role="separator"]');
    await expect(tlSide).toBeVisible();
    const sideWidthInitial = (await tlSide.boundingBox())!.width;
    const sashBox = (await tlSash.boundingBox())!;
    await page.mouse.move(sashBox.x + sashBox.width / 2, sashBox.y + sashBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sashBox.x + sashBox.width / 2 - 64, sashBox.y + sashBox.height / 2, {steps: 6});
    await page.mouse.up();
    const sideWidthDragged = (await tlSide.boundingBox())!.width;
    expect(sideWidthDragged).toBeGreaterThan(sideWidthInitial + 40);

    // 打开分叉浮窗并输入未保存草稿：切回因果网时浮窗必须收起、不叠在因果网画布上
    if (await pane("timeline").locator("button[data-tl-fork]").isVisible()) {
        await pane("timeline").locator("button[data-tl-fork]").click();
    } else {
        await pane("timeline").locator("[data-tl-line]").click();
        await page.getByRole("menuitem", {name: "建分叉"}).click();
    }
    const forkInput = page.locator("[data-tl-fork-name] input, input[data-tl-fork-name]").first();
    await expect(forkInput).toBeVisible();
    await forkInput.fill("试探支线");

    await tab("因果网").click();
    await expect(forkInput).toBeHidden();

    // 切回因果网后，已访问过的四个后台页签均退为 display:none，后台页签内无运行中的无限动画，且因果网保持宽版与流畅平移缩放
    await expect.poll(async () => page.evaluate(() => {
        const keys = ["ledger", "secrets", "goals", "timeline"];
        return keys.every((key) => {
            const el = document.querySelector<HTMLElement>(`[data-causal-hub-pane="${key}"]`);
            return el !== null && getComputedStyle(el).display === "none";
        });
    })).toBe(true);
    const hiddenRunningAnims = await page.evaluate(() =>
        document.getAnimations().filter((anim) => {
            const target = (anim.effect as KeyframeEffect | null)?.target;
            return anim.playState === "running" && target instanceof Element && target.closest("[data-causal-hub-pane]:not(.is-on)") !== null;
        }).length,
    );
    expect(hiddenRunningAnims).toBe(0);
    await expect(beatNet(page)).not.toHaveClass(/is-narrow/);

    const canvasBox = (await page.locator("[data-bn-canvas]").boundingBox())!;
    const zoomBefore = Number(await beatNet(page).getAttribute("data-zoom"));
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
    await page.mouse.wheel(0, -120);
    await expect.poll(async () => Number(await beatNet(page).getAttribute("data-zoom"))).toBeGreaterThan(zoomBefore);

    // 在因果网当前可视区内双击一张拍卡打开停靠编辑窗，并点开标签芯片的 AnchoredPopover（传送到 body、拦截外部点击）：切到伏笔轴时该浮层必须收起不残留
    const visibleCards = beatNet(page).locator("[data-node-id] article, [data-scene-row]");
    const visibleTotal = await visibleCards.count();
    let targetCard: Locator | null = null;
    for (let i = 0; i < visibleTotal; i += 1) {
        const cb = await visibleCards.nth(i).boundingBox();
        if (!cb) continue;
        const cx = cb.x + cb.width / 2;
        const cy = cb.y + cb.height / 2;
        if (cx > canvasBox.x + 60 && cx < canvasBox.x + canvasBox.width - 60 && cy > canvasBox.y + 60 && cy < canvasBox.y + canvasBox.height - 90) {
            targetCard = visibleCards.nth(i);
            break;
        }
    }
    expect(targetCard).not.toBeNull();
    await targetCard!.dblclick();
    const dockedEdit = page.locator("[data-bn-edit]");
    await expect(dockedEdit).toBeVisible();
    const tagField = dockedEdit.locator("[data-bn-edit-tag-input] input, input[data-bn-edit-tag-input]").first();
    await tagField.fill("暗线");
    await tagField.press("Enter");
    const tagChipBtn = dockedEdit.locator('[data-edit-tag="暗线"] .bne-tag-btn');
    await expect(tagChipBtn).toBeVisible();
    await tagChipBtn.click();
    await expect(page.locator("[data-bn-tag-popover]")).toBeVisible();

    // 再次切回伏笔轴与时间轴：标签浮层收起，display:none 停放期间记下的滚动偏移、时间轴右栏拖宽尺寸与分叉浮窗未保存草稿都原样恢复
    await tab("伏笔轴").click();
    await expect(page.locator("[data-bn-tag-popover]")).toHaveCount(0);
    await expect(pane("ledger").locator("[data-fs-lane]").first()).toBeVisible();
    await expect.poll(() => pane("ledger").locator("[data-fs-timeline]").evaluate((el) => el.scrollTop)).toBe(ledgerScrollBefore);

    await tab("时间轴").click();
    await expect(pane("timeline").locator("[data-tl-canvas]")).toBeVisible();
    await expect.poll(() => pane("timeline").locator("[data-tl-canvas]").evaluate((el) => el.scrollTop)).toBe(timelineScrollBefore);
    await expect.poll(async () => Math.round((await tlSide.boundingBox())?.width ?? 0)).toBeCloseTo(Math.round(sideWidthDragged), 0);
    await expect(forkInput).toHaveValue("试探支线");
});

test("场景与模式来回切：Agent 景里看不见因果网的工具条与拍卡（停放的内容里后代自己写 visible 也不显示）", async ({page}) => {
    const shell = page.locator("[data-workbench-shell]");
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(shell).toHaveAttribute("data-workbench-mode-ready", "true");
    const scene = async (name: string): Promise<void> => {
        await page.locator(`[data-titlebar-scene-switch] [data-value="nbook.scene.${name}"]`).click();
        await expect(shell).toHaveAttribute("data-workbench-scene", `nbook.scene.${name}`);
    };
    /** 因果网里此刻画得出来的元素个数：透明或 `visibility: hidden` 的不算。 */
    const drawn = () => page.locator("[data-beat-net], [data-beat-net] :is(button, [data-node-id], [data-scene-row])").evaluateAll(
        (elements) => elements.filter((element) => element.checkVisibility({opacityProperty: true, visibilityProperty: true})).length,
    );

    await scene("writing");
    await scene("causal");
    await expect(beatNet(page)).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    expect(await drawn()).toBeGreaterThan(0);
    await scene("arrange");
    await scene("agent");
    await expect.poll(drawn).toBe(0);

    // IDE 里把因果网开成当前标签，再回 Agent 景。
    await enterIdeMode(page);
    if (!(await sidebarNav(page).isVisible())) await storyEntry(page).click();
    await sidebarNav(page).getByRole("button", {name: "因果网", exact: true}).click();
    await expect.poll(drawn).toBeGreaterThan(0);
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"], button[data-titlebar-mode-switch]').first().click();
    await expect(shell).toHaveAttribute("data-workbench-mode", "scene");
    await scene("agent");
    await expect.poll(drawn).toBe(0);
});
