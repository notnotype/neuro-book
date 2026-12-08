/**
 * 插件来源的 Smoke（docs/specs/runtime/plugin-sources.md 验收 2、3、10 的安装部分与“Smoke”）：假 GitHub（`support/fake-github.ts`）
 * 经镜像表接入，上面有同一个插件的三个 Release，最新的一个 `engines` 不兼容。
 *
 * 第一段（本文件现在写的）只有安装：插件页输入 `o/r`、暂存、确认、立即重启后出现；命令行装指定版本与粘贴 Release 页面地址。
 * 更新、固定与界面断言在切片 7 之后补（t03 计划第 8 节“测试分工”）。
 *
 * 被测的 `nbook` 是仓库构建出的 `dist/server/nbook.js`（`nbook start` 的父子进程，立即重启要有父进程）。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, track} from "./fixtures";
import type {ProcessHandle} from "./fixtures";
import {PLUGIN_SOURCES_TEST_ENV, startFakeGithub, writeDemoPlugin, writeMirrorSettings} from "./support/fake-github";
import type {FakeGithub, PublishedRelease} from "./support/fake-github";

const REPO = "acme/nbook-demo";
const ID = "acme.nbook-demo";
const NBOOK = join("dist", "server", "nbook.js");

let tmp = "";
let projectDir = "";
let projectId = "";
let github: FakeGithub;
/** 三个 Release，旧到新的发布次序：1.0.0、1.1.0（最新兼容）、2.0.0（要求 `>=99.0.0`，不兼容）。 */
let releases: {readonly v100: PublishedRelease; readonly v110: PublishedRelease; readonly v200: PublishedRelease};
const started = new Set<Started>();
let sequence = 0;

interface Started extends ProcessHandle {
    readonly url: string;
}

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plugin-sources");
    projectDir = join(tmp, "Book");
    projectId = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id: projectId}));

    github = await startFakeGithub();
    const publish = async (version: string, engines?: string): Promise<PublishedRelease> =>
        github.publish(REPO, await writeDemoPlugin(join(tmp, "sources", version), {version}), engines === undefined ? {} : {engines});
    releases = {v100: await publish("1.0.0"), v110: await publish("1.1.0"), v200: await publish("2.0.0", ">=99.0.0")};
});

test.afterAll(async () => {
    for (const server of started) {
        if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill("SIGKILL");
        await server.exit;
    }
    await github.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 一个新的状态根：登记作品、用户层 `settings.json` 里写好镜像表。每个用例自己一个，互不影响。 */
async function freshStateRoot(): Promise<string> {
    sequence += 1;
    const root = join(tmp, `state-${String(sequence)}`);
    await mkdir(root, {recursive: true});
    await writeFile(join(root, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    await writeMirrorSettings(root, github);
    return root;
}

/** 被测进程的环境：假 GitHub 的放行开关，遥测关闭，不取在线模型目录。 */
function nbookEnv(): NodeJS.ProcessEnv {
    return {...process.env, HOME: tmp, [PLUGIN_SOURCES_TEST_ENV]: "1", NBOOK_TELEMETRY: "off", NBOOK_WEB_ROOT: "dist/web", NBOOK_MODELS_CATALOG_URL: "", NBOOK_NETWORK_TEST_URL: "http://127.0.0.1:9/cdn-cgi/trace"};
}

/** `nbook start`：前台运行，读它的结果对象。立即重启时它的父进程在原端口拉起新的服务端。 */
async function start(root: string): Promise<Started> {
    const child = spawn("bun", [NBOOK, "start", "--state-root", root, "--port", "0", "--no-open", "--json"], {cwd: PACKAGE_ROOT, env: nbookEnv()});
    const handle = track(child);
    const pending: Started = {...handle, url: ""};
    started.add(pending);
    const line = (await handle.waitFor(/^\{.*"ok":true.*\}$/mu))[0];
    const result = JSON.parse(line) as {url: string; started: boolean};
    expect(result.started).toBe(true);
    return {...handle, url: result.url};
}

async function stop(page: Page, server: Started): Promise<void> {
    // 先让页面离开：页面开着时停服务端，配置层断开会记一条警告，那是停止本身的结果。
    await page.goto("about:blank");
    server.child.kill("SIGINT");
    expect(await server.exit).toBe(0);
}

interface CliRun {
    readonly status: number | null;
    readonly result: Record<string, unknown>;
    readonly stderr: string;
}

/**
 * 真实进程的 `nbook`：结果对象在标准输出（`--json`），提示在标准错误。cwd 是临时目录，里面没有 `acme/nbook-demo` 这样的相对路径。
 * 必须异步起子进程：假 GitHub 跑在本测试进程里，`spawnSync` 会卡住事件循环，假服务应答不了，命令行只会等到超时。
 */
function nbook(args: readonly string[], root: string): Promise<CliRun> {
    return new Promise((resolve, reject) => {
        const child = spawn("bun", [join(PACKAGE_ROOT, NBOOK), ...args, "--state-root", root, "--json"], {cwd: tmp, env: nbookEnv(), timeout: 120_000});
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
        child.on("error", reject);
        child.on("close", (status) => {
            const first = stdout.split("\n").find((line) => line.trim() !== "");
            resolve({status, result: first === undefined ? {} : (JSON.parse(first) as Record<string, unknown>), stderr});
        });
    });
}

interface RegistryEntry {
    readonly version: string;
    readonly pendingVersion?: string | null;
    readonly pinned: boolean;
    readonly origin: {readonly kind: string; readonly repo?: string; readonly tag?: string; readonly sha256?: string};
}

const registry = async (root: string): Promise<Record<string, RegistryEntry>> =>
    (JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, RegistryEntry>}).plugins;
const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

function watchConsole(page: Page, problems: string[]): void {
    page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
}

/** 打开绑定作品的工作台，进设置窗口的插件页。 */
async function openPluginsPage(page: Page, server: Started): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
}

const pluginRow = (page: Page) => page.locator(`[data-plugin-row="${ID}"]`);
const installDialog = (page: Page): Locator => page.getByRole("dialog", {name: "安装插件"});

/**
 * 在输入框里写来源、回车，等暂存：暂存期间（`data-plugin-staging`）假 GitHub 扣着下载，所以这个状态稳定地被看见；放行后它消失、
 * 确认框出现。
 */
async function stageFromPage(page: Page, source: string): Promise<void> {
    const hold = github.holdDownloads();
    try {
        const input = page.locator("[data-plugin-path] input, input[data-plugin-path]").first();
        await input.fill(source);
        await input.press("Enter");
        await expect(page.locator("[data-plugin-staging]")).toBeVisible();
        await expect(installDialog(page)).toHaveCount(0);
    } finally {
        hold.release();
    }
    await expect(page.locator("[data-plugin-staging]")).toHaveCount(0);
    await expect(installDialog(page)).toBeVisible();
}

// 等切片 7：插件页的输入框还没有先调 `stage`（服务端与命令行已接好）。
test.fixme("插件页输入 o/r 安装（验收 2）：暂存后确认框写明发布者与 GitHub 来源，装的是最新兼容版本（不是最新的不兼容版本），立即重启后出现，来源记录写进登记表", async ({page}) => {
    const problems: string[] = [];
    watchConsole(page, problems);
    const root = await freshStateRoot();
    const server = await start(root);
    await openPluginsPage(page, server);
    await expect(pluginRow(page)).toHaveCount(0);

    await stageFromPage(page, REPO);
    const dialog = installDialog(page);
    // 现有确认框就能看到的：发布者 acme（插件 id 的前一段）、来源是 GitHub 的这个仓库与最新兼容的版本 1.1.0；2.0.0 要求更新的 NeuroBook，不是装的对象。
    await expect(dialog).toContainText("acme");
    await expect(dialog).toContainText("GitHub");
    await expect(dialog).toContainText(REPO);
    await expect(dialog).toContainText("1.1.0");
    await expect(dialog).not.toContainText("2.0.0");
    // 暂存的流量走了镜像表：Atom 与包说明、包都是向假服务要的。
    expect(github.requests).toContain(`GET /${REPO}/releases.atom`);
    expect(github.requests).toContain(`GET /${REPO}/releases/download/${releases.v110.tag}/${releases.v110.info.file}`);
    expect(github.requests).not.toContain(`GET /${REPO}/releases/download/${releases.v100.tag}/${releases.v100.info.file}`);

    await dialog.getByRole("button", {name: "安装"}).click();
    await expect(pluginRow(page).locator("[data-plugin-pending='install']")).toBeVisible();
    // 来源记录由服务端得出：GitHub、仓库、标签与包的 sha256；没指定版本，不固定。
    const installed = (await registry(root))[ID];
    expect(installed).toMatchObject({origin: {kind: "github", repo: REPO, tag: releases.v110.tag, sha256: releases.v110.info.sha256}, pinned: false});

    // 立即重启（t02 的按钮）：窗口自动回到新进程。
    const before = await page.locator("[data-workbench-root]").getAttribute("data-window-instance");
    problems.length = 0;
    await page.locator("[data-plugins-restart-now]").click();
    await expect(page.locator("[data-workbench-root]")).not.toHaveAttribute("data-window-instance", before ?? "", {timeout: 60_000});
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    // 旧服务端停下到新页面加载之间会记几条连接警告：那是重启本身的结果，只要求新页面上之后没有问题。
    problems.length = 0;

    await page.locator("[data-activity-item='nbook.settings']").click();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
    await expect(pluginRow(page)).toContainText("1.1.0");
    await expect(pluginRow(page)).not.toContainText("2.0.0");
    await expect(pluginRow(page).locator("[data-plugin-pending]")).toHaveCount(0);
    expect(await exists(join(root, "plugins", ID, "1.1.0", "package.json"))).toBe(true);
    expect(await exists(join(root, "plugins", ID, "2.0.0"))).toBe(false);
    const after = (await registry(root))[ID];
    expect(after).toMatchObject({version: "1.1.0", pinned: false, origin: {kind: "github", repo: REPO, tag: releases.v110.tag}});
    // 暂存区装完不留东西。
    expect(await readdir(join(root, "plugin-uploads")).catch(() => [])).toEqual([]);

    // 命令行看到的与页面一致：来源是 GitHub，没有固定。
    const listed = await nbook(["plugin", "list"], root);
    const plugins = (listed.result as {plugins: Array<{id: string; pinned?: boolean; origin?: {kind: string}}>}).plugins;
    expect(plugins.find((plugin) => plugin.id === ID)).toMatchObject({pinned: false, origin: {kind: "github"}});

    await stop(page, server);
    expect(problems).toEqual([]);
});

// 等切片 7：确认框的新 `data-*`（t03 计划 3.11）。上一条用例用现有确认框的文字断言了同样的内容；这条在界面定稿后改用属性定位。
test.fixme("确认框用 data-plugin-confirm-* 写明发布者与来源（等切片 7）", async ({page}) => {
    const root = await freshStateRoot();
    const server = await start(root);
    await openPluginsPage(page, server);
    await stageFromPage(page, REPO);
    await expect(page.locator("[data-plugin-confirm-publisher]")).toContainText("acme");
    await expect(page.locator("[data-plugin-confirm-origin]")).toContainText(REPO);
    await expect(page.locator("[data-plugin-confirm-origin]")).toContainText(releases.v110.tag);
    // 这个演示插件没有服务端代码与 Agent 工具，也没有已装版本：没有来源变了、本地改动、新增服务端代码的提醒。
    await expect(page.locator("[data-plugin-confirm-origin-changed]")).toHaveCount(0);
    await expect(page.locator("[data-plugin-confirm-modified]")).toHaveCount(0);
    await expect(page.locator("[data-plugin-confirm-added]")).toHaveCount(0);
    await stop(page, server);
});

test("命令行 nbook plugin install o/r@1.0.0 --yes（验收 2、3、10）：来源是 GitHub，装上即固定；包是从假服务按指定标签下载的，不是最新兼容的 1.1.0", async () => {
    const root = await freshStateRoot();
    const installed = await nbook(["plugin", "install", `${REPO}@1.0.0`, "--yes"], root);
    expect(installed.status).toBe(0);
    expect(installed.result).toMatchObject({ok: true, preview: {id: ID, version: "1.0.0", relation: "install"}, restartRequired: true, origin: {kind: "github", repo: REPO, tag: releases.v100.tag, sha256: releases.v100.info.sha256}});
    expect(github.requests).toContain(`GET /${REPO}/releases/download/${releases.v100.tag}/${releases.v100.info.file}`);

    const listed = await nbook(["plugin", "list"], root);
    const plugins = (listed.result as {plugins: Array<{id: string; version: string; pinned?: boolean; origin?: {kind: string}}>}).plugins;
    expect(plugins.find((plugin) => plugin.id === ID)).toMatchObject({version: "1.0.0", pinned: true, origin: {kind: "github"}});
    expect(await registry(root)).toMatchObject({[ID]: {pinned: true, origin: {kind: "github", repo: REPO, tag: releases.v100.tag, sha256: releases.v100.info.sha256}}});
    expect(await exists(join(root, "plugins", ID, "1.0.0", "package.json"))).toBe(true);
});

test("命令行粘贴 Release 页面地址等于 @标签（验收 2）：按页面里的标签装，装上的来源记录写这个标签", async () => {
    const root = await freshStateRoot();
    const installed = await nbook(["plugin", "install", `https://github.com/${REPO}/releases/tag/${releases.v100.tag}`, "--yes"], root);
    expect(installed.status).toBe(0);
    expect(installed.result).toMatchObject({ok: true, preview: {id: ID, version: "1.0.0"}, origin: {kind: "github", repo: REPO, tag: releases.v100.tag}});
    expect(await registry(root)).toMatchObject({[ID]: {origin: {kind: "github", repo: REPO, tag: releases.v100.tag}}});
});
