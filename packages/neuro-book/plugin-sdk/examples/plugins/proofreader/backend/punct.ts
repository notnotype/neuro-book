/** 标点检查：纯函数，`bun test` 直接测。 */

export interface PunctProblem {
    /** 第几个字（从 1 起，按码点数）。 */
    readonly index: number;
    readonly message: string;
}

export function checkPunctuation(text: string): PunctProblem[] {
    const problems: PunctProblem[] = [];
    const chars = [...text];
    chars.forEach((char, at) => {
        if (char === "," || char === ";") problems.push({index: at + 1, message: `中文里用了半角「${char}」`});
        if (char === "." && /\p{Script=Han}/u.test(chars[at - 1] ?? "")) problems.push({index: at + 1, message: "中文句末用了半角「.」"});
        if (char === "，" && chars[at + 1] === "，") problems.push({index: at + 1, message: "逗号重复"});
    });
    return problems;
}
