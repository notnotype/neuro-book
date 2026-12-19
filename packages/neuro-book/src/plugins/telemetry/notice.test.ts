/**
 * 告知（docs/specs/telemetry/client.md 输出 2、3、4、13）：服务端的 `finishNotice()` 与 `changed`，窗口里的工作台通知什么时候发、点了
 * 与关掉之后写下什么、别的窗口写下之后撤掉。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端遥测、存储与设置文件，窗口经进程内链路走真实的内核远程服务）。窗口里的
 * 通知服务是工作台真实的 `createNotifications`（以 `nbook.workbench` 的身份提供），用户点动作、关掉走它的通知中心（`run`、`remove`
 * 与弹出处的同一套收口）；命令服务是只记 `execute` 的替身（打开设置窗口不在这里测）。写入口是测试的写入口：告知前后关卡都关着，
 * 这里只看关卡报的原因。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {RELOAD_DELAY_MS} from "nbook/plugins/settings/backend/layer-owner";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import type {WindowNotifications} from "nbook/plugins/workbench/web/notifications";
import type {WindowDesktop} from "nbook/shared/host";
import {testTextPort} from "nbook/shared/testing/text-port";

import {descriptor} from "./plugin";
import type {ManifestHistory} from "./backend/manifest-change";
import {TELEMETRY_SECTION, telemetryContract, telemetryNoticeKey, telemetryWindowKey} from "./shared/contracts";
import type {NoticeOutcome, TelemetryNoticeQuery, TelemetryStatus, TelemetryWindowService} from "./shared/contracts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {manifestHistory} from "./testing/manifests";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {TelemetryWorld, TelemetryWorldOptions} from "./testing/world";
import {telemetryWindowPlugin} from "./web/plugin";
import {telemetryText} from "./shared/text";
import {telemetryCatalogs} from "./web/text";

const NOW = new Date(2026, 10, 27, 12, 0, 0).getTime();

let root = "";
let counter = 0;
const ingests: TestIngest[] = [];
const worlds: TelemetryWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "notice");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    for (const ingest of ingests.splice(0)) await ingest.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

/** 开应用：发行构建、地址指向测试的写入口；缺省没有告知记录，版本表取合同包的（`manifests` 给时换成它）。 */
async function open(options: TelemetryWorldOptions & {readonly manifests?: ManifestHistory} = {}): Promise<TelemetryWorld> {
    const {manifests, ...rest} = options;
    counter += 1;
    const clock = new ManualClock();
    clock.advance(NOW);
    const dir = join(root, `app-${String(counter)}`);
    const ingestDir = join(root, `ingest-${String(counter)}`);
    await mkdir(ingestDir, {recursive: true});
    const ingest = startTestIngest(ingestDir, clock);
    ingests.push(ingest);
    const world = await telemetryWorld(dir, clock, {params: {release: true, origin: ingest.origin, random: Math.random, ...(manifests === undefined ? {} : {manifests})}, ...rest});
    worlds.push(world);
    return world;
}

/** 订阅 `changed`，交回收到的载荷（按到达先后）。 */
async function follow(world: TelemetryWorld, id: string): Promise<TelemetryStatus[]> {
    const remote = await world.remoteWindow(id);
    const received: TelemetryStatus[] = [];
    const subscribed = await remote.events.changed.subscribe({}, (status) => void received.push(status));
    if (!subscribed.ok) throw new Error(`changed was not subscribed: ${subscribed.code}`);
    return received;
}

describe("finishNotice 与 changed（服务端）", () => {
    it("向导：先写两个设置、再写告知记录；这次运行的关卡当场放行；订阅的窗口收到新状态", async () => {
        const world = await open({userSettings: {"nbook.telemetry/usage": true}, heartbeat: true});
        const remote = await world.remoteWindow("w1");
        const before = await remote.status({});
        expect(before.ok && before.value.notice).toBe("missing");
        expect(before.ok && before.value.gate.daily.anonymous).toEqual({ok: false, reason: "no-notice"});
        const received = await follow(world, "w2");

        const finished = await remote.finishNotice({where: "wizard", basic: true, usage: false});
        expect(finished).toEqual({ok: true, value: null});
        expect(await world.notice()).toEqual({where: "wizard", at: NOW, manifests: expect.any(Object)});
        expect(world.setting("basic")).toBe(true);
        expect(world.setting("usage")).toBe(false);
        const after = await remote.status({});
        expect(after.ok && after.value.notice).toBe("shown");
        expect(after.ok && after.value.gate.daily.anonymous).toEqual({ok: true});
        expect(after.ok && after.value.gate.heartbeat).toEqual({ok: true});
        await waitUntil("另一个窗口收到告知过了", () => received.some((status) => status.notice === "shown"));
    });

    it("工作台通知：这次运行的关卡报 notice-this-run（隔一次启动，client.md 输出 4）", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        const after = await remote.status({});
        expect(after.ok && after.value.gate.daily.anonymous).toEqual({ok: false, reason: "notice-this-run"});
        expect(after.ok && after.value.gate.heartbeat).toEqual({ok: false, reason: "notice-this-run"});
    });

    it("向导里关了基础统计：写成关，最近一次发送报“已关闭”", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "wizard", basic: false, usage: false})).toEqual({ok: true, value: null});
        expect(world.setting("basic")).toBe(false);
        const status = await remote.status({});
        expect(status.ok && status.value.lastSent).toEqual({state: "off"});
    });

    it("工作台：不动设置；没有记录时写下“在工作台”，已有记录时保留原来那份", async () => {
        const fresh = await open({userSettings: {"nbook.telemetry/usage": true}});
        const remote = await fresh.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await fresh.notice()).toEqual({where: "workbench", at: NOW, manifests: expect.any(Object)});
        expect(fresh.setting("usage")).toBe(true);

        const seen = await open({noticeBeforeStart: NOTICE});
        const again = await seen.remoteWindow("w1");
        expect(await again.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await seen.notice()).toEqual(NOTICE);
    });

    it("向导没带两个开关：拒绝为 choices-missing，什么也不写", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        const result = await remote.finishNotice({where: "wizard", basic: true});
        expect(result.ok).toBe(false);
        expect(!result.ok && result.code).toBe("choices-missing");
        expect(await world.notice()).toBeNull();
    });

    it("设置写不进去：失败为 settings-unwritable（带哪一项与原因），不写告知记录，状态仍是没告知", async () => {
        const world = await open();
        await writeFile(world.settings.userFile, "{\"nbook.telemetry/basic\": ");
        // 外部改了文件，设置的拥有者在合并窗口之后才重读：推着时钟等。
        await waitUntil("服务端看到用户层坏了", () => {
            world.clock.advance(RELOAD_DELAY_MS);
            return world.userLayer() === "invalid";
        });
        const remote = await world.remoteWindow("w1");
        const result = await remote.finishNotice({where: "wizard", basic: true, usage: true});
        expect(result.ok).toBe(false);
        expect(!result.ok && result.code).toBe("settings-unwritable");
        expect(!result.ok && result.detail).toEqual({setting: "basic", code: "layer-invalid"});
        expect(await world.notice()).toBeNull();
        const status = await remote.status({});
        expect(status.ok && status.value.notice).toBe("missing");
    });

    it("三个设置变了也推 changed", async () => {
        const world = await open({noticeBeforeStart: NOTICE});
        const received = await follow(world, "w1");
        await world.setSetting("basic", false);
        await waitUntil("收到基础统计关了", () => received.some((status) => status.lastSent.state === "off"));
    });

    it("环境变量关掉了遥测：状态报 off，最近一次发送报环境变量", async () => {
        const world = await open({env: {NBOOK_TELEMETRY: "off"}});
        const remote = await world.remoteWindow("w1");
        const status = await remote.status({});
        expect(status.ok && status.value.notice).toBe("off");
        expect(status.ok && status.value.lastSent).toEqual({state: "env-off"});
    });
});

interface NoticeWindow {
    readonly notifications: WindowNotifications;
    /** 命令服务收到的 `execute`。 */
    readonly executed: Array<[string, unknown]>;
    readonly service: TelemetryWindowService;
    /** 同一个窗口里测试页拿到的遥测远程合同（与告知入口走同一条链路）。 */
    readonly remote: RemoteUse<typeof telemetryContract>;
}

const DESKTOP: WindowDesktop = {
    available: true,
    reportSettings: () => undefined,
    facts: () => null,
    onFacts: () => () => undefined,
    onUpdateOutcome: () => () => undefined,
    openStateRoot: () => undefined,
    onLink: () => () => undefined,
};

/**
 * 起一个装着遥测窗口定义的窗口，另装工作台的通知服务（真实实现）、只记 `execute` 的命令服务，和一个拿到遥测窗口服务的测试页。
 * `desktop` 为 true 时窗口里有桌面壳；`tap` 给出时包住窗口的链路。首次引导（`nbook.onboarding`）在每个窗口里都会向遥测报结果，
 * 所以没有桌面壳时窗口建好就报“引导不会打开”；要测“引导还没报”的用例传 `guide: "pending"`，自己调 `noticeSettled`。
 */
async function noticeWindow(world: TelemetryWorld, id: string, options: {readonly desktop?: boolean; readonly guide?: "pending"; readonly tap?: LinkTap} = {}): Promise<NoticeWindow> {
    const notifications = createNotifications(() => undefined, testTextPort("zh-CN", {"nbook.telemetry": telemetryCatalogs}));
    const executed: Array<[string, unknown]> = [];
    const commands = {execute: async (command: string, args?: unknown) => {
        executed.push([command, args]);
        return {ok: true, value: undefined};
    }} as Pick<CommandService, "execute">;
    let service: TelemetryWindowService | null = null;
    let remote: RemoteUse<typeof telemetryContract> | null = null;
    const workbench: PluginDefinition = {id: "nbook.workbench", entries: [defineEntry({id: "notifications", location: "browser", activationEvents: ["onStartup"], provides: [notificationsKey], activate: () => ({services: [provideService(notificationsKey, notifications)]})})]};
    // 遥测只调 `execute`；替身只实现它，按服务键的类型交出。
    const commandPlugin: PluginDefinition = {id: "nbook.commands", entries: [defineEntry({id: "service", location: "browser", activationEvents: ["onStartup"], provides: [commandServiceKey], activate: () => ({services: [provideService(commandServiceKey, commands as CommandService)]})})]};
    const probe: PluginDefinition = {id: `test.probe-${id}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: telemetryWindowKey}], activate: (context) => {
        service = context.services.require(telemetryWindowKey);
        remote = context.remote.use(telemetryContract);
        return {};
    }})]};
    await world.settings.window(id, [workbench, commandPlugin, definitionAt("browser", descriptor, telemetryWindowPlugin), probe], {bound: false, ...(options.desktop === true ? {desktop: DESKTOP} : {}), ...(options.tap === undefined ? {} : {wrapLink: options.tap.wrap})});
    // 赋值在激活回调里，类型检查看不到，按声明的类型读。
    const captured = service as TelemetryWindowService | null;
    const capturedRemote = remote as RemoteUse<typeof telemetryContract> | null;
    if (captured === null || capturedRemote === null) throw new Error("the probe did not get the telemetry window service");
    if (options.desktop !== true && options.guide !== "pending") captured.noticeSettled("wizard-will-not-open");
    return {notifications, executed, service: captured, remote: capturedRemote};
}

const entries = (window: NoticeWindow) => window.notifications.center.entries.value;

/** 等窗口第一次读完状态：`wizardStep()` 等它。之后没发的通知就是不会发（发不发在读到状态时同步决定）。 */
async function read(window: NoticeWindow): Promise<void> {
    await window.service.wizardStep();
}

describe("工作台告知（窗口）", () => {
    it("浏览器里没有告知记录：发一条常驻的通知；点“打开设置”打开设置窗口的“隐私”，并写下“在工作台”", async () => {
        const world = await open();
        const window = await noticeWindow(world, "w1");
        await waitUntil("发了通知", () => entries(window).length === 1);
        const [entry] = entries(window);
        expect(entry!.tone).toBe("info");
        expect(entry!.action).toBeDefined();
        window.notifications.center.run(entry!.id);
        await waitUntil("写下了告知记录", async () => (await world.notice()) !== null);
        expect(await world.notice()).toEqual({where: "workbench", at: NOW, manifests: expect.any(Object)});
        expect(window.executed).toEqual([[OPEN_SETTINGS_COMMAND, {section: TELEMETRY_SECTION}]]);
        expect(entries(window)).toHaveLength(0);
    });

    it("用户关掉通知：同样写下告知记录，不打开设置", async () => {
        const world = await open();
        const window = await noticeWindow(world, "w1");
        await waitUntil("发了通知", () => entries(window).length === 1);
        window.notifications.center.remove(entries(window)[0]!.id);
        await waitUntil("写下了告知记录", async () => (await world.notice()) !== null);
        expect(window.executed).toEqual([]);
    });

    it("一个窗口里点掉了：别的窗口里那条随之撤掉", async () => {
        const world = await open();
        const a = await noticeWindow(world, "a");
        const b = await noticeWindow(world, "b");
        await waitUntil("两个窗口都发了", () => entries(a).length === 1 && entries(b).length === 1);
        a.notifications.center.run(entries(a)[0]!.id);
        await waitUntil("另一个窗口里撤掉", () => entries(b).length === 0);
        expect(b.executed).toEqual([]);
    });

    it("已经告知过、或环境变量关掉了遥测：不发；关掉了时向导不加那一步", async () => {
        const seen = await open({noticeBeforeStart: NOTICE});
        const shown = await noticeWindow(seen, "w1");
        await read(shown);
        expect(entries(shown)).toHaveLength(0);

        const off = await open({env: {NBOOK_TELEMETRY: "off"}});
        const window = await noticeWindow(off, "w1", {desktop: true});
        expect(await window.service.wizardStep()).toBeNull();
        window.service.noticeSettled("wizard-will-not-open");
        expect(entries(window)).toHaveLength(0);
    });

    it("桌面与浏览器都等引导报结果：报之前不发；经过了那一步不发，不会打开或关掉时没经过才发", async () => {
        const cases: Array<[NoticeOutcome, number]> = [["wizard-showed-notice", 0], ["wizard-will-not-open", 1], ["wizard-closed-without-notice", 1]];
        for (const desktop of [true, false]) {
            for (const [outcome, expected] of cases) {
                const world = await open();
                const window = await noticeWindow(world, "w1", {desktop, guide: "pending"});
                expect(await window.service.wizardStep()).not.toBeNull();
                expect(entries(window)).toHaveLength(0);
                window.service.noticeSettled(outcome);
                expect(entries(window).length, `${desktop ? "桌面" : "浏览器"} ${outcome}`).toBe(expected);
            }
        }
    });

    it("告知过了只进不退：先收到“告知过”，更早发出的读晚到、说“没告知”，向导报没告知也不发", async () => {
        const world = await open();
        const tap = createLinkTap();
        // 扣住告知入口激活时那一次 `status()` 的回复（回应里是“没告知”）。
        const held = tap.hold((request) => request.contract === telemetryContract.id && request.method === "status");
        const window = await noticeWindow(world, "w1", {desktop: true, tap});
        await held.arrived;
        const other = await world.remoteWindow("w2");
        expect(await other.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        // 同一条链路上再读一次：服务端先推的 `changed`（告知过）先于这次回复到达窗口。
        const fresh = await window.remote.status({});
        expect(fresh.ok && fresh.value.notice).toBe("shown");
        held.release();
        await read(window);
        window.service.noticeSettled("wizard-closed-without-notice");
        expect(entries(window)).toHaveLength(0);
    });
});

describe("再次告知（窗口，输出 14）", () => {
    it("浏览器里使用档新增了字段：发“发送的内容有变化”；关掉之后记录改成最新版本，不打开设置", async () => {
        const world = await open({noticeBeforeStart: NOTICE, userSettings: {"nbook.telemetry/usage": true}, manifests: manifestHistory({usage: ["fields"]})});
        const window = await noticeWindow(world, "w1");
        await waitUntil("发了通知", () => entries(window).length === 1);
        const [entry] = entries(window);
        expect(entry!.title).toEqual(telemetryText("notice.renotice.changed"));
        expect(entry!.message).toEqual(telemetryText("notice.renotice.fields.usage"));
        expect(entry!.action).toBeDefined();
        window.notifications.center.remove(entry!.id);
        await waitUntil("记录改成最新版本", async () => (await world.notice())?.manifests.usage === LATEST_USAGE_MANIFEST.version + 1);
        expect(await world.notice()).toEqual({where: "workbench", at: NOW, manifests: {anonymous: LATEST_ANONYMOUS_MANIFEST.version, usage: LATEST_USAGE_MANIFEST.version + 1}});
        expect(window.executed).toEqual([]);
        const status = await window.remote.status({});
        expect(status.ok && status.value.renotice).toBeNull();
        expect(status.ok && status.value.gate.daily.usage).not.toEqual({ok: false, reason: "manifest-paused"});
    });

    it("桌面里两种同时成立：向导报“不会打开”之后只发使用统计关闭的那一条；点“打开设置”打开隐私页并写下最新版本", async () => {
        const world = await open({noticeBeforeStart: NOTICE, userSettings: {"nbook.telemetry/usage": true}, manifests: manifestHistory({anonymous: ["fields"], usage: ["category"]})});
        const window = await noticeWindow(world, "w1", {desktop: true});
        await read(window);
        expect(entries(window)).toHaveLength(0);
        window.service.noticeSettled("wizard-will-not-open");
        expect(entries(window)).toHaveLength(1);
        const [entry] = entries(window);
        expect(entry!.title).toEqual(telemetryText("notice.renotice.category.title"));
        expect(entry!.message).toEqual(telemetryText("notice.renotice.category.message"));
        window.notifications.center.run(entry!.id);
        await waitUntil("记录改成最新版本", async () => (await world.notice())?.manifests.anonymous === LATEST_ANONYMOUS_MANIFEST.version + 1);
        expect(await world.notice()).toEqual({where: "workbench", at: NOW, manifests: {anonymous: LATEST_ANONYMOUS_MANIFEST.version + 1, usage: LATEST_USAGE_MANIFEST.version + 1}});
        expect(window.executed).toEqual([[OPEN_SETTINGS_COMMAND, {section: TELEMETRY_SECTION}]]);
        expect(entries(window)).toHaveLength(0);
    });

    it("一个窗口里点掉了再次告知：别的窗口里那条随之撤掉", async () => {
        const world = await open({noticeBeforeStart: NOTICE, manifests: manifestHistory({anonymous: ["fields"]})});
        const a = await noticeWindow(world, "a");
        const b = await noticeWindow(world, "b");
        await waitUntil("两个窗口都发了", () => entries(a).length === 1 && entries(b).length === 1);
        expect(entries(b)[0]!.message).toEqual(telemetryText("notice.renotice.fields.anonymous"));
        a.notifications.center.run(entries(a)[0]!.id);
        await waitUntil("另一个窗口里撤掉", () => entries(b).length === 0);
    });

    it("只对开着的档：使用统计从没开过时使用档新增类别不发；这一页里打开使用统计，随即发使用档的那一条", async () => {
        const world = await open({noticeBeforeStart: NOTICE, manifests: manifestHistory({usage: ["category"]})});
        const window = await noticeWindow(world, "w1");
        await read(window);
        expect(entries(window)).toHaveLength(0);
        await world.setSetting("usage", true);
        await waitUntil("打开之后发了通知", () => entries(window).length === 1);
        expect(entries(window)[0]!.title).toEqual(telemetryText("notice.renotice.changed"));
        expect(entries(window)[0]!.message).toEqual(telemetryText("notice.renotice.fields.usage"));
    });

    it("只对开着的档：基础统计关着时匿名档新增字段不发；这一页里打开基础统计，随即发匿名档的那一条", async () => {
        const world = await open({noticeBeforeStart: NOTICE, userSettings: {"nbook.telemetry/basic": false}, manifests: manifestHistory({anonymous: ["fields"]})});
        const window = await noticeWindow(world, "w1");
        await read(window);
        expect(entries(window)).toHaveLength(0);
        await world.setSetting("basic", true);
        await waitUntil("打开之后发了通知", () => entries(window).length === 1);
        expect(entries(window)[0]!.message).toEqual(telemetryText("notice.renotice.fields.anonymous"));
    });

    it("开着的那条换了种类：匿名档那条还开着时打开使用统计（使用档也新增了字段），换成两档都有的一条", async () => {
        const world = await open({noticeBeforeStart: NOTICE, manifests: manifestHistory({anonymous: ["fields"], usage: ["fields"]})});
        const window = await noticeWindow(world, "w1");
        await waitUntil("发了匿名档的那一条", () => entries(window).length === 1);
        expect(entries(window)[0]!.message).toEqual(telemetryText("notice.renotice.fields.anonymous"));
        await world.setSetting("usage", true);
        const both = telemetryText("notice.renotice.fields.both");
        await waitUntil("换成两档的那一条", () => entries(window).length === 1 && Bun.deepEquals(entries(window)[0]!.message, both));
        expect(await world.notice()).toEqual(NOTICE);
    });

    it("记录的版本只升不降：别的窗口改成最新版本之后，更早发出、带着旧版本的读晚到，不发再次告知", async () => {
        const world = await open({noticeBeforeStart: NOTICE, manifests: manifestHistory({anonymous: ["fields"]})});
        const tap = createLinkTap();
        // 扣住告知入口激活时那一次 `status()` 的回复（回应里记录还是旧版本、要再次告知匿名档）。
        const held = tap.hold((request) => request.contract === telemetryContract.id && request.method === "status");
        const window = await noticeWindow(world, "w1", {tap});
        await held.arrived;
        const other = await world.remoteWindow("w2");
        expect(await other.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        // 同一条链路上再读一次：服务端先推的 `changed`（最新版本、不再告知）先于这次回复到达窗口。
        const fresh = await window.remote.status({});
        expect(fresh.ok && fresh.value.renotice).toBeNull();
        held.release();
        await read(window);
        expect(entries(window)).toHaveLength(0);
    });
});

describe("告知的只读查询（client.md“边界与兼容”）", () => {
    /** 以另一个服务端插件的身份取遥测的只读查询；遥测之后激活，软依赖。 */
    function queryProbe(): {readonly plugin: PluginDefinition; readonly query: () => TelemetryNoticeQuery} {
        let query: TelemetryNoticeQuery | null = null;
        const plugin: PluginDefinition = {id: "test.notice-query", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: telemetryNoticeKey, required: false}],
            activate: async (context) => {
                const resolved = await context.services.resolve(telemetryNoticeKey, {signal: context.signal});
                if (resolved.status !== "resolved") throw new Error(`the notice query did not resolve: ${resolved.status}`);
                query = resolved.instance;
                return {};
            },
        })]};
        return {plugin, query: () => {
            if (query === null) throw new Error("the probe did not activate");
            return query;
        }};
    }

    async function openWith(dir: string, options: TelemetryWorldOptions = {}): Promise<TelemetryNoticeQuery> {
        const clock = new ManualClock();
        clock.advance(NOW);
        const probe = queryProbe();
        const world = await telemetryWorld(dir, clock, {params: {release: true, origin: "", random: Math.random}, serverPlugins: [probe.plugin], ...options});
        worlds.push(world);
        return probe.query();
    }

    it("激活之前就有告知记录：为真", async () => {
        counter += 1;
        const query = await openWith(join(root, `query-${String(counter)}`), {noticeBeforeStart: NOTICE});
        expect(query.noticeWrittenBeforeRun()).toBe(true);
    });

    it("没有记录：为假；这次运行里写下之后仍为假；重启之后为真", async () => {
        counter += 1;
        const dir = join(root, `query-${String(counter)}`);
        const query = await openWith(dir);
        expect(query.noticeWrittenBeforeRun()).toBe(false);
        const world = worlds.at(-1)!;
        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await world.notice()).not.toBeNull();
        expect(query.noticeWrittenBeforeRun()).toBe(false);
        worlds.pop();
        await world.close();

        const reopened = await openWith(dir);
        expect(reopened.noticeWrittenBeforeRun()).toBe(true);
    });
});
