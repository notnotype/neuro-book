/**
 * `bash` 方言判定时要做的两种展开（docs/specs/agent/permissions.md 输出 16）：花括号与参数里的通配符。shell 先展开再交给程序，展开出的
 * 词可能就是被拦的选项（`printf {-v,HOME,/x}`、工作目录里有名为 `-delete` 的文件时 `find . -[d]elete`），只读判断要看展开之后的样子。
 *
 * 花括号只看写法，解析时就展开；通配符要看磁盘，由审批钩子在判定时按命令的工作目录展开（`expandOnDisk`）。两者都只认常见写法，认不出
 * 的交回 null，调用方按“算不出来”处理。读目录经调用方给的 `DirectoryReader`：方言单元不碰磁盘，读盘的是审批（只读）。语义照真实 shell（`pi-natives` 内嵌的 brush）对过：没有匹配时原样留下，不匹配以 `.` 开头的名字
 * （模式那一段以 `.` 开头时除外），按码位排序；brush 的 `{01..3}` 不补零，这里也不补。
 */

import type {GlobPart, WordPart} from "unbash";

/** 展开通配符时读磁盘：只读两样，路径都是本机的绝对路径。出错（不存在除外）时抛出，展开整个按算不出来。 */
export interface DirectoryReader {
    /** 目录里的名字（不含 `.`、`..`）；不存在或不是目录时 null。 */
    names(path: string): Promise<readonly string[] | null>;
    /** 不跟随链接看这个路径：目录、别的，不存在时 null。 */
    kind(path: string): Promise<"directory" | "other" | null>;
}

/** 模式里的一个片段：字面文字、`*`、`?`，或换成 JS 字符类的方括号。 */
export type GlobToken = {readonly text: string} | {readonly any: "*" | "?"} | {readonly bracket: string};
/** 一个带通配符的参数：`source` 是去掉引号后的原文（没有匹配时 shell 原样交给程序的就是它）。 */
export interface GlobPattern {
    readonly source: string;
    readonly tokens: readonly GlobToken[];
}

/** 一次展开最多交出的词数、最多读的目录项：超过的不再是模型通常的写法，按算不出来处理。 */
const MAX_FIELDS = 1_000;
const MAX_ENTRIES = 20_000;

/** 只含这些字符的花括号正文才展开；带引号、转义、展开或通配符的认不出。 */
const PLAIN_BRACE = /^[^'"\\$`*?[\]]*$/u;

/**
 * 展开一段花括号原文（`{a,b{c,d}}`、`{1..3}`、`{a..c}`）。最外层没有逗号、又不是序列的原样交回（`{a}` 就是 `{a}`）。
 * 写法认不出或展开太多时 null。
 */
export function expandBraces(text: string): readonly string[] | null {
    if (!PLAIN_BRACE.test(text)) return null;
    const out = braces(text);
    return out !== null && out.length <= MAX_FIELDS ? out : null;
}

function braces(text: string): string[] | null {
    for (let open = text.indexOf("{"); open !== -1; open = text.indexOf("{", open + 1)) {
        const close = matching(text, open);
        if (close === -1) continue;
        const body = text.slice(open + 1, close);
        const items = alternatives(body) ?? sequence(body);
        if (items === null) continue;
        const prefix = text.slice(0, open);
        const rest = braces(text.slice(close + 1));
        if (rest === null) return null;
        const out: string[] = [];
        for (const item of items) {
            const expanded = braces(item);
            if (expanded === null) return null;
            for (const head of expanded) for (const tail of rest) out.push(prefix + head + tail);
            if (out.length > MAX_FIELDS) return null;
        }
        return out;
    }
    return [text];
}

/** 与 `open` 处的 `{` 配对的 `}`；没有时 -1。 */
function matching(text: string, open: number): number {
    let depth = 0;
    for (let at = open; at < text.length; at += 1) {
        if (text[at] === "{") depth += 1;
        else if (text[at] === "}" && (depth -= 1) === 0) return at;
    }
    return -1;
}

/** 最外层按逗号拆；没有最外层逗号时 null。 */
function alternatives(body: string): string[] | null {
    const items: string[] = [];
    let depth = 0;
    let start = 0;
    for (let at = 0; at < body.length; at += 1) {
        if (body[at] === "{") depth += 1;
        else if (body[at] === "}") depth -= 1;
        else if (body[at] === "," && depth === 0) {
            items.push(body.slice(start, at));
            start = at + 1;
        }
    }
    if (items.length === 0) return null;
    items.push(body.slice(start));
    return items;
}

/** `x..y` 或 `x..y..步长`，两端同为整数或同为单个字母。 */
function sequence(body: string): string[] | null {
    const numbers = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/u.exec(body);
    const letters = numbers === null ? /^([A-Za-z])\.\.([A-Za-z])(?:\.\.(-?\d+))?$/u.exec(body) : null;
    const match = numbers ?? letters;
    if (match === null) return null;
    const from = numbers !== null ? Number(match[1]) : match[1]!.charCodeAt(0);
    const to = numbers !== null ? Number(match[2]) : match[2]!.charCodeAt(0);
    const step = Math.abs(Number(match[3] ?? "1")) || 1;
    if (Math.abs(to - from) / step > MAX_FIELDS) return null;
    const out: string[] = [];
    for (let value = from; from <= to ? value <= to : value >= to; value += from <= to ? step : -step) out.push(numbers !== null ? String(value) : String.fromCharCode(value));
    return out;
}

/** POSIX 字符类换成 JS 的写法；只认常见的几个。 */
const CLASSES: Readonly<Record<string, string>> = {
    alpha: "\\p{L}", digit: "0-9", alnum: "\\p{L}0-9", upper: "\\p{Lu}", lower: "\\p{Ll}", space: "\\s", blank: " \\t",
    punct: "!-\\/:-@\\[-`{-~", xdigit: "0-9A-Fa-f", word: "\\p{L}0-9_",
};

/**
 * 方括号模式换成 JS 字符类（带 `u` 标志用）。带引号、转义的认不出（`[a\-z]` 去掉转义就成了范围，会漏掉 `-`），交回 null。
 */
export function bracketClass(part: GlobPart): string | null {
    const text = part.text;
    if (/['"\\$`]/u.test(text) || !text.startsWith("[") || !text.endsWith("]")) return null;
    let body = text.slice(1, -1);
    let negate = false;
    if (body.startsWith("!") || body.startsWith("^")) {
        negate = true;
        body = body.slice(1);
    }
    const escape = (char: string): string => (/[\\\]^\-[]/u.test(char) ? `\\${char}` : char);
    let out = "";
    for (let at = 0; at < body.length;) {
        if (body.startsWith("[:", at)) {
            const end = body.indexOf(":]", at + 2);
            const name = end === -1 ? undefined : CLASSES[body.slice(at + 2, end)];
            if (name === undefined) return null;
            out += name;
            at = end + 2;
            continue;
        }
        if (body.startsWith("[=", at) || body.startsWith("[.", at)) return null;
        const char = String.fromCodePoint(body.codePointAt(at)!);
        const next = at + char.length;
        if (body[next] === "-" && next + 1 < body.length) {
            const last = String.fromCodePoint(body.codePointAt(next + 1)!);
            out += `${escape(char)}-${escape(last)}`;
            at = next + 1 + last.length;
            continue;
        }
        out += escape(char);
        at = next;
    }
    if (out === "") return null;
    // 方括号不匹配 `/`；取反的也一样。
    return negate ? `[^/${out}]` : `[${out}]`;
}

/** 词的一个片段换成模式片段；不是字面也不是通配符时 null。 */
export function globTokenOf(part: WordPart): GlobToken | null {
    switch (part.type) {
        case "Literal":
        case "SingleQuoted":
        case "AnsiCQuoted":
            return {text: part.value};
        case "DoubleQuoted":
            return part.parts.every((child) => child.type === "Literal") ? {text: part.parts.map((child) => (child as {value: string}).value).join("")} : null;
        case "Glob":
            if (part.kind === "bracket") {
                const bracket = bracketClass(part);
                return bracket === null ? null : {bracket};
            }
            return {any: part.kind === "star" ? "*" : "?"};
        default:
            return null;
    }
}

const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&");

/** 按 `/` 切成段：每段要么是字面的名字，要么是要读目录匹配的正则。 */
function segmentsOf(tokens: readonly GlobToken[]): ({readonly name: string} | {readonly regex: RegExp; readonly dot: boolean})[] {
    const segments: GlobToken[][] = [[]];
    for (const token of tokens) {
        if (!("text" in token)) {
            segments.at(-1)!.push(token);
            continue;
        }
        const pieces = token.text.split("/");
        pieces.forEach((piece, index) => {
            if (index > 0) segments.push([]);
            if (piece !== "") segments.at(-1)!.push({text: piece});
        });
    }
    return segments.map((segment) => {
        if (segment.every((token) => "text" in token)) return {name: segment.map((token) => (token as {text: string}).text).join("")};
        const source = segment.map((token) => ("text" in token ? escapeRegExp(token.text) : "any" in token ? (token.any === "*" ? "[^/]*" : "[^/]") : token.bracket)).join("");
        const first = segment[0]!;
        return {regex: new RegExp(`^${source}$`, "u"), dot: "text" in first && first.text.startsWith(".")};
    });
}

/** 在目录后接一个名字。只用 `/`：Windows 的文件接口同样认它。 */
const joinPath = (base: string, name: string): string => (base.endsWith("/") || base.endsWith("\\") ? `${base}${name}` : `${base}/${name}`);

/**
 * 按磁盘展开一个通配符参数，照 shell 的写法交回各个词（`sub/*.md` 交回 `sub/a.md`）；没有匹配时交回原文。`cwd` 是命令的工作目录，
 * 为 null（算不出来）时只能展开绝对路径。以 `~` 开头、读目录出错（不存在除外）、匹配太多时交回 null。
 */
export async function expandOnDisk(pattern: GlobPattern, cwd: string | null, reader: DirectoryReader): Promise<readonly string[] | null> {
    try {
        return await expandWith(pattern, cwd, reader);
    } catch {
        // 读目录出错（权限、I/O）：展不开，调用方按算不出来处理，不再往上抛。
        return null;
    }
}

async function expandWith(pattern: GlobPattern, cwd: string | null, reader: DirectoryReader): Promise<readonly string[] | null> {
    if (pattern.source.startsWith("~")) return null;
    const absolute = pattern.source.startsWith("/");
    if (!absolute && cwd === null) return null;
    const segments = segmentsOf(pattern.tokens);
    // 每个候选：真实路径与 shell 交给程序的写法（各段按原样用 `/` 连起来）。
    let found: {readonly path: string; readonly shown: readonly string[]}[] = [{path: absolute ? "/" : cwd!, shown: []}];
    let entries = 0;
    for (const [index, segment] of segments.entries()) {
        const last = index === segments.length - 1;
        if ("name" in segment) {
            // 开头的空段是绝对路径的根，结尾的空段是模式以 `/` 结尾（只要目录）。
            found = found.map((item) => ({path: segment.name === "" ? item.path : joinPath(item.path, segment.name), shown: [...item.shown, segment.name]}));
            if (last && segment.name === "" && index > 0) found = await only(found, reader, (kind) => kind === "directory");
            continue;
        }
        const next: typeof found = [];
        for (const item of found) {
            const names = await reader.names(item.path);
            if (names === null) continue;
            entries += names.length;
            if (entries > MAX_ENTRIES) return null;
            for (const name of [...names].sort()) {
                if ((name.startsWith(".") && !segment.dot) || name === "." || name === ".." || !segment.regex.test(name)) continue;
                next.push({path: joinPath(item.path, name), shown: [...item.shown, name]});
            }
        }
        if (next.length > MAX_FIELDS) return null;
        found = next;
    }
    // 最后一段是字面名字时，shell 只留存在的路径；全是字面的段不会走到这里（没有通配符就不展开）。
    if (found.length > 0 && "name" in segments.at(-1)!) found = await only(found, reader, () => true);
    return found.length === 0 ? [pattern.source] : found.map((item) => item.shown.join("/"));
}

/** 留下存在且满足条件的。 */
async function only<T extends {readonly path: string}>(items: readonly T[], reader: DirectoryReader, keep: (kind: "directory" | "other") => boolean): Promise<T[]> {
    const kept: T[] = [];
    for (const item of items) {
        const kind = await reader.kind(item.path);
        if (kind !== null && keep(kind)) kept.push(item);
    }
    return kept;
}
