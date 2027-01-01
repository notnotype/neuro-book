/**
 * 剧情各页面、命令与视图的 id：侧栏“剧情”分节（`../web/nav-items.ts`）、两个剧情场景（`scenes.ts`）与浏览器入口（`../web/plugin.ts`）共用。
 */

export const CAUSAL_NET_PAGE = "nbook.plot.causal-net";
export const CHAPTER_ARRANGE_PAGE = "nbook.plot.arrange";
export const TIMELINE_PAGE = "nbook.plot.timeline";
export const SECRETS_PAGE = "nbook.plot.secrets";
export const LEDGER_PAGE = "nbook.plot.ledger";
export const DECISIONS_PAGE = "nbook.plot.decisions";
export const GOALS_PAGE = "nbook.plot.goals";
export const OPEN_CAUSAL_NET_COMMAND = "nbook.plot.open-causal-net";
export const OPEN_ARRANGE_COMMAND = "nbook.plot.open-arrange";
export const OPEN_TIMELINE_COMMAND = "nbook.plot.open-timeline";
export const OPEN_WORLDLINES_COMMAND = "nbook.plot.open-worldlines";
export const OPEN_SECRETS_COMMAND = "nbook.plot.open-secrets";
export const OPEN_LEDGER_COMMAND = "nbook.plot.open-ledger";
export const OPEN_DECISIONS_COMMAND = "nbook.plot.open-decisions";
export const OPEN_GOALS_COMMAND = "nbook.plot.open-goals";
/** 侧栏“故事”容器里在“设定”上面的一节：剧情各页的入口。 */
export const PLOT_NAV_VIEW = "nbook.plot.nav";
/** 场景模式的“本章剧情”按需右岛/浮窗视图，以及 IDE 模式向右分屏的“本章剧情”编辑区页面。 */
export const CHAPTER_CHEAT_VIEW = "nbook.plot.chapter-cheat";
/** 从它的纸卡里拿出来单独摆的草稿。 */
export const CHAPTER_DRAFT_VIEW = "nbook.plot.chapter-draft";
/** “本章剧情”里能从面板里拿出来、各自浮一扇的几张卡。写作景的场景声明（`workbench/shared/scenes.ts`）列着同样几个 id。 */
export const PLOT_CARD_VIEWS = {
    beats: "nbook.plot.chapter-beats",
    outline: "nbook.plot.chapter-outline",
    relations: "nbook.plot.chapter-relations",
    knowing: "nbook.plot.chapter-knowing",
    present: "nbook.plot.chapter-present",
    wants: "nbook.plot.chapter-wants",
    seeds: "nbook.plot.chapter-seeds",
    due: "nbook.plot.chapter-due",
} as const;
export type PlotCard = keyof typeof PLOT_CARD_VIEWS;
export const PLOT_CARDS = Object.keys(PLOT_CARD_VIEWS) as readonly PlotCard[];
export const CHAPTER_CHEAT_PAGE = "nbook.plot.chapter-cheat";
export const OPEN_DUAL_VIEW_COMMAND = "nbook.plot.open-dual-view";
/** 开关按钮用：没开着就打开，开着就收起。命令面板里仍是上面的“打开”。 */
export const TOGGLE_DUAL_VIEW_COMMAND = "nbook.plot.toggle-dual-view";
/** 开关按钮的按下态（`nbook.plot` 的公开状态）。 */
export const DUAL_VIEW_SHOWN_STATE = "nbook.plot/dualViewShown";
