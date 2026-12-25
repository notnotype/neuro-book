/**
 * 清洗卡里的一段文字：去掉要靠脚本、变量、模板或网页才有意义的部分，留下能读的文字，并记下去掉了什么。
 *
 * - 这里不是安全边界：清洗后的文字照样当不可信文字，界面按纯文字显示、给模型时放进材料块（docs/specs/roleplay/untrusted-text.md）。
 *   漏认的写法只会当普通文字留下。
 * - 输入是陌生人写的，所以不用会回溯的写法：成对的块用 `indexOf` 找，正则里的重复都有上限。
 */

/** 去掉的内容按玩法分组。 */
export const REMOVED_GROUPS = ["variables", "scripts", "markup", "random", "images"] as const;
export type RemovedGroup = (typeof REMOVED_GROUPS)[number];

export interface Removed {
    readonly group: RemovedGroup;
    readonly source: string;
}

export interface Cleaned {
    readonly text: string;
    readonly removed: readonly Removed[];
    /** 不认识的宏，原样留在文字里。 */
    readonly unknownMacros: readonly string[];
}

/** 玩家的名字每一局不同，留到用的时候再换（`fillUser`）。 */
export const USER_MACRO = "{{user}}";

const BLOCK_TAGS: ReadonlyArray<readonly [tag: string, group: RemovedGroup]> = [
    ["script", "scripts"],
    ["style", "markup"],
    ["iframe", "markup"],
    ["svg", "markup"],
    ["object", "markup"],
    ["template", "markup"],
    ["canvas", "markup"],
    ["noscript", "markup"],
    ["updatevariable", "variables"],
    ["initvar", "variables"],
    ["status_current_variable", "variables"],
];
const LINE_BREAK_TAGS = new Set(["br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "details", "summary", "section", "article"]);
const HTML_TAGS = new Set([
    ...LINE_BREAK_TAGS,
    "a", "b", "i", "u", "s", "em", "strong", "small", "big", "span", "font", "center", "table", "thead", "tbody", "td", "th", "ul", "ol", "hr", "button", "input", "label", "form", "select",
    "option", "textarea", "html", "head", "body", "meta", "link", "title", "embed", "video", "audio", "source", "blockquote", "code", "pre", "sub", "sup", "main", "header", "footer", "nav",
    "script", "style", "iframe", "svg", "path", "object", "template", "canvas", "noscript", "statusplaceholderimpl",
]);
const VARIABLE_MACRO = /^(?:(?:set|get|add|inc|dec)(?:global)?var|(?:get|format)_(?:message|chat|global|character|preset|script)_variable|stat_data)\b/iu;
const SAMPLE_MAX = 400;
const PASSES_MAX = 6;
const BLOCK_ROUNDS_MAX = 4;

/** 去掉一对标签连同中间的内容；没有结束标签时去到末尾。 */
function stripBlocks(text: string, tag: string, group: RemovedGroup, removed: Removed[]): string {
    const lower = text.toLowerCase();
    const open = `<${tag}`;
    const close = `</${tag}`;
    let result = "";
    let from = 0;
    for (;;) {
        const start = lower.indexOf(open, from);
        if (start < 0) return result + text.slice(from);
        // `<scripture>` 这类只是开头相同的写法不算。
        if (/[a-z0-9_-]/u.test(lower[start + open.length] ?? "")) {
            result += text.slice(from, start + open.length);
            from = start + open.length;
            continue;
        }
        result += text.slice(from, start);
        const closing = lower.indexOf(close, start);
        const end = closing < 0 ? -1 : lower.indexOf(">", closing);
        const stop = end < 0 ? text.length : end + 1;
        removed.push({group, source: text.slice(start, Math.min(stop, start + SAMPLE_MAX))});
        from = stop;
    }
}

function stripDelimited(text: string, open: string, close: string, group: RemovedGroup, removed: Removed[]): string {
    let result = "";
    let from = 0;
    for (;;) {
        const start = text.indexOf(open, from);
        if (start < 0) return result + text.slice(from);
        const end = text.indexOf(close, start + open.length);
        const stop = end < 0 ? text.length : end + close.length;
        result += text.slice(from, start);
        removed.push({group, source: text.slice(start, Math.min(stop, start + SAMPLE_MAX))});
        from = stop;
    }
}

const TAG_CHARS_MAX = 4000;

/** 从标签名后面走到它的 `>`：写在引号里的 `>`（例如 `onclick="fetch(x).catch(e => 1)"`）不算结束。不是一个写完的标签时是 -1。 */
function endOfTag(text: string, from: number): number {
    const stop = Math.min(text.length, from + TAG_CHARS_MAX);
    let afterEquals = false;
    let at = from;
    while (at < stop) {
        const char = text[at]!;
        if (char === ">") return at + 1;
        if (char === "<") return -1;
        if (afterEquals && (char === "\"" || char === "'")) {
            const close = text.slice(at + 1, stop).indexOf(char);
            // 引号没有收尾：当普通字符，照旧到第一个 `>` 为止。
            if (close >= 0) at += close + 1;
        }
        if (!/\s/u.test(char)) afterEquals = char === "=";
        at += 1;
    }
    return -1;
}

/** 逐个处理标签；`replace` 交回 null 时原样留着。 */
function replaceTags(text: string, replace: (name: string, closing: boolean, raw: string) => string | null): string {
    let result = "";
    let from = 0;
    for (const match of text.matchAll(/<(\/?)([a-z][a-z0-9_-]{0,40})(?=[\s/>])/giu)) {
        if (match.index < from) continue;
        const end = endOfTag(text, match.index + match[0].length);
        if (end < 0) continue;
        const raw = text.slice(match.index, end);
        const kept = replace(match[2]!.toLowerCase(), match[1] === "/", raw);
        if (kept === null) continue;
        result += text.slice(from, match.index) + kept;
        from = end;
    }
    return result + text.slice(from);
}

function options(body: string): string {
    const list = body.includes("::") ? body.split("::") : body.split(",");
    return list.map((item) => item.trim()).filter((item) => item !== "").join("、");
}

function replaceMacros(text: string, charName: string, removed: Removed[], unknown: Set<string>): string {
    return text.replace(/\{\{([^{}]{0,2000})\}\}/gu, (raw, inner: string) => {
        const body = inner.trim();
        const name = body.toLowerCase();
        if (name === "user") return "\u0001user\u0002";
        if (name === "char") return charName;
        if (body.startsWith("//") || name === "trim" || name === "noop" || name === "") return "";
        if (name === "newline") return "\n";
        const random = /^(?:random|pick)\s*:{1,2}/iu.exec(body);
        if (random !== null) {
            removed.push({group: "random", source: raw.slice(0, SAMPLE_MAX)});
            return `（任选其一：${options(body.slice(random[0].length))}）`;
        }
        const roll = /^roll\s*:{0,2}\s*/iu.exec(body);
        if (roll !== null) {
            removed.push({group: "random", source: raw.slice(0, SAMPLE_MAX)});
            return `（掷骰：${body.slice(roll[0].length)}）`;
        }
        if (VARIABLE_MACRO.test(body)) {
            removed.push({group: "variables", source: raw.slice(0, SAMPLE_MAX)});
            return "";
        }
        unknown.add(raw.slice(0, 80));
        return `\u0001{${body}}\u0002`;
    });
}

function cleanOnce(source: string, charName: string, removed: Removed[], unknown: Set<string>): string {
    let text = source;
    // 去掉一块以后两边可能拼出新的一块，先把成对的块去净，再处理单个标签。
    for (let round = 0; round < BLOCK_ROUNDS_MAX; round += 1) {
        const before = text;
        text = stripDelimited(text, "<!--", "-->", "markup", removed);
        text = stripDelimited(text, "<%", "%>", "scripts", removed);
        for (const [tag, group] of BLOCK_TAGS) text = stripBlocks(text, tag, group, removed);
        if (text === before) break;
    }
    text = text.replace(/<!doctype(?=[\s>])[^<>]{0,400}>/giu, (raw) => {
        removed.push({group: "markup", source: raw});
        return "";
    });
    text = text.replace(/^[ \t]*@@[a-z_][^\n]{0,2000}$/gimu, (raw) => {
        removed.push({group: "scripts", source: raw.slice(0, SAMPLE_MAX)});
        return "";
    });
    text = text.replace(/!\[([^\]\n]{0,200})\]\((?:https?:)?\/\/[^)\s]{1,2000}\)/giu, (raw, alt: string) => {
        removed.push({group: "images", source: raw.slice(0, SAMPLE_MAX)});
        return alt;
    });
    text = replaceTags(text, (name, closing, raw) => {
        if (name === "user") return USER_MACRO;
        if (name === "char" || name === "bot") return charName;
        if (name === "img") {
            removed.push({group: "images", source: raw.slice(0, SAMPLE_MAX)});
            return "";
        }
        if (!HTML_TAGS.has(name)) return null;
        // 一对标签记一次。
        if (!closing) removed.push({group: "markup", source: raw.slice(0, SAMPLE_MAX)});
        return LINE_BREAK_TAGS.has(name) ? "\n" : "";
    });
    return replaceMacros(text, charName, removed, unknown);
}

/** 清洗一段文字。去掉一处以后两边可能又拼出一个标签或宏，所以做到不再变化，至多几遍。 */
export function cleanText(source: string, charName: string): Cleaned {
    const removed: Removed[] = [];
    const unknown = new Set<string>();
    // 占位用的两个控制字符先从原文里去掉，免得卡里自己写了它们。
    let text = source.replace(/\r\n?/gu, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, "");
    for (let pass = 0; pass < PASSES_MAX; pass += 1) {
        const next = cleanOnce(text, charName, removed, unknown);
        if (next === text) break;
        text = next;
    }
    text = text
        .replace(/\u0001user\u0002/gu, USER_MACRO)
        .replace(/\u0001\{([^\u0002]*)\}\u0002/gu, "{{$1}}")
        // 界面代码常放在代码围栏里，里面去空以后围栏也不留；网页的围栏去掉标签以后只剩文字，围栏同样不留。
        .replace(/```[a-z]{0,12}[ \t]*\n\s{0,2000}```/giu, "")
        .replace(/```html[ \t]*\n([^`]{0,20000})```/giu, "$1")
        .replace(/[ \t]+$/gmu, "")
        .replace(/\n{3,}/gu, "\n\n")
        .trim();
    return {text, removed, unknownMacros: [...unknown]};
}

/** 把玩家的名字填进文字。 */
export function fillUser(text: string, user: string): string {
    return text.replaceAll(USER_MACRO, user);
}

const BIDI_AND_CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu;

/** 一段开场的标题：头一个有字的行，至多这么多字。 */
const OPENING_TITLE_MAX = 24;

/** 拆成一个个字，`{{user}}` 整个算一个：截短时不会从它中间断开，半截的占位符换不成名字，会原样露给人看。 */
export function lettersOf(text: string): string[] {
    return text.match(/\{\{user\}\}|./gsu) ?? [];
}

export function openingTitle(opening: string): string {
    const line = opening.split("\n").find((item) => item.trim() !== "") ?? "";
    const whole = plainName(line, Number.POSITIVE_INFINITY);
    const parts = lettersOf(whole);
    return parts.length <= OPENING_TITLE_MAX ? whole : `${parts.slice(0, OPENING_TITLE_MAX - 1).join("")}…`;
}

/** 卡给的名字：单行，去掉控制字符与改变书写方向的字符，超长截短（docs/specs/roleplay/untrusted-text.md 输出 13）。 */
export function plainName(raw: string, max = 80): string {
    const name = raw.replace(/[\r\n\t]+/gu, " ").replace(BIDI_AND_CONTROL, "").replace(/ {2,}/gu, " ").trim();
    const letters = [...name];
    return letters.length <= max ? name : `${letters.slice(0, max - 1).join("")}…`;
}
