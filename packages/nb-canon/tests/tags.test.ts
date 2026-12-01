/**
 * 登记的标签（docs/specs/canon/tags.md 输出 1 到 3）：声明的单条校验、撞名、摘要；按声明的写入检查（rendering.md 输出 19）。
 * 世界里的写入、基线与临时 id 在 rendering.test.ts。
 */

import {describe, expect, test} from "bun:test";

import {buildTagRegistry, tagDeclarationProblem} from "../src/components/tags";
import {attributeRole, checkEntryText, integerValue, parseEntryText, rewriteEntryIds, type TagDeclaration} from "../src/grammar/index";
import {STAT_BAR, testTags} from "./fixtures/tags";

const declare = (name: string, change: Partial<TagDeclaration> & Record<string, unknown> = {}, example = `<${name} of="panel.魔力" />`) => ({id: `test.${name}`, ...STAT_BAR, example, ...change});

describe("canon.tags 输出 1：单条校验", () => {
    test("合格的声明没有问题", () => {
        expect(tagDeclarationProblem(declare("StatBar"))).toBeNull();
    });

    test.each([
        ["名字不是大写开头", declare("statBar"), "uppercase"],
        ["内置标签名", declare("V", {}, '<V of="panel.魔力" />'), "built in"],
        ["描述专用的 Label", declare("Label"), "built in"],
        ["HTML 的强调名", declare("Strong"), "HTML"],
        ["属性名带连字符", declare("Gauge", {attributes: {"max-value": {label: "上限", kind: "address"}}}, "<Gauge />"), "attribute name"],
        ["种类专属的字段写错地方", declare("Gauge", {attributes: {of: {label: "值", kind: "address", min: 1} as never}}, '<Gauge of="panel.a" />'), "only goes with"],
        ["整数的 min 大于 max", declare("Gauge", {attributes: {n: {label: "数", kind: "integer", min: 5, max: 1}}}, "<Gauge />"), "min is greater"],
        ["整数的缺省值越界", declare("Gauge", {attributes: {n: {label: "数", kind: "integer", min: 1, max: 3, default: 9}}}, "<Gauge />"), "out of range"],
        ["选项为空", declare("Gauge", {attributes: {k: {label: "样式", kind: "enum", options: []}}}, "<Gauge />"), "must not be empty"],
        ["选项重复", declare("Gauge", {attributes: {k: {label: "样式", kind: "enum", options: ["a", "a"]}}}, "<Gauge />"), "repeated"],
        ["缺省不在选项里", declare("Gauge", {attributes: {k: {label: "样式", kind: "enum", options: ["a"], default: "b"}}}, "<Gauge />"), "not one of"],
        ["必填又写缺省", declare("Gauge", {attributes: {n: {label: "数", kind: "integer", required: true, default: 1}}}, '<Gauge n="1" />'), "no default"],
        ["固定读的地址不合写法", declare("Gauge", {attributes: {}, reads: ["魔力"]}, "<Gauge />"), "reads"],
        ["固定读另一块原文", declare("Gauge", {attributes: {}, reads: ["text[b1]"]}, "<Gauge />"), "reads"],
        ["例子过不了检查", declare("StatBar", {}, '<StatBar max="panel.a" />'), "example"],
        ["例子没用到这个标签", declare("StatBar", {}, "只是字"), "example must be one"],
        ["例子前后还有字", declare("StatBar", {}, '例：<StatBar of="panel.魔力" />'), "example must be one"],
        ["例子不是规范写法", declare("StatBar", {}, '<StatBar of="panel.魔力"/>'), "example must be one"],
        ["例子嵌套过深", declare("StatBar", {}, `${"> ".repeat(400)}<StatBar of="panel.魔力" />`), "example"],
        ["枚举没写选项", declare("Gauge", {attributes: {k: {label: "样式", kind: "enum"} as never}}, "<Gauge />"), "options is required"],
        ["多写了字段", {...declare("StatBar"), extra: 1}, "/"],
        ["整数的界限超出安全整数", declare("Gauge", {attributes: {n: {label: "数", kind: "integer", max: 2 ** 53}}}, "<Gauge />"), "safe integer"],
        ["选项写不进属性", declare("Gauge", {attributes: {k: {label: "样式", kind: "enum", options: ["a", 'b"c']}}}, '<Gauge k="a" />'), "cannot be written"],
        ["例子里不止这一个标签", declare("StatBar", {}, '<StatBar of="panel.魔力" /><V of="panel.魔力" />'), "example must be one"],
    ])("%s：拒收", (_name, declaration, fragment) => {
        expect(tagDeclarationProblem(declaration)).toContain(fragment);
    });
});

describe("canon.tags 输出 5：描述模板的校验", () => {
    const withDescribe = (describe: TagDeclaration["describe"], reads?: string[]) => declare("StatBar", {describe, ...(reads === undefined ? {} : {reads})});

    test("合格的模板：参数在 V、Label、式子里，可选属性只在它的段里", () => {
        expect(tagDeclarationProblem(withDescribe([{text: '一条“<Label of="$of" />”进度条，<V of="$of" />'}, {when: "max", text: '/<V of="$max" />（<V expr="percent($of, $max)" />）'}]))).toBeNull();
        expect(tagDeclarationProblem(withDescribe([{text: '<If test="$of >= 1000">很多<Else />不多</If>，<V of="panel.存款" />'}], ["panel.存款"]))).toBeNull();
    });

    test.each([
        ["没声明的参数", [{text: '<V of="$hp" />'}], "not a declared attribute"],
        ["可选属性的参数不在它的段里", [{text: '<V of="$max" />'}], "optional"],
        ["when 指向没声明的属性", [{when: "hp", text: "字"}], "when"],
        ["文字参数写进 of", [{text: '<V of="$label" />'}], "cannot be used here"],
        ["读了 reads 之外的字段", [{text: '<V of="panel.存款" />'}], "not in reads"],
        ["式子里读了 reads 之外的字段", [{text: '<V expr="panel.存款 + 1" />'}], "not in reads"],
        ["读别的条目", [{text: "<V expr=\"ref('e1').entry.name\" />"}], "another entry"],
        ["V 写 entry", [{text: '<V entry="e1" of="$of" />'}], "attribute entry"],
        ["Ref 写字面的条目 id", [{text: '<Ref id="e1" />'}], "not a declared attribute"],
        ["登记的标签（不递归）", [{text: '<StatBar of="$of" />'}], "cannot be used in a description"],
        ["标题", [{text: "# 标题 <V of=\"$of\" />"}], "heading"],
        ["强调", [{text: "**粗** <V of=\"$of\" />"}], "strong"],
        ["代码里的标签", [{text: "`<V of=\"$of\" />`"}], "codespan"],
        ["带内容的 V", [{text: '<V of="$of">内容</V>'}], "self-closing"],
        ["带内容的 Ref", [{text: '<Ref id="$of">x</Ref>'}], "self-closing"],
        ["同一属性写两次", [{text: '<V of="$of" of="panel.存款" />'}], "written twice"],
        ["V 同时写 of 与 expr", [{text: '<V of="$of" expr="$of" />'}], "exactly one"],
        ["式子里没声明的参数", [{text: '<V expr="$nope + 1" />'}], "$nope is not a declared attribute"],
        ["转义", [{text: '\\<V of="$of" />'}], "escape"],
        ["字符引用", [{text: '&lt; <V of="$of" />'}], "character references"],
        ["紧贴文字成对的 $ 读成行内公式", [{text: '<V of="$of" /> 花了 $5，$hp'}], "mathInline"],
    ])("%s：拒收", (_name, describe, fragment) => {
        expect(tagDeclarationProblem(withDescribe(describe as TagDeclaration["describe"]))).toContain(fragment);
    });

    test("正文里的 $ 是字：不当参数，不报没声明的参数", () => {
        expect(tagDeclarationProblem(withDescribe([{text: '<V of="$of" /> 花了 $5'}]))).toBeNull();
    });

    test("条目参数只能写在 Ref 里：写进式子会把条目 id 当字写出来", () => {
        const attributes = {...STAT_BAR.attributes, who: {label: "谁", kind: "entry" as const, required: true}};
        const example = '<StatBar of="panel.魔力" who="e1" />';
        expect(tagDeclarationProblem(declare("StatBar", {attributes, describe: [{text: '提到 <Ref id="$who" />'}]}, example))).toBeNull();
        expect(tagDeclarationProblem(declare("StatBar", {attributes, describe: [{text: '<V expr="$of > 0 ? $who : 0" />'}]}, example))).toContain("cannot be used here");
    });
});

describe("canon.tags 输出 1、2：建登记表", () => {
    test("被拒的声明不登记、写诊断；合格的登记", () => {
        const tags = buildTagRegistry([
            {plugin: "a", declaration: {...declare("StatBar"), id: "a.StatBar"}},
            {plugin: "a", declaration: {...declare("Bad"), id: "a.Bad", title: ""}},
        ]);
        expect([...tags.byName.keys()]).toEqual(["StatBar"]);
        expect(tags.diagnostics.map((item) => [item.code, item.id, item.plugin])).toEqual([["canon.tags.declaration-invalid", "a.Bad", "a"]]);
    });

    test("两个插件登记同名的标签：两条都不登记、各写一条诊断；其中一个不在了以后照常登记", () => {
        const both = buildTagRegistry([{plugin: "a", declaration: {...declare("StatBar"), id: "a.StatBar"}}, {plugin: "b", declaration: {...declare("StatBar"), id: "b.StatBar"}}]);
        expect(both.byName.size).toBe(0);
        expect(both.diagnostics.map((item) => [item.code, item.id, item.plugin])).toEqual([["canon.tags.name-conflict", "a.StatBar", "a"], ["canon.tags.name-conflict", "b.StatBar", "b"]]);
        expect(buildTagRegistry([{plugin: "b", declaration: {...declare("StatBar"), id: "b.StatBar"}}]).byName.get("StatBar")?.id).toBe("b.StatBar");
    });

    test("贡献 id 要以插件 id 开头", () => {
        const tags = buildTagRegistry([{plugin: "a", declaration: {...declare("StatBar"), id: "b.StatBar"}}]);
        expect(tags.byName.size).toBe(0);
        expect(tags.diagnostics[0]?.code).toBe("canon.tags.declaration-invalid");
    });

    test("一条坏声明不拖累别的：建表不抛错，坏的写诊断，好的照常登记", () => {
        const tags = buildTagRegistry([
            {plugin: "a", declaration: {...declare("Bad", {attributes: {k: {label: "样式", kind: "enum"} as never}}, "<Bad />"), id: "a.Bad"}},
            {plugin: "a", declaration: {...declare("StatBar"), id: "a.StatBar"}},
        ]);
        expect([[...tags.byName.keys()], tags.diagnostics.map((item) => item.id)]).toEqual([["StatBar"], ["a.Bad"]]);
    });

    test("贡献 id 要恰好是插件 id 加标签名：多一段的不登记，也不和别的插件撞名", () => {
        const tags = buildTagRegistry([
            {plugin: "org.alpha", declaration: {...declare("Gauge", {attributes: {}}, "<Gauge />"), id: "org.alpha.extra.Gauge"}},
            {plugin: "org.beta", declaration: {...declare("Gauge", {attributes: {}}, "<Gauge />"), id: "org.beta.Gauge"}},
        ]);
        expect([tags.byName.get("Gauge")?.id, tags.diagnostics.map((item) => [item.code, item.id])]).toEqual(["org.beta.Gauge", [["canon.tags.declaration-invalid", "org.alpha.extra.Gauge"]]]);
    });

    test("登记表里的声明是复制后冻结的：交进来的对象之后被改了，表的内容不变", () => {
        const declaration = {...declare("StatBar"), id: "a.StatBar", describe: [{text: '一条 <V of="$of" />'}]};
        const tags = buildTagRegistry([{plugin: "a", declaration}]);
        declaration.describe[0]!.text = "改了";
        const stored = tags.byName.get("StatBar")!;
        expect(stored.declaration.describe?.[0]?.text).toBe('一条 <V of="$of" />');
        expect(Object.isFrozen(stored.declaration.describe?.[0])).toBe(true);
    });

    test("撞名的诊断与交进来的先后无关：摘要相同", () => {
        const one = {plugin: "one", declaration: {...declare("Gauge", {attributes: {}}, "<Gauge />"), id: "one.Gauge"}};
        const two = {plugin: "two", declaration: {...declare("Gauge", {attributes: {}}, "<Gauge />"), id: "two.Gauge"}};
        expect(buildTagRegistry([one, two]).digest).toBe(buildTagRegistry([two, one]).digest);
    });

    test("摘要只看内容：交进来的先后不同、内容相同时摘要相同；内容变了摘要就变", () => {
        const a = {plugin: "a", declaration: {...declare("StatBar"), id: "a.StatBar"}};
        const b = {plugin: "a", declaration: {...declare("Gauge", {attributes: {}}, "<Gauge />"), id: "a.Gauge"}};
        expect(buildTagRegistry([a, b]).digest).toBe(buildTagRegistry([b, a]).digest);
        expect(buildTagRegistry([a]).digest).not.toBe(buildTagRegistry([{...a, declaration: {...a.declaration, title: "条子"}}]).digest);
        // 属性的先后决定自动生成的描述：只换先后也算内容变了。
        const {of, max} = STAT_BAR.attributes as Record<string, NonNullable<TagDeclaration["attributes"]>[string]>;
        expect(buildTagRegistry([a]).digest).not.toBe(buildTagRegistry([{...a, declaration: {...a.declaration, attributes: {max: max!, of: of!}}}]).digest);
    });
});

describe("canon.tags 的视图标签（w00055 t08）：component 与 uses", () => {
    // 一个不带属性的视图：读的是整个模块，不写 reads。
    const VIEW: TagDeclaration = {title: "人物资料", display: "block", component: "acme.cast.person", uses: ["acme.cast.look"], usage: "人物的资料卡。", looks: "立绘与资料。", example: "<PersonFacts />"};
    const build = (plugin: string, declaration: TagDeclaration) => buildTagRegistry([{plugin, declaration: {id: `${plugin}.PersonFacts`, ...declaration}}]);

    test("类型的主人登记的整块视图照常登记，component 与 uses 留在声明里", () => {
        const tags = build("acme.cast", VIEW);
        expect([tags.diagnostics, tags.byName.get("PersonFacts")?.declaration.component, tags.byName.get("PersonFacts")?.declaration.uses]).toEqual([[], "acme.cast.person", ["acme.cast.look"]]);
    });

    test.each([
        ["给别的插件的类型做视图", "other", VIEW, "component must be a type of plugin other"],
        ["视图写成行内", "acme.cast", {...VIEW, display: "inline" as const}, 'display: "block"'],
        ["视图另写 reads", "acme.cast", {...VIEW, reads: ["character.性格"]}, "leave out reads"],
        ["不是视图却写 uses", "acme.cast", {...VIEW, component: undefined}, "uses only goes with component"],
    ])("%s：不登记，写诊断", (_name, plugin, declaration, fragment) => {
        const tags = build(plugin, declaration as TagDeclaration);
        expect(tags.byName.size).toBe(0);
        expect(tags.diagnostics).toEqual([expect.objectContaining({code: "canon.tags.declaration-invalid", plugin, message: expect.stringContaining(fragment)})]);
    });
});

describe("canon.tags 输出 1：describe 的一段与 example 的长度上限", () => {
    // 一个文字属性不限长度的声明：example 里靠属性值把整条写到指定的长度。
    const NOTE: TagDeclaration = {title: "便签", attributes: {text: {label: "内容", kind: "text"}}, usage: "一张便签。", looks: "一张便签。", example: '<Note text="" />'};
    const noteWith = (change: Partial<TagDeclaration>) => buildTagRegistry([{plugin: "a", declaration: {id: "a.Note", ...NOTE, ...change}}]);
    const exampleOfLength = (length: number) => `<Note text="${"字".repeat(length - '<Note text="" />'.length)}" />`;

    test("describe 的一段超过 1000 字：整条不登记，诊断带插件与贡献 id；正好 1000 字照常登记", () => {
        const accepted = noteWith({describe: [{text: "字".repeat(1000)}]});
        expect([[...accepted.byName.keys()], accepted.diagnostics]).toEqual([["Note"], []]);
        const tags = noteWith({describe: [{text: "字".repeat(1001)}]});
        expect(tags.byName.size).toBe(0);
        expect(tags.diagnostics.map((item) => [item.code, item.id, item.plugin])).toEqual([["canon.tags.declaration-invalid", "a.Note", "a"]]);
    });

    test("example 超过 1000 字：整条不登记；正好 1000 字照常登记", () => {
        expect(exampleOfLength(1000)).toHaveLength(1000);
        const accepted = noteWith({example: exampleOfLength(1000)});
        expect([...accepted.byName.keys()]).toEqual(["Note"]);
        expect(accepted.diagnostics).toEqual([]);
        const tags = noteWith({example: exampleOfLength(1001)});
        expect(tags.byName.size).toBe(0);
        expect(tags.diagnostics.map((item) => [item.code, item.id, item.plugin])).toEqual([["canon.tags.declaration-invalid", "a.Note", "a"]]);
    });
});

describe("canon.tags 输出 3：整数的写法", () => {
    test.each([["3", 3], ["0", 0], ["-2", -2], ["03", null], ["+3", null], ["3.0", null], ["1e1", null], ["", null], [" 3", null], ["9007199254740991", 9007199254740991], ["9007199254740993", null], ["-9007199254740993", null]])("%s", (text, value) => {
        expect(integerValue(text)).toBe(value);
    });
});

describe("canon.rendering 输出 19：登记的标签按声明查", () => {
    const PIPS: TagDeclaration = {title: "次数点", attributes: {of: {label: "次数", kind: "address", required: true}, count: {label: "个数", kind: "integer", min: 1, max: 12, default: 3}, look: {label: "样子", kind: "enum", options: ["圆", "方"]}}, usage: "一排圆点。", looks: "一排圆点。", example: '<Pips of="panel.回溯" />'};
    // 不写 min、max 的整数：写出超过安全整数的数时，只有“是安全整数”这一条能把它拒掉（不是靠越界）。
    const COUNTER: TagDeclaration = {title: "计数", attributes: {n: {label: "数", kind: "integer", required: true}}, usage: "写一个数。", looks: "一个数。", example: '<Counter n="1" />'};
    const MENTION: TagDeclaration = {title: "提到", attributes: {who: {label: "谁", kind: "entry", required: true}}, usage: "提到一个人。", looks: "一个名字。", example: '<Mention who="e1" />'};
    const tags = testTags({StatBar: STAT_BAR, Pips: PIPS, Counter: COUNTER, Mention: MENTION});
    const problems = (source: string) => checkEntryText(parseEntryText(source), {tags}).map((problem) => ({code: problem.code, excusable: problem.excusable === true, tagName: problem.tagName, message: problem.message}));

    test("合声明的写法通过", () => {
        expect(problems('<StatBar of="panel.魔力" max="panel.魔力上限" label="魔力" /> <Pips of="panel.回溯" count="5" look="方" />')).toEqual([]);
    });

    test.each([
        ["没声明的属性，列出能写的", '<StatBar of="panel.魔力" color="red" />', "it takes of, max, label"],
        ["同一属性写两次", '<StatBar of="panel.魔力" of="panel.a" />', "written twice"],
        ["缺必填", '<StatBar max="panel.a" />', "needs of"],
        ["地址不合写法", '<StatBar of="魔力" />', "attribute of"],
        ["整数不合写法", '<Pips of="panel.回溯" count="03" />', "whole number"],
        ["整数越界", '<Pips of="panel.回溯" count="13" />', "from 1 to 12"],
        ["不在选项里", '<Pips of="panel.回溯" look="星" />', "one of 圆, 方"],
        ["文字超长", `<StatBar of="panel.魔力" label="${"长".repeat(41)}" />`, "at most 40"],
        ["整数超过安全整数", '<Counter n="9007199254740993" />', "whole number"],
        ["条目属性写空串", '<Mention who="" />', "must not be empty"],
    ])("%s：可以按基线放行的问题，带标签名", (_name, source, fragment) => {
        const [problem, ...rest] = problems(source);
        expect(rest).toEqual([]);
        expect(problem).toMatchObject({code: "unknown-tag", excusable: true, tagName: source.slice(1, source.indexOf(" "))});
        expect(problem!.message).toContain(fragment);
    });

    test("整数写到安全整数的上界为止", () => {
        expect(problems('<Counter n="9007199254740991" /> <Mention who="e1" />')).toEqual([]);
    });

    test("写了中间文字、写成开闭：不能放行", () => {
        expect(problems('<StatBar of="panel.魔力">一条进度条</StatBar>')).toEqual([expect.objectContaining({code: "unknown-tag", excusable: false, tagName: "StatBar"})]);
    });

    test("没写完的登记标签名：有登记表时报写坏，没有时只是字（同没登记的名字）", () => {
        expect(problems('<StatBar of="panel.a 没写完')).toEqual([expect.objectContaining({code: "tag-malformed", tagName: "StatBar"})]);
        expect(checkEntryText(parseEntryText('<StatBar of="panel.a 没写完'))).toEqual([]);
    });

    test("没登记的名字：能放行的 unknown-tag，带名字", () => {
        expect(problems('<Plot id="x" />')).toEqual([expect.objectContaining({code: "unknown-tag", excusable: true, tagName: "Plot"})]);
    });
});

describe("属性的角色", () => {
    const MENTION: TagDeclaration = {title: "提到", attributes: {who: {label: "谁", kind: "entry", required: true}, note: {label: "说明", kind: "text"}}, usage: "提到一个人。", looks: "一个名字。", example: '<Mention who="e1" />'};
    const tags = testTags({StatBar: STAT_BAR, Mention: MENTION});

    test("内置的照白名单表，登记的照声明，别的不认", () => {
        expect([attributeRole("V", "entry", null), attributeRole("V", "expr", null), attributeRole("Ref", "id", null), attributeRole("Image", "alt", null)]).toEqual(["entry", "expression", "entry", "value"]);
        expect([attributeRole("StatBar", "of", tags), attributeRole("Mention", "who", tags), attributeRole("Mention", "note", tags)]).toEqual(["address", "entry", "value"]);
        expect([attributeRole("Mention", "who", null), attributeRole("StatBar", "color", tags), attributeRole("V", "label", null)]).toEqual([null, null, null]);
    });

    test("换条目 id 照角色：登记标签里条目类的属性换，别的不换；名叫 expr 的文字属性不当式子", () => {
        const withExpr = testTags({Mention: {...MENTION, attributes: {...MENTION.attributes, expr: {label: "式", kind: "text"}}, example: '<Mention who="e1" />'}});
        const map = (id: string) => (id === "tmp:a" ? "e9" : id);
        expect(rewriteEntryIds('<Mention who="tmp:a" note="tmp:a" />', map, tags)).toBe('<Mention who="e9" note="tmp:a" />');
        expect(rewriteEntryIds('<Mention who="tmp:a" />', map, null)).toBe('<Mention who="tmp:a" />');
        expect(rewriteEntryIds("<Mention who=\"tmp:a\" expr=\"ref('tmp:a')\" />", map, withExpr)).toBe("<Mention who=\"e9\" expr=\"ref('tmp:a')\" />");
    });
});

