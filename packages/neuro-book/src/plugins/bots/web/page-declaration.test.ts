/**
 * “Bot”页在设置窗口里的声明（docs/specs/bots/bots.md 输出 14）：搜索词按界面语言给，英文界面里搜英文词也找得到这一页。
 */

import {describe, expect, test} from "bun:test";

import {createHostTextEngine} from "nbook/web/host/text-engine";

import {BOTS_PAGE} from "./plugin";
import {botsCatalogs} from "./text";

function keywords(locale: "zh-CN" | "en-US"): string[] {
    const engine = createHostTextEngine({locale, strict: true});
    engine.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
    return (BOTS_PAGE.keywords ?? []).map((keyword) => engine.port.t(keyword));
}

describe("“Bot”页的搜索词（输出 14）", () => {
    test("中文界面：头像、名字、人设、记忆、岗位、审批模式", () => {
        expect(keywords("zh-CN")).toEqual(["头像", "名字", "人设", "记忆", "岗位", "审批模式"]);
    });

    test("英文界面：同样六个词的英文", () => {
        expect(keywords("en-US")).toEqual(["avatar", "name", "persona", "memory", "role", "approval mode"]);
    });
});
