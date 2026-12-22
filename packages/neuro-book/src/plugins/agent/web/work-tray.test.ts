/**
 * “派出去的活”的宿主一半（docs/specs/agent/conversation.md 输出 83、84）：只在 bot 主对话里有、汇总与收走、看一件读经过、停掉按运行各停一次、
 * 再试按有没有留着的话走 `resume` 或 `start`、追问以用户身份发给子会话（在跑时插话）、打开子会话。远程是记录调用的替身，树由测试直接推。
 */

import {describe, expect, test} from "bun:test";
import {nextTick, ref, shallowRef} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type {ActivityItem, LogItem} from "../shared/remote";
import type {TreeItem} from "../shared/subagents";
import type {DispatchTrees, RootTree} from "./dispatch";
import {createRunResults} from "./subagents-panel";
import {agentCatalogs} from "./text";
import {createWorkTray, localDismissals} from "./work-tray";
import type {DismissalStore} from "./work-tray";

const t = boundText<typeof zhCN>(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}), AGENT_TEXT_NAMESPACE);
const ROOT = "bot-lyra";
const item = (id: string, patch: Partial<TreeItem> = {}): TreeItem => ({id, parent: ROOT, callId: null, invocation: null, forked: false, profile: null, name: id, state: "idle", runs: [], ...patch});
const event = (seq: number, type: string, data: unknown): LogItem => ({kind: "event", event: {seq, type, data} as never});

function setup(options: {owner?: SessionOwner | null; items?: TreeItem[]; path?: LogItem[]; activity?: ActivityItem[]} = {}) {
    const sessionId = shallowRef<string | null>(ROOT);
    const owner = ref<SessionOwner | null | undefined>(options.owner === undefined ? {plugin: "nbook.bots", id: "lyra"} : options.owner);
    const acted: unknown[] = [];
    const trees = shallowRef<ReadonlyMap<string, RootTree>>(new Map([[ROOT, {items: options.items ?? [], failed: false}]]));
    const borrowed: string[] = [];
    const fakeTrees: DispatchTrees = {trees, borrow: (root) => {
        borrowed.push(root);
        return () => undefined;
    }, reload: () => undefined, dispose: () => undefined};
    const calls: [string, unknown][] = [];
    const answer = {ok: true as const, value: {}};
    const remote = {
        path: async (input: unknown) => {
            calls.push(["path", input]);
            return {ok: true as const, value: {items: options.path ?? [], more: false, next: 0}};
        },
        abort: async (input: unknown) => (calls.push(["abort", input]), answer),
        start: async (input: unknown) => (calls.push(["start", input]), answer),
        resume: async (input: unknown) => (calls.push(["resume", input]), answer),
        send: async (input: unknown) => (calls.push(["send", input]), answer),
        runResult: async () => ({ok: true as const, value: null}),
    };
    const memory = new Map<string, string>();
    const dismissals: DismissalStore = {get: (root) => memory.get(root) ?? null, set: (root, value) => void memory.set(root, value)};
    let ids = 0;
    const tray = createWorkTray({
        host: {sessionId, owner: owner as never, act: (action) => void acted.push(action)},
        trees: fakeTrees,
        remote: remote as never,
        activity: () => options.activity ?? [],
        results: createRunResults(() => undefined),
        errorText: () => null,
        t,
        locale: () => "zh-CN",
        now: () => 10_000,
        newId: () => `c${++ids}`,
        viewInSessions: () => undefined,
        dismissals,
        report: () => undefined,
    });
    return {tray, sessionId, owner, trees, borrowed, calls, acted, memory};
}
const settle = async () => {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("派出去的活（输出 83）", () => {
    test("只在 bot 的主对话里有：没有归属的会话没有这一条；一件都没派过时也没有", () => {
        expect(setup({owner: null, items: [item("a")]}).tray.tray.value).toBeNull();
        expect(setup({items: []}).tray.tray.value).toBeNull();
        const {tray, borrowed} = setup({items: [item("a", {state: "running", runId: "ra", startedAt: 1_000})]});
        expect(borrowed).toEqual([ROOT]);
        expect(tray.tray.value?.works.map((work) => [work.state, work.time])).toEqual([["run", "0:09"]]);
    });

    test("收走：都完了时收走、到有新的活或状态变了之前不出现，按会话记下", () => {
        const {tray, trees, memory} = setup({items: [item("a", {runs: [{runId: "r", reason: "completed", endedAt: 1}]})]});
        expect(tray.tray.value?.dismissed).toBe(false);
        tray.handle({type: "work.dismiss"});
        expect([tray.tray.value?.dismissed, memory.has(ROOT)]).toEqual([true, true]);
        trees.value = new Map([[ROOT, {items: [item("a", {runs: [{runId: "r", reason: "completed", endedAt: 1}]}), item("b", {state: "running", runId: "rb"})], failed: false}]]);
        expect(tray.tray.value?.dismissed).toBe(false);
    });

    test("看一件：读子会话的路径写经过；在做的停掉按整枝在跑的运行各停一次；读到的经过合并相连同一工具", async () => {
        const path = [
            event(1, "input", {text: "查霜降旧俗", by: {kind: "session", id: ROOT}}),
            event(2, "toolStarted", {callId: "x", tool: "nbook.agent.read", args: {path: "project://正文/第一章.md"}}),
            event(3, "toolResult", {callId: "x", status: "ok"}),
            event(4, "toolStarted", {callId: "y", tool: "nbook.agent.read", args: {path: "project://正文/第二章.md"}}),
            event(5, "toolResult", {callId: "y", status: "ok"}),
            event(6, "toolStarted", {callId: "z", tool: "nbook.web.search", args: {queries: ["霜降"]}}),
        ];
        const items = [item("a", {state: "running", runId: "ra", name: "查霜降旧俗"}), item("a1", {parent: "a", state: "running", runId: "ra1"})];
        const {tray, calls} = setup({items, path});
        tray.handle({type: "work.show", id: "a"});
        await settle();
        expect(tray.tray.value?.detail?.steps?.map((step) => [step.text, step.now])).toEqual([["读了《第一章》等 2 篇", false], ["在上网搜“霜降”", true]]);
        expect(tray.followUp.value).toEqual({title: "查霜降旧俗"});
        tray.handle({type: "work.stop", id: "a"});
        await settle();
        expect(calls.filter(([name]) => name === "abort").map(([, input]) => (input as {sessionId: string; runId: string}))).toMatchObject([{sessionId: "a", runId: "ra"}, {sessionId: "a1", runId: "ra1"}]);
    });

    test("追问：在做时插话（steer）、发出后清空输入框；叉之后不追问这一件；空闲时开一轮", async () => {
        const {tray, calls, acted, trees} = setup({items: [item("a", {state: "running", runId: "ra"})]});
        tray.handle({type: "work.show", id: "a"});
        tray.handle({type: "work.followUp", text: "顺便查立冬"});
        await settle();
        expect(calls.find(([name]) => name === "send")?.[1]).toMatchObject({sessionId: "a", input: {text: "顺便查立冬"}, mode: "steer"});
        expect(acted).toContainEqual({type: "composer.fill", text: ""});
        tray.handle({type: "work.followUpEnd"});
        expect(tray.followUp.value).toBeNull();
        trees.value = new Map([[ROOT, {items: [item("a", {runs: [{runId: "ra", reason: "completed", endedAt: 2}]})], failed: false}]]);
        tray.handle({type: "work.show", id: "a"});
        tray.handle({type: "work.followUp", text: "再看一遍"});
        await settle();
        const sends = calls.filter(([name]) => name === "send").map(([, input]) => input as Record<string, unknown>);
        expect(sends.at(-1)).not.toHaveProperty("mode");
        expect(sends.at(-1)).not.toHaveProperty("settlePending");
    });

    test("再试一次与接着做：有留着的话走 resume{keep}，没有就 start；打开会话选中子会话", async () => {
        const failed = setup({items: [item("a", {runs: [{runId: "r", reason: "error", endedAt: 1}]})]});
        expect(failed.tray.tray.value?.works[0]?.state).toBe("fail");
        failed.tray.handle({type: "work.show", id: "a"});
        expect(failed.tray.tray.value?.detail?.actions.again).toBe("retry");
        failed.tray.handle({type: "work.again", id: "a"});
        await settle();
        expect(failed.calls.find(([name]) => name === "start")?.[1]).toMatchObject({sessionId: "a"});
        const held = setup({items: [item("a", {runs: [{runId: "r", reason: "aborted", endedAt: 1}]})], activity: [{id: "a", state: "held", root: ROOT}]});
        held.tray.handle({type: "work.again", id: "a"});
        await settle();
        expect(held.calls.find(([name]) => name === "resume")?.[1]).toMatchObject({sessionId: "a", mode: "keep"});
        held.tray.handle({type: "work.openSession", id: "a"});
        expect(held.acted).toContainEqual({type: "session.select", sessionId: "a"});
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
