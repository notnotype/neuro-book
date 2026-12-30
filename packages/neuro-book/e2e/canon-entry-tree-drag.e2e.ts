/**
 * 设定树的拖动（docs/specs/canon/author-ui.md 输出 61）在真实 Chrome 与生产构建上的验收：放成分组的第一项、放进一个条目、移到另一个
 * 分组、按指针的横向位置选层、落在自己的下层没有落点、Escape 取消。`scripts/canon-sample.ts` 生成星瑕样本，世界服务与存储都是真的；
 * 用例共用一部作品、按顺序跑，前面的移动后面看得到。等页面上可观察的变化，不按时长等。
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
// 作者界面要宽版（侧栏、编辑区都开着时 1280 会落到窄版）；高度放得下展开的“人物”一组。
// “设定”和上面的“剧情”分侧栏的高度：再矮一些，要拖的行就在树的视口外面。
test.use({viewport: {width: 1440, height: 1600}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-entry-tree-drag");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), projectDir], {cwd: PACKAGE_ROOT});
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

const tree = (page: Page): Locator => page.getByRole("tree", {name: "条目树"});
/** 名字正好是 `name` 的那一行（“星瑕”不认“星瑕做过魔法少女”）。 */
const row = (page: Page, name: string): Locator => tree(page).locator("[data-tree-id]").filter({has: page.getByText(name, {exact: true})});
/** 拖动的播报：资源管理器与设定树各挂一个在 body 上，正在拖的那棵树的那个才有字。 */
const live = (page: Page): Locator => page.locator("[data-tree-drop-live]").filter({hasText: /\S/u});
/** 树上从上到下的行（分组行也算）：名字与层（`aria-level`）。行是绝对定位的，页面里的先后不一定是看到的先后，按行顶排。 */
const lines = async (page: Page): Promise<Array<{name: string; level: number}>> => tree(page).evaluate((root) => [...root.querySelectorAll<HTMLElement>("[data-tree-id]")]
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map((element) => ({name: (element.querySelector(".entry-tree-row__name")?.textContent ?? "").trim(), level: Number(element.getAttribute("aria-level"))})));
const names = async (page: Page): Promise<string[]> => (await lines(page)).map((line) => line.name);

/** 打开作品、打开“设定”，把根下的分组都展开。 */
async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    if (!(await tree(page).isVisible())) await page.locator("[data-tool-entry=\"nbook.story\"]").click();
    await expect(row(page, "人物")).toBeVisible();
    const closed = tree(page).locator("[data-tree-id^=\"folder:\"][aria-expanded=\"false\"]");
    while ((await closed.count()) > 0) await closed.first().locator("[data-tree-toggle]").click();
    await expect(tree(page)).not.toHaveAttribute("data-motion");
}

/** 展开一个条目，等它下面那一层读到（“读取中”那一行没了）。 */
async function expand(page: Page, name: string): Promise<void> {
    if ((await row(page, name).getAttribute("aria-expanded")) !== "true") await row(page, name).locator("[data-tree-toggle]").click();
    await expect(row(page, name)).toHaveAttribute("aria-expanded", "true");
    await expect(tree(page).locator("[data-tree-id^=\"loading:\"]")).toHaveCount(0);
    // 新出现的行还在滑入：等动画走完，按行顶排的先后才是最后的样子。
    await expect(tree(page)).not.toHaveAttribute("data-motion");
}

/**
 * 在 `from` 那一行按下并越过拖动门槛，停在 `to` 那一行的 `offset`（相对行高）处，不松手。给了 `depth` 时指针横向在第 `depth` 层
 * 展开箭头中线右边一点（共用树的几何：第 d 层的中线离行左边 16 + 12d 像素），否则在行中间。
 */
async function dragOver(page: Page, from: string, to: string, offset: number, depth?: number): Promise<void> {
    // 刚展开、刚放下以后行还在滑：等动画走完再量位置。
    await expect(tree(page)).not.toHaveAttribute("data-motion");
    const start = (await row(page, from).boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, {steps: 2});
    const box = (await row(page, to).boundingBox())!;
    await page.mouse.move(depth === undefined ? box.x + box.width / 2 : box.x + 18 + 12 * depth, box.y + box.height * offset, {steps: 6});
}

test("展开的分组与第一项之间：插入线，拖影写“放在 星瑕 前面”；放下以后它是这一组的第一项，给保存后的提示", async ({page}) => {
    await open(page);
    expect((await names(page)).slice(0, 2)).toEqual(["人物", "星瑕"]);
    await dragOver(page, "刻薄的亲戚", "人物", 0.9);
    await expect(live(page)).toHaveText("放在 星瑕 前面");
    await expect(tree(page).locator("[data-tree-drop=\"place\"] [data-tree-drop-line]")).toBeVisible();
    await expect(page.locator("[data-tree-drag-ghost]")).toContainText("刻薄的亲戚");
    await page.mouse.up();
    await expect.poll(async () => (await names(page)).slice(0, 3)).toEqual(["人物", "刻薄的亲戚", "星瑕"]);
    await expect(page.getByText("移动“刻薄的亲戚”")).toBeVisible();
});

test("落在条目行的中段：浅底画那一行，拖影写“移到 星瑾 下面”；放下以后成为它的子条目", async ({page}) => {
    await open(page);
    await dragOver(page, "魔法精灵（名字未定）", "星瑾", 0.5);
    await expect(live(page)).toHaveText("移到 星瑾 下面");
    await expect(tree(page).locator("[data-tree-drop=\"into\"] [data-tree-drop-band][data-header]")).toBeVisible();
    await page.mouse.up();
    await expect(row(page, "魔法精灵（名字未定）")).toHaveCount(0);
    await expand(page, "星瑾");
    await expect(row(page, "魔法精灵（名字未定）")).toHaveAttribute("aria-level", "3");
});

test("落在另一个分组行的中段：拖影写“移到分组 人物”；放下以后它在人物一组里、不在组织一组里", async ({page}) => {
    await open(page);
    await expect(row(page, "联邦")).toBeVisible();
    await dragOver(page, "联邦", "人物", 0.5);
    await expect(live(page)).toHaveText("移到分组 人物");
    await expect(tree(page).locator("[data-tree-drop=\"folder\"] [data-tree-drop-band]")).toBeVisible();
    await page.mouse.up();
    await expect.poll(async () => {
        const all = await names(page);
        return all.indexOf("联邦") > all.indexOf("人物") && all.indexOf("联邦") < all.indexOf("组织");
    }).toBe(true);
    await expect(row(page, "联邦")).toHaveAttribute("aria-level", "2");
});

test("子树末尾按指针的横向位置选层：靠右是放在最后一个子条目后面，靠左是放在它的上级后面；Escape 取消，拖影飞回、树不变", async ({page}) => {
    await open(page);
    await expand(page, "星瑾");
    const before = await names(page);
    // 星瑾最后一个子条目（第 3 层）：前面的用例放进来过一个，不按样本里的个数写死。
    const all = await lines(page);
    const at = before.indexOf("星瑾");
    let end = at + 1;
    while (all[end + 1]?.level === 3) end += 1;
    const last = all[end]!.name;
    expect(all[end]!.level).toBe(3);
    // 拖的不能是紧跟在星瑾一组后面的“父母”：放在星瑾后面对它是原地，没有落点。
    await dragOver(page, "刻薄的亲戚", last, 0.9, 1);
    await expect(live(page)).toHaveText("放在 星瑾 后面");
    const box = (await row(page, last).boundingBox())!;
    await page.mouse.move(box.x + 18 + 12 * 2, box.y + box.height * 0.9, {steps: 3});
    await expect(live(page)).toHaveText(`放在 ${last} 后面`);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-tree-drag-ghost]")).toHaveCount(0);
    await page.mouse.up();
    expect(await names(page)).toEqual(before);
});

test("落在自己的下层没有落点：不画反馈、拖影不写动作；放下什么也不变", async ({page}) => {
    await open(page);
    await expand(page, "星瑕");
    const before = await names(page);
    const child = before[before.indexOf("星瑕") + 1]!;
    // 先停在一个能放的地方，确认反馈画得出来，再挪到自己的下层：这样“没有反馈”不是因为还没开始拖。
    await dragOver(page, "星瑕", "星瑾", 0.5);
    await expect(live(page)).toHaveText("移到 星瑾 下面");
    const box = (await row(page, child).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 4});
    await expect(tree(page).locator("[data-tree-drop-band], [data-tree-drop-line]")).toHaveCount(0);
    await expect(live(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator("[data-tree-drag-ghost]")).toHaveCount(0);
    expect(await names(page)).toEqual(before);
});
