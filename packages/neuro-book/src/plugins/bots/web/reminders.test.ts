/**
 * bot 主对话上的提醒的文字与动作（docs/specs/bots/view.md 输出 9）：只有“人设已变”带动作，记忆的几种问题没有动作；一种问题写具体的，几种并成一句。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type zhCN from "../locales/zh-CN.json";
import {BOTS_TEXT_NAMESPACE} from "../shared/text";
import type {BotHealth} from "../shared/contracts";
import {botReminders} from "./reminders";
import {botsCatalogs} from "./text";

const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);
const health = (patch: Partial<BotHealth>): BotHealth => ({personaChanged: false, memory: [], ...patch});

describe("宿主提醒（view 输出 9）", () => {
    test("没有问题没有提醒", () => {
        expect(botReminders(health({}), textIn("zh-CN"))).toEqual([]);
    });

    test("人设已变：带“重新载入”动作；记忆的问题没有动作；两种可以同时有", () => {
        expect(botReminders(health({personaChanged: true}), textIn("zh-CN"))).toEqual([{id: "persona-changed", text: "人设改过了", action: {kind: "reload", label: "应用"}}]);
        const both = botReminders(health({personaChanged: true, memory: ["frontmatter"]}), textIn("zh-CN"));
        expect(both.map((item) => item.id)).toEqual(["persona-changed", "memory-problem"]);
        expect(both[1]).toEqual({id: "memory-problem", text: "记忆文件头写坏了"});
        expect("action" in both[1]!).toBe(false);
    });

    test("记忆的问题：一种写具体的，几种并成一句；英文跟着语言", () => {
        expect(botReminders(health({memory: ["unreadable"]}), textIn("zh-CN"))[0]!.text).toBe("记忆或人设读不了");
        expect(botReminders(health({memory: ["incomplete"]}), textIn("zh-CN"))[0]!.text).toBe("常驻记忆放不全");
        expect(botReminders(health({memory: ["unreadable", "incomplete"]}), textIn("zh-CN"))[0]!.text).toBe("记忆有问题");
        expect(botReminders(health({personaChanged: true, memory: ["unreadable"]}), textIn("en-US")).map((item) => item.text)).toEqual(["Persona edited", "Memory or persona unreadable"]);
    });
});
