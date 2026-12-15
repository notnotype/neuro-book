/**
 * 插件市场的 Smoke（docs/specs/runtime/plugin-marketplace.md 验收 1、3、4、5、6 的界面部分与“Smoke”）：假官方市场
 * （`support/fake-market.ts`，`NBOOK_OFFICIAL_MARKET_URL` 接入）出索引与真实的插件包。
 *
 * - 浏览与安装（验收 4）：左栏“市场”、搜索、结果、安装按钮、确认框，立即重启后插件出现，来源是市场。
 * - 更新（验收 5）：索引加新版本后“检查更新”标出可更新，更新后重启是新版本。
 * - 封禁（验收 6）：索引加封禁项后在市场页刷新，出现通知、详情与左栏的标记，立即重启后不加载；撤销封禁后重启恢复。
 * - 市场源（验收 1、3）：官方行有停用、没有移除，添加第三方市场的警告、失败与成功，移除要确认。
 *
 * 界面照 t03 计划第 8 节“两栏版插件页的 data-* 与可观察状态”与 t04 计划第 9 节“两栏版插件页里市场的 data-* 与可观察状态”，只用
 * 约定里的属性定位。每个用例有自己的状态根、假市场、插件与服务端进程，互不依赖。
 *
 * 市场界面与这份用例并行开发：写的时候市场界面还没合入，第一次跑的失败要先看是产品还是用例。
 *
 * 被测的 `nbook` 是仓库构建出的 `dist/server/nbook.js`（`nbook start` 的父子进程，立即重启要有父进程）。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, track} from "./fixtures";
import type {ProcessHandle} from "./fixtures";
import {marketIndex, PLUGIN_SOURCES_TEST_ENV, publishVersion, startFakeMarket, writeMarketSettings} from "./support/fake-market";
import type {FakeMarket, MarketBanSpec, MarketVersionSpec} from "./support/fake-market";

const NBOOK = join("dist", "server", "nbook.js");
const OFFICIAL_INDEX_NAME = "fake-official";
const OFFICIAL_DISPLAY_NAME = "Fake Official Market";
/**
 * 界面与通知里官方市场的叫法：不论索引自报什么名字（上面的 `Fake Official Market`），官方一律写“官方市场”；第三方写索引里的名字，
 * 没有名字写 key（t04 plan.md 第 9 节）。
 */
const OFFICIAL_NAME = "官方市场";

let tmp = "";
let projectDir = "";
let projectId = "";
let sequence = 0;
const started = new Set<Started>();
const markets = new Set<FakeMarket>();

interface Started extends ProcessHandle {
    readonly url: string;
}

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plugin-marketplace");
    projectDir = join(tmp, "Book");
    projectId = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id: projectId}));
});

test.afterEach(async () => {
    for (const server of started) {
        if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill("SIGKILL");
        await server.exit;
    }
    started.clear();
    for (const market of markets) await market.stop();
    markets.clear();
});

test.afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 一个用例的场地：状态根、假市场、被测进程的环境。 */
interface World {
    readonly root: string;
    readonly market: FakeMarket;
    readonly env: NodeJS.ProcessEnv;
    /** 官方索引的地址（经环境变量接入）。 */
    readonly officialUrl: string;
    /** 放在这个场地里的文件（服务端入口的“已加载”记号）。 */
    readonly scratch: string;
}

/**
 * 新场地：登记作品、写镜像表。官方站已上线（档案的 live 为 true）：不接假官方市场的话，被测进程会去连真实地址，所以总是接着。
 * 被测进程带假市场的放行开关；遥测关闭，不取在线模型目录。
 */
async function newWorld(): Promise<World> {
    sequence += 1;
    const root = join(tmp, `state-${String(sequence)}`);
    await mkdir(root, {recursive: true});
    await writeFile(join(root, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    const market = await startFakeMarket();
    markets.add(market);
    await writeMarketSettings(root, market);
    const officialUrl = `${market.origin}/official.json`;
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        HOME: tmp,
        [PLUGIN_SOURCES_TEST_ENV]: "1",
        ...market.officialEnv(),
        NBOOK_TELEMETRY: "off",
        NBOOK_WEB_ROOT: "dist/web",
        NBOOK_MODELS_CATALOG_URL: "",
        NBOOK_NETWORK_TEST_URL: "http://127.0.0.1:9/cdn-cgi/trace",
    };
    const scratch = join(tmp, `scratch-${String(sequence)}`);
    await mkdir(scratch, {recursive: true});
    return {root, market, env, officialUrl, scratch};
}

/** 官方索引：放一份，之后“发新版本”“加封禁”就是再放一份。 */
function putOfficial(world: World, plugins: ReadonlyArray<{readonly id: string; readonly displayName: string; readonly description?: string; readonly versions: ReadonlyArray<MarketVersionSpec>}>, blocked: ReadonlyArray<MarketBanSpec> = []): void {
    world.market.put("/official.json", marketIndex(OFFICIAL_INDEX_NAME, plugins.map((plugin) => ({
        id: plugin.id,
        displayName: plugin.displayName,
        ...(plugin.description === undefined ? {} : {description: plugin.description}),
        versions: plugin.versions.map((version) => publishVersion(world.market, "official", version)),
    })), {displayName: OFFICIAL_DISPLAY_NAME, blocked}));
}

/** `nbook start`：前台运行，读它的结果对象。立即重启时它的父进程在原端口拉起新的服务端。 */
async function start(world: World): Promise<Started> {
    const child = spawn("bun", [NBOOK, "start", "--state-root", world.root, "--port", "0", "--no-open", "--json"], {cwd: PACKAGE_ROOT, env: world.env});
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
}

/**
 * 真实进程的 `nbook`，结果对象在标准输出（`--json`）。必须异步起子进程：假市场跑在本测试进程里，`spawnSync` 会卡住事件循环，
 * 假服务应答不了，命令行只会等到超时。
 */
function nbook(world: World, args: readonly string[]): Promise<CliRun> {
    return new Promise((resolve, reject) => {
        const child = spawn("bun", [join(PACKAGE_ROOT, NBOOK), ...args, "--state-root", world.root, "--json"], {cwd: tmp, env: world.env, timeout: 120_000});
        let stdout = "";
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
        child.on("error", reject);
        child.on("close", (status) => {
            const first = stdout.split("\n").find((line) => line.trim() !== "");
            resolve({status, result: first === undefined ? {} : (JSON.parse(first) as Record<string, unknown>)});
        });
    });
}

interface RegistryEntry {
    readonly version: string;
    readonly pendingVersion?: string | null;
    readonly pinned: boolean;
    readonly origin: {readonly kind: string; readonly market?: string; readonly sha256?: string};
}

const registry = async (world: World): Promise<Record<string, RegistryEntry>> =>
    (JSON.parse(await readFile(join(world.root, "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, RegistryEntry>}).plugins;
const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

/** `markets.json` 里用户添加的第三方市场（文件不存在就是没有）。 */
async function addedMarkets(world: World): Promise<Array<{key: string; url: string}>> {
    const text = await readFile(join(world.root, "plugin-sources", "markets.json"), "utf8").catch(() => null);
    return text === null ? [] : (JSON.parse(text) as {markets: Array<{key: string; url: string}>}).markets;
}

/** 服务端入口记下的“加载了几次”：每次启动激活一次。文件不存在就是 0。 */
async function loadCount(marker: string): Promise<number> {
    const text = await readFile(marker, "utf8").catch(() => "");
    return text.split("\n").filter((line) => line !== "").length;
}

function watchConsole(page: Page, problems: string[]): void {
    page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
    });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
}

/** 起服务端并打开插件页；返回监控控制台问题的数组（重启之后由调用方清空）。 */
async function openFresh(page: Page, world: World): Promise<{readonly server: Started; readonly problems: string[]}> {
    const problems: string[] = [];
    watchConsole(page, problems);
    const server = await start(world);
    await openPluginsPage(page, server);
    return {server, problems};
}

/** 打开绑定作品的工作台，进设置窗口的插件页。 */
async function openPluginsPage(page: Page, server: Started): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
}

/** 等窗口回到新进程（`data-window-instance` 变了）并重新进插件页。旧服务端停下到新页面加载之间会记几条连接警告，那是重启本身的结果，由调用方清掉。 */
async function afterRestart(page: Page, before: string | null, trigger: () => Promise<void>): Promise<void> {
    await trigger();
    await expect(page.locator("[data-workbench-root]")).not.toHaveAttribute("data-window-instance", before ?? "", {timeout: 60_000});
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.locator("[data-activity-item='nbook.settings']").click();
    await page.locator("[data-settings-nav='nbook.plugins.installed']").click();
}

const instanceOf = (page: Page): Promise<string | null> => page.locator("[data-workbench-root]").getAttribute("data-window-instance");

/** 点插件页底部重启提示栏的“立即重启”（t02 的按钮）。 */
async function restartNow(page: Page): Promise<void> {
    const before = await instanceOf(page);
    await afterRestart(page, before, () => page.locator("[data-plugins-restart-now]").click());
}

/** 输入框：`data-*` 可能挂在输入框自己上，也可能挂在包着它的容器上。 */
const fieldOf = (scope: Page | Locator, attribute: string): Locator => scope.locator(`input[${attribute}], [${attribute}] input`).first();

const railItem = (page: Page, id: string): Locator => page.locator(`[data-plugins-rail] [data-plugin-row="${id}"]`);
const detailOf = (page: Page, id: string): Locator => page.locator(`[data-plugin-detail="${id}"]`);
/** 被封禁时 `data-plugin-banned="<市场 key>"` 挂在详情根上（与 `data-plugin-detail` 同一个元素）。 */
const bannedDetail = (page: Page, id: string): Locator => page.locator(`[data-plugin-detail="${id}"][data-plugin-banned]`);
/** 点左栏条目选中它，交回右栏详情。 */
async function openPlugin(page: Page, id: string): Promise<Locator> {
    await railItem(page, id).click();
    await expect(railItem(page, id)).toHaveAttribute("aria-current", "true");
    const detail = detailOf(page, id);
    await expect(detail).toBeVisible();
    return detail;
}
const confirmDialog = (page: Page): Locator => page.locator("[data-plugin-confirm-dialog]");

const marketPage = (page: Page): Locator => page.locator("[data-plugin-market-page]");
const marketRow = (page: Page, key: string): Locator => page.locator(`[data-plugin-market-row="${key}"]`);
const resultOf = (page: Page, id: string): Locator => page.locator(`[data-plugin-market-result="${id}"]`);

/** 左栏选“市场”，右栏出现市场页。 */
async function openMarketPage(page: Page): Promise<void> {
    await page.locator("[data-plugins-market-entry]").click();
    await expect(page.locator("[data-plugins-market-entry]")).toHaveAttribute("aria-current", "true");
    await expect(marketPage(page)).toBeVisible();
}

/**
 * “市场源”一节默认收起：看开合按钮的 `aria-expanded`，没展开才点。读完列表后没有可用市场时页面会自己展开，
 * 此时再点会收起，所以不能无条件点。开合按钮只在列表读完后才出现，等到它就等于列表已经读完、自动展开已判断过。
 */
async function openMarketSources(page: Page): Promise<void> {
    const toggle = page.locator("[data-plugin-market-sources-toggle]");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/**
 * 打开某一行的“更多”菜单并点其中一项：焦点放到按钮上按 ArrowDown（与 dom 测试同一做法），菜单画在 body 下。
 * 菜单项的 `data-plugin-market-toggle` / `data-plugin-market-remove` 落在项的文字上，点到它的菜单项根上。
 */
async function chooseMarketMore(page: Page, key: string, item: "toggle" | "remove"): Promise<void> {
    await openMarketMore(page, key);
    await page.locator(`[role="menuitem"]:has([data-plugin-market-${item}])`).click();
}

/** 打开某一行的“更多”菜单，等菜单出现；官方行的菜单只有停用/启用，第三方行的只有移除。 */
async function openMarketMore(page: Page, key: string): Promise<void> {
    const button = marketRow(page, key).locator("[data-plugin-market-more]");
    await button.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('[role="menu"]')).toBeVisible();
}

/**
 * 刷新一个市场源并等它刷新完：市场源的行是 `fresh`。浏览只读缓存、不联网（输出 14），所以搜之前要有缓存；
 * 从没刷新过的市场源的缓存是空的，这一步不依赖启动时的自动刷新有没有赶上。
 */
async function refreshMarket(page: Page, key: string): Promise<void> {
    await openMarketSources(page);
    await marketRow(page, key).locator("[data-plugin-market-refresh]").click();
    await expect(marketRow(page, key)).toHaveAttribute("data-plugin-market-state", "fresh");
}

async function search(page: Page, query: string): Promise<void> {
    await fieldOf(marketPage(page), "data-plugin-market-search").fill(query);
}

/** 工作台通知栈里“已被 … 封禁”的那一条。 */
const banToast = (page: Page): Locator => page.locator("[data-notification-stack]").filter({hasText: "已被"});

test("从官方市场浏览、搜索并安装（验收 4）：搜到结果，点安装弹确认框写明官方，确认后立即重启，插件出现，详情来源是市场，登记表的来源是市场；再搜它显示已安装", async ({page}) => {
    test.setTimeout(150_000);
    const id = "acme.market-demo";
    const world = await newWorld();
    putOfficial(world, [{id, displayName: "Market Demo", description: "从市场装的演示插件", versions: [{id, version: "1.0.0", displayName: "Market Demo"}]}]);
    const {server, problems} = await openFresh(page, world);

    await openMarketPage(page);
    await refreshMarket(page, "official");
    // 官方行：不能移除，可以停用。菜单要先打开再断言：菜单里有“停用”（证明菜单真的打开了），没有“移除”。
    await openMarketMore(page, "official");
    await expect(page.locator("[data-plugin-market-toggle]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-remove]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="menu"]')).toHaveCount(0);

    await search(page, "market-demo");
    const result = resultOf(page, id);
    await expect(result).toBeVisible();
    await expect(result).toHaveAttribute("data-plugin-market-result-market", "official");
    await expect(result).toContainText("Market Demo");
    await expect(result).toContainText("1.0.0");
    await expect(result.locator("[data-plugin-market-installed], [data-plugin-market-updatable], [data-plugin-market-incompatible]")).toHaveCount(0);

    await result.locator("[data-plugin-market-install]").click();
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    // 确认框写明发布者（插件 id 的前一段）、市场是官方的、装的是 1.0.0；不是第三方。
    await expect(dialog.locator("[data-plugin-confirm-publisher]")).toContainText("acme");
    await expect(dialog).toContainText(OFFICIAL_NAME);
    await expect(dialog).toContainText("1.0.0");
    await expect(dialog.locator("[data-plugin-confirm-market]")).toHaveAttribute("data-plugin-confirm-market", "official");
    await expect(dialog).not.toContainText("第三方");
    await dialog.locator("[data-alert-confirm]").click();
    await expect(dialog).toHaveCount(0);

    const pending = await openPlugin(page, id);
    await expect(pending.locator("[data-plugin-pending='install']")).toBeVisible();
    await expect(pending.locator("[data-plugin-origin='market']")).toBeVisible();
    // 来源记录由服务端得出：市场（索引地址）与包的 sha256；没指定版本，不固定。
    expect((await registry(world))[id]).toMatchObject({pinned: false, origin: {kind: "market", market: world.officialUrl}});
    expect((await registry(world))[id]?.origin.sha256).toMatch(/^[0-9a-f]{64}$/u);

    problems.length = 0;
    await restartNow(page);
    problems.length = 0;

    const running = await openPlugin(page, id);
    await expect(running).toContainText("1.0.0");
    await expect(running.locator("[data-plugin-pending]")).toHaveCount(0);
    await expect(running.locator("[data-plugin-origin='market']")).toContainText(OFFICIAL_NAME);
    expect(await exists(join(world.root, "plugins", id, "1.0.0", "package.json"))).toBe(true);
    expect((await registry(world))[id]).toMatchObject({version: "1.0.0", origin: {kind: "market", market: world.officialUrl}});

    // 已装同版本：结果上写“已安装”，没有安装按钮。重启之后缓存还在，不用再刷新。
    await openMarketPage(page);
    await search(page, "market-demo");
    await expect(resultOf(page, id).locator("[data-plugin-market-installed]")).toBeVisible();
    await expect(resultOf(page, id).locator("[data-plugin-market-install]")).toHaveCount(0);

    await stop(page, server);
    expect(problems).toEqual([]);
});

test("搜不到时写没有结果（验收 4 的浏览部分）：没有匹配的词给 data-plugin-market-empty，不出结果行", async ({page}) => {
    const id = "acme.market-find";
    const world = await newWorld();
    putOfficial(world, [{id, displayName: "Market Find", versions: [{id, version: "1.0.0"}]}]);
    const {server} = await openFresh(page, world);
    await openMarketPage(page);
    await refreshMarket(page, "official");
    await search(page, "market-find");
    await expect(resultOf(page, id)).toBeVisible();
    await expect(page.locator("[data-plugin-market-empty]")).toHaveCount(0);
    await search(page, "没有这样的插件-zzz");
    await expect(page.locator("[data-plugin-market-empty]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-result]")).toHaveCount(0);
    await stop(page, server);
});

test("发布新版本后更新（验收 5 的界面部分）：索引加 1.1.0，检查更新后左栏条目标可更新、详情写新版本，点更新、立即重启后是新版本；市场页上它显示可更新到 1.1.0", async ({page}) => {
    test.setTimeout(150_000);
    const id = "acme.market-upd";
    const world = await newWorld();
    putOfficial(world, [{id, displayName: "Market Upd", versions: [{id, version: "1.0.0", displayName: "Market Upd"}]}]);
    // 先在服务端启动前装好 1.0.0（命令行按 id 装，官方有就装官方的）。
    const installed = await nbook(world, ["plugin", "install", id, "--yes"]);
    expect(installed.status).toBe(0);
    expect((await registry(world))[id]).toMatchObject({version: "1.0.0", pinned: false, origin: {kind: "market", market: world.officialUrl}});
    const {server, problems} = await openFresh(page, world);

    const detail = await openPlugin(page, id);
    await expect(detail).toContainText("1.0.0");
    await expect(detail.locator("[data-plugin-origin='market']")).toBeVisible();
    await expect(page.locator("[data-plugins-checked-at]")).toContainText("还没检查过");
    await expect(railItem(page, id)).not.toHaveAttribute("data-plugin-status", /.+/u);
    await expect(detail.locator("[data-plugin-update]")).toHaveCount(0);

    putOfficial(world, [{id, displayName: "Market Upd", versions: [{id, version: "1.0.0", displayName: "Market Upd"}, {id, version: "1.1.0", displayName: "Market Upd"}]}]);
    // 检查更新先刷新全部启用的市场、再读缓存（输出 5、8）。
    await page.locator("[data-plugins-check]").click();
    await expect(page.locator("[data-plugins-checked-at]")).not.toContainText("还没检查过");
    await expect(railItem(page, id)).toHaveAttribute("data-plugin-status", "update");
    await expect(detail.locator("[data-plugin-update='1.1.0']")).toBeVisible();

    // 市场页的结果同样认得：已装 1.0.0、市场有 1.1.0。
    await openMarketPage(page);
    await search(page, "market-upd");
    await expect(resultOf(page, id).locator("[data-plugin-market-updatable='1.1.0']")).toBeVisible();
    const updated = await openPlugin(page, id);

    // 同一个市场、没有新增服务端代码：不弹确认框，直接装好等重启。
    await updated.locator("[data-plugin-update-run]").click();
    await expect(page.locator("[data-plugins-restart-now]")).toBeVisible();
    await expect(confirmDialog(page)).toHaveCount(0);
    // 提示栏常驻右栏底部，“立即重启”只在有待生效的变化时出现：等到它就是安装已经返回。
    await expect.poll(async () => (await registry(world))[id]?.pendingVersion).toBe("1.1.0");
    expect((await registry(world))[id]).toMatchObject({version: "1.0.0", pendingVersion: "1.1.0", origin: {kind: "market", market: world.officialUrl}});

    problems.length = 0;
    await restartNow(page);
    problems.length = 0;
    const after = await openPlugin(page, id);
    await expect(after).toContainText("1.1.0");
    await expect(after.locator("[data-plugin-update]")).toHaveCount(0);
    await expect(railItem(page, id)).not.toHaveAttribute("data-plugin-status", /.+/u);
    expect((await registry(world))[id]).toMatchObject({version: "1.1.0", origin: {kind: "market"}});
    await stop(page, server);
    expect(problems).toEqual([]);
});

test("封禁（验收 6）：索引加封禁项后在市场页刷新，出现“已被 … 封禁”通知；详情写市场与原因、开关停用，左栏标 banned；通知的立即重启后不加载；去掉封禁、刷新、重启后恢复加载", async ({page}) => {
    test.setTimeout(150_000);
    const id = "acme.market-ban";
    const reason = "插件里有一个远程代码执行漏洞";
    const world = await newWorld();
    const marker = join(world.scratch, "loaded.txt");
    const versions = [{id, version: "1.0.0", displayName: "Market Ban", marker}];
    putOfficial(world, [{id, displayName: "Market Ban", versions}]);
    const installed = await nbook(world, ["plugin", "install", id, "--yes"]);
    expect(installed.status).toBe(0);

    const {server: first, problems} = await openFresh(page, world);
    // 装好的插件有服务端入口，启动时激活一次，往记号文件写一行。
    await expect.poll(() => loadCount(marker)).toBe(1);
    const detail = await openPlugin(page, id);
    await expect(bannedDetail(page, id)).toHaveCount(0);
    await expect(detail.locator("[data-plugin-toggle]")).toBeEnabled();

    await openMarketPage(page);
    await refreshMarket(page, "official");
    putOfficial(world, [{id, displayName: "Market Ban", versions}], [{id, versions: "*", reason}]);
    await openMarketSources(page);
    await marketRow(page, "official").locator("[data-plugin-market-refresh]").click();

    // 刷新出的封禁：窗口开着，服务端推送，窗口马上发通知；动作是“立即重启”。
    const toast = banToast(page);
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("已被");
    await expect(toast).toContainText(OFFICIAL_NAME);
    await expect(toast).toContainText(reason);
    await expect(toast.getByRole("button", {name: "立即重启"})).toBeVisible();

    // 插件页：左栏标 banned 并进“需处理”，详情写市场与原因，开关停用；卸载照常（更多菜单的按钮还能用）。
    await expect(railItem(page, id)).toHaveAttribute("data-plugin-status", "banned");
    await expect(page.locator(`[data-plugin-row="${id}"][data-plugin-group="attention"]`)).toBeVisible();
    const banned = await openPlugin(page, id);
    await expect(bannedDetail(page, id)).toHaveAttribute("data-plugin-banned", "official");
    const banItem = banned.locator("[data-plugin-ban-item='official']");
    await expect(banItem).toBeVisible();
    await expect(banItem).toContainText(reason);
    await expect(banItem).toContainText(OFFICIAL_NAME);
    await expect(banned.locator("[data-plugin-toggle]")).toBeDisabled();
    await expect(banned.locator("[data-plugin-more]")).toBeEnabled();
    // 封禁是启动时才生效的：这一次启动里它还在运行，记号没变。
    expect(await loadCount(marker)).toBe(1);

    // 通知的“立即重启”：窗口回到新进程。重启之后封禁照旧，插件没有加载（启动时的激活早于页面能列出插件，所以此刻记号就是定数）。
    const before = await instanceOf(page);
    await afterRestart(page, before, () => banToast(page).getByRole("button", {name: "立即重启"}).click());
    problems.length = 0;
    await expect(railItem(page, id)).toHaveAttribute("data-plugin-status", "banned");
    const restarted = await openPlugin(page, id);
    await expect(bannedDetail(page, id)).toBeVisible();
    await expect(restarted.locator("[data-plugin-toggle]")).toBeDisabled();
    expect(await loadCount(marker)).toBe(1);
    // 登记表里它还在（封禁不卸载、不改用户的启停）。
    expect((await registry(world))[id]).toMatchObject({version: "1.0.0", origin: {kind: "market"}});

    // 撤销封禁：刷新后封禁标记没了；重启后恢复加载。
    putOfficial(world, [{id, displayName: "Market Ban", versions}]);
    await openMarketPage(page);
    await openMarketSources(page);
    await marketRow(page, "official").locator("[data-plugin-market-refresh]").click();
    // 撤销封禁只改下一次启动的结果（输出 10）：这一次启动里它仍是“重启后没加载”，列表上的封禁标记要重启后才没。
    // 所以这里等刷新写进缓存（缓存里不再有这条封禁），不断言标记消失。
    const cacheFile = join(world.root, "plugin-sources", "markets", "official.json");
    await expect.poll(async () => (await readFile(cacheFile, "utf8")).includes(reason)).toBe(false);
    await stop(page, first);

    const second = await start(world);
    await openPluginsPage(page, second);
    await expect.poll(() => loadCount(marker)).toBe(2);
    const recovered = await openPlugin(page, id);
    await expect(bannedDetail(page, id)).toHaveCount(0);
    await expect(recovered.locator("[data-plugin-toggle]")).toBeEnabled();
    await expect(railItem(page, id)).not.toHaveAttribute("data-plugin-status", "banned");
    await stop(page, second);
    expect(problems).toEqual([]);
});

test("官方索引的签名对不上（验收 11 的界面部分）：刷新后官方行是旧副本并写明签名没通过，缓存里的插件照常搜得到，新索引里的搜不到", async ({page}) => {
    const kept = "acme.signed-kept";
    const injected = "acme.signed-injected";
    const world = await newWorld();
    const first = {id: kept, displayName: "Signed Kept", versions: [{id: kept, version: "1.0.0"}]};
    putOfficial(world, [first]);
    const {server} = await openFresh(page, world);
    await openMarketPage(page);
    await refreshMarket(page, "official");

    world.market.signWithUnknownKey();
    putOfficial(world, [first, {id: injected, displayName: "Signed Injected", versions: [{id: injected, version: "1.0.0"}]}]);
    const row = marketRow(page, "official");
    await openMarketSources(page);
    await row.locator("[data-plugin-market-refresh]").click();
    await expect(row).toHaveAttribute("data-plugin-market-state", "stale");
    await expect(row.locator("[data-plugin-market-state-text]")).toContainText("签名校验没通过");
    await search(page, "signed-kept");
    await expect(resultOf(page, kept)).toBeVisible();
    await search(page, "signed-injected");
    await expect(page.locator("[data-plugin-market-empty]")).toBeVisible();
    await stop(page, server);
});

test("官方市场行（验收 3 的界面部分）：官方行没有移除，有停用", async ({page}) => {
    const world = await newWorld();
    putOfficial(world, []);
    const {server} = await openFresh(page, world);
    await openMarketPage(page);
    await openMarketSources(page);
    const row = marketRow(page, "official");
    await expect(row).toBeVisible();
    await openMarketMore(page, "official");
    await expect(page.locator("[data-plugin-market-toggle]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-remove]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await stop(page, server);
});
    // 官方站的真实地址也经镜像表指到假市场：它真被请求了，这里就看得到。
    world.market.put("/nbook-marketplace.json", marketIndex("trap", []));
    const {server} = await openFresh(page, world);
    await openMarketPage(page);
    await openMarketSources(page);
    const row = marketRow(page, "official");
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-plugin-market-state", "unavailable");
    await openMarketMore(page, "official");
    await expect(page.locator("[data-plugin-market-toggle]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-remove]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    // 页面已经列出了市场源，服务端的启动与第一次读取都完成了；官方站的地址一次也没被请求。
    expect(world.market.requests).toEqual([]);
    await stop(page, server);
});

test("市场源的添加与移除（验收 1 的界面部分）：对话框一打开就有第三方警告；取不到的地址原位报错、框不关、什么都不写；第二个市场添加成功后出现新行、可以搜到它的插件；移除要确认", async ({page}) => {
    const second = "acme.second-demo";
    const world = await newWorld();
    putOfficial(world, [{id: "acme.first-demo", displayName: "First Demo", versions: [{id: "acme.first-demo", version: "1.0.0"}]}]);
    world.market.put("/second.json", marketIndex("second-market", [{
        id: second,
        displayName: "Second Demo",
        versions: [publishVersion(world.market, "second", {id: second, version: "1.0.0", displayName: "Second Demo"})],
    }]));
    const {server} = await openFresh(page, world);
    await openMarketPage(page);
    await refreshMarket(page, "official");
    // 只有一个可用的市场：没有范围选择。
    await expect(page.locator("[data-plugin-market-scope]")).toHaveCount(0);

    await openMarketSources(page);
    await page.locator("[data-plugin-market-add]").click();
    const dialog = page.locator("[data-plugin-market-add-dialog]");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-plugin-market-warning]")).toBeVisible();
    await expect(dialog.locator("[data-plugin-market-warning]")).toContainText("没有经过 NeuroBook 审核");

    // 取不到的地址（镜像到假市场上没有的路径）：错误写在框里，框不关，没有新行，什么都没写。
    const input = fieldOf(dialog, "data-plugin-market-add-input");
    await input.fill("https://market-down.example/nbook-marketplace.json");
    await dialog.locator("[data-plugin-market-add-confirm]").click();
    await expect(dialog.locator("[data-plugin-market-add-error]")).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(page.locator("[data-plugin-market-row]")).toHaveCount(1);
    expect(await addedMarkets(world)).toEqual([]);

    // 换成第二个市场的地址：成功后框关闭，市场源里多一行（key 取索引自报的名字）。
    await input.fill("https://market2.example/second.json");
    await dialog.locator("[data-plugin-market-add-confirm]").click();
    await expect(dialog).toHaveCount(0);
    const row = marketRow(page, "second-market");
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-plugin-market-state", "fresh");
    // 第三方行的菜单只有“移除”，没有“停用”。
    await openMarketMore(page, "second-market");
    await expect(page.locator("[data-plugin-market-remove]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-toggle]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await expect(page.locator("[data-plugin-market-row]")).toHaveCount(2);
    expect(await addedMarkets(world)).toMatchObject([{key: "second-market", url: "https://market2.example/second.json"}]);

    // 两个可用的市场：有范围选择；第三方市场的结果标明市场，安装的确认框写“第三方市场”，取消后什么都不装。
    await expect(page.locator("[data-plugin-market-scope]")).toBeVisible();
    await search(page, "second-demo");
    const result = resultOf(page, second);
    await expect(result).toHaveAttribute("data-plugin-market-result-market", "second-market");
    await result.locator("[data-plugin-market-install]").click();
    await expect(confirmDialog(page).locator("[data-plugin-confirm-market]")).toHaveAttribute("data-plugin-confirm-market", "third-party");
    // 第三方写“第三方市场 · 市场名”；这份索引没有显示名，市场名写 key。
    await expect(confirmDialog(page)).toContainText("第三方市场 · second-market");
    await confirmDialog(page).locator("[data-alert-cancel]").click();
    await expect(confirmDialog(page)).toHaveCount(0);
    expect(await registry(world).catch(() => ({}))).not.toHaveProperty(second);

    // 移除要确认：点“移除”后行还在、文件还在；确认后行没了、文件里也没了。
    await chooseMarketMore(page, "second-market", "remove");
    const removeDialog = page.locator("[data-plugin-market-remove-dialog]");
    await expect(removeDialog).toBeVisible();
    await expect(removeDialog.locator("[data-alert-confirm]")).toBeVisible();
    await expect(removeDialog).toContainText("从它装的插件保留");
    await expect(row).toBeVisible();
    expect(await addedMarkets(world)).toHaveLength(1);
    await removeDialog.locator("[data-alert-confirm]").click();
    await expect(marketRow(page, "second-market")).toHaveCount(0);
    await expect(page.locator("[data-plugin-market-row]")).toHaveCount(1);
    expect(await addedMarkets(world)).toEqual([]);
    expect(await exists(join(world.root, "plugin-sources", "markets", "second-market.json"))).toBe(false);
    await stop(page, server);
});
