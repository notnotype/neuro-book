/**
 * 内置插件自己的贡献都登记得上（docs/specs/runtime/plugins.md 输出 23）：声明被贡献点拒收时，运行时只记一条诊断、别的照常，
 * 界面上少一个命令或一项菜单而没有报错。这里把每个运行位置的产品定义表整张装起来（入口不激活），逐条看校验结果。
 */

import {describe, expect, it} from "bun:test";

import type {RuntimeLocation} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {createApplication} from "nbook/application";
import {projectPluginDefinitions} from "nbook/project/plugins";
import {serverPluginDefinitions} from "nbook/server/plugins";
import {browserPluginDefinitions} from "nbook/web/plugins";

const TABLES: ReadonlyArray<readonly [RuntimeLocation, Readonly<Record<string, PluginDefinition>>]> = [
    ["browser", browserPluginDefinitions],
    ["server", serverPluginDefinitions],
    ["project", projectPluginDefinitions],
];

describe("内置插件的贡献", () => {
    it.each(TABLES)("%s：没有一条被贡献点拒收", async (location, definitions) => {
        const plugins = Object.values(definitions).map((owner) => ({...owner, entries: owner.entries.map((entry) => ({...entry, activationEvents: []}))}));
        const application = createApplication(
            {identity: {location, instanceId: `contributions-${location}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
            {plugins, requiredPlugins: [], gates: []},
        );
        try {
            await application.startup;
            const all = plugins.flatMap((owner) => [...(owner.contributions ?? []), ...owner.entries.flatMap((entry) => entry.contributions ?? [])]);
            expect(all.length).toBeGreaterThan(0);
            const rejected = all.flatMap(({capability, id}) => application.plugins.contribution(capability, id).flatMap(({validation}) => (validation.status === "rejected" ? [`${capability} ${id}：${validation.reason} ${validation.detail ?? ""}`] : [])));
            expect(rejected).toEqual([]);
        } finally {
            await application.stop();
        }
    });
});
