/** 几段记录接成一条时间线（docs/specs/agent/external-sessions.md“换模型接着聊”）的次序与轻痕。 */

import {describe, expect, test} from "bun:test";

import type {MessageView} from "@notnotype/nb-agent-ui";

import type {ChatItem} from "../shared/external-chats";
import {activeChain} from "../shared/external-chats";
import {joinTimeline, tidyTraces} from "./external-legs";

const user = (id: string, timestamp: number): MessageView => ({kind: "user", id, timestamp, intent: "normal", blocks: [{kind: "text", text: id}], contentOmitted: false});
const reply = (id: string, timestamp: number): MessageView => ({kind: "assistant", id, timestamp, status: "done", text: id, thinking: "", model: "", toolCalls: [], contentOmitted: false});
const trace = (id: string, timestamp: number, from: string, to: string) => ({kind: "system" as const, id, timestamp, source: "model_switch" as const, label: "", text: "", modelSwitch: {model: to, back: {modelKey: from, label: from}}});
const ids = (messages: readonly MessageView[]): string[] => messages.map(({id}) => id);
const back = (message: MessageView | undefined): string | null => (message?.kind === "system" ? message.modelSwitch?.back?.modelKey ?? null : null);

describe("接成一条", () => {
    test("外部聊着时内置会话里多出来的一轮，按开始的时刻排进去；一轮不会被拆开", () => {
        const native = [user("甲问", 10), reply("甲答", 20), user("日程", 60), reply("日程答", 95)];
        const leg = {trace: trace("痕", 30, "a", "b"), messages: [user("乙问", 40), reply("乙答", 80), user("丙问", 90), reply("丙答", 99)]};
        expect(ids(joinTimeline(native, [leg]))).toEqual(["甲问", "甲答", "痕", "乙问", "乙答", "日程", "日程答", "丙问", "丙答"]);
    });

    test("没有外部的就是原来那一份，不换对象", () => {
        const native = [user("甲问", 10)];
        expect(joinTimeline(native, [])).toBe(native);
    });
});

describe("轻痕", () => {
    test("隔着话的都留，只有最后一道能换回；中间那道沿用同一个对象，流式时不重画", () => {
        const list = [user("问", 1), trace("一", 2, "a", "b"), user("再问", 3), trace("二", 4, "b", "c")];
        const first = tidyTraces(list, "c");
        expect(ids(first)).toEqual(["问", "一", "再问", "二"]);
        expect([back(first[1]), back(first[3])]).toEqual([null, "b"]);
        expect(tidyTraces([...list], "c")[1]).toBe(first[1]!);
    });

    test("挨着的只留后一道、回到最早那个；转了一圈回到原来的都不留", () => {
        const kept = tidyTraces([user("问", 1), trace("一", 2, "a", "b"), trace("二", 3, "b", "c")], "c");
        expect(ids(kept)).toEqual(["问", "二"]);
        expect(back(kept[1])).toBe("a");
        expect(ids(tidyTraces([user("问", 1), trace("一", 2, "a", "b"), trace("二", 3, "b", "a")], "a"))).toEqual(["问"]);
    });
});

describe("接着的是哪几段", () => {
    const chat = (id: string, createdAt: number, more: Partial<ChatItem> = {}): ChatItem => ({id, caller: "s", createdAt, archived: false, answered: true, ...more}) as ChatItem;
    const switched = (previous?: string): Partial<ChatItem> => ({switched: {from: {key: "a", name: "a"}, to: {key: "b", name: "b"}, at: 1, ...(previous === undefined ? {} : {previous})}});

    test("从最新一场往前接；早先没换过来的、迁回去的、别的会话的都不算", () => {
        const chats = [chat("旧", 1), chat("一", 2, switched()), chat("二", 3, switched("一")), chat("别处", 9, {caller: "t"}), chat("迁回", 8, {returned: true})];
        expect(activeChain(chats, "s").map(({id}) => id)).toEqual(["一", "二"]);
    });

    test("归了档的：答过话的仍接着，没答过的不接", () => {
        expect(activeChain([chat("一", 1, {archived: true})], "s")).toHaveLength(1);
        expect(activeChain([chat("一", 1, {archived: true, answered: false})], "s")).toHaveLength(0);
    });
});
