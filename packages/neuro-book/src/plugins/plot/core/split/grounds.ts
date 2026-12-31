/**
 * 一处设定变化，粗纲的原话有没有直接说（docs/specs/plot/split.md 输出 6）。
 *
 * 从严：说得含糊、没发生、分不清是谁的，一律当没说，那件事只留在节拍的文字里，后面记账时再补；写错了设定，后面每一章都跟着错。只认
 * 中文的说法，别的语言写的粗纲拆得出节拍，写不出设定变化。
 *
 * 判断看原话，不看模型写的节拍文字。分两件事：
 *
 * - **发生了没有**（`happened`）：先由模型逐处标明（`answer.ts`），这里按字眼兜底，新的说法不往这里加词。每一种设定变化都从 `stated` 这一个入口过，在写着证据的那个小句上判断，不分是钱、近况还是知情。
 * - **说的是不是它**：各种变化各自找证据在第几个字。谁和谁的事由模型读，程序只核对写到了；钱是谁给谁也听模型的，程序只核对数目和人都写着、
 *   一笔钱的两头都写了（`wholeSums`）。
 */

import type {Patch} from "@notnotype/nb-canon/schema";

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
    /** 同一句里后面的几个小句；原话只到前半句时也算。 */
    readonly after: readonly string[];
}

const SENTENCE_END = /[。！？；\n!?;]/gu;
/** 原话所在的整句，从第几个字到第几个字。 */
function sentenceOf({text, start, end}: Saying): {readonly start: number; readonly end: number} {
    const marks = [...text.matchAll(SENTENCE_END)].map((mark) => mark.index);
    return {start: (marks.findLast((at) => at < start) ?? -1) + 1, end: (marks.find((at) => at >= end - 1) ?? text.length - 1) + 1};
}

/** 原话的几个小句，各带着同一句里它前后的。 */
function clausesOf(saying: Saying): Clause[] {
    const whole = sentenceOf(saying);
    const out: Clause[] = [];
    let sentence: {readonly text: string; readonly inside: boolean}[] = [];
    const close = (): void => {
        const texts = sentence.map((piece) => piece.text);
        for (const [index, piece] of sentence.entries()) if (piece.inside && piece.text !== "") out.push({text: piece.text, before: texts.slice(0, index), after: texts.slice(index + 1)});
        sentence = [];
    };
    let at = whole.start;
    for (const piece of saying.text.slice(whole.start, whole.end).split(/(?<=[，。！？；\n!?;]|,(?!\d))/u)) {
        sentence.push({text: piece.trim(), inside: at + piece.length > saying.start && at < saying.end});
        at += piece.length;
        if (/[。！？；\n!?;]$/u.test(piece)) close();
    }
    close();
    return out;
}

const PRONOUN = /[她他它]|对方|自己/u;

// ── 发生了没有 ──
//
// 证据前面有这些字时，说的不是已经发生的事。宁可多拦：拦错了只是少记一笔，放错了后面每一章都跟着错。所以“不”“没”“想”“要”这些
// 单字一律拦，只放过明知不碍事的几个词；新的说法漏记时不用往这里加词。

/** 没有的事。 */
const NEGATED = /没(?!想到|料到|多久|过多久|多时|一会|几天|等|忍住)|未(?!来|婚)|(?<!忍|禁|对|二话|差)不(?!小心|慎|得不|得已|由|禁|料|久|但|仅|只|过|断|停|时|幸|动声色|声不响|知不觉|约而同)|(?<![分特告区性离级])别(?!人|的|处|墅|扭)|甭|勿|拒绝|否认|推辞|谢绝|避免|防止|阻止|免得|省得|以免/u;
/** 可能的、猜的、差一点的、问的。 */
const UNSURE = /可能|也许|或许|大概|恐怕|好像|似乎|仿佛|像是|说不定|估计|估摸|多半|八成|差点|差一点|险些|几乎|怀疑|疑心|猜|觉得|认为|相信|担心|害怕|怕|看样子|看起来|看上去|本来|原本|是不是|是否|有没有|能不能|会不会|难道|谁(?!知|料)|什么|怎么|哪(?!怕)|岂|何必/u;
/** 别人嘴里的、叫别人去做的。 */
const SAID = /(?<!不|别|没|小|话|虽)说(?!完|不|服|话|破|穿|起|到|了|着|明|笑)|告诉|坦白|承认|透露|回答|问(?!候|题)|喊|让|叫|求|劝|催|逼|命令|吩咐|嘱咐|叮嘱/u;
/** 打算、答应、还没到的。后面几个小句也还是打算，直到换了一个人做主语，或写出了结果。 */
const INTENDED = /想(?!到|起|通|明白|了|来|必)|打算|准备|计划|盘算|琢磨|考虑|犹豫|决定|决心|希望|盼|期待|愿|(?<![重主])要(?!回|到|来|挟|强|命|害|塞|领|素|点)|将(?!军|近|就)|(?<![一机聚开学社约误宴晚])会(?!议|面|儿|客|所|场|计|合|意|心)|(?<!只|不)能|可以|应该|应当|本该|必须|答应|承诺|保证|发誓|约好|约定|扬言|威胁|试图|企图|争取/u;
/** 听来的、假设的、梦里的、装的、弄错的：到这一句完都是。 */
const UNREAL = /如果|假如|假使|假设|倘若|倘使|要是|要不是|若是|若(?!干|无其事|有所思|即若离)|万一|一旦|除非|只要|哪怕|即使|即便|就算|听说|听闻|据说|据称|传说|传闻|谣传|相传|风闻|有人说|说是|梦见|梦到|梦里|梦中|做梦|个梦|幻想|幻觉|想象|设想|以为|误会|误认|误当|装作|装成|装出|装(?=病|死|伤|受|晕|疯|醉)|假装|佯装|谎|声称|自称|宣称|骗(?!走|来|到|了|光|去|取|得|过)|早知道|说[：:]/u;
/** 换到结果上了。 */
const RESULT = /^(?:最后|最终|终于|结果|后来|于是|果然|当场|当晚)/u;
const ASKED = /(?:[？?]|吗|呢|怎么办|的话|就好了|就糟了|似的)[\p{P}\s]*$/u;
/** 说完又推翻的。 */
const UNDONE = /是假的|是装的|是骗|是梦|是谎|没成|未遂|未果|[没不]肯?[收要]|拒绝|退回|推回/u;

/** 小句里第 `at` 个字起写着的那件事，是已经发生的。 */
function happened(clause: Clause, at: number, people: readonly Named[]): boolean {
    const lead = clause.text.slice(0, at);
    if ([NEGATED, UNSURE, SAID, INTENDED, UNREAL].some((words) => words.test(lead)) || ASKED.test(clause.text)) return false;
    if ([clause.text.slice(at), ...clause.after].some((text) => UNDONE.test(text)) || clause.before.some((text) => UNREAL.test(text))) return false;
    // 从近到远看前面的小句：先碰到换了主语或写出结果的，再往前的打算就管不到这里。
    for (const text of [clause.text, ...[...clause.before].reverse()]) {
        if (text !== clause.text && INTENDED.test(text)) return false;
        if (RESULT.test(text) || mentions(text, people)[0]?.start === 0) return true;
    }
    return true;
}

/** 有一个小句直接说了：`find` 找证据从第几个字起，没有为 null。所有设定变化都从这里过。 */
function stated(saying: Saying, people: readonly Named[], find: (clause: Clause) => number | null): boolean {
    return clausesOf(saying).some((clause) => {
        const at = find(clause);
        return at !== null && happened(clause, at, people);
    });
}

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
/** 前面写着花、付、赚的，后面跟的不是量词就是一笔钱：“花了五百买药”；“花了三百天”不是。 */
const PAID = /(?:花|付|赔|输|赢|赚|挣)了?\s*$/u;
const MEASURE = /^\s*[个条天年月日点次步遍人里米页字张件只份场分秒小公多]/u;
const BARE_LEAST = 10;
/** 数前面写着剩、到、成：说的是变成了多少，不是多了少了多少。 */
const LANDS = /(?:剩下?|余下?|还有|只有|共有|一共|到|成|为)了?\s*$/u;
/** 这几个要连着字段的名字才算：“存款是三百”；“给她的是三百”不是。 */
const EQUALS = /(?:是|有|存款|余额)\s*$/u;
/** 说的是值多少、欠多少，钱没有动。 */
const PRICED = /欠|值|价|悬赏/u;
/** 数后面接着说这笔钱是为了什么：到这里为止才是给钱这件事。 */
const PURPOSE = /让|叫|劝|求|逼|免得|省得|以免/u;

/** 钱的字段：一笔转账要两头都写。 */
export const isMoney = (field: OpenField["field"]): boolean => MONEY_FIELD.test(`${field.id}${field.label}${(field as {readonly unit?: string}).unit ?? ""}`);

/** 数和这个字段说的是不是一回事。 */
function fits(field: OpenField["field"], clause: Clause, number: Stated): boolean {
    const unit = (field as {readonly unit?: string}).unit ?? "";
    const label = plainText(field.label);
    const named = label !== "" && plainText(clause.text).includes(label);
    if (!isMoney(field)) return named && (number.after === "" || /^\s*(?:[\p{P}]|分|点|级|%|$)/u.test(number.after) || (unit !== "" && number.after.startsWith(unit)));
    const before = clause.text.slice(0, number.start);
    if (PRICED.test(clause.text)) return false;
    return number.money || (number.value >= BARE_LEAST && PAID.test(before) && !MEASURE.test(number.after)) || ((named || number.value >= BARE_LEAST) && BARE_AFTER.test(number.after));
}

/** 原话写明了这个数，也写到了这个人。加还是减听模型的：程序猜不准中文里谁给谁。 */
export function numberSaid(saying: Saying, field: OpenField["field"], who: string, change: {readonly add: number} | {readonly to: number}, people: readonly Named[]): boolean {
    if (!isNamed(saying, who, people)) return false;
    return stated(saying, people, (clause) => {
        const numbers = statedNumbers(clause.text);
        const named = plainText(clause.text).includes(plainText(field.label));
        const found = numbers.find((number, at) => {
            if (!fits(field, clause, number)) return false;
            const before = clause.text.slice(0, number.start);
            const last = numbers[at - 1];
            // “从四万变成三万”两头都写了。
            const moved = last !== undefined && /从|由/u.test(clause.text.slice(0, last.start)) && /到|成|为|剩/u.test(clause.text.slice(last.end, number.start)) ? number.value - last.value : null;
            if ("to" in change) return change.to === number.value && (moved !== null || LANDS.test(before) || (named && EQUALS.test(before)));
            return moved === null ? Math.abs(change.add) === number.value && !LANDS.test(before) : moved === change.add;
        });
        if (found === undefined) return null;
        // 给没给成常写在数的后面（“三百块她没要”），所以看到这件事说完为止。
        const rest = clause.text.slice(found.end);
        const purpose = rest.search(PURPOSE);
        return purpose < 0 ? clause.text.length : found.end + purpose;
    });
}

/** 转手的说法。只用来看这笔钱有没有另一头，不看是谁给谁。 */
const HANDED = /给|转|汇|塞|递|送|还|借|付|交|赔|收|拿|抢|偷|骗/u;

/**
 * 一条节拍里的几笔钱，留下两头齐的：给出去的与收进来的各写了一处，数目一样。只写了一头的，那笔钱要是没有另一头（“花了五百买药”、给了
 * 书里没有的人）才留；有另一头却没写，两头都不写，不能只扣不加。`holders` 是书里记着钱的人。
 */
export function wholeSums(saying: Saying, patches: readonly Patch[], isSum: (patch: Patch) => boolean, holders: readonly Named[]): Patch[] {
    const sums = patches.filter(isSum);
    const {start, end} = sentenceOf(saying);
    const sentence = saying.text.slice(start, end);
    /** 这几个字里除了他，还写到了别的记着钱的人。 */
    const others = (text: string, who: string): boolean => holders.some(({id}) => id !== who) && (mentions(text, holders).some(({id}) => id !== who) || /[她他]|对方|人家|两人|彼此/u.test(text));
    const whole = (patch: Patch): boolean => {
        if (patch.op !== "add") return true;
        const value = Number(patch.value);
        const same = sums.filter((other) => other.op === "add" && Math.abs(Number(other.value)) === Math.abs(value));
        if (same.length > 1) return same.length === 2 && same[0]!.at.entry !== same[1]!.at.entry && Number(same[0]!.value) === -Number(same[1]!.value);
        // 另一头写的是“只剩多少”。
        if (sums.some((other) => other.op === "set" && other.at.entry !== patch.at.entry)) return true;
        const alone = clausesOf(saying).filter(({text}) => statedNumbers(text).some((number) => number.value === Math.abs(value)));
        return !(HANDED.test(sentence) && others(sentence, patch.at.entry)) && !alone.some(({text}) => others(text, patch.at.entry));
    };
    return patches.filter((patch) => !isSum(patch) || whole(patch));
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
    return stated(saying, people, (clause) => {
        const {text} = clause;
        const about = (at: number): number | null => (isAbout(clause, Math.max(at, 1), who, people) ? at : null);
        if (DEAD_OPTION.test(option)) {
            const killed = KILLED.exec(text);
            if (killed !== null) {
                const all = mentions(text, people);
                if (/被/u.test(text.slice(0, killed.index))) return about(text.indexOf("被")) === null ? null : killed.index;
                const victim = all.find((item) => item.start >= killed.index + killed[0].length) ?? all.find((item) => item.end <= killed.index && /把\s*$/u.test(text.slice(0, item.start)));
                return victim?.id === who ? killed.index : null;
            }
            const died = DIED.exec(text);
            return died === null ? null : about(died.index);
        }
        if (ALIVE_OPTION.test(option)) {
            const lived = LIVED.exec(text);
            return lived === null ? null : about(lived.index);
        }
        const at = option.trim().length < 2 ? -1 : text.indexOf(option.trim());
        return at < 0 ? null : about(at);
    });
}

// ── 一句话 ──

/** 一笔里有这么多是原话的字，才算原话说的。 */
const NOTE_SAID = 0.6;
const DROPPED = /[她他它了着的地得]/u;

/** 去掉名字与虚字以后剩下的，与每个字原来在第几位。 */
function bareOf(text: string, people: readonly Named[]): {readonly chars: string; readonly at: readonly number[]} {
    const names = mentions(text, people);
    const at = Array.from({length: text.length}, (_none, index) => index).filter((index) => !DROPPED.test(text[index]!) && !names.some((name) => name.start <= index && index < name.end));
    return {chars: at.map((index) => text[index]!).join(""), at};
}

const words = new Intl.Segmenter("zh", {granularity: "word"});
const wordsOf = (text: string): string[] => [...words.segment(text)].map((word) => word.segment).filter((word) => plainText(word) !== "" && !(word.length === 1 && DROPPED.test(word)));

/** 换了个次序说的：每个词原话里都有，“受伤”对“打伤”这样只有末一个字相同的不能过半。 */
function reworded(note: string, quote: string): boolean {
    const [said, there] = [wordsOf(note), new Set(wordsOf(quote))];
    const whole = said.filter((word) => (word.length === 1 ? there.has(word) : quote.includes(word)));
    return whole.length > 0 && whole.length * 2 >= said.length && said.every((word) => whole.includes(word) || (word.length > 1 && quote.includes(word.at(-1)!)));
}

/** 原话里说到这个人：写了名字，或只写了“他”“她”。一条节拍的原话常从半句起，省掉的主语在同一句前面的小句里，所以从整句的开头看起。 */
export function isNamed(saying: Saying, who: string, people: readonly Named[]): boolean {
    const quote = saying.text.slice(sentenceOf(saying).start, saying.end);
    const all = mentions(quote, people);
    return all.some((item) => item.id === who) || PRONOUN.test(quote);
}

export function noteSaid(saying: Saying, note: string, who: string, people: readonly Named[]): boolean {
    const said = bareOf(note, people).chars;
    if (plainText(said).length < 2 || !isNamed(saying, who, people)) return false;
    const pairs = Array.from({length: said.length - 1}, (_none, at) => said.slice(at, at + 2));
    // 一笔可以由几个小句拼成，每个用到的小句都要是发生了的。
    const real = clausesOf(saying).flatMap((clause) => {
        const {chars, at} = bareOf(clause.text, people);
        const from = Math.min(...pairs.map((pair) => chars.indexOf(pair)).filter((index) => index >= 0));
        return Number.isFinite(from) && happened(clause, at[from]!, people) ? [{text: clause.text, chars}] : [];
    });
    return coverage(said, real.map(({chars}) => chars).join("，")) >= NOTE_SAID || real.some(({text}) => reworded(note, text));
}

// ── 关系、知情、伏笔 ──

export function relationSaid(saying: Saying, kind: string, who: string, other: string, people: readonly Named[]): boolean {
    if (plainText(kind) === "" || !isNamed(saying, who, people) || !isNamed(saying, other, people)) return false;
    return stated(saying, people, ({text}) => {
        const at = text.indexOf(kind.trim());
        return at < 0 ? null : at;
    });
}

const LEARNED = {
    knows: /知道|得知|明白|发现|认出|看穿|看清|确认|认定|查到|查清|查出|弄清|想起|想通|想明白|看见|看到|听见|撞见|告诉|坦白|承认|说出|揭穿|揭开/u,
    suspects: /怀疑|猜|疑心|起疑|觉得不对|不对劲|可疑/u,
    misbelieves: /以为|误会|误认|误当|当成|信以为真/u,
} as const;
/** 说给别人听的：知道了的是听的人。 */
const TOLD = /告诉|坦白|承认|说出|揭穿|揭开/u;

export function learnSaid(saying: Saying, degree: keyof typeof LEARNED, point: string, who: string, people: readonly Named[]): boolean {
    if (!isMentioned(saying, point, people)) return false;
    return stated(saying, people, (clause) => {
        const found = LEARNED[degree].exec(clause.text);
        if (found === null) return null;
        const subject = subjectsOf(clause, Math.max(found.index, 1), people);
        const about = !TOLD.test(found[0]) ? (subject.length === 0 ? isNamed(saying, who, people) : subject.includes(who)) : !subject.includes(who) && isNamed(saying, who, people);
        return about ? found.index : null;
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
    return stated(saying, people, ({text}) => REVEALED.exec(text)?.index ?? null);
}
