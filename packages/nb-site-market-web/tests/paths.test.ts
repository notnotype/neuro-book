import {describe, expect, it} from "bun:test";

import {pluginPath, publisherPath, splitPluginId} from "../src/catalog/paths";

describe("页面地址", () => {
    it("插件 id 在第一个点处拆成两段：名字里可以再有点", () => {
        expect(splitPluginId("acme.outline")).toEqual({publisher: "acme", name: "outline"});
        expect(splitPluginId("acme.out.line")).toEqual({publisher: "acme", name: "out.line"});
        expect(pluginPath("acme.outline")).toBe("/plugins/acme/outline");
        expect(publisherPath("acme")).toBe("/publishers/acme");
    });
});
