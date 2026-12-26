/**
 * 首次引导的宿主（web/onboarding.ts，docs/specs/onboarding/first-run.md）。记录走真实的存储场地：服务端实例装 Storage 与一个
 * `nbook.onboarding` 的写者，浏览器窗口里激活引导的宿主，帧经 JSON 编解码。配置服务、命令、账号、桌面与遥测是照合同写的替身：
 * 配置服务的 `get`、`inspect` 是响应式的（与真实实例一样在 computed 里重新求值），命令与写入的结果由用例给；遥测交出的那一步
 * 也是照合同（`TelemetryWizardStep`、`OnboardingTelemetry`）写的替身：`commit()` 的结果由用例给，报给遥测的结果按顺序记下。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {reactive, ref, shallowRef} from "vue";
import {Type} from "typebox";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AccountView, AccountWindowService} from "nbook/plugins/account/shared/contracts";
import type {DesktopOnboarding, DesktopOnboardingView} from "nbook/plugins/desktop/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";
import type {NoticeOutcome, WizardStepCommit} from "nbook/plugins/telemetry/shared/contracts";
import telemetryEnUS from "nbook/plugins/telemetry/locales/en-US.json";
import telemetryZhCN from "nbook/plugins/telemetry/locales/zh-CN.json";
import type {SettingDefinition, SettingsService, SettingWriteResult} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";
import {ONBOARDING_PLUGIN} from "./shared/contracts";
import type {ConnectAi, ConnectView} from "./web/connect-ai";
import {createOnboarding, ONBOARDING_RECORD, onboardingMessageText, onboardingStore} from "./web/onboarding";
import type {Onboarding, OnboardingOptions, OnboardingTelemetry} from "./web/onboarding";

let tmp = "";
let counter = 0;
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-onboarding", "host");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 配置服务的替身：值与用户层状态都在响应式对象里；`update` 的结果由 `failNext` 给，成功时改值。 */
function fakeSettings() {
    const values = reactive<Record<string, unknown>>({});
    const layer = ref<"ok" | "unavailable" | "invalid">("ok");
    let nextWrite: SettingWriteResult = {ok: true} as SettingWriteResult;
    const writes: Array<[string, unknown]> = [];
    const service = {
        get: (setting: SettingDefinition<unknown>) => (setting.key in values ? values[setting.key] : setting.declaration.default),
        inspect: () => ({user: {status: layer.value}}),
        update: async (setting: SettingDefinition<unknown>, value: unknown) => {
            writes.push([setting.key, value]);
            if (nextWrite.ok) values[setting.key] = value;
            return nextWrite;
        },
    } as unknown as SettingsService;
    return {service, values, layer, writes, failNext(result: SettingWriteResult) {
        nextWrite = result;
    }};
}

/** 一步一步按“下一步”走到第 `target` 步；收尾前的步都不等写入。 */
async function walkTo(h: Pick<Harness, "onboarding">, target: number): Promise<void> {
    await waitUntil("打开", () => h.onboarding.view.value.open);
    while (h.onboarding.view.value.step < target) {
        const before = h.onboarding.view.value.step;
        h.onboarding.next();
        await waitUntil(`离开第 ${String(before)} 步`, () => h.onboarding.view.value.step > before);
    }
}

/** 桌面收尾服务的替身：`commit()` 挂着，等用例 `settle`。 */
function fakeDesktop() {
    const view = ref<DesktopOnboardingView>({options: {desktopShortcut: true, terminalCommand: true, openAtLogin: false, tray: false}, shownOptions: ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"], places: {stateRoot: "/state", library: null}, libraryMissing: false, message: null});
    const commits: Array<(result: {ok: boolean}) => void> = [];
    const begun: boolean[] = [];
    let loaded = 0;
    const service: DesktopOnboarding = {
        available: true,
        view,
        begin: (firstLaunch) => void begun.push(firstLaunch),
        loadPlaces: async () => {
            loaded += 1;
        },
        change: (key, value) => {
            view.value = {...view.value, options: {...view.value.options, [key]: value}};
        },
        commit: () => new Promise((resolve) => commits.push(resolve)),
        openPlace: () => undefined,
    };
    return {service, view, commits, begun, loaded: () => loaded};
}

/** 遥测交出的那一步：`commit()` 挂着，等用例 `settle`；`reset()` 的次数与报给遥测的结果按顺序记下。 */
function fakeTelemetry(options: {readonly step?: boolean} = {}) {
    const commits: Array<(result: WizardStepCommit) => void> = [];
    const outcomes: NoticeOutcome[] = [];
    let resets = 0;
    const telemetry: OnboardingTelemetry = {
        step: options.step === false ? null : {
            load: async () => ({}),
            reset: () => {
                resets += 1;
            },
            commit: () => new Promise<WizardStepCommit>((resolve) => commits.push(resolve)),
        },
        noticeSettled: (outcome) => void outcomes.push(outcome),
    };
    return {telemetry, commits, outcomes, resets: () => resets};
}

/** 账号窗口服务的替身：状态由用例改，`skip` 记下。 */
function fakeAccount(phase: "signed-out" | "pending" | "signed-in" | "expired" = "signed-out") {
    const view = shallowRef<AccountView>({
        status: {phase, configured: true, skipped: false, account: phase === "signed-in" ? {sub: "u", username: "lin", name: "林夕"} : null, expiresAt: null, lastError: null, quota: null},
        unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null,
    });
    const skips: boolean[] = [];
    let cancels = 0;
    const cancel = async (): Promise<void> => void (cancels += 1);
    const service: AccountWindowService = {view, refresh: async () => undefined, login: async () => undefined, cancel, logout: async () => undefined, skip: async (value) => void skips.push(value)};
    return {service, skips, cancels: () => cancels};
}

/** 连接 AI 流程的替身：只有宿主读的那几项。 */
function fakeConnect() {
    const view = shallowRef<ConnectView>({mode: "choose", provider: null, secret: "", name: "", address: "", phase: "idle", failure: null, connected: null});
    const everConnected = shallowRef(false);
    let left = 0;
    const connect = {view, everConnected, leave: () => {
        left += 1;
    }} as unknown as ConnectAi;
    return {connect, everConnected, left: () => left};
}

interface Harness {
    readonly onboarding: Onboarding;
    readonly settings: ReturnType<typeof fakeSettings>;
    readonly commands: Array<{readonly id: string; readonly args: unknown; settle(result: {ok: true; value: undefined} | {ok: false; code: string; reason: string}): void}>;
    readonly reports: string[];
    readonly server: () => StorageService;
    /** 记录读到了（不论有没有）：用来证明“没打开”不是因为还没读完。 */
    readonly ready: () => boolean;
    readonly failure: () => string | null;
    readonly desktop: ReturnType<typeof fakeDesktop>;
    readonly account: ReturnType<typeof fakeAccount>;
    readonly connect: ReturnType<typeof fakeConnect>;
}

/** 起场地：服务端有 `nbook.onboarding` 的写者（另一个窗口或进程写记录用），浏览器窗口里激活引导的宿主。 */
async function harness(options: {readonly before?: (server: StorageService) => Promise<void>; readonly layer?: "ok" | "unavailable"; readonly auto?: boolean; readonly desktop?: boolean; readonly telemetry?: OnboardingTelemetry; readonly account?: ReturnType<typeof fakeAccount>} = {}): Promise<Harness> {
    counter += 1;
    let serverStorage: StorageService | null = null;
    const writer: PluginDefinition = {id: ONBOARDING_PLUGIN, entries: [{id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: storageKey}], activate: (context) => {
        serverStorage = context.services.require(storageKey);
        return {};
    }}]};
    const world = await storageWorld(join(tmp, `case-${String(counter)}`), [writer]);
    worlds.push(world);
    if (options.before !== undefined) await options.before(serverStorage!);
    const settings = fakeSettings();
    settings.layer.value = options.layer ?? "ok";
    const desktop = fakeDesktop();
    const account = options.account ?? fakeAccount();
    const connect = fakeConnect();
    const commands: Harness["commands"] = [];
    const reports: string[] = [];
    let onboarding: Onboarding | null = null;
    let ready = (): boolean => false;
    let failure = (): string | null => null;
    const plugin: PluginDefinition = {id: ONBOARDING_PLUGIN, entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: diagnosticsKey}, {key: storageKey}], activate: (context) => {
        const store = onboardingStore.create(context, {storage: context.services.require(storageKey), diagnostics: context.services.require(diagnosticsKey)});
        ready = () => store.state.seen.ready;
        failure = () => store.state.seen.failure;
        const host: OnboardingOptions = {
            settings: settings.service,
            commands: {execute: (id, args) => new Promise((resolve) => commands.push({id, args, settle: resolve as never}))},
            store,
            themes: {value: []} as never,
            locales: [{value: "zh-CN", label: "简体中文"}],
            systemDark: ref(false),
            auto: options.auto ?? true,
            now: () => Date.UTC(2026, 10, 18, 12, 0, 0),
            report: (event) => void reports.push(event),
            account: account.service,
            connect: connect.connect,
            desktop: options.desktop === false ? null : desktop.service,
            ...(options.telemetry === undefined ? {} : {telemetry: options.telemetry}),
        };
        onboarding = createOnboarding(host);
        return {};
    }}]};
    await world.window("browser-a", "profile-1", [plugin]);
    await waitUntil("宿主激活", () => onboarding !== null);
    return {onboarding: onboarding!, settings, commands, reports, server: () => serverStorage!, ready: () => ready(), failure: () => failure(), desktop, account, connect};
}

async function recordOf(storage: StorageService): Promise<unknown> {
    const opened = await storage.open(ONBOARDING_RECORD);
    if (!opened.ok) throw new Error(opened.code);
    const snapshot = await opened.handle.read();
    return snapshot.status === "ok" ? snapshot.value : snapshot.status;
}

/** 记录已有（看过引导）：服务端先写一份。 */
async function seenBefore(server: StorageService): Promise<void> {
    const opened = await server.open(ONBOARDING_RECORD);
    if (opened.ok) await opened.handle.save({at: "2026-01-01T00:00:00.000Z"}, {expect: null});
}

describe("什么时候打开", () => {
    it("没有记录、用户层可用：打开在第一步，五步；关掉写记录（看过的时刻取时钟）", async () => {
        const h = await harness();
        await waitUntil("打开", () => h.onboarding.view.value.open);
        expect(h.onboarding.view.value.step).toBe(1);
        expect(h.onboarding.view.value.steps).toEqual(["appearance", "account", "preferences", "ai", "finish"]);
        h.onboarding.close();
        expect(h.onboarding.view.value.open).toBe(false);
        await waitUntil("记录落盘", async () => (await recordOf(h.server())) !== "missing");
        expect(await recordOf(h.server())).toEqual({at: "2026-11-18T12:00:00.000Z"});
    });

    it("用户层还不可用时等，变可用后才打开", async () => {
        const h = await harness({layer: "unavailable"});
        await waitUntil("记录读到了", () => h.ready());
        expect(h.onboarding.view.value.open).toBe(false);
        h.settings.layer.value = "ok";
        await waitUntil("打开", () => h.onboarding.view.value.open);
    });

    it("环境关掉自动弹出：不打开，报“不会打开”；命令照样能打开", async () => {
        const t = fakeTelemetry();
        const h = await harness({auto: false, telemetry: t.telemetry});
        await waitUntil("记录读到了", () => h.ready());
        expect(h.onboarding.view.value.open).toBe(false);
        expect(t.outcomes).toEqual(["wizard-will-not-open"]);
        h.onboarding.show();
        expect(h.onboarding.view.value.open).toBe(true);
    });

    it("已有记录：不打开；另一个窗口写了记录：这一页开着的引导关掉", async () => {
        const seen = await harness({before: seenBefore});
        await waitUntil("记录读到了", () => seen.ready());
        expect(seen.onboarding.view.value.open).toBe(false);

        const h = await harness();
        await waitUntil("打开", () => h.onboarding.view.value.open);
        const opened = await h.server().open(ONBOARDING_RECORD);
        if (!opened.ok) throw new Error(opened.code);
        await opened.handle.save({at: "2026-11-18T13:00:00.000Z"}, {expect: null});
        await waitUntil("随之关掉", () => !h.onboarding.view.value.open);
    });

    it("记录打不开或读不出：等，不打开（同一键在服务端以另一版定义登记过，存储拒绝成 definition-conflict）", async () => {
        const h = await harness({before: async (server) => {
            const newer = defineRecord({key: "onboarding", scope: "user", locality: "shared", version: 2, schema: Type.Object({at: Type.String()}, {additionalProperties: false})});
            const opened = await server.open(newer);
            if (opened.ok) await opened.handle.save({at: "2027-01-01T00:00:00.000Z"}, {expect: null});
        }});
        await waitUntil("读过了", () => h.ready() || h.failure() !== null);
        expect(h.failure()).toBe("definition-conflict");
        expect(h.onboarding.view.value.open).toBe(false);
    });

    it("命令打开不看记录；已开着时什么也不做（不回到第一步）", async () => {
        const h = await harness({before: seenBefore});
        h.onboarding.show();
        expect(h.onboarding.view.value.open).toBe(true);
        h.onboarding.next();
        h.onboarding.show();
        expect(h.onboarding.view.value.step).toBe(2);
    });

    it("命令重开的引导再关：已有记录不重写", async () => {
        const h = await harness();
        await waitUntil("打开", () => h.onboarding.view.value.open);
        h.onboarding.close();
        await waitUntil("记录落盘", async () => (await recordOf(h.server())) !== "missing");
        const opened = await h.server().open(ONBOARDING_RECORD);
        if (!opened.ok) throw new Error(opened.code);
        const before = await opened.handle.read();
        h.onboarding.show();
        h.onboarding.close();
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
        expect(await opened.handle.read()).toEqual(before);
    });

    it("打开时告诉桌面“是不是首次启动”、让连接流程回到三张卡片；命令重开不是首次启动", async () => {
        const h = await harness();
        await waitUntil("打开", () => h.onboarding.view.value.open);
        expect(h.desktop.begun).toEqual([true]);
        expect(h.connect.left()).toBe(1);
        h.onboarding.close();
        h.onboarding.show();
        expect(h.desktop.begun).toEqual([true, false]);
    });
});

describe("值的写入", () => {
    it("主题经切换命令写；快速点了两张卡片时显示后点的那张，先完成的那次不抹掉后一次的在途值", async () => {
        const h = await harness();
        // 引导打开时会清掉状态行：先等它打开，再点。
        await waitUntil("打开", () => h.onboarding.view.value.open);
        h.onboarding.change({key: "theme", value: "macos"});
        h.onboarding.change({key: "theme", value: "eye-green"});
        expect(h.commands.map((command) => [command.id, command.args])).toEqual([["nbook.settings.switch-theme", {theme: "macos"}], ["nbook.settings.switch-theme", {theme: "eye-green"}]]);
        expect(h.onboarding.view.value.theme).toBe("eye-green");
        h.settings.values["nbook.workbench/theme"] = "macos";
        h.commands[0]!.settle({ok: true, value: undefined});
        // 让第一次的结算跑完（几个微任务），再看在途值还在。
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
        expect(h.onboarding.view.value.theme).toBe("eye-green");
        h.settings.values["nbook.workbench/theme"] = "eye-green";
        h.commands[1]!.settle({ok: true, value: undefined});
        await waitUntil("在途值清掉、显示配置服务的值", () => h.onboarding.view.value.theme === "eye-green" && h.onboarding.view.value.message === null);
    });

    it("命令失败：回到配置服务的值，状态行说没改成", async () => {
        const h = await harness();
        // 引导打开时会清掉状态行：先等它打开，再点。
        await waitUntil("打开", () => h.onboarding.view.value.open);
        h.onboarding.change({key: "appearance", value: "dark"});
        expect(h.onboarding.view.value.appearance).toBe("dark");
        h.commands[0]!.settle({ok: false, code: "execution-error", reason: "配置写入失败"});
        await waitUntil("失败结算", () => h.onboarding.view.value.message !== null);
        expect(h.onboarding.view.value.appearance).toBe("light");
        expect(h.onboarding.view.value.message).toEqual({kind: "not-saved", item: "appearance", cause: null});
    });

    it("语言经切换命令写", async () => {
        const h = await harness();
        // 引导打开时会清掉状态行：先等它打开，再点。
        await waitUntil("打开", () => h.onboarding.view.value.open);
        h.onboarding.change({key: "locale", value: "en-US"});
        expect(h.commands.map((command) => [command.id, command.args])).toEqual([["nbook.settings.switch-locale", {locale: "en-US"}]]);
        expect(h.onboarding.view.value.locale).toBe("en-US");
    });

    it("工作台模式与 AI 辅助程度直接写本插件的用户层设置；缺省场景模式与轻量协作；写入失败回到原值并说明", async () => {
        const h = await harness();
        // 引导打开时会清掉状态行：先等它打开，再点。
        await waitUntil("打开", () => h.onboarding.view.value.open);
        expect(h.onboarding.view.value.defaultMode).toBe("scene");
        expect(h.onboarding.view.value.aiAssist).toBe("light");
        h.onboarding.change({key: "defaultMode", value: "ide"});
        await waitUntil("写了模式", () => h.settings.writes.length === 1);
        expect(h.settings.writes[0]).toEqual(["nbook.onboarding/defaultMode", "ide"]);
        expect(h.onboarding.view.value.defaultMode).toBe("ide");
        h.onboarding.change({key: "aiAssist", value: "manual"});
        await waitUntil("写了辅助程度", () => h.settings.writes.length === 2);
        expect(h.settings.writes[1]).toEqual(["nbook.onboarding/aiAssist", "manual"]);

        h.settings.failNext({ok: false, code: "write-failed", detail: "EACCES"} as SettingWriteResult);
        h.onboarding.change({key: "aiAssist", value: "deep"});
        await waitUntil("失败结算", () => h.onboarding.view.value.message !== null);
        expect(h.onboarding.view.value.message).toEqual({kind: "not-saved", item: "aiAssist", cause: "write-failed"});
        expect(h.onboarding.view.value.aiAssist).toBe("manual");
        h.settings.failNext({ok: false, code: "unknown-outcome", detail: "lost"} as SettingWriteResult);
        h.onboarding.change({key: "defaultMode", value: "scene"});
        await waitUntil("结果未知", () => h.onboarding.view.value.message?.kind === "unknown-outcome");
    });

    it("桌面的几行交给桌面服务，不经配置服务直接写", async () => {
        const h = await harness();
        // 引导打开时会清掉状态行：先等它打开，再点。
        await waitUntil("打开", () => h.onboarding.view.value.open);
        h.onboarding.change({key: "tray", value: true});
        expect(h.desktop.service.view.value.options.tray).toBe(true);
        expect(h.settings.writes).toEqual([]);
    });
});

describe("步骤与登录的“先不登录”", () => {
    it("没登录就离开登录一步：记下“先不登录”；已登录、正在等授权时不记", async () => {
        const out = await harness();
        await walkTo(out, 3);
        expect(out.account.skips).toEqual([true]);

        const signedIn = await harness({account: fakeAccount("signed-in")});
        await walkTo(signedIn, 3);
        expect(signedIn.account.skips).toEqual([]);

        const pending = await harness({account: fakeAccount("pending")});
        await walkTo(pending, 3);
        expect(pending.account.skips).toEqual([]);
        // 登录进行中关掉引导：不取消它，授权完成后头像位照样变成已登录（“状态与转换”）。
        pending.onboarding.close();
        expect(pending.onboarding.view.value.open).toBe(false);
        expect(pending.account.cancels()).toBe(0);
    });

    it("上一步回到前一步、第一步不动；进入收尾步才取作品目录；纯手搓时第四步先收起，revealAi 后展开，重开又收起", async () => {
        const h = await harness();
        await walkTo(h, 2);
        h.onboarding.back();
        expect(h.onboarding.view.value.step).toBe(1);
        h.onboarding.back();
        expect(h.onboarding.view.value.step).toBe(1);
        expect(h.desktop.loaded()).toBe(0);
        await walkTo(h, 5);
        await waitUntil("取了作品目录", () => h.desktop.loaded() === 1);

        h.onboarding.revealAi();
        expect(h.onboarding.view.value.aiRevealed).toBe(true);
        h.onboarding.close();
        h.onboarding.show();
        expect(h.onboarding.view.value.aiRevealed).toBe(false);
    });

    it("没有账号插件时登录一步只是不可用，其余照常；连过 AI 之后 aiConnected 为真", async () => {
        const h = await harness();
        expect(h.onboarding.view.value.account).toEqual({available: true, phase: "signed-out", name: null});
        h.connect.everConnected.value = true;
        expect(h.onboarding.view.value.aiConnected).toBe(true);
    });
});

describe("收尾", () => {
    it("没有桌面也没有遥测：“开始写作”直接关掉并写记录", async () => {
        const h = await harness({desktop: false});
        await walkTo(h, 5);
        h.onboarding.finish();
        await waitUntil("关掉", () => !h.onboarding.view.value.open);
        await waitUntil("记录落盘", async () => (await recordOf(h.server())) !== "missing");
    });

    it("先写桌面的终端那一行，再写遥测的告知，都成功才关；写的期间是忙状态、前进后退不起作用", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry});
        await walkTo(h, 5);
        expect(h.onboarding.view.value.hasTelemetry).toBe(true);
        h.onboarding.finish();
        expect(h.onboarding.view.value.busy).toBe(true);
        h.onboarding.next();
        h.onboarding.back();
        expect(h.onboarding.view.value.step).toBe(5);
        expect(h.desktop.commits).toHaveLength(1);
        expect(t.commits).toHaveLength(0);
        h.desktop.commits[0]!({ok: true});
        await waitUntil("轮到遥测", () => t.commits.length === 1);
        t.commits[0]!({ok: true});
        await waitUntil("关掉", () => !h.onboarding.view.value.open);
        expect(h.onboarding.view.value.busy).toBe(false);
        expect(t.outcomes).toEqual(["wizard-showed-notice"]);
    });

    it("桌面那一行没写成：不写遥测、不关，留在最后一步，状态行读桌面服务的消息；再按一次重写", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry});
        await walkTo(h, 5);
        h.onboarding.finish();
        h.desktop.view.value = {...h.desktop.view.value, message: {kind: "not-saved", item: "terminalCommand", cause: "write-failed"}};
        h.desktop.commits[0]!({ok: false});
        await waitUntil("忙完", () => !h.onboarding.view.value.busy);
        expect(h.onboarding.view.value.open).toBe(true);
        expect(t.commits).toHaveLength(0);
        expect(h.onboarding.view.value.message).toEqual({kind: "desktop", message: {kind: "not-saved", item: "terminalCommand", cause: "write-failed"}});
        h.onboarding.finish();
        expect(h.desktop.commits).toHaveLength(2);
    });

    it("遥测写下失败：留在最后一步，状态行带原因；再按一次重写；上一步回去不写", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry, desktop: false});
        await walkTo(h, 5);
        h.onboarding.finish();
        t.commits[0]!({ok: false, cause: "write-failed"});
        await waitUntil("失败结算", () => h.onboarding.view.value.message !== null);
        expect(h.onboarding.view.value.step).toBe(5);
        expect(h.onboarding.view.value.message).toEqual({kind: "notice-not-saved", cause: "write-failed"});
        expect(h.onboarding.view.value.busy).toBe(false);
        h.onboarding.finish();
        expect(t.commits).toHaveLength(2);
        t.commits[1]!({ok: false, cause: null});
        await waitUntil("又失败", () => h.onboarding.view.value.message?.kind === "notice-not-saved" && h.onboarding.view.value.message.cause === null);
        h.onboarding.back();
        expect(h.onboarding.view.value.step).toBe(4);
        expect(h.onboarding.view.value.message).toBeNull();
        expect(t.commits).toHaveLength(2);
    });

    it("跳过引导（没经过收尾）：不写桌面与遥测，只写记录，报“关掉、没告知”；之后命令重开回到第一步并重置遥测开关", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry});
        await waitUntil("打开", () => h.onboarding.view.value.open);
        expect(t.resets()).toBe(1);
        await walkTo(h, 4);
        h.onboarding.close();
        expect(h.desktop.commits).toHaveLength(0);
        expect(t.commits).toHaveLength(0);
        expect(t.outcomes).toEqual(["wizard-closed-without-notice"]);
        expect(h.settings.writes).toEqual([]);
        h.onboarding.show();
        expect(t.resets()).toBe(2);
        expect(h.onboarding.view.value.step).toBe(1);
        h.onboarding.close();
        expect(t.outcomes).toEqual(["wizard-closed-without-notice", "wizard-closed-without-notice"]);
    });

    it("遥测没交出那一步（环境关了遥测）：没有告知那一块；已有记录、这一页不会打开引导：报一次“不会打开”，命令打开再关照常报", async () => {
        const none = await harness({telemetry: fakeTelemetry({step: false}).telemetry});
        await walkTo(none, 5);
        expect(none.onboarding.view.value.hasTelemetry).toBe(false);

        const t = fakeTelemetry();
        const h = await harness({before: seenBefore, telemetry: t.telemetry});
        await waitUntil("报了不会打开", () => t.outcomes.length > 0);
        expect(h.onboarding.view.value.open).toBe(false);
        expect(t.outcomes).toEqual(["wizard-will-not-open"]);
        h.onboarding.show();
        h.onboarding.close();
        expect(t.outcomes).toEqual(["wizard-will-not-open", "wizard-closed-without-notice"]);
    });

    it("Esc 先收起：不写记录、不算看过，接着打开回到刚才那一步；看过之后由命令重开的，Esc 就是关掉", async () => {
        const h = await harness({desktop: false});
        await walkTo(h, 3);
        expect(h.onboarding.postpone()).toBe(true);
        expect(h.onboarding.view.value.open).toBe(false);
        h.onboarding.resume();
        expect(h.onboarding.view.value).toMatchObject({open: true, step: 3});
        const opened = await h.server().open(ONBOARDING_RECORD);
        if (!opened.ok) throw new Error(opened.code);
        expect((await opened.handle.read()).status).toBe("missing");
        h.onboarding.close();
        await waitUntil("跳过写下了记录", async () => (await opened.handle.read()).status !== "missing");
        h.onboarding.show();
        expect(h.onboarding.view.value.step).toBe(1);
        expect(h.onboarding.postpone()).toBe(false);
        expect(h.onboarding.view.value.open).toBe(false);
    });

    it("写下在途时按 Esc 或跳过：随即关掉，等写下结算了再报；没写下报“关掉、没告知”", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry, desktop: false});
        await walkTo(h, 5);
        h.onboarding.finish();
        expect(t.commits).toHaveLength(1);
        h.onboarding.close();
        expect(h.onboarding.view.value.open).toBe(false);
        expect(t.outcomes).toEqual([]);
        t.commits[0]!({ok: false, cause: "write-failed"});
        await waitUntil("结算后报了结果", () => t.outcomes.length > 0);
        expect(t.outcomes).toEqual(["wizard-closed-without-notice"]);
        expect(h.onboarding.view.value.message).toBeNull();
        expect(h.onboarding.view.value.busy).toBe(false);
    });

    it("写下在途时另一个窗口写了记录：随之关掉，等写下结算了再报，写下了就是“告知过”；重开回到第一步", async () => {
        const t = fakeTelemetry();
        const h = await harness({telemetry: t.telemetry, desktop: false});
        await walkTo(h, 5);
        h.onboarding.finish();
        expect(t.commits).toHaveLength(1);
        const opened = await h.server().open(ONBOARDING_RECORD);
        if (!opened.ok) throw new Error(opened.code);
        await opened.handle.save({at: "2026-11-18T13:00:00.000Z"}, {expect: null});
        await waitUntil("随之关掉", () => !h.onboarding.view.value.open);
        expect(t.outcomes).toEqual([]);
        t.commits[0]!({ok: true});
        await waitUntil("结算后报了结果", () => t.outcomes.length > 0);
        expect(t.outcomes).toEqual(["wizard-showed-notice"]);
        expect(h.onboarding.view.value.open).toBe(false);
        h.onboarding.show();
        expect(h.onboarding.view.value.step).toBe(1);
    });
});

describe("状态行的文字（按真实目录）", () => {
    const translator = createMinimalTranslator({catalogs: {"nbook.onboarding": {"zh-CN": zhCN, "en-US": enUS}, "nbook.telemetry": {"zh-CN": telemetryZhCN, "en-US": telemetryEnUS}}, strict: true});
    const text = (locale: string) => (message: Parameters<typeof onboardingMessageText>[0]) => onboardingMessageText(message, (ref) => translator.translate(ref, locale));

    it("“发送哪些数据”写下失败：说选择没有保存，带原因", () => {
        expect(text("zh-CN")({kind: "notice-not-saved", cause: "write-failed"})).toBe("“发送哪些数据”的选择没有保存（设置文件写不进去），再按一次“开始写作”试试。");
        expect(text("zh-CN")({kind: "notice-not-saved", cause: null})).toBe("“发送哪些数据”的选择没有保存，再按一次“开始写作”试试。");
    });

    it("两个设置已经写下、只是这一步没记下：不说“没有保存”（两种语言）", () => {
        const zh = text("zh-CN")({kind: "notice-not-saved", cause: "record-failed"});
        expect(zh).toBe("选择已经保存，这一步没能记下，再按一次“下一步”。");
        expect(zh).not.toContain("没有保存");
        const en = text("en-US")({kind: "notice-not-saved", cause: "record-failed"});
        expect(en).toBe("Your choices were saved, but this step was not recorded; press Next again.");
        expect(en).not.toContain("not saved");
    });

    it("每一项没写成都有说法，带原因与不带原因；桌面几项与打开目录失败也有", () => {
        expect(text("zh-CN")({kind: "not-saved", item: "aiAssist", cause: null})).toBe("AI 辅助程度没有保存，回到了原来的值。");
        expect(text("zh-CN")({kind: "not-saved", item: "defaultMode", cause: "write-failed"})).toBe("工作台模式没有保存（设置文件写不进去），回到了原来的值。");
        expect(text("zh-CN")({kind: "unknown-outcome", item: "theme"})).toBe("主题可能没有保存，请到设置里核对。");
        expect(text("zh-CN")({kind: "desktop", message: {kind: "not-saved", item: "openAtLogin", cause: null}})).toBe("登录 Windows 时打开 NeuroBook没有保存，回到了原来的值。");
        expect(text("zh-CN")({kind: "desktop", message: {kind: "reveal", code: "not-accessible"}})).toBe("没有权限打开这个文件夹。");
    });

    it("没有消息时为 null", () => {
        expect(text("zh-CN")(null)).toBeNull();
    });
});
