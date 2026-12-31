/**
 * 一处设定变化，粗纲的原话有没有直接说（docs/specs/plot/split.md 输出 6）。
 *
 * 从严：说得含糊、没发生、分不清是谁的，一律当没说，那件事只留在节拍的文字里，后面记账时再补；写错了设定，后面每一章都跟着错。只认
 * 中文的说法，别的语言写的粗纲拆得出节拍，写不出设定变化。
 *
 * 判断看原话，不看模型写的节拍文字。省掉的主语往同一句的前面几个小句找；只写了“他”“她”的，认模型说的那个人。
 */

import type {OpenField} from "./material";
import {coverage, plainText} from "./clauses";
import {statedNumbers} from "./numbers";
import type {Stated} from "./numbers";

/** 粗纲里的一截原话。 */
export interface Saying {
    readonly text: string;
    readonly start: number;
    readonly end: number;
}
export interface Named {
    readonly id: string;
    readonly names: readonly string[];
}

interface Clause {
    readonly text: string;
    /** 同一句里前面的几个小句，近的在后。 */
    readonly before: readonly string[];
}

/** 原话的几个小句，各带着同一句里它前面的。 */
function clausesOf({text, start, end}: Saying): Clause[] {
    const head = Math.max(...["。", "！", "？", "；", "\n", "!", "?", ";"].map((mark) => text.lastIndexOf(mark, start - 1) + 1), 0);
    const out: Clause[] = [];
    let before: string[] = [];
    let at = head;
    for (const piece of text.slice(head, end).split(/(?<=[，。！？；\n,!?;])/u)) {
        const trimmed = piece.trim();
        if (trimmed !== "" && at + piece.length > start) out.push({text: trimmed, before});
        before = /[。！？；\n!?;]$/u.test(piece) ? [] : [...before, trimmed];
        at += piece.length;
    }
    return out;
}

const PRONOUN = /[她他它]|对方|自己/u;

/** 没发生的、别人说的、还没定的。 */
const MAYBE = /没(?!想到|多久|过多久|一会|几天|等)|未(?!来)|别(?!人|的)|甭|不(?:给|借|肯|收|要|还|付|花|能|会|敢|想|愿|让|是|再)|想(?!到|起|通|明白)|要是|如果|假如|倘若|万一|打算|准备|计划|答应|差点|差一点|险些|本来|原本|说要|说好|承诺|保证|梦见|梦到|听说|据说|以为|假装|能不能|要不要|该不该|是不是|可能|也许|或许|好像|似乎|恐怕|大概/u;
const ASKED = /[？?]\s*$/u;

/** 一个小句里的名字，按出现的先后；叠着的（“林星瑕”里的“星瑕”）只认长的。 */
interface Mention {
    readonly id: string;
    readonly start: number;
    readonly end: number;
}
function mentions(text: string, people: readonly Named[]): Mention[] {
    const all = people.flatMap(({id, names}) => names.filter((name) => name.trim() !== "").flatMap((name) => [...text.matchAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "gu"))].map((found) => ({id, start: found.index, end: found.index + name.length}))));
    return all.filter((item) => !all.some((other) => other !== item && other.start <= item.start && other.end >= item.end && other.end - other.start > item.end - item.start)).sort((a, b) => a.start - b.start);
}

/** 名字前面是这些字时，它不是主语。 */
const NOT_SUBJECT = /(?:把|被|给|对|向|跟|从|让|叫|替|为|帮|找|问|骗|约|堵住|送|借|还|塞|见到|遇到)了?\s*$/u;
/** 前几个小句开头的名字才当主语；这么多字以内算开头。 */
const LEAD = 6;

/** `at` 之前说的是谁；“甲和乙”是两个人。找不到为空：只写了代词，或主语在更前面的句子里。 */
function subjectsOf(clause: Clause, at: number, people: readonly Named[]): string[] {
    const lead = (text: string, limit: number): string[] => {
        const all = mentions(text, people);
        const first = all.findIndex((item) => item.start < limit && !NOT_SUBJECT.test(text.slice(0, item.start)));
        if (first < 0) return [];
        const out = [all[first]!.id];
        for (let index = first + 1; index < all.length && /^(?:和|与|跟|、|还有)$/u.test(text.slice(all[index - 1]!.end, all[index]!.start)); index += 1) out.push(all[index]!.id);
        return out;
    };
    const here = lead(clause.text, at);
    if (here.length > 0 || /[她他它]/u.test(clause.text.slice(0, at).slice(0, LEAD))) return here;
    for (const text of [...clause.before].reverse()) {
        const found = lead(text, LEAD);
        if (found.length > 0) return found;
    }
    return [];
}

// ── 数 ──

const MONEY_FIELD = /款|钱|元|金|银|币|资|财|债|余额|薪|价|￥|¥/u;
/** 没写单位的数，后面跟着这些才像一笔钱：“给他三百让他走”；“三百条消息”“三年”不是。 */
const BARE_AFTER = /^\s*(?:$|[\p{P}]|让|叫|就|给|说|还|当|去|后|以|现金|存款|转账|工资|学费|房租|红包|定金|(?:的)?医药费)/u;
const BARE_LEAST = 10;

const GIVE_TO = /(?:给|塞给|送给|转给|汇给|递给|借给|还给|付给|交给|打给)了?\s*$/u;
const TRANSFER = /给|塞|转|汇|递|送|打赏|借出|还了|还清/u;
const GAIN = /赚|挣|赢|收到|收下|收了|领到|领了|捡到|捡了|到账|进账|得到|得了|拿到|借到|借来|借了|讨回|要回|骗来|骗到|多了|多出|涨|攒|存进|存了/u;
const LOSS = /花|付|赔|输|掏|扣|罚|丢|损失|少了|减|跌|降|垫|捐|交了|交掉|用掉|用了|用去/u;
const LEFT = /剩|余|只有|还有|变成|变为|共有|一共/u;

/** 给出去是 -1，收进来是 1；说不准为 null，两种都说得通为 0。 */
function directionOf(clause: Clause, number: Stated, who: string, people: readonly Named[]): -1 | 0 | 1 | null {
    const {text} = clause;
    const all = mentions(text, people);
    const passive = all.find((item) => /被\s*$/u.test(text.slice(0, item.start)));
    // “陈屿给的三百”：给的人在“给的”前面。
    const from = all.findLast((item) => /^\s*给的/u.test(text.slice(item.end)));
    if (from !== undefined || passive !== undefined) {
        const giver = (from ?? passive)!.id;
        if (who === giver) return -1;
        const subject = subjectsOf(clause, (from ?? passive)!.start, people).filter((id) => id !== giver);
        return subject.length === 0 || (subject.length === 1 && subject[0] === who) ? 1 : null;
    }
    const target = all.find((item) => GIVE_TO.test(text.slice(0, item.start)));
    const toSomeone = target !== undefined || /给了?\s*(?:[她他它]|对方|人家)/u.test(text);
    const giving = toSomeone || (TRANSFER.test(text) && !GAIN.test(text));
    const verb = giving ? text.search(TRANSFER) : GAIN.test(text) ? text.search(GAIN) : LOSS.test(text) ? text.search(LOSS) : -1;
    if (verb < 0) return null;
    const subject = subjectsOf(clause, Math.max(verb, 1), people).filter((id) => id !== target?.id);
    // “两人各赚了三百”这种，分不清各是多少。
    if (subject.length > 1) return null;
    if (!giving) return subject.length === 0 || subject[0] === who ? (GAIN.test(text) ? (LOSS.test(text) ? null : 1) : -1) : null;
    if (who === target?.id) return 1;
    if (subject[0] === who) return -1;
    if (subject.length === 0) return target === undefined ? 0 : -1;
    // 给的是谁只写了“她”：不是主语的那一个。
    return target === undefined && toSomeone ? 1 : null;
}

/** 数和这个字段说的是不是一回事。 */
function fits(field: OpenField["field"], clause: Clause, number: Stated): boolean {
    const unit = (field as {readonly unit?: string}).unit ?? "";
    const label = plainText(field.label);
    const named = label !== "" && plainText(clause.text).includes(label);
    if (!MONEY_FIELD.test(`${field.id}${field.label}${unit}`)) return named && (number.after === "" || /^\s*(?:[\p{P}]|分|点|级|%|$)/u.test(number.after) || (unit !== "" && number.after.startsWith(unit)));
    return number.money || ((named || number.value >= BARE_LEAST) && BARE_AFTER.test(number.after));
}

/** 原话写明了这个数，也写明了是谁多了、少了，或变成了多少。 */
export function numberSaid(saying: Saying, field: OpenField["field"], who: string, change: {readonly add: number} | {readonly to: number}, people: readonly Named[]): boolean {
    return clausesOf(saying).some((clause) => {
        const numbers = statedNumbers(clause.text);
        const named = plainText(clause.text).includes(plainText(field.label));
        return numbers.some((number, at) => {
            if (!fits(field, clause, number)) return false;
            const before = clause.text.slice(0, number.start);
            if (MAYBE.test(before) || ASKED.test(clause.text)) return false;
            const owner = (): boolean => {
                const subject = subjectsOf(clause, number.start, people);
                return subject.length === 0 || (subject.length === 1 && subject[0] === who);
            };
            const last = numbers[at - 1];
            // “从四万变成三万”两头都写了。
            const moved = last !== undefined && /从|由/u.test(clause.text.slice(0, last.start)) && /到|成|为|剩/u.test(clause.text.slice(last.end, number.start)) ? number.value - last.value : null;
            if ("to" in change) return change.to === number.value && (moved !== null || named || LEFT.test(before)) && (moved !== null || LEFT.test(before) || !(GAIN.test(clause.text) || LOSS.test(clause.text)) || /到/u.test(before)) && owner();
            if (moved !== null) return moved === change.add && owner();
            if (Math.abs(change.add) !== number.value || /(?:剩|余|到|成|为)了?\s*$/u.test(before)) return false;
            const direction = directionOf(clause, number, who, people);
            return direction === 0 || direction === Math.sign(change.add);
        });
    });
}

// ── 几选一 ──

const DEAD_OPTION = /死|亡|故|殁|逝/u;
const ALIVE_OPTION = /活|存活|生还|在世/u;
/** 害死别人的：说的是后面那个人。 */
const KILLED = /(?:害|杀|打|毒|撞|掐|勒|砍|捅)死了?|杀了|杀害了?/u;
const DIED = /(?<!没|不|别|未|点|快|要|吓|累|笑|气|烦|急|困|饿|想|该|装|找|作|拼|怕|等|难)死(?:了|去|掉|在|于|后|前|的时候|的那|的当|讯|\s*$|(?=[，。！；,.!;]))|去世|身亡|咽气|咽了气|断了?气|牺牲|遇害|丧命|毙命|过世|病逝/u;
const LIVED = /活过来|复活|活着|救活|没死|生还|活了下来|死而复生/u;

/** `at` 处说的是不是他：有别的名字、没有他时不是；一个名字都没有时认模型说的。 */
function isAbout(clause: Clause, at: number, who: string, people: readonly Named[]): boolean {
    const subject = subjectsOf(clause, at, people);
    return subject.length === 0 || subject.includes(who);
}

export function optionSaid(saying: Saying, option: string, who: string, people: readonly Named[]): boolean {
    return clausesOf(saying).some((clause) => {
        const {text} = clause;
        const clear = (at: number): boolean => !MAYBE.test(text.slice(0, at)) && !ASKED.test(text);
        if (DEAD_OPTION.test(option)) {
            const killed = KILLED.exec(text);
            if (killed !== null) {
                if (!clear(killed.index)) return false;
                const all = mentions(text, people);
                const victim = all.find((item) => item.start >= killed.index + killed[0].length);
                if (/被/u.test(text.slice(0, killed.index))) return isAbout(clause, text.indexOf("被"), who, people);
                const held = all.find((item) => item.end <= killed.index && /把\s*$/u.test(text.slice(0, item.start)));
                return (victim ?? held)?.id === who;
            }
            const died = DIED.exec(text);
            return died !== null && clear(died.index) && isAbout(clause, Math.max(died.index, 1), who, people);
        }
        if (ALIVE_OPTION.test(option)) {
            const lived = LIVED.exec(text);
            return lived !== null && clear(lived.index) && isAbout(clause, Math.max(lived.index, 1), who, people);
        }
        const at = option.trim().length < 2 ? -1 : text.indexOf(option.trim());
        return at >= 0 && clear(at) && isAbout(clause, Math.max(at, 1), who, people);
    });
}

// ── 一句话 ──

/** 一笔里有这么多是原话的字，才算原话说的。 */
const NOTE_SAID = 0.6;
const NEGATED = /(?:没有?|不|别|未|差点|想|要)\s*$/u;

/** 去掉名字与虚字以后剩下的。 */
const bare = (text: string, people: readonly Named[]): string => people.flatMap(({names}) => names).sort((a, b) => b.length - a.length).reduce((rest, name) => (name === "" ? rest : rest.replaceAll(name, "")), text).replace(/[她他它了着的地得]/gu, "");

/** 原话里说到这个人：写了名字，或只写了“他”“她”。 */
export function isNamed(saying: Saying, who: string, people: readonly Named[]): boolean {
    const quote = saying.text.slice(saying.start, saying.end);
    const all = mentions(quote, people);
    return all.some((item) => item.id === who) || PRONOUN.test(quote) || (all.length === 0 && clausesOf(saying).some((clause) => subjectsOf(clause, 1, people).includes(who)));
}

export function noteSaid(saying: Saying, note: string, who: string, people: readonly Named[]): boolean {
    const quote = bare(saying.text.slice(saying.start, saying.end), people);
    const said = bare(note, people);
    if (plainText(said).length < 2 || coverage(said, quote) < NOTE_SAID || !isNamed(saying, who, people)) return false;
    // “没有怀孕”说成“怀孕了”。
    for (let at = 0; at < said.length - 1; at += 1) {
        const found = quote.indexOf(said.slice(at, at + 2));
        if (found >= 0) return !NEGATED.test(quote.slice(0, found)) || NEGATED.test(said.slice(0, at)) || /没|不|未/u.test(said);
    }
    return false;
}

// ── 关系、知情、伏笔 ──

export function relationSaid(saying: Saying, kind: string, who: string, other: string, people: readonly Named[]): boolean {
    if (plainText(kind) === "" || !isNamed(saying, who, people) || !isNamed(saying, other, people)) return false;
    return clausesOf(saying).some(({text}) => {
        const at = text.indexOf(kind.trim());
        return at >= 0 && !MAYBE.test(text.slice(0, at)) && !ASKED.test(text);
    });
}

const LEARNED = {
    knows: /知道|得知|明白|发现|认出|看穿|看清|确认|认定|查到|查清|查出|弄清|想起|想通|想明白|看见|看到|听见|撞见|告诉|坦白|承认|说出|揭穿|揭开/u,
    suspects: /怀疑|猜|疑心|起疑|觉得不对|不对劲|可疑/u,
    misbelieves: /以为|误会|误认|误当|当成|信以为真/u,
} as const;
/** 说给别人听的：知道了的是听的人。 */
const TOLD = /告诉|坦白|承认|说出|揭穿|揭开/u;
const NOT_LEARNED = /(?:没|没有|不|未|并不|还没|想|要|谁|别|才)\s*$/u;

export function learnSaid(saying: Saying, degree: keyof typeof LEARNED, point: string, who: string, people: readonly Named[]): boolean {
    if (!isMentioned(saying, point, people)) return false;
    return clausesOf(saying).some((clause) => {
        const found = LEARNED[degree].exec(clause.text);
        if (found === null || NOT_LEARNED.test(clause.text.slice(0, found.index)) || ASKED.test(clause.text)) return false;
        const before = clause.text.slice(0, found.index);
        if (degree === "knows" && MAYBE.test(before)) return false;
        const subject = subjectsOf(clause, Math.max(found.index, 1), people);
        if (!TOLD.test(found[0])) return subject.length === 0 ? isNamed(saying, who, people) : subject.includes(who);
        return !subject.includes(who) && isNamed(saying, who, people);
    });
}

/** 名字里说不出是哪一件的词与虚字。 */
const EMPTY = /就是|当年|当初|那个|这个|以前|其实|真相|秘密|事情|自己|没有|不是|因为|所以|[的了是把在有和与被那这个就也着过从对为之其她他它我你]/gu;

/** 秘密与伏笔的名字是一句话，粗纲里不会照着写：说到了里面的实词就算说的是它。人名不算，那只说明提到了这个人。 */
function isMentioned(saying: Saying, name: string, people: readonly Named[]): boolean {
    const quote = plainText(saying.text.slice(saying.start, saying.end));
    const rest = people.flatMap(({names}) => names).sort((a, b) => b.length - a.length).reduce((text, one) => (one === "" ? text : text.replaceAll(one, " ")), name).replace(EMPTY, " ");
    return rest.split(/[\s\p{P}]+/u).some((run) => Array.from({length: Math.max(0, run.length - 1)}, (_none, at) => plainText(run.slice(at, at + 2))).some((pair) => pair.length === 2 && quote.includes(pair)));
}

/** 收回与揭一部分要原话说穿了；埋下、提一下只要说到了它。 */
const REVEALED = /原来|真相|揭开|揭穿|说穿|谜底|终于|打开了|派上用场|用上了|明白|认出|想起|兑现|应验|水落石出|正是/u;
export function seedSaid(saying: Saying, role: "plant" | "echo" | "mislead" | "partial" | "payoff", name: string, people: readonly Named[]): boolean {
    if (!isMentioned(saying, name, people)) return false;
    if (role !== "partial" && role !== "payoff") return true;
    return clausesOf(saying).some(({text}) => {
        const found = REVEALED.exec(text);
        return found !== null && !MAYBE.test(text.slice(0, found.index));
    });
}
