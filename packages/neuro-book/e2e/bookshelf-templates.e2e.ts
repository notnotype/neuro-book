/**
 * 空书架与模板建书台在真实 Chrome 中的验收（docs/specs/workbench/bookshelf.md 验收 14 到 17；工作台启动场景见
 * docs/specs/ui/workbench-shell.md 验收 49）：生产构建的后端与前端，真实的作品目录、模板声明与世界初始化。登记表一开始是空的，
 * 所以先看空书架，再依次建作品；用例按文件顺序共用同一份状态：先看空书架与建书台，再一键装入《星瑕》（要在书架还是空的时做），最后按题材模板建书（此时书架上已有作品）。新作品建在场地 HOME 下的缺省作品目录里。
 */

import {mkdir, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

let tmp = "";
let home = "";
let server: ProductServer;

test.describe.configure({mode: "serial"});
// 作者界面按 1440 宽排：默认的 1280 会让建书台以外的部分落到窄版。
test.use({viewport: {width: 1440, height: 900}});

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "bookshelf-templates");
    home = join(tmp, "home");
    const stateRoot = join(tmp, "state");
    await mkdir(join(home, "Documents"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: []}));
    server = await startProductServer(stateRoot, {env: {HOME: home, XDG_CONFIG_HOME: join(home, ".config")}});
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const root = (page: Page) => page.locator("[data-workbench-root]");
const studio = (page: Page) => page.locator("[data-template-studio]");
/** 建书台的外框：面板本身（`role=dialog`），不是里面的内容。 */
const frame = (page: Page) => page.locator("[role='dialog']").filter({has: page.locator("[data-template-studio]")});
const library = () => join(home, "Documents", "NeuroBook");

async function openShelf(page: Page): Promise<void> {
    await page.goto(new URL("/", server.url).href);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    await expect(root(page)).toHaveAttribute("data-workbench-home", "nbook.projects.bookshelf");
    await expect(page.locator("[data-bookshelf-page]")).toBeVisible();
}

async function box(locator: Locator): Promise<{x: number; y: number; width: number; height: number}> {
    const found = await locator.boundingBox();
    if (found === null) throw new Error("元素没有排版");
    return found;
}

test("空书架：三张卡严格等宽等高、同一行；窗口窄时单列、没有横向滚动（验收 14）", async ({page}) => {
    await openShelf(page);
    const cards = page.locator("[data-shelf-empty] .shelf-ghost");
    await expect(cards).toHaveCount(3);
    await expect(page.locator("[data-shelf-sample]")).toBeVisible();
    const wide = await Promise.all((await cards.all()).map((card) => box(card)));
    for (const entry of wide) {
        expect(Math.abs(entry.width - wide[0]!.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(entry.height - wide[0]!.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(entry.y - wide[0]!.y)).toBeLessThanOrEqual(1);
    }
    // 卡内的文字不被裁：每张卡的内容高度不超过卡高。
    for (const card of await cards.all()) expect(await card.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);

    for (const size of [{width: 600, height: 900}, {width: 390, height: 844}]) {
        await page.setViewportSize(size);
        const narrow = await Promise.all((await cards.all()).map((card) => box(card)));
        for (const entry of narrow) {
            expect(Math.abs(entry.x - narrow[0]!.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(entry.width - narrow[0]!.width)).toBeLessThanOrEqual(1);
        }
        expect(narrow[1]!.y).toBeGreaterThan(narrow[0]!.y + narrow[0]!.height - 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
    await page.setViewportSize({width: 1440, height: 900});
});

test("模板建书台：三步里外框宽高不变；按分类筛选；书封随书名与色板实时更新（验收 15）", async ({page}) => {
    await openShelf(page);
    await page.locator("[data-shelf-empty] [data-shelf-create]").click();
    await expect(studio(page)).toBeVisible();
    // 内置五个模板都在，默认选第一个（空白手稿）。
    await expect(page.locator("[data-studio-template]")).toHaveCount(5);
    await expect(page.locator("[data-studio-template='nbook.projects.blank'] input")).toBeChecked();

    const first = await box(frame(page));
    expect(first.width).toBeCloseTo(1040, 0);
    expect(first.height).toBeCloseTo(640, 0);

    // 筛“示例样书”：只剩示例书且被选中，页脚出现一键装入。
    await studio(page).getByRole("radio", {name: "示例样书"}).click();
    await expect(page.locator("[data-studio-template]")).toHaveCount(1);
    await expect(page.locator("[data-studio-template='nbook.projects.sample-xingxia'] input")).toBeChecked();
    await expect(page.locator("[data-studio-install]")).toBeVisible();
    await expect(page.locator("[data-studio-assets]")).toContainText("三章正文");
    await studio(page).getByRole("radio", {name: "题材模板"}).click();
    await expect(page.locator("[data-studio-template]")).toHaveCount(4);
    await expect(page.locator("[data-studio-install]")).toHaveCount(0);

    await page.locator("[data-studio-template='nbook.projects.xianxia']").click();
    await expect(page.locator("[data-studio-cover]")).toContainText("东方仙侠");
    const step1 = await box(frame(page));
    await page.locator("[data-studio-next]").click();
    await expect(page.locator("[data-studio-pane='compose']")).toBeVisible();
    const step2 = await box(frame(page));
    const title = page.locator("input[data-project-title], [data-project-title] input");
    await expect(title).toBeFocused();
    await title.fill("青冥问剑录");
    await expect(page.locator("[data-studio-cover]")).toContainText("青冥问剑录");
    // 换一档作品色：书封的底色随之变。
    const cover = page.locator("[data-studio-cover] [data-book-cover]");
    const before = await cover.evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.locator("[data-project-color] [data-color-swatch='#b8423a']").click();
    await expect.poll(() => cover.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(before);
    await page.locator("[data-studio-next]").click();
    await expect(page.locator("[data-studio-pane='start']")).toBeVisible();
    const step3 = await box(frame(page));

    for (const step of [step1, step2, step3]) {
        expect(step.width).toBe(first.width);
        expect(step.height).toBe(first.height);
        expect(step.x).toBe(first.x);
        expect(step.y).toBe(first.y);
    }

    // 窄屏：同样三步不变，且没有横向溢出。
    await page.setViewportSize({width: 390, height: 844});
    const narrowStep3 = await box(frame(page));
    await page.locator("[data-studio-back]").click();
    await expect(page.locator("[data-studio-pane='compose']")).toBeVisible();
    const narrowStep2 = await box(frame(page));
    expect(narrowStep2).toEqual(narrowStep3);
    expect(narrowStep2.width).toBeLessThanOrEqual(390);
    expect(await frame(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.setViewportSize({width: 1440, height: 900});

    // 改过输入：取消先问放弃。
    await page.locator("[data-project-cancel]").click();
    await page.getByRole("alertdialog").getByRole("button", {name: "放弃", exact: true}).click();
    await expect(studio(page)).toHaveCount(0);
});

test("一键装入《星瑕》：空书架的样书卡零表单建出并进入；再装一次时打开已有的那一部（验收 16）", async ({page}) => {
    await openShelf(page);
    await expect(page.locator("[data-shelf-empty]")).toBeVisible();

    await page.locator("[data-shelf-sample]").click();
    // 先等地址换成作品的：书架页上也有同名的根属性，只数它会在建好之前就过。
    await page.waitForURL(/[?&]project=/u);
    await expect(page.locator("[data-workbench-project]")).toHaveCount(1);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    expect(new URL(page.url()).searchParams.has("scene")).toBe(false);
    const identity = JSON.parse(await readFile(join(library(), "星瑕", ".nbook", "project.json"), "utf8")) as {title?: string; color?: string};
    expect(identity).toMatchObject({title: "星瑕", color: "#1d4ed8"});
    expect((await readdir(join(library(), "星瑕"))).filter((name) => name !== ".nbook").length).toBeGreaterThan(0);

    // 回书架：有作品了，顶部“新建作品”呼出建书台；样书已装过，再装一次就是打开它。
    await openShelf(page);
    await expect(page.locator("[data-book-card]", {hasText: "星瑕"})).toHaveCount(1);
    await page.locator("[data-shelf-create]").first().click();
    await studio(page).getByRole("radio", {name: "示例样书"}).click();
    await page.locator("[data-studio-install]").click();
    await page.waitForURL(/[?&]project=/u);
    await expect(page.locator("[data-workbench-project]")).toHaveCount(1);
    await openShelf(page);
    await expect(page.locator("[data-book-card]")).toHaveCount(1);
    expect((await readdir(library())).filter((name) => name.startsWith("星瑕"))).toEqual(["星瑕"]);
});

test("按题材模板建书：作品里有模板的世界底稿与主题色，进入后落在所选的“先逛设定”场景（工作台启动场景参数），地址栏不留 scene（验收 17）", async ({page}) => {
    await openShelf(page);
    await page.locator("[data-shelf-create]").first().click();
    await page.locator("[data-studio-template='nbook.projects.xianxia']").click();
    await page.locator("[data-studio-next]").click();
    // 先用已被《星瑕》占着的书名走到第三步：创建时服务端拒绝，建书台退回第二步，书名标红并得到焦点，原因在页脚。
    const title = page.locator("input[data-project-title], [data-project-title] input");
    await title.fill("星瑕");
    await page.locator("[data-studio-next]").click();
    await page.locator("[data-project-confirm]").click();
    await expect(page.locator("[data-studio-pane='compose']")).toBeVisible();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await expect(title).toBeFocused();
    await expect(page.locator("[data-dialog-status]")).toContainText("同名目录已存在");
    await title.fill("青冥问剑录");
    await expect(title).not.toHaveAttribute("aria-invalid", "true");
    await page.locator("input[data-project-description], [data-project-description] input").fill("太虚历三百载，剑冢初鸣。");
    await page.locator("[data-studio-next]").click();
    // 仙侠模板声明的起始场景是设定景：缺省选中“先逛设定”。
    await expect(page.locator("[data-studio-start-mode='world'] input")).toBeChecked();
    await page.locator("[data-project-confirm]").click();

    // 先等地址换成作品的：书架页上也有同名的根属性，只数它会在建好之前就过。
    await page.waitForURL(/[?&]project=/u);
    await expect(page.locator("[data-workbench-project]")).toHaveCount(1);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.canon");
    // 第一次打开的欢迎页让给设定景的首页：看到的是图鉴墙，不是欢迎页。
    await expect(page.locator("[data-canon-gallery]")).toBeVisible();
    await expect(page.locator("[data-welcome-page]")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("project")).not.toBeNull();
    expect(new URL(page.url()).searchParams.has("scene")).toBe(false);

    const dir = join(library(), "青冥问剑录");
    const identity = JSON.parse(await readFile(join(dir, ".nbook", "project.json"), "utf8")) as {title?: string; description?: string; color?: string};
    expect(identity).toMatchObject({title: "青冥问剑录", description: "太虚历三百载，剑冢初鸣。", color: "#2f6f6a"});
    const settings = JSON.parse(await readFile(join(dir, ".nbook", "settings.json"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(settings)).toEqual(["nbook.canon/calendar"]);
    expect(await readdir(join(dir, ".nbook", "world", "log"))).not.toEqual([]);

    // 刷新：场景记录在项目里，仍是设定景。
    await page.reload();
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.canon");
});
