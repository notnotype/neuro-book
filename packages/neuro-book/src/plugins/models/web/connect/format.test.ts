/** 用户填的“一次能读多少”怎么读（docs/specs/models/connect.md 输出 10）。 */

import {describe, expect, it} from "bun:test";

import {parseWindow} from "./format";

describe("parseWindow", () => {
    it("认整数、千分位、K、M、万，全角数字也认", () => {
        expect(["128000", "128,000", " 128 000 ", "128K", "128k tokens", "1M", "12.8万", "１２８０００"].map(parseWindow)).toEqual([128_000, 128_000, 128_000, 128_000, 128_000, 1_000_000, 128_000, 128_000]);
    });

    it("空的、读不懂的、小得不像话的、大得不像话的都不认", () => {
        expect(["", "  ", "很多", "-5", "0", "128", "1e5", "12KB", "999999999999"].map(parseWindow)).toEqual(Array.from({length: 9}, () => null));
    });
});
