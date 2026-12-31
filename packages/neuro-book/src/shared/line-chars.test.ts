import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {lineCharsOf, LineCharsSettingSchema, toLineChars} from "./line-chars";

describe("正文每行几个字（workbench.editor 输出 52）", () => {
    it("旧版存的四档照旧认得，新值是 20 到 60 或铺满", () => {
        for (const value of ["compact", "standard", "wide", "full", 20, 38, 60] as const) expect(Value.Check(LineCharsSettingSchema, value)).toBe(true);
        for (const value of [19, 61, 34.5, "narrow"]) expect(Value.Check(LineCharsSettingSchema, value)).toBe(false);
        expect([lineCharsOf("compact"), lineCharsOf("standard"), lineCharsOf("wide"), lineCharsOf("full"), lineCharsOf(38)]).toEqual([28, 34, 46, "full", 38]);
    });

    it("按整字吸附：低于 20 停在 20，超过 60 是铺满", () => {
        expect([toLineChars(3), toLineChars(37.6), toLineChars(60), toLineChars(61)]).toEqual([20, 38, 60, "full"]);
    });
});
