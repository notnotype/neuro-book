import {describe, expect, test} from "bun:test";

import type {JsonValue} from "@notnotype/nb-harness/kernel/contracts";
import {isText, textRef} from "@notnotype/nb-ui/text";

import {isSlashEffect, slashNotice, slashOpenSession, slashSubmit} from "./slash-effect";

describe("命令交回的界面效果（conversation.md 输出 69）", () => {
    test("三种合法效果收；不是三种、文字或会话 id 为空、notice 的文字读不出的都不收；多余的字段不拦", () => {
        const accepted: unknown[] = [
            {kind: "open-session", sessionId: "s-1"},
            {kind: "submit", text: "发"},
            {kind: "notice", text: "说明"},
            {kind: "notice", text: {kind: "text", key: "slash.done"}},
            {kind: "notice", text: {kind: "text", key: "slash.done", ns: "acme.x", params: {n: 1}}},
            {kind: "notice", text: {"zh-CN": "好", "en-US": "ok"}},
            {kind: "submit", text: "发", extra: 1},
        ];
        const rejected: unknown[] = [
            null, undefined, "notice", 42, [], [{kind: "submit", text: "发"}],
            {}, {kind: "explode"}, {msg: "x"}, {text: "没有 kind"},
            {kind: "open-session"}, {kind: "open-session", sessionId: ""}, {kind: "open-session", sessionId: 3},
            {kind: "submit"}, {kind: "submit", text: ""}, {kind: "submit", text: 3},
            // 纯空白的文字、会话 id 同样不收：发出去是空消息、打开的是一个叫空白的会话（输出 69、验收 18）。
            {kind: "submit", text: "  "}, {kind: "submit", text: " \n\t "}, {kind: "open-session", sessionId: "  "},
            {kind: "notice"}, {kind: "notice", text: ""}, {kind: "notice", text: 42}, {kind: "notice", text: null},
            {kind: "notice", text: {}}, {kind: "notice", text: []}, {kind: "notice", text: {"zh-CN": 1}}, {kind: "notice", text: {not_a_tag_: "x"}},
        ];
        expect(accepted.map((value) => [JSON.stringify(value), isSlashEffect(value)])).toEqual(accepted.map((value) => [JSON.stringify(value), true]));
        expect(rejected.map((value) => [JSON.stringify(value) ?? "undefined", isSlashEffect(value)])).toEqual(rejected.map((value) => [JSON.stringify(value) ?? "undefined", false]));
    });

    test("notice 的文字判断与 nb-ui 的 isText 一致，只在“空白字符串、空语言映射与映射里的空白项、空键的文字引用”上更严", () => {
        const samples: unknown[] = ["字", "", "  ", {kind: "text", key: "a.b"}, {kind: "text", key: ""}, {kind: "text"}, {"en-US": "x"}, {"en-US": ""}, {"en-US": "x", "zh-CN": " "}, {}, {"zh-CN": 1}, 7, null, undefined, [], ["x"], {kind: "text", key: 3}];
        const blank = (value: unknown): boolean => typeof value === "string" && value.trim() === "";
        const empty = (value: unknown): boolean => {
            if (blank(value)) return true;
            if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
            if ((value as {kind?: unknown}).kind === "text") return blank((value as {key?: unknown}).key);
            return Object.keys(value).length === 0 || Object.values(value).some(blank);
        };
        for (const sample of samples) expect([sample, isSlashEffect({kind: "notice", text: sample})]).toEqual([sample, isText(sample) && !empty(sample)]);
    });

    test("构造函数交回合法效果，并拒绝一定读不懂的空值（RangeError）", () => {
        expect(slashNotice("说明")).toEqual({value: {kind: "notice", text: "说明"}});
        expect(slashNotice(textRef("slash.done", undefined, "acme.x"))).toEqual({value: {kind: "notice", text: {kind: "text", key: "slash.done", ns: "acme.x"}}});
        expect(slashNotice({"zh-CN": "好", "en-US": "ok"}).value).toEqual({kind: "notice", text: {"zh-CN": "好", "en-US": "ok"}});
        expect(slashSubmit("发")).toEqual({value: {kind: "submit", text: "发"}});
        expect(slashOpenSession("s-1")).toEqual({value: {kind: "open-session", sessionId: "s-1"}});
        for (const effect of [slashNotice("a"), slashSubmit("a"), slashOpenSession("a")]) expect(isSlashEffect(effect.value)).toBe(true);
        expect(() => slashNotice("")).toThrow(RangeError);
        expect(() => slashNotice({})).toThrow(RangeError);
        expect(() => slashSubmit("")).toThrow(RangeError);
        expect(() => slashOpenSession("")).toThrow(RangeError);
        // 纯空白、语言映射里的空白项、空键同样在构造时就拒（审查 B8）。
        expect(() => slashNotice("   ")).toThrow(RangeError);
        expect(() => slashNotice({"en-US": ""})).toThrow(RangeError);
        expect(() => slashNotice({"zh-CN": "好", "en-US": " "})).toThrow(RangeError);
        expect(() => slashNotice(textRef(""))).toThrow(RangeError);
        expect(() => slashSubmit(" \n ")).toThrow(RangeError);
        expect(() => slashOpenSession("  ")).toThrow(RangeError);
    });

    test("构造函数的返回值直接就是命令能交回的值（内核的 JsonValue）：类型对照，靠 typecheck 钉住", () => {
        // 命令的返回类型是 `{value?: JsonValue}`；这里赋不进去（接口没有索引签名、可选字段在 exactOptionalPropertyTypes 下带 undefined）就编译不过。
        const returned: ReadonlyArray<{readonly value?: JsonValue}> = [slashNotice("a"), slashNotice(textRef("k", {n: 1}, "ns")), slashNotice({"en-US": "a"}), slashSubmit("a"), slashOpenSession("s")];
        expect(returned).toHaveLength(5);
    });
});
