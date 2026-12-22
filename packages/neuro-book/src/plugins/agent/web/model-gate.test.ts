/**
 * “还没有模型”的判断（model-gate.ts，agent/conversation.md 输出 79、connect.md“术语”）。
 */

import {describe, expect, it} from "bun:test";

import type {ModelsSnapshot} from "nbook/plugins/models/shared/contracts";

import {hasModelOf} from "./model-gate";

const role = (id: string, model: string | null) => ({id, model}) as ModelsSnapshot["roles"][number];
const snapshot = (roles: ReturnType<typeof role>[], providers: string[] = []) => ({roles, providers: providers.map((id) => ({id}))}) as unknown as ModelsSnapshot;

describe("还没有模型", () => {
    it("没有服务商、或加过服务商但没绑角色，都算还没有；绑着一个角色就算有（绑着但用不了的不算还没有）", () => {
        expect(hasModelOf({snapshot: snapshot([role("main", null)]), failed: false, profileModels: []})).toBe(false);
        expect(hasModelOf({snapshot: snapshot([role("main", null)], ["deepseek"]), failed: false, profileModels: []})).toBe(false);
        expect(hasModelOf({snapshot: snapshot([role("main", null), role("fast", "gone/x")]), failed: false, profileModels: []})).toBe(true);
    });

    it("Profile 指名了快照里那家的模型算有；指名的服务商不在快照里不算", () => {
        expect(hasModelOf({snapshot: snapshot([role("main", null)], ["deepseek"]), failed: false, profileModels: ["deepseek/deepseek-v4-flash"]})).toBe(true);
        expect(hasModelOf({snapshot: snapshot([role("main", null)], ["deepseek"]), failed: false, profileModels: ["gone/x"]})).toBe(false);
    });

    it("读不到模型服务当成有，还没读到为 null", () => {
        expect(hasModelOf({snapshot: null, failed: true, profileModels: []})).toBe(true);
        expect(hasModelOf({snapshot: null, failed: false, profileModels: []})).toBeNull();
    });
});
