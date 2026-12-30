/** 目录的三种显示方式，与头上“更多”里的动作（`ChaptersView.md` 的“头”）。 */

import type {ContextMenuItem} from "@notnotype/nb-ui/components";

import type {useCanonText} from "../../text";
import type {ChaptersDensity} from "./chapters-tree";

/** 属于别的插件与工作台的动作；宿主按装着什么给，没有的那一项不出现。 */
export interface ChaptersTools {
    /** 在全书中查找（搜索插件）；`shortcut` 是按平台写好的键位，没有时是空串。 */
    readonly find: {readonly shortcut: string; run(query: string): void} | null;
    /** 导出作品（导出插件）。 */
    readonly exportBook: (() => void) | null;
    /** 这块面板的浮动与最大化；不能用时（场景里）为 null。 */
    readonly panel: {readonly maximized: boolean; float(): void; toggleMaximized(panelId: string | null): void} | null;
}

export const DENSITIES: readonly {readonly id: ChaptersDensity; readonly key: "chapterOutline.densityBeats" | "chapterOutline.densityDigests" | "chapterOutline.densityLines"; readonly icon: string}[] = [
    {id: "beats", key: "chapterOutline.densityBeats", icon: "i-lucide-gallery-vertical-end"},
    {id: "digests", key: "chapterOutline.densityDigests", icon: "i-lucide-rows-2"},
    {id: "lines", key: "chapterOutline.densityLines", icon: "i-lucide-rows-3"},
];

type Text = ReturnType<typeof useCanonText>;
const separator: ContextMenuItem = {separator: true};

export const densityItems = (text: Text, now: ChaptersDensity, pick: (value: ChaptersDensity) => void): ContextMenuItem[] =>
    DENSITIES.map((item) => ({label: text(item.key), type: "radio", checked: item.id === now, action: () => pick(item.id)}));

/**
 * 低频的都在这里：显示方式、折叠全部卷、导出、浮动与最大化。`outline` 是目录读到了才有的一组；`collapseAll` 为 null 时没有可折的卷。
 * `folded` 是窄栏里从头上收进来的筛选、全书查找与新建，头上放得下时为 null。
 */
export function moreItems(text: Text, input: {readonly tools: ChaptersTools | null; readonly panelId: () => string | null; readonly folded: {readonly find: (() => void) | null; readonly create: readonly ContextMenuItem[]} | null; readonly outline: {readonly density: readonly ContextMenuItem[]; readonly collapseAll: (() => void) | null} | null}): ContextMenuItem[] {
    const {tools, outline, folded} = input;
    const find = tools?.find ?? null;
    const exportBook = tools?.exportBook ?? null;
    const panel = tools?.panel ?? null;
    const groups: ContextMenuItem[][] = [
        folded === null ? [] : [
            ...(folded.find === null ? [] : [{label: text("chapterOutline.find"), iconClass: "i-lucide-funnel", shortcut: "/", action: folded.find}]),
            ...(find === null ? [] : [{label: text("chapterOutline.findInBook"), iconClass: "i-lucide-search", ...(find.shortcut === "" ? {} : {shortcut: find.shortcut}), action: () => find.run("")}]),
            ...folded.create,
        ],
        outline === null ? [] : [...outline.density],
        outline === null ? [] : [{label: text("chapterOutline.collapseAll"), iconClass: "i-lucide-chevrons-down-up", ...(outline.collapseAll === null ? {disabled: true} : {action: outline.collapseAll})}],
        exportBook === null ? [] : [{label: text("chapterOutline.exportBook"), iconClass: "i-lucide-download", action: exportBook}],
        panel === null ? [] : [
            ...(panel.maximized ? [] : [{label: text("chapterOutline.floatPanel"), iconClass: "i-lucide-picture-in-picture-2", action: () => panel.float()}]),
            {label: text(panel.maximized ? "chapterOutline.restorePanel" : "chapterOutline.maximizePanel"), iconClass: panel.maximized ? "i-lucide-minimize-2" : "i-lucide-maximize-2", action: () => panel.toggleMaximized(input.panelId())},
        ],
    ];
    return groups.filter((group) => group.length > 0).flatMap((group, at) => (at === 0 ? group : [separator, ...group]));
}
