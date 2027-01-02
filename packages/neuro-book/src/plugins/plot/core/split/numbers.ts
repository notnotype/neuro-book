/**
 * 一句中文里写明了哪些数（docs/specs/plot/split.md 输出 6）。只收说得准的：“几千”“两万多”“差不多三万”不算，改设定时就不照它写。
 */

const DIGITS: Readonly<Record<string, number>> = {零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9};
const SMALL: Readonly<Record<string, number>> = {十: 10, 百: 100, 千: 1_000};
const LARGE: Readonly<Record<string, number>> = {万: 10_000, 亿: 100_000_000};
const RUN = /(?:\d[\d,]*(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿])+/gu;
/** 紧挨着数的：“约三百”“好几千”。 */
const VAGUE_NEAR = /(?:约|近|快|数|几|上|第)\s*$/u;
/** 同一小句里数的前面说了，隔几个字也算：“大概给了三百”“估计有五百”。 */
const VAGUE_BEFORE = /大概|大约|约莫|估计|估摸|差不多|将近|接近|几乎|不到|不足|超过|至少|至多|最多|顶多|起码|少说|不止|好几|可能|也许|或许|恐怕|好像|似乎/u;
/** 隔着单位也算：“三万块左右”。 */
const VAGUE_AFTER = /^\s*(?:多|来|左右|上下|出头|以上|以下|几|余|不到|开外)/u;
/** 钱的单位；“两”要紧跟着“银”或在句尾才是单位，在 `statedNumbers` 里另看。 */
const MONEY_UNIT = /^\s*(?:块钱|块|元钱|元|圆|文钱|文|贯|吊钱|枚铜板|铜板|银元|大洋|两银子|两白银|两黄金|美元|美金|港币|人民币|日元|英镑|欧元|灵石|金币|银币|铜币)/u;

/** 读不出一个准数时为 null。 */
export function readNumber(run: string): number | null {
    let [total, section, unit, number] = [0, 0, 1, 0];
    let digits = 0;
    let zero = false;
    for (const token of run.match(/\d[\d,]*(?:\.\d+)?|./gu) ?? []) {
        if (/^\d/u.test(token)) {
            if (digits > 0) return null;
            number = Number(token.replaceAll(",", ""));
            digits = 1;
        } else if (token in DIGITS) {
            const digit = DIGITS[token]!;
            if (digit === 0) {
                zero = true;
                continue;
            }
            // “两三千”“七八个”：挨着的两个数字是约数。
            if (digits > 0) return null;
            number = digit;
            digits = 1;
        } else if (token in SMALL) {
            section += (digits === 0 ? 1 : number) * SMALL[token]!;
            [unit, number, digits, zero] = [SMALL[token]!, 0, 0, false];
        } else {
            total = (total + section + number) * LARGE[token]!;
            [unit, section, number, digits, zero] = [LARGE[token]!, 0, 0, 0, false];
        }
    }
    // “两万三”是两万三千，“三千五”是三千五百；“两万零三”不是。
    const tail = unit >= 100 && !zero && number > 0 && number < 10 ? (number * unit) / 10 : number;
    return Math.round((total + section + tail) * 1e6) / 1e6;
}

export interface Stated {
    readonly value: number;
    /** 在这一小句里的起止，止不含单位。 */
    readonly start: number;
    readonly end: number;
    /** 后面跟着钱的单位。 */
    readonly money: boolean;
    /** 数与单位后面的字。 */
    readonly after: string;
}

/** 一小句里写明的数。约数、“千万别去”“百般”这种不是数的不算。 */
export function statedNumbers(clause: string): Stated[] {
    return [...clause.matchAll(RUN)].flatMap((found): Stated[] => {
        let run = found[0];
        // “三百两”的“两”是单位。
        const taels = /[十百千万亿\d]两$/u.test(run);
        if (taels) run = run.slice(0, -1);
        if (/^[百千万亿]/u.test(run)) return [];
        const [start, end] = [found.index, found.index + run.length];
        const [before, rest] = [clause.slice(0, start), clause.slice(end)];
        const unit = taels ? /^两(?:银子|白银|黄金)?/u.exec(rest)![0] : MONEY_UNIT.exec(rest)?.[0] ?? "";
        const after = rest.slice(unit.length);
        if (VAGUE_NEAR.test(before) || VAGUE_BEFORE.test(before) || VAGUE_AFTER.test(rest) || VAGUE_AFTER.test(after)) return [];
        const value = readNumber(run);
        return value === null ? [] : [{value, start, end, money: unit !== "", after}];
    });
}
