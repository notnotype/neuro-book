/**
 * 模型粗品牌归类与筛选（model-brands.ts）：覆盖 6 大品牌归类（含带厂商路径前缀的 id）、多条件筛选与分组排序。
 */

import type {ModelRow} from "@notnotype/nb-models/contract";
import {describe, expect, it} from "bun:test";

import {activeFilterCount, EMPTY_MODEL_FILTERS, filterModelRows, groupByBrand, modelBrandOf, presentBrandsOf, shortModelIds, stripGroupPrefix} from "./model-brands";

const row = (id: string, patch: Partial<ModelRow> = {}): ModelRow => ({
    id,
    name: patch.name ?? id,
    group: patch.group ?? id.split("-")[0] ?? null,
    enabled: patch.enabled ?? true,
    origin: "source",
    kind: "chat",
    contextWindow: patch.contextWindow === undefined ? 128_000 : patch.contextWindow,
    maxOutput: 8192,
    vision: patch.vision ?? false,
    reasoning: patch.reasoning ?? false,
    efforts: [],
    thinking: {kind: "none"},
    compaction: null,
    price: null,
    headers: {},
    status: patch.contextWindow === null ? "incomplete" : "ok",
    usable: patch.contextWindow !== null,
    unlisted: false,
    overridden: [],
    source: null,
    ...patch,
}) as ModelRow;

describe("modelBrandOf", () => {
    it("把常见模型 id 与带路径前缀的 id 归进 6 大粗品牌", () => {
        expect(modelBrandOf(row("claude-sonnet-4-5"))).toBe("Claude");
        expect(modelBrandOf(row("anthropic/claude-3.7-sonnet"))).toBe("Claude");
        expect(modelBrandOf(row("gpt-5-mini"))).toBe("GPT");
        expect(modelBrandOf(row("o3-mini"))).toBe("GPT");
        expect(modelBrandOf(row("openai/o4-mini"))).toBe("GPT");
        expect(modelBrandOf(row("gemini-2.5-pro"))).toBe("Gemini");
        expect(modelBrandOf(row("deepseek-v4-pro"))).toBe("DeepSeek");
        expect(modelBrandOf(row("qwen3-235b-a22b"))).toBe("Qwen");
        expect(modelBrandOf(row("qwq-32b"))).toBe("Qwen");
        expect(modelBrandOf(row("glm-4.5"))).toBe("other");
        expect(modelBrandOf(row("kimi-k2"))).toBe("other");
    });
});

describe("筛选与分组", () => {
    const sample = [
        row("claude-sonnet-4-5", {name: "Claude Sonnet 4.5", vision: true, reasoning: true, enabled: true}),
        row("gpt-4o-mini", {name: "GPT-4o Mini", vision: true, reasoning: false, enabled: false}),
        row("deepseek-r1", {name: "DeepSeek R1", vision: false, reasoning: true, enabled: true}),
        row("relay-beta", {name: "Relay Beta", contextWindow: null, enabled: false}),
    ];

    it("按固定顺序产出粗品牌分组与启用计数", () => {
        const groups = groupByBrand(sample);
        expect(groups.map((group) => [group.brand, group.enabledCount, group.models.length])).toEqual([
            ["Claude", 1, 1],
            ["GPT", 0, 1],
            ["DeepSeek", 1, 1],
            ["other", 0, 1],
        ]);
        expect(presentBrandsOf(sample)).toEqual(["Claude", "GPT", "DeepSeek", "other"]);
    });

    it("支持组合筛选与搜索词过滤", () => {
        const filters = {...EMPTY_MODEL_FILTERS, enabled: true, reasoning: true};
        expect(activeFilterCount(filters)).toBe(2);
        expect(filterModelRows(sample, "", filters).map((item) => item.id)).toEqual(["claude-sonnet-4-5", "deepseek-r1"]);
        expect(filterModelRows(sample, "sonnet", filters).map((item) => item.id)).toEqual(["claude-sonnet-4-5"]);
        expect(filterModelRows(sample, "", {...EMPTY_MODEL_FILTERS, missingCtx: true}).map((item) => item.id)).toEqual(["relay-beta"]);
        expect(filterModelRows(sample, "", {...EMPTY_MODEL_FILTERS, brand: "GPT", vision: true}).map((item) => item.id)).toEqual(["gpt-4o-mini"]);
    });
});

describe("stripGroupPrefix 与 shortModelIds", () => {
    it("去掉与品牌分组重复的厂商路径前缀，保留其余前缀与无前缀 id", () => {
        expect(stripGroupPrefix("anthropic/claude-opus-5.6", "Claude")).toBe("claude-opus-5.6");
        expect(stripGroupPrefix("openai/gpt-5-mini", "GPT")).toBe("gpt-5-mini");
        expect(stripGroupPrefix("google/gemini-2.5-pro", "Gemini")).toBe("gemini-2.5-pro");
        expect(stripGroupPrefix("deepseek/deepseek-chat", "DeepSeek")).toBe("deepseek-chat");
        expect(stripGroupPrefix("qwen/qwen3-235b", "Qwen")).toBe("qwen3-235b");
        expect(stripGroupPrefix("alibaba/qwen-max", "Qwen")).toBe("qwen-max");
        expect(stripGroupPrefix("x-ai/grok-4", "other")).toBe("x-ai/grok-4");
        expect(stripGroupPrefix("anthropic/claude-opus-5.6", null)).toBe("anthropic/claude-opus-5.6");
        expect(stripGroupPrefix("deepseek-v4-flash", "DeepSeek")).toBe("deepseek-v4-flash");
    });

    it("同组去前缀后若出现冲突，冲突项退回完整 id 以免歧义", () => {
        const ids = shortModelIds([
            row("anthropic/claude-opus-5"),
            row("claude/claude-opus-5"),
            row("anthropic/claude-sonnet-4.5"),
        ], "Claude");
        expect(ids.get("anthropic/claude-opus-5")).toBe("anthropic/claude-opus-5");
        expect(ids.get("claude/claude-opus-5")).toBe("claude/claude-opus-5");
        expect(ids.get("anthropic/claude-sonnet-4.5")).toBe("claude-sonnet-4.5");
    });
});
