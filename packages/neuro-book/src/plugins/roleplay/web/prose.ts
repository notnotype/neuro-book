/**
 * 舞台正文的切分（docs/specs/roleplay/trial.md 输出 2、7、25）：分段，认对白、动作、场外话、剧透与系统播报，标出触发到设定的词。只在显示时
 * 做，存下的字不变，所以关掉一个预设立刻看得到。交回的都是纯文字，由模板当文字画，不拼 HTML。
 */

import type {PresetId} from "../shared/rules";

export interface ProseRun {
    readonly text: string;
    /** `aside` 动作与心理活动，换楷体；`say` 对白；`ooc` 写给主持的场外话；`secret` 点开才看的剧透。 */
    readonly kind: "plain" | "aside" | "say" | "ooc" | "secret";
    /** 触发到的词。 */
    readonly hit: boolean;
}

export interface ProseParagraph {
    /** 系统播报单独成段。 */
    readonly notice: boolean;
    readonly runs: readonly ProseRun[];
}

/** 每种只在一行里找，长度有上限，也不嵌套重复：再长的文字也按行线性地走完。 */
const PATTERNS: readonly {readonly preset: PresetId; readonly kind: ProseRun["kind"]; readonly source: string; readonly strip: readonly [number, number]}[] = [
    {preset: "spoiler", kind: "secret", source: "\\|\\|[^|\\n]{1,400}\\|\\|", strip: [2, 2]},
    {preset: "spoiler", kind: "secret", source: "<secret>[^<\\n]{1,1000}</secret>", strip: [8, 9]},
    {preset: "ooc", kind: "ooc", source: "\\(\\([^()\\n]{1,1000}\\)\\)|（（[^（）\\n]{1,1000}））|[[【](?:OOC|场外)[:：][^\\]】\\n]{1,1000}[\\]】]", strip: [0, 0]},
    {preset: "layout", kind: "aside", source: "\\*[^*\\n]{1,400}\\*", strip: [1, 1]},
    {preset: "layout", kind: "aside", source: "〈[^〉\\n]{1,400}〉", strip: [0, 0]},
    {preset: "layout", kind: "say", source: "“[^”\\n]{1,1000}”|「[^」\\n]{1,1000}」", strip: [0, 0]},
];
const NOTICE = /^(?:【[^】\n]{1,200}】|\[系统[^\]\n]{0,200}\].{0,200}|系统(?:提示|播报|公告|消息)[:：].{1,300})$/u;

export function proseParagraphs(text: string, words: readonly string[], off: readonly PresetId[] = []): ProseParagraph[] {
    const hits = [...new Set(words)].filter((word) => word.trim() !== "").sort((a, b) => b.length - a.length);
    const pattern = hits.length === 0 ? null : new RegExp(`(${hits.map((word) => word.replace(/[\\^$.*+?()[\]{}|/-]/gu, "\\$&")).join("|")})`, "giu");
    const used = PATTERNS.filter((item) => !off.includes(item.preset));
    const kinds = used.length === 0 ? null : new RegExp(used.map((item) => `(${item.source})`).join("|"), "giu");
    const runsOf = (part: string, kind: ProseRun["kind"]): ProseRun[] => {
        // 剧透里不标触发词：点开之前不该透出里面有什么。
        const pieces = pattern === null || kind === "secret" ? [part] : part.split(pattern);
        return pieces.map((piece, index) => ({text: piece, kind, hit: index % 2 === 1})).filter((run) => run.text !== "");
    };
    const lineRuns = (line: string): ProseRun[] => {
        const runs: ProseRun[] = [];
        let at = 0;
        for (const match of kinds === null ? [] : line.matchAll(kinds)) {
            const item = used[match.slice(1).findIndex((group) => group !== undefined)]!;
            runs.push(...runsOf(line.slice(at, match.index), "plain"), ...runsOf(match[0].slice(item.strip[0], match[0].length - item.strip[1]), item.kind));
            at = match.index + match[0].length;
        }
        return [...runs, ...runsOf(line.slice(at), "plain")];
    };
    return text.split(/\n+/u).map((line) => line.trim()).filter((line) => line !== "").map((line) => ({notice: !off.includes("layout") && NOTICE.test(line), runs: lineRuns(line)}));
}

/** 名字的第一个字，印在印章里。 */
export const sealOf = (name: string): string => [...name.trim()][0] ?? "·";
