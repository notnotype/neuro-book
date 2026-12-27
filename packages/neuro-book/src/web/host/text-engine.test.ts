/** docs/specs/ui/i18n.md 输出 3 到 7、9、10：宿主引擎的包装层。与 t02 原型的探索测试不同，这里断言的是合同。 */

import {describe, expect, it} from "bun:test";

import {NB_AGENT_UI_CATALOGS, NB_AGENT_UI_NAMESPACE} from "@notnotype/nb-agent-ui/locales";
import {NB_READER_CATALOGS, NB_READER_NAMESPACE} from "@notnotype/nb-reader/locales";
import {NB_WORKFLOW_UI_CATALOGS, NB_WORKFLOW_UI_NAMESPACE} from "@notnotype/nb-workflow-ui/locales";
import {NB_FORM_CATALOGS, NB_FORM_NAMESPACE} from "@notnotype/nb-form/locales";
import {NB_MARKDOWN_CATALOGS, NB_MARKDOWN_NAMESPACE} from "@notnotype/nb-markdown/locales";
import {NB_UI_CATALOGS, NB_UI_NAMESPACE} from "@notnotype/nb-ui/locales";
import {flattenCatalog, textRef} from "@notnotype/nb-ui/text";
import type {Catalog, Text, TextProblem} from "@notnotype/nb-ui/text";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";

import {createHostTextEngine, createTextEngine} from "./text-engine";

const own: Readonly<Record<string, Catalog>> = {
    "zh-CN": {big: "共 {{n, number}} 行", files: {count_other: "{{count}} 个文件"}, path: "路径：{{path}}", nested: "$t(other:secret)"},
    "en-US": {big: "{{n, number}} lines", files: {count_one: "{{count}} file", count_other: "{{count}} files"}, path: "Path: {{path}}", onlyEnglish: "English only"},
};
const other: Readonly<Record<string, Catalog>> = {"zh-CN": {secret: "机密"}};
const english: Readonly<Record<string, Catalog>> = {"en-US": {hello: "Hello", files: {count_one: "{{count}} file", count_other: "{{count}} files"}, big: "{{n, number}} lines"}};
/** 源语言的数字写法与中文、英文都不同（千分位是点）：看得出数字按哪一级语言格式化。 */
const german: Readonly<Record<string, Catalog>> = {"de-DE": {big: "{{n,number}} Zeilen"}};
/**
 * 参数名与 i18next 的选项同名：`ctx_foo` 是 i18next 的上下文形，参数 `context` 被当成控制项时会取到它；`nsp` 的参数 `ns`
 * 会把查找换到别的命名空间；`lngs` 不是数组时 i18next 抛错。
 */
const reserved: Readonly<Record<string, Catalog>> = {"zh-CN": {ctx: "x {{context}}", ctx_foo: "FOO", nsp: "命名空间 {{ns}}", langs: "语言 {{lngs}}"}};

function engine(problems: TextProblem[] = [], strict = false) {
    const text = createTextEngine({locale: "zh-CN", strict, report: (problem) => problems.push(problem)});
    text.register("own", own, "zh-CN");
    text.register("other", other, "zh-CN");
    text.register("en-source", english, "en-US");
    return text;
}

describe("宿主引擎", () => {
    it("输出 5：复数按当前语言选后缀；中文只写 _other 时 count 为 1 也取得到", () => {
        const text = engine();
        expect(text.port.t(textRef("files.count", {count: 1}, "own"))).toBe("1 个文件");
        text.setLocale("en-US");
        expect(text.port.t(textRef("files.count", {count: 1}, "own"))).toBe("1 file");
        expect(text.port.t(textRef("files.count", {count: 3}, "own"))).toBe("3 files");
    });

    it("输出 6：插值不做 HTML 转义", () => {
        expect(engine().port.t(textRef("path", {path: "a/b<c>"}, "own"))).toBe("路径：a/b<c>");
    });

    it("输出 4：回退链走命名空间的源语言，再 en-US，找不到显示键名并上报一次", () => {
        const problems: TextProblem[] = [];
        const text = engine(problems);
        expect(text.port.t(textRef("hello", undefined, "en-source"))).toBe("Hello");
        expect(text.port.t(textRef("onlyEnglish", undefined, "own"))).toBe("English only");
        expect(text.port.t(textRef("nope", undefined, "own"))).toBe("nope");
        text.port.t(textRef("nope", undefined, "own"));
        expect(problems).toEqual([{kind: "missing-key", ns: "own", key: "nope"}]);
    });

    it("输出 7：键里的冒号不切换命名空间，目录值里的 $t( 不展开", () => {
        const text = engine();
        expect(text.port.t(textRef("other:secret", undefined, "own"))).toBe("other:secret");
        expect(text.port.t(textRef("nested", undefined, "own"))).toBe("$t(other:secret)");
    });

    it("输出 3：参数整理，count 不是有限数字时不走复数并上报", () => {
        const problems: TextProblem[] = [];
        const text = engine(problems);
        expect(text.port.t(textRef("path", {path: "x".repeat(501)}, "own"))).toBe(`路径：${"x".repeat(500)}…`);
        expect(text.port.t(textRef("path", {path: "p", count: "1,234"} as never, "own"))).toBe("路径：p");
        expect(problems.map((problem) => `${problem.kind}:${problem.param ?? ""}`)).toEqual(["param-truncated:path", "param-dropped:count"]);
    });

    it("缺插值参数：原样保留并上报；严格模式抛错；缺键在严格模式也抛错", () => {
        const problems: TextProblem[] = [];
        expect(engine(problems).port.t(textRef("path", undefined, "own"))).toBe("路径：{{path}}");
        expect(problems.map((problem) => problem.kind)).toEqual(["missing-param"]);
        const strict = engine([], true);
        expect(() => strict.port.t(textRef("path", undefined, "own"))).toThrow(/Missing text param "path"/u);
        expect(() => strict.port.t(textRef("nope", undefined, "own"))).toThrow(/Missing text key "nope"/u);
    });

    it("再次登记同一命名空间时整个替换，旧键不残留", () => {
        const text = engine();
        text.register("own", {"zh-CN": {fresh: "新"}}, "zh-CN");
        expect(text.port.t(textRef("fresh", undefined, "own"))).toBe("新");
        expect(text.port.t(textRef("path", {path: "p"}, "own"))).toBe("path");
    });

    it("不在宿主语言集合里的语言被忽略", () => {
        const text = engine();
        text.setLocale("ja-JP");
        expect(text.port.locale.value).toBe("zh-CN");
    });

    it("输出 10：各语言的写法", () => {
        expect(engine().port.variants(textRef("path", undefined, "own"))).toEqual(["路径：{{path}}", "Path: {{path}}"]);
    });
});

describe("输出 9：最小实现与宿主引擎对同一组目录输出一致", () => {
    const catalogs = {own: {"zh-CN": own["zh-CN"] ?? {}, "en-US": own["en-US"] ?? {}}, "en-source": english, "de-source": german, reserved, other};
    const minimal = createMinimalTranslator({catalogs, sources: {"en-source": "en-US", "de-source": "de-DE"}});
    const cases: ReadonlyArray<readonly [string, Text]> = [
        ["zh-CN", textRef("files.count", {count: 1}, "own")],
        ["en-US", textRef("files.count", {count: 1}, "own")],
        ["en-US", textRef("files.count", {count: 0}, "own")],
        ["en-US", textRef("path", {path: "a/b<c>"}, "own")],
        ["zh-CN", textRef("onlyEnglish", undefined, "own")],
        ["zh-CN", textRef("hello", undefined, "en-source")],
        ["en-US", {"zh-CN": "中", "en-US": "En"}],
        ["zh-CN", "字面"],
        ["zh-CN", textRef("big", {n: 1234567}, "own")],
        ["en-US", textRef("big", {n: 1234567}, "own")],
        // 下面是两个翻译器曾经分叉的输入（审查实测）。
        // 参数名与 i18next 的选项同名：按普通插值代入。
        ["zh-CN", textRef("ctx", {context: "foo"}, "reserved")],
        ["zh-CN", textRef("nsp", {ns: "other"}, "reserved")],
        ["zh-CN", textRef("langs", {lngs: "en"}, "reserved")],
        // number 格式收到数字字符串：原样代入，不格式化。
        ["en-US", textRef("big", {n: "1234567"}, "own")],
        // 回退到源语言取到文字时，复数类别与数字格式按取到文字的那一级语言（这里是 en-US、de-DE），不按当前语言。
        ["zh-CN", textRef("files.count", {count: 1}, "en-source")],
        ["zh-CN", textRef("big", {n: 1234567}, "de-source")],
    ];
    for (const [locale, text] of cases) {
        it(`${locale} ${JSON.stringify(text)}`, () => {
            const host = createTextEngine({locale});
            host.register("own", own, "zh-CN");
            host.register("en-source", english, "en-US");
            host.register("de-source", german, "de-DE");
            host.register("reserved", reserved, "zh-CN");
            host.register("other", other, "zh-CN");
            expect(host.port.t(text)).toBe(minimal.translate(text, locale));
        });
    }

    it("取值：参数名与选项同名时是普通插值，数字字符串原样，回退时按取到文字的那一级语言", () => {
        const host = createTextEngine({locale: "zh-CN"});
        host.register("en-source", english, "en-US");
        host.register("de-source", german, "de-DE");
        host.register("reserved", reserved, "zh-CN");
        expect(host.port.t(textRef("ctx", {context: "foo"}, "reserved"))).toBe("x foo");
        expect(host.port.t(textRef("langs", {lngs: "en"}, "reserved"))).toBe("语言 en");
        expect(host.port.t(textRef("big", {n: "1234567"}, "en-source"))).toBe("1234567 lines");
        expect(host.port.t(textRef("files.count", {count: 1}, "en-source"))).toBe("1 file");
        expect(host.port.t(textRef("big", {n: 1234567}, "de-source"))).toBe("1.234.567 Zeilen");
    });
});

/** 共享包自带的目录：宿主引擎与最小实现（共享包没有宿主时的缺省）对每个键给出相同的文字（输出 9）。 */
const SHARED_CATALOGS: ReadonlyArray<readonly [string, string, Readonly<Record<string, Catalog>>]> = [
    ["nb-ui", NB_UI_NAMESPACE, NB_UI_CATALOGS],
    ["nb-form", NB_FORM_NAMESPACE, NB_FORM_CATALOGS],
    ["nb-markdown", NB_MARKDOWN_NAMESPACE, NB_MARKDOWN_CATALOGS],
    ["nb-agent-ui", NB_AGENT_UI_NAMESPACE, NB_AGENT_UI_CATALOGS],
    ["nb-reader", NB_READER_NAMESPACE, NB_READER_CATALOGS],
    ["nb-workflow-ui", NB_WORKFLOW_UI_NAMESPACE, NB_WORKFLOW_UI_CATALOGS],
];

for (const [name, namespace, catalogs] of SHARED_CATALOGS) {
    describe(`输出 9：共享包 ${name} 自带的目录在宿主引擎与它的缺省（最小实现）下一致`, () => {
        const minimal = createMinimalTranslator({catalogs: {[namespace]: catalogs}, strict: true});
        const flat = flattenCatalog(catalogs["zh-CN"] ?? {});
        // 每个键（复数形归到不带后缀的键）带上它的全部占位参数；带数量的取 1 与 2。
        const refs = [...new Set(Object.keys(flat).map((key) => key.replace(/_(?:one|other)$/u, "")))].flatMap((key) => {
            const template = flat[key] ?? flat[`${key}_other`] ?? "";
            const names = [...template.matchAll(/\{\{\s*(\w+)/gu)].map((match) => match[1] ?? "");
            const params = Object.fromEntries(names.filter((param) => param !== "count").map((param) => [param, `<${param}>`]));
            const plural = `${key}_other` in flat || `${key}_one` in flat || names.includes("count");
            return plural ? [1, 2].map((count) => textRef(key, {...params, count}, namespace)) : [textRef(key, params, namespace)];
        });
        for (const locale of ["zh-CN", "en-US"]) {
            it(locale, () => {
                const host = createHostTextEngine({locale, strict: true});
                expect(refs.map((ref) => host.port.t(ref))).toEqual(refs.map((ref) => minimal.translate(ref, locale)));
            });
        }
    });
}
