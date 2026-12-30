/**
 * “还没有模型”的判断（model-gate.ts，agent/conversation.md 输出 79、connect.md“术语”）。
 */

import {describe, expect, it} from "bun:test";

import type {ModelsSnapshot} from "nbook/plugins/models/shared/contracts";

import {nextTick, shallowRef} from "vue";

import {createModelConnect, hasAnyModel, hasModelOf, noModelDoorOf} from "./model-gate";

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

    it("只连着外部 Agent 也算有；内置没有、外部的缓存还没读完时先不下结论", () => {
        expect(hasAnyModel(false, {connected: true, settled: true})).toBe(true);
        expect(hasAnyModel(false, {connected: false, settled: true})).toBe(false);
        expect(hasAnyModel(false, {connected: false, settled: false})).toBeNull();
        expect(hasAnyModel(null, {connected: true, settled: true})).toBeNull();
        expect(hasAnyModel(true, {connected: false, settled: false})).toBe(true);
    });

    it("统一第一屏身份：星璃用内置立绘（avatar 为 null），其他 Bot 保留其头像，无联系人回落空名字（显示“AI”）", () => {
        expect(noModelDoorOf({key: "nbook.bots/lyra", name: "星璃", avatar: "/lyra.png"})).toEqual({kind: "no-model", name: "星璃", avatar: null});
        expect(noModelDoorOf({key: "nbook.bots/vega", name: "织女", avatar: "/vega.png"})).toEqual({kind: "no-model", name: "织女", avatar: "/vega.png"});
        expect(noModelDoorOf(null)).toEqual({kind: "no-model", name: "", avatar: null});
    });
});

describe("窗口里的接上模型", () => {
    const setup = (service: boolean) => {
        const hasModel = shallowRef<boolean | null>(false);
        const calls: string[] = [];
        const panel = {name: "FakePanel"};
        const connect = createModelConnect({
            hasModel,
            service: service ? {load: async () => panel, reset: () => void calls.push("reset")} : null,
            openSettings: () => void calls.push("settings"),
            report: (message) => void calls.push(`report:${message}`),
            onConnected: (position, origin) => void calls.push(`connected:${position}:${origin}`),
        });
        return {hasModel, calls, panel, connect};
    };

    it("打开：面板加载好后只画在打开它的位置；接好了先报从哪里打开的，再收起、让面板回到选一家", async () => {
        const {hasModel, calls, panel, connect} = setup(true);
        connect.open("view", "notice");
        await Promise.resolve();
        await nextTick();
        expect(connect.panelAt("view")).toEqual(panel);
        expect(connect.panelAt("desk")).toBeNull();
        hasModel.value = true;
        await nextTick();
        expect(calls).toEqual(["connected:view:notice", "reset"]);
        expect(connect.panelAt("view")).toBeNull();
        // 用外部 Agent 开始聊走同一条路，不等内置模型。
        connect.open("view");
        connect.finish();
        expect(calls.slice(2)).toEqual(["connected:view:door", "reset"]);
        expect(connect.position()).toBeNull();
        connect.dispose();
    });

    it("返回：收起，之后接好了也不报；没有面板服务时按钮去设置", async () => {
        const {hasModel, calls, connect} = setup(true);
        connect.open("view");
        connect.leave();
        hasModel.value = true;
        await nextTick();
        expect(calls).toEqual([]);
        connect.dispose();
        const bare = setup(false);
        bare.connect.open("view");
        expect(bare.calls).toEqual(["settings"]);
        expect(bare.connect.panelAt("view")).toBeNull();
        bare.connect.dispose();
    });
});
