/**
 * 外部链接的接收入口（docs/specs/runtime/plugin-sources.md 输出 22 到 24、场景 12，plugin-marketplace.md 输出 17、场景 10）：
 * 真实的窗口收件箱（`createLinkInbox`，事件经真实的桥派发）、工作台真实的通知服务，命令服务是只记 `execute` 的替身。
 * 链接内容的好坏在 `shared/plugin-link.test.ts`；这里看入口收到链接后做什么：不合格的发通知且不回显原文，合格的交给设置窗口，
 * 窗口启动时就订阅（链接早于入口激活到达也交得到）。
 */

import {afterEach, describe, expect, it} from "bun:test";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import {createDesktopBridge, DESKTOP_EVENT} from "nbook/shared/desktop-bridge";
import {windowDesktopKey} from "nbook/shared/host";
import type {WindowDesktop} from "nbook/shared/host";
import {testTextPort} from "nbook/shared/testing/text-port";
import {createLinkInbox} from "nbook/web/host/desktop-links";

import {descriptor} from "../plugin";
import {PLUGINS_SECTION} from "../shared/contracts";
import {linksEntry} from "./links";
import {pluginsCatalogs} from "./text";

const apps: Application[] = [];
afterEach(async () => {
    for (const app of apps.splice(0).reverse()) expect(await app.stop()).toMatchObject({status: "closed"});
});

const silent = {error: () => undefined};

interface Options {
    readonly inShell?: boolean;
    readonly withNotifications?: boolean;
    readonly withCommands?: boolean;
    /** 命令服务的返回；缺省成功。 */
    readonly commandResult?: {readonly ok: true; readonly value: undefined} | {readonly ok: false; readonly code: string; readonly reason: string};
}

/** 一个窗口：入口晚于壳送来的第一条链接激活（`start()` 之前先派发的链接由收件箱存着）。 */
function openWindow(options: Options = {}) {
    const target = new EventTarget();
    const bridge = createDesktopBridge({
        addEventListener: (type, listener) => target.addEventListener(type, listener as EventListener),
        removeEventListener: (type, listener) => target.removeEventListener(type, listener as EventListener),
    });
    const inShell = options.inShell ?? true;
    const inbox = createLinkInbox({bridge, enabled: inShell, report: () => undefined});
    const desktop: WindowDesktop = {
        available: inShell,
        reportSettings: () => undefined,
        facts: () => null,
        onFacts: () => () => undefined,
        onUpdateOutcome: () => () => undefined,
        openStateRoot: () => undefined,
        onLink: (listener) => inbox.subscribe(listener),
    };
    const text = testTextPort("zh-CN", {"nbook.plugins": pluginsCatalogs});
    const notifications = createNotifications(() => undefined, text);
    const executed: Array<[string, unknown]> = [];
    const commands = {execute: (command: string, args?: unknown) => {
        executed.push([command, args]);
        return Promise.resolve(options.commandResult ?? {ok: true, value: undefined});
    }} as unknown as CommandService;
    const workbench: PluginDefinition = {id: "nbook.workbench", entries: [defineEntry({id: "notifications", location: "browser", activationEvents: ["onStartup"], provides: [notificationsKey], activate: () => ({services: [provideService(notificationsKey, notifications)]})})]};
    const commandPlugin: PluginDefinition = {id: "nbook.commands", entries: [defineEntry({id: "service", location: "browser", activationEvents: ["onStartup"], provides: [commandServiceKey], activate: () => ({services: [provideService(commandServiceKey, commands)]})})]};
    const diagnostics = createDiagnosticsPlugin({location: "browser", store: createDiagnosticsStore({identity: {location: "browser", instanceId: "window-links"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
    const plugins: PluginDefinition[] = [diagnostics, ...(options.withNotifications === false ? [] : [workbench]), ...(options.withCommands === false ? [] : [commandPlugin]), {id: descriptor.id, entries: [linksEntry]}];
    let app: Application | null = null;
    return {
        executed,
        text,
        entries: () => notifications.center.entries.value,
        send: (link: string) => target.dispatchEvent(new CustomEvent(DESKTOP_EVENT, {detail: {type: "link", link}})),
        async start() {
            app = createApplication(
                {identity: {location: "browser", instanceId: "window-links", client: "profile-1"}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {capabilities: [{id: "window.desktop", key: windowDesktopKey, create: () => desktop}], plugins, gates: []},
            );
            apps.push(app);
            expect(await app.startup).toMatchObject({status: "available", failures: []});
        },
    };
}

const INSTALL = "nbook://install?source=github%3Ao%2Fr";
const MARKET = "nbook://market/add?url=https%3A%2F%2Fexample.com%2Findex.json";

describe("外部链接入口：合格的链接交给设置窗口（plugin-sources 输出 22、23，plugin-marketplace 输出 17）", () => {
    it("安装链接与添加市场链接都执行 nbook.settings.open 到插件分区，focus 是链接原文；入口自己不安装、不添加", async () => {
        const w = openWindow();
        await w.start();
        w.send(INSTALL);
        w.send(MARKET);
        await waitUntil("两条链接都打开了设置", () => w.executed.length === 2);
        expect(w.executed).toEqual([
            [OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION, focus: INSTALL}],
            [OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION, focus: MARKET}],
        ]);
        expect(w.entries()).toEqual([]);
    });

    it("窗口启动时（入口激活之前）已到的链接由收件箱存着，入口激活后交到；只存最后一条", async () => {
        const w = openWindow();
        w.send("nbook://install?source=o/first");
        w.send(INSTALL);
        await w.start();
        await waitUntil("收到存着的那条", () => w.executed.length === 1);
        expect(w.executed).toEqual([[OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION, focus: INSTALL}]]);
    });

    it("打开设置失败不抛出、不发通知（失败的原因写诊断）", async () => {
        const w = openWindow({commandResult: {ok: false, code: "failed", reason: "设置窗口打不开"}});
        await w.start();
        w.send(INSTALL);
        await waitUntil("尝试打开了设置", () => w.executed.length === 1);
        expect(w.entries()).toEqual([]);
    });
});

describe("外部链接入口：不合格的链接只发通知，不回显原文（plugin-sources 输出 22、场景 12，plugin-marketplace 场景 10）", () => {
    const SECRET = "SECRET-TOKEN-0451";
    const BAD: ReadonlyArray<readonly [string, string]> = [
        ["本地路径", `nbook://install?source=${SECRET}/..%2F..%2Fetc`],
        ["带片段", `nbook://install?source=o/r#${SECRET}`],
        ["回环地址的市场", `nbook://market/add?url=https%3A%2F%2F127.0.0.1%2F${SECRET}`],
        ["不认识的动作", `nbook://${SECRET}?source=o/r`],
        ["多余参数", `nbook://install?source=o/r&${SECRET}=1`],
    ];
    for (const [name, link] of BAD) {
        it(`${name}：发一条警告通知，通知文字里没有链接里的内容，也不打开设置`, async () => {
            const w = openWindow();
            await w.start();
            w.send(link);
            await waitUntil("发了通知", () => w.entries().length === 1);
            const [entry] = w.entries();
            expect(entry!.tone).toBe("warning");
            const shown = w.text.t(entry!.message);
            expect(shown).toStartWith("这个链接认不出");
            expect(shown).not.toContain(SECRET);
            expect(w.executed).toEqual([]);
        });
    }

    it("入口收得到的六种原因（收件箱已挡掉非链接与超长）各有自己的一句话，互不相同", async () => {
        const w = openWindow();
        await w.start();
        const links = ["nbook://x", "nbook://install", "nbook://install?source=o/r#x", "nbook://install?source=./x", "nbook://market/add?url=http%3A%2F%2Fexample.com%2F", "nbook://install?source=a%0Ab"];
        for (const link of links) w.send(link);
        await waitUntil("都发了通知", () => w.entries().length === links.length);
        const messages = w.entries().map((entry) => w.text.t(entry.message));
        expect(new Set(messages).size).toBe(links.length);
    });

    it("没有通知服务时不合格的链接静默丢弃，不打开设置", async () => {
        const w = openWindow({withNotifications: false});
        await w.start();
        w.send("nbook://install?source=./local");
        w.send(INSTALL);
        await waitUntil("合格的那条打开了设置", () => w.executed.length === 1);
        expect(w.executed[0]![1]).toEqual({section: PLUGINS_SECTION, focus: INSTALL});
    });
});

describe("外部链接入口：订阅条件", () => {
    it("没有命令服务：合格的链接丢弃，窗口不报错", async () => {
        const w = openWindow({withCommands: false});
        await w.start();
        w.send(INSTALL);
        w.send("nbook://install?source=./x");
        await waitUntil("不合格的发了通知", () => w.entries().length === 1);
        expect(w.executed).toEqual([]);
    });

    it("窗口不在壳里：不订阅，页面上伪造的事件不触发任何动作", async () => {
        const w = openWindow({inShell: false});
        await w.start();
        w.send(INSTALL);
        w.send("nbook://install?source=./x");
        // 订阅是同步派发的：收件箱不接事件，两条之后立即就能确认没有动作，不需要等。
        expect(w.executed).toEqual([]);
        expect(w.entries()).toEqual([]);
    });
});
