/**
 * 骰子的写法与结算（docs/specs/roleplay/trial.md 输出 30）。纯函数：点数由调用方的 `face(n)`（1 到 n）给，服务端给的是密码学随机源。
 *
 * - `3d6`、`d20+5`、`2d20kh1`（取高）、`2d20kl1`（取低）、`1d6!`（掷出最大再掷，次数有上限）、`4dF`（命运骰，每颗 -1 到 1）；
 * - `1d100b1`、`1d100p1`：百分骰的奖励骰与惩罚骰，多掷几颗十位，取最好或最差；
 * - `5d10>=8`：几颗以上的骰子池后面直接跟比较，数有几颗够；其余的比较都拿总数去比：`d20+5>=15`、`1d100<=55`、`d20+5 dc 15`；
 * - `d20+5 vs d20+3`：对抗，两边各掷各的。
 */

export const DICE_MAX = 100;
export const SIDES_MAX = 1000;
export const DICE_TEXT_MAX = 80;
/** 一组骰子至多连着加掷这么多颗。 */
export const EXPLODE_MAX = 20;
const TERMS_MAX = 8;
const BONUS_MAX = 9999;

export type Outcome = "critical" | "success" | "tie" | "failure" | "fumble";
type Compare = ">=" | "<=" | ">" | "<";

interface DiceTerm {
    readonly kind: "dice";
    readonly sign: 1 | -1;
    readonly count: number;
    /** 0 是命运骰。 */
    readonly sides: number;
    readonly keep: {readonly high: boolean; readonly count: number} | null;
    readonly explode: boolean;
    /** 百分骰多掷几颗十位；正的是奖励，负的是惩罚。 */
    readonly extra: number;
}
type Term = DiceTerm | {readonly kind: "flat"; readonly value: number};
interface Side {
    readonly terms: readonly Term[];
    readonly text: string;
}
export interface DicePlan {
    readonly side: Side;
    readonly target: {readonly by: Compare; readonly value: number; /** 数有几颗够，不比总数。 */ readonly pool: boolean} | null;
    readonly against: Side | null;
    readonly text: string;
}

export interface DiceResult {
    readonly text: string;
    /** 掷出的每一颗，包括没有取的。 */
    readonly dice: number[];
    /** `dice` 里没有取的是第几颗。 */
    readonly dropped: number[];
    readonly bonus: number;
    /** 总数；骰子池是够的颗数。 */
    readonly total: number;
    /** 对抗时对方的总数。 */
    readonly against: number | null;
    readonly outcome: Outcome | null;
}

/** 从开头读一条写法；交回它占了几个字，后面的不管。不是一条完整的写法时是 null。 */
export function readDice(source: string): {readonly plan: DicePlan; readonly length: number} | null {
    let at = 0;
    const take = (pattern: RegExp): RegExpExecArray | null => {
        pattern.lastIndex = at;
        const match = pattern.exec(source);
        if (match !== null) at = pattern.lastIndex;
        return match;
    };
    const side = (): Side | null => {
        const terms: Term[] = [];
        const texts: string[] = [];
        for (;;) {
            const before = at;
            const sign = terms.length === 0 ? "+" : take(/[ \t]{0,2}([+-])[ \t]{0,2}/uy)?.[1];
            if (sign === undefined) break;
            const lead = terms.length === 0 ? "" : sign;
            const dice = take(/(\d{0,3})d(\d{1,4}|f)(?:(kh|kl|b|p)(\d{1,2}))?(!)?/iuy);
            if (dice !== null) {
                const count = dice[1] === "" ? 1 : Number(dice[1]);
                const sides = dice[2]!.toLowerCase() === "f" ? 0 : Number(dice[2]);
                const mod = dice[3]?.toLowerCase();
                const amount = Number(dice[4] ?? 0);
                const explode = dice[5] !== undefined;
                const percent = mod === "b" || mod === "p";
                if (count < 1 || count > DICE_MAX || (sides !== 0 && (sides < 2 || sides > SIDES_MAX))) return null;
                if (percent ? count !== 1 || sides !== 100 || amount < 1 || amount > 5 : mod !== undefined && (amount < 1 || amount > count)) return null;
                if (explode && (sides === 0 || percent)) return null;
                terms.push({kind: "dice", sign: sign === "-" ? -1 : 1, count, sides, keep: mod === undefined || percent ? null : {high: mod === "kh", count: amount}, explode, extra: percent ? (mod === "b" ? amount : -amount) : 0});
                texts.push(`${lead}${String(count)}d${sides === 0 ? "F" : String(sides)}${mod === undefined ? "" : `${mod}${String(amount)}`}${explode ? "!" : ""}`);
            } else {
                const flat = take(/\d{1,4}(?!\d|d)/iuy);
                if (flat === null) {
                    if (terms.length === 0) return null;
                    at = before;
                    break;
                }
                terms.push({kind: "flat", value: Number(flat[0]) * (sign === "-" ? -1 : 1)});
                texts.push(`${lead}${String(Number(flat[0]))}`);
            }
            if (terms.length > TERMS_MAX) return null;
        }
        const dice = terms.reduce((sum, term) => sum + (term.kind === "dice" ? term.count : 0), 0);
        const flat = terms.reduce((sum, term) => sum + (term.kind === "flat" ? Math.abs(term.value) : 0), 0);
        return dice < 1 || dice > DICE_MAX || flat > BONUS_MAX ? null : {terms, text: texts.join("")};
    };
    const left = side();
    if (left === null) return null;
    let target: DicePlan["target"] = null;
    let against: Side | null = null;
    let tail = "";
    const compare = take(/[ \t]{0,2}(>=|<=|>|<|dc[ \t]{0,2})[ \t]{0,2}(\d{1,4})/iuy);
    if (compare !== null) {
        const by = (/^dc/iu.test(compare[1]!) ? ">=" : compare[1]!) as Compare;
        const only = left.terms.length === 1 ? left.terms[0]! : null;
        target = {by, value: Number(compare[2]), pool: only?.kind === "dice" && only.count > 1 && only.keep === null && only.sides !== 0 && !/^dc/iu.test(compare[1]!)};
        tail = `${by}${String(target.value)}`;
    } else {
        const before = at;
        if (take(/[ \t]{1,2}vs[ \t]{1,2}/iuy) !== null) {
            against = side();
            if (against === null) at = before;
            else tail = ` vs ${against.text}`;
        }
    }
    // 后面紧跟着字母或数字：不是一条写法，是一个凑巧开头相同的词。
    return /^[\da-z]/iu.test(source.slice(at)) ? null : {plan: {side: left, target, against, text: `${left.text}${tail}`}, length: at};
}

/** 整段文字是不是一条写法。 */
export function parseDice(source: string): DicePlan | null {
    const text = source.trim();
    if (text === "" || text.length > DICE_TEXT_MAX) return null;
    const read = readDice(text);
    return read !== null && read.length === text.length ? read.plan : null;
}

type Face = (sides: number) => number;
interface Rolled {
    readonly dice: number[];
    readonly dropped: number[];
    readonly bonus: number;
    readonly total: number;
    readonly kept: number[];
}

function rollTerm(term: DiceTerm, face: Face): {readonly dice: number[]; readonly dropped: ReadonlySet<number>} {
    if (term.extra !== 0) {
        const units = face(10) - 1;
        const dice = Array.from({length: Math.abs(term.extra) + 1}, () => ((face(10) - 1) * 10 + units) || 100);
        const best = dice.indexOf(term.extra > 0 ? Math.min(...dice) : Math.max(...dice));
        return {dice, dropped: new Set([...dice.keys()].filter((index) => index !== best))};
    }
    const one = (): number => (term.sides === 0 ? face(3) - 2 : face(term.sides));
    const dice = Array.from({length: term.count}, one);
    if (term.explode) {
        for (let index = 0, more = 0; index < dice.length && more < EXPLODE_MAX; index += 1) {
            if (dice[index] !== term.sides) continue;
            dice.push(one());
            more += 1;
        }
    }
    if (term.keep === null) return {dice, dropped: new Set()};
    const {high, count} = term.keep;
    const order = [...dice.keys()].sort((a, b) => (high ? dice[b]! - dice[a]! : dice[a]! - dice[b]!) || a - b);
    return {dice, dropped: new Set(order.slice(count))};
}

function rollSide(side: Side, face: Face): Rolled {
    const dice: number[] = [];
    const dropped: number[] = [];
    const kept: number[] = [];
    let bonus = 0;
    let total = 0;
    for (const term of side.terms) {
        if (term.kind === "flat") {
            bonus += term.value;
            continue;
        }
        const got = rollTerm(term, face);
        got.dice.forEach((value, index) => {
            if (got.dropped.has(index)) dropped.push(dice.length);
            else {
                kept.push(value);
                total += value * term.sign;
            }
            dice.push(value);
        });
    }
    return {dice, dropped, bonus, total: total + bonus, kept};
}

const meets = (value: number, by: Compare, target: number): boolean => (by === ">=" ? value >= target : by === "<=" ? value <= target : by === ">" ? value > target : value < target);

/** 只掷一颗、比总数时才有大成功与大失败：二十面骰看 20 与 1，往低比的百分骰看 1 与 100。 */
function extreme(plan: DicePlan, kept: readonly number[]): Outcome | null {
    const dice = plan.side.terms.filter((term) => term.kind === "dice");
    if (dice.length !== 1 || kept.length !== 1 || plan.target?.pool === true) return null;
    const {sides} = dice[0]!;
    if (sides === 20 && plan.target?.by !== "<=" && plan.target?.by !== "<") return kept[0] === 20 ? "critical" : kept[0] === 1 ? "fumble" : null;
    if (sides === 100 && plan.target?.by === "<=") return kept[0] === 1 ? "critical" : kept[0] === 100 ? "fumble" : null;
    return null;
}

export function rollDice(plan: DicePlan, face: Face): DiceResult {
    const mine = rollSide(plan.side, face);
    const base = {text: plan.text, dice: mine.dice, dropped: mine.dropped, bonus: mine.bonus};
    if (plan.against !== null) {
        const theirs = rollSide(plan.against, face);
        return {...base, total: mine.total, against: theirs.total, outcome: extreme(plan, mine.kept) ?? (mine.total > theirs.total ? "success" : mine.total < theirs.total ? "failure" : "tie")};
    }
    if (plan.target === null) return {...base, total: mine.total, against: null, outcome: null};
    const {by, value, pool} = plan.target;
    if (pool) {
        const enough = mine.kept.filter((face) => meets(face, by, value)).length;
        return {...base, total: enough, against: null, outcome: enough > 0 ? "success" : "failure"};
    }
    return {...base, total: mine.total, against: null, outcome: extreme(plan, mine.kept) ?? (meets(mine.total, by, value) ? "success" : "failure")};
}

/** `/r 2d6+3`；认不出、超出范围的不掷，原样留着。`/rb` 暗骰、`/rw` 只有自己知道、`/rd` 不让玩家知道。 */
const COMMAND = /(^|[\s，。；！？（(])\/r(oll|b|w|d)?[ \t]{1,4}(?=[\dd])/giu;

/** 写法到哪里为止由 `readDice` 说了算，下一条命令从那之后接着找：一句里可以连着写几条。 */
export function throwDice(text: string, take: (source: string, kind: string) => number): string {
    const kept: string[] = [];
    let at = 0;
    COMMAND.lastIndex = 0;
    for (let match = COMMAND.exec(text); match !== null; match = COMMAND.exec(text)) {
        const from = COMMAND.lastIndex;
        const length = take(text.slice(from, from + DICE_TEXT_MAX), match[2]?.toLowerCase() ?? "");
        if (length === 0) continue;
        kept.push(text.slice(at, match.index), match[1]!);
        at = from + length;
        COMMAND.lastIndex = at;
    }
    return kept.join("") + text.slice(at);
}

/** 这句话除了骰子命令什么都没有：不请主持也能掷。 */
export function onlyDice(text: string): boolean {
    let count = 0;
    const rest = throwDice(text, (source) => {
        const length = readDice(source)?.length ?? 0;
        if (length > 0) count += 1;
        return length;
    });
    return count > 0 && rest.trim() === "";
}
