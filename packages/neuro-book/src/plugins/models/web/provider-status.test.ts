/**
 * provider-status.ts 的纯函数行为测试：验证“谁来做”顶部分段红点（`hasRoleAttention`）与连接故障判定。
 */

import type {ModelsSnapshot, SnapshotProvider, SnapshotRole} from "@notnotype/nb-models/contract";
import {describe, expect, it} from "bun:test";

import type {CheckState} from "./models-store";
import {hasRoleAttention} from "./provider-status";

function makeProvider(patch: Partial<SnapshotProvider> = {}): SnapshotProvider {
    return {
        id: "deepseek",
        template: "deepseek",
        name: "DeepSeek",
        icon: null,
        baseUrl: null,
        templateBaseUrl: "https://api.deepseek.com",
        api: "openai-completions",
        templateApi: "openai-completions",
        region: null,
        auth: "default",
        headers: {},
        proxy: null,
        followSource: true,
        key: {kind: "stored"},
        source: {state: "ok", refreshing: false, checkedAt: 1_700_000_000_000, error: null},
        connection: "conn-1",
        modelCount: 2,
        enabledCount: 2,
        modelsRevision: "rev-1",
        ...patch,
    } as SnapshotProvider;
}

function makeRole(patch: Partial<SnapshotRole> = {}): SnapshotRole {
    return {
        id: "main",
        name: "主力",
        description: "",
        axis: "gradient",
        builtin: true,
        icon: null,
        model: "deepseek/deepseek-v4",
        effort: null,
        status: "ok",
        ...patch,
    } as SnapshotRole;
}

function makeSnapshot(providers: SnapshotProvider[], roles: SnapshotRole[]): ModelsSnapshot {
    return {providers, roles} as ModelsSnapshot;
}

describe("hasRoleAttention", () => {
    it("仅绑定主力且所属服务商健康、其余非主力角色未绑定（跟随主力）时返回 false", () => {
        const snapshot = makeSnapshot(
            [makeProvider()],
            [
                makeRole({id: "main"}),
                makeRole({id: "fast", model: null, status: "ok"}),
                makeRole({id: "compaction", axis: "specialist", model: null, status: "ok"}),
                makeRole({id: "prose", axis: "specialist", model: null, status: "ok"}),
                makeRole({id: "plot", axis: "specialist", model: null, status: "ok"}),
            ],
        );
        expect(hasRoleAttention(snapshot, new Map())).toBe(false);
    });

    it("主力未绑定，或显式绑定了模型的角色模型不可用或无凭据时返回 true", () => {
        const provider = makeProvider();
        expect(hasRoleAttention(makeSnapshot([provider], [makeRole({id: "main", model: null, status: "unbound"})]), new Map())).toBe(true);
        expect(hasRoleAttention(makeSnapshot([provider], [makeRole({status: "unknown-model"})]), new Map())).toBe(true);
        expect(hasRoleAttention(makeSnapshot([provider], [makeRole({status: "no-credentials"})]), new Map())).toBe(true);
        expect(hasRoleAttention(makeSnapshot([provider], [makeRole({id: "main"}), makeRole({id: "deep", model: "deepseek/gone", status: "unknown-model"})]), new Map())).toBe(true);
    });

    it("角色绑定的服务商拉取报错、额度用完或测出鉴权失败时返回 true；无关服务商出错不影响", () => {
        const healthy = makeProvider({id: "deepseek"});
        const broken = makeProvider({id: "openai", source: {state: "ok", refreshing: false, checkedAt: null, error: {reason: "auth", message: "401"}}});
        const limitedChatgpt = makeProvider({id: "chatgpt", key: {kind: "login", state: "signed-in", account: "a@b.com", error: null, limited: true}});

        // 绑定在健康服务商上，别家报错不亮红点。
        expect(hasRoleAttention(makeSnapshot([healthy, broken], [makeRole({model: "deepseek/deepseek-v4"})]), new Map())).toBe(false);
        // 绑定在拉取报错的服务商上，亮红点。
        expect(hasRoleAttention(makeSnapshot([healthy, broken], [makeRole({model: "openai/gpt-5"})]), new Map())).toBe(true);
        // 绑定在套餐额度用完的登录型服务商上，亮红点。
        expect(hasRoleAttention(makeSnapshot([limitedChatgpt], [makeRole({model: "chatgpt/gpt-5"})]), new Map())).toBe(true);
        // 绑定在健康服务商上，但该服务商有模型测出 401 鉴权失败，亮红点。
        const checks = new Map<string, CheckState>([
            ["deepseek/deepseek-v4", {status: "done", at: 1, result: {ok: false, kind: "auth", code: "401", raw: "401"}}],
        ]);
        expect(hasRoleAttention(makeSnapshot([healthy], [makeRole({model: "deepseek/deepseek-v4"})]), checks)).toBe(true);
    });
});
