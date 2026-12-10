/**
 * 报告里“工具”字段的归类（docs/specs/feedback/issue-reports.md 输出 3）：目录是 `agentKey.toolCatalog()` 交出的数据形状，
 * 这里按它的类型直接写。接上 `agentKey` 目录的路径在 `issues.test.ts`（场地给一个只有 `toolCatalog` 的 `agentKey` 替身，真实的 nbook.agent 要带整套 Profile 与模型服务）。
 */

import {describe, expect, it} from "bun:test";

import type {ToolCatalogEntry} from "nbook/plugins/agent/shared/contracts";

import {toolKindOf} from "./backend/tool-kind";

const entry = (id: string, providerName: string, plugin: string, object?: {name: string; method: string}): ToolCatalogEntry => ({
    id,
    description: "",
    providerName,
    effect: "read",
    plugin,
    ...(object === undefined ? {} : {object: {...object, description: ""}}),
});

const CATALOG: readonly ToolCatalogEntry[] = [
    entry("nbook.agent.read", "read", "nbook.agent"),
    entry("nbook.agent.edit-replace", "edit_replace", "nbook.agent"),
    entry("nbook.canon.canon-chapters", "canon_chapters", "nbook.canon", {name: "canon", method: "chapters"}),
    entry("acme.tools.search", "acme_search", "acme.tools"),
    entry("acme.tools.go", "acme_go", "acme.tools", {name: "acme", method: "go"}),
];

describe("Spec issue-reports 输出 3：工具字段归类", () => {
    it("内置插件的工具照写交给模型的名字", () => {
        expect(toolKindOf(CATALOG, "read")).toBe("read");
        expect(toolKindOf(CATALOG, "edit_replace")).toBe("edit_replace");
    });

    it("第三方插件的工具记 plugin，不写它的名字", () => {
        expect(toolKindOf(CATALOG, "acme_search")).toBe("plugin");
    });

    it("写成 <对象名>.<方法名> 且对象与方法都已登记：内置的照写，第三方的记 plugin", () => {
        expect(toolKindOf(CATALOG, "canon.chapters")).toBe("canon.chapters");
        expect(toolKindOf(CATALOG, "acme.go")).toBe("plugin");
    });

    it("认不出的都记 other：目录里没有的名字、方法没登记的对象、大小写不同、贡献 id、空目录、读不到目录", () => {
        expect(toolKindOf(CATALOG, "mystery_tool")).toBe("other");
        expect(toolKindOf(CATALOG, "canon.nothing")).toBe("other");
        expect(toolKindOf(CATALOG, "nothing.chapters")).toBe("other");
        expect(toolKindOf(CATALOG, "Read")).toBe("other");
        expect(toolKindOf(CATALOG, "nbook.agent.read")).toBe("other");
        expect(toolKindOf(CATALOG, ".chapters")).toBe("other");
        expect(toolKindOf([], "read")).toBe("other");
        expect(toolKindOf(null, "read")).toBe("other");
    });
});
