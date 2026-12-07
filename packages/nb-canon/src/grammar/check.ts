/**
 * 写入时的检查（docs/specs/canon/rendering.md 输出 1、19）：白名单里的 Markdown、内置标签的名字与属性、式子与地址。只看原文本身；
 * “没登记的标签在这个条目的主文字里已经有了”这条例外要看条目，由调用方用问题里的标签序号判断（`unknown-tag` 带 `excusable`）。
 */

import {cellCount, isBreakOnlyHtml} from "@notnotype/nb-markdown-core/marked";
import type {Token} from "marked";

import {BUILTIN_TAGS, builtinRule, ownEntry} from "./builtin-tags";
import {hasField, parseAddress, parseExpression} from "./expression";
import {childLists, entryAtomSpans, type EntryTag, type GrammarProblem, type ParsedEntryText} from "./parse";
import {integerValue, type RegisteredTag, type TagRegistry} from "./registry";

export {BUILTIN_TAGS} from "./builtin-tags";

export interface CheckOptions {
    /** 世界的登记表（docs/specs/canon/tags.md 输出 4）：登记的标签按声明查，写坏的报 `tag-malformed`。不给时只认内置标签。 */
    readonly tags?: TagRegistry | null;
}

/**
 * 一处问题。`excusable` 的是没登记的标签与对不上声明的登记标签：条目当前的主文字里已有规范写法相同的这个标签时放行（输出 19）。
 * `tagName` 是出问题的标签名（`tag` 是它的序号，基线放行靠序号取标签）：工具层按名字附用法（agent-tools.md 输出 12）。
 */
export interface CheckProblem extends GrammarProblem {
    readonly excusable?: true;
    readonly tagName?: string;
    /** 登记的标签对不上声明时的原因与涉及的属性（问题码都是 `unknown-tag`）：浏览器按它写给作者的原因，不拆英文句子。 */
    readonly registered?: RegisteredMismatch;
}

/** 登记的标签哪里对不上声明（rendering.md 输出 7、19）。 */
export interface RegisteredMismatch {
    readonly reason: "has-content" | "not-self-closing" | "duplicate-attribute" | "unknown-attribute" | "bad-value" | "missing-attribute";
    readonly attribute?: string;
}

/** 放行的词法单元（核心语法读写的全部写法加条目标签）；以后加进语言、不在名单里的单元拒收。 */
const ALLOWED_TOKENS: ReadonlySet<string> = new Set([
    "paragraph", "heading", "list", "list_item", "checkbox", "blockquote", "code", "codespan", "hr", "table", "strong", "em", "del",
    "link", "image", "def", "escape", "text", "space", "br", "htmlMark", "htmlBreak", "entryTag", "entryIf",
]);

/** 原样的 HTML 的几种单元（marked 的 `html`，核心语法的块级与行内原样块）：诊断写给作者，不写单元名。 */
const RAW_HTML: ReadonlySet<string> = new Set(["html", "rawHtmlBlock", "rawHtmlInline"]);

/**
 * 单元树最多这么多层（rendering.md 输出 1）：一层引用、一层强调各算一层，一级列表算两层（列表与列表项），段落与里面的文字也各占一层，
 * 所以约是 98 层引用或 49 级列表。写入拒收，渲染照出错的块给：分词与阅读视图都按层递归，
 * 栈的深度随运行时变（Bun 上几千层引用照常分词，浏览器的 V8 在两三千层时渲染就栈溢出），界线不能交给栈；正常的文字不到十层。
 */
export const MAX_NESTING_DEPTH = 100;

/** 单元树的层数，数过 `MAX_NESTING_DEPTH` 就停。用栈不递归：要量的正是递归会栈溢出的那种树。 */
export function nestingDepth(tokens: readonly Token[]): number {
    let deepest = 0;
    const pending: Array<readonly [readonly Token[], number]> = [[tokens, 1]];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
        const [list, depth] = next;
        if (list.length === 0) continue;
        deepest = Math.max(deepest, depth);
        if (deepest > MAX_NESTING_DEPTH) return deepest;
        for (const token of list) for (const child of childLists(token)) pending.push([child, depth + 1]);
    }
    return deepest;
}

/** 表格有一行的单元格比表头多：GFM 丢掉多出的，编辑器把整张表读成原样块（不让多出的字丢掉），条目里的标签两边就读得不一样。 */
function tableOverflows(token: Token): boolean {
    if (token.type !== "table") return false;
    const header = (token as unknown as {header: unknown[]}).header.length;
    return token.raw.split("\n").slice(2).some((line) => cellCount(line, entryAtomSpans(line)) > header);
}

/**
 * 白名单以外的单元与它们在原文里的起点：顶层按 `raw` 依次累加（拼起来等于原文），里层在外层的范围里找自己的 `raw`，找不到就用
 * 它第一行的位置，再找不到用外层的起点（尽力而为），都不越过外层去后文里找。
 */
function unsupportedTokens(parsed: ParsedEntryText): Array<{token: Token; offset: number; reason: string}> {
    const found: Array<{token: Token; offset: number; reason: string}> = [];
    const visit = (tokens: readonly Token[], from: number, to: number, top: boolean): void => {
        let cursor = from;
        for (const token of tokens) {
            const at = top ? cursor : parsed.source.indexOf(token.raw, cursor);
            const inside = at >= 0 && at + token.raw.length <= to;
            // 整段找不到（引用、列表去了各行的前缀）时，用它的第一行在外层的范围里找起点。
            const firstLine = token.raw.split("\n")[0] ?? "";
            const lineAt = inside || firstLine === "" ? -1 : parsed.source.indexOf(firstLine, cursor);
            const offset = inside ? at : lineAt >= 0 && lineAt + firstLine.length <= to ? lineAt : cursor;
            if (!ALLOWED_TOKENS.has(token.type) && !(token.type === "html" && isBreakOnlyHtml(token.raw))) found.push({token, offset, reason: `${RAW_HTML.has(token.type) ? "raw HTML or an HTML comment" : token.type} is not supported in entry text`});
            else if (tableOverflows(token)) found.push({token, offset, reason: "a table row has more cells than the header; Markdown drops the extra cells"});
            const end = inside ? at + token.raw.length : to;
            for (const child of childLists(token)) visit(child, offset, end, false);
            if (inside) cursor = end;
        }
    };
    visit(parsed.tokens, 0, parsed.source.length, true);
    return found;
}

/**
 * 一个登记的标签按声明查（rendering.md 输出 19）：只能自闭合；属性只能是声明的、不重复；必填的要写；值合属性的类型。字段在不在
 * 不在这里查（同 `V`）。属性的问题都可以按基线放行：插件升级以后，条目里已有的旧写法不挡作者改别处（tags.md、t06 决定 3）。
 */
function registeredProblems(tag: EntryTag, registered: RegisteredTag): CheckProblem[] {
    const at = (registered: RegisteredMismatch, message: string, offset = tag.start): CheckProblem => ({code: "unknown-tag", offset, message, tag: tag.index, tagName: tag.name, registered});
    if (tag.kind === "paired") return [at({reason: "has-content"}, `<${tag.name}> takes no content; the description between the tags is added by the program when read`)];
    if (tag.kind !== "self") return [at({reason: "not-self-closing"}, `<${tag.name}> must be self-closing: <${tag.name} … />`)];
    const declared = registered.declaration.attributes ?? {};
    const allowed = Object.keys(declared);
    const listed = allowed.length === 0 ? "it takes no attributes" : `it takes ${allowed.join(", ")}`;
    const problems: CheckProblem[] = [];
    const excusable = (problem: CheckProblem): void => void problems.push({...problem, excusable: true});
    const seen = new Set<string>();
    for (const attribute of tag.attributes) {
        const spec = ownEntry(declared, attribute.name);
        if (seen.has(attribute.name)) excusable(at({reason: "duplicate-attribute", attribute: attribute.name}, `attribute ${attribute.name} is written twice`));
        seen.add(attribute.name);
        if (spec === undefined) {
            excusable(at({reason: "unknown-attribute", attribute: attribute.name}, `<${tag.name}> has no attribute ${attribute.name}; ${listed}`));
            continue;
        }
        const value = attribute.value;
        const valueAt = (message: string): void => excusable(at({reason: "bad-value", attribute: attribute.name}, `attribute ${attribute.name}: ${message}`, attribute.valueStart));
        switch (spec.kind) {
            case "address": {
                const parsed = parseAddress(value);
                if (!parsed.ok) valueAt(parsed.error.message);
                // 引另一块原文的只有 `V`（纯文字那一处留空、调用方扣块）；登记的标签用不着，描述也就不会写出别处的源文（tags.md 输出 3）。
                else if (parsed.path.startsWith("text[")) valueAt("cannot point at a block of the entry's text");
                break;
            }
            case "entry":
                if (value.trim() === "") valueAt("must not be empty");
                break;
            case "integer": {
                const number = integerValue(value);
                if (number === null) valueAt("must be a whole number such as 3");
                else if ((spec.min !== undefined && number < spec.min) || (spec.max !== undefined && number > spec.max)) valueAt(`must be from ${String(spec.min ?? "…")} to ${String(spec.max ?? "…")}`);
                break;
            }
            case "enum":
                if (!spec.options.includes(value)) valueAt(`must be one of ${spec.options.join(", ")}`);
                break;
            case "text":
                if (spec.maxLength !== undefined && value.length > spec.maxLength) valueAt(`must be at most ${String(spec.maxLength)} characters`);
                break;
        }
    }
    for (const [name, spec] of Object.entries(declared)) {
        if (spec.required === true && !seen.has(name)) excusable(at({reason: "missing-attribute", attribute: name}, `<${tag.name}> needs ${name}`));
    }
    return problems;
}

/** 一个活的标签的问题（名字、种类、属性、式子）。 */
function tagProblems(tag: EntryTag, tags: TagRegistry | null): CheckProblem[] {
    const at = (code: CheckProblem["code"], message: string, offset = tag.start): CheckProblem => ({code, offset, message, tag: tag.index, tagName: tag.name});
    const rule = builtinRule(tag.name);
    if (rule === undefined) {
        const registered = tags?.byName.get(tag.name);
        if (registered !== undefined) return registeredProblems(tag, registered);
        return [{...at("unknown-tag", `<${tag.name}> is not a known tag; it needs its plugin`), excusable: true}];
    }
    const conditional = tag.name === "If";
    if (conditional ? tag.kind !== "open" && tag.kind !== "close" : tag.kind !== "self") {
        if (tag.kind === "paired") return [at("unknown-tag", `<${tag.name}> takes no content; values are added by the program and removed when written`)];
        return [at("unknown-tag", conditional ? "<If> wraps its branches: <If test=\"…\">…</If>" : `<${tag.name}> must be self-closing: <${tag.name} … />`)];
    }
    if (tag.kind === "close") return [];
    const problems: CheckProblem[] = [];
    const seen = new Set<string>();
    for (const attribute of tag.attributes) {
        if (seen.has(attribute.name)) problems.push(at("unknown-tag", `attribute ${attribute.name} is written twice`));
        seen.add(attribute.name);
        if (rule.decorations.has(attribute.name)) problems.push(at("unknown-tag", `attribute ${attribute.name} is added by the program when read; leave it out`));
        else if (ownEntry(rule.attributes, attribute.name) === undefined) problems.push(at("unknown-tag", `attribute ${attribute.name} is not allowed on <${tag.name}>`));
    }
    if (problems.length > 0) return problems;
    const value = (name: string) => tag.attributes.find((attribute) => attribute.name === name);
    const expressionAt = (name: string, needsField: boolean): void => {
        const attribute = value(name);
        if (attribute === undefined) return;
        const parsed = parseExpression(attribute.value);
        if (!parsed.ok) problems.push(at("forbidden-syntax", parsed.error.message, attribute.valueStart + parsed.error.offset));
        else if (needsField && !hasField(parsed.expression)) problems.push(at("no-field-expression", "expr references no field; write plain numbers and words as text", attribute.valueStart));
    };
    const addressAt = (name: string): void => {
        const attribute = value(name);
        if (attribute === undefined) return;
        const parsed = parseAddress(attribute.value);
        if (!parsed.ok) problems.push(at("forbidden-syntax", parsed.error.message, attribute.valueStart + parsed.error.offset));
    };
    const nonEmpty = (name: string): void => {
        const attribute = value(name);
        if (attribute !== undefined && attribute.value.trim() === "") problems.push(at("unknown-tag", `${name} must not be empty`, attribute.valueStart));
    };
    switch (tag.name) {
        case "V":
            if ((value("of") === undefined) === (value("expr") === undefined)) problems.push(at("unknown-tag", "<V> takes either of=\"address\" or expr=\"…\""));
            else if (value("entry") !== undefined && value("of") === undefined) problems.push(at("unknown-tag", "entry goes with of: <V entry=\"…\" of=\"…\" />"));
            nonEmpty("entry");
            addressAt("of");
            expressionAt("expr", true);
            break;
        case "If":
        case "ElseIf":
            if (value("test") === undefined) problems.push(at("unknown-tag", `<${tag.name}> needs test="…"`));
            expressionAt("test", false);
            break;
        case "Ref":
            if (value("id") === undefined) problems.push(at("unknown-tag", "<Ref> needs id=\"entry id\""));
            nonEmpty("id");
            break;
        case "Image":
            if ((value("src") === undefined) === (value("of") === undefined)) problems.push(at("unknown-tag", "<Image> takes either src=\"path\" or of=\"address\""));
            addressAt("of");
            break;
        default:
            break;
    }
    return problems;
}

/** 检查一块（已规范化）：全部问题按偏移排；调用方取第一个（去掉能免的 `unknown-tag` 之后）。 */
export function checkEntryText(parsed: ParsedEntryText, options: CheckOptions = {}): CheckProblem[] {
    const tags = options.tags ?? null;
    // 太深的只报这一条：后面的检查也按层递归。
    if (nestingDepth(parsed.tokens as Token[]) > MAX_NESTING_DEPTH) return [{code: "unsupported-markdown", offset: 0, message: `nested more than ${String(MAX_NESTING_DEPTH)} levels deep; flatten the quotes, lists or emphasis`}];
    const problems: CheckProblem[] = [...parsed.problems];
    if (parsed.tokens.length > 0 || parsed.problems.length === 0) {
        for (const {offset, reason} of unsupportedTokens(parsed)) problems.push({code: "unsupported-markdown", offset, message: reason});
    }
    for (const tag of parsed.tags) {
        if (tag.place === "live") problems.push(...tagProblems(tag, tags));
        else if (tag.place === "prose" && (BUILTIN_TAGS.has(tag.name) || tags?.byName.has(tag.name) === true) && (tag.attributeLike || tag.closing)) {
            problems.push({code: "tag-malformed", offset: tag.start, message: `<${tag.closing ? "/" : ""}${tag.name} is not a complete tag; finish it, or write \\< to keep it as text`, tag: tag.index, tagName: tag.name});
        }
    }
    return problems.sort((left, right) => left.offset - right.offset);
}
