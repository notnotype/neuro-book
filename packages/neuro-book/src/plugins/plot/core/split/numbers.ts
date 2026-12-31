/**
 * 一句中文里写明了哪些数（docs/specs/plot/split.md 输出 6）。只收说得准的：“几千”“两万多”“差不多三万”不算，改设定时就不照它写。
 */

const DIGITS: Readonly<Record<string, number>> = {零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9};
const SMALL: Readonly<Record<string, number>> = {十: 10, 百: 100, 千: 1_000};
const LARGE: Readonly<Record<string, number>> = {万: 10_000, 亿: 100_000_000};
const RUN = /(?:\d[\d,]*(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿])+/gu;
const VAGUE_BEFORE = /(?:约|近|差不多|快|几乎|接近|不到|不足|超过|至少|至多|最多|好几|上|数|几|第)\s*$/u;
const VAGUE_AFTER = /^\s*(?:多|来|左右|上下|出头|以上|以下|几|余)/u;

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

export function statedNumbers(text: string): number[] {
    return [...text.matchAll(RUN)].flatMap((found) => {
        if (VAGUE_BEFORE.test(text.slice(0, found.index)) || VAGUE_AFTER.test(text.slice(found.index + found[0].length))) return [];
        const value = readNumber(found[0]);
        return value === null ? [] : [value];
    });
}
