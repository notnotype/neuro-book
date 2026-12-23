/**
 * 组织、地点、物品、物种的资料卡，组织的成员与四个反查块在真实 Chrome 与生产构建上的验收
 * （docs/specs/canon/author-ui.md 输出 59、60，canon/tags.md 输出 9；w00039 t49）：星瑕样本带 `--modules` 一层
 * （魔法少女部、星家、魔偶、精灵等），每个用例用自己的一部作品，互不依赖；空作品里新建组织看模板带出的分页。
 * 世界服务、文件服务、存储与项目子进程都是真的；等页面上可观察的变化，不按时长等。
 *
 * 只按角色、文字与 `data-*` 约定定位，不读实现。块的定位器都以块的根开头：组织页的关系与成员都有 `data-open-entry`，
 * 直接按它找会撞名。
 */

import {execFile} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {selectTab} from "./support/entry-page";

// 作者界面在 1280 宽时编辑区不到 640 像素，条目页落到窄版。
test.use({viewport: {width: 1440, height: 900}});

/** 带 `--modules` 的星瑕样本：每个用例一部，因为改存放地会写进作品。 */
const BOOKS = ["org", "place", "relink", "terr", "species"] as const;
const BLANK = "blank";

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-world-kinds");
    const stateRoot = join(tmp, "state");
    const projects: {id: string; name: string; path: string}[] = [];
    const blank = join(tmp, BLANK);
    const blankId = randomUUID();
    await mkdir(join(blank, ".nbook"), {recursive: true});
    await writeFile(join(blank, ".nbook/project.json"), JSON.stringify({schema: 1, id: blankId}));
    projects.push({id: blankId, name: BLANK, path: blank});
    // 逐部生成，不并行：样本经产品的世界宿主发布，并行生成不增加覆盖，只增加负载。
    for (const name of BOOKS) {
        const dir = join(tmp, name);
        const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--modules", dir], {cwd: PACKAGE_ROOT});
        const {projectId} = JSON.parse(stdout) as {projectId: string};
        projects.push({id: projectId, name, path: dir});
    }
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 每个用例收集页面错误与控制台的错误，结束时断言没有。 */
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

async function open(page: Page, project: string): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

const tree = (page: Page) => page.locator("[data-tool-view=\"nbook.canon.entries\"]");
/** 设定目录里的行：章节目录也是一棵树，停着不显示时它的行还在 DOM 里。 */
const entryRows = (page: Page) => page.locator("[data-content=\"view:nbook.canon.entries\"] [data-tree-id]");
const row = (page: Page, name: string): Locator => entryRows(page).filter({hasText: new RegExp(`^${name}`, "u")}).first();
/** 在前台的条目页：从链接点过去以后，前一个条目的页可能还在 DOM 里，只认看得见的那一个。 */
const entryPage = (page: Page) => page.locator("[data-entry-page]:visible");
const tab = (page: Page, name: string) => entryPage(page).getByRole("tab", {name: new RegExp(`^${name}`, "u")});
/** 资料卡的根（`data-facts-card` 是命名空间：org、place、item、species）。 */
const cardOf = (page: Page, namespace: "org" | "place" | "item" | "species") => entryPage(page).locator(`[data-facts-card="${namespace}"]`);
/** 反查块的外层与它里面带状态的根。 */
const referrersOf = (page: Page, label: "Territory" | "PeopleHere" | "ItemsHere" | "HeldItems") => entryPage(page).locator(`[data-referrers="${label}"]`);
const readyOf = (block: Locator) => block.locator("[data-referrers-state=\"ready\"]");

/** 条目树里把还收着的分组都展开，直到要找的那一行出现。树的第一批行读到之前没有行，先等它们出现。 */
async function openEntry(page: Page, name: string): Promise<void> {
    const rows = entryRows(page);
    // 设定视图没显示时点活动栏把它打开（已显示时再点会收起侧栏）；先给它读第一批行的时间。
    if (!(await rows.first().isVisible())) {
        await tree(page).click();
    }
    await expect(rows.first()).toBeVisible();
    const target = row(page, name);
    for (let round = 0; round < 6 && !(await target.isVisible()); round++) {
        const closed = entryRows(page).and(page.locator("[aria-expanded=\"false\"]"));
        const count = await closed.count();
        if (count === 0) break;
        for (let i = count - 1; i >= 0; i--) await closed.nth(i).locator("[data-tree-toggle]").first().click();
    }
    await target.click();
    await expect(entryPage(page).locator("h1")).toHaveText(name);
}

async function openOn(page: Page, project: string, name: string, tabName: string): Promise<void> {
    await open(page, project);
    await openEntry(page, name);
    await selectTab(tab(page, tabName));
}

test("组织页：短资料是性质、首领、据点、存续，性质写“秘密结社”；没有徽记时有“添加图片”，点了在原地出选图、Escape 关上；简介一节、成员（星瑕、前成员（已隐退），点名字打开星瑕）、地盘空着写“还没有”", async ({page}) => {
    await openOn(page, "org", "魔法少女部（暂名）", "组织");
    const card = cardOf(page, "org");
    await expect(card).toBeVisible();
    await expect(card.locator("[data-fact]")).toHaveCount(4);
    expect(await card.locator("[data-fact]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-fact")))).toEqual(["性质", "首领", "据点", "存续"]);
    await expect(card.locator("[data-edit=\"org.性质\"]")).toHaveText("秘密结社");
    await expect(card.locator("[data-edit=\"org.存续\"]")).toHaveText("活跃");
    await expect(card.locator("[data-character-card]")).toHaveCount(0);

    // 没有徽记：短资料后面是“添加图片”，不占大格；点了在原地出选图。
    await expect(card.locator("[data-own-image=\"image\"]")).toHaveCount(0);
    const add = card.locator("[data-add-image]");
    await expect(add).toBeVisible();
    await expect(add).toContainText("添加图片");
    await add.click();
    const editor = page.locator("[data-field-editor^=\"org.\"]");
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(add).toBeVisible();

    // 下面成段的“简介”。
    await expect(entryPage(page).getByText("简介", {exact: true}).first()).toBeVisible();
    await expect(entryPage(page).getByText("对策委员会下的外包部门，替官方处理超凡事件")).toBeVisible();

    // 成员：一行，星瑕与职位。
    const members = entryPage(page).locator("[data-module-list=\"org\"]");
    await expect(members.locator("[data-element]")).toHaveCount(1);
    const member = members.locator("[data-element]").first();
    await expect(member).toContainText("星瑕");
    await expect(member).toContainText("前成员（已隐退）");
    await expect(members.locator("[data-edit-element]")).toBeVisible();
    await expect(members.locator("[data-list-add]")).toContainText("添加成员");

    // 地盘：没有地点归属它，写“还没有”。
    const territory = referrersOf(page, "Territory");
    await expect(readyOf(territory)).toBeVisible();
    await expect(territory.locator("[data-referrer]")).toHaveCount(0);
    await expect(territory.locator("[data-referrers-empty]")).toHaveText("还没有");

    // 点成员的名字：打开星瑕的条目页。
    await member.locator("[data-open-entry]").click();
    await expect(entryPage(page).locator("h1")).toHaveText("星瑕");
});

test("星家：短资料是性质、归属，归属写“星瑕”（名字，不是 id）；“在这里的人”列出星瑕、星瑾，点星瑾打开她的条目页；“放在这里的东西”空着写“还没有”", async ({page}) => {
    await openOn(page, "place", "星家", "地点");
    const card = cardOf(page, "place");
    await expect(card).toBeVisible();
    expect(await card.locator("[data-fact]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-fact")))).toEqual(["性质", "归属"]);
    await expect(card.locator("[data-edit=\"place.性质\"]")).toHaveText("建筑");
    await expect(card.locator("[data-edit=\"place.归属\"]")).toHaveText("星瑕");

    const people = referrersOf(page, "PeopleHere");
    await expect(readyOf(people)).toBeVisible();
    await expect(people.locator("[data-referrer]")).toHaveCount(2);
    await expect(people.locator("[data-referrer] [data-open-entry]")).toHaveText(["星瑕", "星瑾"]);

    // 样本里没有物品的存放地是星家（魔偶初值时留在软禁处）。
    const items = referrersOf(page, "ItemsHere");
    await expect(readyOf(items)).toBeVisible();
    await expect(items.locator("[data-referrers-empty]")).toHaveText("还没有");

    await people.locator("[data-referrer] [data-open-entry]").filter({hasText: "星瑾"}).click();
    await expect(entryPage(page).locator("h1")).toHaveText("星瑾");
});

test("反查跟着变：把魔偶的“存放地”改成星家，星家的“放在这里的东西”里出现魔偶、点了打开它；再清掉，又没有了", async ({page}) => {
    await openOn(page, "relink", "星家", "地点");
    const items = referrersOf(page, "ItemsHere");
    await expect(readyOf(items)).toBeVisible();
    await expect(items.locator("[data-referrers-empty]")).toHaveText("还没有");

    // 在魔偶的物品分页把存放地选成星家：引用的编辑器里按名字找。
    await openEntry(page, "魔偶");
    await selectTab(tab(page, "物品"));
    const card = cardOf(page, "item");
    const where = card.locator("[data-edit=\"item.存放地\"]");
    await expect(where).toHaveText("填写");
    await where.click();
    const editor = page.locator("[data-field-editor=\"item.存放地\"]");
    await expect(editor).toBeVisible();
    await editor.getByRole("combobox").fill("星家");
    await page.getByRole("option", {name: /^星家/u}).click();
    await editor.getByRole("button", {name: "保存"}).click();
    await expect(editor).toHaveCount(0);
    await expect(where).toHaveText("星家");

    await openEntry(page, "星家");
    await selectTab(tab(page, "地点"));
    await expect(referrersOf(page, "ItemsHere").locator("[data-referrer] [data-open-entry]")).toHaveText("魔偶");
    // 人没有跟着变。
    await expect(referrersOf(page, "PeopleHere").locator("[data-referrer]")).toHaveCount(2);
    await referrersOf(page, "ItemsHere").locator("[data-referrer] [data-open-entry]").click();
    await expect(entryPage(page).locator("h1")).toHaveText("魔偶");

    // 再清掉：回到星家，魔偶不在了（上面已确认它在）。
    await selectTab(tab(page, "物品"));
    await cardOf(page, "item").locator("[data-edit=\"item.存放地\"]").click();
    await expect(editor).toBeVisible();
    await editor.getByRole("button", {name: /清空|清除|不指定/u}).first().click();
    await editor.getByRole("button", {name: "保存"}).click();
    await expect(editor).toHaveCount(0);
    await expect(cardOf(page, "item").locator("[data-edit=\"item.存放地\"]")).toHaveText("填写");

    await openEntry(page, "星家");
    await selectTab(tab(page, "地点"));
    await expect(referrersOf(page, "ItemsHere").locator("[data-referrers-empty]")).toHaveText("还没有");
    await expect(referrersOf(page, "ItemsHere").locator("[data-referrer]")).toHaveCount(0);
});

test("蓝星的“归属”写“联邦”；联邦的“地盘”里有蓝星", async ({page}) => {
    await openOn(page, "terr", "蓝星", "地点");
    await expect(cardOf(page, "place").locator("[data-edit=\"place.归属\"]")).toHaveText("联邦");

    await openEntry(page, "联邦");
    await selectTab(tab(page, "组织"));
    const territory = referrersOf(page, "Territory");
    await expect(readyOf(territory)).toBeVisible();
    await expect(territory.locator("[data-referrer] [data-open-entry]")).toHaveText(["蓝星"]);
});

test("新建组织：种类“组织”的模板有“一般”“主要势力”“领地势力”，“主要势力”勾上“知道什么”，默认勾的是“组织”；新建以后有“组织”分页，资料卡的值都是“填写”，成员写“还没有成员”", async ({page}) => {
    await open(page, BLANK);
    const empty = page.locator("[data-entries-empty]");
    if (!(await empty.isVisible())) await tree(page).click();
    await expect(empty).toBeVisible();
    await empty.getByRole("button", {name: "新建人物"}).click();
    const dialog = page.getByRole("dialog");
    // 先是人物的默认；改选种类“组织”后勾选整组换成组织的默认（还没有“知道什么”）。
    await expect(dialog.getByRole("option", {name: "人物", exact: true})).toHaveAttribute("aria-selected", "true");
    await dialog.getByRole("button", {name: "组织", exact: true}).click();
    await expect(dialog.getByRole("option", {name: "组织", exact: true})).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("option", {name: "人物", exact: true})).toHaveAttribute("aria-selected", "false");
    await expect(dialog.getByRole("option", {name: "知道什么", exact: true})).toHaveAttribute("aria-selected", "false");
    const templates = dialog.getByRole("group", {name: "模板"});
    for (const name of ["一般", "主要势力", "领地势力"]) await expect(templates.getByRole("button", {name, exact: true})).toBeVisible();
    // 点模板只勾上里面还没勾的模块（不取消别的）：“主要势力”带上剧情插件追加的“知道什么”。
    await templates.getByRole("button", {name: "主要势力", exact: true}).click();
    await expect(templates.getByRole("button", {name: "主要势力", exact: true})).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByRole("option", {name: "知道什么", exact: true})).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("option", {name: "组织", exact: true})).toHaveAttribute("aria-selected", "true");

    await page.locator("[data-new-entry] input").first().fill("新势力");
    await dialog.getByRole("button", {name: "新建", exact: true}).click();
    await expect(entryPage(page).locator("h1")).toHaveText("新势力");
    await selectTab(tab(page, "组织"));
    const card = cardOf(page, "org");
    await expect(card).toBeVisible();
    const values = card.locator("[data-fact] [data-edit]");
    expect(await values.count()).toBeGreaterThan(0);
    await expect(values).toHaveText(Array.from({length: await values.count()}, () => "填写"));
    const members = entryPage(page).locator("[data-module-list=\"org\"]");
    await expect(members.locator("[data-list-empty]")).toHaveText("还没有成员");
    await expect(members.locator("[data-element]")).toHaveCount(0);
});

test("物种页：类别写“智慧种族”，“习性与能力”一节写着那句话；星瑕的“境界”分页（通用字段表）写着“退役的蓝星第一”", async ({page}) => {
    await openOn(page, "species", "精灵（物种）", "物种");
    await expect(cardOf(page, "species").locator("[data-edit=\"species.类别\"]")).toHaveText("智慧种族");
    await expect(entryPage(page).getByText("习性与能力", {exact: true}).first()).toBeVisible();
    await expect(entryPage(page).locator("[data-edit=\"species.习性与能力\"]")).toHaveText("和魔法少女订契约，借给她们魔力");

    await openEntry(page, "星瑕");
    await selectTab(tab(page, "境界"));
    // 页头的仪带上也有这一句（输出 6），这里只看分页里的。
    await expect(entryPage(page).getByRole("tabpanel").getByText("退役的蓝星第一")).toBeVisible();
});
