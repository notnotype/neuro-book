/**
 * 右栏顶头（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）排什么：纯计算，不读 DOM。
 * 每个容器在顶头里有一种角色，外壳按入口顺序给条目，这里分出哪些露在顶头、哪些只在“更多”里。
 */

import type {RegionStripEntry} from "./components/WorkbenchRegionStrip.vue";

/** `bot`：正在和谁说话；`plot`：本章剧情；其余都是 `tool`，露不露由用户钉。 */
export type AuxiliaryRole = "bot" | "plot" | "tool";

export interface AuxiliaryHeaderEntry extends RegionStripEntry {
    readonly role: AuxiliaryRole;
    /** 窄栏里的短名；没有就照旧写 `label`。 */
    readonly shortLabel?: string;
    /** 头像地址，代替图标。 */
    readonly avatar: string | null;
    /** “更多”里的第二行：此刻的状况，第三方插件的视图写插件 id。 */
    readonly detail: string | null;
    /** 几件事等用户处理。 */
    readonly waiting: number;
    /** 第三方插件贡献的：在“更多”里单独一组。 */
    readonly external: boolean;
    readonly pinned: boolean;
}

/** 顶头窄于它就换短名、收起钉着的（开发者定稿 `right-final`）。 */
export const AUXILIARY_HEADER_NARROW_PX = 336;
/** 再窄于它只画图标：名字最长的三格加右端两枚按钮在这里正好放不下。 */
export const AUXILIARY_HEADER_COMPACT_PX = 288;

const CONVERSATION_VIEW = "nbook.agent.conversation";
const CHAPTER_VIEW = "nbook.plot.chapter-cheat";

/** 用户把别的视图并进了这个容器，它照旧是原来的角色。 */
export function auxiliaryRoleOf(views: readonly string[]): AuxiliaryRole {
    if (views.includes(CONVERSATION_VIEW)) return "bot";
    return views.includes(CHAPTER_VIEW) ? "plot" : "tool";
}

export interface AuxiliaryHeaderPlan {
    /** 露在顶头的，按入口顺序。 */
    readonly tabs: ReadonlyArray<AuxiliaryHeaderEntry>;
    /** 只在“更多”里的当前视图：“更多”这一格写它的名字、替它当拖动源。 */
    readonly current: AuxiliaryHeaderEntry | null;
    /** 藏在“更多”里、又有事等用户处理：“更多”亮提醒点。当前视图就在眼前，不算。 */
    readonly waiting: boolean;
}

/** `pinnedRoom`：钉着的最多露几个（量出来的宽度决定），窄栏是 0。 */
export function planAuxiliaryHeader(entries: ReadonlyArray<AuxiliaryHeaderEntry>, pinnedRoom: number): AuxiliaryHeaderPlan {
    const lead = entries.filter((entry) => entry.role !== "tool");
    const pinned = entries.filter((entry) => entry.role === "tool" && entry.pinned).slice(0, Math.max(0, pinnedRoom));
    const shown = new Set([...lead, ...pinned].map((entry) => entry.id));
    const hidden = entries.filter((entry) => !shown.has(entry.id));
    const current = hidden.find((entry) => entry.pressed) ?? null;
    return {
        tabs: entries.filter((entry) => shown.has(entry.id)),
        current,
        waiting: hidden.some((entry) => entry !== current && entry.waiting > 0),
    };
}

/** “更多”写着当前视图名字时最宽的样子，加右端的动作与“回到对话”。定值：切换视图时它们有长有短，钉着的不能跟着出来又收走。 */
const ROOMY_REST_PX = 126 + 64;
/** “更多”只剩图标，加右端两枚按钮与缝。 */
const TIGHT_REST_PX = 28 + 56 + 4;

/**
 * 钉着的从左往右放得下几个。`widths` 是各自的宽，`room` 是对话与本章剧情之后剩的宽，`gap` 是格与格之间的缝。
 * `tight`：放了钉着的之后剩得不多，“更多”只画图标、不另给“回到对话”。两样都只看宽度，切换视图时不变。
 */
export function fitPinned(widths: readonly number[], room: number, gap: number): {readonly count: number; readonly tight: boolean} {
    let used = 0;
    let count = 0;
    for (const width of widths) {
        if (used + width + gap > room - TIGHT_REST_PX) break;
        used += width + gap;
        count += 1;
    }
    return {count, tight: count > 0 && room - used < ROOMY_REST_PX};
}
