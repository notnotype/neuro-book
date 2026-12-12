/**
 * 作者声明预设的助手（docs/specs/bots/bots.md“输入与前置条件”）：`botPreset` 交出的贡献就是平台贡献点接受的那一条。
 */

import {describe, expect, test} from "bun:test";

import {Value} from "typebox/value";

import {BOT_PRESETS_POINT, botPreset} from "nbook/sdk/bots";

import {PresetDeclarationSchema, presetsPoint} from "./preset";

describe("botPreset", () => {
    test("交出顶层贡献：贡献点是 bots.presets，id 与声明原样带上，声明合平台贡献点的结构与规则", () => {
        const declaration = {name: "校对员", avatar: "preset/avatar.png", profile: "acme.proof.writer", persona: "preset/persona.md", memorySeed: "preset/memory"};
        const contribution = botPreset("acme.proof.proofreader", declaration);
        expect(contribution).toEqual({capability: "bots.presets", id: "acme.proof.proofreader", declaration});
        expect(BOT_PRESETS_POINT).toBe(presetsPoint.id);
        expect(Value.Check(PresetDeclarationSchema, contribution.declaration)).toBe(true);
        expect(presetsPoint.validate!({declaration: contribution.declaration} as never)).toBeNull();
    });
});
