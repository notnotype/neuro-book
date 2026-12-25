/**
 * 别处嵌的审批模式控件（docs/specs/agent/conversation.md 输出 67）的界面一层：宿主包好的组件挂起来，经菜单选、经属性看结果。读写的
 * 时序（帧、回执、只读、重取）在 `session-host.test.ts` 经真实服务端测；这里的远程是脚本化的会话，形状与 `agentSessionsContract`
 * 一致，测宿主组件自己的事：换会话、卸载时退订，以及展示组件的文字与读屏。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {approvalModeControlHost} from "./approval-mode-control";
import ApprovalModeControl from "./components/ApprovalModeControl.vue";
import {agentCatalogs} from "./text";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

type Result = {readonly ok: true; readonly value: {readonly value: unknown; readonly seq: number; readonly replayed: boolean}} | {readonly ok: false; readonly code: string};
interface Subscription {
    readonly sessionId: string;
    readonly listener: (frame: unknown) => void;
    released: boolean;
}

/**
 * 脚本化的会话：快照按会话交回 `modes` 里的值与当前的只读原因；订阅记下每个会话的监听与有没有取消，`push` 给这个会话的每个监听推帧
 * （取消过的也推：模拟取消之后晚到的帧）；写入按 `answer` 交回，记下每次的补丁。
 */
function scriptedRemote(options: {readonly modes?: Readonly<Record<string, string>>; readonly readOnly?: string; readonly answer?: () => Promise<Result>} = {}) {
    const writes: unknown[] = [];
    const subscriptions: Subscription[] = [];
    let readOnly = options.readOnly ?? null;
    const remote = {
        snapshot: async ({sessionId}: {readonly sessionId: string}) => ({ok: true as const, value: {head: 3, settings: {approvalMode: options.modes?.[sessionId] ?? "ask"}, readOnly: readOnly === null ? null : {code: readOnly}, status: {state: "idle"}}}),
        changeSettings: async (input: {readonly patch: unknown}) => {
            writes.push(input.patch);
            return options.answer?.() ?? ({ok: true as const, value: {value: null, seq: 4, replayed: false}});
        },
        events: {frames: {subscribe: async ({sessionId}: {readonly sessionId: string}, listener: (frame: unknown) => void) => {
            const entry: Subscription = {sessionId, listener, released: false};
            subscriptions.push(entry);
            return {ok: true as const, value: {release: () => {
                entry.released = true;
            }}};
        }}},
    };
    return {
        remote: remote as never,
        writes,
        subscriptions,
        becomeReadOnly(code: string) {
            readOnly = code;
        },
        push(sessionId: string, frame: unknown) {
            for (const entry of subscriptions) if (entry.sessionId === sessionId) entry.listener(frame);
        },
    };
}

const modeChanged = (seq: number, approvalMode: string) => ({type: "log", item: {kind: "event", event: {seq, type: "settingsChanged", data: {extension: "core", patch: {approvalMode}}}}});

function render(remote: ReturnType<typeof scriptedRemote>, options: {readonly sessionId?: string; readonly locale?: DisplayLocale} = {}) {
    const text = createHostTextEngine({locale: options.locale ?? "zh-CN", strict: true});
    text.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
    let ids = 0;
    const diagnosed: string[] = [];
    const host = approvalModeControlHost(ApprovalModeControl, {remote: remote.remote, text: text.port, newId: () => `c${(ids += 1)}`, diagnose: (code) => void diagnosed.push(code)});
    const reports: Array<{subject: string; failure: {reason: string; uncertain?: boolean}}> = [];
    const wrapper = mount(host, {props: {sessionId: options.sessionId ?? "s1", report: (subject: string, failure: {reason: string; uncertain?: boolean}) => void reports.push({subject, failure})}, attachTo: document.body, global: {provide: provideText(text.port)}});
    let mounted = true;
    cleanup.push(() => {
        if (mounted) wrapper.unmount();
    });
    return {wrapper, reports, diagnosed, unmount: () => {
        mounted = false;
        wrapper.unmount();
    }};
}

const root = () => document.querySelector<HTMLElement>("[data-approval-mode-control]")!;
const trigger = () => document.querySelector<HTMLButtonElement>("[data-approval-mode-trigger]")!;
const label = () => trigger().querySelector(".approval-control__label")?.textContent;

/** 像用户那样打开菜单（焦点放到触发器上按↓），交回列出的各项（菜单画在 body 下）。 */
async function openMenu(): Promise<HTMLElement[]> {
    trigger().focus();
    trigger().dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
    for (let index = 0; index < 8; index += 1) await nextTick();
    return [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
}

describe("别处嵌的审批模式控件（输出 67）", () => {
    it("两档与对话里的一样，当前一档勾上；选了先显示新的，写进核心设置", async () => {
        const remote = scriptedRemote({modes: {s1: "yolo"}});
        render(remote);
        await waitUntil("读到会话", () => label() === "都放手");
        expect(trigger().getAttribute("aria-label")).toBe("审批模式：都放手");
        const items = await openMenu();
        expect(items.map((item) => [item.textContent?.includes(item.getAttribute("title") ?? "\u0000"), item.getAttribute("aria-checked")])).toEqual([[true, "true"], [true, "false"]]);
        items[1]!.click();
        await waitUntil("换成新的", () => label() === "执行前先问");
        expect(remote.writes).toEqual([{core: {approvalMode: "ask"}}]);
    });

    it.each(["allow-writes", "auto"])("会话停在旧的档位 %s：显示成“执行前先问”，再选一次就换成它", async (mode) => {
        const remote = scriptedRemote({modes: {s1: mode}});
        render(remote);
        await waitUntil("读到会话", () => label() === "执行前先问");
        const items = await openMenu();
        expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual(["false", "true"]);
        items[1]!.click();
        await waitUntil("写进会话", () => remote.writes.length === 1);
        expect(remote.writes).toEqual([{core: {approvalMode: "ask"}}]);
    });

    it("写失败回到原值并经 report 交给设置窗口", async () => {
        const remote = scriptedRemote({answer: async () => ({ok: false, code: "invalid-value"})});
        const {reports} = render(remote);
        await waitUntil("读到会话", () => label() === "执行前先问");
        (await openMenu())[0]!.click();
        await waitUntil("通知", () => reports.length === 1);
        expect(reports[0]).toEqual({subject: "审批模式", failure: {reason: "这个会话不支持这一档"}});
        await waitUntil("回到原值", () => label() === "执行前先问");
    });

    it("会话只读时触发器停用，下面写原因并指给读屏", async () => {
        render(scriptedRemote({modes: {s1: "yolo"}, readOnly: "unknown-profile"}));
        await waitUntil("停用", () => root().getAttribute("data-state") === "disabled");
        expect([trigger().disabled, label()]).toEqual([true, "都放手"]);
        const reason = document.querySelector<HTMLElement>("[data-approval-mode-reason]")!;
        expect(reason.textContent).toBe("会话用的 Profile 不在了，会话只读");
        expect(trigger().getAttribute("aria-describedby")).toBe(reason.id);
    });

    it("开着时变成只读：原因进一直在的 role=status 区域，读屏会播报", async () => {
        const remote = scriptedRemote();
        render(remote);
        await waitUntil("读到会话", () => label() === "执行前先问");
        const region = root().querySelector<HTMLElement>("[role=status]");
        expect(region).not.toBeNull();
        expect(region!.textContent).toBe("");
        remote.becomeReadOnly("unknown-profile");
        remote.push("s1", {type: "diagnostic", diagnostic: {code: "unknown-profile"}});
        await waitUntil("停用", () => root().getAttribute("data-state") === "disabled");
        expect(root().querySelector("[role=status]")).toBe(region);
        expect(region!.querySelector("[data-approval-mode-reason]")?.textContent).toBe("会话用的 Profile 不在了，会话只读");
    });

    it("换 sessionId 时退掉旧的订阅、读新的会话，旧订阅晚到的帧不改显示；卸载时退订", async () => {
        const remote = scriptedRemote({modes: {s1: "ask", s2: "yolo"}});
        const {wrapper, unmount} = render(remote);
        await waitUntil("读到 s1", () => label() === "执行前先问");
        await wrapper.setProps({sessionId: "s2"});
        await waitUntil("读到 s2", () => label() === "都放手");
        expect(remote.subscriptions.map((entry) => [entry.sessionId, entry.released])).toEqual([["s1", true], ["s2", false]]);
        remote.push("s1", modeChanged(10, "ask"));
        await nextTick();
        expect(label()).toBe("都放手");
        remote.push("s2", modeChanged(11, "ask"));
        await waitUntil("跟着 s2 的帧", () => label() === "执行前先问");
        unmount();
        expect(remote.subscriptions.map((entry) => entry.released)).toEqual([true, true]);
    });

    it("英文界面：触发器的可读名字用英文的分隔符", async () => {
        render(scriptedRemote({modes: {s1: "ask"}}), {locale: "en-US"});
        await waitUntil("读到会话", () => trigger().getAttribute("aria-label")?.startsWith("Approval mode") === true && label() !== "Loading");
        expect(trigger().getAttribute("aria-label")).toBe(`Approval mode: ${label()}`);
    });
});
