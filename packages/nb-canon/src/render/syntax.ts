/**
 * 主文字一块的解析、写入检查与渲染前的分析（docs/specs/canon/rendering.md 输入与前置条件、输出 1、4、17、18、19）。读法与检查本身在
 * `../grammar`（编辑器用同一份）；这里按源文缓存解析结果，并把每个标签的意思（地址、式子、条件的各支）先算好，三种渲染共用。
 *
 * 只有存下来的块进缓存：同一块渲染很多次，源文不变时只解析一次。预览的源文字每次都不一样，用 `analyzeDraft`，不留结果。
 */

import {
    BUILTIN_TAGS,
    canonicalEntryText,
    canonicalTag,
    checkEntryText,
    normalizeEntrySource,
    parseAddress,
    parseEntryText,
    parseExpression,
    positionOf,
    type CheckProblem,
    type EntryIfToken,
    type EntryTag,
    type FieldReference,
    type GrammarCode,
    type ParsedEntryText,
    type ParsedExpression,
    type RegisteredTag,
    type TagRegistry,
} from "../grammar/index";
import {childLists} from "../grammar/parse";
import {LOCAL_ID_PREFIX} from "../core/ids";
import type {Block} from "../core/schema";

export type {FieldReference};
export type SyntaxCode = GrammarCode | "block-too-large";

export interface SyntaxProblem {
    readonly code: SyntaxCode;
    readonly line: number;
    readonly column: number;
    readonly message: string;
    /** 问题出在哪个标签上（标签名）：Agent 被拒时按它附上这个登记标签的用法（agent-tools.md 输出 12）。 */
    readonly tagName?: string;
}

/**
 * 一个标签的意思：取值、计算值、条件的头、条目引用、图片；非内置名的标签在基础层都是 `custom`（等登记表来定），按登记表绑定以后
 * 是 `registered`（合声明）或 `invalid`（登记了、属性对不上声明，rendering.md 输出 19），没登记的仍是 `custom`。字面的标签也算
 * （纯文字的静态收集要看它们）。
 */
export type TagMeaning =
    | {readonly kind: "value"; readonly of: FieldReference}
    | {readonly kind: "computed"; readonly expr: ParsedExpression; readonly source: string}
    | {readonly kind: "test"; readonly test: ParsedExpression}
    | {readonly kind: "ref"; readonly id: string}
    | {readonly kind: "image"; readonly src: string | null; readonly of: FieldReference | null; readonly alt: string}
    | {readonly kind: "custom"; readonly name: string}
    /** 描述模板专用的 `<Label of="…" />`：字段的显示名（tags.md 输出 5），只出现在描述模板的分析里。 */
    | {readonly kind: "label"; readonly of: FieldReference}
    | {readonly kind: "registered"; readonly tag: RegisteredTag; readonly attributes: ReadonlyMap<string, string>}
    | {readonly kind: "invalid"; readonly tag: RegisteredTag; readonly problem: CheckProblem}
    | {readonly kind: "other"};

/** 一个条件：开标签、各支起头的标签（`If`、`ElseIf`、`Else`）与闭标签的序号，各支内容在原文里的起止。 */
export interface Condition {
    readonly open: number;
    readonly close: number;
    readonly branches: ReadonlyArray<{readonly head: number; readonly from: number; readonly to: number}>;
}

export interface BlockAnalysis {
    readonly source: string;
    readonly parsed: ParsedEntryText;
    /** 渲染时让整块出错的问题（不可免的第一个）；没登记的标签不算，渲染时照“需要插件”给。 */
    readonly error: SyntaxProblem | null;
    /** 不带登记表的写入检查的全部问题（按偏移排），写入时的检查直接用。 */
    readonly problems: readonly CheckProblem[];
    /** 与 `parsed.tags` 一一对应。 */
    readonly meanings: readonly TagMeaning[];
    readonly conditions: readonly Condition[];
    /** 嵌套深到读不出结构：`parsed` 是空的，`error` 是不可免的问题。 */
    readonly unread?: true;
}

function syntaxProblem(source: string, problem: CheckProblem): SyntaxProblem {
    const {line, column} = positionOf(source, problem.offset);
    return {code: problem.code, line, column, message: problem.message, ...(problem.tagName === undefined ? {} : {tagName: problem.tagName})};
}

/** 规范写法的一个标签（输出 18、19：没登记的标签按它与条目里已有的比）。 */

const attribute = (tag: EntryTag, name: string): string | undefined => tag.attributes.find((candidate) => candidate.name === name)?.value;

function meaningOf(tag: EntryTag): TagMeaning {
    if (tag.kind === "malformed" || tag.kind === "close") return {kind: "other"};
    switch (tag.name) {
        case "V": {
            const of = attribute(tag, "of");
            if (of !== undefined) {
                const address = parseAddress(of);
                const entry = attribute(tag, "entry");
                return address.ok ? {kind: "value", of: {entry: entry ?? null, path: address.path}} : {kind: "other"};
            }
            const expr = attribute(tag, "expr");
            const parsed = expr === undefined ? null : parseExpression(expr);
            return parsed !== null && parsed.ok ? {kind: "computed", expr: parsed.expression, source: (expr as string).trim()} : {kind: "other"};
        }
        case "If":
        case "ElseIf": {
            const test = attribute(tag, "test");
            const parsed = test === undefined ? null : parseExpression(test);
            return parsed !== null && parsed.ok ? {kind: "test", test: parsed.expression} : {kind: "other"};
        }
        case "Ref": {
            const id = attribute(tag, "id");
            return id === undefined ? {kind: "other"} : {kind: "ref", id};
        }
        case "Image": {
            const of = attribute(tag, "of");
            const address = of === undefined ? null : parseAddress(of);
            return {kind: "image", src: attribute(tag, "src") ?? null, of: address !== null && address.ok ? {entry: null, path: address.path} : null, alt: attribute(tag, "alt") ?? ""};
        }
        default:
            return BUILTIN_TAGS.has(tag.name) ? {kind: "other"} : {kind: "custom", name: tag.name};
    }
}

export function conditionsOf(parsed: ParsedEntryText): Condition[] {
    const found: Condition[] = [];
    const visit = (tokens: readonly unknown[]): void => {
        for (const token of tokens as Array<{type: string}>) {
            if (token.type === "entryIf") {
                const entryIf = token as unknown as EntryIfToken;
                const heads = entryIf.branches.map((branch) => branch.head);
                const tags = parsed.tags;
                found.push({
                    open: entryIf.open,
                    close: entryIf.close,
                    branches: heads.map((head, index) => ({head, from: (tags[head] as EntryTag).end, to: (tags[heads[index + 1] ?? entryIf.close] as EntryTag).start})),
                });
                for (const branch of entryIf.branches) visit(branch.tokens);
                continue;
            }
            for (const child of childLists(token as never)) visit(child);
        }
    };
    visit(parsed.tokens);
    return found.sort((left, right) => (parsed.tags[left.open] as EntryTag).start - (parsed.tags[right.open] as EntryTag).start);
}

/**
 * 嵌套深到分词时栈溢出的源文（几万层引用这类，只会来自粘贴）：读不出结构，整块按出错给，写入时拒收。不让 `RangeError` 从写入与渲染里
 * 抛出去：调用方会收到一个说不清原因的内部错误。
 */
const TOO_DEEP = {code: "unsupported-markdown", line: 1, column: 1, message: "Nested too deeply to read; split it or flatten the quotes and lists"} as const satisfies SyntaxProblem;

function readable(source: string): ParsedEntryText | null {
    try {
        return parseEntryText(source);
    } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
    }
}

/**
 * 一块主文字最多这么多个字符（UTF-16 码元，rendering.md 输出 1；开发者 2026-11-26 定）。作者界面整篇编辑时把整篇写进一块，所以它也是
 * 作者改过的条目整篇的上限，与预览一次肯渲染的长度相同。marked 在嵌套强调这类写法上大致按长度的平方变慢（实测最坏 1 万字约 2 秒、
 * 2 万字约 8 秒、5 万字约 50 秒；正常文字 2 万字约 50 毫秒）。写入在单写者队列里做，这个上限只管一块：一次请求的块数不设上限，经远程
 * 调用时受消息预算（约 960 KiB，最坏写法约 19 块）约束，刻意构造的最坏请求能占住项目进程十几分钟（S6 审查实测，记为已知限制）。只管写入：
 * 超过的不解析、直接拒收；渲染不看它，存下来的旧数据照常渲染。嵌套深到读不出结构的由 `TOO_DEEP` 兜底。
 */
export const MAX_BLOCK_LENGTH = 50_000;

const TOO_LARGE = {code: "block-too-large", line: 1, column: 1, message: `a block of entry text may have at most ${String(MAX_BLOCK_LENGTH)} characters; split it into several blocks`} as const satisfies SyntaxProblem;

const unread = (source: string, error: SyntaxProblem): BlockAnalysis => ({source, parsed: parseEntryText(""), error, problems: [], unread: true, meanings: [], conditions: []});

function analyzeUncached(source: string): BlockAnalysis {
    const parsed = readable(source);
    if (parsed === null) return unread(source, TOO_DEEP);
    const problems = checkEntryText(parsed);
    const first = problems.find((problem) => problem.excusable !== true);
    return {source, parsed, error: first === undefined ? null : syntaxProblem(source, first), problems, meanings: parsed.tags.map(meaningOf), conditions: conditionsOf(parsed)};
}

// 键只有源文：基础层的分析只取决于源文，不看登记表（非内置名的标签都记成 `custom`、问题记成能放行的 `unknown-tag`）；依赖登记表的
// 部分在 `bindTags` 里另算，所以插件启停、登记表换代都不用清这里，也不重新解析存下来的块。
const cache = new Map<string, BlockAnalysis>();
const CACHE_LIMIT = 10_000;

/** 分析一块存下来的源文（带缓存）。 */
export function analyzeBlock(source: string): BlockAnalysis {
    const cached = cache.get(source);
    if (cached !== undefined) return cached;
    const result = analyzeUncached(source);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(source, result);
    return result;
}

/**
 * 分析一段没存下来的源文字（按给的源文字渲染，输出 16）：结果不进缓存。缓存是给存下来的块用的，它们的原文稳定；预览的源文字作者每停顿
 * 一次就换一份。缓存里正好有（与某个存下来的块相同）就用。
 */
export function analyzeDraft(source: string): BlockAnalysis {
    return cache.get(source) ?? analyzeUncached(source);
}

/**
 * 绑定层（docs/specs/canon/tags.md 输出 4）：按登记表重算块里登记的标签的问题与意思，结果按登记表的摘要记，只留最近两张表。块里
 * 没有登记的名字时（绝大多数块）原样返回基础层的那一份，不分配。写坏的、代码里的登记标签名也在这里判（`tag-malformed`），基础层
 * 不认识它们的名字。
 */
const bound = new Map<string, WeakMap<BlockAnalysis, BlockAnalysis>>();

export function bindTags(analysis: BlockAnalysis, tags: TagRegistry | null): BlockAnalysis {
    if (tags === null || tags.byName.size === 0 || analysis.unread === true) return analysis;
    if (!analysis.parsed.tags.some((tag) => tags.byName.has(tag.name))) return analysis;
    let byAnalysis = bound.get(tags.digest);
    if (byAnalysis === undefined) {
        if (bound.size >= 2) bound.delete(bound.keys().next().value as string);
        bound.set(tags.digest, (byAnalysis = new WeakMap()));
    }
    const cached = byAnalysis.get(analysis);
    if (cached !== undefined) return cached;
    const {parsed, source} = analysis;
    const problems = checkEntryText(parsed, {tags});
    const first = problems.find((problem) => problem.excusable !== true);
    const meanings = analysis.meanings.map((meaning, index): TagMeaning => {
        if (meaning.kind !== "custom") return meaning;
        const registered = tags.byName.get(meaning.name);
        if (registered === undefined) return meaning;
        const problem = problems.find((candidate) => candidate.tag === index);
        if (problem !== undefined) return {kind: "invalid", tag: registered, problem};
        const tag = parsed.tags[index] as EntryTag;
        return {kind: "registered", tag: registered, attributes: new Map(tag.attributes.map((attribute) => [attribute.name, attribute.value]))};
    });
    const result: BlockAnalysis = {...analysis, problems, error: first === undefined ? null : syntaxProblem(source, first), meanings};
    byAnalysis.set(analysis, result);
    return result;
}

/**
 * 写入检查的选项。`tags` 是世界的登记表；`existing` 判断一个非内置的标签（规范写法）是否已在这个条目当前的主文字里：在的放行（输出 19，
 * 没登记的与对不上声明的都算）。
 */
export interface BlockCheckOptions {
    readonly tags?: TagRegistry | null;
    readonly existing?: (canonical: string) => boolean;
}

/** 能放行的问题按基线放行（输出 19）：只放自闭合的、与基线里规范写法相同的；带内容的写法即使插件在也不合法。 */
const excused = (tag: EntryTag, options: BlockCheckOptions): boolean => tag.kind === "self" && options.existing?.(canonicalTag(tag)) === true;

/** 写入时检查一块（输出 1、19；源文已规范化）；合格返回 null。 */
export function blockProblem(source: string, options: BlockCheckOptions = {}): SyntaxProblem | null {
    if (source.length > MAX_BLOCK_LENGTH) return TOO_LARGE;
    return analysisProblem(analyzeBlock(source), options);
}

/**
 * 一份分析按写入时的检查（输出 1、19）的第一个问题，不看长度：写入检查（`blockProblem`）与预览（输出 16：过不了写入检查的照出错的块给，
 * 预览不看长度）共用。
 */
export function analysisProblem(analysis: BlockAnalysis, options: BlockCheckOptions = {}): SyntaxProblem | null {
    if (analysis.unread === true) return analysis.error;
    const {parsed, problems} = bindTags(analysis, options.tags ?? null);
    for (const problem of problems) {
        if (problem.excusable === true && problem.tag !== undefined && excused(parsed.tags[problem.tag] as EntryTag, options)) continue;
        return syntaxProblem(analysis.source, problem);
    }
    return null;
}

/**
 * 一块源文里活的、自闭合的、非内置名的标签的规范写法（给 `existing` 的基线，输出 19）。不看登记表：登记过、后来属性对不上声明的
 * 旧写法同样算进基线，插件升级以后作者改别处照样能存（tags.md 不承诺“标签版本”）。
 */
export function existingCustomTags(source: string): string[] {
    const analysis = analyzeBlock(source);
    return analysis.parsed.tags.filter((tag, index) => tag.place === "live" && tag.kind === "self" && analysis.meanings[index]?.kind === "custom").map(canonicalTag);
}

/**
 * 写入之前的规范化（输出 1、18）：去 BOM、换行规范成 LF、活的标签写成规范写法。对规范的源文不变，可以重复做。分析经缓存：源文
 * 本来就是规范写法时（多数情况），接着的写入检查用的是同一份解析。太长或读不出结构的原样交给写入检查拒收（太长的不解析）。
 */
export function normalizeBlockSource(text: string): string {
    const normalized = normalizeEntrySource(text);
    if (normalized.length > MAX_BLOCK_LENGTH) return normalized;
    const analysis = analyzeBlock(normalized);
    return analysis.unread === true ? normalized : canonicalEntryText(analysis.parsed);
}

/**
 * 一段文字整体写入（新建条目、整篇替换）时按顶层的语法单元切成块，每块一个新 id（`b` 加号，不与 `taken` 里的重复）。每个单元在原文里
 * 按它的原文往后找（不按原文的长度累加：`marked` 给列表最后一行的行尾空白写成换行），找不到就整段作为一块，交给写入时的检查报错。
 */
export function splitBlocks(source: string, taken: Iterable<string> = []): Block[] {
    let max = 0;
    for (const id of taken) {
        const match = /^b(\d+)$/u.exec(id);
        if (match !== null) max = Math.max(max, Number(match[1]));
    }
    const next = () => `${LOCAL_ID_PREFIX.block}${String(++max)}`;
    const blocks: Block[] = [];
    let cursor = 0;
    let tokens: ReturnType<typeof parseEntryText>["tokens"];
    try {
        tokens = parseEntryText(source).tokens;
    } catch (error) {
        // 嵌套深到读不出结构的（几万层引用）：整段作为一块，交给写入时的检查报错。
        if (error instanceof RangeError) return [{id: next(), source}];
        throw error;
    }
    for (const token of tokens) {
        if (token.type === "space") {
            cursor += token.raw.length;
            continue;
        }
        const raw = token.raw.replace(/\s+$/u, "");
        const at = source.indexOf(raw, cursor);
        if (at < 0 || raw === "") return [{id: next(), source}];
        blocks.push({id: next(), source: raw});
        cursor = at + raw.length;
    }
    return blocks.length === 0 ? [{id: next(), source}] : blocks;
}

/**
 * 版式（model.md 的“版式”）按顶层的语法单元切成的块，id 是 `l1`、`l2`……，只在一次渲染、一次检查里有意义，不存。版式整段存成一份源文字：
 * 切块只为让一处写坏、一个标签对不上声明时只坏那一块（rendering.md 的版式读取），与写入检查按块查。空白的版式没有块。
 */
export function layoutBlocks(source: string): Block[] {
    if (source.trim() === "") return [];
    return splitBlocks(source).map((block, index) => ({id: `l${String(index + 1)}`, source: block.source}));
}

const normalizedDefaults = new WeakMap<object, string>();

/**
 * 类型默认版式的规范写法：复制进实例、判“是不是默认”、写入检查跳过原样的块、算带来的变化都用它，与存下的版式（总是规范写法）逐字
 * 可比。插件交来的原文可能不规范（`/>` 前少空格、CRLF）；登记表在 `./schema` 子路径里、不能依赖渲染，所以在内核读默认的地方规范化，
 * 按类型对象只算一次。
 */
export function defaultLayout(type: {readonly layout?: string}): string | undefined {
    if (type.layout === undefined) return undefined;
    let found = normalizedDefaults.get(type);
    if (found === undefined) {
        found = normalizeLayout(type.layout);
        normalizedDefaults.set(type, found);
    }
    return found;
}

/** 版式的规范写法：每块各自规范化（同主文字的块，rendering.md 输出 18），块与块之间空一行。 */
export function normalizeLayout(source: string): string {
    // 超过上限的原样交给写入检查拒收，不先解析（解析的代价随长度变大，同 `normalizeBlockSource`）。
    if (source.length > MAX_BLOCK_LENGTH) return source;
    // 先去 BOM、换行统一成 LF 再切块：切块按 marked 给的原文（已是 LF）在源文字里找，CRLF 时找不到、整段成一块，规范化以后再切
    // 又是几块，两次规范化结果不同。
    return layoutBlocks(normalizeEntrySource(source)).map((block) => normalizeBlockSource(block.source)).join("\n\n");
}
