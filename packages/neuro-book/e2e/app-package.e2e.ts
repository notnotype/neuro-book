/**
 * 应用 npm 包的安装验收（docs/specs/runtime/cli.md 场景 1、7，ADR 0033）：用 `scripts/pack-app.ts` 把这次的生产构建打成
 * tarball，`bun add -g` 装进临时的 `BUN_INSTALL`，之后只用装出来的 `nbook`：在真实 Chrome 里打开绑定作品的工作台（项目子进程
 * 是包里的 `project.js`），`nbook plugin install` 一个声明式插件，重启服务后它的配置项出现在设置窗口。包里没有依赖：它在
 * 仓库的 `node_modules` 之外运行。第二个用例是 browser-host 场景 18：立即重启时，没有未保存正文的页面自动回到新进程，有
 * 未保存正文的页面停在“服务端已重启”页并列出那段正文（需要真实的 `nbook start` 父子进程与真实的 Markdown 编辑器）。
 */

import {execFileSync, spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, track} from "./fixtures";
import type {ProcessHandle} from "./fixtures";

const PLUGIN = join(PACKAGE_ROOT, "plugin-sdk", "examples", "external", "declarative");
const SETTING = "example.hello/greeting";

let tmp = "";
let nbook = "";
/** 起过的 nbook：用例失败时 afterAll 结束还活着的。 */
const started = new Set<Started>();
let stateRoot = "";
let projectDir = "";
let projectId = "";

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "app-package");
    const packed = execFileSync("bun", ["scripts/pack-app.ts", join(tmp, "package", "neuro-book")], {cwd: PACKAGE_ROOT, encoding: "utf8"});
    const tarball = packed.trim().split("\n").at(-1)!;
    const bunInstall = join(tmp, "bun");
    // 在临时目录里装：不让仓库的 node_modules 与 bunfig 影响解析。
    await mkdir(join(tmp, "elsewhere"), {recursive: true});
    execFileSync("bun", ["add", "-g", tarball], {cwd: join(tmp, "elsewhere"), env: {...process.env, BUN_INSTALL: bunInstall}, stdio: "pipe"});
    nbook = join(bunInstall, "bin", "nbook");

    stateRoot = join(tmp, "state");
    projectDir = join(tmp, "Book");
    projectId = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id: projectId}));
    await registerProject(stateRoot);
});

test.afterAll(async () => {
    for (const server of started) {
        if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill("SIGKILL");
        await server.exit;
    }
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Started extends ProcessHandle {
    readonly url: string;
}

/** 状态根上登记作品（两个用例各用自己的状态根，指向同一个作品目录；同一时刻只有一个服务端用它）。 */
async function registerProject(root: string): Promise<void> {
    await writeFile(join(root, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
}

/** 装出来的 `nbook start`：前台运行，读它的结果对象。 */
async function start(root: string = stateRoot): Promise<Started> {
    // 经 pack-app 打的包带发行构建的标记：关掉遥测（docs/specs/telemetry/client.md 的“发行构建”），e2e 不往写入口发东西。
    const child = spawn(nbook, ["start", "--state-root", root, "--port", "0", "--no-open", "--json"], {cwd: join(tmp, "elsewhere"), env: {...process.env, HOME: tmp, NBOOK_TELEMETRY: "off"}});
    const handle = track(child);
    const pending: Started = {...handle, url: ""};
    started.add(pending);
    const line = (await handle.waitFor(/^\{.*"ok":true.*\}$/mu))[0];
    const result = JSON.parse(line) as {url: string; started: boolean};
    expect(result.started).toBe(true);
    return {...handle, url: result.url};
}

async function stop(page: Page, server: Started): Promise<void> {
    // 先让页面离开：页面开着时停服务端，配置层断开会记一条警告，那是重启本身的结果。
    await page.goto("about:blank");
    server.child.kill("SIGINT");
    expect(await server.exit).toBe(0);
}

function nbookJson(args: readonly string[], root: string = stateRoot): Record<string, unknown> {
    // 提示写标准错误，结果对象写标准输出：只读后者。
    const out = execFileSync(nbook, [...args, "--state-root", root, "--json"], {cwd: join(tmp, "elsewhere"), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]});
    return JSON.parse(out) as Record<string, unknown>;
}

test("从 npm 包装上的 nbook：打开作品（项目子进程）、装插件、立即重启后生效", async ({page}) => {
    const problems: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));

    const server = await start();
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    const root = page.locator("[data-workbench-root]");
    await expect(root).toHaveAttribute("data-rpc-state", "online");
    // 绑定作品成功：项目子进程（包里的 project.js）起来了。
    await expect(page.locator("[data-workbench-project]")).toHaveAttribute("data-workbench-project", "book");
    // 内置表情包（docs/specs/agent/stickers.md 的内置来源）：装好的包里服务端按 `<包>/stickers/` 找到它，取图路由给出图片。
    expect(await page.evaluate(async () => {
        const response = await fetch("/api/nbook.stickers/image/builtin.lyra/kaixin.webp");
        return [response.status, response.headers.get("content-type")];
    })).toEqual([200, "image/webp"]);

    expect(nbookJson(["plugin", "install", PLUGIN])).toMatchObject({ok: true, preview: {id: "example.hello", relation: "install"}, restartRequired: true});
    expect(nbookJson(["plugin", "list"])).toMatchObject({running: {url: server.url}});

    // 立即重启（docs/specs/runtime/plugin-install.md 输出 12、cli.md 输出 14）：插件页看到命令行写入的待生效变化，点按钮后
    // `nbook start` 的父进程在原端口拉起新的服务端，窗口不经“服务端已重启”页自动重新加载进新进程。
    const before = await root.getAttribute("data-window-instance");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
    expect(problems).toEqual([]);
    await page.locator("[data-plugins-restart-now]").click();
    await expect(root).not.toHaveAttribute("data-window-instance", before ?? "", {timeout: 60_000});
    await expect(root).toHaveAttribute("data-rpc-state", "online");
    // 旧服务端停下到新页面加载之间，旧页面的连接断开、设置层与布局的订阅结束、重连被拒，会记几条警告：那是重启本身的结果
    // （与手动停服务端时一样）。只要求重启之前与新页面上没有问题。
    problems.length = 0;
    await expect(page.locator("[data-browser-host-status]")).toHaveCount(0);
    expect(nbookJson(["plugin", "list"])).toMatchObject({running: {url: server.url}});
    await page.locator("[data-activity-item='nbook.settings']").click();
    await page.locator("[data-settings-nav='other']").click();
    await expect(page.locator(`[data-settings-row="${SETTING}"]`)).toBeVisible();
    await stop(page, server);
    expect(problems).toEqual([]);
});

test("立即重启时另一个页面有未保存的正文：没有未保存内容的页面自动回到新进程，有的停在服务端已重启页并列出正文（browser-host 场景 18）", async ({page, context}) => {
    // 用户设置关掉自动保存：编辑器里打的字一直是未保存的，不会在失焦时落盘。
    const root = join(tmp, "state-rescue");
    await mkdir(root, {recursive: true});
    await registerProject(root);
    await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.editor/autoSave": "off"}));
    await mkdir(join(projectDir, "notes"), {recursive: true});
    await writeFile(join(projectDir, "notes", "scene18.md"), "甲\n");

    const server = await start(root);
    const idle = page;
    const writer = await context.newPage();
    for (const each of [idle, writer]) {
        await each.goto(new URL("/?project=book", server.url).href);
        await enterIdeMode(each);
        await expect(each.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    }
    const before = await idle.locator("[data-workbench-root]").getAttribute("data-window-instance");

    // writer：在真实的 Markdown 编辑器里打字，不保存。
    const row = (address: string) => writer.locator(`[data-explorer-row="${address}"]`);
    await expect(row("project://notes")).toBeVisible();
    if (await row("project://notes").getAttribute("aria-expanded") !== "true") await row("project://notes").click();
    await row("project://notes/scene18.md").dblclick();
    const prose = writer.locator("[data-editor-group-active] [data-editor-kind=\"nbook.editor.markdown\"]:visible [data-editor-prose]");
    await prose.locator("p").last().click();
    await expect(prose).toBeFocused();
    await writer.keyboard.press("Control+End");
    await writer.keyboard.type("来不及保存");
    await expect(writer.locator("[data-editor-tab]").filter({hasText: "scene18.md"})).toHaveAttribute("data-editor-tab-dirty", "");

    // idle：命令行装一个插件（待生效的变化），在插件页点“立即重启”。
    expect(nbookJson(["plugin", "install", PLUGIN], root)).toMatchObject({ok: true, restartRequired: true});
    await idle.locator("[data-activity-item='nbook.settings']").click();
    await idle.locator("[data-settings-nav='nbook.plugins.installed']").click();
    await idle.locator("[data-plugins-restart-now]").click();

    // 没有未保存内容的页面自动回到新进程。
    await expect(idle.locator("[data-workbench-root]")).not.toHaveAttribute("data-window-instance", before ?? "", {timeout: 60_000});
    await expect(idle.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(idle.locator("[data-browser-host-status]")).toHaveCount(0);
    // 有未保存正文的页面：新进程已经就绪（idle 能连上），它仍停在“服务端已重启”页，没有被整页重新加载，正文原样列出。
    await expect(writer.locator("[data-browser-host-status=\"server-restarted\"]")).toBeVisible();
    await expect(writer.locator("[data-host-rescued-item] code")).toHaveText("project://notes/scene18.md");
    await expect(writer.locator("[data-host-rescued-item] textarea")).toHaveValue("甲来不及保存\n");
    await expect(writer.locator("[data-workbench-root]")).toHaveCount(0);

    await writer.close();
    await stop(idle, server);
});
