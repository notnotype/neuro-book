/**
 * `nbook.plugins` 的设置声明（settings.ts，plugin-sources 的设置项）：只在用户层、缺省值、镜像表的形状，以及它在设置窗口里按通用表单
 * 画成对象列表。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {resolveForm} from "@notnotype/nb-form";

import {descriptor} from "../plugin";
import {autoCheckSetting, mirrorsSetting, pluginsSettings} from "./settings";

describe("nbook.plugins 的设置项", () => {
    it("键、缺省值与允许的层：镜像表与自动检查都只在用户层", () => {
        expect(mirrorsSetting.key).toBe("nbook.plugins/mirrors");
        expect(autoCheckSetting.key).toBe("nbook.plugins/autoCheck");
        expect(mirrorsSetting.declaration).toMatchObject({default: [], layers: ["user"]});
        expect(autoCheckSetting.declaration).toMatchObject({default: true, layers: ["user"]});
    });

    it("随插件描述登记：描述的贡献里有这两项", () => {
        const ids = (descriptor.contributions ?? []).map((contribution) => contribution.id);
        expect(ids).toEqual(expect.arrayContaining(["nbook.plugins/mirrors", "nbook.plugins/autoCheck"]));
        expect(pluginsSettings.contributions).toHaveLength(2);
    });

    it("镜像表的 schema：至多 20 条，各至多 512 字符", () => {
        const schema = mirrorsSetting.declaration.schema;
        expect(Value.Check(schema, [{from: "https://github.com/", to: "https://mirror.example/gh/"}])).toBe(true);
        expect(Value.Check(schema, Array.from({length: 21}, () => ({from: "a", to: "b"})))).toBe(false);
        expect(Value.Check(schema, [{from: "a".repeat(513), to: "b"}])).toBe(false);
        expect(Value.Check(autoCheckSetting.declaration.schema, "yes")).toBe(false);
    });

    it("设置窗口的通用表单把镜像表画成对象列表，每项的标题取 from", () => {
        const model = resolveForm(mirrorsSetting.declaration.schema);
        expect(model.root.kind).toBe("object-list");
        expect(mirrorsSetting.declaration.ui).toEqual({itemLabel: "from"});
        expect(resolveForm(autoCheckSetting.declaration.schema).root.kind).toBe("boolean");
    });
});
