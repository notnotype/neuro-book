/**
 * 规则变量用的表达式（docs/specs/roleplay/trial.md 输出 33）：算术、比较、逻辑、三元与读变量，另有几个固定的数学函数。
 *
 * 表达式来自规则包与导入的卡，都是别人写的，所以自己解析、自己求值，不把文字交给 JavaScript 执行；名字只经调用方给的 `read` 查，
 * 碰不到任何对象的属性与原型。长度、嵌套与步数都有上限，写成什么样都会很快结束。纯函数，前后端共用。
 */

export type ExprValue = number | boolean | string;
export type ExprProblem = "syntax" | "too-complex" | "unknown-name" | "type" | "not-finite";
export type ExprResult = {readonly ok: true; readonly value: ExprValue} | {readonly ok: false; readonly problem: ExprProblem; readonly detail: string};

export const EXPR_MAX = 300;
const DEPTH_MAX = 24;
const STEPS_MAX = 400;

type Node =
    | {readonly kind: "value"; readonly value: ExprValue}
    | {readonly kind: "name"; readonly path: string}
    | {readonly kind: "unary"; readonly op: "-" | "!"; readonly of: Node}
    | {readonly kind: "binary"; readonly op: string; readonly left: Node; readonly right: Node}
    | {readonly kind: "choose"; readonly when: Node; readonly yes: Node; readonly no: Node}
    | {readonly kind: "call"; readonly name: string; readonly args: readonly Node[]};

class ExprError extends Error {
    constructor(readonly problem: ExprProblem, detail: string) {
        super(detail);
    }
}

const TOKEN = /\s*(?:(\d{1,12}(?:\.\d{1,6})?)|("[^"\n]{0,120}"|'[^'\n]{0,120}')|([\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*)|(>=|<=|==|!=|&&|\|\||[-+*/%<>!?:(),]))/uy;
interface Token {
    readonly kind: "number" | "string" | "name" | "sign";
    readonly text: string;
}

function tokensOf(source: string): Token[] {
    const tokens: Token[] = [];
    TOKEN.lastIndex = 0;
    const end = source.trimEnd().length;
    while (TOKEN.lastIndex < end) {
        const at = TOKEN.lastIndex;
        const match = TOKEN.exec(source);
        if (match === null) throw new ExprError("syntax", `第 ${String(at + 1)} 个字认不出`);
        if (match[1] !== undefined) tokens.push({kind: "number", text: match[1]});
        else if (match[2] !== undefined) tokens.push({kind: "string", text: match[2].slice(1, -1)});
        else if (match[3] !== undefined) tokens.push({kind: "name", text: match[3]});
        else tokens.push({kind: "sign", text: match[4]!});
    }
    return tokens;
}

type Call = (...args: number[]) => number;
/** 参数个数写死：`max()` 这类没有参数的写法没有意义。 */
const CALLS: ReadonlyMap<string, {readonly min: number; readonly max: number; readonly run: Call}> = new Map([
    ["min", {min: 1, max: 8, run: Math.min}],
    ["max", {min: 1, max: 8, run: Math.max}],
    ["floor", {min: 1, max: 1, run: Math.floor}],
    ["ceil", {min: 1, max: 1, run: Math.ceil}],
    ["round", {min: 1, max: 1, run: Math.round}],
    ["abs", {min: 1, max: 1, run: Math.abs}],
    ["clamp", {min: 3, max: 3, run: (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))}],
]);

/** 由松到紧；同一行的一样紧，从左往右算。 */
const LEVELS: readonly (readonly string[])[] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

class Parser {
    #at = 0;
    #depth = 0;

    constructor(readonly tokens: readonly Token[]) {}

    parse(): Node {
        const node = this.#choose();
        if (this.#at < this.tokens.length) throw new ExprError("syntax", `“${this.tokens[this.#at]!.text}”多出来了`);
        return node;
    }

    #take(sign: string): boolean {
        const token = this.tokens[this.#at];
        if (token?.kind !== "sign" || token.text !== sign) return false;
        this.#at += 1;
        return true;
    }

    #need(sign: string): void {
        if (!this.#take(sign)) throw new ExprError("syntax", `少一个“${sign}”`);
    }

    #deeper<T>(work: () => T): T {
        this.#depth += 1;
        if (this.#depth > DEPTH_MAX) throw new ExprError("too-complex", "嵌套太深");
        const result = work();
        this.#depth -= 1;
        return result;
    }

    #choose(): Node {
        return this.#deeper(() => {
            const when = this.#level(0);
            if (!this.#take("?")) return when;
            const yes = this.#choose();
            this.#need(":");
            return {kind: "choose", when, yes, no: this.#choose()};
        });
    }

    #level(index: number): Node {
        const signs = LEVELS[index];
        if (signs === undefined) return this.#unary();
        let left = this.#level(index + 1);
        for (;;) {
            const op = signs.find((sign) => this.#take(sign));
            if (op === undefined) return left;
            left = {kind: "binary", op, left, right: this.#level(index + 1)};
        }
    }

    #unary(): Node {
        return this.#deeper(() => {
            if (this.#take("-")) return {kind: "unary", op: "-", of: this.#unary()};
            if (this.#take("!")) return {kind: "unary", op: "!", of: this.#unary()};
            return this.#primary();
        });
    }

    #primary(): Node {
        if (this.#take("(")) {
            const inside = this.#choose();
            this.#need(")");
            return inside;
        }
        const token = this.tokens[this.#at];
        if (token === undefined) throw new ExprError("syntax", "没有写完");
        if (token.kind === "sign") throw new ExprError("syntax", `“${token.text}”放的地方不对`);
        this.#at += 1;
        if (token.kind === "number") return {kind: "value", value: Number(token.text)};
        if (token.kind === "string") return {kind: "value", value: token.text};
        if (token.text === "true" || token.text === "false") return {kind: "value", value: token.text === "true"};
        if (!this.#take("(")) return {kind: "name", path: token.text};
        const call = CALLS.get(token.text);
        if (call === undefined) throw new ExprError("unknown-name", `没有“${token.text}”这个函数`);
        const args: Node[] = [];
        if (!this.#take(")")) {
            do args.push(this.#choose()); while (this.#take(","));
            this.#need(")");
        }
        if (args.length < call.min || args.length > call.max) throw new ExprError("syntax", `“${token.text}”的参数个数不对`);
        return {kind: "call", name: token.text, args};
    }
}

const numeric = (value: ExprValue): number => {
    if (typeof value !== "number") throw new ExprError("type", "这里要一个数");
    return value;
};
const logical = (value: ExprValue): boolean => {
    if (typeof value !== "boolean") throw new ExprError("type", "这里要是或否");
    return value;
};
const finite = (value: number): number => {
    if (!Number.isFinite(value)) throw new ExprError("not-finite", "算出来的不是一个数");
    // 小数按两进制算会带尾巴，留六位足够。
    return Math.round(value * 1e6) / 1e6;
};

export type ReadName = (path: string) => ExprValue | undefined;

function run(node: Node, read: ReadName, budget: {left: number}): ExprValue {
    budget.left -= 1;
    if (budget.left < 0) throw new ExprError("too-complex", "步数太多");
    const of = (next: Node): ExprValue => run(next, read, budget);
    switch (node.kind) {
        case "value": return node.value;
        case "name": {
            const value = read(node.path);
            if (value === undefined) throw new ExprError("unknown-name", `没有“${node.path}”这个变量`);
            return value;
        }
        case "unary": return node.op === "-" ? -numeric(of(node.of)) : !logical(of(node.of));
        case "choose": return logical(of(node.when)) ? of(node.yes) : of(node.no);
        case "call": return finite(CALLS.get(node.name)!.run(...node.args.map((arg) => numeric(of(arg)))));
        case "binary": {
            if (node.op === "&&") return logical(of(node.left)) && logical(of(node.right));
            if (node.op === "||") return logical(of(node.left)) || logical(of(node.right));
            const left = of(node.left);
            const right = of(node.right);
            if (node.op === "==" || node.op === "!=") {
                if (typeof left !== typeof right) throw new ExprError("type", "两边不是同一种值，没法比");
                return (left === right) === (node.op === "==");
            }
            const a = numeric(left);
            const b = numeric(right);
            switch (node.op) {
                case "+": return finite(a + b);
                case "-": return finite(a - b);
                case "*": return finite(a * b);
                case "/": return finite(a / b);
                case "%": return finite(a % b);
                case "<": return a < b;
                case "<=": return a <= b;
                case ">": return a > b;
                default: return a >= b;
            }
        }
    }
}

const parsed = new Map<string, Node | ExprError>();

function parse(source: string): Node {
    let found = parsed.get(source);
    if (found === undefined) {
        try {
            if (source.length > EXPR_MAX) throw new ExprError("too-complex", `至多 ${String(EXPR_MAX)} 个字`);
            found = new Parser(tokensOf(source)).parse();
        } catch (error) {
            if (!(error instanceof ExprError)) throw error;
            found = error;
        }
        if (parsed.size >= 500) parsed.clear();
        parsed.set(source, found);
    }
    if (found instanceof ExprError) throw found;
    return found;
}

const guarded = (work: () => ExprValue): ExprResult => {
    try {
        return {ok: true, value: work()};
    } catch (error) {
        if (!(error instanceof ExprError)) throw error;
        return {ok: false, problem: error.problem, detail: error.message};
    }
};

export const evaluate = (source: string, read: ReadName): ExprResult => guarded(() => run(parse(source), read, {left: STEPS_MAX}));

/** 用到的名字；写坏的交回原因。 */
export function namesIn(source: string): {readonly ok: true; readonly names: readonly string[]} | Extract<ExprResult, {ok: false}> {
    const names = new Set<string>();
    const walk = (node: Node): void => {
        if (node.kind === "name") names.add(node.path);
        else if (node.kind === "unary") walk(node.of);
        else if (node.kind === "binary") [node.left, node.right].forEach(walk);
        else if (node.kind === "choose") [node.when, node.yes, node.no].forEach(walk);
        else if (node.kind === "call") node.args.forEach(walk);
    };
    const result = guarded(() => {
        walk(parse(source));
        return true;
    });
    return result.ok ? {ok: true, names: [...names]} : result;
}
