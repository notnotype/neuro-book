/**
 * “剧情”分节的入口（docs/specs/plot/author-ui.md 输出 1）：两张画布、一条待定、四张核查的表，与每一处此刻写什么。
 * 都是数据与纯函数，组件（`components/PlotNavView.vue`）只负责画，点了打开什么由浏览器入口接。
 */

import {
    CAUSAL_NET_PAGE,
    CHAPTER_ARRANGE_PAGE,
    DECISIONS_PAGE,
    GOALS_PAGE,
    LEDGER_PAGE,
    OPEN_ARRANGE_COMMAND,
    OPEN_CAUSAL_NET_COMMAND,
    OPEN_DECISIONS_COMMAND,
    OPEN_GOALS_COMMAND,
    OPEN_LEDGER_COMMAND,
    OPEN_SECRETS_COMMAND,
    OPEN_TIMELINE_COMMAND,
    SECRETS_PAGE,
    TIMELINE_PAGE,
} from "../shared/sidebar";
import type {PlotText} from "./text";

/** 各张表此刻的数；没读到、没读出来为 null。 */
export interface AuditStats {
    /** `nodes` 是落了格的拍，`beats` 是这条线上全部的拍。 */
    readonly timeline: {readonly nodes: number; readonly beats: number; readonly conflicts: number} | null;
    readonly ledger: {readonly unpaid: number; readonly silent: number; readonly all: number} | null;
    readonly secrets: {readonly all: number; readonly misbelieves: number} | null;
    readonly decisions: {readonly pending: number; readonly overdue: number; readonly decided: number} | null;
    readonly goals: {readonly active: number} | null;
}

export type AuditId = keyof AuditStats;

export interface PlotNavItem {
    readonly icon: string;
    /** 编辑器页面的 id：活动页是它时这一项亮着，“在右侧分屏打开”也打开它。 */
    readonly page: string;
    readonly command: string;
}

export const CANVAS_ITEMS: readonly (PlotNavItem & {readonly id: "causal-net" | "arrange"})[] = [
    {id: "causal-net", icon: "i-lucide-network", page: CAUSAL_NET_PAGE, command: OPEN_CAUSAL_NET_COMMAND},
    {id: "arrange", icon: "i-lucide-columns-3", page: CHAPTER_ARRANGE_PAGE, command: OPEN_ARRANGE_COMMAND},
];

export const AUDIT_ITEMS: readonly (PlotNavItem & {readonly id: AuditId})[] = [
    {id: "timeline", icon: "i-lucide-calendar-days", page: TIMELINE_PAGE, command: OPEN_TIMELINE_COMMAND},
    {id: "ledger", icon: "i-lucide-bookmark", page: LEDGER_PAGE, command: OPEN_LEDGER_COMMAND},
    {id: "secrets", icon: "i-lucide-eye-off", page: SECRETS_PAGE, command: OPEN_SECRETS_COMMAND},
    {id: "decisions", icon: "i-lucide-circle-help", page: DECISIONS_PAGE, command: OPEN_DECISIONS_COMMAND},
    {id: "goals", icon: "i-lucide-target", page: GOALS_PAGE, command: OPEN_GOALS_COMMAND},
];

export interface AuditLine {
    /** 名字下面那一句：有数时报现状，没有时说这张表管什么。 */
    readonly note: string;
    /** 行尾的数；null 不画（不写 0）。 */
    readonly count: number | null;
    /** 有要处理的（时间冲突、超期的待定）：这一句用警告色。 */
    readonly warning: boolean;
    /** 行尾的数用警告色：只有它数的就是要处理的那件事时才用。 */
    readonly countWarning: boolean;
}

/** “章节编排”入口上的小图：前几章各一列，每列按这一章的拍数排格，写了的实、没写的淡。 */
export interface ArrangeSketch {
    readonly chapters: number;
    readonly columns: readonly {readonly beats: number; readonly written: number}[];
}

/** 小图最多画几列、一列最多几格；两拍并一格。 */
const SKETCH_COLUMNS = 5;
const SKETCH_CELLS = 7;

export function arrangeSketch(chapters: readonly {readonly id: string}[], digests: ReadonlyMap<string, {readonly beats: number; readonly written: number}>): ArrangeSketch {
    return {chapters: chapters.length, columns: chapters.slice(0, SKETCH_COLUMNS).map(({id}) => ({beats: digests.get(id)?.beats ?? 0, written: digests.get(id)?.written ?? 0}))};
}

/** 一列画几格、几格是实的。 */
export function sketchCells({beats, written}: ArrangeSketch["columns"][number]): readonly boolean[] {
    const cells = Math.min(SKETCH_CELLS, Math.ceil(beats / 2));
    // 全写完的一列都实：单数拍时最后半格也算。
    const solid = written === beats ? cells : Math.floor(written / 2);
    return Array.from({length: cells}, (_, at) => at < solid);
}

/** 画布一行名字下面的那一句：因果网写这条线上有几拍（没有时说它管什么），章节编排只说它管什么。 */
export function canvasNote(id: (typeof CANVAS_ITEMS)[number]["id"], stats: AuditStats, text: PlotText): string {
    const beats = stats.timeline?.beats ?? 0;
    return id === "causal-net" && beats > 0 ? text("nav.causal-net.beats", {count: beats}) : text(`nav.${id}.idle`);
}

/** 一行写什么。没读到与一条都没有写同一句说明，所以读的时候行里不跳。 */
export function auditLine(id: AuditId, stats: AuditStats, text: PlotText): AuditLine {
    const line = (note: string, count: number, warning = false, countWarning = false): AuditLine => ({note, count: count > 0 ? count : null, warning, countWarning});
    const idle = line(text(`nav.${id}.idle`), 0);
    switch (id) {
        case "timeline": {
            const read = stats.timeline;
            if (read === null || read.beats === 0) return idle;
            const note = read.nodes > 0 ? text("nav.timeline.nodes", {count: read.nodes}) : text("nav.timeline.loose", {count: read.beats});
            const count = read.nodes > 0 ? read.nodes : read.beats;
            return read.conflicts > 0 ? line(text("nav.join", {left: note, right: text("nav.timeline.conflicts", {count: read.conflicts})}), count, true) : line(note, count);
        }
        case "ledger": {
            const read = stats.ledger;
            if (read === null || read.all === 0) return idle;
            if (read.unpaid === 0) return line(text("nav.ledger.settled"), 0);
            const note = text("nav.ledger.unpaid", {count: read.unpaid});
            return line(read.silent > 0 ? text("nav.join", {left: note, right: text("nav.ledger.silent", {count: read.silent})}) : note, read.unpaid);
        }
        case "secrets": {
            const read = stats.secrets;
            if (read === null || read.all === 0) return idle;
            const note = text("nav.secrets.all", {count: read.all});
            return line(read.misbelieves > 0 ? text("nav.join", {left: note, right: text("nav.secrets.misbelieves", {count: read.misbelieves})}) : note, read.all);
        }
        case "decisions": {
            const read = stats.decisions;
            if (read === null || read.pending + read.decided === 0) return idle;
            if (read.pending === 0) return line(text("nav.decisions.decided", {count: read.decided}), 0);
            const note = text("nav.decisions.pending", {count: read.pending});
            return read.overdue > 0 ? line(text("nav.join", {left: note, right: text("nav.decisions.overdue", {count: read.overdue})}), read.pending, true, true) : line(note, read.pending);
        }
        case "goals": {
            const read = stats.goals;
            return read === null || read.active === 0 ? idle : line(text("nav.goals.active", {count: read.active}), read.active);
        }
    }
}
