/**
 * 第三方插件的安装与启停在真实 Chrome 与生产构建上的验收（docs/specs/runtime/plugin-install.md 输出 1–4、9 与场景 1、3、13，
 * docs/specs/runtime/plugin-manifest.md 输出 11）：从设置窗口的插件页安装 `plugin-sdk/examples/external/declarative`，重启后它的配置项
 * 出现在设置窗口、能写进本作品层（项目子进程登记了它的声明）；禁用、重启后消失；卸载、重启后登记表与安装目录清空。
 * “重启”是有序停止服务端再在同一个状态根上起一个新进程。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {parse as parseJsonc} from "jsonc-parser";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

const SOURCE = join(PACKAGE_ROOT, "plugin-sdk", "examples", "external", "declarative");
const SETTING = "example.hello/greeting";

let tmp = "";
let stateRoot = "";
let projectDir = "";
let server: ProductServer | null = null;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plugins");
    stateRoot = join(tmp, "state");
    projectDir = join(tmp, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
});

test.afterAll(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 先让页面离开：页面开着时停服务端，配置层断开会记一条 `settings.layer.unavailable` 警告，那是重启本身的结果。 */
async function restart(page: Page): Promise<void> {
    await page.goto("about:blank");
    if (server !== null) expect(await server.stop()).toBe(0);
    server = await startProductServer(stateRoot);
}

function watchConsole(page: Page, problems: string[]): void {
    page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
}

/** 打开绑定作品的工作台并打开设置窗口，切到某个分区。 */
async function openSettings(page: Page, section: string): Promise<void> {
    await page.goto(new URL("/?project=book", server!.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-window-state", "ready");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await page.locator(`[data-settings-nav="${section}"]`).click();
}

/**
 * 两栏版插件页（t03 计划第 8 节“两栏版插件页的 data-* 与可观察状态”）：左栏是条目，开关、卸载、待生效、问题这些在选中后的右栏详情里。
 * 一个插件在左栏只出现一行：需处理的在“需处理”组，其余第三方在“其余第三方”组（`data-plugin-group="third-party"`）。
 * 不关心在哪一组时不传 `group`。
 */
type Group = "attention" | "third-party" | "builtin";
const railItem = (page: Page, id: string, group?: Group) => page.locator(`[data-plugins-rail] [data-plugin-row="${id}"]${group === undefined ? "" : `[data-plugin-group="${group}"]`}`);
const detailOf = (page: Page, id: string) => page.locator(`[data-plugin-detail="${id}"]`);
/** 点左栏条目选中它，交回右栏详情。 */
async function openPlugin(page: Page, id: string, group?: Group): Promise<Locator> {
    await railItem(page, id, group).click();
    await expect(railItem(page, id, group)).toHaveAttribute("aria-current", "true");
    const detail = detailOf(page, id);
    await expect(detail).toBeVisible();
    return detail;
}
/** 打开安装对话框、填来源、提交；对话框随之关闭，之后出现的是确认框（或错误留在对话框里，这里的等待就会失败）。 */
async function submitInstallSource(page: Page, source: string): Promise<void> {
    await page.locator("[data-plugins-install-open]").click();
    const installDialog = page.locator("[data-plugin-install-dialog]");
    await installDialog.locator("[data-plugin-path] input, input[data-plugin-path]").first().fill(source);
    await installDialog.locator("[data-plugin-install]").click();
    await expect(installDialog).toHaveCount(0);
}
/** 卸载：详情的更多菜单里点卸载，再在确认框里确认。 */
async function uninstallFromDetail(detail: Locator, page: Page): Promise<void> {
    await detail.locator("[data-plugin-more]").click();
    await page.locator("[data-plugin-uninstall]").click();
    await page.locator("[data-plugin-uninstall-dialog] [data-alert-confirm]").click();
}
const settingRow = (page: Page) => page.locator(`[data-settings-row="${SETTING}"]`);
/**
 * “其它”分区里没有示例插件的配置项。没有别的配置项时整个分区是停用的（Agent 的工具绑定已经归到 Profile 分区），那时示例插件的配置项
 * 自然不在里面；还有别的项时先等任意一行画出来，免得分区还没画出来就数到 0。
 */
async function expectNotInOther(page: Page): Promise<void> {
    const other = page.locator("[data-settings-nav='other']");
    if (await other.isDisabled()) return;
    await other.click();
    await expect(page.locator("[data-settings-row]").first()).toBeVisible();
    await expect(settingRow(page)).toHaveCount(0);
}
const readJson = async (path: string): Promise<unknown> => parseJsonc(await readFile(path, "utf8")) as unknown;
const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

test("安装 → 重启后配置项出现、能写进本作品层 → 禁用 → 重启后消失 → 卸载 → 重启后清空", async ({page}) => {
    // 一条用例里重启三次服务端：负载下约 50 秒，缺省的 60 秒太紧（与 plugin-marketplace.e2e.ts 带重启的用例一样放宽）。
    test.setTimeout(150_000);
    const problems: string[] = [];
    watchConsole(page, problems);
    await restart(page);

    // 插件页：内置插件标“内置”、没有操作；安装要先确认完全信任；装好后列为“重启后安装”，提示重启。
    await openSettings(page, "nbook.plugins.installed");
    const builtin = await openPlugin(page, "nbook.settings", "builtin");
    await expect(builtin).toContainText("内置");
    await expect(builtin.locator("[data-plugin-toggle]")).toHaveCount(0);
    await submitInstallSource(page, SOURCE);
    const dialog = page.locator("[data-plugin-confirm-dialog]");
    await expect(dialog).toContainText("插件能访问你的全部作品和这台电脑");
    await dialog.locator("[data-alert-confirm]").click();
    await expect(dialog).toHaveCount(0);
    // 这里的服务端没有托管者，没有“立即重启”按钮；提示栏常驻，有待生效的变化时换成这一句。
    await expect(page.locator("[data-plugins-restart]")).toContainText("有待生效的变化");
    await expect((await openPlugin(page, "example.hello")).locator("[data-plugin-pending='install']")).toBeVisible();
    // 本次运行里插件没有登记：“其它”分区里没有它的配置项。
    await expectNotInOther(page);

    await restart(page);
    await openSettings(page, "other");
    await expect(settingRow(page)).toBeVisible();
    // 本作品层也接受这一项：项目子进程登记了它的顶层声明。
    await page.locator("[data-settings-tabs]").getByRole("radio", {name: "本作品"}).click();
    await expect(settingRow(page)).toHaveAttribute("data-settings-row-state", "inherit");
    // 沿用的行照常可改：改了就写进本作品层
    const greeting = settingRow(page).locator("input");
    await greeting.fill("Hello from this book");
    await greeting.press("Enter");
    await expect(settingRow(page)).toHaveAttribute("data-settings-row-state", "edit");
    await expect.poll(() => readJson(join(projectDir, ".nbook", "settings.json"))).toEqual({[SETTING]: "Hello from this book"});

    await page.locator("[data-settings-tabs]").getByRole("radio", {name: "用户"}).click();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
    const hello = await openPlugin(page, "example.hello");
    await expect(hello.locator("[data-plugin-pending]")).toHaveCount(0);
    // 键盘切换：结算之后焦点仍在这个开关上。
    await hello.locator("[data-plugin-toggle]").focus();
    await page.keyboard.press("Space");
    await expect(hello.locator("[data-plugin-pending='disable']")).toBeVisible();
    await expect(hello.locator("[data-plugin-toggle]")).toBeFocused();

    await restart(page);
    await openSettings(page, "nbook.plugins.installed");
    await expectNotInOther(page);
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
    await uninstallFromDetail(await openPlugin(page, "example.hello"), page);
    // 卸载后选中同一组的下一个（这里只有它自己，没有就落回左栏第一项），焦点落在选中插件的左栏条目上，不丢到页面上。
    const focusedRow = page.locator("[data-plugin-row]:focus");
    await expect(focusedRow).toHaveCount(1);
    await expect(focusedRow).toHaveAttribute("aria-current", "true");
    await expect((await openPlugin(page, "example.hello")).locator("[data-plugin-pending='uninstall']")).toBeVisible();
    expect(await exists(join(stateRoot, "plugins", "example.hello", "1.0.0", "package.json"))).toBe(true);

    await restart(page);
    expect(await readJson(join(stateRoot, "plugins", "plugins.json"))).toEqual({schema: "nbook.plugins/v2", plugins: {}});
    expect(await exists(join(stateRoot, "plugins", "example.hello"))).toBe(false);
    await openSettings(page, "nbook.plugins.installed");
    await expect(page.locator("[data-plugin-row='example.hello']")).toHaveCount(0);
    expect(problems).toEqual([]);
});

test("入口激活失败的插件：重启后插件页这一行显示“入口没有运行”与错误消息（按旧 SDK 构建的产物就是这样）", async ({page}) => {
    // 一个手写的产物：服务端入口启动即激活、激活就抛错，模仿按旧 SDK 构建、调用了已经改名的 provide 的插件。
    const source = join(tmp, "broken");
    await mkdir(source, {recursive: true});
    await writeFile(join(source, "package.json"), JSON.stringify({
        publisher: "example",
        name: "broken",
        version: "1.0.0",
        displayName: "Broken",
        engines: {neurobook: ">=0.1.0"},
        entries: {server: {location: "server", main: "server.js", activationEvents: ["onStartup"]}},
    }));
    await writeFile(join(source, "server.js"), "export async function activate() {\n    throw new TypeError(\"provide is not a function\");\n}\n");

    await restart(page);
    await openSettings(page, "nbook.plugins.installed");
    await submitInstallSource(page, source);
    await page.locator("[data-plugin-confirm-dialog] [data-alert-confirm]").click();
    await expect((await openPlugin(page, "example.broken")).locator("[data-plugin-pending='install']")).toBeVisible();

    await restart(page);
    await openSettings(page, "nbook.plugins.installed");
    // 有问题的插件在左栏只出现一次（在“需处理”组）；左栏条目的主徽标是“问题”。
    await expect(railItem(page, "example.broken")).toHaveAttribute("data-plugin-status", "problem");
    const detail = await openPlugin(page, "example.broken");
    await expect(detail.locator("[data-plugin-display-name]")).toHaveText("Broken");
    // 详情的“问题”行下一条一条列出（行上 `data-plugin-problems` 是类别），没有单独的“N 个入口没有运行”汇总行。
    await expect(detail.locator("[data-plugin-problem-line]")).toHaveCount(1);
    const line = detail.locator("[data-plugin-problems='entries']");
    await expect(line.locator("[data-plugin-problem-tag]")).toHaveText("server");
    await expect(line).toContainText("激活失败");
    // 入口抛错的原文收在“详情”里，主文案没有它。
    await expect(line).not.toContainText("provide is not a function");
    await line.locator("[data-failure-detail-toggle]").click();
    await expect(line.locator("[data-failure-detail-text]")).toContainText("provide is not a function");
    await expect(detail.locator("[data-plugin-problems-snapshot]")).toBeVisible();
});

test("选择文件夹上传安装（输出 11、场景 18）：不带 node_modules，预览写明来源，装好后暂存目录清空；取消预览也清空；拖入的不是文件夹、落在页面以外都有提示、页面不被导航走", async ({page}) => {
    const problems: string[] = [];
    watchConsole(page, problems);
    // 一个构建好的插件文件夹：清单加一个子目录里的文件，另有一个 node_modules（页面不该上传它）。
    const source = join(tmp, "dropped");
    await mkdir(join(source, "dist"), {recursive: true});
    await mkdir(join(source, "node_modules", "dep"), {recursive: true});
    await writeFile(join(source, "package.json"), JSON.stringify({publisher: "example", name: "dropped", version: "1.0.0", displayName: "Dropped", engines: {neurobook: ">=0.1.0"}}));
    await writeFile(join(source, "dist", "notes.txt"), "构建产物");
    await writeFile(join(source, "node_modules", "dep", "index.js"), "module.exports = 1;\n");

    await restart(page);
    await openSettings(page, "nbook.plugins.installed");
    const uploads = join(stateRoot, "plugin-uploads");
    const leftovers = async (): Promise<string[]> => (await readdir(uploads).catch(() => [])).sort();

    // 取消预览：页面请求删除，暂存目录清空。
    // 选文件夹的输入框在安装对话框里；上传完成后对话框让位给确认框，确认框的来源一行写这个文件夹。
    const chooseFolder = async (): Promise<void> => {
        await page.locator("[data-plugins-install-open]").click();
        await page.locator("[data-plugin-install-dialog] [data-plugin-folder-input]").setInputFiles(source);
        await expect(page.locator("[data-plugin-install-dialog]")).toHaveCount(0);
    };
    await chooseFolder();
    const dialog = page.locator("[data-plugin-confirm-dialog]");
    await expect(dialog.locator("[data-plugin-confirm-origin]")).toContainText("dropped");
    expect(await leftovers()).toHaveLength(1);
    await dialog.locator("[data-alert-cancel]").click();
    await expect.poll(leftovers).toEqual([]);

    // 确认安装：服务端装好后自己删暂存目录；安装目录里有清单与子目录里的文件，没有 node_modules。
    await chooseFolder();
    await expect(dialog.locator("[data-plugin-confirm-origin]")).toContainText("dropped");
    await dialog.locator("[data-alert-confirm]").click();
    await expect((await openPlugin(page, "example.dropped")).locator("[data-plugin-pending='install']")).toBeVisible();
    await expect.poll(leftovers).toEqual([]);
    const installed = join(stateRoot, "plugins", "example.dropped", "1.0.0");
    expect(await exists(join(installed, "package.json"))).toBe(true);
    expect(await readFile(join(installed, "dist", "notes.txt"), "utf8")).toBe("构建产物");
    expect(await exists(join(installed, "node_modules"))).toBe(false);

    // 拖入单个文件：提示拖入文件夹，不上传，页面没有被导航走。合成的 DataTransfer 只能验“不是文件夹”这一支。
    const dropInto = (selector: string) =>
        page.evaluate((target) => {
            const transfer = new DataTransfer();
            transfer.items.add(new File(["x"], "a.txt"));
            const event = new DragEvent("drop", {dataTransfer: transfer, bubbles: true, cancelable: true});
            document.querySelector(target)!.dispatchEvent(event);
            return event.defaultPrevented;
        }, selector);
    expect(await dropInto("[data-plugins-page]")).toBe(true);
    await expect(page.locator("[data-plugin-problem]")).toContainText("拖入一个插件文件夹");
    // 落在设置窗口里页面根以外的位置（侧栏）：同样是落点，这里是单个文件，所以还是提示拖入文件夹。
    expect(await dropInto("[data-settings-nav='nbook.plugins.installed']")).toBe(true);
    await expect(page.locator("[data-plugin-problem]")).toContainText("拖入一个插件文件夹");
    // 落在设置窗口以外（工作台的标题栏）：窗口兜底拦下、不安装，提示拖到内容区。
    expect(await dropInto("[data-workbench-titlebar]")).toBe(true);
    await expect(page.locator("[data-plugin-problem]")).toContainText("拖到插件页的内容区");
    await expect(page.locator("[data-plugins-page]")).toBeVisible();
    expect(await leftovers()).toEqual([]);
    expect(problems).toEqual([]);
});
