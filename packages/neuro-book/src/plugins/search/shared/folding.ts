/**
 * 中文小说检索的 1:1 码元双射折叠、变长标点转译与多模式线性匹配器（docs/specs/search/search.md 输出 7、12、14）。
 *
 * - `foldText1To1` 只做单 UTF-16 码元到单 UTF-16 码元的映射，不展开 `İ` 等变长大小写字符，也不拆散 UTF-16 代理对，
 *   恒满足 `folded.length === text.length`，命中区间可直接回映到 `visibleText`。
 * - `countInBlock` 在第一遍全书计数热路径上零对象分配；`findInBlock` 仅在第二遍当页物化或替换预演时分配命中明细。
 */

import {RE2JS} from "re2js";

/** 正则编译后的最大指令数（防短串展开成超大自动机，docs/specs/search/search.md 输出 7）。 */
export const SEARCH_REGEX_PROGRAM_MAX = 5000;

const STRING_CHUNK_SIZE = 8192;
const REGEX_META = /[.*+?^${}()|[\]\\]/gu;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

export interface FoldOptions {
    readonly matchCase: boolean;
    readonly strictPunctuation: boolean;
}

export interface SearchMatcherOptions {
    readonly query: string;
    readonly matchCase?: boolean;
    readonly wholeWord?: boolean;
    readonly regex?: boolean;
    readonly strictPunctuation?: boolean;
    /** 非空时启用设定别名最长优先不重叠扫描，并强制结果只读（输出 12）。 */
    readonly aliasTerms?: ReadonlyArray<string>;
}

export interface SearchSpanMatch {
    readonly start: number;
    readonly end: number;
    readonly zeroWidth: boolean;
    /** 正则模式下捕获组 `$1`..`$9` 的实际匹配子串；未参与匹配为 null。 */
    readonly groups?: ReadonlyArray<string | null>;
}

export interface CompiledSearchMatcher {
    readonly kind: "literal" | "punct-re2" | "regex" | "alias";
    readonly foldOptions: FoldOptions;
    readonly forceReadOnly: boolean;
    /** 统计单块命中数（`predicate` 用于引号内/外过滤）；达到 `cap` 时立刻停止并标 `capped: true`。 */
    countInBlock(
        visibleText: string,
        foldedText: string,
        options?: {
            readonly cap?: number;
            readonly predicate?: (start: number, end: number) => boolean;
            readonly onMatch?: (start: number, end: number) => void;
        },
    ): {readonly count: number; readonly capped: boolean};
    /** 物化单块内的命中区间。 */
    findInBlock(
        visibleText: string,
        foldedText: string,
        options?: {
            readonly fromOffset?: number;
            readonly limit?: number;
            readonly withGroups?: boolean;
            readonly predicate?: (start: number, end: number) => boolean;
        },
    ): ReadonlyArray<SearchSpanMatch>;
}

export type CompileMatcherResult =
    | {readonly ok: true; readonly matcher: CompiledSearchMatcher}
    | {readonly ok: false; readonly code: "empty-query" | "invalid-regex"; readonly detail: string};

function foldCodeUnit(code: number, matchCase: boolean, strictPunctuation: boolean): number {
    let current = code;
    if (!strictPunctuation) {
        if (current >= 0xff01 && current <= 0xff5e) {
            current -= 0xfee0;
        } else {
            switch (current) {
                case 0x3000:
                    current = 0x20;
                    break;
                case 0x3002:
                    current = 0x2e;
                    break;
                case 0x201c:
                case 0x201d:
                case 0x300c:
                case 0x300d:
                case 0x300e:
                case 0x300f:
                    current = 0x22;
                    break;
                case 0x2018:
                case 0x2019:
                    current = 0x27;
                    break;
                case 0x3010:
                    current = 0x5b;
                    break;
                case 0x3011:
                    current = 0x5d;
                    break;
            }
        }
    }
    if (!matchCase && current >= 0x41 && current <= 0x5a) {
        current += 32;
    }
    return current;
}

/**
 * 将字符串做 1:1 单码元宽容折叠；若整串无需任何转换则零拷贝原样返回。
 */
export function foldText1To1(text: string, options: FoldOptions): string {
    const {matchCase, strictPunctuation} = options;
    if (matchCase && strictPunctuation) return text;
    const len = text.length;
    let firstChanged = -1;
    let firstFolded = 0;
    for (let i = 0; i < len; i += 1) {
        const code = text.charCodeAt(i);
        const folded = foldCodeUnit(code, matchCase, strictPunctuation);
        if (folded !== code) {
            firstChanged = i;
            firstFolded = folded;
            break;
        }
    }
    if (firstChanged === -1) return text;

    const buffer = new Uint16Array(len);
    for (let i = 0; i < firstChanged; i += 1) {
        buffer[i] = text.charCodeAt(i);
    }
    buffer[firstChanged] = firstFolded;
    for (let i = firstChanged + 1; i < len; i += 1) {
        buffer[i] = foldCodeUnit(text.charCodeAt(i), matchCase, strictPunctuation);
    }

    if (len <= STRING_CHUNK_SIZE) {
        return String.fromCharCode(...buffer);
    }
    const parts: string[] = [];
    for (let offset = 0; offset < len; offset += STRING_CHUNK_SIZE) {
        const slice = buffer.subarray(offset, Math.min(len, offset + STRING_CHUNK_SIZE));
        parts.push(String.fromCharCode(...slice));
    }
    return parts.join("");
}

function escapeRegexLiteral(text: string): string {
    return text.replace(REGEX_META, "\\$&");
}

function isWordBoundaryAt(visibleText: string, start: number, end: number): boolean {
    if (start < end) {
        const firstChar = visibleText[start]!;
        if (WORD_CHAR.test(firstChar) && start > 0 && WORD_CHAR.test(visibleText[start - 1]!)) {
            return false;
        }
        const lastChar = visibleText[end - 1]!;
        if (WORD_CHAR.test(lastChar) && end < visibleText.length && WORD_CHAR.test(visibleText[end]!)) {
            return false;
        }
    }
    return true;
}

function hasVariableLengthPunctuation(foldedQuery: string): boolean {
    for (let i = 0; i < foldedQuery.length; i += 1) {
        const code = foldedQuery.charCodeAt(i);
        if (code === 0x2026 || code === 0x2014) return true;
        if (code === 0x2e && foldedQuery.charCodeAt(i + 1) === 0x2e) return true;
        if (code === 0x2d && foldedQuery.charCodeAt(i + 1) === 0x2d) return true;
    }
    return false;
}

/**
 * 将已做过 `foldText1To1` 的字面查询串转译为支持变长省略号（`…`/`……`/`...`）与破折号（`—`/`——`/`--`）的 RE2 模式。
 */
function translateFoldedTermToRe2Source(foldedTerm: string, strictPunctuation: boolean): string {
    if (strictPunctuation || !hasVariableLengthPunctuation(foldedTerm)) {
        return escapeRegexLiteral(foldedTerm);
    }
    const parts: string[] = [];
    let index = 0;
    const len = foldedTerm.length;
    while (index < len) {
        const code = foldedTerm.charCodeAt(index);
        if (code === 0x2026 || code === 0x2e) {
            let end = index + 1;
            let sawEllipsis = code === 0x2026;
            while (end < len) {
                const next = foldedTerm.charCodeAt(end);
                if (next !== 0x2026 && next !== 0x2e) break;
                if (next === 0x2026) sawEllipsis = true;
                end += 1;
            }
            if (sawEllipsis || end - index >= 2) {
                parts.push("(?:\u2026+|\\.{2,})");
            } else {
                parts.push("\\.");
            }
            index = end;
            continue;
        }
        if (code === 0x2014 || code === 0x2d) {
            let end = index + 1;
            let sawEmDash = code === 0x2014;
            while (end < len) {
                const next = foldedTerm.charCodeAt(end);
                if (next !== 0x2014 && next !== 0x2d) break;
                if (next === 0x2014) sawEmDash = true;
                end += 1;
            }
            if (sawEmDash || end - index >= 2) {
                parts.push("(?:\u2014+|-{2,})");
            } else {
                parts.push("\\-");
            }
            index = end;
            continue;
        }
        let litEnd = index + 1;
        while (litEnd < len) {
            const c = foldedTerm.charCodeAt(litEnd);
            if (c === 0x2026 || c === 0x2e || c === 0x2014 || c === 0x2d) break;
            litEnd += 1;
        }
        parts.push(escapeRegexLiteral(foldedTerm.slice(index, litEnd)));
        index = litEnd;
    }
    return parts.join("");
}

function nextCodePointOffset(text: string, offset: number): number {
    if (offset >= text.length) return text.length + 1;
    const code = text.codePointAt(offset);
    return offset + (code !== undefined && code > 0xffff ? 2 : 1);
}

function buildRe2Matcher(
    kind: "punct-re2" | "regex" | "alias",
    pattern: RE2JS,
    foldOptions: FoldOptions,
    options: {readonly useFoldedSubject: boolean; readonly wholeWord: boolean; readonly forceReadOnly: boolean},
): CompiledSearchMatcher {
    const sharedMatcher = pattern.matcher("");
    const {useFoldedSubject, wholeWord, forceReadOnly} = options;

    return {
        kind,
        foldOptions,
        forceReadOnly,
        countInBlock: (visibleText, foldedText, callOptions) => {
            const subject = useFoldedSubject ? foldedText : visibleText;
            const cap = callOptions?.cap ?? Number.MAX_SAFE_INTEGER;
            const predicate = callOptions?.predicate;
            const onMatch = callOptions?.onMatch;
            sharedMatcher.resetMatcherInput(subject);
            let count = 0;
            let searchAt = 0;
            while (searchAt <= subject.length && sharedMatcher.find(searchAt)) {
                const start = sharedMatcher.start(0);
                const end = sharedMatcher.end(0);
                if ((!wholeWord || isWordBoundaryAt(visibleText, start, end)) && (predicate === undefined || predicate(start, end))) {
                    onMatch?.(start, end);
                    count += 1;
                    if (count >= cap) return {count: cap, capped: true};
                }
                searchAt = end > start ? end : nextCodePointOffset(subject, start);
            }
            return {count, capped: false};
        },
        findInBlock: (visibleText, foldedText, callOptions) => {
            const subject = useFoldedSubject ? foldedText : visibleText;
            const fromOffset = Math.max(0, callOptions?.fromOffset ?? 0);
            if (fromOffset > subject.length) return [];
            const limit = callOptions?.limit ?? Number.MAX_SAFE_INTEGER;
            const withGroups = callOptions?.withGroups === true && kind === "regex";
            const predicate = callOptions?.predicate;
            const out: SearchSpanMatch[] = [];
            const matcher = pattern.matcher(subject);
            const groupTotal = withGroups ? Math.min(9, matcher.groupCount()) : 0;
            let searchAt = fromOffset;
            while (out.length < limit && searchAt <= subject.length && matcher.find(searchAt)) {
                const start = matcher.start(0);
                const end = matcher.end(0);
                if ((!wholeWord || isWordBoundaryAt(visibleText, start, end)) && (predicate === undefined || predicate(start, end))) {
                    let groups: ReadonlyArray<string | null> | undefined;
                    if (withGroups) {
                        const captured: Array<string | null> = [];
                        for (let g = 1; g <= groupTotal; g += 1) {
                            const gs = matcher.start(g);
                            const ge = matcher.end(g);
                            captured.push(gs >= 0 && ge >= gs ? visibleText.slice(gs, ge) : null);
                        }
                        groups = captured;
                    }
                    out.push({
                        start,
                        end,
                        zeroWidth: start === end,
                        ...(groups === undefined ? {} : {groups}),
                    });
                }
                searchAt = end > start ? end : nextCodePointOffset(subject, start);
            }
            return out;
        },
    };
}

function buildLiteralMatcher(foldedNeedle: string, foldOptions: FoldOptions, wholeWord: boolean): CompiledSearchMatcher {
    const needleLen = foldedNeedle.length;
    return {
        kind: "literal",
        foldOptions,
        forceReadOnly: false,
        countInBlock: (visibleText, foldedText, callOptions) => {
            const cap = callOptions?.cap ?? Number.MAX_SAFE_INTEGER;
            const predicate = callOptions?.predicate;
            const onMatch = callOptions?.onMatch;
            let count = 0;
            let at = foldedText.indexOf(foldedNeedle, 0);
            while (at !== -1) {
                const end = at + needleLen;
                if ((!wholeWord || isWordBoundaryAt(visibleText, at, end)) && (predicate === undefined || predicate(at, end))) {
                    onMatch?.(at, end);
                    count += 1;
                    if (count >= cap) return {count: cap, capped: true};
                }
                at = foldedText.indexOf(foldedNeedle, end);
            }
            return {count, capped: false};
        },
        findInBlock: (visibleText, foldedText, callOptions) => {
            const fromOffset = Math.max(0, callOptions?.fromOffset ?? 0);
            const limit = callOptions?.limit ?? Number.MAX_SAFE_INTEGER;
            const predicate = callOptions?.predicate;
            const out: SearchSpanMatch[] = [];
            let at = foldedText.indexOf(foldedNeedle, fromOffset);
            while (at !== -1 && out.length < limit) {
                const end = at + needleLen;
                if ((!wholeWord || isWordBoundaryAt(visibleText, at, end)) && (predicate === undefined || predicate(at, end))) {
                    out.push({start: at, end, zeroWidth: false});
                }
                at = foldedText.indexOf(foldedNeedle, end);
            }
            return out;
        },
    };
}

export function compileSearchMatcher(input: SearchMatcherOptions): CompileMatcherResult {
    const matchCase = input.matchCase === true;
    const strictPunctuation = input.strictPunctuation === true;
    const wholeWord = input.wholeWord === true;
    const foldOptions: FoldOptions = {matchCase, strictPunctuation};

    const uniqueAliases = input.aliasTerms === undefined
        ? []
        : [...new Set(input.aliasTerms.filter((term) => term.length > 0))].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));

    if (uniqueAliases.length > 0) {
        const branches = uniqueAliases.map((term) => translateFoldedTermToRe2Source(foldText1To1(term, foldOptions), strictPunctuation));
        const source = `(?:${branches.join("|")})`;
        try {
            const pattern = RE2JS.compile(source, RE2JS.MULTILINE);
            if (pattern.programSize() > SEARCH_REGEX_PROGRAM_MAX) {
                return {ok: false, code: "invalid-regex", detail: "Alias expansion pattern exceeds complexity limit"};
            }
            return {
                ok: true,
                matcher: buildRe2Matcher("alias", pattern, foldOptions, {
                    useFoldedSubject: true,
                    wholeWord,
                    forceReadOnly: true,
                }),
            };
        } catch (error) {
            return {ok: false, code: "invalid-regex", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    if (input.query.length === 0) {
        return {ok: false, code: "empty-query", detail: "Search query must not be empty"};
    }

    if (input.regex === true) {
        try {
            const flags = matchCase ? RE2JS.MULTILINE : RE2JS.CASE_INSENSITIVE | RE2JS.MULTILINE;
            const pattern = RE2JS.compile(input.query, flags);
            if (pattern.programSize() > SEARCH_REGEX_PROGRAM_MAX) {
                return {ok: false, code: "invalid-regex", detail: `Regular expression program size exceeds ${String(SEARCH_REGEX_PROGRAM_MAX)}`};
            }
            return {
                ok: true,
                matcher: buildRe2Matcher("regex", pattern, {matchCase: true, strictPunctuation: true}, {
                    useFoldedSubject: false,
                    wholeWord,
                    forceReadOnly: false,
                }),
            };
        } catch (error) {
            return {ok: false, code: "invalid-regex", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    const foldedQuery = foldText1To1(input.query, foldOptions);
    if (!strictPunctuation && hasVariableLengthPunctuation(foldedQuery)) {
        const source = translateFoldedTermToRe2Source(foldedQuery, false);
        try {
            const pattern = RE2JS.compile(source, RE2JS.MULTILINE);
            if (pattern.programSize() > SEARCH_REGEX_PROGRAM_MAX) {
                return {ok: false, code: "invalid-regex", detail: "Punctuation-expanded query exceeds complexity limit"};
            }
            return {
                ok: true,
                matcher: buildRe2Matcher("punct-re2", pattern, foldOptions, {
                    useFoldedSubject: true,
                    wholeWord,
                    forceReadOnly: false,
                }),
            };
        } catch (error) {
            return {ok: false, code: "invalid-regex", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    return {ok: true, matcher: buildLiteralMatcher(foldedQuery, foldOptions, wholeWord)};
}

/**
 * 展开替换词（输出 14）：字面模式绝不解析 `$1`/`$&`/`$$`；正则模式仅展开 `$1`..`$9`、`$&`、`$$`。
 */
export function expandSearchReplacement(
    replacement: string,
    matchedText: string,
    options: {readonly regex: boolean; readonly groups?: ReadonlyArray<string | null>},
): string {
    if (!options.regex) return replacement;
    const groups = options.groups ?? [];
    return replacement.replace(/\$([1-9&$])/gu, (_all, token: string) => {
        if (token === "$") return "$";
        if (token === "&") return matchedText;
        const index = Number(token) - 1;
        return groups[index] ?? "";
    });
}
