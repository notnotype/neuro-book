/**
 * 报告里“工具”字段的归类（docs/specs/feedback/issue-reports.md 输出 3）：目录是 `agentKey.toolCatalog()` 交出的数据形状，
 * 这里按它的类型直接写。接上 `agentKey` 目录的路径在 `issues.test.ts`（场地给一个只有 `toolCatalog` 与 `onToolFailed` 的 `agentKey` 替身）。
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
    entry("nbook.page-agent.snapshot", "ui_snapshot", "nbook.page-agent", {name: "ui", method: "snapshot"}),
    entry("acme.tools.search", "acme_search", "acme.tools"),
    entry("acme.tools.go", "acme_go", "acme.tools", {name: "acme", method: "go"}),
];

describe("Spec issue-reports 输出 3：工具字段归类", () => {
    it("内置插件的工具照写交给模型的名字，并容忍完整贡献 id、大小写与连字符变体", () => {
        expect(toolKindOf(CATALOG, "read")).toBe("read");
        expect(toolKindOf(CATALOG, "Read")).toBe("read");
        expect(toolKindOf(CATALOG, "nbook.agent.read")).toBe("read");
        expect(toolKindOf(CATALOG, "edit_replace")).toBe("edit_replace");
        expect(toolKindOf(CATALOG, "edit-replace")).toBe("edit_replace");
        expect(toolKindOf(CATALOG, "nbook.agent.edit-replace")).toBe("edit_replace");
    });

    it("第三方插件的工具（含 id、对象名与大小写变体）一律记 plugin，不泄露插件名", () => {
        expect(toolKindOf(CATALOG, "acme_search")).toBe("plugin");
        expect(toolKindOf(CATALOG, "acme-search")).toBe("plugin");
        expect(toolKindOf(CATALOG, "acme.tools.search")).toBe("plugin");
        expect(toolKindOf(CATALOG, "acme.go")).toBe("plugin");
        expect(toolKindOf(CATALOG, "acme")).toBe("plugin");
    });

    it("写成 <对象名>.<方法名>、完整 id 或仅对象名：内置的规范化写出", () => {
        expect(toolKindOf(CATALOG, "canon.chapters")).toBe("canon.chapters");
        expect(toolKindOf(CATALOG, "Canon.Chapters")).toBe("canon.chapters");
        expect(toolKindOf(CATALOG, "nbook.canon.canon-chapters")).toBe("canon.chapters");
        expect(toolKindOf(CATALOG, "canon")).toBe("canon");
        expect(toolKindOf(CATALOG, "ui.snapshot")).toBe("ui.snapshot");
        expect(toolKindOf(CATALOG, "ui")).toBe("ui");
    });

    it("内置非工具模块与内置 CLI 子命令白名单准确识别，且不放行自由参数", () => {
        expect(toolKindOf(CATALOG, "cli")).toBe("cli");
        expect(toolKindOf(CATALOG, "Provider")).toBe("provider");
        expect(toolKindOf(CATALOG, "compaction")).toBe("compaction");
        expect(toolKindOf(CATALOG, "nbook tool")).toBe("nbook tool");
        expect(toolKindOf(CATALOG, "NBSTORY   query")).toBe("nbstory query");
        expect(toolKindOf(CATALOG, "nbook secret-book-name")).toBe("other");
        expect(toolKindOf(CATALOG, "nbook tool --project foo")).toBe("other");
    });

    it("认不出的都记 other：目录里没有的名字、方法没登记的对象、空目录、读不到目录时的工具名", () => {
        expect(toolKindOf(CATALOG, "mystery_tool")).toBe("other");
        expect(toolKindOf(CATALOG, "canon.nothing")).toBe("other");
        expect(toolKindOf(CATALOG, "nothing.chapters")).toBe("other");
        expect(toolKindOf(CATALOG, ".chapters")).toBe("other");
        expect(toolKindOf([], "read")).toBe("other");
        expect(toolKindOf(null, "read")).toBe("other");
        expect(toolKindOf(null, "cli")).toBe("cli");
    });
});
