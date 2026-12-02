/**
 * 权限规则的形状与匹配（docs/specs/agent/permissions.md）。这里只有纯计算：一次调用怎样命中一条规则、一层的结果、三层怎样合并。
 *
 * 匹配是三值的：命中、不命中、算不出来。算不出来时规则偏向收紧：拒绝与询问算命中，放行不算，所以坏掉的匹配器不会让拒绝规则失效。
 */

import type {Rule, RuleAction} from "../shapes.js";

export interface PathSubject {
    readonly access: "read" | "write";
    /** 展开后的全局地址。 */
    readonly address: string;
}

/**
 * 规则看到的一次调用。一段命令拆成几条时每条一个视图：`argv` 是这一条，`paths` 是工具的路径加这一条的写重定向。
 */
export interface CallView {
    readonly tool: string;
    /** 工具给模型的名字：规则写 `shell` 也算。 */
    readonly toolName?: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly paths: readonly PathSubject[];
    /** 有写目标算不出地址（展开失败、重定向目标有变量）：路径匹配器没命中时算不出来。 */
    readonly unresolvedPaths: boolean;
    readonly others: ReadonlyArray<{readonly kind: string; readonly value: string}>;
    /** 取不到判定对象（提供方激活失败、`subjects` 抛错）：看对象的匹配器都算不出来。 */
    readonly subjectsAvailable: boolean;
    readonly argv: readonly string[] | null;
    /** 看不懂的命令的原文（没有方言的也是）。 */
    readonly opaqueText: string | null;
    /** 这一条有写重定向：只看命令的放行规则不放行它，要写路径规则（输出 15）。 */
    readonly redirectWrites: boolean;
    /**
     * 这次调用里有改变量的写法（输出 13）：放行规则不生效。按整次调用算，同一次调用的每条视图都一样。拒绝与询问照常按 `argv`
     * （已剥掉前缀赋值）比对。
     */
    readonly changesVariables: boolean;
}

type Tri = true | false | "unknown";

const not = (value: Tri): Tri => (value === "unknown" ? value : !value);
const all = (values: readonly Tri[]): Tri => (values.includes(false) ? false : values.includes("unknown") ? "unknown" : true);
const any = (values: readonly Tri[]): Tri => (values.includes(true) ? true : values.includes("unknown") ? "unknown" : false);

const escapeRegex = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/gu, "\\$&");
/** `*` 匹配任意字符：工具 id 与命令的词都没有路径分隔的意思。 */
const wildcard = (pattern: string): RegExp => new RegExp(`^${pattern.split("*").map(escapeRegex).join(".*")}$`, "su");

export function matchesTool(pattern: string, view: Pick<CallView, "tool" | "toolName">): boolean {
    const regex = wildcard(pattern);
    return regex.test(view.tool) || (view.toolName !== undefined && regex.test(view.toolName));
}

/** 词对词比对，末尾的 `*` 表示后面可有可无（输出 11）。 */
export function matchesCommand(pattern: string, argv: readonly string[]): boolean {
    const words = pattern.trim().split(/\s+/u);
    const open = words.at(-1) === "*";
    const required = open ? words.slice(0, -1) : words;
    if (argv.length < required.length || (!open && argv.length !== required.length)) return false;
    return required.every((word, index) => wildcard(word).test(argv[index]!));
}

/** 看不懂的命令没有词可比，按文本包含比对：拒绝规则照样拦得住 `eval git push`。 */
function textContainsCommand(pattern: string, text: string): boolean {
    const words = pattern.trim().split(/\s+/u);
    const body = (words.at(-1) === "*" ? words.slice(0, -1) : words).join(" ");
    return new RegExp(body.split("*").map(escapeRegex).join(".*"), "su").test(text);
}

function valueAt(args: unknown, path: string): unknown {
    let at = args;
    for (const key of path.split(".")) {
        if (typeof at !== "object" || at === null) return undefined;
        at = (at as Record<string, unknown>)[key];
    }
    return at;
}

function matchesArg(matcher: {path?: unknown; op?: unknown; value?: unknown}, view: CallView): Tri {
    if (typeof matcher.path !== "string") return "unknown";
    const raw = valueAt(view.args, matcher.path);
    if (raw === undefined) return false;
    const text = typeof raw === "string" ? raw : JSON.stringify(raw);
    const {value} = matcher;
    const values = typeof value === "string" ? [value] : Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : null;
    if (values === null) return "unknown";
    switch (matcher.op) {
        case "eq": return values.includes(text);
        case "glob": return values.some((item) => wildcard(item).test(text));
        case "contains": return values.some((item) => text.includes(item));
        case "keywords": return values.some((item) => text.toLowerCase().includes(item.toLowerCase()));
        case "regex":
            try {
                return values.some((item) => new RegExp(item, "u").test(text));
            } catch {
                return "unknown";
            }
        default: return "unknown";
    }
}

/**
 * 这个会话里确定没有这个根（例如没有作品时的 `project://`）：带它的路径条件不匹配，不算“算不出来”（permissions.md 输出 8）。
 * 用 symbol 而不是字符串：不带方案的 glob 原样交回，任何字符串都可能是一条 glob。
 */
export const ROOT_ABSENT: unique symbol = Symbol("root-absent");

/**
 * 规则的 `glob` 展开成全局地址才比对：`expand` 对不带方案的写法（`**\/.env`）原样交回；这个会话里确定没有这个根时交回
 * `ROOT_ABSENT`；算不出来（展开出错）交回 null。
 */
export type GlobExpander = (glob: string) => string | typeof ROOT_ABSENT | null;

export function evaluate(matcher: unknown, view: CallView, expand: GlobExpander): Tri {
    if (typeof matcher !== "object" || matcher === null) return "unknown";
    const node = matcher as Record<string, unknown>;
    if (Array.isArray(node.all)) return all(node.all.map((item) => evaluate(item, view, expand)));
    if (Array.isArray(node.any)) return any(node.any.map((item) => evaluate(item, view, expand)));
    if ("not" in node) return not(evaluate(node.not, view, expand));
    switch (node.type) {
        case "arg":
            return matchesArg(node, view);
        case "path": {
            if (typeof node.glob !== "string") return "unknown";
            if (!view.subjectsAvailable) return "unknown";
            // 先看有没有要比的路径再展开（输出 8）：调用里没有这条条件要的访问的路径、也没有算不出来的路径时，展开成不成都不匹配，
            // 不该因为规则的根在这个会话里展开不了而算成“算不出来”。
            const candidates = view.paths.filter((path) => node.access === undefined || node.access === path.access);
            if (candidates.length === 0 && !view.unresolvedPaths) return false;
            const glob = expand(node.glob);
            if (glob === ROOT_ABSENT) return false;
            if (glob === null) return "unknown";
            const compiled = new Bun.Glob(glob);
            if (candidates.some((path) => compiled.match(path.address))) return true;
            return view.unresolvedPaths ? "unknown" : false;
        }
        case "command": {
            if (typeof node.pattern !== "string") return "unknown";
            if (!view.subjectsAvailable) return "unknown";
            if (view.opaqueText !== null) return textContainsCommand(node.pattern, view.opaqueText);
            return view.argv !== null && view.argv.length > 0 && matchesCommand(node.pattern, view.argv);
        }
        case "subject": {
            if (typeof node.kind !== "string" || typeof node.glob !== "string") return "unknown";
            if (!view.subjectsAvailable) return "unknown";
            const regex = wildcard(node.glob);
            return view.others.some((subject) => subject.kind === node.kind && regex.test(subject.value));
        }
        default:
            return "unknown";
    }
}

/** 规则的条件要不要判定对象：要的话，提供方没激活时得先激活。 */
export function needsSubjects(matcher: unknown): boolean {
    if (typeof matcher !== "object" || matcher === null) return false;
    const node = matcher as Record<string, unknown>;
    if (Array.isArray(node.all)) return node.all.some(needsSubjects);
    if (Array.isArray(node.any)) return node.any.some(needsSubjects);
    if ("not" in node) return needsSubjects(node.not);
    return node.type !== "arg";
}

export interface RuleHit {
    readonly action: RuleAction;
    readonly reason?: string;
    /** 命中规则的命令模式（`when` 是 `command` 匹配器时）。会话层按规则记下的询问与放行用它写来源（permissions.md 输出 27）。 */
    readonly label?: string;
}

/** 来源里的 `label` 至多这么多个字符（permissions.md 输出 27）：命令模式来自模型写的命令，可以很长。 */
const LABEL_LIMIT = 200;
const labelOf = (rule: Rule): string | undefined => {
    const when = rule.when as {type?: unknown; pattern?: unknown} | undefined;
    if (when?.type !== "command" || typeof when.pattern !== "string") return undefined;
    const chars = [...when.pattern];
    return chars.length <= LABEL_LIMIT ? when.pattern : chars.slice(0, LABEL_LIMIT).join("");
};

const mentionsPath = (matcher: unknown): boolean => {
    if (typeof matcher !== "object" || matcher === null) return false;
    const node = matcher as Record<string, unknown>;
    if (Array.isArray(node.all)) return node.all.some(mentionsPath);
    if (Array.isArray(node.any)) return node.any.some(mentionsPath);
    return node.type === "path";
};

/**
 * 一条视图在一层里第一条命中的规则。看不懂的命令（输出 14）与改了变量的调用（输出 13）放行规则不生效；写重定向要路径规则才放行
 * （输出 15）。不生效的放行规则等于没写，后面的拒绝照样要看。
 */
function firstHit(rules: readonly Rule[], view: CallView, expand: GlobExpander, report: (rule: Rule) => void): RuleHit | null {
    for (const rule of rules) {
        if (!matchesTool(rule.tool, view)) continue;
        const matched = rule.when === undefined ? true : evaluate(rule.when, view, expand);
        if (matched === "unknown") report(rule);
        if (matched === false || (matched === "unknown" && rule.action === "allow")) continue;
        if (rule.action === "allow" && (view.opaqueText !== null || view.changesVariables || (view.redirectWrites && !mentionsPath(rule.when)))) continue;
        const label = labelOf(rule);
        return {action: rule.action, ...(rule.reason === undefined ? {} : {reason: rule.reason}), ...(label === undefined ? {} : {label})};
    }
    return null;
}

/**
 * 一层的结果：逐条命令按第一条命中算，再合并（输出 12）：任一条拒绝就拒绝，任一条询问就询问，每条都放行才放行。没有“只读的条不算数”：
 * 命令不判只读，`cd a && touch b` 要 `cd` 与 `touch` 都放行。交回的是按命令先后第一条得出这个结果的命中。
 */
export function layerResult(rules: readonly Rule[], views: readonly CallView[], expand: GlobExpander, report: (rule: Rule) => void): RuleHit | null {
    const hits = views.map((view) => firstHit(rules, view, expand, report));
    const found = (action: RuleAction): RuleHit | undefined => hits.find((hit) => hit?.action === action) ?? undefined;
    const allowed = found("allow");
    return found("deny") ?? found("ask") ?? (allowed !== undefined && hits.every((hit) => hit?.action === "allow") ? allowed : null);
}

export type RuleLayer = "user" | "project" | "session";

/**
 * 合并后的结果与起作用的那一层（permissions.md 输出 27 的 `rule.layer`）。不记规则在层里的下标：作品层先滤掉不生效的放行、
 * 会话层的记忆前面插着记整个工具的项，下标对不上用户看到的那一条，也没有读者。
 */
export interface LayerHit {
    readonly hit: RuleHit;
    readonly layer: RuleLayer;
}

/** 三层合并（输出 2）：任一层拒绝；会话层放行；任一层询问；用户层放行。 */
export function mergeLayers(layers: {readonly user: RuleHit | null; readonly project: RuleHit | null; readonly session: RuleHit | null}): LayerHit | null {
    const {user, project, session} = layers;
    const at = (layer: RuleLayer): LayerHit => ({hit: layers[layer]!, layer});
    if (user?.action === "deny") return at("user");
    if (project?.action === "deny") return at("project");
    if (session?.action === "deny") return at("session");
    if (session?.action === "allow") return at("session");
    if (user?.action === "ask") return at("user");
    if (project?.action === "ask") return at("project");
    if (session?.action === "ask") return at("session");
    return user?.action === "allow" ? at("user") : null;
}
