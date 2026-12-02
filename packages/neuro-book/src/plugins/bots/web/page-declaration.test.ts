/**
 * “Bot”页在设置窗口里的声明（docs/specs/bots/bots.md 输出 14）：标题、图标、分类、版式、只有用户层，搜索词按界面语言给，英文界面里搜英文词也找得到这一页。
 * 排在 Profile 页之后要看两页都登记了的设置窗口，在 `e2e/bot-settings.e2e.ts`。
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

describe("“Bot”页的声明（输出 14）", () => {
    const title = (locale: "zh-CN" | "en-US"): string => {
        const engine = createHostTextEngine({locale, strict: true});
        engine.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
        if (BOTS_PAGE.title === undefined) throw new Error("“Bot”页的声明没有标题");
        return engine.port.t(BOTS_PAGE.title);
    };

    test("标题“Bot”（两种界面语言都是）", () => {
        expect(title("zh-CN")).toBe("Bot");
        expect(title("en-US")).toBe("Bot");
    });

    test("图标 i-lucide-bot、分类 ai、版式 fill、只有用户层", () => {
        expect(BOTS_PAGE).toMatchObject({icon: "i-lucide-bot", category: "ai", layout: "fill", layers: ["user"]});
    });
});

describe("“Bot”页的搜索词（输出 14）", () => {
    test("中文界面：头像、名字、人设、记忆、岗位、审批模式", () => {
        expect(keywords("zh-CN")).toEqual(["头像", "名字", "人设", "记忆", "岗位", "审批模式"]);
    });

    test("英文界面：同样六个词的英文", () => {
        expect(keywords("en-US")).toEqual(["avatar", "name", "persona", "memory", "role", "approval mode"]);
    });
});
