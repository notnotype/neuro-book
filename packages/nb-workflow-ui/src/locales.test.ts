/**
 * 消息目录的一致性：中英两份的键相同（不计复数后缀）、占位符相同、没有写成单花括号。中文带数量的只写 `_other`，
 * 英文写 `_one` 与 `_other`（写法见 `locales/zh-CN.ts` 的文件头）。仓库的目录检查只查 JSON 目录，这份 `.ts` 目录由这里核对。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog, textRef} from "@notnotype/nb-ui/text";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";

import {NB_WORKFLOW_UI_CATALOGS, NB_WORKFLOW_UI_NAMESPACE, NB_WORKFLOW_UI_SOURCE_LOCALE} from "./locales";
import {workflowRef} from "./vue/text";

const PLURAL = /_(?:zero|one|two|few|many|other)$/u;

/** 展开后的目录按不带复数后缀的键分组：键 → {后缀或空串 → 文字}。 */
function grouped(locale: string): Map<string, Map<string, string>> {
    const result = new Map<string, Map<string, string>>();
    for (const [key, value] of Object.entries(flattenCatalog(NB_WORKFLOW_UI_CATALOGS[locale]!))) {
        const suffix = PLURAL.exec(key)?.[0] ?? "";
        const base = key.slice(0, key.length - suffix.length);
        let forms = result.get(base);
        if (forms === undefined) result.set(base, (forms = new Map()));
        forms.set(suffix, value);
    }
    return result;
}

const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
// 单花括号不会被代入，界面上原样露出 `{name}`；两种语言写错成同一样时上面的占位符比对查不出来。
const singleBrace = (text: string) => text.replace(/\{\{\w+\}\}/gu, "").match(/\{\w+\}/u)?.[0] ?? null;

describe("nb-workflow-ui 的目录", () => {
    it("中英两份的键相同；中文带数量的只写 _other、英文写 _one 与 _other；占位符相同，没有单花括号", () => {
        const zh = grouped("zh-CN");
        const en = grouped("en-US");
        expect([...en.keys()].sort()).toEqual([...zh.keys()].sort());
        for (const [key, zhForms] of zh) {
            const enForms = en.get(key)!;
            const plural = zhForms.has("_other");
            expect({key, zh: [...zhForms.keys()]}).toEqual({key, zh: [plural ? "_other" : ""]});
            expect({key, en: [...enForms.keys()].sort()}).toEqual({key, en: plural ? ["_one", "_other"] : [""]});
            for (const form of enForms.values()) expect({key, placeholders: placeholders(form)}).toEqual({key, placeholders: placeholders([...zhForms.values()][0]!)});
            for (const form of [...zhForms.values(), ...enForms.values()]) expect({key, singleBrace: singleBrace(form)}).toEqual({key, singleBrace: null});
        }
    });

    it("命名空间是包名，源语言是中文；引用构造带上命名空间", () => {
        expect(NB_WORKFLOW_UI_NAMESPACE).toBe("nb-workflow-ui");
        expect(NB_WORKFLOW_UI_SOURCE_LOCALE).toBe("zh-CN");
        expect(workflowRef("run.nodes", {count: 2})).toEqual(textRef("run.nodes", {count: 2}, "nb-workflow-ui"));
    });

    it("经最小实现翻译：英文带数量的按单复数换写法，中文不随数量变；参数都代入、不留占位", () => {
        const translator = createMinimalTranslator({catalogs: {[NB_WORKFLOW_UI_NAMESPACE]: NB_WORKFLOW_UI_CATALOGS}, strict: true});
        const say = (count: number, locale: string) => translator.translate(workflowRef("run.nodes", {count}), locale);
        expect(say(1, "en-US")).toBe("1 node");
        expect(say(2, "en-US")).toBe("2 nodes");
        expect(say(1, "zh-CN")).toBe("1 个节点");
        expect(say(2, "zh-CN")).toBe("2 个节点");
        for (const locale of ["zh-CN", "en-US"]) {
            const text = translator.translate(workflowRef("loop.reflect", {round: 3, max: 12}), locale);
            expect(text).toContain("3");
            expect(text).toContain("12");
            expect(text).not.toContain("{");
        }
    });
});
