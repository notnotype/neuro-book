/**
 * 作品模板的声明与选项解析（docs/specs/runtime/projects.md 输出 30、31、32）：纯函数与内置声明的形状。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {BUILTIN_TEMPLATES, SAMPLE_XINGXIA_SECTION, WORLD_SECTION} from "./builtin-templates";
import {availableTemplates, resolveTemplateOptions, TemplateDeclarationSchema} from "./templates";
import type {TemplateDeclaration} from "./templates";

const withOptions: TemplateDeclaration = {
    ...BUILTIN_TEMPLATES[0]!.declaration,
    options: {
        mood: {kind: "choice", title: {"zh-CN": "气氛", "en-US": "Mood"}, choices: [{value: "dark", title: {"zh-CN": "暗", "en-US": "Dark"}}], default: "dark"},
        pen: {kind: "text", title: {"zh-CN": "笔名", "en-US": "Pen name"}},
        draft: {kind: "boolean", title: {"zh-CN": "草稿", "en-US": "Draft"}, default: true},
    },
};

describe("Spec projects 输出 30：内置模板的声明", () => {
    it("五个内置模板都合声明形状，贡献 id 以 nbook.projects. 开头，主题色是小写 #rrggbb", () => {
        expect(BUILTIN_TEMPLATES.map((entry) => entry.id)).toEqual(["nbook.projects.blank", "nbook.projects.xianxia", "nbook.projects.fantasy", "nbook.projects.urban", "nbook.projects.sample-xingxia"]);
        for (const {id, declaration} of BUILTIN_TEMPLATES) {
            expect(Value.Check(TemplateDeclarationSchema, declaration)).toBe(true);
            expect(id.startsWith("nbook.projects.")).toBe(true);
        }
    });

    it("题材底稿用 world 段加各自的 preset，示例书用 sample-xingxia 段，空白手稿没有段", () => {
        const sections = Object.fromEntries(BUILTIN_TEMPLATES.map(({id, declaration}) => [id.replace("nbook.projects.", ""), declaration.sections]));
        expect(sections.blank).toEqual([]);
        expect(sections.xianxia).toEqual([{id: WORLD_SECTION, options: {preset: "xianxia"}}]);
        expect(sections.fantasy).toEqual([{id: WORLD_SECTION, options: {preset: "fantasy"}}]);
        expect(sections.urban).toEqual([{id: WORLD_SECTION, options: {preset: "urban"}}]);
        expect(sections["sample-xingxia"]).toEqual([{id: SAMPLE_XINGXIA_SECTION}]);
    });

    it("形状不对的声明被拒：主题色大写、分组未知、预览超过 8 条", () => {
        const base = BUILTIN_TEMPLATES[0]!.declaration;
        expect(Value.Check(TemplateDeclarationSchema, {...base, accent: {...base.accent, color: "#ABCDEF"}})).toBe(false);
        expect(Value.Check(TemplateDeclarationSchema, {...base, group: "weird"})).toBe(false);
        expect(Value.Check(TemplateDeclarationSchema, {...base, preview: Array.from({length: 9}, () => base.title)})).toBe(false);
    });
});

describe("Spec projects 输出 31：可用性", () => {
    it("每一段都有实现才列；分组顺序是长篇、示例、扩展，同组按 id", () => {
        const all = [...BUILTIN_TEMPLATES].reverse();
        expect(availableTemplates(all, new Set()).map((entry) => entry.id)).toEqual(["nbook.projects.blank"]);
        expect(availableTemplates(all, new Set([WORLD_SECTION])).map((entry) => entry.id)).toEqual(["nbook.projects.blank", "nbook.projects.fantasy", "nbook.projects.urban", "nbook.projects.xianxia"]);
        expect(availableTemplates(all, new Set([WORLD_SECTION, SAMPLE_XINGXIA_SECTION])).map((entry) => entry.id).at(-1)).toBe("nbook.projects.sample-xingxia");
    });
});

describe("Spec projects 输出 32：选项解析", () => {
    it("没给时补缺省值，没缺省值的不出现", () => {
        expect(resolveTemplateOptions(withOptions, undefined)).toEqual({ok: true, values: {mood: "dark", draft: true}});
    });

    it("给的值覆盖缺省；类型不对、不在候选里、不认识的键逐项报出", () => {
        expect(resolveTemplateOptions(withOptions, {pen: "某某", draft: false})).toEqual({ok: true, values: {mood: "dark", pen: "某某", draft: false}});
        const bad = resolveTemplateOptions(withOptions, {mood: "neon", pen: 3, draft: "yes", extra: 1});
        expect(bad).toEqual({ok: false, problems: expect.arrayContaining([{key: "mood", reason: "invalid-value"}, {key: "pen", reason: "invalid-value"}, {key: "draft", reason: "invalid-value"}, {key: "extra", reason: "unknown-option"}])});
    });
});
