/**
 * 插件来源的 Smoke（docs/specs/runtime/plugin-sources.md 验收 2、3、7、10 与“Smoke”）：假 GitHub（`support/fake-github.ts`）
 * 经镜像表接入，上面有同一个插件的三个 Release，最新的一个 `engines` 不兼容。
 *
 * - 安装：插件页的安装对话框输入 `o/r`、暂存、确认、立即重启后出现；命令行装指定版本与粘贴 Release 页面地址。
 * - 更新与固定（第二段）：发布新版本后点“检查更新”，左栏条目标出可更新、详情写新版本；单个更新、全部更新（含停在确认框）、
 *   固定与取消固定。这些用例各用自己的仓库与插件，不碰上面三个 Release，互不影响。
 *
 * 界面照 t03 计划第 8 节“两栏版插件页的 data-* 与可观察状态”：左栏条目、右栏详情、安装对话框、更多菜单。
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

import {enterIdeMode, PACKAGE_ROOT, track} from "./fixtures";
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
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
}

/** 左栏条目：一个插件在左栏只出现一次（有问题或可更新的在“需处理”组），不按组取。 */
const railItem = (page: Page, id: string = ID): Locator => page.locator(`[data-plugins-rail] [data-plugin-row="${id}"]`);
const detailOf = (page: Page, id: string = ID): Locator => page.locator(`[data-plugin-detail="${id}"]`);
/** 点左栏条目选中它，交回右栏详情。 */
async function openPlugin(page: Page, id: string = ID): Promise<Locator> {
    await railItem(page, id).click();
    await expect(railItem(page, id)).toHaveAttribute("aria-current", "true");
    const detail = detailOf(page, id);
    await expect(detail).toBeVisible();
    return detail;
}
/** 确认框（安装、升级、一键更新与全部更新停下时是同一个，标题随关系变）。 */
const confirmDialog = (page: Page): Locator => page.locator("[data-plugin-confirm-dialog]");

/**
 * 打开安装对话框、写来源、回车，等暂存：暂存期间（`data-plugin-staging`，提交按钮换成它）假 GitHub 扣着下载，所以这个状态稳定地
 * 被看见；放行后它消失，安装对话框让位给确认框。
 */
async function stageFromPage(page: Page, source: string): Promise<void> {
    await page.locator("[data-plugins-install-open]").click();
    const dialog = page.locator("[data-plugin-install-dialog]");
    const hold = github.holdDownloads();
    try {
        const input = dialog.locator("[data-plugin-path] input, input[data-plugin-path]").first();
        await input.fill(source);
        await input.press("Enter");
        await expect(dialog.locator("[data-plugin-staging]")).toBeVisible();
    } finally {
        hold.release();
    }
    await expect(page.locator("[data-plugin-staging]")).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(confirmDialog(page)).toBeVisible();
}

/** 点“立即重启”，等窗口回到新进程并重新进插件页。旧服务端停下到新页面加载之间会记几条连接警告，那是重启本身的结果，由调用方清掉。 */
async function restartNow(page: Page): Promise<void> {
    const before = await page.locator("[data-workbench-root]").getAttribute("data-window-instance");
    await page.locator("[data-plugins-restart-now]").click();
    await expect(page.locator("[data-workbench-root]")).not.toHaveAttribute("data-window-instance", before ?? "", {timeout: 60_000});
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
}

/** 更多菜单：详情里点触发按钮，再点菜单项（菜单挂在页面层，不在详情里）。 */
async function chooseFromMore(page: Page, detail: Locator, item: "pin" | "unpin" | "uninstall"): Promise<void> {
    await detail.locator("[data-plugin-more]").click();
    await page.locator(`[data-plugin-${item}]`).click();
}

const checkButton = (page: Page): Locator => page.locator("[data-plugins-check]");
const checkedAt = (page: Page): Locator => page.locator("[data-plugins-checked-at]");
/** 点“检查更新”，等这一次检查有了结果：上次检查的时间不再是“还没检查过”。 */
async function checkUpdates(page: Page): Promise<void> {
    await checkButton(page).click();
    await expect(checkedAt(page)).not.toContainText("还没检查过");
}

/** 一个更新用例用的插件：自己的仓库与插件 id（发布者 acme），互不干扰。 */
interface Subject {
    readonly repo: string;
    readonly id: string;
    readonly name: string;
}
const subject = (name: string): Subject => ({repo: `acme/${name}`, id: `acme.${name}`, name});

/** 发布一个版本；`serverCode` 为真时多一个服务端入口（相对上一个版本是新增服务端代码，更新要确认）。 */
async function publishSubject(target: Subject, version: string, options: {readonly serverCode?: boolean} = {}): Promise<PublishedRelease> {
    const directory = await writeDemoPlugin(join(tmp, "sources", `${target.name}-${version}`), {version, name: target.name});
    if (options.serverCode === true) {
        // 与 plugins.e2e.ts 里手写的服务端入口同一种写法；这些用例不重启，入口不会被激活。
        const manifest = JSON.parse(await readFile(join(directory, "package.json"), "utf8")) as Record<string, unknown>;
        manifest.entries = {server: {location: "server", main: "server.js", activationEvents: ["onStartup"]}};
        await writeFile(join(directory, "package.json"), JSON.stringify(manifest));
        await writeFile(join(directory, "server.js"), "export async function activate() {}\n");
    }
    return github.publish(target.repo, directory);
}

/** 命令行装旧版本（不指定版本，不固定），服务端启动前用，装好后状态根里就是 1.0.0。 */
async function installViaCli(root: string, target: Subject): Promise<void> {
    const installed = await nbook(["plugin", "install", target.repo, "--yes"], root);
    expect(installed.status).toBe(0);
    expect((await registry(root))[target.id]).toMatchObject({version: "1.0.0", pinned: false, origin: {kind: "github", repo: target.repo}});
}

test("插件页输入 o/r 安装（验收 2）：暂存后确认框写明发布者与 GitHub 来源，装的是最新兼容版本（不是最新的不兼容版本），立即重启后出现，来源记录写进登记表", async ({page}) => {
    const problems: string[] = [];
    watchConsole(page, problems);
    const root = await freshStateRoot();
    const server = await start(root);
    await openPluginsPage(page, server);
    await expect(page.locator(`[data-plugin-row="${ID}"]`)).toHaveCount(0);

    await stageFromPage(page, REPO);
    const dialog = confirmDialog(page);
    // 现有确认框就能看到的：发布者 acme（插件 id 的前一段）、来源是 GitHub 的这个仓库与最新兼容的版本 1.1.0；2.0.0 需要新版应用，不是装的对象。
    await expect(dialog).toContainText("acme");
    await expect(dialog).toContainText("GitHub");
    await expect(dialog).toContainText(REPO);
    await expect(dialog).toContainText("1.1.0");
    await expect(dialog).not.toContainText("2.0.0");
    // 暂存的流量走了镜像表：Atom 与包说明、包都是向假服务要的。
    expect(github.requests).toContain(`GET /${REPO}/releases.atom`);
    expect(github.requests).toContain(`GET /${REPO}/releases/download/${releases.v110.tag}/${releases.v110.info.file}`);
    expect(github.requests).not.toContain(`GET /${REPO}/releases/download/${releases.v100.tag}/${releases.v100.info.file}`);

    await dialog.locator("[data-alert-confirm]").click();
    const pending = await openPlugin(page);
    await expect(pending.locator("[data-plugin-pending='install']")).toBeVisible();
    await expect(pending.locator("[data-plugin-origin='github']")).toBeVisible();
    // 来源记录由服务端得出：GitHub、仓库、标签与包的 sha256；没指定版本，不固定。
    const installed = (await registry(root))[ID];
    expect(installed).toMatchObject({origin: {kind: "github", repo: REPO, tag: releases.v110.tag, sha256: releases.v110.info.sha256}, pinned: false});

    // 立即重启（t02 的按钮）：窗口自动回到新进程。
    problems.length = 0;
    await restartNow(page);
    // 旧服务端停下到新页面加载之间会记几条连接警告：那是重启本身的结果，只要求新页面上之后没有问题。
    problems.length = 0;

    const running = await openPlugin(page);
    await expect(running).toContainText("1.1.0");
    await expect(running).not.toContainText("2.0.0");
    await expect(running.locator("[data-plugin-pending]")).toHaveCount(0);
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

test("确认框用 data-plugin-confirm-* 写明发布者与来源，没有来源变了、本地改动、新增服务端代码的提醒（验收 2、输出 11）", async ({page}) => {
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

/** 起服务端并打开插件页；返回监控控制台问题的数组（重启之后由调用方清空）。 */
async function openFresh(page: Page, root: string): Promise<{readonly server: Started; readonly problems: string[]}> {
    const problems: string[] = [];
    watchConsole(page, problems);
    const server = await start(root);
    await openPluginsPage(page, server);
    return {server, problems};
}

test("发布新版本后检查更新、单个更新（验收 7、输出 15 到 17）：左栏条目标出可更新、详情写新版本，点更新不弹确认框，立即重启后是新版本", async ({page}) => {
    const target = subject("upd-one");
    await publishSubject(target, "1.0.0");
    const root = await freshStateRoot();
    await installViaCli(root, target);
    const {server, problems} = await openFresh(page, root);

    const detail = await openPlugin(page, target.id);
    await expect(detail).toContainText("1.0.0");
    // 还没检查过：没有主徽标，也没有更新。
    await expect(checkedAt(page)).toContainText("还没检查过");
    await expect(railItem(page, target.id)).not.toHaveAttribute("data-plugin-status", /.+/u);
    await expect(detail.locator("[data-plugin-update]")).toHaveCount(0);

    await publishSubject(target, "1.1.0");
    await checkUpdates(page);
    expect(github.requests).toContain(`GET /${target.repo}/releases.atom`);
    await expect(railItem(page, target.id)).toHaveAttribute("data-plugin-status", "update");
    await expect(detail.locator("[data-plugin-update='1.1.0']")).toBeVisible();
    // 只有一个可更新也出现“全部更新”。
    await expect(page.locator("[data-plugins-update-all]")).toBeVisible();

    // 同一个仓库、同一种来源、没有本地改动、没有新增服务端代码：直接装，不弹确认框。
    await detail.locator("[data-plugin-update-run]").click();
    await expect(page.locator("[data-plugins-restart-now]")).toBeVisible();
    await expect(confirmDialog(page)).toHaveCount(0);
    expect(await exists(join(root, "plugins", target.id, "1.1.0", "package.json"))).toBe(true);
    expect((await registry(root))[target.id]).toMatchObject({version: "1.0.0", pendingVersion: "1.1.0", pinned: false, origin: {kind: "github", repo: target.repo}});

    problems.length = 0;
    await restartNow(page);
    problems.length = 0;
    const updated = await openPlugin(page, target.id);
    await expect(updated).toContainText("1.1.0");
    // 目标版本变了，旧的检查结果作废：不再标可更新。
    await expect(updated.locator("[data-plugin-update]")).toHaveCount(0);
    await expect(railItem(page, target.id)).not.toHaveAttribute("data-plugin-status", /.+/u);
    expect((await registry(root))[target.id]).toMatchObject({version: "1.1.0", pinned: false});
    await stop(page, server);
    expect(problems).toEqual([]);
});

test("全部更新，都不需要确认（验收 7、输出 18、19）：两个可更新的插件依次装好，不弹确认框", async ({page}) => {
    const first = subject("all-one");
    const second = subject("all-two");
    for (const target of [first, second]) await publishSubject(target, "1.0.0");
    const root = await freshStateRoot();
    for (const target of [first, second]) await installViaCli(root, target);
    const {server} = await openFresh(page, root);

    // 没有可更新的插件时没有“全部更新”。
    await expect(page.locator("[data-plugins-update-all]")).toHaveCount(0);
    for (const target of [first, second]) await publishSubject(target, "1.1.0");
    await checkUpdates(page);
    for (const target of [first, second]) await expect(railItem(page, target.id)).toHaveAttribute("data-plugin-status", "update");
    await page.locator("[data-plugins-update-all]").click();

    await expect(page.locator("[data-plugins-restart-now]")).toBeVisible();
    await expect.poll(async () => (await registry(root))[first.id]?.pendingVersion).toBe("1.1.0");
    await expect.poll(async () => (await registry(root))[second.id]?.pendingVersion).toBe("1.1.0");
    await expect(confirmDialog(page)).toHaveCount(0);
    await stop(page, server);
});

test("全部更新遇到要确认的就停下（验收 7、输出 11、18、19）：新版本新增服务端代码，停在确认框写明新增，点升级后继续装其余的", async ({page}) => {
    const plain = subject("all-plain");
    const added = subject("all-added");
    for (const target of [plain, added]) await publishSubject(target, "1.0.0");
    const root = await freshStateRoot();
    for (const target of [plain, added]) await installViaCli(root, target);
    const {server} = await openFresh(page, root);

    await publishSubject(plain, "1.1.0");
    await publishSubject(added, "1.1.0", {serverCode: true});
    await checkUpdates(page);
    for (const target of [plain, added]) await expect(railItem(page, target.id)).toHaveAttribute("data-plugin-status", "update");
    await page.locator("[data-plugins-update-all]").click();

    // 停在新增了服务端代码的那一个：确认框写明发布者、新增的提醒；它还没有装。
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-plugin-confirm-publisher]")).toContainText("acme");
    await expect(dialog.locator("[data-plugin-confirm-added]")).toBeVisible();
    expect((await registry(root))[added.id]?.pendingVersion ?? null).toBeNull();

    await dialog.locator("[data-alert-confirm]").click();
    await expect(dialog).toHaveCount(0);
    // 确认之后继续：两个都待升级到 1.1.0（不需要确认的那个在它前面或后面装，都不再停）。
    await expect.poll(async () => (await registry(root))[added.id]?.pendingVersion).toBe("1.1.0");
    await expect.poll(async () => (await registry(root))[plain.id]?.pendingVersion).toBe("1.1.0");
    await expect(page.locator("[data-plugins-restart-now]")).toBeVisible();
    await expect(confirmDialog(page)).toHaveCount(0);
    await stop(page, server);
});

test("固定与取消固定（验收 3、输出 19）：固定后检查不显示可更新、不查它的来源，详情的属性里写固定；取消固定后检查又显示可更新", async ({page}) => {
    const target = subject("pin-one");
    await publishSubject(target, "1.0.0");
    const root = await freshStateRoot();
    await installViaCli(root, target);
    const {server} = await openFresh(page, root);
    await publishSubject(target, "1.1.0");

    const detail = await openPlugin(page, target.id);
    await chooseFromMore(page, detail, "pin");
    await expect(detail.locator("[data-plugin-pinned]")).toBeVisible();
    // 固定不是状态：左栏没有徽标（没有 data-plugin-status）。
    await expect(railItem(page, target.id)).not.toHaveAttribute("data-plugin-status", /.+/u);
    await expect.poll(async () => (await registry(root))[target.id]?.pinned).toBe(true);

    // 固定的不查：检查完成后没有新的 Atom 请求，也没有可更新。
    const atom = `GET /${target.repo}/releases.atom`;
    const queried = github.requests.filter((request) => request === atom).length;
    await checkUpdates(page);
    expect(github.requests.filter((request) => request === atom).length).toBe(queried);
    await expect(detail.locator("[data-plugin-update]")).toHaveCount(0);
    // 固定不是状态：左栏没有徽标（没有 data-plugin-status）。
    await expect(railItem(page, target.id)).not.toHaveAttribute("data-plugin-status", /.+/u);

    await chooseFromMore(page, detail, "unpin");
    await expect(detail.locator("[data-plugin-pinned]")).toHaveCount(0);
    await expect.poll(async () => (await registry(root))[target.id]?.pinned).toBe(false);
    // 固定或取消固定之后的下一次手动检查不受“两次手动检查至少间隔 1 分钟”限制（输出 17），点一次就够。
    await checkUpdates(page);
    await expect(railItem(page, target.id)).toHaveAttribute("data-plugin-status", "update");
    await expect(detail.locator("[data-plugin-update='1.1.0']")).toBeVisible();
    expect(github.requests.filter((request) => request === atom).length).toBeGreaterThan(queried);
    await stop(page, server);
});
