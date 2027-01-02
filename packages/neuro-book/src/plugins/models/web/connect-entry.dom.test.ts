/**
 * 对话旁接入面板入口（connect-entry.ts）：验证“别的接法 → ChatGPT 账号”在初始快照未返回前不重复创建服务商、
 * 在途旧 `snapshot()` 不倒灌覆盖先到的 `events.changed`、新建后等快照推到再跳设置，以及写失败时回退打开设置添加页而不静默吞没。
 */

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h} from "vue";

import type {ModelsSnapshot, SnapshotProvider} from "@notnotype/nb-models/contract";

import {createFakeModelsRemote} from "./lab/fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_SNAPSHOT} from "./lab/sample";
import {boundPanel} from "./connect-entry";
import {createConnectPanel} from "./connect/panel-state";
import type {ModelsRemote} from "./models-store";

const ProbePanel = defineComponent({
    props: {
        chatgpt: {type: Object, default: null},
    },
    emits: ["signIn"],
    setup(props, {emit}) {
        return () => h("div", {"data-probe-connect": ""}, [
            h("span", {"data-chatgpt-state": props.chatgpt === null ? "none" : props.chatgpt.added ? "added" : "fresh"}),
            h("button", {type: "button", "data-trigger-signin": "", onClick: () => emit("signIn")}, "ChatGPT 账号"),
        ]);
    },
});

const mounted: Array<{unmount(): void}> = [];
const disposables: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const item of disposables.splice(0)) item.dispose();
    document.body.innerHTML = "";
});

const loginProvider = (id = "chatgpt"): SnapshotProvider => ({
    ...SAMPLE_LOGIN_PROVIDERS[0]!,
    id,
});

describe("ConnectPanelHost ChatGPT 账号入口防竞态与回退", () => {
    it("初始 snapshot 未返回前点击：等初始快照就绪后复用已有 chatgpt 服务商，不重复调 addProvider 建出 chatgpt-2", async () => {
        const snapshotWithLogin: ModelsSnapshot = {
            ...SAMPLE_SNAPSHOT,
            providers: [loginProvider("chatgpt")],
        };
        const base = createFakeModelsRemote(snapshotWithLogin).remote;
        let releaseSnapshot!: () => void;
        const snapshotGate = new Promise<void>((resolve) => {
            releaseSnapshot = resolve;
        });
        let addCalls = 0;
        const remote = new Proxy(base, {
            get(target, prop, receiver) {
                if (prop === "events") {
                    // 真实 nb-runtime RPC 的 events.changed.subscribe 建立订阅时不推送初始快照，初始状态只经 remote.snapshot({}) 拉取。
                    return {
                        changed: {
                            subscribe: async () => ({ok: true as const, value: {release: () => undefined}}),
                        },
                    };
                }
                if (prop === "snapshot") {
                    return async (input: Record<string, never>) => {
                        await snapshotGate;
                        return target.snapshot(input);
                    };
                }
                if (prop === "addProvider") {
                    return async (input: Parameters<ModelsRemote["addProvider"]>[0]) => {
                        addCalls += 1;
                        return target.addProvider(input);
                    };
                }
                return Reflect.get(target, prop, receiver);
            },
        }) as unknown as Parameters<typeof boundPanel>[2];

        const panel = createConnectPanel({remote: base as never, clock: systemClock});
        disposables.push(panel);
        await panel.load();

        const opened: Array<string | undefined> = [];
        const Host = boundPanel(ProbePanel, panel, remote, (focus) => void opened.push(focus));
        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();

        // snapshot 尚在途时点击“ChatGPT 账号”：此时不发 addProvider，也不提前跳错。
        await wrapper.get("[data-trigger-signin]").trigger("click");
        await flushPromises();
        expect(addCalls).toBe(0);
        expect(opened).toEqual([]);

        releaseSnapshot();
        await flushPromises();
        expect(addCalls).toBe(0);
        expect(opened).toEqual(["chatgpt"]);
        expect(wrapper.get("[data-chatgpt-state]").attributes("data-chatgpt-state")).toBe("added");
    });

    it("snapshot 在途期间先收到 events.changed 新推送：晚到的旧 snapshot 不会倒灌覆盖新列表", async () => {
        const base = createFakeModelsRemote({...SAMPLE_SNAPSHOT, providers: []}).remote;
        let releaseSnapshot!: () => void;
        const snapshotGate = new Promise<void>((resolve) => {
            releaseSnapshot = resolve;
        });
        const hooks: {pushedListener: ((snapshot: ModelsSnapshot) => void) | null} = {pushedListener: null};
        const remote = new Proxy(base, {
            get(target, prop, receiver) {
                if (prop === "events") {
                    return {
                        changed: {
                            subscribe: async (_input: Record<string, never>, listener: (s: ModelsSnapshot) => void) => {
                                hooks.pushedListener = listener;
                                return {ok: true as const, value: {release: () => { hooks.pushedListener = null; }}};
                            },
                        },
                    };
                }
                if (prop === "snapshot") {
                    return async () => {
                        await snapshotGate;
                        // 返回旧的空服务商快照。
                        return {ok: true as const, value: {...SAMPLE_SNAPSHOT, providers: []}};
                    };
                }
                return Reflect.get(target, prop, receiver);
            },
        }) as unknown as Parameters<typeof boundPanel>[2];

        const panel = createConnectPanel({remote: base as never, clock: systemClock});
        disposables.push(panel);
        await panel.load();

        const opened: Array<string | undefined> = [];
        const Host = boundPanel(ProbePanel, panel, remote, (focus) => void opened.push(focus));
        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();

        // 先推来含 chatgpt 的新快照，再放行晚到的旧空快照：状态必须保持 added，点击复用已有 chatgpt。
        hooks.pushedListener?.({...SAMPLE_SNAPSHOT, providers: [loginProvider("chatgpt")]});
        await flushPromises();
        expect(wrapper.get("[data-chatgpt-state]").attributes("data-chatgpt-state")).toBe("added");

        releaseSnapshot();
        await flushPromises();
        expect(wrapper.get("[data-chatgpt-state]").attributes("data-chatgpt-state")).toBe("added");

        await wrapper.get("[data-trigger-signin]").trigger("click");
        await flushPromises();
        expect(opened).toEqual(["chatgpt"]);
    });

    it("新建 chatgpt：等包含新 id 的快照推送到达后再调 openSettings(id)；addProvider 失败时回退 openSettings('add')", async () => {
        const fake = createFakeModelsRemote({...SAMPLE_SNAPSHOT, providers: []});
        const hooks: {pushedListener: ((snapshot: ModelsSnapshot) => void) | null; pendingPush: (() => void) | null} = {pushedListener: null, pendingPush: null};
        const remote = new Proxy(fake.remote, {
            get(target, prop, receiver) {
                if (prop === "events") {
                    return {
                        changed: {
                            subscribe: async (_input: Record<string, never>, listener: (s: ModelsSnapshot) => void) => {
                                hooks.pushedListener = (snap) => {
                                    // 把 addProvider 触发的快照推送扣住，验证 openSettings 一定会等推送落位。
                                    hooks.pendingPush = () => listener(snap);
                                };
                                return {ok: true as const, value: {release: () => { hooks.pushedListener = null; }}};
                            },
                        },
                    };
                }
                if (prop === "addProvider") {
                    return async (input: Parameters<ModelsRemote["addProvider"]>[0]) => {
                        const res = await target.addProvider(input);
                        if (res.ok && hooks.pushedListener !== null) {
                            const snap = await target.snapshot({});
                            if (snap.ok) hooks.pushedListener(snap.value);
                        }
                        return res;
                    };
                }
                return Reflect.get(target, prop, receiver);
            },
        }) as unknown as Parameters<typeof boundPanel>[2];

        const panel = createConnectPanel({remote: fake.remote as never, clock: systemClock});
        disposables.push(panel);
        await panel.load();

        const opened: Array<string | undefined> = [];
        const Host = boundPanel(ProbePanel, panel, remote, (focus) => void opened.push(focus));
        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();

        // 1. 先模拟写失败：不静默吞没，回退打开设置页添加视图（focus = "add"）。
        fake.failWrites(true);
        await wrapper.get("[data-trigger-signin]").trigger("click");
        await flushPromises();
        expect(opened.splice(0)).toEqual(["add"]);

        // 2. 恢复可写并再次点击：addProvider 已返回但快照推送尚未到达时还不跳；推送到达后立即以新 id 打开设置。
        fake.failWrites(false);
        await wrapper.get("[data-trigger-signin]").trigger("click");
        await flushPromises();
        expect(opened).toEqual([]);
        expect(hooks.pendingPush).not.toBeNull();

        hooks.pendingPush?.();
        await flushPromises();
        expect(opened).toEqual(["chatgpt"]);
    });
});
