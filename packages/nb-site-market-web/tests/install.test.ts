import {describe, expect, it} from "bun:test";

import {installLink, installSource} from "../src/catalog/install";

describe("安装入口", () => {
    it("来源写法是 official:<id>，链接把它整体编码放进唯一的 source 参数", () => {
        expect(installSource("acme.outline")).toBe("official:acme.outline");
        const link = installLink("acme.outline");
        expect(link).toBe("nbook://install?source=official%3Aacme.outline");
        // 与应用一侧同样按 URL 解码得回来源写法。
        expect(new URL(link).searchParams.get("source")).toBe("official:acme.outline");
    });
});
