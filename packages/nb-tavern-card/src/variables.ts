/**
 * 读出变量脚本（MVU，MagVarUpdate）在卡里声明的变量与初值（docs/specs/roleplay/trial.md 输出 33）。只读它写成数据的部分：世界书里名字带
 * `[initvar]` 的条目与 `<initvar>` 块，JSON 或 YAML；从不执行卡里的脚本，写成脚本的初值读不出就当没有。
 *
 * 输入是陌生人写的：YAML 只认缩进的键值、列表与普通标量，锚点、标签、多行文字都不认；行数、深度、变量数都有上限，逐行扫一遍，不回溯。
 */

export const VARIABLES_MAX = 60;
const SOURCES_MAX = 8;
const SOURCE_CHARS_MAX = 60_000;
const LINES_MAX = 2000;
const DEPTH_MAX = 12;
const KEY_MAX = 80;
const LABEL_MAX = 40;
const TEXT_MAX = 120;

interface Common {
    readonly key: string;
    readonly label: string;
    readonly note?: string;
}
/** 和扮演的规则变量同一个形状；卡里没有声明取值范围，所以没有“几选一”。 */
export type CardVariable =
    | (Common & {readonly type: "number"; readonly initial: number; readonly min?: number; readonly max?: number})
    | (Common & {readonly type: "boolean"; readonly initial: boolean})
    | (Common & {readonly type: "string"; readonly initial: string});

type Json = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

class YamlError extends Error {}

interface Line {
    readonly indent: number;
    readonly text: string;
}

/** 引号外、前面是空白的 `#` 起是注释。 */
function withoutComment(text: string): string {
    let quote = "";
    for (let at = 0; at < text.length; at += 1) {
        const char = text[at]!;
        if (quote !== "") {
            if (char === "\\" && quote === "\"") at += 1;
            else if (char === quote) quote = "";
        } else if ((char === "\"" || char === "'") && (at === 0 || /[\s:[,{-]/u.test(text[at - 1]!))) quote = char;
        else if (char === "#" && (at === 0 || /\s/u.test(text[at - 1]!))) return text.slice(0, at);
    }
    return text;
}

/** 键后面的冒号在哪里；引号里的不算。没有是 -1。 */
function colonOf(text: string): number {
    const quote = text[0] === "\"" || text[0] === "'" ? text[0] : "";
    const from = quote === "" ? 0 : text.indexOf(quote, 1) + 1;
    if (quote !== "" && from === 0) return -1;
    for (let at = text.indexOf(":", from); at >= 0; at = text.indexOf(":", at + 1)) if (at + 1 === text.length || /\s/u.test(text[at + 1]!)) return at;
    return -1;
}

function scalar(source: string, depth: number): unknown {
    const text = source.trim();
    if (text === "" || text === "~" || text === "null") return null;
    if (/^[|>&*!%@`]/u.test(text)) throw new YamlError("不认的写法");
    if (text[0] === "\"") {
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw new YamlError("引号没有收");
        }
    }
    if (text[0] === "'") {
        if (text.length < 2 || !text.endsWith("'")) throw new YamlError("引号没有收");
        return text.slice(1, -1).replaceAll("''", "'");
    }
    if (text[0] === "[" || text[0] === "{") return flow(text, depth);
    if (text === "true" || text === "false") return text === "true";
    return /^[+-]?\d{1,15}(?:\.\d{1,10})?$/u.test(text) ? Number(text) : text;
}

/** 写在一行里的列表与对象。 */
function flow(text: string, depth: number): unknown {
    if (depth > DEPTH_MAX) throw new YamlError("太深");
    const close = text[0] === "[" ? "]" : "}";
    if (!text.endsWith(close) || text.length < 2) throw new YamlError("括号没有收");
    const parts: string[] = [];
    let level = 0;
    let quote = "";
    let from = 1;
    for (let at = 1; at < text.length - 1; at += 1) {
        const char = text[at]!;
        if (quote !== "") {
            if (char === "\\" && quote === "\"") at += 1;
            else if (char === quote) quote = "";
        } else if (char === "\"" || char === "'") quote = char;
        else if (char === "[" || char === "{") level += 1;
        else if (char === "]" || char === "}") level -= 1;
        else if (char === "," && level === 0) {
            parts.push(text.slice(from, at));
            from = at + 1;
        }
    }
    const rest = text.slice(from, -1);
    if (rest.trim() !== "") parts.push(rest);
    if (close === "]") return parts.map((part) => scalar(part, depth + 1));
    return record(parts.map((part): [string, unknown] => {
        const colon = colonOf(part.trim());
        if (colon < 0) throw new YamlError("缺冒号");
        return [keyOf(part.trim().slice(0, colon)), scalar(part.trim().slice(colon + 1), depth + 1)];
    }));
}

const keyOf = (text: string): string => String(scalar(text, 0) ?? "");
/** 不带原型：`__proto__` 只是一个普通的键。 */
const record = (entries: readonly (readonly [string, unknown])[]): Json => {
    const made = Object.create(null) as Record<string, unknown>;
    for (const [key, value] of entries) made[key] = value;
    return made;
};

/** 读一份够用的 YAML；读不懂是 undefined。 */
export function parseYaml(source: string): unknown {
    const raw = source.replace(/\r\n?/gu, "\n").split("\n");
    if (raw.length > LINES_MAX) return undefined;
    const lines = raw.flatMap((line): Line[] => {
        const text = withoutComment(line).trimEnd();
        const indent = text.length - text.trimStart().length;
        return text.trim() === "" || text.trim() === "---" ? [] : [{indent, text: text.slice(indent)}];
    });
    // 用制表符缩进时层次说不清，不猜。
    if (raw.some((line) => /^ *\t/u.test(line) && line.trim() !== "")) return undefined;
    let at = 0;
    const block = (indent: number, depth: number): unknown => {
        if (depth > DEPTH_MAX) throw new YamlError("太深");
        const isList = (text: string): boolean => text === "-" || text.startsWith("- ");
        if (isList(lines[at]!.text)) {
            const items: unknown[] = [];
            while (at < lines.length && lines[at]!.indent === indent && isList(lines[at]!.text)) {
                const {text} = lines[at]!;
                const body = text.slice(1).trimStart();
                const inner = indent + text.length - body.length;
                if (body === "") items.push(below(indent, depth));
                else if (colonOf(body) < 0 || /^[[{"']/u.test(body)) {
                    items.push(scalar(body, depth));
                    at += 1;
                } else {
                    // `- 键: 值`：当成从那一列开始的一块。
                    lines[at] = {indent: inner, text: body};
                    items.push(block(inner, depth + 1));
                }
            }
            return items;
        }
        const entries: [string, unknown][] = [];
        while (at < lines.length && lines[at]!.indent === indent && !isList(lines[at]!.text)) {
            const {text} = lines[at]!;
            const colon = colonOf(text);
            if (colon < 0) throw new YamlError("缺冒号");
            const value = text.slice(colon + 1).trim();
            const key = keyOf(text.slice(0, colon));
            if (value === "") entries.push([key, below(indent, depth)]);
            else {
                entries.push([key, scalar(value, depth)]);
                at += 1;
            }
        }
        return record(entries);
    };
    /** 键或 `-` 后面空着：下一行缩进更深就是它的内容；列表可以和键对齐。 */
    const below = (indent: number, depth: number): unknown => {
        at += 1;
        const next = lines[at];
        if (next === undefined || next.indent < indent || (next.indent === indent && !next.text.startsWith("- "))) return null;
        return block(next.indent, depth + 1);
    };
    try {
        if (lines.length === 0) return undefined;
        const value = block(lines[0]!.indent, 0);
        return at === lines.length ? value : undefined;
    } catch (error) {
        if (error instanceof YamlError) return undefined;
        throw error;
    }
}

/** JSON 先试；它和 YAML 都读不懂时是 undefined。外面的代码围栏先去掉。 */
function parseData(source: string): unknown {
    const text = source.trim().replace(/^```[a-z0-9]{0,12}[ \t]*\n/iu, "").replace(/\n?```$/u, "");
    if (text.trim() === "") return undefined;
    // 深得解析不了的会抛错，落到下面按读不懂算；解析得了的，遍历时另有深度上限。
    if (/^\s*[[{]/u.test(text)) {
        try {
            return JSON.parse(text) as unknown;
        } catch {
            // 写成 JSON 样子的 YAML 也有，接着按 YAML 试。
        }
    }
    return parseYaml(text);
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** `<initvar>…</initvar>` 里面的文字。 */
function blocksOf(source: string): string[] {
    const lower = source.toLowerCase();
    const found: string[] = [];
    for (let at = lower.indexOf("<initvar>"); at >= 0 && found.length < SOURCES_MAX; at = lower.indexOf("<initvar>", at)) {
        const end = lower.indexOf("</initvar>", at);
        found.push(source.slice(at + 9, end < 0 ? undefined : end));
        if (end < 0) break;
        at = end;
    }
    return found;
}

/** 名字写进表达式要认得出：别的字符换成下划线，开头不能是数字。 */
function pathPart(raw: string): string {
    const plain = raw.trim().replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/gu, "");
    return plain === "" ? "" : /^\p{N}/u.test(plain) ? `_${plain}` : plain;
}

const NUMBER = /^[+-]?\d{1,12}(?:\.\d{1,4})?$/u;
/** `100/200` 与 `80%` 这类写成文字的条。 */
const RATIO = /^(\d{1,9}(?:\.\d{1,4})?)\s*\/\s*(\d{1,9}(?:\.\d{1,4})?)$/u;

function typed(value: unknown): {readonly type: "number"; readonly initial: number; readonly min?: number; readonly max?: number} | {readonly type: "boolean"; readonly initial: boolean} | {readonly type: "string"; readonly initial: string} | null {
    if (typeof value === "boolean") return {type: "boolean", initial: value};
    const count = typeof value === "number" ? value : typeof value === "string" && NUMBER.test(value.trim()) ? Number(value) : null;
    if (count !== null) return Math.abs(count) > 1e12 || !Number.isFinite(count) ? null : {type: "number", initial: Math.round(count * 1e4) / 1e4};
    if (typeof value !== "string") return null;
    const words = value.replace(/\s+/gu, " ").trim();
    const ratio = RATIO.exec(words);
    if (ratio !== null && Number(ratio[1]) <= Number(ratio[2]) && Number(ratio[2]) > 0) return {type: "number", initial: Number(ratio[1]), min: 0, max: Number(ratio[2])};
    // 模板与脚本的初值要跑起来才知道，不当文字收。
    return /\$\{|\{\{|<%/u.test(words) ? null : {type: "string", initial: words.slice(0, TEXT_MAX)};
}

/** MVU 的一个值常写成 `[初值, "什么时候变"]`。 */
const isPair = (value: unknown): value is readonly [unknown, string] => Array.isArray(value) && value.length === 2 && (typeof value[0] !== "object" || value[0] === null) && typeof value[1] === "string";

function collect(value: unknown, path: readonly string[], found: Map<string, CardVariable>): void {
    if (path.length > DEPTH_MAX || found.size >= VARIABLES_MAX) return;
    if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            // `$meta` 这类以 `$` 开头的是给脚本看的说明。
            const part = key.startsWith("$") ? "" : pathPart(key);
            if (part !== "") collect(item, [...path, part], found);
        }
        return;
    }
    const pair = isPair(value) ? value : null;
    // 别的列表没有对得上的变量类型，不收。
    if (path.length === 0 || (Array.isArray(value) && pair === null)) return;
    const key = path.join(".");
    const kind = typed(pair === null ? value : pair[0]);
    if (kind === null || key.length > KEY_MAX || found.has(key)) return;
    const note = pair === null ? "" : pair[1].replace(/\s+/gu, " ").trim().slice(0, 200);
    found.set(key, {key, label: path.slice(-2).join(" · ").slice(0, LABEL_MAX), ...kind, ...(note === "" ? {} : {note})});
}

/** 名字里带 `[initvar]` 的条目：正文是变量的初值，不是给主持看的设定。 */
export function isInitialValues(entry: Json): boolean {
    return /\[initvar\]/iu.test(`${text(entry["comment"])} ${text(entry["name"])}`);
}

/** `data` 是卡、`book` 是其中的世界书：都是清洗之前的原文。 */
export function readVariables(data: Json, book: Json): CardVariable[] {
    const raw = book["entries"];
    const entries = (Array.isArray(raw) ? raw : isObject(raw) ? Object.values(raw) : []).filter(isObject);
    const sources: string[] = [];
    for (const entry of entries) {
        const body = text(entry["content"]);
        const inner = blocksOf(body);
        if (inner.length > 0) sources.push(...inner);
        else if (isInitialValues(entry)) sources.push(body);
    }
    for (const field of ["first_mes", "description", "scenario"]) sources.push(...blocksOf(text(data[field])));
    const found = new Map<string, CardVariable>();
    for (const source of sources.slice(0, SOURCES_MAX)) if (source.length <= SOURCE_CHARS_MAX) collect(parseData(source), [], found);
    return [...found.values()];
}
