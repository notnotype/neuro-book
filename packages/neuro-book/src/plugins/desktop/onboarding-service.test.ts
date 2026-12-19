/**
 * 引导收尾步里的桌面几行（web/onboarding-service.ts，docs/specs/onboarding/first-run.md“收尾”）。配置服务与壳的端口是照合同写的替身：
 * 配置服务的 `get` 是响应式的（与真实实例一样在 computed 里重新求值），写入的结果由用例给；壳的安装事实可以晚到。
 */

import {describe, expect, it} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {reactive} from "vue";

import type {InstallFacts} from "nbook/shared/desktop-bridge";
import type {WindowDesktop} from "nbook/shared/host";
import type {SettingDefinition, SettingsService, SettingWriteResult} from "nbook/shared/settings";

import type {RevealOutcome} from "./shared/contracts";
import {createDesktopOnboarding, inertDesktopOnboarding} from "./web/onboarding-service";

/** 配置服务的替身：值在响应式对象里；`update` 的结果由 `failNext` 给，成功时改值。 */
function fakeSettings() {
    const values = reactive<Record<string, unknown>>({});
    let nextWrite: SettingWriteResult = {ok: true} as SettingWriteResult;
    const writes: Array<[string, unknown]> = [];
    const service = {
        get: (setting: SettingDefinition<unknown>) => (setting.key in values ? values[setting.key] : setting.declaration.default),
        update: async (setting: SettingDefinition<unknown>, value: unknown) => {
            writes.push([setting.key, value]);
            if (nextWrite.ok) values[setting.key] = value;
            return nextWrite;
        },
    } as unknown as SettingsService;
    return {service, values, writes, failNext(result: SettingWriteResult) {
        nextWrite = result;
    }};
}

function fakeDesktop(facts: InstallFacts | null) {
    const listeners = new Set<(facts: InstallFacts) => void>();
    let current = facts;
    let opened = 0;
    const desktop: WindowDesktop = {
        available: true,
        reportSettings: () => undefined,
        facts: () => current,
        onFacts: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        onUpdateOutcome: () => () => undefined,
        openStateRoot: () => {
            opened += 1;
        },
        onLink: () => () => undefined,
    };
    return {desktop, opened: () => opened, deliver(next: InstallFacts) {
        current = next;
        for (const listener of listeners) listener(next);
    }};
}

const INSTALLED: InstallFacts = {installed: true, defaultStateRoot: true, terminalCommand: true, stateRoot: "/state"};

function harness(options: {readonly facts?: InstallFacts | null; readonly reveal?: RevealOutcome} = {}) {
    const settings = fakeSettings();
    const desktop = fakeDesktop(options.facts === undefined ? INSTALLED : options.facts);
    const reports: string[] = [];
    const service = createDesktopOnboarding({
        settings: settings.service,
        desktop: desktop.desktop,
        library: async () => "/home/writer/NeuroBook",
        revealLibrary: async () => options.reveal ?? "ok",
        report: (event) => void reports.push(event),
    });
    return {service, settings, desktop, reports};
}

describe("桌面几行的值与写入", () => {
    it("三项直接写用户层；结果未知与写入失败时状态行各有说法，值回到配置服务的；关窗后留在托盘写 closeLastWindow", async () => {
        const h = harness();
        h.service.change("tray", true);
        await waitUntil("写了", () => h.settings.writes.length === 1);
        expect(h.settings.writes[0]).toEqual(["nbook.desktop/closeLastWindow", "tray"]);
        expect(h.service.view.value.options.tray).toBe(true);

        h.settings.failNext({ok: false, code: "unknown-outcome", detail: "connection lost"} as SettingWriteResult);
        h.service.change("openAtLogin", true);
        await waitUntil("失败结算", () => h.service.view.value.message !== null);
        expect(h.service.view.value.message).toEqual({kind: "unknown-outcome", item: "openAtLogin"});
        expect(h.service.view.value.options.openAtLogin).toBe(false);

        h.settings.failNext({ok: false, code: "write-failed", detail: "EACCES"} as SettingWriteResult);
        h.service.change("desktopShortcut", false);
        await waitUntil("失败结算", () => h.service.view.value.message?.kind === "not-saved");
        expect(h.service.view.value.message).toEqual({kind: "not-saved", item: "desktopShortcut", cause: "write-failed"});
        expect(h.reports).toContain("desktop.onboarding.write-failed");
    });

    it("终端里的 nbook：首次启动初值开，只在 commit 时写；不 commit 就不写，点了关再 commit 写的是关", async () => {
        const h = harness();
        h.service.begin(true);
        expect(h.service.view.value.options.terminalCommand).toBe(true);
        h.service.change("terminalCommand", false);
        expect(h.service.view.value.options.terminalCommand).toBe(false);
        expect(h.settings.writes).toEqual([]);
        expect(await h.service.commit()).toEqual({ok: true});
        expect(h.settings.writes).toEqual([["nbook.desktop/terminalCommand", false]]);
        expect(h.service.view.value.options.terminalCommand).toBe(false);
    });

    it("终端里的 nbook：写失败时 commit 报失败，显示的仍是用户点的值（没点过时是初值开），重试写的就是显示的值", async () => {
        const h = harness();
        h.service.begin(true);
        h.settings.failNext({ok: false, code: "write-failed", detail: "EACCES"} as SettingWriteResult);
        expect(await h.service.commit()).toEqual({ok: false});
        expect(h.service.view.value.message).toEqual({kind: "not-saved", item: "terminalCommand", cause: "write-failed"});
        expect(h.service.view.value.options.terminalCommand).toBe(true);
        h.settings.failNext({ok: true} as SettingWriteResult);
        expect(await h.service.commit()).toEqual({ok: true});
        expect(h.settings.writes.map(([, value]) => value)).toEqual([true, true]);
        expect(h.service.view.value.message).toBeNull();
    });

    it("终端里的 nbook：从命令重开（不是首次启动）显示设置里的当前值，commit 不会把关掉的重新打开", async () => {
        const h = harness();
        h.settings.values["nbook.desktop/terminalCommand"] = false;
        h.service.begin(false);
        expect(h.service.view.value.options.terminalCommand).toBe(false);
        await h.service.commit();
        expect(h.settings.writes).toEqual([["nbook.desktop/terminalCommand", false]]);
    });

    it("终端里的 nbook：这一行不出现（壳说不能放）时 commit 什么也不写、算成功", async () => {
        const h = harness({facts: {...INSTALLED, terminalCommand: false}});
        h.service.begin(true);
        expect(await h.service.commit()).toEqual({ok: true});
        expect(h.settings.writes).toEqual([]);
    });

    it("begin 丢掉上一次点过又没写的选择", async () => {
        const h = harness();
        h.service.begin(true);
        h.service.change("terminalCommand", false);
        h.service.begin(true);
        expect(h.service.view.value.options.terminalCommand).toBe(true);
    });
});

describe("安装事实与位置", () => {
    it("安装版、缺省状态根才给前两行；安装事实晚到时跟着变；状态根的路径来自它", () => {
        const h = harness({facts: null});
        expect(h.service.view.value.shownOptions).toEqual(["tray"]);
        h.desktop.deliver({installed: true, defaultStateRoot: true, terminalCommand: true, stateRoot: "C:\\state"});
        expect(h.service.view.value.shownOptions).toEqual(["desktopShortcut", "terminalCommand", "openAtLogin", "tray"]);
        expect(h.service.view.value.places.stateRoot).toBe("C:\\state");
        h.desktop.deliver({installed: true, defaultStateRoot: false, terminalCommand: true, stateRoot: "C:\\other"});
        expect(h.service.view.value.shownOptions).toEqual(["tray"]);
    });

    it("壳说终端里的 nbook 不能放（非 Windows、测试标识）就不显示，其余三行照旧", () => {
        const h = harness({facts: {...INSTALLED, terminalCommand: false}});
        expect(h.service.view.value.shownOptions).toEqual(["desktopShortcut", "openAtLogin", "tray"]);
    });

    it("loadPlaces 才取作品目录；打开状态根交给壳；作品目录不存在是中性提示，别的结果进状态行", async () => {
        const missing = harness({reveal: "missing"});
        expect(missing.service.view.value.places.library).toBeNull();
        await missing.service.loadPlaces();
        expect(missing.service.view.value.places.library).toBe("/home/writer/NeuroBook");
        missing.service.openPlace("state-root");
        expect(missing.desktop.opened()).toBe(1);
        missing.service.openPlace("library");
        await waitUntil("提示", () => missing.service.view.value.libraryMissing);
        expect(missing.service.view.value.message).toBeNull();

        const denied = harness({reveal: "not-accessible"});
        denied.service.openPlace("library");
        await waitUntil("状态行", () => denied.service.view.value.message !== null);
        expect(denied.service.view.value.message).toEqual({kind: "reveal", code: "not-accessible"});
    });
});

describe("浏览器里的占位", () => {
    it("available 为假，不出任何一行、commit 直接成功", async () => {
        const inert = inertDesktopOnboarding();
        expect(inert.available).toBe(false);
        expect(inert.view.value.shownOptions).toEqual([]);
        expect(await inert.commit()).toEqual({ok: true});
    });
});
