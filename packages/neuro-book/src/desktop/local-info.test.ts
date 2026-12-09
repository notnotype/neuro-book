import {describe, expect, it} from "bun:test";

import {EMPTY_LOCAL_INFO, parseLocalInfo} from "./local-info";

describe("读程序自带的版本信息", () => {
    it("Hutch 写的 version.json：取版本、哈希、通道、标识与名字，其余字段（含 2.0.8 才有的 updateAuthority）忽略", () => {
        const text = JSON.stringify({version: "0.14.0", hash: "2ezvmjxej6yni", baseUrl: "https://example.test", channel: "stable", name: "NeuroBook", identifier: "io.github.notnotype.neurobook", updateAuthority: "direct"});
        expect(parseLocalInfo(text)).toEqual({version: "0.14.0", hash: "2ezvmjxej6yni", channel: "stable", identifier: "io.github.notnotype.neurobook", name: "NeuroBook"});
    });

    it("读不出来（空文件、不是 JSON、不是对象）：全是空串，与 2.0.6 读不到时相同", () => {
        for (const text of ["", "not json", "[]", "null", "42"]) expect(parseLocalInfo(text)).toEqual(EMPTY_LOCAL_INFO);
    });

    it("字段缺失或不是字符串：那个字段为空串，别的照取", () => {
        expect(parseLocalInfo(JSON.stringify({version: 1, hash: "abc", channel: null}))).toEqual({...EMPTY_LOCAL_INFO, hash: "abc"});
    });
});
