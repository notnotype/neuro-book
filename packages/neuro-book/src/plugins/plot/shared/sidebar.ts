/**
 * 统一「故事」侧栏顶部的总览入口（canon 的贡献点 `canon.sidebar-items`，docs/specs/canon/author-ui.md 输出 1）。
 *
 * 这个贡献点只收声明，入口贡献投给它会被拒绝，所以声明放在插件描述（`../plugin.ts`）的顶层贡献里，生成清单时才带得上；
 * 别的运行位置没有这个贡献点，在那里一直是待接收。点开的页面与命令由浏览器入口（`../web/plugin.ts`）实现，两边共用这里的 id。
 */

import type {SidebarItemDeclaration} from "nbook/plugins/canon/shared/contracts";

export const CAUSAL_NET_PAGE = "nbook.plot.causal-net";
export const CHAPTER_ARRANGE_PAGE = "nbook.plot.arrange";
export const TIMELINE_PAGE = "nbook.plot.timeline";
export const SECRETS_PAGE = "nbook.plot.secrets";
export const LEDGER_PAGE = "nbook.plot.ledger";
export const DECISIONS_PAGE = "nbook.plot.decisions";
export const OPEN_CAUSAL_NET_COMMAND = "nbook.plot.open-causal-net";
export const OPEN_ARRANGE_COMMAND = "nbook.plot.open-arrange";
export const OPEN_TIMELINE_COMMAND = "nbook.plot.open-timeline";
export const OPEN_WORLDLINES_COMMAND = "nbook.plot.open-worldlines";
export const OPEN_SECRETS_COMMAND = "nbook.plot.open-secrets";
export const OPEN_LEDGER_COMMAND = "nbook.plot.open-ledger";
export const OPEN_DECISIONS_COMMAND = "nbook.plot.open-decisions";
/** 场景模式的“本章剧情”按需右岛/浮窗视图，以及 IDE 模式向右分屏的“本章剧情”编辑区页面。 */
export const CHAPTER_CHEAT_VIEW = "nbook.plot.chapter-cheat";
export const CHAPTER_CHEAT_PAGE = "nbook.plot.chapter-cheat";
/** 写作景盖在稿面右缘的硫酸纸（`workbench.margin-sheets`）。 */
export const CHAPTER_VELLUM_SHEET = "nbook.plot.chapter-vellum";
export const OPEN_DUAL_VIEW_COMMAND = "nbook.plot.open-dual-view";
/** 开关按钮用：没开着就打开，开着就收起。命令面板里仍是上面的“打开”。 */
export const TOGGLE_DUAL_VIEW_COMMAND = "nbook.plot.toggle-dual-view";
/** 开关按钮的按下态（`nbook.plot` 的公开状态）。 */
export const DUAL_VIEW_SHOWN_STATE = "nbook.plot/dualViewShown";

/** 按贡献 id；标题由约定键 `sidebarItems.<本地 id>.title` 补齐。 */
export const SIDEBAR_ITEMS: Readonly<Record<string, SidebarItemDeclaration>> = {
    "nbook.plot.causal-net": {icon: "i-lucide-network", order: 10, command: OPEN_CAUSAL_NET_COMMAND, pageType: CAUSAL_NET_PAGE},
    "nbook.plot.arrange": {icon: "i-lucide-columns-3", order: 15, command: OPEN_ARRANGE_COMMAND, pageType: CHAPTER_ARRANGE_PAGE},
    "nbook.plot.timeline": {icon: "i-lucide-calendar-days", order: 17, command: OPEN_TIMELINE_COMMAND, pageType: TIMELINE_PAGE},
    "nbook.plot.ledger": {icon: "i-lucide-bookmark", order: 20, command: OPEN_LEDGER_COMMAND, pageType: LEDGER_PAGE},
    "nbook.plot.secrets": {icon: "i-lucide-eye-off", order: 30, command: OPEN_SECRETS_COMMAND, pageType: SECRETS_PAGE},
    "nbook.plot.decisions": {icon: "i-lucide-circle-help", order: 40, command: OPEN_DECISIONS_COMMAND, pageType: DECISIONS_PAGE},
};
