/**
 * SettingsFieldRow（同名 .md）：页面里的一项设置，控件按声明选或由页面画，写进当前范围；没写成时回到实际值并通知。
 * 配置服务是产品里那一份，各层在内存里。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h} from "vue";
import {Type} from "typebox";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {defineSetting} from "nbook/shared/settings";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import SettingsFieldRow from "./SettingsFieldRow.vue";

const port = testTextPort("zh-CN", {"nbook.settings": settingsCatalogs});
const quiet = defineSetting({plugin: "example.rows", name: "quiet", schema: Type.Boolean(), default: false, title: {"zh-CN": "安静", "en-US": "Quiet"}, description: {"zh-CN": "写作时不打扰", "en-US": "No interruptions"}});

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

interface Slot {
    readonly value: boolean;
    readonly disabled: boolean;
    readonly write: (value: boolean) => Promise<boolean>;
}

async function open(options: Partial<SettingsPageSceneOptions> = {}, props: Record<string, unknown> = {}, slots: Record<string, (slot: Slot) => unknown> = {}) {
    const failures: Array<{subject: string; uncertain: boolean}> = [];
    const scene = createSettingsPageScene({plugin: "example.rows", settings: [quiet] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, onWriteFailure: (subject, failure) => void failures.push({subject, uncertain: failure.uncertain === true}), ...options});
    // 泛型组件的插槽类型推不到 mount 上，按这项设置的值类型写。
    const wrapper = mount(SettingsFieldRow as never, {props: {context: scene.context, settings: scene.settings, setting: quiet, ...props} as never, slots: slots as never, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    return {...scene, wrapper, failures};
}

describe("SettingsFieldRow", () => {
    it("不给插槽时按声明选控件，拨一下写进当前范围，行上看得出改过", async () => {
        const {wrapper, host} = await open();
        await wrapper.get("[role='switch']").trigger("click");
        await flushPromises();
        expect(host.user.values()).toEqual({[quiet.key]: true});
        expect(wrapper.get("[role='switch']").attributes("aria-checked")).toBe("true");
        expect(wrapper.find("[data-settings-row-reset]").exists()).toBe(true);
    });

    it("看着一本书时写进这本书，所有作品的不动", async () => {
        const {wrapper, host} = await open({layer: "project", user: {}, project: {values: {}}, projectTitle: "雾港"});
        await wrapper.get("[role='switch']").trigger("click");
        await flushPromises();
        expect([host.user.values(), host.project?.values()]).toEqual([{}, {[quiet.key]: true}]);
    });

    it("页面自己画控件：结算之前显示这次的值；没写成时回到实际值，说出是哪一项，`write` 交回 false", async () => {
        const seen: boolean[] = [];
        let slot: Slot | null = null;
        const {wrapper, host, failures} = await open({}, {}, {default: (given) => {
            slot = given;
            seen.push(given.value);
            return h("output", String(given.value));
        }});
        host.user.failWrites("write-failed");
        expect(await slot!.write(true)).toBe(false);
        await flushPromises();
        expect(seen).toContain(true);
        expect(wrapper.get("output").text()).toBe("false");
        expect(failures).toEqual([{subject: "安静", uncertain: false}]);
        host.user.failWrites(null);
        expect(await slot!.write(true)).toBe(true);
        await flushPromises();
        expect(wrapper.get("output").text()).toBe("true");
    });

    it("设置文件写不了时交给页面的控件是停用的", async () => {
        let disabled: boolean | null = null;
        await open({user: {values: {}, invalid: "第 3 行：缺少逗号"}}, {}, {default: (slot) => {
            disabled = slot.disabled;
            return h("output");
        }});
        expect(disabled).toBe(true);
    });

    it("此刻不起作用的一项：控件停用、念得到原因，存着的值照样显示", async () => {
        const {wrapper} = await open({user: {values: {[quiet.key]: true}}}, {inactive: "总开关关着"});
        const control = wrapper.get("[role='switch']");
        expect([control.attributes("disabled") !== undefined, control.attributes("aria-checked")]).toEqual([true, "true"]);
        const described = (control.attributes("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join("");
        expect(described).toContain("总开关关着");
    });

    it("当作组标题时说明不画出来、控件仍念得到；当作一格时照样有名字与控件", async () => {
        const heading = await open({}, {variant: "heading"});
        const control = heading.wrapper.get("[role='switch']").element;
        const described = (control.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join("");
        expect(described).toContain("写作时不打扰");
        expect(heading.wrapper.get("[role='heading'][aria-level='3']").text()).toContain("安静");
        const cell = await open({}, {variant: "cell"});
        expect([cell.wrapper.text().includes("安静"), cell.wrapper.find("[role='switch']").exists()]).toEqual([true, true]);
    });

    it("存着旧版 replacedBy 值时显示映射后的新档位，再点一次该档位就能把新值写进设置", async () => {
        const mode = defineSetting({
            plugin: "example.rows",
            name: "mode",
            schema: Type.Union([Type.Literal("yolo"), Type.Literal("ask"), Type.Literal("allow-writes")]),
            default: "yolo",
            title: {"zh-CN": "审批模式", "en-US": "Approval mode"},
            choices: [
                {value: "yolo", title: {"zh-CN": "都放手", "en-US": "Never ask"}},
                {value: "ask", title: {"zh-CN": "执行前先问", "en-US": "Ask first"}},
                {value: "allow-writes", title: {"zh-CN": "执行前先问", "en-US": "Ask first"}, replacedBy: "ask"},
            ],
        });
        const scene = createSettingsPageScene({
            plugin: "example.rows",
            settings: [mode] as unknown as ReadonlyArray<SettingDefinition<unknown>>,
            strict: true,
            user: {values: {[mode.key]: "allow-writes"}},
        });
        const wrapper = mount(SettingsFieldRow as never, {
            props: {context: scene.context, settings: scene.settings, setting: mode} as never,
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => {
            wrapper.unmount();
            scene.host.dispose();
        });
        await flushPromises();
        const radios = wrapper.findAll("[role='radio']");
        expect(radios.map((item) => [item.text(), item.attributes("aria-checked")])).toEqual([
            ["都放手", "false"],
            ["执行前先问", "true"],
        ]);
        await radios[1]!.trigger("click");
        await flushPromises();
        expect(scene.host.user.values()).toEqual({[mode.key]: "ask"});
    });
});
