/** 恢复方式的设置项（docs/specs/agent/conversation.md 输出 47）：取值、缺省、所在分区与三项的文案。 */

import {describe, expect, test} from "bun:test";

import {Value} from "typebox/value";

import {completeSettingDeclaration} from "nbook/shared/settings";

import zhCN from "../locales/zh-CN.json";
import {agentSettings, CONVERSATIONS_SECTION} from "./settings";

describe("恢复方式 nbook.agent/resumeMode（输出 47）", () => {
    const {key, declaration} = agentSettings.settings.resumeMode;

    test("用户层，缺省合并，只认三种方式", () => {
        expect(key).toBe("nbook.agent/resumeMode");
        expect(declaration.layers).toEqual(["user"]);
        expect(declaration.default).toBe("merge");
        for (const mode of ["merge", "keep", "followups"]) expect(Value.Check(declaration.schema, mode)).toBe(true);
        expect(Value.Check(declaration.schema, "other")).toBe(false);
    });

    test("放在“Bot”页的“聊天”里，三项写作“合成一条发”“照原样留着，等我发”“按先后一条条发”", () => {
        expect(declaration.section).toBe(CONVERSATIONS_SECTION);
        expect(zhCN.settingsSections.conversations.groups.resume.title).toBe("聊天");
        const completed = completeSettingDeclaration({plugin: "nbook.agent", id: key, declaration}) as {choices: {value: string; title: {key: string}}[]};
        const titles = completed.choices.map((choice) => choice.title.key.replace(/^nbook\.agent:/, "").split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], zhCN));
        expect(titles).toEqual(["合成一条发", "照原样留着，等我发", "按先后一条条发"]);
    });
});
