/**
 * 技能、物品栏、关系三个模块分页与数值的上限、添加数值在真实 Chrome 与生产构建上的验收（docs/specs/canon/author-ui.md 输出 14、58，
 * canon/components.md 输出 24；w00039 t47）：星瑕样本带 `--modules` 一层（技能 3 项、物品栏 3 项、关系 3 项），每个用例用自己的一部
 * 作品，互不依赖；空作品里新建人物看模板带出的分页。世界服务、文件服务、存储与项目子进程都是真的；等页面上可观察的变化，不按时长等。
 *
 * 只按角色、文字与 `data-*` 约定定位（约定见 t47 plan.md 的“测试分工”），不读实现。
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
import {selectTab, tabNames} from "./support/entry-page";

// 作者界面在 1280 宽时编辑区不到 640 像素，条目页落到窄版。
test.use({viewport: {width: 1440, height: 900}});

/** 带 `--modules` 的星瑕样本：每个用例一部，因为加、改、去掉都会写进作品。 */
const BOOKS = ["skill", "bag", "rel", "cap", "add"] as const;
/** 空作品：模板“主要角色”与“基本”各一部（新建以后不方便在同一部里再建第二个，也不用靠条目树里的入口）。 */
const BLANKS = ["blank-main", "blank-basic"] as const;

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-modules");
    const stateRoot = join(tmp, "state");
    const projects: {id: string; name: string; path: string}[] = [];
    for (const name of BLANKS) {
        const dir = join(tmp, name);
        const id = randomUUID();
        await mkdir(join(dir, ".nbook"), {recursive: true});
        await writeFile(join(dir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
        projects.push({id, name, path: dir});
    }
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
const row = (page: Page, name: string): Locator => page.locator("[data-tree-id]").filter({hasText: new RegExp(`^${name}`, "u")}).first();
/** 在前台的条目页：从关系点过去以后，前一个条目的页可能还在 DOM 里，只认看得见的那一个。 */
const entryPage = (page: Page) => page.locator("[data-entry-page]:visible");
/** 列表分页的根（`data-module-list` 是模块的命名空间：skill、bag、rel）与它的行。 */
const listOf = (page: Page, namespace: "skill" | "bag" | "rel") => entryPage(page).locator(`[data-module-list="${namespace}"]`);
const elementsOf = (list: Locator) => list.locator("[data-element]");
const elementNamed = (list: Locator, name: string) => elementsOf(list).filter({hasText: name});
/** 数值分页的值卡。 */
const cardOf = (page: Page, field: string) => entryPage(page).locator(`[data-card="panel.${field}"]`);
const cards = (page: Page) => entryPage(page).locator("[data-card^='panel.']");

async function openEntry(page: Page, name: string): Promise<void> {
    if (!(await row(page, "人物").isVisible())) await tree(page).click();
    const folder = row(page, "人物");
    if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.locator("[data-tree-toggle]").click();
    await row(page, name).click();
    await expect(entryPage(page).locator("h1")).toHaveText(name);
}

/** 打开星瑕的条目页并切到一个分页。 */
async function openXingxia(page: Page, project: string, tabName: string): Promise<void> {
    await open(page, project);
    await openEntry(page, "星瑕");
    await selectTab(entryPage(page), tabName);
}

test("技能分页：三行各写名字、等级与消耗；“添加技能”打开元素对话框，填名字、说明、等级保存后多一行；新行的“…”里去掉并确认，这一行消失", async ({page}) => {
    await openXingxia(page, "skill", "技能");
    const list = listOf(page, "skill");
    await expect(elementsOf(list)).toHaveCount(3);
    // 一行写名字、等级、消耗（认知滤镜没有等级，只有消耗）。
    await expect(elementNamed(list, "回溯")).toContainText("蓝星第一");
    await expect(elementNamed(list, "回溯")).toContainText("魔力 1000");
    await expect(elementNamed(list, "时停")).toContainText("生疏");
    await expect(elementNamed(list, "时停")).toContainText("魔力 3000");
    await expect(elementNamed(list, "认知滤镜")).toContainText("常驻，不耗魔力");

    // 点名字改一项：元素对话框里名字是当前的名字；Escape 放弃，不改什么。
    await elementNamed(list, "回溯").locator("[data-edit-element]").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("textbox", {name: "名字"})).toHaveValue("回溯");
    await dialog.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(elementsOf(list)).toHaveCount(3);

    // 添加技能：名字、说明、等级。
    await list.locator("[data-list-add]").click();
    await expect(dialog.getByRole("textbox", {name: "名字"})).toBeFocused();
    await dialog.getByRole("textbox", {name: "名字"}).fill("瞬移");
    await dialog.getByRole("textbox", {name: "说明"}).fill("眨眼之间到几米外");
    await dialog.getByRole("textbox", {name: "等级"}).fill("入门");
    await dialog.getByRole("button", {name: "保存"}).click();
    await expect(dialog).toHaveCount(0);
    await expect(elementsOf(list)).toHaveCount(4);
    const added = elementNamed(list, "瞬移");
    await expect(added).toBeVisible();
    await expect(added).toContainText("眨眼之间到几米外");
    await expect(added).toContainText("入门");

    // 去掉：“…”里选“去掉”，确认以后这一行消失，别的三行还在。
    await added.locator("[data-more]").click();
    await page.getByRole("menuitem", {name: /^去掉/u}).click();
    // 去掉前的确认是确认框（alertdialog），不是上面元素的窗口。
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", {name: "去掉", exact: true}).click();
    await expect(confirm).toHaveCount(0);
    await expect(elementNamed(list, "瞬移")).toHaveCount(0);
    await expect(elementsOf(list)).toHaveCount(3);
    await expect(elementNamed(list, "回溯")).toBeVisible();
});

test("物品栏：数量 1 的魔杖不写数量，魔力结晶写“×3”；点“×3”在锚在它上面的浮层里改成 5、保存，这一行变成“×5”", async ({page}) => {
    await openXingxia(page, "bag", "物品栏");
    const list = listOf(page, "bag");
    await expect(elementsOf(list)).toHaveCount(3);
    const wand = elementNamed(list, "魔杖");
    const crystal = elementNamed(list, "魔力结晶");
    await expect(wand).toBeVisible();
    await expect(wand).not.toContainText("×");
    await expect(crystal.locator("[data-count]")).toHaveText("×3");
    await expect(elementNamed(list, "旧课本").locator("[data-count]")).toHaveText("×2");

    // 数量的就地改：浮层锚在“×3”上，与它不重叠、横向有交叠。
    // 注意：计划（“先探一件事”）写了另一种可能——元素子字段的就地改走不通时，改成点数量打开这一项的元素对话框、焦点落在数量上。
    // 走到那一步这一段要跟着改成对话框的写法；现在按就地浮层写。
    const count = crystal.locator("[data-count]");
    await count.click();
    const editor = page.locator("[data-field-editor^='bag.物品['][data-field-editor$='].数量']");
    await expect(editor).toBeVisible();
    const input = editor.locator("input").first();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("3");
    const [anchorBox, surfaceBox] = await Promise.all([count.boundingBox(), page.locator(".nb-ui-popover-surface").filter({has: editor}).boundingBox()]);
    expect(anchorBox).not.toBeNull();
    expect(surfaceBox).not.toBeNull();
    const [anchor, surface] = [anchorBox!, surfaceBox!];
    expect(surface.y >= anchor.y + anchor.height || surface.y + surface.height <= anchor.y).toBe(true);
    expect(surface.x < anchor.x + anchor.width && surface.x + surface.width > anchor.x).toBe(true);

    await input.fill("5");
    await editor.getByRole("button", {name: "保存"}).click();
    await expect(editor).toHaveCount(0);
    await expect(crystal.locator("[data-count]")).toHaveText("×5");
    await expect(elementsOf(list)).toHaveCount(3);
});

test("关系：一行一个对象，对象名是链接，点“星瑾”打开星瑾的条目页；“添加关系”里选对象条目“父母”、写关系，保存后多一行", async ({page}) => {
    await openXingxia(page, "rel", "关系");
    const list = listOf(page, "rel");
    await expect(elementsOf(list)).toHaveCount(3);
    await expect(elementNamed(list, "星瑾")).toContainText("妹妹");
    await expect(elementNamed(list, "魔法精灵（名字未定）")).toContainText("契约精灵");
    await expect(elementNamed(list, "魔法少女部（暂名）")).toContainText("前成员");

    // 对象名是链接：点“星瑾”打开星瑾的条目页（页头是她的名字）。
    const link = elementNamed(list, "星瑾").locator("[data-open-entry]");
    await expect(link).toHaveText(/星瑾/u);
    await link.click();
    await expect(entryPage(page).locator("h1")).toHaveText("星瑾");

    // 回到星瑕加一个关系：对话框里先选这一行指向的条目，再写关系。
    await openEntry(page, "星瑕");
    await selectTab(entryPage(page), "关系");
    await expect(elementsOf(list)).toHaveCount(3);
    await list.locator("[data-list-add]").click();
    const dialog = page.getByRole("dialog");
    // 关系的“起因”也是选条目的框，按名字取。
    const picker = dialog.getByRole("combobox", {name: "指向的条目"});
    await picker.fill("父母");
    await page.getByRole("option", {name: /^父母/u}).click();
    await dialog.getByRole("textbox", {name: "关系"}).fill("生身父母");
    await dialog.getByRole("button", {name: "保存"}).click();
    await expect(dialog).toHaveCount(0);
    await expect(elementsOf(list)).toHaveCount(4);
    await expect(elementNamed(list, "父母")).toContainText("生身父母");
    await expect(elementNamed(list, "父母").locator("[data-open-entry]")).toBeVisible();
});

test("数值的上限：魔力卡写“/ 上限”并有细条，魔力上限不单列成一张卡；选中魔力后流水头上切到“上限”，看的是魔力上限的流水", async ({page}) => {
    await openXingxia(page, "cap", "数值");
    await expect(cardOf(page, "魔力")).toBeVisible();
    await expect(cardOf(page, "魔力")).toContainText(/3[,，]?110/u);
    await expect(cardOf(page, "魔力").locator("[data-card-max]")).toContainText(/12[,，]?000/u);
    // 细条的宽度是 3110 / 12000（样本里魔力第 1 章改过，现值 3,110；`style` 里的比例）。
    const bar = cardOf(page, "魔力").locator("[data-card-bar]");
    await expect(bar).toBeVisible();
    await expect.poll(async () => Number.parseFloat(((await bar.getAttribute("style")) ?? "").match(/width:\s*([\d.]+)%/u)?.[1] ?? "NaN")).toBeCloseTo(25.92, 0);
    // 成对的合成一张卡：上限不单列；没有上限的存款没有“/ 上限”也没有细条。
    await expect(cardOf(page, "魔力上限")).toHaveCount(0);
    await expect(cardOf(page, "存款")).toBeVisible();
    await expect(cardOf(page, "存款").locator("[data-card-max]")).toHaveCount(0);
    await expect(cardOf(page, "存款").locator("[data-card-bar]")).toHaveCount(0);

    // 选中魔力：流水是魔力的；头上的切换切到“上限”，流水换成魔力上限的。
    await cardOf(page, "魔力").click();
    await expect(entryPage(page).getByRole("heading", {name: /^魔力的流水/u})).toBeVisible();
    const toggle = entryPage(page).locator("[data-ledger-switch]");
    await expect(toggle).toBeVisible();
    await toggle.getByRole("radio", {name: "上限", exact: true}).click();
    await expect(entryPage(page).getByRole("heading", {name: /^魔力上限的流水/u})).toBeVisible();
    await expect(toggle.getByRole("radio", {name: "上限", exact: true})).toBeChecked();
    // 流水里是上限的值（12,000）：本体的流水里没有它。
    await expect(entryPage(page).locator("[data-origin-row]").filter({hasText: /12[,，]?000/u}).first()).toBeVisible();
    await toggle.getByRole("radio", {name: "魔力", exact: true}).click();
    await expect(entryPage(page).getByRole("heading", {name: /^魔力的流水/u})).toBeVisible();

    // 没有上限的卡选中时没有这个切换。
    await cardOf(page, "存款").click();
    await expect(entryPage(page).getByRole("heading", {name: /^存款的流水/u})).toBeVisible();
    await expect(entryPage(page).locator("[data-ledger-switch]")).toHaveCount(0);
});

test("添加数值：菜单里有“体力”（含上限）、没有已经有的“魔力”，点“体力”加一张带上限的卡而不多一张“体力上限”；自己写“好感度”、单位“点”、新加上限，加一张带上限的卡；点预设“金钱”只把名字与单位填进自己写的一栏", async ({page}) => {
    await openXingxia(page, "add", "数值");
    // count() 不等待：先等有卡出现，再取起点张数。
    await expect(cardOf(page, "魔力")).toBeVisible();
    const before = await cards(page).count();
    expect(before).toBeGreaterThan(0);

    // 预设：体力旁写“含上限”；已经有的魔力不再列；被当作上限的“体力上限”不单列。
    await entryPage(page).locator("[data-add-number]").click();
    await expect(page.locator("[data-preset='体力']")).toBeVisible();
    await expect(page.locator("[data-preset='体力']")).toContainText("含上限");
    await expect(page.locator("[data-preset='魔力']")).toHaveCount(0);
    await expect(page.locator("[data-preset='体力上限']")).toHaveCount(0);
    await expect(page.locator("[data-preset='金钱']")).toBeVisible();

    // 点“体力”：一次加两项，界面上只多一张带上限的“体力”卡。
    await page.locator("[data-preset='体力']").click();
    await expect(cardOf(page, "体力")).toBeVisible();
    await expect(cardOf(page, "体力").locator("[data-card-max]")).toBeVisible();
    await expect(cardOf(page, "体力上限")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(before + 1);
    await expect(page.locator("[data-notice-bar]")).toContainText("体力");

    // 自己写一项：名字、单位、上限选“新加上限”。
    await entryPage(page).locator("[data-add-number]").click();
    await expect(page.locator("[data-preset='体力']")).toHaveCount(0);
    const own = page.locator("[data-own-number]");
    await own.locator("input[data-own-name], [data-own-name] input").first().fill("好感度");
    await own.locator("input[data-own-unit], [data-own-unit] input").first().fill("点");
    await own.locator("[data-own-max]").click();
    await page.getByRole("option", {name: "新加上限"}).click();
    await own.getByRole("button", {name: /添加/u}).click();
    await expect(cardOf(page, "好感度")).toBeVisible();
    await expect(cardOf(page, "好感度").locator("[data-card-max]")).toBeVisible();
    await expect(cardOf(page, "好感度上限")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(before + 2);

    // 预设“金钱”不直接加：名字与单位填进自己写的一栏，卡数不变。
    await entryPage(page).locator("[data-add-number]").click();
    await page.locator("[data-preset='金钱']").click();
    await expect(own.locator("input[data-own-name], [data-own-name] input").first()).toHaveValue("金钱");
    await expect(own.locator("input[data-own-unit], [data-own-unit] input").first()).toHaveValue("元");
    await expect(cardOf(page, "金钱")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(before + 2);
});

/** 在空作品里新建一个人物，勾上的模板是 `template`（空作品的新建对话框里默认是“基本”）。 */
async function createPerson(page: Page, project: string, name: string, template: "基本" | "主要角色"): Promise<void> {
    await open(page, project);
    const empty = page.locator("[data-entries-empty]");
    // 设定视图没显示时点活动栏把它打开（已显示时再点会收起侧栏）。
    if (!(await empty.isVisible())) await tree(page).click();
    await expect(empty).toBeVisible();
    await empty.getByRole("button", {name: "新建人物"}).click();
    const dialog = page.getByRole("dialog");
    const preset = dialog.getByRole("group", {name: "模板"}).getByRole("button", {name: template});
    if (template === "基本") {
        // 默认勾的就是“基本”的两个模块：模板按钮已经是按下的，不用再点。
        await expect(preset).toHaveAttribute("aria-pressed", "true");
    } else {
        await expect(preset).toBeEnabled();
        await preset.click();
        await expect(preset).toHaveAttribute("aria-pressed", "true");
    }
    await page.locator("[data-new-entry] input").first().fill(name);
    await dialog.getByRole("button", {name: "新建", exact: true}).click();
    await expect(entryPage(page).locator("h1")).toHaveText(name);
}

test("新建人物选模板“主要角色”有技能、物品栏、关系三个分页，技能空着时写“还没有技能”，数值空着时画得出来、加得上第一张；选“基本”模板新建的人物没有技能与物品栏，关系分页空着也在", async ({page}) => {
    await createPerson(page, "blank-main", "星瑾", "主要角色");
    await expect.poll(() => tabNames(entryPage(page))).toEqual(expect.arrayContaining(["人物", "形象", "数值", "技能", "物品栏", "关系"]));
    await selectTab(entryPage(page), "技能");
    const skills = listOf(page, "skill");
    await expect(skills.locator("[data-list-empty]")).toHaveText("还没有技能");
    await expect(elementsOf(skills)).toHaveCount(0);
    await expect(skills.locator("[data-list-add]")).toBeVisible();

    // 数值一个都没有时也画得出来，加上第一张卡、刷新以后还在。
    await selectTab(entryPage(page), "数值");
    await expect(entryPage(page).getByText("插件的界面出错了")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(0);
    await entryPage(page).locator("[data-add-number]").click();
    await page.locator("[data-preset='体力']").click();
    await expect(cardOf(page, "体力")).toBeVisible();
    await expect(cards(page)).toHaveCount(1);

    await createPerson(page, "blank-basic", "路人", "基本");
    await expect.poll(() => tabNames(entryPage(page))).toEqual(expect.arrayContaining(["人物", "形象"]));
    const basic = await tabNames(entryPage(page));
    for (const name of ["技能", "物品栏"]) expect(basic).not.toContain(name);
    // 关系是人物的核心分页：没启用这个模块时按固定位置露出空态（plot/author-ui.md 输出 17）。
    await selectTab(entryPage(page), "关系");
    await expect(entryPage(page).locator("[data-list-empty]:visible")).toHaveText("还没有记下关系");
});
