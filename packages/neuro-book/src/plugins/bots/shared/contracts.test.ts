/**
 * bot 的名字规则（docs/specs/bots/bots.md“输入与前置条件”）：改名、“Bot”页与预设的校验共用这一份。
 */

import {describe, expect, test} from "bun:test";

import {avatarUrl, normalizeBotName} from "./contracts";

describe("bot 的名字", () => {
    test("输入与前置条件：去掉首尾空白后 1–40 个码点、不含 Cc 控制字符；交回去掉空白的名字，不合时交回哪一条不合", () => {
        expect(normalizeBotName("  小璃 ")).toEqual({ok: true, name: "小璃"});
        expect(normalizeBotName("字".repeat(40))).toEqual({ok: true, name: "字".repeat(40)});
        // 按码点数：40 个表情是 80 个 UTF-16 码元。
        expect(normalizeBotName("😀".repeat(40))).toEqual({ok: true, name: "😀".repeat(40)});
        // 首尾的换行与制表算空白，去掉之后合规。
        expect(normalizeBotName("\n星璃\t")).toEqual({ok: true, name: "星璃"});
        for (const [raw, problem] of [["", "empty"], ["   ", "empty"], ["字".repeat(41), "too-long"], ["😀".repeat(41), "too-long"], ["两行\n名字", "control"], ["制\t表", "control"], ["响\u0007铃", "control"], ["删\u007f除", "control"], ["c1\u0085", "control"]] as const) {
            const checked = normalizeBotName(raw);
            expect([raw, checked.ok ? null : checked.problem]).toEqual([raw, problem]);
            expect(checked.ok ? "" : checked.detail).not.toBe("");
        }
    });
});

describe("头像地址", () => {
    test("bots.md 输出 7、view.md 输出 2：带头像版本时地址加 ?v=<版本>，没有版本时不加", () => {
        expect(avatarUrl("lyra", "abc123")).toBe("/api/nbook.bots/avatar/lyra?v=abc123");
        expect(avatarUrl("lyra", null)).toBe("/api/nbook.bots/avatar/lyra");
    });
});
