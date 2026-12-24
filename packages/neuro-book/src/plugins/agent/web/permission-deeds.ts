/**
 * “动手前先问”页的换算（docs/specs/agent/permissions.md 输出 22）：把 Agent 会做的几类事对到真实的工具上，由审批模式与规则算出每类现在
 * 是直接做、先问还是不许，再把用户挑的那一格写回规则。判定本身在宿主套件（`kit/approval`），这里只管“对一整类工具的规则”；带条件的
 * 规则与通配写的工具归规则列表。
 */

import type {Rule, RuleAction} from "../shared/permissions";
import type {ApprovalMode} from "../shared/settings";

/** 由紧到松；下标就是第几档。 */
export const APPROVAL_MODE_ORDER: readonly ApprovalMode[] = ["ask", "allow-writes", "auto", "yolo"];

export type DeedId = "read" | "web" | "scratch" | "edit" | "canon" | "command" | "unsure" | "settings";

interface DeedTool {
    readonly id: string;
    /** 声明里给模型的名字；只在代码里调的工具没有写，规则只认得它们的 id。 */
    readonly name?: string;
}

export interface Deed {
    readonly id: DeedId;
    readonly icon: string;
    /** 审批模式松到第几档就不用问。 */
    readonly free: number;
    /** 这类事由哪些工具做；没有的那几类按哪里写来分，规则按工具写不出来，所以改不了。 */
    readonly tools: readonly DeedTool[];
    /**
     * 写入工具既改作品，也写会话自己的草稿。规则只对作品里的路径写，草稿照旧不问（permissions.md 输出 26）。
     */
    readonly glob?: string;
}

const tool = (id: string, name?: string): DeedTool => ({id, ...(name === undefined ? {} : {name})});
const WRITE_TOOLS = [tool("nbook.agent.write", "write"), tool("nbook.agent.edit", "edit"), tool("nbook.agent.edit-replace", "edit")];
/** 在代码里能做的不比命令少：只管 `shell` 的话，不许跑命令时换成写代码就绕过去了。 */
const COMMAND_TOOLS = [tool("nbook.agent.shell", "shell"), tool("nbook.agent.eval", "eval")];
/** 剧情插件的几个写入工具改的也是设定，一起管；体检（`runCheck`）存一条检查记录、要花模型费用，同样归这一项。 */
const CANON_TOOLS = [
    tool("nbook.canon.write", "canon_write"),
    ...["edit", "revert", "writeChanges", "writeDecisions"].map((name) => tool(`nbook.canon.${name}`)),
    ...["writeGoal", "writeForeshadow", "writeSecret", "runCheck"].map((name) => tool(`nbook.plot.agent.${name}`)),
];

/**
 * 由轻到重排。两行命令是同几个工具：规则一起改，差别只在自动判断那一档由审批模型看命令。
 * 改用户设置在全部放行下同样不问（permissions.md 输出 7）。
 */
export const DEEDS: readonly Deed[] = [
    {id: "read", icon: "i-lucide-eye", free: 0, tools: [tool("nbook.agent.read", "read"), tool("nbook.agent.grep", "grep"), tool("nbook.agent.glob", "glob")]},
    {id: "web", icon: "i-lucide-globe", free: 0, tools: [tool("nbook.web.search", "web_search"), tool("nbook.web.fetch", "web_fetch")]},
    {id: "scratch", icon: "i-lucide-notebook-pen", free: 0, tools: []},
    {id: "edit", icon: "i-lucide-pen-line", free: 1, tools: WRITE_TOOLS, glob: "projects://**"},
    {id: "canon", icon: "i-lucide-book", free: 1, tools: CANON_TOOLS},
    {id: "command", icon: "i-lucide-square-terminal", free: 2, tools: COMMAND_TOOLS},
    {id: "unsure", icon: "i-lucide-circle-alert", free: 3, tools: COMMAND_TOOLS},
    {id: "settings", icon: "i-lucide-settings", free: 3, tools: []},
];

/** 各档的线画在第几行上面：线以下的都要问。 */
export const LINE_STOPS: readonly number[] = APPROVAL_MODE_ORDER.map((_, level) => {
    const at = DEEDS.findIndex((deed) => deed.free > level);
    return at === -1 ? DEEDS.length : at;
});

/** 工具名里 `*` 是任意字符，规则可以写 id，也可以写给模型的名字（permissions.md 输出 3）。 */
function names(pattern: string, target: DeedTool): boolean {
    if (!pattern.includes("*")) return pattern === target.id || pattern === target.name;
    const regex = new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, "\\$&")).join(".*")}$`, "su");
    return regex.test(target.id) || (target.name !== undefined && regex.test(target.name));
}

const conditionOf = (deed: Deed) => (deed.glob === undefined ? undefined : {type: "path", glob: deed.glob, access: "write"} as const);

/** 这条规则管不管得到这类事的全部调用：没有条件，或条件恰好是这一类自己的那个。 */
function covers(rule: Rule, deed: Deed, target: DeedTool): boolean {
    if (!names(rule.tool, target)) return false;
    if (rule.when === undefined) return true;
    const own = conditionOf(deed);
    const when = rule.when as Record<string, unknown>;
    return own !== undefined && when.type === own.type && when.glob === own.glob && when.access === own.access;
}

/** 由矩阵管的规则：点名一个工具、管它的全部调用、没有理由。别的都列在规则列表里，矩阵不动它们。 */
function ownedBy(rule: Rule, deed: Deed): boolean {
    return rule.reason === undefined && !rule.tool.includes("*") && deed.tools.some((target) => covers(rule, deed, target));
}

/** 矩阵表达不了、要在规则列表里一条条列的；下标是在整份规则里的位置。 */
export function listedRules(rules: readonly Rule[]): ReadonlyArray<{readonly rule: Rule; readonly index: number}> {
    return rules.map((rule, index) => ({rule, index})).filter(({rule}) => !DEEDS.some((deed) => ownedBy(rule, deed)));
}

const STRICTNESS: Readonly<Record<RuleAction, number>> = {allow: 0, ask: 1, deny: 2};
const strictest = (actions: readonly RuleAction[]): RuleAction => actions.reduce((worst, action) => (STRICTNESS[action] > STRICTNESS[worst] ? action : worst), "allow");

/** 规则对这类事说了什么；各工具说的不一样时取最严的，都没说时为 null。 */
function ruled(rules: readonly Rule[], deed: Deed, fallback: RuleAction): RuleAction | null {
    const hits = deed.tools.map((target) => rules.find((rule) => covers(rule, deed, target))?.action);
    return hits.every((hit) => hit === undefined) ? null : strictest(hits.map((hit) => hit ?? fallback));
}

/** 没有规则时这一档怎么做。 */
export function modeAction(deed: Deed, mode: ApprovalMode): RuleAction {
    return APPROVAL_MODE_ORDER.indexOf(mode) >= deed.free ? "allow" : "ask";
}

/**
 * 这类事现在怎么做。`project` 是这本书自己的规则：只能更严，放行不算（permissions.md 输出 6）。全部放行下“先问我”的规则不问
 * （判定第 4 步）。
 */
export function deedAction(deed: Deed, mode: ApprovalMode, rules: readonly Rule[], project: readonly Rule[] = []): RuleAction {
    const usual = modeAction(deed, mode);
    const own = ruled(rules, deed, usual) ?? usual;
    const book = ruled(project.filter((rule) => rule.action !== "allow"), deed, "allow") ?? "allow";
    const action = strictest([own, book]);
    return action === "ask" && mode === "yolo" ? "allow" : action;
}

/** 有没有用规则单独定过这类事（标“改过”）。 */
export const deedRuled = (deed: Deed, rules: readonly Rule[]): boolean => rules.some((rule) => ownedBy(rule, deed));

/** 这一格挑不挑得了：没有工具可写的几类改不了；全部放行下“先问我”不起作用。 */
export const canChoose = (deed: Deed, mode: ApprovalMode, action: RuleAction): boolean => deed.tools.length > 0 && !(action === "ask" && mode === "yolo");

/**
 * 把这类事定成 `action`，null 是跟着审批模式。规则加在末尾，写得更细的那些仍然先算；前面有一条通配的规则已经管着这个工具时加在它前面，
 * 不然挑了不起作用。
 */
export function withDeed(rules: readonly Rule[], deed: Deed, action: RuleAction | null): Rule[] {
    const next = rules.filter((rule) => !ownedBy(rule, deed));
    if (action === null) return next;
    const when = conditionOf(deed);
    for (const target of deed.tools) {
        const at = next.findIndex((rule) => covers(rule, deed, target));
        const rule: Rule = {tool: target.id, ...(when === undefined ? {} : {when}), action};
        if (at === -1) next.push(rule);
        else if (next[at]!.action !== action) next.splice(at, 0, rule);
    }
    return next;
}

/** 规则列表里新加的一条放在矩阵写的那些前面：第一条命中算数，放在后面就轮不到它。 */
export function withListedRule(rules: readonly Rule[], added: Rule): Rule[] {
    const at = rules.findIndex((rule) => DEEDS.some((deed) => ownedBy(rule, deed)));
    return at === -1 ? [...rules, added] : [...rules.slice(0, at), added, ...rules.slice(at)];
}

/** 列表里上移、下移：和列表里挨着的那一条换位置，中间隔着矩阵写的规则也一样。 */
export function moveListed(rules: readonly Rule[], index: number, delta: -1 | 1): Rule[] {
    const listed = listedRules(rules).map((item) => item.index);
    const target = listed[listed.indexOf(index) + delta];
    const next = [...rules];
    if (target === undefined || !listed.includes(index)) return next;
    [next[index], next[target]] = [next[target]!, next[index]!];
    return next;
}

export type LineKind = "command" | "path";

/** 能在一行里直接改的两种规则：跑某条命令、动某处的稿子。别的交回 null，在编辑窗口里改。 */
export function lineOf(rule: Rule): {readonly kind: LineKind; readonly value: string} | null {
    const when = rule.when as Record<string, unknown> | undefined;
    if (when?.type === "command" && typeof when.pattern === "string" && names(rule.tool, COMMAND_TOOLS[0]!)) return {kind: "command", value: when.pattern};
    if (when?.type === "path" && typeof when.glob === "string" && when.access === "write" && rule.tool === "*") return {kind: "path", value: when.glob};
    return null;
}

export function lineRule(kind: LineKind, value: string, action: RuleAction, reason?: string): Rule {
    return {
        ...(kind === "command" ? {tool: "shell", when: {type: "command", pattern: value}} : {tool: "*", when: {type: "path", glob: value, access: "write"}}),
        action,
        ...(reason === undefined ? {} : {reason}),
    };
}
