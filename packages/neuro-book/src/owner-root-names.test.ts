/**
 * 内置插件登记的归属插件单数地址不遮住方案（docs/specs/agent/resources.md 输出 22、验收 12 末句）：`agent.ownerRoots` 的名字与
 * `files.schemes` 的方案名不相交。两种登记都只收内置插件，运行时不另查（浏览器看不到方案的声明），由这份测试守住内置插件集合。
 * 两种贡献的名字都写在插件定义与描述的静态声明里（方案的 id 就是方案名，单数地址的名字在声明里），不用启动就读得全。
 */

import {describe, expect, it} from "bun:test";

import type {ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {productPlugins} from "nbook/manifest";
import {OWNER_ROOTS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentOwnerRootDeclaration} from "nbook/plugins/agent/shared/contracts";
import {SCHEMES_POINT} from "nbook/plugins/files/shared/contracts";
import {projectPluginDefinitions} from "nbook/project/plugins";
import {serverPluginDefinitions} from "nbook/server/plugins";
import {browserPluginDefinitions} from "nbook/web/plugins";

const definitions: readonly PluginDefinition[] = [serverPluginDefinitions, browserPluginDefinitions, projectPluginDefinitions].flatMap((table) => Object.values(table));

/** 顶层与入口里的全部贡献，加上描述的顶层贡献（`definitionAt` 把它们并进各位置的定义）。 */
const contributions: readonly ContributionDeclaration[] = [
    ...productPlugins.flatMap((descriptor) => descriptor.contributions ?? []),
    ...definitions.flatMap((definition) => [...(definition.contributions ?? []), ...definition.entries.flatMap((entry) => entry.contributions ?? [])]),
];

describe("归属插件的单数地址与方案名（resources.md 输出 22）", () => {
    it("内置插件登记的 agent.ownerRoots 名字不是任何方案名", () => {
        const schemes = new Set(contributions.filter((item) => item.capability === SCHEMES_POINT).map((item) => item.id));
        // 读到了方案：五个 Agent 方案之一在，免得读法错了让下面的比较空过。
        expect(schemes.has("sessions")).toBe(true);
        const names = contributions.filter((item) => item.capability === OWNER_ROOTS_POINT).map((item) => (item.declaration as AgentOwnerRootDeclaration).name);
        expect(names.filter((name) => schemes.has(name))).toEqual([]);
    });
});
