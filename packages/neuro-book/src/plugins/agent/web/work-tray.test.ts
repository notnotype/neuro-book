/**
 * “派出去的活”的宿主一半（docs/specs/agent/conversation.md 输出 83）：只在 bot 主对话里有、一行汇总与收走；
 * 展开清单、看一件、停掉、再试与追问由委托单（`delegates.ts`）承接。
 */

import {describe, expect, test} from "bun:test";
import {ref, shallowRef} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type {TreeItem} from "../shared/subagents";
import type {DispatchTrees, RootTree} from "./dispatch";
import {createRunResults} from "./subagents-panel";
import {agentCatalogs} from "./text";
import {createWorkTray, localDismissals} from "./work-tray";
import type {DismissalStore} from "./work-tray";

const t = boundText<typeof zhCN>(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}), AGENT_TEXT_NAMESPACE);
const ROOT = "bot-lyra";
const item = (id: string, patch: Partial<TreeItem> = {}): TreeItem => ({id, parent: ROOT, callId: null, invocation: null, forked: false, profile: null, name: id, state: "idle", runs: [], ...patch});

function setup(options: {owner?: SessionOwner | null; items?: TreeItem[]} = {}) {
    const sessionId = shallowRef<string | null>(ROOT);
    const owner = ref<SessionOwner | null | undefined>(options.owner === undefined ? {plugin: "nbook.bots", id: "lyra"} : options.owner);
    const trees = shallowRef<ReadonlyMap<string, RootTree>>(new Map([[ROOT, {items: options.items ?? [], failed: false}]]));
    const borrowed: string[] = [];
    const fakeTrees: DispatchTrees = {trees, borrow: (root) => {
        borrowed.push(root);
        return () => undefined;
    }, reload: () => undefined, dispose: () => undefined};
    const remote = {
        path: async () => ({ok: true as const, value: {items: [], more: false, next: 0}}),
        runResult: async () => ({ok: true as const, value: null}),
    };
    const memory = new Map<string, string>();
    const dismissals: DismissalStore = {get: (root) => memory.get(root) ?? null, set: (root, value) => void memory.set(root, value)};
    const tray = createWorkTray({
        host: {sessionId, owner: owner as never},
        trees: fakeTrees,
        remote: remote as never,
        results: createRunResults(() => undefined),
        errorText: () => null,
        t,
        locale: () => "zh-CN",
        now: () => 10_000,
        dismissals,
        report: () => undefined,
    });
    return {tray, sessionId, owner, trees, borrowed, memory};
}

describe("派出去的活（输出 83）", () => {
    test("只在 bot 的主对话里有：没有归属的会话没有这一条；一件都没派过时也没有", () => {
        expect(setup({owner: null, items: [item("a")]}).tray.tray.value).toBeNull();
        expect(setup({items: []}).tray.tray.value).toBeNull();
        const {tray, borrowed} = setup({items: [item("a", {state: "running", runId: "ra", startedAt: 1_000})]});
        expect(borrowed).toEqual([ROOT]);
        expect(tray.tray.value?.works.map((work) => [work.state, work.time])).toEqual([["run", "0:09"]]);
        expect(tray.tray.value?.open).toBe(false);
        expect(tray.tray.value?.detail).toBeNull();
    });

    test("收走：都完了时收走、到有新的活或状态变了之前不出现，按会话记下；其它 work.* 动作交回 false 给委托单承接", () => {
        const {tray, trees, memory} = setup({items: [item("a", {runs: [{runId: "r", reason: "completed", endedAt: 1}]})]});
        expect(tray.tray.value?.dismissed).toBe(false);
        expect(tray.handle({type: "work.show", id: "a"})).toBe(false);
        expect(tray.handle({type: "work.dismiss"})).toBe(true);
        expect([tray.tray.value?.dismissed, memory.has(ROOT)]).toEqual([true, true]);
        trees.value = new Map([[ROOT, {items: [item("a", {runs: [{runId: "r", reason: "completed", endedAt: 1}]}), item("b", {state: "running", runId: "rb"})], failed: false}]]);
        expect(tray.tray.value?.dismissed).toBe(false);
    });
});

describe("收走记录（浏览器本地，最近 50 场）", () => {
    test("超过 50 场丢最早的；读到坏值当没记过", () => {
        const data = new Map<string, string>();
        const storage = {getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value)};
        const store = localDismissals(storage);
        for (let index = 0; index < 51; index += 1) store.set(`s${index}`, `f${index}`);
        expect([store.get("s0"), store.get("s1"), store.get("s50")]).toEqual([null, "f1", "f50"]);
        data.set("nbook.agent.dispatch-dismissed", "{坏");
        expect(store.get("s1")).toBeNull();
    });
});
