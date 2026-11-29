/**
 * 登记标签的描述（docs/specs/canon/tags.md 输出 5、6）：描述模板的校验、按描述模式的解析，以及一个标签按它写的属性渲染成一行文字。
 *
 * 描述模式里 `$属性名` 是参数，在解析之后按属性的类型绑定：地址绑成本条目的那个字段、条目绑成那个条目、整数与选项绑成写的值、文字
 * 绑成字符串字面值。作者写的属性值从不进解析，所以 `label` 里写的 `<V …>` 只是字，描述读不到声明之外的字段。描述的求值走纯文字
 * 渲染的同一条路（`plainOf`），它读到的、提到的与出的问题并回标签所在的块。
 */

import {BUILTIN_TAGS} from "../grammar/builtin-tags";
import {parseAddress, parseExpression, type FieldReference} from "../grammar/expression";
import {childLists, parseEntryText, type EntryTag, type ParsedEntryText} from "../grammar/parse";
import type {RegisteredTag, TagAttributeSpec, TagDeclaration} from "../grammar/registry";
import {conditionsOf, type BlockAnalysis, type TagMeaning} from "./syntax";

/** 描述里能写的标签：取值、条件、条目引用与描述专用的 `Label`；不能写登记的标签（不递归）。 */
const DESCRIBE_TAGS = new Set(["V", "If", "ElseIf", "Else", "Ref", "Label"]);
/**
 * 描述只是一行文字：只许段落里的文字与标签（tags.md 输出 5），标题、列表、强调这些写进纯文字会留下记号。转义（`\<`）与字符引用
 * （`&lt;`）也不许：纯文字照源文写，它们会原样出现在描述里；不成标签的 `<` 本来就是字。
 */
const DESCRIBE_TOKENS = new Set(["paragraph", "text", "space", "entryTag", "entryIf"]);
const CHARACTER_REFERENCE = /&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]*);/iu;
/** 描述里各标签的形态：`If` 有开有闭，其余自闭合（带内容的 `V`、`Ref` 在描述里读不到内容）。 */
const DESCRIBE_FORMS: Readonly<Record<string, readonly string[]>> = {V: ["self"], Label: ["self"], Ref: ["self"], If: ["open", "close"], ElseIf: ["self"], Else: ["self"]};

/** 一个参数（`$名字`）对应的属性与它的种类。 */
type Params = ReadonlyMap<string, {readonly name: string; readonly spec: TagAttributeSpec}>;

function paramsOf(declaration: TagDeclaration): Params {
    return new Map(Object.entries(declaration.attributes ?? {}).map(([name, spec]) => [`$${name}`, {name, spec}]));
}

/** 一个属性没写时有没有值：必填的总有，有缺省的用缺省；别的可选属性的参数只能出现在 `when` 是它的段里。 */
const alwaysBound = (spec: TagAttributeSpec): boolean => spec.required === true || ((spec.kind === "integer" || spec.kind === "enum") && spec.default !== undefined);

const attributeOf = (tag: EntryTag, name: string): string | undefined => tag.attributes.find((candidate) => candidate.name === name)?.value;

/** 一段描述模板的问题（tags.md 输出 5）；合格返回 null。`reads` 是声明里固定读的地址。 */
function segmentProblem(text: string, when: string | undefined, params: Params, reads: ReadonlySet<string>): string | null {
    const parsed = parseEntryText(text);
    if (parsed.problems.length > 0) return parsed.problems[0]!.message;
    if (CHARACTER_REFERENCE.test(text)) return "character references such as &lt; are not allowed; write the character itself";
    const visit = (tokens: readonly unknown[]): string | null => {
        for (const token of tokens as Array<{type: string}>) {
            if (!DESCRIBE_TOKENS.has(token.type)) return `${token.type} is not allowed; a description is one line of text`;
            for (const child of childLists(token as never)) {
                const problem = visit(child);
                if (problem !== null) return problem;
            }
        }
        return null;
    };
    const tokenProblem = visit(parsed.tokens);
    if (tokenProblem !== null) return tokenProblem;
    const paramUse = (param: string, allowed: readonly TagAttributeSpec["kind"][]): string | null => {
        const found = params.get(param);
        if (found === undefined) return `${param} is not a declared attribute`;
        if (!allowed.includes(found.spec.kind)) return `${param} (${found.spec.kind}) cannot be used here`;
        if (!alwaysBound(found.spec) && when !== found.name) return `${param} is optional; use it only in a segment with when: "${found.name}"`;
        return null;
    };
    const names = new Set(params.keys());
    const addressAt = (value: string | undefined): string | null => {
        if (value === undefined) return "a field address is missing";
        if (/^\$[A-Za-z0-9]+$/u.test(value.trim()) && !names.has(value.trim())) return `${value.trim()} is not a declared attribute`;
        const parsedAddress = parseAddress(value, {params: names});
        if (!parsedAddress.ok) return parsedAddress.error.message;
        if (parsedAddress.param !== undefined) return paramUse(parsedAddress.param, ["address"]);
        return reads.has(parsedAddress.path) ? null : `${parsedAddress.path} is not in reads`;
    };
    const expressionAt = (value: string | undefined): string | null => {
        if (value === undefined) return "an expression is missing";
        const undeclared = [...value.matchAll(/\$[A-Za-z0-9_]+/gu)].map((match) => match[0]).find((param) => !names.has(param));
        if (undeclared !== undefined) return `${undeclared} is not a declared attribute`;
        const expression = parseExpression(value, {params: names});
        if (!expression.ok) return expression.error.message;
        for (const reference of expression.expression.references) {
            if (reference.param !== undefined) {
                const problem = paramUse(reference.param, ["address", "integer", "enum", "text"]);
                if (problem !== null) return problem;
            } else if (reference.entry !== null) return "another entry's fields cannot be read in a description";
            else if (!reads.has(reference.path)) return `${reference.path} is not in reads`;
        }
        return null;
    };
    for (const tag of parsed.tags) {
        if (tag.place !== "live") return `<${tag.name}> must be a live tag in a description`;
        if (!DESCRIBE_TAGS.has(tag.name)) return `<${tag.name}> cannot be used in a description`;
        if (!(DESCRIBE_FORMS[tag.name] ?? []).includes(tag.kind)) return tag.name === "If" ? "<If> wraps its branches: <If test=\"…\">…</If>" : `<${tag.name}> must be self-closing in a description`;
        if (tag.kind === "close") continue;
        const allowed: Record<string, readonly string[]> = {V: ["of", "expr"], Label: ["of"], Ref: ["id"], If: ["test"], ElseIf: ["test"], Else: []};
        const seen = new Set<string>();
        for (const attribute of tag.attributes) {
            if (!(allowed[tag.name] ?? []).includes(attribute.name)) return `attribute ${attribute.name} is not allowed on <${tag.name}> in a description`;
            if (seen.has(attribute.name)) return `attribute ${attribute.name} is written twice`;
            seen.add(attribute.name);
        }
        if (tag.name === "V" && seen.size !== 1) return "<V> takes exactly one of of and expr";
        let problem: string | null = null;
        switch (tag.name) {
            case "V":
                problem = attributeOf(tag, "of") !== undefined ? addressAt(attributeOf(tag, "of")) : expressionAt(attributeOf(tag, "expr"));
                break;
            case "Label":
                problem = addressAt(attributeOf(tag, "of"));
                break;
            case "Ref": {
                const id = attributeOf(tag, "id");
                problem = id === undefined ? "<Ref> needs id" : paramUse(id.trim(), ["entry"]);
                break;
            }
            case "If":
            case "ElseIf":
                problem = expressionAt(attributeOf(tag, "test"));
                break;
        }
        if (problem !== null) return problem;
    }
    return null;
}

/** 描述模板的校验（tags.md 输出 5），声明的单条校验调它；合格返回 null。 */
export function describeProblem(declaration: TagDeclaration): string | null {
    const params = paramsOf(declaration);
    const reads = new Set((declaration.reads ?? []).map((address) => {
        const parsed = parseAddress(address);
        return parsed.ok ? parsed.path : address;
    }));
    for (const [index, segment] of (declaration.describe ?? []).entries()) {
        if (segment.when !== undefined && params.get(`$${segment.when}`) === undefined) return `describe[${String(index)}]: when "${segment.when}" is not a declared attribute`;
        const problem = segmentProblem(segment.text, segment.when, params, reads);
        if (problem !== null) return `describe[${String(index)}]: ${problem}`;
    }
    return null;
}

/** 描述模式下一个标签的意思：参数留在引用里（`param`），渲染时再绑定。 */
function describeMeaning(tag: EntryTag, params: ReadonlySet<string>): TagMeaning {
    if (tag.kind === "malformed" || tag.kind === "close") return {kind: "other"};
    const address = (value: string | undefined): FieldReference | null => {
        if (value === undefined) return null;
        const parsed = parseAddress(value, {params});
        return parsed.ok ? {entry: null, path: parsed.path, ...(parsed.param === undefined ? {} : {param: parsed.param})} : null;
    };
    switch (tag.name) {
        case "V": {
            const of = address(attributeOf(tag, "of"));
            if (of !== null) return {kind: "value", of};
            const source = attributeOf(tag, "expr") ?? "";
            const parsed = parseExpression(source, {params});
            return parsed.ok ? {kind: "computed", expr: parsed.expression, source: source.trim()} : {kind: "other"};
        }
        case "Label": {
            const of = address(attributeOf(tag, "of"));
            return of === null ? {kind: "other"} : {kind: "label", of};
        }
        case "Ref":
            return {kind: "ref", id: (attributeOf(tag, "id") ?? "").trim()};
        case "If":
        case "ElseIf": {
            const parsed = parseExpression(attributeOf(tag, "test") ?? "", {params});
            return parsed.ok ? {kind: "test", test: parsed.expression} : {kind: "other"};
        }
        default:
            return BUILTIN_TAGS.has(tag.name) ? {kind: "other"} : {kind: "custom", name: tag.name};
    }
}

/**
 * 描述模板的一段：按描述模式解析好的分析，`when` 照声明。`prefix` 是照字写在这一段前面的文字，只有自动生成的模板用（标题、
 * 条目属性的显示名来自声明，不经解析，免得其中的 `<`、反斜杠要转义、又原样留在描述里）。
 */
export interface DescribeSegment {
    readonly when?: string;
    readonly prefix?: string;
    readonly analysis: BlockAnalysis | null;
}

function analyzeSegment(text: string, params: ReadonlySet<string>): BlockAnalysis {
    const parsed: ParsedEntryText = parseEntryText(text);
    return {source: text, parsed, error: null, problems: [], meanings: parsed.tags.map((tag) => describeMeaning(tag, params)), conditions: conditionsOf(parsed)};
}

const prepared = new WeakMap<RegisteredTag, readonly DescribeSegment[]>();

/**
 * 一个登记标签的描述模板，按描述模式解析好（按登记的对象记住：登记表换代时随旧对象回收）。没写 `describe` 时自动生成：标题、冒号，
 * 再按声明的先后写每个地址属性的显示名与值、每个条目属性的显示名与条目的名字（各自一段，作者没写的那个属性不出）。
 */
export function describeSegments(tag: RegisteredTag): readonly DescribeSegment[] {
    const cached = prepared.get(tag);
    if (cached !== undefined) return cached;
    const declaration = tag.declaration;
    const params = new Set(paramsOf(declaration).keys());
    const result: DescribeSegment[] =
        declaration.describe === undefined
            ? [
                  {prefix: `${declaration.title}：`, analysis: null},
                  ...Object.entries(declaration.attributes ?? {}).flatMap(([name, spec]): DescribeSegment[] => {
                      if (spec.kind === "address") return [{when: name, analysis: analyzeSegment(`<Label of="$${name}" /> <V of="$${name}" />`, params)}];
                      if (spec.kind === "entry") return [{when: name, prefix: `${spec.label} `, analysis: analyzeSegment(`<Ref id="$${name}" />`, params)}];
                      return [];
                  }),
              ]
            : declaration.describe.map((segment) => ({...(segment.when === undefined ? {} : {when: segment.when}), analysis: analyzeSegment(segment.text, params)}));
    prepared.set(tag, result);
    return result;
}

/** 描述最长这么多个字符，超出的截断加省略号（tags.md 输出 5）。 */
export const MAX_DESCRIPTION_LENGTH = 300;

/**
 * 各段的纯文字直接连成一行（段之间的标点与空格由模板自己写：中文的描述段与段之间多半不要空格）；自动生成的是标题后面接各属性、用逗号
 * 隔开（作者没写的属性那段已经去掉）。去掉换行，过长截断。
 */
export function joinDescription(parts: readonly string[], automatic: boolean): string {
    const [first = "", ...rest] = parts;
    const joined = (automatic ? first + rest.join("，") : parts.join("")).replace(/\s*[\r\n]\s*/gu, " ").trim();
    // 按字符（码点）数、按字符截：按 UTF-16 码元截会把一个表情切成半个代理对。
    const characters = Array.from(joined);
    return characters.length > MAX_DESCRIPTION_LENGTH ? `${characters.slice(0, MAX_DESCRIPTION_LENGTH - 1).join("")}…` : joined;
}
