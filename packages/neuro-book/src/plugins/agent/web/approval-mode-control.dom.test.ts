/**
 * 别处嵌的审批模式控件（docs/specs/agent/conversation.md 输出 67）的界面一层：宿主包好的组件挂起来，经菜单选、经属性看结果。读写的
 * 时序（帧、回执、只读）在 `session-host.test.ts` 经真实服务端测；这里的远程是脚本化的替身，形状与 `agentSessionsContract` 一致。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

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

/** 脚本化的会话：快照交回 `mode` 与 `readOnly`；写入按 `answer` 交回，记下每次的补丁。 */
function fakeRemote(options: {readonly mode?: string; readonly readOnly?: string; readonly answer?: () => Promise<Result>} = {}) {
    const writes: unknown[] = [];
    const remote = {
        snapshot: async () => ({ok: true as const, value: {head: 3, settings: {approvalMode: options.mode ?? "ask"}, readOnly: options.readOnly === undefined ? null : {code: options.readOnly}, status: {state: "idle"}}}),
        changeSettings: async (input: {readonly patch: unknown}) => {
            writes.push(input.patch);
            return options.answer?.() ?? ({ok: true as const, value: {value: null, seq: 4, replayed: false}});
        },
        events: {frames: {subscribe: async () => ({ok: true as const, value: {release: () => undefined}})}},
    };
    return {remote: remote as never, writes};
}

function render(remote: ReturnType<typeof fakeRemote>) {
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
    let ids = 0;
    const host = approvalModeControlHost(ApprovalModeControl, {remote: remote.remote, text: text.port, newId: () => `c${(ids += 1)}`});
    const reports: Array<{subject: string; failure: {reason: string; uncertain?: boolean}}> = [];
    const wrapper = mount(host, {props: {sessionId: "s1", report: (subject: string, failure: {reason: string; uncertain?: boolean}) => void reports.push({subject, failure})}, attachTo: document.body, global: {provide: provideText(text.port)}});
    cleanup.push(() => wrapper.unmount());
    return {wrapper, reports};
}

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
    it("四档与对话里的一样，当前一档勾上；选了先显示新的，写进核心设置", async () => {
        const remote = fakeRemote({mode: "allow-writes"});
        render(remote);
        await waitUntil("读到会话", () => label() === "放行写入");
        const items = await openMenu();
        expect(items.map((item) => [item.textContent?.includes(item.getAttribute("title") ?? "\u0000"), item.getAttribute("aria-checked")])).toEqual([[true, "false"], [true, "true"], [true, "false"], [true, "false"]]);
        items[2]!.click();
        await waitUntil("换成新的", () => label() === "自动判断");
        expect(remote.writes).toEqual([{core: {approvalMode: "auto"}}]);
    });

    it("写失败回到原值并经 report 交给设置窗口", async () => {
        const remote = fakeRemote({answer: async () => ({ok: false, code: "invalid-value"})});
        const {reports} = render(remote);
        await waitUntil("读到会话", () => label() === "每次询问");
        (await openMenu())[3]!.click();
        await waitUntil("通知", () => reports.length === 1);
        expect(reports[0]).toEqual({subject: "审批模式", failure: {reason: "会话没有接受（invalid-value）"}});
        await waitUntil("回到原值", () => label() === "每次询问");
    });

    it("会话只读时触发器停用，下面写原因并指给读屏", async () => {
        render(fakeRemote({mode: "auto", readOnly: "unknown-profile"}));
        await waitUntil("停用", () => document.querySelector("[data-approval-mode-control]")?.getAttribute("data-state") === "disabled");
        expect([trigger().disabled, label()]).toEqual([true, "自动判断"]);
        const reason = document.querySelector<HTMLElement>("[data-approval-mode-reason]")!;
        expect(reason.textContent).toBe("会话用的 Profile 不在了，会话只读");
        expect(trigger().getAttribute("aria-describedby")).toBe(reason.id);
    });
});
