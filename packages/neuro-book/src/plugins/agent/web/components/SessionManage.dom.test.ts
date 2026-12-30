/** SessionManage（同名 .md）：改名与删除先问再发，取消不发；改完焦点还给那一行。 */

import type {AgentViewAction} from "@notnotype/nb-agent-ui";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {agentCatalogs} from "../text";
import SessionManage from "./SessionManage.vue";

let unmount = (): void => undefined;
afterEach(() => {
    unmount();
    document.body.innerHTML = "";
});

function open() {
    const row = document.createElement("button");
    document.body.append(row);
    const sent: AgentViewAction[] = [];
    const wrapper = mount(SessionManage, {
        props: {
            host: {act: (action: AgentViewAction) => void sent.push(action)},
            rowOf: () => row,
            describe: (id: string) => (id === "chat-1" ? {title: "旧稿的伏笔", source: "Codex"} : null),
            renamed: async () => undefined,
        },
        global: {provide: provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))},
        attachTo: document.body,
    });
    unmount = () => wrapper.unmount();
    const ask = async (action: AgentViewAction): Promise<boolean> => {
        const taken = (wrapper.vm as unknown as {handle(action: AgentViewAction): boolean}).handle(action);
        await flushPromises();
        return taken;
    };
    return {row, sent, ask};
}
const press = async (label: string): Promise<void> => {
    [...document.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent?.trim() === label)!.click();
    await flushPromises();
};

it("改名：填好再发，前后空白去掉；空名字不发", async () => {
    const {sent, ask, row} = open();
    expect(await ask({type: "session.rename", sessionId: "chat-1", title: "旧稿的伏笔"})).toBe(true);
    const type = async (value: string): Promise<void> => {
        const field = document.querySelector<HTMLInputElement>("[data-session-rename] input")!;
        field.value = value;
        field.dispatchEvent(new Event("input"));
        await flushPromises();
    };
    await type("  ");
    await press("改名");
    expect(sent).toEqual([]);
    await ask({type: "session.rename", sessionId: "chat-1", title: "旧稿的伏笔"});
    await type(" 怀表 ");
    await press("改名");
    expect(sent).toEqual([{type: "session.rename", sessionId: "chat-1", title: "怀表"}]);
    expect(row.isConnected).toBe(true);
});

it("删除：确认里写着是哪一场、哪个引擎，点了才删；别的动作不收", async () => {
    const {sent, ask} = open();
    expect(await ask({type: "session.archive", sessionId: "chat-1"})).toBe(false);
    await ask({type: "session.delete", sessionId: "chat-1"});
    const dialog = document.querySelector<HTMLElement>("[role=alertdialog]")!;
    expect(dialog.textContent).toContain("旧稿的伏笔");
    expect(dialog.textContent).toContain("Codex");
    await press("取消");
    expect(sent).toEqual([]);
    await ask({type: "session.delete", sessionId: "chat-1"});
    await press("删除");
    expect(sent).toEqual([{type: "session.delete", sessionId: "chat-1"}]);
});
