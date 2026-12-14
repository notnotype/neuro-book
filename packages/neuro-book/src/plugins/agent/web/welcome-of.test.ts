/**
 * 第一屏的数据（docs/specs/agent/conversation.md 输出 41、75，验收 28）：两档的开场指令与最近对话取自不同的地方。
 */
import {describe, expect, test} from "bun:test";

import {welcomeOf, type WelcomeInput} from "./welcome-of";

const WRITER = [{text: "帮我润色一段环境描写"}, {text: "规划第三幕的细纲"}, {text: "一致性体检"}];
const LYRA = [{text: "今天过得怎么样？随便聊聊吧。"}, {text: "我在写一本新书"}, {text: "以后聊天时请记住：我写东西更喜欢克制"}];
const GENERAL = [{text: "帮我整理一下今天的想法"}];
const PROFILES = [{key: "nbook.agent.main", starters: WRITER}, {key: "nbook.bots.companion", starters: LYRA}, {key: "nbook.bots.general", starters: GENERAL}, {key: "nbook.agent.plain"}];
const RECENT = [{id: "s1", title: "第一章", at: 5}, {id: "s2", title: "第二章", at: 4}, {id: "s3", title: "", at: 3}, {id: "s4", title: "第四章", at: 2}];

const input = (patch: Partial<WelcomeInput> = {}): WelcomeInput => ({
    title: "开始", owned: false, sessionId: null, profileKey: "nbook.agent.main", sessionProfile: null, profiles: PROFILES, recent: RECENT, recentLimit: 3, ...patch,
});

describe("会话档的第一屏", () => {
    test("开场指令取 profileKey 对应的 Profile，最近对话不含当前会话、至多给 recentLimit 条，total 是不含当前会话的总数", () => {
        const view = welcomeOf(input({sessionId: "s2"}));
        expect(view.starters).toEqual(WRITER);
        expect(view.recent.map((session) => session.id)).toEqual(["s1", "s3", "s4"]);
        expect(view.total).toBe(3);
        expect(welcomeOf(input()).recent.map((session) => session.id)).toEqual(["s1", "s2", "s3"]);
    });

    test("Profile 没写指令、目录里没有它时指令为空", () => {
        expect(welcomeOf(input({profileKey: "nbook.agent.plain"})).starters).toEqual([]);
        expect(welcomeOf(input({profileKey: "missing"})).starters).toEqual([]);
        expect(welcomeOf(input({profiles: []})).starters).toEqual([]);
    });
});

describe("有归属的会话（bot 档）的第一屏", () => {
    test("开场指令取会话自己的 Profile，不取 profileKey 的缺省；没有最近对话", () => {
        const lyra = welcomeOf(input({owned: true, sessionId: "bot", sessionProfile: "nbook.bots.companion"}));
        expect(lyra.starters).toEqual(LYRA);
        expect(lyra.recent).toEqual([]);
        expect(lyra.total).toBe(0);
        expect(welcomeOf(input({owned: true, sessionId: "bot2", sessionProfile: "nbook.bots.general"})).starters).toEqual(GENERAL);
    });

    test("会话头的快照还没到、或目录里找不到它的 Profile 时没有指令，也不退回写作助手的", () => {
        // `profileKey` 在快照没到时是写作助手：这正是不能退回的那个。
        expect(welcomeOf(input({owned: true, sessionId: "bot", sessionProfile: null, profileKey: "nbook.agent.main"})).starters).toEqual([]);
        expect(welcomeOf(input({owned: true, sessionId: "bot", sessionProfile: "nbook.bots.companion", profiles: []})).starters).toEqual([]);
        expect(welcomeOf(input({owned: true, sessionId: "bot", sessionProfile: "gone"})).starters).toEqual([]);
    });

    test("目录晚到后补上指令", () => {
        const early = input({owned: true, sessionId: "bot", sessionProfile: "nbook.bots.companion", profiles: []});
        expect(welcomeOf(early).starters).toEqual([]);
        expect(welcomeOf({...early, profiles: PROFILES}).starters).toEqual(LYRA);
    });
});
