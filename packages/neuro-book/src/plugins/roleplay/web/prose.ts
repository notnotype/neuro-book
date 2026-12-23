/**
 * 舞台正文的切分（docs/specs/roleplay/trial.md 输出 2、7）：只分段、认心理活动、标出触发到设定的词。交回的都是纯文字，由模板当文字画，
 * 不拼 HTML。
 */

export interface ProseRun {
    readonly text: string;
    /** 触发到的词。 */
    readonly hit: boolean;
    /** 动作与心理活动：换楷体。 */
    readonly aside: boolean;
}

const ASIDE = /(\*[^*\n]{1,400}\*|〈[^〉\n]{1,400}〉)/gu;

export function proseParagraphs(text: string, words: readonly string[]): ProseRun[][] {
    const hits = [...new Set(words)].filter((word) => word.trim() !== "").sort((a, b) => b.length - a.length);
    const pattern = hits.length === 0 ? null : new RegExp(`(${hits.map((word) => word.replace(/[\\^$.*+?()[\]{}|/-]/gu, "\\$&")).join("|")})`, "giu");
    const runsOf = (part: string, aside: boolean): ProseRun[] => (pattern === null ? [part] : part.split(pattern)).map((piece, index) => ({text: piece, hit: index % 2 === 1, aside})).filter((run) => run.text !== "");
    return text.split(/\n+/u).map((line) => line.trim()).filter((line) => line !== "").map((line) => line.split(ASIDE).flatMap((part, index) => (index % 2 === 0 ? runsOf(part, false) : runsOf(part.startsWith("*") ? part.slice(1, -1) : part, true))));
}

/** 名字的第一个字，印在印章里。 */
export const sealOf = (name: string): string => [...name.trim()][0] ?? "·";
