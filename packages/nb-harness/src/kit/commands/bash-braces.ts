/**
 * `bash` 方言的花括号展开（docs/specs/agent/permissions.md 输出 13）：shell 先展开花括号再交给程序，`git {init,-q} x` 就是
 * `git init -q x`，`bash {-c,…}` 就是 `bash -c …`。规则与“看不懂”的判断要看展开之后的词，否则拒绝规则拦不住、`find -exec`
 * 认不出。
 *
 * 只看写法，不碰磁盘；通配符不展开（规则按原文比对，输出 11）。语义照 `shell` 实际用的引擎（`pi-natives` 内嵌，与 bash 5.3 一致），
 * bash-braces.test.ts 拿同一批写法与真实引擎逐个比：端点带前导零时补齐到同宽（`{01..3}` 得 `01 02 03`），最外层没有逗号、又不是
 * 序列的原样留着（`{a}`）。空的分支在这里是空串；整个词展开成空、又没有引号时 shell 会丢掉它，由调用方按整个词判断。
 */

/** 一个词最多展开成多少个：超过的不是模型通常的写法，调用方按看不懂处理。 */
export const MAX_BRACE_FIELDS = 1_000;

/** 只含这些字符的花括号正文才展开；带引号、转义、展开或通配符的认不出。 */
const PLAIN_BRACE = /^[^'"\\$`*?[\]]*$/u;

/**
 * 展开一段花括号原文（`{a,b{c,d}}`、`{1..3}`、`{a..c}`）。最外层没有逗号、又不是序列的原样交回（`{a}` 就是 `{a}`）。
 * 写法认不出或展开太多时 null。
 */
export function expandBraces(text: string): readonly string[] | null {
    if (!PLAIN_BRACE.test(text)) return null;
    const out = braces(text);
    return out !== null && out.length <= MAX_BRACE_FIELDS ? out : null;
}

function braces(text: string): string[] | null {
    for (let open = text.indexOf("{"); open !== -1; open = text.indexOf("{", open + 1)) {
        const close = matching(text, open);
        if (close === -1) continue;
        const body = text.slice(open + 1, close);
        const items = alternatives(body) ?? sequence(body);
        if (items === null) continue;
        // 写法是序列、只是太长或认不出：shell 照样展开，不能当成原样留着的 `{…}`。
        if (items === UNREADABLE) return null;
        const prefix = text.slice(0, open);
        const rest = braces(text.slice(close + 1));
        if (rest === null) return null;
        const out: string[] = [];
        for (const item of items) {
            const expanded = braces(item);
            if (expanded === null) return null;
            for (const head of expanded) for (const tail of rest) out.push(prefix + head + tail);
            if (out.length > MAX_BRACE_FIELDS) return null;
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

/**
 * 引擎比 bash 宽：两端是任意单个 ASCII 字符或带 `+` 的整数也按序列展开（`{-..-}rf` 得 `-rf`）。这里不逐个照抄，形状像的一律认不出，
 * 不当成原样留着的字面量，否则拒绝规则看不到展开出来的选项。
 */
const LOOSE_SEQUENCE = /^(?:.|[-+]?\d+)\.\.(?:.|[-+]?\d+)(?:\.\.[-+]?\d+)?$/u;

const UNREADABLE = Symbol("unreadable");

/** `x..y` 或 `x..y..步长`，两端同为整数或同为单个字母；不是序列时 null，太长或认不出时 `UNREADABLE`。 */
function sequence(body: string): string[] | typeof UNREADABLE | null {
    const numbers = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/u.exec(body);
    const letters = numbers === null ? /^([A-Za-z])\.\.([A-Za-z])(?:\.\.(-?\d+))?$/u.exec(body) : null;
    const match = numbers ?? letters;
    if (match === null) return LOOSE_SEQUENCE.test(body) ? UNREADABLE : null;
    // 大小写混用的序列会经过反引号与反斜杠，shell 怎么处理它们不值得照抄：按看不懂算。
    if (letters !== null && /[a-z]/u.test(match[1]!) !== /[a-z]/u.test(match[2]!)) return UNREADABLE;
    const width = numbers !== null && [match[1]!, match[2]!].some((end) => /^-?0\d/u.test(end)) ? Math.max(match[1]!.length, match[2]!.length) : 0;
    const from = numbers !== null ? Number(match[1]) : match[1]!.charCodeAt(0);
    const to = numbers !== null ? Number(match[2]) : match[2]!.charCodeAt(0);
    const step = Math.abs(Number(match[3] ?? "1")) || 1;
    if (Math.abs(to - from) / step > MAX_BRACE_FIELDS) return UNREADABLE;
    const out: string[] = [];
    for (let value = from; from <= to ? value <= to : value >= to; value += from <= to ? step : -step) out.push(numbers !== null ? padded(value, width) : String.fromCharCode(value));
    return out;
}

/** 补零到 `width` 个字符，负号算在宽度里（`{-01..1}` 得 `-01 000 001`）。 */
const padded = (value: number, width: number): string => (value < 0 ? `-${String(-value).padStart(width - 1, "0")}` : String(value).padStart(width, "0"));
