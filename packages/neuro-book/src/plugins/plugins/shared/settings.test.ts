/**
 * `nbook.plugins` 的设置声明（settings.ts，plugin-sources 的设置项）：只在用户层、缺省值、镜像表的形状，以及它的字段标题。
 * 插件页怎么画这两项在 `web/components/PluginsPage.dom.test.ts`。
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

    it("schema 能按通用表单画：镜像表是对象列表，每项的标题取 from", () => {
        const model = resolveForm(mirrorsSetting.declaration.schema);
        expect(model.root.kind).toBe("object-list");
        expect(mirrorsSetting.declaration.ui).toEqual({itemLabel: "from"});
        expect(resolveForm(autoCheckSetting.declaration.schema).root.kind).toBe("boolean");
    });

    it("镜像表每项的两个字段有标题（文字引用，随界面语言），表单不再退回键名", () => {
        const root = resolveForm(mirrorsSetting.declaration.schema).root;
        if (root.kind !== "object-list") throw new Error("镜像表不是对象列表");
        if (root.item === undefined) throw new Error("镜像表没有项的形状");
        const labels = Object.fromEntries(root.item.children.map((field) => [field.path[field.path.length - 1], field.hints.label]));
        expect(labels).toEqual({
            from: {kind: "text", ns: "nbook.plugins", key: "settings.mirrors.fields.from"},
            to: {kind: "text", ns: "nbook.plugins", key: "settings.mirrors.fields.to"},
        });
    });
});
