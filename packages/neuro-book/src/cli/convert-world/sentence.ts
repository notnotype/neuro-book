/** 旧描述拆成一句话与描述（docs/specs/canon/conversion.md 输出 4）。 */

/** 一拍的一句话的上限（nb-canon 的写入校验）。 */
const MAX = 200;
export const EMPTY_SENTENCE = "（没有文字）";
const ENDS = new Set("。！？!?…");
const CLOSERS = new Set("”’」』）)】》\"'");
const PAIRS: Readonly<Record<string, string>> = {"“": "”", "‘": "’", "「": "」", "『": "』", "（": "）", "(": ")", "【": "】", "《": "》"};

export interface Sentence {
    readonly sentence: string;
    /** 原文；与一句话完全相同时没有。 */
    readonly description?: string;
    readonly cut: boolean;
}

/** 第一句到第一个句末标点（连着的句末标点与收尾引号一起收）或换行；引号、括号里的标点不算句末，除非它们没有配对。 */
function firstSentence(text: string, paired = true): string {
    const closers: string[] = [];
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index]!;
        if (char === "\n" || char === "\r") return closers.length > 0 ? firstSentence(text.slice(0, index), false) : text.slice(0, index);
        if (char === closers.at(-1)) {
            closers.pop();
            continue;
        }
        if (paired && PAIRS[char] !== undefined) {
            closers.push(PAIRS[char]);
            continue;
        }
        if (!ENDS.has(char) || closers.length > 0) continue;
        let end = index + 1;
        while (end < text.length && ENDS.has(text[end]!)) end += 1;
        while (end < text.length && CLOSERS.has(text[end]!)) end += 1;
        return text.slice(0, end);
    }
    return closers.length > 0 ? firstSentence(text, false) : text;
}

export function sentenceOf(text: string): Sentence {
    const whole = text.trim();
    if (whole === "") return {sentence: EMPTY_SENTENCE, cut: false};
    let sentence = firstSentence(whole).trim();
    const long = sentence.length > MAX;
    if (long) {
        const high = sentence.charCodeAt(MAX - 2);
        sentence = `${sentence.slice(0, high >= 0xd800 && high <= 0xdbff ? MAX - 2 : MAX - 1)}…`;
    }
    return {sentence, ...(sentence === text ? {} : {description: text}), cut: long};
}
