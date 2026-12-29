/**
 * 评审板与文档里的组件引用语法解析（w00022）：
 * - Markdown / 行内文本写法：`@[显示名称](ref:<target>)`，其中 `<target>` 支持 `<selector>`、`<scope>::<selector>` 与可选 `|tab=<tabId>`；
 * - HTML 声明式写法：`data-nbdev-ref="<target>"`（配合可选 `data-nbdev-tab="<tabId>"`）；
 * - 零 DOM / Node 依赖，供核心题面提取、面板 Markdown 渲染器与产物页桥接脚本共用。
 */

export const MAX_COMPONENT_REF_LABEL_LENGTH = 120;
export const MAX_COMPONENT_REF_TARGET_LENGTH = 600;

export type ParsedComponentRef = {
    /** 规范化后的引用目标（不含 `ref:` 前缀与 `|tab=...` 选项），如 `WorkbenchSurface::[data-workbench-aux-header]`。 */
    raw: string;
    /** 可选目标画布作用域（匹配 `data-nbdev-lab`、`data-nbdev-id`、`data-nbdev-embed` 或 `id`）；省略时为 null。 */
    scope: string | null;
    /** 目标 CSS 选择器（非空）。 */
    selector: string;
    /** 可选联动切换的页签 ID（来自显式 `data-nbdev-tab` 或 `|tab=<tabId>`）。 */
    tab: string | null;
};

export type InlineComponentRefToken = {
    start: number;
    end: number;
    rawText: string;
    label: string;
    target: ParsedComponentRef;
};

const SCOPE_NAME_PATTERN = /^(?:\.\.?\/)?[A-Za-z0-9_][A-Za-z0-9_./#-]*$/u;
const HTML_TAG_ONLY_PATTERN = /^[a-z][a-z0-9-]*$/u;
const CSS_PSEUDO_ELEMENT_HEAD = /^(?:before|after|first-line|first-letter|placeholder|selection|marker|backdrop|cue|file-selector-button|part\(|slotted\(|view-transition)\b/iu;

function hasControlChar(text: string): boolean {
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) return true;
    }
    return false;
}

/**
 * 在引号、`[...]` 与 `(...)` 平衡的前提下按顶层 `|` 切分目标串；
 * 括号或引号未闭合时返回 null（非法选择器优雅忽略）。
 */
function splitTopLevelPipes(input: string): string[] | null {
    const parts: string[] = [];
    let quote: '"' | "'" | null = null;
    let bracketDepth = 0;
    let parenDepth = 0;
    let segmentStart = 0;

    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i]!;
        if (quote !== null) {
            if (ch === "\\") {
                i += 1;
                continue;
            }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (ch === "\\") {
            i += 1;
            continue;
        }
        if (ch === "[") {
            bracketDepth += 1;
            continue;
        }
        if (ch === "]") {
            if (bracketDepth <= 0) return null;
            bracketDepth -= 1;
            continue;
        }
        if (bracketDepth === 0) {
            if (ch === "(") {
                parenDepth += 1;
                continue;
            }
            if (ch === ")") {
                if (parenDepth <= 0) return null;
                parenDepth -= 1;
                continue;
            }
            if (parenDepth === 0 && ch === "|") {
                parts.push(input.slice(segmentStart, i));
                segmentStart = i + 1;
            }
        }
    }

    if (quote !== null || bracketDepth !== 0 || parenDepth !== 0) return null;
    parts.push(input.slice(segmentStart));
    return parts;
}

/** 查找第一个不在引号、`[...]`、`(...)` 内的顶层 `::` 下标；不存在返回 -1。 */
function findTopLevelDoubleColon(input: string): number {
    let quote: '"' | "'" | null = null;
    let bracketDepth = 0;
    let parenDepth = 0;

    for (let i = 0; i < input.length - 1; i += 1) {
        const ch = input[i]!;
        if (quote !== null) {
            if (ch === "\\") {
                i += 1;
                continue;
            }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (ch === "\\") {
            i += 1;
            continue;
        }
        if (ch === "[") {
            bracketDepth += 1;
            continue;
        }
        if (ch === "]") {
            if (bracketDepth > 0) bracketDepth -= 1;
            continue;
        }
        if (bracketDepth === 0) {
            if (ch === "(") {
                parenDepth += 1;
                continue;
            }
            if (ch === ")") {
                if (parenDepth > 0) parenDepth -= 1;
                continue;
            }
            if (parenDepth === 0 && ch === ":" && input[i + 1] === ":") {
                return i;
            }
        }
    }
    return -1;
}

/**
 * 解析组件引用目标串（兼容 `ref:` 前缀、`<scope>::<selector>` 与 `|tab=<tabId>`）；
 * 空串、含控制字符或括号/引号不平衡时返回 null，不抛异常。
 */
export function parseComponentRefTarget(rawInput: string | null | undefined, explicitTab?: string | null): ParsedComponentRef | null {
    if (typeof rawInput !== "string") return null;
    let body = rawInput.trim();
    if (body === "" || body.length > MAX_COMPONENT_REF_TARGET_LENGTH || hasControlChar(body)) return null;
    if (/^ref:/iu.test(body)) {
        body = body.slice(4).trim();
        if (body === "") return null;
    }

    const segments = splitTopLevelPipes(body);
    if (!segments || segments.length === 0) return null;

    const selectorSegments: string[] = [segments[0]!];
    let parsedTab: string | null = null;

    for (let i = 1; i < segments.length; i += 1) {
        const seg = segments[i]!.trim();
        const optMatch = /^([A-Za-z][A-Za-z0-9_-]*)=(.*)$/u.exec(seg);
        if (optMatch) {
            const key = optMatch[1]!.toLowerCase();
            const val = optMatch[2]!.trim();
            if (key === "tab" && val !== "" && !hasControlChar(val)) {
                parsedTab = val;
            }
            continue;
        }
        // 非 `key=value` 顶层竖线（如 SVG 命名空间选择器 `svg|path`）原样保留在选择器内。
        selectorSegments.push(segments[i]!);
    }

    const selectorBody = selectorSegments.join("|").trim();
    if (selectorBody === "") return null;

    let scope: string | null = null;
    let selector = selectorBody;
    const colonAt = findTopLevelDoubleColon(selectorBody);
    if (colonAt > 0) {
        const candidateScope = selectorBody.slice(0, colonAt).trim();
        const restSelector = selectorBody.slice(colonAt + 2).trim();
        const looksLikePseudoElement = HTML_TAG_ONLY_PATTERN.test(candidateScope) && CSS_PSEUDO_ELEMENT_HEAD.test(restSelector);
        if (SCOPE_NAME_PATTERN.test(candidateScope) && !looksLikePseudoElement) {
            if (restSelector === "") return null;
            scope = candidateScope;
            selector = restSelector;
        }
    }

    if (selector === "") return null;
    const cleanExplicitTab = typeof explicitTab === "string" && explicitTab.trim() !== "" && !hasControlChar(explicitTab.trim())
        ? explicitTab.trim()
        : null;
    const tab = cleanExplicitTab ?? parsedTab;
    const raw = scope !== null ? `${scope}::${selector}` : selector;

    return {raw, scope, selector, tab};
}

/**
 * 线性扫描文本中的 `@[显示名称](ref:<target>)` 记号：
 * - 支持显示名称内成对嵌套 `[...]` 与 `\[`、`\]` 转义；
 * - 支持 `<target>` 内带空格、引号、`[data-attr="..."]`、`:nth-child(...)` 等任意平衡括号选择器；
 * - `\` 转义的 `\@[...]`、跨行或未闭合写法原样跳过，不与普通 Markdown `[文字](url)` 或 `![图](url)` 冲突。
 */
export function scanComponentRefs(text: string): InlineComponentRefToken[] {
    if (typeof text !== "string" || !text.includes("@[")) return [];
    const tokens: InlineComponentRefToken[] = [];
    let i = 0;

    while (i < text.length) {
        const atIdx = text.indexOf("@[", i);
        if (atIdx < 0) break;

        let backslashes = 0;
        for (let b = atIdx - 1; b >= 0 && text[b] === "\\"; b -= 1) backslashes += 1;
        if (backslashes % 2 === 1) {
            i = atIdx + 2;
            continue;
        }

        const labelStart = atIdx + 2;
        let bracketDepth = 1;
        let j = labelStart;
        while (j < text.length) {
            const ch = text[j]!;
            if (ch === "\n" || ch === "\r") break;
            if (ch === "\\") {
                j += 2;
                continue;
            }
            if (ch === "[") {
                bracketDepth += 1;
                j += 1;
                continue;
            }
            if (ch === "]") {
                bracketDepth -= 1;
                if (bracketDepth === 0) break;
                j += 1;
                continue;
            }
            j += 1;
        }

        if (bracketDepth !== 0) {
            i = atIdx + 2;
            continue;
        }

        const rawLabel = text.slice(labelStart, j).replace(/\\([[\]\\])/gu, "$1").replace(/\s+/gu, " ").trim();
        if (
            rawLabel === ""
            || rawLabel.length > MAX_COMPONENT_REF_LABEL_LENGTH
            || hasControlChar(rawLabel)
            || text[j + 1] !== "("
            || !/^ref:/iu.test(text.slice(j + 2, j + 6))
        ) {
            i = atIdx + 2;
            continue;
        }

        const targetStart = j + 6;
        let parenDepth = 1;
        let sqDepth = 0;
        let quote: '"' | "'" | null = null;
        let k = targetStart;
        while (k < text.length) {
            const c = text[k]!;
            if (c === "\n" || c === "\r") break;
            if (quote !== null) {
                if (c === "\\") {
                    k += 2;
                    continue;
                }
                if (c === quote) quote = null;
                k += 1;
                continue;
            }
            if (c === '"' || c === "'") {
                quote = c;
                k += 1;
                continue;
            }
            if (c === "\\") {
                k += 2;
                continue;
            }
            if (c === "[") {
                sqDepth += 1;
                k += 1;
                continue;
            }
            if (c === "]") {
                if (sqDepth <= 0) break;
                sqDepth -= 1;
                k += 1;
                continue;
            }
            if (sqDepth === 0) {
                if (c === "(") {
                    parenDepth += 1;
                    k += 1;
                    continue;
                }
                if (c === ")") {
                    parenDepth -= 1;
                    if (parenDepth === 0) break;
                    k += 1;
                    continue;
                }
            }
            k += 1;
        }

        if (parenDepth !== 0 || sqDepth !== 0 || quote !== null) {
            i = atIdx + 2;
            continue;
        }

        const parsed = parseComponentRefTarget(text.slice(targetStart, k));
        if (!parsed) {
            i = atIdx + 2;
            continue;
        }

        tokens.push({
            start: atIdx,
            end: k + 1,
            rawText: text.slice(atIdx, k + 1),
            label: rawLabel,
            target: parsed,
        });
        i = k + 1;
    }

    return tokens;
}

/** 将文本中的 `@[显示名称](ref:<target>)` 还原为纯显示名称（供题面提取、摘要纯文本等只读场景使用）。 */
export function stripComponentRefSyntax(text: string): string {
    const tokens = scanComponentRefs(text);
    if (tokens.length === 0) return text;
    let out = "";
    let cursor = 0;
    for (const tok of tokens) {
        out += text.slice(cursor, tok.start);
        out += tok.label;
        cursor = tok.end;
    }
    out += text.slice(cursor);
    return out;
}
