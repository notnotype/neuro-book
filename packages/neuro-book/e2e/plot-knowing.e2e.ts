/**
 * 从空作品起把“谁知道什么”与“待定与约束”走通（docs/specs/plot/author-ui.md 输出 7 到 15、causal-net.md 演员视角）：两个人物都不是主要角色，
 * 作品里一条知情都没有；没有章的与有两章的作品各走一遍。真实 Chrome 与生产构建，写入都经界面，刷新以后再看一遍。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

// 后一条接着前一条写进去的内容。
test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});
/** 整页重新打开几次，机器忙时每次画出来都要十几秒。 */
const OPENING = {timeout: 60_000};
test.beforeEach(() => {
    test.setTimeout(240_000);
});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-knowing");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    const storyDir = join(tmp, "Story");
    const storyId = randomUUID();
    await mkdir(join(storyDir, ".nbook"), {recursive: true});
    await writeFile(join(storyDir, ".nbook/project.json"), JSON.stringify({schema: 1, id: storyId}));
    await mkdir(join(storyDir, "manuscripts.binder"), {recursive: true});
    await writeFile(join(storyDir, "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="入学"/><chapter id="2" title="雨夜"/></binder>');
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}, {id: storyId, name: "story", path: storyDir}]}));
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

const scene = (page: Page, id: string) => page.locator(`[data-titlebar-scene-switch] [data-value="nbook.scene.${id}"]`);
const pane = (page: Page, name: string) => page.locator(`[data-causal-hub-pane="${name}"]`);
const secretRow = (page: Page, name: string) => pane(page, "secrets").locator("[data-secret-row]", {hasText: name});

async function openCausal(page: Page, tab: string, project = "book"): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", OPENING);
    await scene(page, "causal").click();
    await page.locator("[data-causal-hub-tabs]").getByRole("tab", {name: tab, exact: true}).click();
}

/** 设定景里新建一个“基本”人物。 */
async function createPerson(page: Page, name: string): Promise<void> {
    await page.getByRole("button", {name: "新建条目", exact: true}).or(page.locator("[data-entries-empty]").getByRole("button", {name: "新建人物"})).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", {name: "人物", exact: true}).click();
    await page.locator("[data-new-entry] input").first().fill(name);
    await dialog.getByRole("button", {name: "新建", exact: true}).click();
    await expect(page.locator("[data-entry-page]:visible h1")).toHaveText(name);
}

async function choose(page: Page, select: Locator, option: string): Promise<void> {
    await select.click();
    await page.getByRole("option", {name: option, exact: true}).click();
    await expect(page.getByRole("listbox")).toHaveCount(0);
}

test("没有主要角色、一条知情也没有：选要看的人列出两个人，因果网的视角能用；记误信、改成知道、清除，刷新后都在", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", OPENING);
    await scene(page, "canon").click();
    await createPerson(page, "沈栖");
    await createPerson(page, "林砚");

    await openCausal(page, "知情表");
    await pane(page, "secrets").locator("[data-secrets-create]").click();
    await page.locator("[data-secrets-create-name]").locator("input").or(page.locator("input[data-secrets-create-name]")).first().fill("灯塔的钥匙");
    await page.locator("[data-secrets-create-submit]").click();
    await expect(secretRow(page, "灯塔的钥匙")).toBeVisible();

    const picker = pane(page, "secrets").locator("[data-people-picker]");
    await expect(picker).toContainText("2 / 2");
    await picker.click();
    await expect(page.getByRole("checkbox", {name: "沈栖"})).toBeChecked();
    await expect(page.getByRole("checkbox", {name: "林砚"})).toBeChecked();
    await page.keyboard.press("Escape");

    const headers = await pane(page, "secrets").locator("thead th").allInnerTexts();
    const cell = secretRow(page, "灯塔的钥匙").locator("th, td").nth(headers.findIndex((header) => header.trim() === "沈栖")).getByRole("button");
    const degree = page.locator("[data-knowing-degree]");
    const save = page.locator("[data-knowing-save]");
    await cell.click();
    await choose(page, degree, "信错了");
    await page.locator("input[data-knowing-belief], [data-knowing-belief] input").first().fill("钥匙早就沉进海里");
    await save.click();
    await expect(cell).toContainText("信错了");
    await expect(cell).toContainText("钥匙早就沉进海里");
    // 记了一条以后，人物的列不换位置。
    expect(await pane(page, "secrets").locator("thead th").allInnerTexts()).toEqual(headers);

    await openCausal(page, "知情表");
    await expect(cell).toContainText("钥匙早就沉进海里");
    // 改成知道以后，原来信错的那一句不能留着。
    await cell.click();
    await expect(save).toBeEnabled();
    await choose(page, degree, "知道");
    await save.click();
    await expect(cell).not.toContainText("钥匙早就沉进海里");
    await expect(cell).toContainText("知道");

    // 视角选了一个人以后写着他的名字。
    await page.locator("[data-causal-hub-tabs]").getByRole("tab", {name: "因果网", exact: true}).click();
    const actor = page.locator("[data-causal-actor]");
    await expect(actor).toBeEnabled();
    await actor.click();
    await page.getByRole("menuitemradio", {name: "沈栖", exact: true}).click();
    await expect(actor).toContainText("沈栖");

    await page.locator("[data-causal-hub-tabs]").getByRole("tab", {name: "知情表", exact: true}).click();
    await cell.click();
    await page.locator("[data-knowing-clear]").click();
    await expect(cell).toHaveText("不知道");
    await openCausal(page, "知情表");
    await expect(cell).toHaveText("不知道");
});

test("秘密的“更多”里改名、删除：取消不删，确认后刷新也没有了", async ({page}) => {
    await openCausal(page, "知情表");
    const more = pane(page, "secrets").locator("[data-secret-more]");
    await more.click();
    await page.getByRole("menuitem", {name: "编辑秘密"}).click();
    const name = page.locator("[data-secrets-create-name] input, input[data-secrets-create-name]").first();
    await expect(name).toHaveValue("灯塔的钥匙");
    await name.fill("灯塔的第二把钥匙");
    await page.locator("[data-secrets-create-submit]").click();
    await expect(secretRow(page, "灯塔的第二把钥匙")).toBeVisible();

    const confirm = page.getByRole("alertdialog");
    await more.click();
    await page.getByRole("menuitem", {name: "删除秘密"}).click();
    await confirm.getByRole("button", {name: "取消"}).click();
    await expect(confirm).toHaveCount(0);
    await expect(secretRow(page, "灯塔的第二把钥匙")).toBeVisible();
    await more.click();
    await page.getByRole("menuitem", {name: "删除秘密"}).click();
    await confirm.getByRole("button", {name: "删除秘密"}).click();
    await expect(pane(page, "secrets")).toContainText("还没有秘密");
    await openCausal(page, "知情表");
    await expect(pane(page, "secrets")).toContainText("还没有秘密");
});

test("拍板：确认框看得见、点得到，勾上才能提交；定下以后刷新仍是已定", async ({page}) => {
    await openCausal(page, "知情表");
    await page.locator("[data-causal-hub-tabs]").getByRole("tab", {name: /^待定与约束/u}).click();
    const list = page.locator('[data-plot-page="decisions"]');
    await list.locator("[data-decisions-create]").click();
    await page.locator("[data-decisions-create-text] input, input[data-decisions-create-text]").first().fill("灯塔要不要塌");
    await page.locator("[data-decisions-create-submit]").click();
    await list.locator("[data-decision-decide]").click();
    await page.locator("[data-decision-conclusion] input, input[data-decision-conclusion]").first().fill("第三卷塌");

    const submit = page.locator("[data-decision-submit]");
    await expect(submit).toBeDisabled();
    const box = page.locator("[data-decision-confirm-checkbox]").getByRole("checkbox");
    const size = await page.locator("[data-decision-confirm-checkbox]").evaluate((label) => {
        const visible = [...label.querySelectorAll<HTMLElement>("*")].map((node) => ({node, rect: node.getBoundingClientRect()})).filter(({node, rect}) => rect.width >= 12 && rect.width === rect.height && Number.parseFloat(getComputedStyle(node).borderTopWidth) > 0);
        return {boxes: visible.length, height: label.getBoundingClientRect().height};
    });
    expect(size.boxes).toBeGreaterThan(0);
    expect(size.height).toBeGreaterThanOrEqual(24);
    await page.locator("[data-decision-confirm-checkbox]").click();
    await expect(box).toBeChecked();
    await submit.click();
    const decided = list.locator('[data-decisions-filter] button[data-filter-value="decided"]');
    await decided.click();
    await expect(list.locator("[data-decision-conclusion-text]")).toHaveText("第三卷塌");
    await openCausal(page, "知情表");
    await page.locator("[data-causal-hub-tabs]").getByRole("tab", {name: /^待定与约束/u}).click();
    await decided.click();
    await expect(list.locator("[data-decision-conclusion-text]")).toHaveText("第三卷塌");
});

test("有两章的作品：在缺省的第 2 章末尾头一次记知情，最初与第 1 章仍不知道；改、清除，刷新后都在", async ({page}) => {
    await page.goto(new URL("/?project=story", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", OPENING);
    await scene(page, "canon").click();
    await createPerson(page, "沈栖");
    await openCausal(page, "知情表", "story");
    const secrets = pane(page, "secrets");
    await secrets.locator("[data-secrets-create]").click();
    await page.locator("[data-secrets-create-name] input, input[data-secrets-create-name]").first().fill("灯塔的钥匙");
    await page.locator("[data-secrets-create-submit]").click();

    const cell = secrets.locator("[data-secret-cell]");
    const viewPoint = secrets.locator("[data-view-point]");
    const save = page.locator("[data-knowing-save]");
    const popover = page.locator("[data-knowing-popover]");
    const degree = page.locator("[data-knowing-degree]");
    /** 选好一处菜单就自己关上；换没换成看按钮上写的位置。 */
    const lookAt = async (position: string, label: string): Promise<void> => {
        await viewPoint.click();
        await page.locator(`[data-position-value="${position}"]`).click();
        await expect(page.locator("[data-view-point-menu]")).toHaveCount(0);
        await expect(viewPoint).toContainText(label);
    };

    await expect(viewPoint).toContainText("第 2 章");
    await expect(cell).toHaveText("不知道");
    await cell.click();
    await expect(page.locator("[data-knowing-scope]")).toContainText("在当前位置记变化");
    await expect(page.locator("[data-knowing-clear]")).toHaveCount(0);
    await save.click();
    await expect(popover).toHaveCount(0);
    await expect(cell).toContainText(/知道\s*第 2 章/u);

    await openCausal(page, "知情表", "story");
    await lookAt("1:end", "第 1 章末尾");
    await expect(cell).toHaveText("不知道");
    await lookAt("initial", "最初");
    await expect(cell).toHaveText("不知道");
    await lookAt("2:end", "第 2 章末尾");
    await expect(cell).toContainText(/知道\s*第 2 章/u);

    await cell.click();
    await expect(save).toBeEnabled();
    await choose(page, degree, "怀疑");
    await save.click();
    await expect(popover).toHaveCount(0);
    await openCausal(page, "知情表", "story");
    await lookAt("2:end", "第 2 章末尾");
    await expect(cell).toContainText("怀疑");

    await cell.click();
    await page.locator("[data-knowing-clear]").click();
    await expect(popover).toHaveCount(0);
    await expect(cell).toHaveText("不知道");
    await openCausal(page, "知情表", "story");
    await lookAt("2:end", "第 2 章末尾");
    await expect(cell).toHaveText("不知道");
});
