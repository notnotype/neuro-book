/**
 * 模板建书台的模型（docs/specs/workbench/bookshelf.md 输出 23 到 28）：分类筛选、六档色板、选项缺省值与只提交改过的、
 * 启程方式、示例书的书名。用内置模板的真实声明当输入。
 */

import {describe, expect, it} from "bun:test";

import {BUILTIN_TEMPLATES} from "../shared/builtin-templates";
import type {TemplateInfo} from "../shared/contracts";
import {coverFileProblem} from "./cover-file";
import {availableFilters, changedOptionValues, defaultStartMode, filterTemplates, initialOptionValues, sampleBookTitle, studioDirty, studioSwatches} from "./studio-model";
import {BOOK_PALETTE} from "./shelf-format";

/** 服务端 `templates()` 的形状：声明去掉“初始化段”，加贡献 id。 */
const TEMPLATES: ReadonlyArray<TemplateInfo> = BUILTIN_TEMPLATES.map(({id, declaration}) => {
    const {sections: _sections, ...shown} = declaration;
    return {id, ...shown};
});

/** 声明了三种选项的扩展模板：内置模板都没有选项，选项渲染靠它覆盖。 */
const WITH_OPTIONS: TemplateInfo = {
    ...TEMPLATES[0]!,
    id: "ext.options",
    group: "extension",
    options: {
        era: {kind: "choice", title: {"zh-CN": "纪年", "en-US": "Era"}, choices: [{value: "a", title: {"zh-CN": "甲", "en-US": "A"}}, {value: "b", title: {"zh-CN": "乙", "en-US": "B"}}], default: "b"},
        magic: {kind: "boolean", title: {"zh-CN": "魔法", "en-US": "Magic"}},
        motto: {kind: "text", title: {"zh-CN": "题词", "en-US": "Motto"}, default: "初"},
    },
};

describe("模板建书台的分类", () => {
    it("按分组筛：全部不筛，题材与示例各取各的；没有扩展模板时不列“插件扩展”", () => {
        expect(filterTemplates(TEMPLATES, "all")).toHaveLength(5);
        expect(filterTemplates(TEMPLATES, "novel").map((template) => template.id)).toEqual(["nbook.projects.blank", "nbook.projects.xianxia", "nbook.projects.fantasy", "nbook.projects.urban"]);
        expect(filterTemplates(TEMPLATES, "sample").map((template) => template.id)).toEqual(["nbook.projects.sample-xingxia"]);
        expect(availableFilters(TEMPLATES)).toEqual(["all", "novel", "sample"]);
        expect(availableFilters([...TEMPLATES, WITH_OPTIONS])).toEqual(["all", "novel", "sample", "extension"]);
    });
});

describe("模板建书台的封面色板", () => {
    it("六档，第一档是模板的预设色，后面按作品色板补足并跳过与预设色相同的", () => {
        const swatches = studioSwatches("#2F63A8");
        expect(swatches).toHaveLength(6);
        expect(swatches[0]).toBe("#2F63A8");
        expect(swatches.slice(1)).toEqual(BOOK_PALETTE.filter((color) => color !== "#2f63a8").slice(0, 5));
        expect(studioSwatches("#123456").slice(1)).toEqual(BOOK_PALETTE.slice(0, 5));
    });
});

describe("模板选项", () => {
    it("初值补上缺省值：没缺省的文字为空、开关为关、几选一取第一项；内置模板没有选项", () => {
        expect(initialOptionValues(WITH_OPTIONS)).toEqual({era: "b", magic: false, motto: "初"});
        expect(initialOptionValues({...WITH_OPTIONS, options: {pick: {kind: "choice", title: WITH_OPTIONS.title, choices: [{value: "x", title: WITH_OPTIONS.title}]}, free: {kind: "text", title: WITH_OPTIONS.title}}})).toEqual({pick: "x", free: ""});
        expect(initialOptionValues(TEMPLATES[0]!)).toEqual({});
    });

    it("只提交改过的键：没改的让服务端补缺省，清空的文字不带，全没改时没有选项", () => {
        const initial = initialOptionValues(WITH_OPTIONS);
        expect(changedOptionValues(WITH_OPTIONS, initial)).toBeUndefined();
        expect(changedOptionValues(WITH_OPTIONS, {...initial, era: "a", magic: true})).toEqual({era: "a", magic: true});
        expect(changedOptionValues(WITH_OPTIONS, {...initial, motto: ""})).toBeUndefined();
    });
});

describe("启程方式与示例书", () => {
    it("声明起始场景为 world 时先逛设定，其余（含 writing、没声明）落笔写作", () => {
        const byId = (id: string): TemplateInfo => TEMPLATES.find((template) => template.id === id)!;
        expect(defaultStartMode(byId("nbook.projects.xianxia"))).toBe("world");
        expect(defaultStartMode(byId("nbook.projects.urban"))).toBe("writing");
        expect(defaultStartMode(byId("nbook.projects.blank"))).toBe("writing");
        expect(defaultStartMode({...byId("nbook.projects.blank"), initialScene: "plot"})).toBe("writing");
        expect(defaultStartMode(null)).toBe("writing");
    });

    it("示例书的书名取标题里括起来的部分：书名号与弯引号都认，没有括号用整个标题", () => {
        expect(sampleBookTitle("示例书《星瑕》")).toBe("星瑕");
        expect(sampleBookTitle("Sample book “Xingxia”")).toBe("Xingxia");
        expect(sampleBookTitle("星瑕")).toBe("星瑕");
    });
});

describe("建书台的“改过没有”与封面文件", () => {
    const clean = {step: 1, title: "", description: "", colorChanged: false, coverChanged: false, optionsChanged: false, locationChanged: false};
    it("什么都没动算没改过；走过第一步或任何输入变了都算改过", () => {
        expect(studioDirty(clean)).toBe(false);
        for (const patch of [{step: 2}, {title: "青"}, {description: "x"}, {colorChanged: true}, {coverChanged: true}, {optionsChanged: true}, {locationChanged: true}]) expect(studioDirty({...clean, ...patch})).toBe(true);
    });

    it("封面文件：格式不对先于太大；合规为 null", () => {
        expect(coverFileProblem({type: "image/gif", size: 10})).toBe("type");
        expect(coverFileProblem({type: "image/gif", size: 6 * 1024 * 1024})).toBe("type");
        expect(coverFileProblem({type: "image/png", size: 5 * 1024 * 1024 + 1})).toBe("size");
        expect(coverFileProblem({type: "image/webp", size: 5 * 1024 * 1024})).toBeNull();
    });
});
