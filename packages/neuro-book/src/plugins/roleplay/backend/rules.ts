/**
 * 正则的前两个阶段（docs/specs/roleplay/trial.md 输出 23、24）：入模前处理刚写的话，落盘前处理主持的回复。显示阶段的预设在前端，用户写的
 * 显示规则也在这里跑，界面只收结果。纯函数。
 *
 * 不会被卡死：用户的规则由 RE2 引擎跑，时间随文字长度线性增长，另限规则数、程序大小、输入与输出长度；内置的清洗按标记逐个往前扫，
 * 不用带嵌套重复的正则。规则出问题时跳过那一条，不丢文字。
 */

import type {CardRegexScript} from "@notnotype/nb-tavern-card";
import {RE2JS} from "re2js";

import {EDIT_MAX} from "../shared/contracts";
import {readDice, rollDice, throwDice} from "../shared/dice";
import type {DiceResult} from "../shared/dice";
import {PATTERN_MAX, REPLACE_MAX, RULES_MAX} from "../shared/rules";
import type {CustomRule, PresetId, RuleProblem, Rules, RuleStage, Visibility} from "../shared/rules";

/** 编译后的指令数：`(a{1000}){1000}` 这类写法很短、展开极大。 */
const PROGRAM_MAX = 5000;
const OUTPUT_MAX = EDIT_MAX * 2;
export const THOUGHT_MAX = 20_000;
const ROLLS_MAX = 10;
const ASIDES_MAX = 10;

const compiled = new Map<string, RE2JS | RuleProblem>();

function compile(rule: Pick<CustomRule, "pattern" | "ignoreCase">): RE2JS | RuleProblem {
    const key = `${rule.ignoreCase ? "i" : "-"}${rule.pattern}`;
    let found = compiled.get(key);
    if (found === undefined) {
        try {
            const pattern = RE2JS.compile(rule.pattern, rule.ignoreCase ? RE2JS.CASE_INSENSITIVE | RE2JS.MULTILINE : RE2JS.MULTILINE);
            found = pattern.programSize() > PROGRAM_MAX ? "too-complex" : pattern;
        } catch {
            found = "syntax";
        }
        if (compiled.size >= 200) compiled.clear();
        compiled.set(key, found);
    }
    return found;
}

export function ruleProblem(rule: Pick<CustomRule, "pattern" | "ignoreCase">): RuleProblem | null {
    const pattern = compile(rule);
    return typeof pattern === "string" ? pattern : null;
}

export interface RuleOutcome {
    readonly text: string;
    readonly hits: number;
    readonly problem: RuleProblem | null;
}

/** 跑一条规则；用不了时原样交回文字与原因。 */
export function runRule(text: string, rule: Pick<CustomRule, "pattern" | "replace" | "ignoreCase">): RuleOutcome {
    const pattern = compile(rule);
    if (typeof pattern === "string") return {text, hits: 0, problem: pattern};
    if (text.length > OUTPUT_MAX) return {text, hits: 0, problem: "too-long"};
    const matcher = pattern.matcher(text);
    const parts: string[] = [];
    let chars = 0;
    let at = 0;
    let hits = 0;
    while (matcher.find()) {
        const replaced = rule.replace.replace(/\$([1-9&$])/gu, (_all, key: string) => (key === "$" ? "$" : key === "&" ? matcher.group(0) ?? "" : Number(key) <= matcher.groupCount() ? matcher.group(Number(key)) ?? "" : ""));
        const before = text.slice(at, matcher.start(0));
        parts.push(before, replaced);
        chars += before.length + replaced.length;
        at = matcher.end(0);
        hits += 1;
        if (chars > OUTPUT_MAX) return {text, hits, problem: "too-long"};
    }
    return {text: hits === 0 ? text : parts.join("") + text.slice(at), hits, problem: null};
}

export const runCustom = (text: string, rules: Rules, stage: RuleStage): string => rules.custom.filter((rule) => rule.on && rule.stage === stage).reduce((now, rule) => runRule(now, rule).text, text);

const on = (rules: Rules, preset: PresetId): boolean => !rules.off.includes(preset);

export interface Names {
    readonly user: string;
    readonly char: string;
}

/** 占位换成名字，别名换成对的称呼；换出来太长时不换。 */
function fillNames(text: string, names: Names, rules: Rules): string {
    let now = text.replace(/\{\{(user|char)\}\}/giu, (_all, who: string) => (who.toLowerCase() === "user" ? names.user : names.char));
    for (const {from, to} of rules.aliases) {
        const next = now.split(from).join(to);
        if (next.length <= OUTPUT_MAX) now = next;
    }
    return now;
}

interface Cut {
    readonly text: string;
    readonly inside: readonly string[];
}

/**
 * 去掉 `<名字>…</名字>`：没有写完的那一段去到末尾；只有收尾标记时，它前面的都算在里面（有的模型不写开头）。按标记的先后走一遍，
 * 标记再多也是线性的。
 */
function cutTags(text: string, tags: RegExp, bareClose: boolean): Cut {
    const inside: string[] = [];
    const kept: string[] = [];
    let at = 0;
    let depth = 0;
    let from = 0;
    let first = true;
    for (const match of text.matchAll(tags)) {
        const closing = match[1] === "/";
        const end = match.index + match[0].length;
        if (match[0].endsWith("/>")) {
            if (depth === 0) {
                kept.push(text.slice(at, match.index));
                at = end;
            }
        } else if (!closing) {
            if (depth === 0) {
                kept.push(text.slice(at, match.index));
                from = end;
            }
            depth += 1;
        } else if (depth > 0) {
            depth -= 1;
            if (depth === 0) {
                inside.push(text.slice(from, match.index));
                at = end;
            }
        } else if (first && bareClose) {
            inside.push(text.slice(at, match.index));
            at = end;
        } else {
            kept.push(text.slice(at, match.index));
            at = end;
        }
        first = false;
    }
    if (depth > 0) inside.push(text.slice(from));
    else kept.push(text.slice(at));
    return {text: kept.join(""), inside};
}

const THINK = /<(\/?)(?:think|thinking|thought|reasoning)\s{0,8}>/giu;
const STATUS = /<(\/?)(?:status|status_?block|status_?bar|statusplaceholderimpl|updatevariable)\s{0,8}\/?>/giu;

/** 注释形式的变量：`<!-- var:… -->`。 */
function cutVarComments(text: string): string {
    const kept: string[] = [];
    let at = 0;
    for (const match of text.matchAll(/<!--\s{0,8}var\b/giu)) {
        if (match.index < at) continue;
        const end = text.indexOf("-->", match.index);
        kept.push(text.slice(at, match.index));
        at = end < 0 ? text.length : end + 3;
        if (end < 0) break;
    }
    kept.push(text.slice(at));
    return kept.join("");
}

/** 只认整段都是对读者的招呼：故事里的人说的话带引号，不动。 */
const ASKS = /^[（(【[*]{0,2}(?:接下来[，,]?(?:你|您)|那么[，,]?(?:你|您)|现在[，,]?(?:你|您)(?:可以|要|会|想|打算)|(?:你|您)(?:可以选择|会怎么|要怎么|打算怎么|想怎么|的选择是|准备怎么)|请(?:告诉我|选择|继续|输入|回复)|等待(?:你|您|玩家)|是否(?:要)?继续|轮到(?:你|您)|what (?:do|will|would) you do)/iu;
const OPTION = /^(?:\d{1,2}|[A-Da-d]|[-•·*])[.、)）:： ]/u;
const TAIL_CHARS = 160;

/** 去掉末尾的招呼与选项，把连着的空行收成一行。 */
function trimTail(text: string): string {
    const lines = text.split("\n").map((line) => line.trimEnd());
    const last = (): string => {
        while (lines.length > 0 && lines.at(-1)!.trim() === "") lines.pop();
        return lines.at(-1)?.trim() ?? "";
    };
    for (let turn = 0; turn < 3; turn += 1) {
        // 选项只在上面有招呼时才去掉：故事里也会有清单。
        let head = lines.length - 1;
        last();
        for (head = lines.length - 1; head > 0 && lines.length - head <= 8 && (OPTION.test(lines[head]!.trim()) || lines[head]!.trim() === ""); head -= 1);
        const asked = lines[head]?.trim() ?? "";
        if (head <= 0 || asked.length > TAIL_CHARS || !ASKS.test(asked)) break;
        lines.length = head;
    }
    last();
    const kept: string[] = [];
    for (const line of lines) if (line.trim() !== "" || kept.at(-1)?.trim() !== "") kept.push(line);
    return kept.join("\n").trim();
}

export interface CleanInput {
    readonly text: string;
    /** 写给主持的场外话。 */
    readonly asides: string[];
    readonly rolls: ThrownDice[];
}

export interface ThrownDice {
    readonly result: DiceResult;
    readonly visibility: Visibility;
}

const SEEN: Readonly<Record<string, Visibility>> = {b: "blind", w: "whisper", d: "dm_only"};
const OOC = /\(\(([^()\n]{1,1000})\)\)|（（([^（）\n]{1,1000})）））?|[[【](?:OOC|场外)[:：]([^\]】\n]{1,1000})[\]】]/giu;

/** 掷出文字里的骰子命令，结果按先后放进 `rolls`；交回去掉命令以后的文字。 */
function roller(text: string, rolls: ThrownDice[], roll: (sides: number) => number): string {
    return throwDice(text, (source, kind) => {
        const read = rolls.length >= ROLLS_MAX ? null : readDice(source);
        if (read === null) return 0;
        rolls.push({result: rollDice(read.plan, roll), visibility: SEEN[kind] ?? "public"});
        return read.length;
    });
}

/** 入模前：只在说出这句话时跑一次，结果冻结在那一段上。 */
export function cleanInput(raw: string, names: Names, rules: Rules, roll: (sides: number) => number): CleanInput {
    let text = raw.trim();
    const rolls: ThrownDice[] = [];
    const asides: string[] = [];
    if (on(rules, "names")) text = fillNames(text, names, rules);
    if (on(rules, "dice")) text = roller(text, rolls, roll);
    if (on(rules, "ooc")) text = text.replace(OOC, (all: string, ...found: Array<string | undefined>) => {
        if (asides.length >= ASIDES_MAX) return all;
        asides.push((found[0] ?? found[1] ?? found[2] ?? "").trim());
        return "";
    });
    text = runCustom(text, rules, "input").trim();
    // 全被去掉了就照原话发：一条写错的规则不该让这句话消失。
    if (text === "" && asides.length === 0 && rolls.length === 0) text = raw.trim();
    return {text, asides: asides.filter((aside) => aside !== ""), rolls};
}

export interface CleanReply {
    readonly text: string;
    readonly thought: string;
}

/** 落盘前：思考与状态块拿出正文，换称呼，跑用户的规则，再去掉末尾的招呼。 */
export function cleanReply(raw: string, names: Names, rules: Rules): CleanReply {
    let text = raw;
    let thought = "";
    if (on(rules, "think")) {
        const cut = cutTags(text, THINK, true);
        text = cut.text;
        thought = cut.inside.map((part) => part.trim()).filter((part) => part !== "").join("\n\n").slice(0, THOUGHT_MAX);
    }
    if (on(rules, "status")) text = cutVarComments(cutTags(text, STATUS, false).text);
    if (on(rules, "names")) text = fillNames(text, names, rules);
    const ruled = runCustom(text, rules, "reply");
    // 规则把整段都去掉了：留规则之前的，不让一条写错的规则丢掉整段回复。
    if (ruled.trim() !== "") text = ruled;
    if (on(rules, "tail")) text = trimTail(text) || text;
    return {text: text.trim(), thought};
}

/** 卡里的一段开场：和主持的回复一样清洗，里面写着的骰子也掷出来。 */
export function cleanOpening(raw: string, names: Names, rules: Rules, roll: (sides: number) => number): CleanReply & {readonly rolls: ThrownDice[]} {
    const rolls: ThrownDice[] = [];
    const {text, thought} = cleanReply(on(rules, "dice") ? roller(raw, rolls, roll) : raw, names, rules);
    // 清洗以后什么都不剩的开场（只有状态块或思考）照原样留着：开场不能是空的。
    return text === "" && rolls.length === 0 ? {text: raw.trim(), thought: "", rolls} : {text, thought, rolls};
}

/** 卡附带的正则里这里的引擎跑得了的，与跑不了的名字。 */
export function usableScripts(scripts: readonly CardRegexScript[]): {readonly usable: CardRegexScript[]; readonly failed: string[]} {
    const usable: CardRegexScript[] = [];
    const failed: string[] = [];
    for (const script of scripts) {
        if (usable.length < RULES_MAX && script.pattern.length <= PATTERN_MAX && script.replace.length <= REPLACE_MAX && ruleProblem(script) === null) usable.push(script);
        else failed.push(script.name);
    }
    return {usable, failed: [...new Set(failed)]};
}

/** 开局时把卡附带的正则抄成这一局自己的规则：之后怎么改都不影响卡。 */
export const rulesOfCard = (scripts: readonly CardRegexScript[], names: Names): CustomRule[] => scripts.map((script, index) => ({...script, id: `card-${String(index + 1)}`, replace: fillNames(script.replace, names, {off: [], aliases: [], custom: []}).slice(0, REPLACE_MAX)}));

/** 正在写的文字：思考与状态块还没写完时也先藏起来。 */
export function cleanStream(raw: string, rules: Rules): string {
    let text = raw;
    if (on(rules, "think")) text = cutTags(text, THINK, true).text;
    if (on(rules, "status")) text = cutVarComments(cutTags(text, STATUS, false).text);
    // 半个标记先不露出来。
    return text.replace(/<[a-z_/!-]{0,24}$/iu, "").trim();
}
