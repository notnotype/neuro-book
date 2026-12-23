/**
 * 整理的草稿（docs/specs/roleplay/trial.md 输出 14、15）：采摘的段拼成正文，写进作品前把卡与模型给的文字按纯文字转义。
 */

import type {PickView} from "../shared/contracts";

/** 旁白是给主持的话，不进正文。 */
export const inDraft = (pick: PickView): boolean => pick.kind !== "director";

export function draftText(picks: readonly PickView[], chosen: ReadonlySet<string>): string {
    return picks.filter((pick) => inDraft(pick) && chosen.has(pick.node)).map((pick) => pick.text.trim()).join("\n\n");
}

/**
 * 写进作品之前转义：外来文字里的图片、链接与标签写成字面文字，存进去以后不会去取网络上的东西，也不会被当成条目标签。
 * 单独的 `*`、`#` 留着：它们最多变成加重或标题，不带来任何动作。
 */
export function plainMarkdown(text: string): string {
    return text.replace(/\r\n?/gu, "\n").replace(/\\(?=[[\]<`{$!])/gu, "\\\\").replace(/[[\]<`]/gu, "\\$&").replace(/\{(?=\{)|\$(?=\{)/gu, "\\$&");
}

/** 裸写的网址会被认成链接：在协议后断开它。 */
const bareLinks = (text: string): string => text.replace(/\b(https?|ftp):(?=\/\/)/giu, "$1\\:").replace(/\bwww\.(?=\S)/giu, "www\\.");

export const safeText = (text: string): string => bareLinks(plainMarkdown(text));

/** 行首会把一行变成标题、列表、引用、围栏或分隔线的记号。 */
const LEAD = /^(?:[#>+\-*=~|]|\d{1,9}(?=[.)]))/u;
const lineText = (line: string): string => safeText(line.trim()).replace(LEAD, (mark) => (/^\d/u.test(mark) ? `${mark}\\` : `\\${mark}`));

/** 条目的主文字按块存：一行一段，行首的记号也转义，每段只会是一段普通文字。 */
export const entryBlocks = (text: string): string[] => text.replace(/\r\n?/gu, "\n").split("\n").filter((line) => line.trim() !== "").map(lineText);

export interface LoreDraft {
    readonly id: number;
    readonly name: string;
    readonly kind: string;
    readonly text: string;
    readonly checked: boolean;
}

export interface HarvestPlan {
    readonly chapter: {readonly title: string; readonly text: string} | null;
    readonly entries: readonly LoreDraft[];
}
