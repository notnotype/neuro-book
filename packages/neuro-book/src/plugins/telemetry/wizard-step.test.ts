/**
 * 首次启动向导里“发送哪些数据”这一步的数据（`web/wizard-step.ts`；docs/specs/telemetry/client.md 输出 3，runtime/desktop-shell.md 输出 34）：
 * 两个开关显示什么、拨了只改在途值、`reset` 回到设置的值、按“下一步”写下或按失败码给出状态行的原因。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端遥测、存储与设置文件）：窗口里的测试页取窗口的设置服务与遥测的远程合同，
 * 交给 `createWizardStep`。成功与设置写不进去走真实的服务端；告知记录写不下、连不上服务端在场地里造不出来，把远程合同的
 * `finishNotice` 换成按合同返回那个失败码（码与详情的形状由合同的类型核对）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {RELOAD_DELAY_MS} from "nbook/plugins/settings/backend/layer-owner";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import type {SettingsService} from "nbook/shared/settings";

import {telemetryContract} from "./shared/contracts";
import {telemetryWorld} from "./testing/world";
import type {TelemetryWorld} from "./testing/world";
import {createWizardStep} from "./web/wizard-step";
import type {WizardStepModel} from "./web/wizard-step";

let root = "";
let counter = 0;
const worlds: TelemetryWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "wizard-step");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

interface Opened {
    readonly world: TelemetryWorld;
    readonly step: WizardStepModel;
    readonly settings: SettingsService;
    readonly remote: RemoteUse<typeof telemetryContract>;
    /** `report` 收到的诊断（事件名与数据）。 */
    readonly reports: Array<{readonly event: string; readonly data: Readonly<Record<string, unknown>> | undefined}>;
}

/**
 * 开应用（没有告知记录），在窗口里起这一步。`finishNotice` 给出时代替远程合同的那一个方法，其余照走真实的服务端。
 */
async function open(options: {readonly userSettings?: Readonly<Record<string, unknown>>; readonly finishNotice?: RemoteUse<typeof telemetryContract>["finishNotice"]} = {}): Promise<Opened> {
    counter += 1;
    const clock = new ManualClock();
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    const world = await telemetryWorld(join(root, `app-${String(counter)}`), clock, options.userSettings === undefined ? {} : {userSettings: options.userSettings});
    worlds.push(world);
    let captured: {settings: SettingsService; remote: RemoteUse<typeof telemetryContract>} | null = null;
    const page: PluginDefinition = {id: "test.wizard-step", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: settingsKey}], activate: (context) => {
        captured = {settings: context.services.require(settingsKey), remote: context.remote.use(telemetryContract)};
        return {};
    }})]};
    await world.settings.window("w1", [page], {bound: false});
    // 赋值在激活回调里，类型检查看不到，按声明的类型读。
    const found = captured as {settings: SettingsService; remote: RemoteUse<typeof telemetryContract>} | null;
    if (found === null) throw new Error("the test page did not activate");
    const remote = options.finishNotice === undefined ? found.remote : {...found.remote, finishNotice: options.finishNotice};
    const reports: Opened["reports"] = [];
    const step = createWizardStep({settings: found.settings, remote, component: async () => ({}), report: (event, _message, data) => void reports.push({event, data})});
    return {world, step, settings: found.settings, remote: found.remote, reports};
}

describe("显示的值", () => {
    it("初值是设置此刻的有效值；拨了只改在途值，不写设置", async () => {
        const {world, step} = await open({userSettings: {"nbook.telemetry/usage": true}});
        expect(step.view.value).toEqual({basic: true, usage: true});
        step.set("usage", false);
        expect(step.view.value).toEqual({basic: true, usage: false});
        expect(world.setting("usage")).toBe(true);
    });

    it("基础统计关着时使用统计显示为关，打开基础统计后回到在途值或设置的值", async () => {
        const {step} = await open({userSettings: {"nbook.telemetry/usage": true}});
        step.set("basic", false);
        expect(step.view.value).toEqual({basic: false, usage: false});
        step.set("basic", true);
        expect(step.view.value).toEqual({basic: true, usage: true});
    });

    it("reset：丢掉在途值，回到设置的值", async () => {
        const {step} = await open();
        step.set("basic", false);
        step.set("usage", true);
        step.reset();
        expect(step.view.value).toEqual({basic: true, usage: false});
    });
});

describe("按“下一步”（commit）", () => {
    it("写下：两个设置是显示的值，之后显示跟着设置", async () => {
        const {world, step} = await open();
        step.set("usage", true);
        expect(await step.commit()).toEqual({ok: true});
        expect(world.setting("basic")).toBe(true);
        expect(world.setting("usage")).toBe(true);
        expect(await world.notice()).not.toBeNull();
        // 在途值已丢掉：设置再变，显示跟着变。
        await world.setSetting("usage", false);
        await waitUntil("显示跟着设置", () => !step.view.value.usage);
    });

    it("基础统计关着：使用统计按显示的“关”写", async () => {
        const {world, step} = await open({userSettings: {"nbook.telemetry/usage": true}});
        step.set("basic", false);
        expect(await step.commit()).toEqual({ok: true});
        expect(world.setting("basic")).toBe(false);
        expect(world.setting("usage")).toBe(false);
    });

    it("设置文件写不进去：原因是 write-failed，在途值留着，记一条诊断（失败码不放在 code 里）", async () => {
        const {world, step, reports} = await open();
        step.set("basic", false);
        await writeFile(world.settings.userFile, "{\"nbook.telemetry/basic\": ");
        // 外部改了文件，设置的拥有者在合并窗口之后才重读：推着时钟等。
        await waitUntil("服务端看到用户层坏了", () => {
            world.clock.advance(RELOAD_DELAY_MS);
            return world.userLayer() === "invalid";
        });
        expect(await step.commit()).toEqual({ok: false, cause: "write-failed"});
        expect(step.view.value.basic).toBe(false);
        expect(reports).toEqual([{event: "telemetry.wizard-notice-failed", data: {failure: "settings-unwritable"}}]);
    });

    it("设置已写下、告知记录没写下：原因是 record-failed（状态行不说“没有保存”）", async () => {
        const {step} = await open({finishNotice: async () => ({ok: false, code: "record-unwritable", detail: {}})});
        expect(await step.commit()).toEqual({ok: false, cause: "record-failed"});
    });

    it("连不上服务端：原因是 unavailable", async () => {
        const {step} = await open({finishNotice: async () => ({ok: false, code: "unavailable", cause: "disconnected"})});
        expect(await step.commit()).toEqual({ok: false, cause: "unavailable"});
    });

    it("别的失败码（例如 choices-missing）：没有具体原因", async () => {
        const {step} = await open({finishNotice: async () => ({ok: false, code: "choices-missing", detail: {}})});
        expect(await step.commit()).toEqual({ok: false, cause: null});
    });
});
