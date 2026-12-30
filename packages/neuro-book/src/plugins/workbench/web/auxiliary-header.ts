/**
 * 右栏第一层区域切换栏（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）排什么：纯计算，不读 DOM。
 * 仅在右栏有 ≥2 个容器时出现；严格只显示容器/工具名称，绝不混入具体 Bot 人名或头像（Bot 专属头部由下方第二层对话视图自持）。
 */

import type {RegionStripEntry} from "./components/WorkbenchRegionStrip.vue";

/** `chat`：对话容器；`plot`：本章剧情容器；其余都是 `tool`。 */
export type AuxiliaryRole = "chat" | "plot" | "tool";

export interface AuxiliaryHeaderEntry extends RegionStripEntry {
    readonly role: AuxiliaryRole;
    /** 窄栏里的短名；没有就照旧写 `label`。 */
    readonly shortLabel?: string;
    /** “更多”里的第二行：此刻的状况，第三方插件的视图写插件 id。 */
    readonly detail: string | null;
    /** 几件事等用户处理。 */
    readonly waiting: number;
    /** 第三方插件贡献的：在“更多”里单独一组。 */
    readonly external: boolean;
    readonly pinned: boolean;
}

/** 顶头窄于它就换短名、收起额外钉着的项。 */
export const AUXILIARY_HEADER_NARROW_PX = 336;
/** 再窄于它只画图标：名字进悬停提示与可访问名称。 */
export const AUXILIARY_HEADER_COMPACT_PX = 264;

const CONVERSATION_VIEW = "nbook.agent.conversation";
const CHAPTER_VIEW = "nbook.plot.chapter-cheat";

/** 按容器里的视图识别区域槽位角色：含对话视图的是 `chat`，含本章剧情的是 `plot`，其余是通用 `tool`。 */
export function auxiliaryRoleOf(views: readonly string[]): AuxiliaryRole {
    if (views.includes(CONVERSATION_VIEW)) return "chat";
    return views.includes(CHAPTER_VIEW) ? "plot" : "tool";
}

export interface AuxiliaryHeaderPlan {
    /** 露在第一层区域栏里的容器标签，按入口顺序。 */
    readonly tabs: ReadonlyArray<AuxiliaryHeaderEntry>;
    /** 收入“更多”下拉的容器列表（含已钉选到顶头的工具项，以便在菜单中取消钉选）；为空时不画“⋯”按钮。 */
    readonly menuEntries: ReadonlyArray<AuxiliaryHeaderEntry>;
    /** 只在“更多”里的当前容器：“⋯”这一格写它的名字、替它当拖动源。 */
    readonly current: AuxiliaryHeaderEntry | null;
    /** 藏在“更多”里、又有事等用户处理：“⋯”亮提醒点。当前容器就在眼前，不算。 */
    readonly waiting: boolean;
}

/**
 * 计算第一层区域栏露出的标签与收进“⋯”菜单的条目：
 * - 前两个基础席位（对话 + 第二个容器，或优先席位 `chat` / `plot`）直接露出，确保只有 2 个容器时无需点开“⋯”即可一步直切；
 * - 第 3 个及之后的 `tool` 容器按 `pinned` 与量出的 `pinnedRoom` 决定是否露在顶头，其余收进“⋯”菜单。
 */
export function planAuxiliaryHeader(entries: ReadonlyArray<AuxiliaryHeaderEntry>, pinnedRoom: number): AuxiliaryHeaderPlan {
    if (entries.length <= 2) {
        return {tabs: entries, menuEntries: [], current: null, waiting: false};
    }
    const primary = entries.filter((entry) => entry.role !== "tool");
    const baseLead = primary.length >= 2
        ? primary
        : [...primary, ...entries.filter((entry) => !primary.includes(entry)).slice(0, 2 - primary.length)];
    const baseSet = new Set(baseLead.map((entry) => entry.id));
    const pool = entries.filter((entry) => !baseSet.has(entry.id));
    const pinned = pool.filter((entry) => entry.pinned).slice(0, Math.max(0, pinnedRoom));
    const shown = new Set([...baseLead, ...pinned].map((entry) => entry.id));
    const hidden = entries.filter((entry) => !shown.has(entry.id));
    const current = hidden.find((entry) => entry.pressed) ?? null;
    return {
        tabs: entries.filter((entry) => shown.has(entry.id)),
        menuEntries: pool,
        current,
        waiting: hidden.some((entry) => entry !== current && entry.waiting > 0),
    };
}

/** “⋯”写着当前视图名字时最宽的样子，预留余量确保切到长名工具时已钉选标签不进出跳动。 */
const ROOMY_MORE_PX = 128;
/** “⋯”只画图标时的紧凑宽度。 */
const TIGHT_MORE_PX = 34;

/**
 * 额外钉着的容器从左往右放得下几个。`widths` 是各自的宽，`room` 是基础两席之后剩的宽，`gap` 是格与格之间的缝。
 * `tight`：放了钉着的之后剩得不多，“⋯”只画图标。两样都只看宽度，切换视图时不变。
 */
export function fitPinned(widths: readonly number[], room: number, gap: number): {readonly count: number; readonly tight: boolean} {
    let used = 0;
    let count = 0;
    for (const width of widths) {
        if (used + width + gap > room - TIGHT_MORE_PX) break;
        used += width + gap;
        count += 1;
    }
    return {count, tight: count > 0 && room - used < ROOMY_MORE_PX};
}
