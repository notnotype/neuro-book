/**
 * 发版前改平台档案时的两道护栏（plugin-marketplace 输出 4、19）。内置公钥表现在是空的、官方市场未开放，上线那次改动会走到这里。
 */

import {describe, expect, it} from "bun:test";

import {parsePublicKey} from "@notnotype/nb-plugin-format/signature";

import {NEUROBOOK_PROFILE} from "./plugin-platform-profile";

describe("官方市场的内置公钥", () => {
    const {live, keys} = NEUROBOOK_PROFILE.officialMarket;

    it("官方市场开放时至少带一把公钥：空表开放等于谁也不认，用户一个插件都看不到", () => {
        expect(live && keys.length === 0).toBe(false);
    });

    it("内置的每把公钥写法都对：写错的钥在运行时只会被当作不认识", () => {
        expect(keys.filter((key) => parsePublicKey(key.publicKey) === null)).toEqual([]);
    });
});
