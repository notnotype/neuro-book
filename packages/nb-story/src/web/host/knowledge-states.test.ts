import {describe, expect, it} from "bun:test";

import {buildKnowledgeStateOptions, KNOWLEDGE_STATE_SPECS} from "./knowledge-states";

describe("知情状态筛选选项", () => {
    it("按固定顺序列出全部与 5 种知情态，且每项都带线条图标", () => {
        const options = buildKnowledgeStateOptions({all: 12, knows: 5, believes: 2, suspects: 0, heard: 3, unaware: 1});
        expect(options.map(option => option.value)).toEqual(["", "knows", "believes", "suspects", "heard", "unaware"]);
        expect(options.map(option => option.label)).toEqual(["全部", "知道", "认为", "怀疑", "听说", "不知道"]);
        expect(options.every(option => typeof option.iconClass === "string" && option.iconClass.startsWith("i-lucide-"))).toBe(true);
        expect(options.map(option => option.count)).toEqual([12, 5, 2, 0, 3, 1]);
    });

    it("条数尚未返回时不写 count 字段，避免 hideEmpty 在加载阶段提前隐藏选项", () => {
        const options = buildKnowledgeStateOptions({});
        expect(options).toHaveLength(KNOWLEDGE_STATE_SPECS.length + 1);
        for (const option of options) {
            expect(option.count).toBeUndefined();
        }
    });
});
