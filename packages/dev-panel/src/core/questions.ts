import type {DefaultTreeAdapterMap} from "parse5";
import {stripComponentRefSyntax} from "./component-ref.js";
import {findCustomViewerImages, findCustomViewerScriptHit, type CustomViewerImage, type CustomViewerScriptHit} from "./page-viewers.js";
import {cssReferences, scriptImports, srcsetUrls, type TextReference} from "./references.js";
import {problemText} from "./problem-text.js";
import {controlCharProblem, type TextProblem} from "./text-rules.js";

/**
 * 提问：题的定义、页面里的提问标记（`data-nbdev-*`）与答复取值的校验。格式见 docs/file-formats.md 的“提问标记”。
 * parse5 只在 `parseQuestionMarkup` 里按需导入：`status` 等读取路径不解析页面，不该为它多付加载时间。
 * 页面解析顺带在单次迭代遍历里收齐发布结构检查所需的轻量摘要（`PageLintData`），避免发布时二次解析 HTML；
 * 所有 DOM 遍历使用显式栈，超深嵌套页面不会爆栈。
 */

export const QUESTION_TYPES = ["single", "multi", "text", "confirm"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type QuestionOption = {value: string; label: string};
export type QuestionDefinition = {id: string; type: QuestionType; label: string; options: QuestionOption[]; required: boolean; recommend: string[]};

/**
 * 之前几版的题：来自页面、已经答过、后来的页面里没有了。发新版时这种题留在题表里（`page` 记成 `null`，见 docs/file-formats.md
 * 的“新版本的题表”），只为答案还查得到；它不属于这一版，不再收答复，界面只读显示。`ask` 登记的题本来就不在页面里，不算。
 */
export function isEarlierPageQuestion(question: {origin: "markup" | "ask"; page: string | null}): boolean {
    return question.origin === "markup" && question.page === null;
}

/** 题号与选项值的写法；题意变了就换题号。 */
export const QUESTION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/u;
/**
 * 单选与多选题内置的「其他」选项值（t26）：下划线开头不会与合法 `QUESTION_ID_PATTERN` 冲突。
 * 页面作者已显式定义 `value="other"` 时沿用它，不重复提供两个「其他」；自由文本随该题的 `comments[id]` 落盘。
 */
export const BUILTIN_OTHER_VALUE = "__other__";
export const BUILTIN_OTHER_LABEL = "其他";
export const MAX_LABEL_LENGTH = 200;
export const MAX_OPTION_LABEL_LENGTH = 80;
export const MAX_TEXT_ANSWER_LENGTH = 10_000;
/** 审查报告的每条意见：改、不改、要讨论。 */
export const REVIEW_OPTIONS: readonly QuestionOption[] = [
    {value: "fix", label: "改"},
    {value: "skip", label: "不改"},
    {value: "discuss", label: "要讨论"},
];

/** 选项列表里是否已经显式定义了 `value="other"`。 */
export function hasExplicitOtherOption(options: readonly QuestionOption[]): boolean {
    return options.some((option) => option.value === "other");
}

/** 选择题的「其他」选项值：已显式定义 `other` 用 `"other"`，否则用内置 `BUILTIN_OTHER_VALUE`；非选择题为 null。 */
export function otherOptionValue(question: Pick<QuestionDefinition, "type" | "options">): string | null {
    if (question.type !== "single" && question.type !== "multi") return null;
    return hasExplicitOtherOption(question.options) ? "other" : BUILTIN_OTHER_VALUE;
}

/** 展示给开发者的选项：单选与多选默认在末尾附带内置「其他」（已显式定义 `value="other"` 时不重复）。 */
export function choiceOptionsWithOther(question: Pick<QuestionDefinition, "type" | "options">): QuestionOption[] {
    if (question.type !== "single" && question.type !== "multi") return [...question.options];
    if (hasExplicitOtherOption(question.options)) return [...question.options];
    return [...question.options, {value: BUILTIN_OTHER_VALUE, label: BUILTIN_OTHER_LABEL}];
}

/** 取值里是否选中了「其他」（内置 `__other__` 或显式 `other`）。 */
export function includesOtherValue(question: Pick<QuestionDefinition, "type" | "options">, value: unknown): boolean {
    const other = otherOptionValue(question);
    if (other === null) return false;
    if (question.type === "single") return value === other || value === BUILTIN_OTHER_VALUE;
    if (question.type === "multi") return Array.isArray(value) && value.some((entry) => entry === other || entry === BUILTIN_OTHER_VALUE);
    return false;
}

/** 提问标记的属性名。前缀不用 `data-nb-`：nb-ui 已经用了十几种，从 Lab 存下来的静态稿会撞名。 */
export const MARKUP = {
    question: "data-nbdev-question",
    type: "data-nbdev-type",
    label: "data-nbdev-label",
    option: "data-nbdev-option",
    options: "data-nbdev-options",
    required: "data-nbdev-required",
    recommend: "data-nbdev-recommend",
    skip: "data-nbdev-skip",
} as const;

/** 题的定义不合规之处；说明由调用方经 `problemText` 取。 */
export type DefinitionProblem =
    | {code: "invalid_question_id"; params: {id: string}}
    | {code: "invalid_question_type"; params: {type: string; allowed: readonly string[]}}
    | {code: "label_missing"}
    | {code: "label_too_long"; params: {max: number}}
    | {code: "options_missing" | "options_not_allowed"; params: {type: string}}
    | {code: "invalid_option_value" | "duplicate_option" | "option_label_missing" | "invalid_recommend"; params: {value: string}}
    | {code: "duplicate_option_label"; params: {label: string}}
    | {code: "option_label_too_long"; params: {value: string; max: number}};

/** 答复取值不合规的原因；说明由调用方经 `problemText` 取。 */
export type AnswerProblem =
    | {code: "not_an_option"; params: {allowed: readonly string[]}}
    | {code: "nothing_selected" | "duplicate_selection" | "text_missing" | "not_boolean"}
    | {code: "text_too_long"; params: {max: number}}
    | TextProblem;

function isQuestionType(value: unknown): value is QuestionType {
    return typeof value === "string" && (QUESTION_TYPES as readonly string[]).includes(value);
}

/** 校验一道题的定义（页面标记与 `nbdev ask` 共用）；返回全部问题，空数组表示合规。 */
export function validateQuestionDefinition(definition: {id: string; type: string; label: string; options: readonly QuestionOption[]; recommend: readonly string[]}): DefinitionProblem[] {
    const problems: DefinitionProblem[] = [];
    if (!QUESTION_ID_PATTERN.test(definition.id)) problems.push({code: "invalid_question_id", params: {id: definition.id}});
    if (!isQuestionType(definition.type)) problems.push({code: "invalid_question_type", params: {type: definition.type, allowed: QUESTION_TYPES}});
    if (definition.label === "") problems.push({code: "label_missing"});
    else if (definition.label.length > MAX_LABEL_LENGTH) problems.push({code: "label_too_long", params: {max: MAX_LABEL_LENGTH}});
    const choice = definition.type === "single" || definition.type === "multi";
    if (choice && definition.options.length < 2) problems.push({code: "options_missing", params: {type: definition.type}});
    if (!choice && definition.options.length > 0) problems.push({code: "options_not_allowed", params: {type: definition.type}});
    const seen = new Set<string>();
    const labels = new Set<string>();
    for (const option of definition.options) {
        if (!QUESTION_ID_PATTERN.test(option.value)) problems.push({code: "invalid_option_value", params: {value: option.value}});
        if (seen.has(option.value)) problems.push({code: "duplicate_option", params: {value: option.value}});
        // 同名的选项在面板上分不清；选项名取自选项里的文字时，常常两个都取到“打开”这样的按钮字。
        else if (option.label !== "" && labels.has(option.label)) problems.push({code: "duplicate_option_label", params: {label: option.label}});
        seen.add(option.value);
        labels.add(option.label);
        if (option.label === "") problems.push({code: "option_label_missing", params: {value: option.value}});
        else if (option.label.length > MAX_OPTION_LABEL_LENGTH) problems.push({code: "option_label_too_long", params: {value: option.value, max: MAX_OPTION_LABEL_LENGTH}});
    }
    for (const value of definition.recommend) {
        if (!choice || !seen.has(value)) problems.push({code: "invalid_recommend", params: {value}});
    }
    return problems;
}

/** 校验一个答复取值；合法返回 null，否则返回原因。单选与多选始终允许内置 `BUILTIN_OTHER_VALUE`，`confirm` 的取值是布尔值。 */
export function validateAnswerValue(question: Pick<QuestionDefinition, "type" | "options">, value: unknown): AnswerProblem | null {
    const allowed = new Set(question.options.map((option) => option.value));
    const notAnOption = {code: "not_an_option", params: {allowed: [...allowed, BUILTIN_OTHER_VALUE]}} as const;
    const choiceOk = (entry: unknown): entry is string => typeof entry === "string" && (allowed.has(entry) || entry === BUILTIN_OTHER_VALUE);
    switch (question.type) {
    case "single":
        return choiceOk(value) ? null : notAnOption;
    case "multi":
        if (!Array.isArray(value) || value.length === 0) return {code: "nothing_selected"};
        if (new Set(value).size !== value.length) return {code: "duplicate_selection"};
        return value.every(choiceOk) ? null : notAnOption;
    case "text":
        if (typeof value !== "string" || value.trim() === "") return {code: "text_missing"};
        if (value.length > MAX_TEXT_ANSWER_LENGTH) return {code: "text_too_long", params: {max: MAX_TEXT_ANSWER_LENGTH}};
        return controlCharProblem(value, true);
    case "confirm":
        return typeof value === "boolean" ? null : {code: "not_boolean"};
    }
}

/** 解析 `data-nbdev-options` 的一行写法：`@review`，或 `值:名称|值:名称`（没有名称时名称就是值）。 */
export function parseOptionsShorthand(text: string): QuestionOption[] {
    if (text.trim() === "@review") return REVIEW_OPTIONS.map((option) => ({...option}));
    return text.split("|").map((part) => part.trim()).filter((part) => part !== "").map((part) => {
        const separator = part.indexOf(":");
        return separator < 0 ? {value: part, label: part} : {value: part.slice(0, separator).trim(), label: part.slice(separator + 1).trim()};
    });
}

export type PageLintVisualRef = {kind: "img" | "embed" | "iframe" | "marks" | "lab"; target: string; crop: string | null};
export type PageLintMark = {seq: number; line: number | null; target: string; imgSrc: string | null; archived: boolean};
export type PageLintQuestion = {
    id: string;
    type: string;
    line: number | null;
    endSeq: number;
    textOnly: boolean;
    inCustomUi: boolean;
    ownVisual: boolean;
    /** 题内有图、相邻兄弟有图，或紧跟在同一原型/图组下面的短题串内。 */
    nearVisual: boolean;
    /** 同容器内这道题之前（未隔着另一道题）存在被文字块隔开的画面块。 */
    separatedPrecedingVisual: boolean;
    /** 题内 DOM 已有 `__other__` 或“按我说的来”。 */
    hasDomOther: boolean;
    /** 题内 DOM 有 `<textarea>` 或文本类 `<input>`。 */
    hasTextInput: boolean;
    /** 题内是否有静态 `[data-nbdev-option]` 元素。 */
    hasStaticOptions: boolean;
    /** 题内或相邻视觉兄弟的视觉引用（供旧题号比对）。 */
    visualRefs: PageLintVisualRef[];
};
export type PageLintData = {
    hasDialog: boolean;
    hasNoZoom: boolean;
    hasVisual: boolean;
    hasDetachedVisual: boolean;
    inlineViewerHit: CustomViewerScriptHit | null;
    inlineScriptHasOther: boolean;
    linkedScripts: string[];
    /** 页面里全部 `data-nbdev-embed` 与 `iframe[src]` 目标（含 `<template>` 内），供动态挂子页板的旧题号比对回退。 */
    pageEmbeds: string[];
    marks: PageLintMark[];
    questions: PageLintQuestion[];
};

export type MarkupQuestion = QuestionDefinition & {page: string; line: number | null};
export type MarkupProblem = {page: string; line: number | null; column: number | null; questionId: string | null; code: string; message: string};
export type MarkupReference = {page: string; line: number | null; target: string};
export type ParsedMarkup = {
    questions: MarkupQuestion[];
    /**
     * 页面引用的地址（原样，未归一化）：元素的 `src`、`href`、`poster`、`srcset`（脚本、样式、模板元素自己的也算，
     * `<template>` 的内容与 `<noscript>` 里的元素也算），内联 `<style>` 与 `style` 属性里的 `url(...)`、`@import`，
     * 内联 `<script type="module">` 里字面量的 import。
     */
    references: MarkupReference[];
    /** 页面引用的 Agent 标注文件（`data-nbdev-marks`），发布时逐个校验并自动纳入文件集（t27）。 */
    marksReferences: MarkupReference[];
    problems: MarkupProblem[];
    /** 内联 `<script>`、`<template>`、`<noscript>` 里写了提问标记（属性写法）：渲染出来的题解析不到。 */
    scriptMarkers: boolean;
    /** 页面用自己的看图层放大的图（`page-viewers.ts`），发布时提示。 */
    customViewerImages: CustomViewerImage[];
    /** 页面的 `<title>`。 */
    title: string | null;
    /** 单次遍历收齐的页面结构摘要，供发布结构检查直接复用，不再二次解析页面。 */
    lint: PageLintData;
};

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type TextNode = DefaultTreeAdapterMap["textNode"];

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const NON_TEXT = new Set(["script", "style", "template", "noscript"]);
const VISUAL_TAGS = new Set(["img", "figure", "iframe", "video", "canvas"]);
/** 取文字时两边补空格的元素（块级与 `br`）；行内元素直接拼接，`用<code>nbdev</code>发布` 不能变成“用 nbdev 发布”。 */
const SPACED = new Set([
    "address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "dialog", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form",
    "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);
/**
 * 脚本、模板与 `noscript` 里的提问标记只认属性写法（`data-nbdev-question=`）：脚本里按属性查询（`[data-nbdev-question]`）做页面增强是正常用法，
 * 不该报“渲染出来的题解析不到”。
 */
const MARKER_ATTRIBUTE = /data-nbdev-question\s*=/u;

/** 脚本文字（内联脚本或产物目录里的 `.js`、`.mjs`）里是否写了提问标记。 */
export function scriptWritesQuestionMarkup(text: string): boolean {
    return MARKER_ATTRIBUTE.test(text);
}
const REFERENCE_ATTRIBUTES = ["src", "href", "poster", "srcset", "data-nbdev-embed", "data-nbdev-marks", "data-poster"];

const SHORT_QUESTION_MAX_CHARS = 400;
const SHORT_QUESTION_MAX_LINES = 35;
const SHORT_QUESTION_MAX_RUN = 4;

function isElement(node: Node): node is Element {
    return "tagName" in node;
}

function attribute(element: Element, name: string): string | null {
    return element.attrs.find((entry) => entry.name === name)?.value ?? null;
}

function hasAttribute(element: Element, name: string): boolean {
    return element.attrs.some((entry) => entry.name === name);
}

function isVisualElement(element: Element): boolean {
    return VISUAL_TAGS.has(element.tagName) || hasAttribute(element, "data-nbdev-embed") || hasAttribute(element, "data-nbdev-lab");
}

function isArchiveElement(element: Element): boolean {
    return element.tagName === "details" || hasAttribute(element, "data-nbdev-archive");
}

function collapse(text: string): string {
    return stripComponentRefSyntax(text).replace(/\s+/gu, " ").trim();
}

function lineSpanOf(element: Element): number {
    const loc = element.sourceCodeLocation;
    if (!loc) return 1;
    return Math.max(1, loc.endLine - loc.startLine + 1);
}

/** 元素的文字；跳过带 `data-nbdev-skip` 的元素与脚本、样式。使用显式栈，深嵌套不爆栈。 */
function textOf(root: Node): string {
    const parts: string[] = [];
    const stack: Array<{node: Node; exit: boolean}> = [{node: root, exit: false}];
    while (stack.length > 0) {
        const {node, exit} = stack.pop()!;
        if (exit) {
            parts.push(" ");
            continue;
        }
        if (node.nodeName === "#text") {
            parts.push((node as TextNode).value);
            continue;
        }
        if (!isElement(node)) continue;
        if (hasAttribute(node, MARKUP.skip) || NON_TEXT.has(node.tagName)) continue;
        if (SPACED.has(node.tagName)) {
            parts.push(" ");
            stack.push({node, exit: true});
        }
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push({node: node.childNodes[i]!, exit: false});
    }
    return parts.join("");
}

/** 范围内第一个标题；`skipOptions` 时不进入选项元素（题目不能取到选项里的标题）。 */
function firstHeading(root: Element, skipOptions: boolean): Element | null {
    const stack: Node[] = [];
    for (let i = root.childNodes.length - 1; i >= 0; i -= 1) stack.push(root.childNodes[i]!);
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (!isElement(node) || hasAttribute(node, MARKUP.skip) || NON_TEXT.has(node.tagName)) continue;
        if (skipOptions && hasAttribute(node, MARKUP.option)) continue;
        if (HEADINGS.has(node.tagName)) return node;
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push(node.childNodes[i]!);
    }
    return null;
}

function containsMarker(root: Node): boolean {
    const stack: Node[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (node.nodeName === "#text") {
            if (scriptWritesQuestionMarkup((node as TextNode).value)) return true;
            continue;
        }
        if (!isElement(node) || node.tagName === "style") continue;
        if (hasAttribute(node, MARKUP.question)) return true;
        const children = node.tagName === "template" ? (node as DefaultTreeAdapterMap["template"]).content.childNodes : node.childNodes;
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]!);
    }
    return false;
}

function collectVisualRefsIterative(root: Element): PageLintVisualRef[] {
    const refs: PageLintVisualRef[] = [];
    const stack: Node[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (!isElement(node) || NON_TEXT.has(node.tagName) || isArchiveElement(node)) continue;
        recordVisualRefsOnElement(node, refs);
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push(node.childNodes[i]!);
    }
    return refs;
}

function recordVisualRefsOnElement(element: Element, out: PageLintVisualRef[]): void {
    if (element.tagName === "img") {
        const src = attribute(element, "src")?.trim();
        if (src) out.push({kind: "img", target: src, crop: attribute(element, "data-nbdev-crop")?.trim() || null});
    }
    const embed = attribute(element, "data-nbdev-embed")?.trim();
    if (embed) out.push({kind: "embed", target: embed, crop: null});
    if (element.tagName === "iframe") {
        const src = attribute(element, "src")?.trim();
        if (src) out.push({kind: "iframe", target: src, crop: null});
    }
    const marks = attribute(element, "data-nbdev-marks")?.trim();
    if (marks) out.push({kind: "marks", target: marks, crop: null});
    const lab = attribute(element, "data-nbdev-lab")?.trim();
    if (lab) {
        const checkout = attribute(element, "data-checkout")?.trim() || "default";
        const scene = attribute(element, "data-scene")?.trim() || "default";
        out.push({kind: "lab", target: `${checkout}:${lab}:${scene}`, crop: null});
    }
}

type QuestionScope = {
    element: Element;
    id: string;
    options: Array<{element: Element; value: string}>;
    inCustomUi: boolean;
    textOnly: boolean;
    hasDomOther: boolean;
    hasTextInput: boolean;
    visualRefs: PageLintVisualRef[];
};

type ElementSummary = {hasVisual: boolean; questionCount: number; textChars: number};

type WalkFrame = {
    el: Element;
    isCustom: boolean;
    isArchive: boolean;
    isTextOnly: boolean;
    isSkip: boolean;
    hasVisual: boolean;
    questionCount: number;
    textChars: number;
    firstImgSrc: string | null;
    markEntry: PageLintMark | null;
    ownedQuestion: QuestionScope | null;
};

/**
 * 解析一个页面里的提问标记，并在单次迭代遍历里收齐发布结构检查摘要。不合规之处全部收进 `problems`（带页面与行列），
 * 调用方决定是否整体拒绝。parse5 按规范补全 HTML：题的范围元素被隐式闭合时它不报错，只是 `endTag` 缺失，所以这里据此报 `question_not_closed`。
 */
export async function parseQuestionMarkup(html: string, page: string): Promise<ParsedMarkup> {
    const {parse, parseFragment} = await import("parse5");
    const document = parse(html, {sourceCodeLocationInfo: true});
    const lint: PageLintData = {
        hasDialog: false,
        hasNoZoom: false,
        hasVisual: false,
        hasDetachedVisual: false,
        inlineViewerHit: null,
        inlineScriptHasOther: false,
        linkedScripts: [],
        pageEmbeds: [],
        marks: [],
        questions: [],
    };
    const result: ParsedMarkup = {
        questions: [],
        references: [],
        marksReferences: [],
        problems: [],
        scriptMarkers: false,
        title: null,
        customViewerImages: findCustomViewerImages(document),
        lint,
    };
    const problem = (element: Element | null, questionId: string | null, code: string, message: string) => {
        result.problems.push({page, line: element?.sourceCodeLocation?.startLine ?? null, column: element?.sourceCodeLocation?.startCol ?? null, questionId, code, message});
    };
    const seenIds = new Set<string>();
    const pageEmbedsSet = new Set<string>();
    const recordEmbed = (target: string | null) => {
        const trimmed = target?.trim() ?? "";
        if (trimmed !== "") pageEmbedsSet.add(trimmed);
    };
    const reference = (target: string, line: number | null) => {
        if (target !== "") result.references.push({page, line, target});
    };
    /** `lineShift` 加在 parse5 给的行号上：`<noscript>` 的正文另行解析，那里的行号从正文开头算起。为 null 时不知道行号。 */
    const lineOf = (node: Node, lineShift: number | null) => {
        const line = node.sourceCodeLocation?.startLine;
        return line === undefined || lineShift === null ? null : line + lineShift;
    };
    const collectAttributes = (element: Element, lineShift: number | null) => {
        const line = lineOf(element, lineShift);
        for (const name of REFERENCE_ATTRIBUTES) {
            const value = attribute(element, name);
            if (value === null) continue;
            for (const target of name === "srcset" ? srcsetUrls(value) : [value.trim()]) {
                reference(target, line);
                if (name === "data-nbdev-marks" && target !== "") {
                    result.marksReferences.push({page, line, target});
                }
            }
        }
        recordEmbed(attribute(element, "data-nbdev-embed"));
        if (element.tagName === "iframe") recordEmbed(attribute(element, "src"));
        const style = attribute(element, "style");
        if (style !== null) for (const {target} of cssReferences(style)) reference(target, line);
    };
    /** 内联样式、内联模块脚本的正文；行号从正文的第一行算起。 */
    const collectInline = (element: Element, extract: (text: string) => TextReference[], lineShift: number | null) => {
        const texts = element.childNodes.filter((child): child is TextNode => child.nodeName === "#text");
        const firstLine = texts[0] ? lineOf(texts[0], lineShift) : lineOf(element, lineShift);
        for (const {target, lineOffset} of extract(texts.map((text) => text.value).join(""))) reference(target, firstLine === null ? null : firstLine + lineOffset);
    };
    /** 迭代收集 `<template>` 或 `<noscript>` 片段内的资源引用（不登记题，但记录其中的 `pageEmbeds`）。 */
    const collectFragmentResources = (roots: readonly Node[], initialShift: number | null) => {
        const stack: Array<{node: Node; shift: number | null}> = [];
        for (let i = roots.length - 1; i >= 0; i -= 1) stack.push({node: roots[i]!, shift: initialShift});
        while (stack.length > 0) {
            const {node, shift} = stack.pop()!;
            if (!isElement(node)) continue;
            collectAttributes(node, shift);
            if (node.tagName === "style") {
                collectInline(node, cssReferences, shift);
                continue;
            }
            if (node.tagName === "script") {
                if (attribute(node, "src") === null && (attribute(node, "type") ?? "").trim().toLowerCase() === "module") {
                    collectInline(node, scriptImports, shift);
                }
                continue;
            }
            if (node.tagName === "template") {
                const content = (node as DefaultTreeAdapterMap["template"]).content.childNodes;
                for (let i = content.length - 1; i >= 0; i -= 1) stack.push({node: content[i]!, shift});
                continue;
            }
            for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
                const child = node.childNodes[i]!;
                if (node.tagName === "noscript" && child.nodeName === "#text") {
                    const textLine = lineOf(child, shift);
                    const fragment = parseFragment((child as TextNode).value, {sourceCodeLocationInfo: true});
                    for (let j = fragment.childNodes.length - 1; j >= 0; j -= 1) {
                        stack.push({node: fragment.childNodes[j]!, shift: textLine === null ? null : textLine - 1});
                    }
                } else {
                    stack.push({node: child, shift});
                }
            }
        }
    };

    const finishQuestion = (scope: QuestionScope) => {
        const {element, id} = scope;
        const type = attribute(element, MARKUP.type) ?? "";
        const explicitLabel = attribute(element, MARKUP.label);
        const heading = explicitLabel === null ? firstHeading(element, true) : null;
        const label = collapse(explicitLabel ?? (heading ? textOf(heading) : ""));
        const shorthand = attribute(element, MARKUP.options);
        if (shorthand !== null && scope.options.length > 0) problem(element, id, "options_conflict", `题 ${id} 同时用了 ${MARKUP.options} 与 ${MARKUP.option}，只能用一种`);
        const options = shorthand !== null ? parseOptionsShorthand(shorthand) : scope.options.map(({element: optionElement, value}) => {
            const optionLabel = attribute(optionElement, MARKUP.label);
            const optionHeading = optionLabel === null ? firstHeading(optionElement, false) : null;
            return {value, label: collapse(optionLabel ?? (optionHeading ? textOf(optionHeading) : textOf(optionElement)))};
        });
        const recommend = (attribute(element, MARKUP.recommend) ?? "").split(",").map((value) => value.trim()).filter((value) => value !== "");
        if (seenIds.has(id)) problem(element, id, "duplicate_question", `题号重复：${id}`);
        seenIds.add(id);
        for (const entry of validateQuestionDefinition({id, type, label, options, recommend})) problem(element, id, entry.code, `题 ${id}：${problemText(entry)}`);
        if (isQuestionType(type)) {
            result.questions.push({id, type, label, options, required: hasAttribute(element, MARKUP.required), recommend, page, line: element.sourceCodeLocation?.startLine ?? null});
        }
    };

    const inlineScripts: Array<{line: number; text: string}> = [];
    const parentOf = new Map<Element, Element>();
    const summary = new Map<Element, ElementSummary>();
    const pendingQuestions: Array<{scope: QuestionScope; type: string; endSeq: number; ownVisual: boolean; textChars: number}> = [];
    const openFrames: WalkFrame[] = [];
    let activeQuestion: QuestionScope | null = null;
    let customDepth = 0;
    let archiveDepth = 0;
    let textOnlyDepth = 0;
    let skipDepth = 0;
    let seq = 0;

    const stack: Array<{node: Node; exit: boolean}> = [];
    for (let i = document.childNodes.length - 1; i >= 0; i -= 1) stack.push({node: document.childNodes[i]!, exit: false});

    while (stack.length > 0) {
        const {node, exit} = stack.pop()!;
        if (exit) {
            const frame = openFrames.pop()!;
            if (frame.isCustom) customDepth -= 1;
            if (frame.isArchive) archiveDepth -= 1;
            if (frame.isTextOnly) textOnlyDepth -= 1;
            if (frame.isSkip) skipDepth -= 1;
            if (frame.markEntry) frame.markEntry.imgSrc = frame.firstImgSrc;
            summary.set(frame.el, {hasVisual: frame.hasVisual, questionCount: frame.questionCount, textChars: frame.textChars});
            const parentFrame = openFrames.at(-1);
            if (parentFrame) {
                if (!frame.isArchive) parentFrame.hasVisual ||= frame.hasVisual;
                parentFrame.questionCount += frame.questionCount;
                if (!frame.isArchive && !frame.isSkip) parentFrame.textChars += frame.textChars;
                parentFrame.firstImgSrc ??= frame.firstImgSrc;
            }
            if (frame.ownedQuestion) {
                const own = frame.ownedQuestion;
                activeQuestion = null;
                finishQuestion(own);
                pendingQuestions.push({
                    scope: own,
                    type: attribute(own.element, MARKUP.type) ?? "",
                    endSeq: ++seq,
                    ownVisual: frame.hasVisual,
                    textChars: frame.textChars,
                });
            }
            continue;
        }

        if (node.nodeName === "#text") {
            const value = (node as TextNode).value;
            if (activeQuestion && !activeQuestion.hasDomOther && value.includes("按我说的来")) {
                activeQuestion.hasDomOther = true;
            }
            const top = openFrames.at(-1);
            if (top && archiveDepth === 0 && skipDepth === 0) {
                const trimmed = collapse(value);
                if (trimmed !== "") top.textChars += trimmed.length;
            }
            continue;
        }
        if (!isElement(node)) continue;

        collectAttributes(node, 0);
        if (node.tagName === "dialog") lint.hasDialog = true;
        if (hasAttribute(node, "data-nbdev-no-zoom")) lint.hasNoZoom = true;

        if (NON_TEXT.has(node.tagName)) {
            if (containsMarker(node)) result.scriptMarkers = true;
            if (node.tagName === "style") {
                collectInline(node, cssReferences, 0);
            } else if (node.tagName === "script") {
                const src = attribute(node, "src");
                if (src !== null) {
                    const trimmed = src.trim();
                    if (trimmed !== "") lint.linkedScripts.push(trimmed);
                } else {
                    const texts = node.childNodes.filter((child): child is TextNode => child.nodeName === "#text");
                    const text = texts.map((entry) => entry.value).join("");
                    const startLine = texts[0]?.sourceCodeLocation?.startLine ?? node.sourceCodeLocation?.startLine ?? 1;
                    if ((attribute(node, "type") ?? "").trim().toLowerCase() === "module") {
                        for (const {target, lineOffset} of scriptImports(text)) reference(target, startLine + lineOffset);
                    }
                    if (text.includes("__other__")) lint.inlineScriptHasOther = true;
                    inlineScripts.push({line: startLine, text});
                }
            } else if (node.tagName === "template") {
                collectFragmentResources((node as DefaultTreeAdapterMap["template"]).content.childNodes, 0);
            } else if (node.tagName === "noscript") {
                for (const child of node.childNodes) {
                    if (child.nodeName !== "#text") continue;
                    const textLine = lineOf(child, 0);
                    const fragment = parseFragment((child as TextNode).value, {sourceCodeLocationInfo: true});
                    collectFragmentResources(fragment.childNodes, textLine === null ? null : textLine - 1);
                }
            }
            continue;
        }

        if (node.tagName === "title" && result.title === null) result.title = collapse(textOf(node)) || null;
        const parentEl = openFrames.at(-1)?.el;
        if (parentEl) parentOf.set(node, parentEl);

        const isCustom = attribute(node, "data-nbdev-ui") === "custom";
        const isArchive = isArchiveElement(node);
        const isTextOnly = hasAttribute(node, "data-nbdev-text-only");
        const isSkip = hasAttribute(node, MARKUP.skip);
        const archivedNow = archiveDepth > 0 || isArchive;

        let markEntry: PageLintMark | null = null;
        const marksAttr = attribute(node, "data-nbdev-marks")?.trim() ?? "";
        if (marksAttr !== "") {
            markEntry = {seq: ++seq, line: node.sourceCodeLocation?.startLine ?? null, target: marksAttr, imgSrc: null, archived: archivedNow};
            lint.marks.push(markEntry);
        }

        const questionId = attribute(node, MARKUP.question);
        let ownedQuestion: QuestionScope | null = null;
        if (questionId !== null) {
            if (activeQuestion) {
                problem(node, questionId, "nested_question", `题 ${questionId} 写在题 ${activeQuestion.id} 里面；题不能嵌套`);
            } else {
                if (node.sourceCodeLocation && !node.sourceCodeLocation.endTag) {
                    problem(node, questionId, "question_not_closed", `题 ${questionId} 的 <${node.tagName}> 没有显式的结束标签；HTML 会自动闭合它，范围可能比你写的小，补上 </${node.tagName}>`);
                }
                seq += 1;
                ownedQuestion = {
                    element: node,
                    id: questionId,
                    options: [],
                    inCustomUi: customDepth > 0 || isCustom,
                    textOnly: textOnlyDepth > 0 || isTextOnly,
                    hasDomOther: false,
                    hasTextInput: false,
                    visualRefs: [],
                };
                activeQuestion = ownedQuestion;
            }
        } else {
            const optionValue = attribute(node, MARKUP.option);
            if (optionValue !== null) {
                if (!activeQuestion) {
                    problem(node, null, "option_outside_question", `选项 ${optionValue} 不在任何题里；如果它看起来写在题里，多半是 HTML 自动闭合造成的（例如 <p> 里放了块级元素，<p> 被提前结束）`);
                } else {
                    activeQuestion.options.push({element: node, value: optionValue});
                }
            }
        }

        const visualNow = !archivedNow && isVisualElement(node);
        if (visualNow) {
            lint.hasVisual = true;
            if (!activeQuestion) lint.hasDetachedVisual = true;
        }
        if (activeQuestion) {
            if (!archivedNow) recordVisualRefsOnElement(node, activeQuestion.visualRefs);
            if (!activeQuestion.hasDomOther && node.attrs.some((a) => a.value.includes("__other__") || a.value.includes("按我说的来"))) {
                activeQuestion.hasDomOther = true;
            }
            if (!activeQuestion.hasTextInput) {
                if (node.tagName === "textarea") {
                    activeQuestion.hasTextInput = true;
                } else if (node.tagName === "input") {
                    const inputType = (attribute(node, "type") ?? "text").trim().toLowerCase();
                    if (inputType === "" || inputType === "text" || inputType === "search") activeQuestion.hasTextInput = true;
                }
            }
        }

        if (isCustom) customDepth += 1;
        if (isArchive) archiveDepth += 1;
        if (isTextOnly) textOnlyDepth += 1;
        if (isSkip) skipDepth += 1;
        openFrames.push({
            el: node,
            isCustom,
            isArchive,
            isTextOnly,
            isSkip,
            hasVisual: visualNow,
            questionCount: ownedQuestion ? 1 : 0,
            textChars: 0,
            firstImgSrc: node.tagName === "img" ? attribute(node, "src") : null,
            markEntry,
            ownedQuestion,
        });
        stack.push({node, exit: true});
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push({node: node.childNodes[i]!, exit: false});
    }

    lint.pageEmbeds = [...pageEmbedsSet];

    // 仅在页面无 <dialog>、无 data-nbdev-no-zoom 且静态标记未命中时扫描内联脚本。
    if (!lint.hasDialog && !lint.hasNoZoom && result.customViewerImages.length === 0) {
        for (const script of inlineScripts) {
            const hit = findCustomViewerScriptHit(script.text, page, script.line);
            if (hit) {
                lint.inlineViewerHit = hit;
                break;
            }
        }
    }

    const isShortQuestionBlock = (el: Element): boolean => {
        const info = summary.get(el);
        return info !== undefined && info.questionCount === 1 && !info.hasVisual && info.textChars <= SHORT_QUESTION_MAX_CHARS && lineSpanOf(el) <= SHORT_QUESTION_MAX_LINES;
    };

    /** 查一道题的相邻视觉兄弟、是否紧跟原型下方的短题串、以及是否与前文画面被文字块隔开。 */
    const analyzeQuestionPosition = (qEl: Element): {visualSibling: Element | null; separatedPreceding: boolean} => {
        let cur = qEl;
        let separatedPreceding = false;
        const selfShort = isShortQuestionBlock(qEl);
        for (;;) {
            const parent = parentOf.get(cur);
            if (!parent) break;
            const siblings = parent.childNodes.filter(isElement);
            const index = siblings.indexOf(cur);

            // 直接前/后视觉兄弟（跳过标题与 <details>）
            let prevIdx = index - 1;
            while (prevIdx >= 0 && (HEADINGS.has(siblings[prevIdx]!.tagName) || siblings[prevIdx]!.tagName === "details")) prevIdx -= 1;
            const prev = prevIdx >= 0 ? siblings[prevIdx]! : null;
            if (prev && (summary.get(prev)?.questionCount ?? 0) === 0 && (summary.get(prev)?.hasVisual ?? false)) {
                return {visualSibling: prev, separatedPreceding: false};
            }

            let nextIdx = index + 1;
            while (nextIdx < siblings.length && (HEADINGS.has(siblings[nextIdx]!.tagName) || siblings[nextIdx]!.tagName === "details")) nextIdx += 1;
            const next = nextIdx < siblings.length ? siblings[nextIdx]! : null;
            if (next && (summary.get(next)?.questionCount ?? 0) === 0 && (summary.get(next)?.hasVisual ?? false)) {
                return {visualSibling: next, separatedPreceding: false};
            }

            // 紧跟在同一个顶部原型或一组图下面的几道短题（含当前题最多 4 题，每题短小且中间没有插入非题文字块）
            if (selfShort) {
                let runIdx = prevIdx;
                let runCount = 1;
                while (runIdx >= 0 && runCount < SHORT_QUESTION_MAX_RUN) {
                    const candidate = siblings[runIdx]!;
                    if (HEADINGS.has(candidate.tagName) || candidate.tagName === "details") {
                        runIdx -= 1;
                        continue;
                    }
                    if (!isShortQuestionBlock(candidate)) break;
                    runCount += 1;
                    runIdx -= 1;
                }
                while (runIdx >= 0 && (HEADINGS.has(siblings[runIdx]!.tagName) || siblings[runIdx]!.tagName === "details")) runIdx -= 1;
                const beforeRun = runIdx >= 0 ? siblings[runIdx]! : null;
                if (beforeRun && (summary.get(beforeRun)?.questionCount ?? 0) === 0 && (summary.get(beforeRun)?.hasVisual ?? false)) {
                    return {visualSibling: beforeRun, separatedPreceding: false};
                }
            }

            // 同容器内这道题之前（未隔着另一道题）是否存在被文字块隔开的画面块
            if (!separatedPreceding) {
                for (let k = index - 1; k >= 0; k -= 1) {
                    const sib = siblings[k]!;
                    if ((summary.get(sib)?.questionCount ?? 0) > 0) break;
                    if (!isArchiveElement(sib) && (summary.get(sib)?.hasVisual ?? false)) {
                        separatedPreceding = true;
                        break;
                    }
                }
            }

            if (parent.tagName === "body" || parent.tagName === "main" || parent.tagName === "html") break;
            if ((summary.get(parent)?.questionCount ?? 0) > 1) break;
            cur = parent;
        }
        return {visualSibling: null, separatedPreceding};
    };

    for (const entry of pendingQuestions) {
        const {scope, type, endSeq, ownVisual} = entry;
        const pos = ownVisual ? {visualSibling: null, separatedPreceding: false} : analyzeQuestionPosition(scope.element);
        const visualRefs = scope.visualRefs.length > 0
            ? scope.visualRefs
            : pos.visualSibling
                ? collectVisualRefsIterative(pos.visualSibling)
                : [];
        lint.questions.push({
            id: scope.id,
            type,
            line: scope.element.sourceCodeLocation?.startLine ?? null,
            endSeq,
            textOnly: scope.textOnly,
            inCustomUi: scope.inCustomUi,
            ownVisual,
            nearVisual: ownVisual || pos.visualSibling !== null,
            separatedPrecedingVisual: !ownVisual && pos.visualSibling === null && pos.separatedPreceding,
            hasDomOther: scope.hasDomOther,
            hasTextInput: scope.hasTextInput,
            hasStaticOptions: scope.options.length > 0,
            visualRefs,
        });
    }

    return result;
}
