/**
 * 资源管理器四个视图在浏览器测试里的定位与操作（docs/specs/workbench/files-explorer.md）。
 *
 * 四个视图同在侧栏容器“项目”里，各画各的树，所以树、选中行、标题动作都要先限定到视图：`[data-tree]`、
 * `[data-title-action]` 这类全页选择器会同时命中几个视图。行按地址找（一个地址只在一个视图里）。
 * Agent 设定与参考资料缺省收起，找它们里面的行之前先 `expandSection`。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

export const EXPLORER_VIEWS = {
    files: {id: "nbook.explorer", title: "文件"},
    sessions: {id: "nbook.explorer.sessions", title: "会话"},
    agent: {id: "nbook.explorer.agent", title: "Agent 设定"},
    reference: {id: "nbook.explorer.reference", title: "参考资料"},
} as const;

export type ExplorerView = keyof typeof EXPLORER_VIEWS;

/** 分节的标题按钮：能收起时带 `aria-expanded`，点它开合。 */
export const sectionTitle = (page: Page, view: ExplorerView): Locator => page.locator(`[data-panel-head] [data-panel-tab="view:${EXPLORER_VIEWS[view].id}"]`);
/** 分节的头（标题与标题动作）。 */
export const viewHead = (page: Page, view: ExplorerView): Locator => page.locator(`[data-panel-head]:has([data-panel-tab="view:${EXPLORER_VIEWS[view].id}"])`);
export const viewRoot = (page: Page, view: ExplorerView): Locator => page.locator(`[data-explorer-view="${view}"]`);
export const viewTree = (page: Page, view: ExplorerView): Locator => viewRoot(page, view).getByRole("tree");
export const explorerRow = (page: Page, address: string): Locator => page.locator(`[data-explorer-row="${address}"]`);
export const selectedIn = (page: Page, view: ExplorerView): Locator => viewRoot(page, view).locator("[data-explorer-row][aria-selected=\"true\"]");
export const collapseAllButton = (page: Page, view: ExplorerView): Locator => viewHead(page, view).getByRole("button", {name: "全部收起"});

/** 视图里的根，自上而下（虚拟列表的行是绝对定位，DOM 顺序不算，按位置排）。 */
export function rootsOf(page: Page, view: ExplorerView): Promise<(string | null)[]> {
    return viewRoot(page, view).locator("[data-explorer-row][data-explorer-group]").evaluateAll((rows) => rows
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((row) => row.getAttribute("data-explorer-row")));
}

async function setSection(page: Page, view: ExplorerView, expanded: boolean): Promise<void> {
    const title = sectionTitle(page, view);
    // 先等标题画出来并带开合状态：没画出来时读到的是空，会点错方向。
    await expect(title).toHaveAttribute("aria-expanded", /^(true|false)$/u);
    if (await title.getAttribute("aria-expanded") !== String(expanded)) await title.click();
    await expect(title).toHaveAttribute("aria-expanded", String(expanded));
}

export async function expandSection(page: Page, view: ExplorerView): Promise<void> {
    await setSection(page, view, true);
    await expect(viewTree(page, view)).toBeVisible();
}

export async function collapseSection(page: Page, view: ExplorerView): Promise<void> {
    await setSection(page, view, false);
}

/** 点开一行：已经展开的不再点（跟随当前对话会替用户展开）。 */
export async function expandRow(page: Page, address: string): Promise<void> {
    const row = explorerRow(page, address);
    await expect(row).toBeVisible();
    if (await row.getAttribute("aria-expanded") !== "true") await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
}

const WIDE_SIDEBAR = 400;

/** 文件视图所在分节的叶：内容项上写着它所在的叶。 */
export async function filesLeaf(page: Page): Promise<Locator> {
    const id = await page.locator(`[data-content="view:${EXPLORER_VIEWS.files.id}"]`).getAttribute("data-content-leaf");
    if (id === null) throw new Error("文件视图不在任何面板里");
    return page.locator(`[data-leaf="${id}"]`);
}

/** 标题动作放不下的收进“⋯”（ui/workbench-layout.md 输出 20）：测动作本身时把侧栏拉到文件视图的五个都放得下。 */
export async function widenSidebar(page: Page): Promise<void> {
    await expect(viewTree(page, "files")).toBeVisible();
    const sidebar = await (await filesLeaf(page)).boundingBox();
    if (sidebar === null || sidebar.width >= WIDE_SIDEBAR) return;
    const edge = {x: sidebar.x + sidebar.width, y: sidebar.y + 100};
    await page.mouse.move(edge.x, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x + WIDE_SIDEBAR - sidebar.width, edge.y, {steps: 3});
    await page.mouse.up();
    await expect(viewHead(page, "files").locator("[data-title-action]")).toHaveCount(5);
}

/**
 * 把会话、Agent 设定、参考资料三个视图移进底部面板的一个新容器、再藏起底部面板：容器“项目”里只剩文件视图和别的插件
 * 放进去的视图。给测“同一容器里挨着的两节”的工作台用例用。它会写布局记录，量缺省布局的用例不用它。
 */
export async function parkExplorerExtras(page: Page): Promise<void> {
    const move = async (view: ExplorerView, target: string): Promise<void> => {
        await sectionTitle(page, view).click({button: "right"});
        await page.getByRole("menu").getByRole("menuitem", {name: target, exact: true}).click();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(page.locator("[data-workbench-surface] [data-moving]")).toHaveCount(0);
    };
    const panel = page.locator("[data-titlebar-layout=\"panel\"]");
    await move("agent", "新容器（底部面板）");
    await expect(panel).toHaveAttribute("aria-pressed", "true");
    // 新容器的标题是它第一个视图的标题。
    await move("reference", EXPLORER_VIEWS.agent.title);
    await move("sessions", EXPLORER_VIEWS.agent.title);
    await panel.click();
    await expect(panel).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-workbench-surface] [data-moving]")).toHaveCount(0);
}
