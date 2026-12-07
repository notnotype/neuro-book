/**
 * 中文自然排序（与 `packages/neuro-book/src/plugins/files/shared/names.ts` 及 `workspace.folder-kinds` 保持一致）。
 */

const DIGITS: Readonly<Record<string, number>> = {零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9};
const SMALL_UNITS: Readonly<Record<string, number>> = {十: 10, 百: 100, 千: 1000};

export function chineseNumber(text: string): number | null {
    if (text === "") return null;
    if ([...text].every((char) => char in DIGITS)) {
        let value = 0;
        for (const char of text) value = value * 10 + DIGITS[char]!;
        return value;
    }
    let total = 0;
    let section = 0;
    let current = 0;
    let seen = false;
    for (const char of text) {
        if (char in DIGITS) {
            current = DIGITS[char]!;
            seen = true;
            continue;
        }
        if (char in SMALL_UNITS) {
            const unit = SMALL_UNITS[char]!;
            if (current === 0 && !seen && unit === 10) current = 1;
            if (current === 0 && unit !== 10) return null;
            section += current * unit;
            current = 0;
            seen = true;
            continue;
        }
        if (char === "万") {
            section += current;
            if (section === 0) return null;
            total += section * 10000;
            section = 0;
            current = 0;
            seen = true;
            continue;
        }
        return null;
    }
    return seen ? total + section + current : null;
}

const CHAPTER_CN = /第([零〇一二两三四五六七八九十百千万]+)(?=[卷章回节部集篇幕话])/gu;
const collator = new Intl.Collator("zh-CN", {numeric: true, sensitivity: "base"});

function normalizeForSort(name: string): string {
    return name.replace(CHAPTER_CN, (match, num: string) => {
        const value = chineseNumber(num);
        return value === null ? match : `第${String(value)}`;
    });
}

export function compareNaturalNames(a: string, b: string): number {
    const cmp = collator.compare(normalizeForSort(a), normalizeForSort(b));
    if (cmp !== 0) return cmp;
    return a < b ? -1 : a > b ? 1 : 0;
}
