/**
 * 剧情侧几张表的页面状态与名字（docs/specs/plot/author-ui.md 输出 1 到 3）：页面组件与入口共用，放在 `.ts` 里（`.vue` 里导出的类型
 * 普通的类型检查看不到）。
 */

import type {AuthorDecisionSegment} from "../core/author/decisions";
import type {SecretSegment} from "../core/author/secrets";
import {plotText} from "../shared/text";
import type {StrandScale} from "./beats/arrange-axis";
import type {TimelineLens} from "./foreshadow-timeline";

export type PlotTable = "causalNet" | "arrange" | "secrets" | "ledger" | "decisions" | "goals" | "timeline";

/** 剧情总览页标题（约定键），面包屑共用。 */
export const TABLE_TITLES = {
    causalNet: "editorPages.causal-net.title",
    arrange: "editorPages.arrange.title",
    secrets: "editorPages.secrets.title",
    ledger: "editorPages.ledger.title",
    decisions: "editorPages.decisions.title",
    goals: "editorPages.goals.title",
    timeline: "editorPages.timeline.title",
} as const;
export const tableTitle = (table: PlotTable) => plotText(TABLE_TITLES[table]);
/** “谁知道什么”标签的状态。 */
export interface SecretsPageState {
    /** 位置选择的值；空串是缺省位置。 */
    position: string;
    planned: boolean;
    segment: SecretSegment;
    /** 选的人；null 是还没选过（服务按缺省选）。 */
    people: string[] | null;
}

/** 伏笔脉络轴标签的状态。旧版本存下的状态里有 `segment`、没有后面几项，页面按缺省补。 */
export interface LedgerPageState {
    position: string;
    planned: boolean;
    /** 按卷、按人物还是按物件看。 */
    lens?: TimelineLens;
    /** 只看需留心的（其余压淡）。 */
    attention?: boolean;
    /** 搜索词。 */
    query?: string;
    /** 只看第几卷（活页夹顶层分组的序号）；null 是全书。 */
    volume?: number | null;
}

/** 目标表标签的状态。 */
export interface GoalsPageState {
    position: string;
    planned: boolean;
    /** 只看这个人；null 是所有主要角色。 */
    holder: string | null;
    /** 也列达成与放弃的。 */
    finished: boolean;
    /** 收起的组（持有者 id）。 */
    collapsed: string[];
}

/** 待定与约束标签的状态。 */
export interface DecisionsPageState {
    position: string;
    planned: boolean;
    segment: AuthorDecisionSegment;
    /** 页头搜索框里的字。 */
    query: string;
}

/** 因果网图标签的状态（docs/specs/plot/causal-net.md）。 */
export interface CausalNetPageState {
    /** 当前查看的世界线；空串表示首次打开时采用窗口当前线。 */
    worldId: string;
    /** 排法方向（自动 / 横向 / 纵向）。 */
    direction: "auto" | "horizontal" | "vertical";
    /** 因果景里开着的页签；下面四项是另外四页在景里各自的状态，没去过的没有。旧版本存下的状态没有这几项。 */
    tab?: CausalHubTab;
    ledger?: LedgerPageState;
    secrets?: SecretsPageState;
    goals?: GoalsPageState;
    timeline?: TimelinePageState;
    /** 演员视角选的人；null 或没有是不选。 */
    actor?: string | null;
}

/** 时间轴的刻度：一格是多少年、一年、一月、一天，或把一天展开成钟点。 */
export const TIMELINE_SCALES = ["era", "year", "month", "day", "hour"] as const;
export type TimelineScale = (typeof TIMELINE_SCALES)[number];
export type TimelineSide = "beat" | "loose" | "problems";

/** 时间轴标签的状态（docs/specs/plot/timeline-worldlines-ui.md）。 */
export interface TimelinePageState {
    scale: TimelineScale;
    /** 按历法写日期，还是写“第 N 天”；没有第 1 天时一律按历法。 */
    naming: "date" | "n";
    /** 展开成钟点的是哪一天（日序号）；null 是有事的第一天。 */
    day: number | null;
    /** 标出年龄的人（条目 id）。 */
    people: string[];
    side: TimelineSide;
    /** 右栏开着没有；null 是作者还没动过，按宽度定。 */
    sideOpen: boolean | null;
    /** 作者在宽屏下拖出的右栏宽度（像素）；没拖过时按缺省 320。 */
    sideWidth?: number;
    /** 作者在窄屏上下分栏下拖出的下栏高度（像素）；没拖过时按缺省 300。 */
    sideHeight?: number;
    railOpen: boolean;
}
export const newTimelineState = (): TimelinePageState => ({scale: "day", naming: "date", day: null, people: [], side: "beat", sideOpen: null, railOpen: true});

/** 因果景的五个页签：网图、伏笔轴、知情表、目标表、时间轴。 */
export const CAUSAL_HUB_TABS = ["net", "ledger", "secrets", "goals", "timeline"] as const;
export type CausalHubTab = (typeof CAUSAL_HUB_TABS)[number];

export const newSecretsState = (): SecretsPageState => ({position: "", planned: false, segment: "all", people: null});
export const newLedgerState = (): LedgerPageState => ({position: "", planned: false, lens: "volume", attention: false, query: "", volume: null});
export const newGoalsState = (): GoalsPageState => ({position: "", planned: false, holder: null, finished: false, collapsed: []});

/** 章节编排标签的状态（docs/specs/plot/chapter-arrange.md）。 */
export interface ChapterArrangePageState {
    /** 排法方向（自动 / 横向 / 纵向）。 */
    direction: "auto" | "horizontal" | "vertical";
    /** 横排单轴或多视角矩阵。 */
    layout: "single" | "lanes";
    /** 侧栏开着还是收着；null 是作者还没动过，打开时按可用宽度定。 */
    sideOpen: boolean | null;
    /** 节奏带开着没有；缺省关。旧版本存下的状态没有这三项，页面按缺省补。 */
    rhythm?: boolean;
    /** 底部有没有跨章伏笔那一条；缺省有。展开着没有、多高按作品另存（`beats/arrange-strands-record.ts`）。 */
    strands?: boolean;
    /** 跨章伏笔用哪把尺。 */
    strandScale?: StrandScale;
}
