/**
 * 书籍信息窗口在真实 Chrome 中的验收（docs/specs/workbench/bookshelf.md 的“书籍信息窗口”，ui/workbench-shell.md 输出 28、46）：
 * 生产构建的后端与前端，项目 `book` 先登记好，写进去的东西从磁盘上的文件核对。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

let tmp = "";
let projectDir = "";
let server: ProductServer;
const id = randomUUID();

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "book-info");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

// 每个用例从同一本书开始，单独重跑一例也成立。
test.beforeEach(async () => {
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id, title: "雾港", description: "灯塔熄灭的那一夜。"}));
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.use({viewport: {width: 1440, height: 900}});

const titlebar = (page: Page) => page.locator("[data-workbench-titlebar]");
const bookButton = (page: Page) => titlebar(page).locator("button.titlebar-book:not([inert] *)");
const info = (page: Page) => page.locator("[data-book-info]");
/** 问话条一直在页面里，收起时没有 `data-on`、整条不可交互。 */
const guard = (page: Page) => page.locator("[data-book-info-guard][data-on]");
const identity = async (): Promise<unknown> => JSON.parse(await readFile(join(projectDir, ".nbook/project.json"), "utf8"));

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(bookButton(page)).toContainText("雾港");
}

test("点书名直接打开窗口、不出菜单；书名与简介离开输入框就写进作品，标题栏跟着变；Esc 关掉后焦点回到书名", async ({page}) => {
    await open(page);
    await bookButton(page).click();
    await expect(info(page)).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);

    const title = page.locator("[data-book-info-title]");
    await expect(title).toHaveValue("雾港");
    await title.fill("雾港夜航");
    await title.press("Enter");
    await expect(bookButton(page)).toContainText("雾港夜航");
    // 简介没离开输入框就按 Esc：先存上再关。
    await page.locator("[data-book-info-description]").fill("一封不会来的信。");
    await page.keyboard.press("Escape");
    await expect(info(page)).toHaveCount(0);
    await expect(bookButton(page)).toBeFocused();
    await expect.poll(identity).toMatchObject({title: "雾港夜航", description: "一封不会来的信。"});

    await page.reload();
    await expect(bookButton(page)).toContainText("雾港夜航");
});

test("换了历法模板没保存：点遮罩、按 Esc 都停下来问；继续编辑时选择还在，放弃后关上、作品设置没有变", async ({page}) => {
    await open(page);
    await bookButton(page).click();
    await info(page).locator('[data-book-info-page="nbook.canon.book-time"]').click();
    await page.locator("[data-book-time-calendar]").click();
    const star = page.locator('[data-book-time-template="star"]');
    await star.click();
    await expect(star).toHaveAttribute("aria-checked", "true");

    await page.keyboard.press("Escape");
    await expect(guard(page)).toBeVisible();
    await page.locator("[data-book-info-guard-stay]").click();
    await expect(guard(page)).toHaveCount(0);
    await expect(star).toHaveAttribute("aria-checked", "true");

    await page.mouse.click(20, 880);
    await expect(guard(page)).toBeVisible();
    // 问话就在这扇窗里，没有再叠一层。
    await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1);
    await page.locator("[data-book-info-guard-discard]").click();
    await expect(info(page)).toHaveCount(0);

    await bookButton(page).click();
    await info(page).locator('[data-book-info-page="nbook.canon.book-time"]').click();
    await expect(page.locator("[data-book-time-calendar]")).toContainText("公历");
});

test("有活页夹、没立过契约的书：写出卷数；现在立契约，写一句话存下，目录与预览跟着变，刷新后仍在", async ({page}) => {
    const binder = join(projectDir, "manuscripts.binder");
    await mkdir(binder, {recursive: true});
    await writeFile(join(binder, "binder.xml"), '<binder nextId="4"><group title="第一卷"><chapter id="1"/><chapter id="2"/></group><group title="第二卷"><chapter id="3"/></group></binder>');
    for (const name of ["00001-起雾.md", "00002-熄灯.md", "00003-潮声.md"]) await writeFile(join(binder, name), "潮声。\n");
    await open(page);
    await bookButton(page).click();
    await expect(page.locator("[data-book-info-meta]")).toContainText("2 卷，3 章");

    const entry = info(page).locator('[data-book-info-page="nbook.book-opening.pact"]');
    await expect(entry).toContainText("未立");
    await page.locator("[data-pact-preview] [data-pact-start]").click();
    const words = page.locator("[data-pact-page] [data-pact-text]");
    await expect(words).toHaveValue("灯塔熄灭的那一夜。");
    await words.fill("守灯人替所有人记着那一夜。");
    await page.locator("[data-pact-save]").click();
    await expect(page.locator('[data-pact-edit="premise"]')).toContainText("守灯人替所有人记着那一夜。");
    await expect(entry).toContainText("已立");

    await page.reload();
    await bookButton(page).click();
    await info(page).locator('[data-book-info-page="info"]').click();
    await expect(page.locator("[data-pact-preview]")).toContainText("守灯人替所有人记着那一夜。");
});

test("六个场景与 IDE 里点书名都打开同一扇窗；☰ 里有四组菜单与软件设置", async ({page}) => {
    await open(page);
    const scenes = titlebar(page).locator("[data-titlebar-scene-switch] [data-value]");
    const ids = await scenes.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-value") ?? ""));
    expect(ids).toHaveLength(6);
    const openAndClose = async (where: string): Promise<void> => {
        await bookButton(page).click();
        await expect(info(page), where).toBeVisible();
        await page.locator("[data-book-info-close]").click();
        await expect(info(page), where).toHaveCount(0);
    };
    for (const scene of ids) {
        await titlebar(page).locator(`[data-titlebar-scene-switch] [data-value="${scene}"]`).click();
        await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", scene);
        await openAndClose(scene);
    }

    await titlebar(page).locator("button[data-titlebar-menu-entry]").click();
    const menu = page.locator('[role="menu"][data-state="open"]');
    for (const name of ["文件", "编辑", "视图", "帮助", "软件设置"]) await expect(menu.getByRole("menuitem", {name})).toBeVisible();
    await page.keyboard.press("Escape");

    await enterIdeMode(page);
    await openAndClose("IDE");
});
