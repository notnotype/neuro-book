/**
 * 设定图鉴与设定侧栏的“项—图标”统一映射（w00076 t15）：
 * - 已通过 `canon.entry-kinds` 显式登记图标的种类优先用登记图标；
 * - 未分类（空串）与常见作者自建中文种类回退到语义一致的 Lucide 线条图标；
 * - 其余未知自定义种类回退到 `ENTRY_PAGE_ICON`（`i-lucide-bookmark`）。
 * 所有图标名均以字面量列出，供 Tailwind v4 源码扫描自动生成规则。
 */

import {ENTRY_PAGE_ICON} from "./entry-page";

/** 设定树里没有对应种类的分组：成员种类混着，或种类没有自己的图标。 */
export const FOLDER_ICONS = {
    closed: "i-lucide-folder",
    open: "i-lucide-folder-open",
} as const;

/** 筛选条“全部”项的线条图标。 */
export const FILTER_ALL_ICON = "i-lucide-layout-grid";

/** 未分类（`kind === ""`）项的线条图标。 */
export const UNSORTED_KIND_ICON = "i-lucide-inbox";

/** 设定侧栏两种看法切换的线条图标。 */
export const ENTRIES_MODE_ICONS = {
    tree: "i-lucide-folder-tree",
    kind: "i-lucide-layers",
} as const;

/** 设定侧栏“出场”筛选三项的线条图标。 */
export const PRESENCE_FILTER_ICONS = {
    all: FILTER_ALL_ICON,
    appeared: "i-lucide-eye",
    unappeared: "i-lucide-eye-off",
} as const;

/**
 * 常见设定种类的线条图标兜底表（对齐内置登记与 `filter.html#a-1200` 定稿）：
 * 仅在未收到插件显式登记的 `iconClass` 时使用。
 */
export const KIND_FALLBACK_ICONS: Readonly<Record<string, string>> = {
    人物: "i-lucide-user-round",
    组织: "i-lucide-building-2",
    地点: "i-lucide-map-pin",
    物品: "i-lucide-package",
    物种: "i-lucide-paw-print",
    伏笔: "i-lucide-bookmark",
    剧情线: "i-lucide-git-branch",
    身份: "i-lucide-venetian-mask",
    秘密: "i-lucide-lock",
    概念: "i-lucide-lightbulb",
    知识点: "i-lucide-key-round",
    目标: "i-lucide-target",
    势力: "i-lucide-shield",
    门派: "i-lucide-shield",
    阵营: "i-lucide-shield",
    家族: "i-lucide-shield",
    器物: "i-lucide-gem",
    法宝: "i-lucide-gem",
    装备: "i-lucide-gem",
    武器: "i-lucide-gem",
    法则: "i-lucide-scale",
    规则: "i-lucide-scale",
    规矩: "i-lucide-scale",
    魔法: "i-lucide-scale",
    境界: "i-lucide-sparkles",
    体系: "i-lucide-sparkles",
    修为: "i-lucide-sparkles",
    技能: "i-lucide-sparkles",
    生灵: "i-lucide-feather",
    种族: "i-lucide-feather",
    魔物: "i-lucide-feather",
    异兽: "i-lucide-feather",
    事件: "i-lucide-flame",
    历史: "i-lucide-flame",
    战役: "i-lucide-flame",
    称谓: "i-lucide-tag",
    称号: "i-lucide-tag",
    职衔: "i-lucide-tag",
    民俗: "i-lucide-landmark",
    风俗: "i-lucide-landmark",
    节日: "i-lucide-landmark",
    典籍: "i-lucide-book-open",
    文献: "i-lucide-book-open",
    书籍: "i-lucide-book-open",
};

/** 种类自己的线条图标：优先插件显式登记的，其次空串（未分类）与常见中文种类表；都没有时为 null。 */
function ownKindIcon(kind: string, explicitIcon?: string): string | null {
    if (explicitIcon !== undefined && explicitIcon !== "") return explicitIcon;
    const trimmed = kind.trim();
    return trimmed === "" ? UNSORTED_KIND_ICON : (KIND_FALLBACK_ICONS[trimmed] ?? null);
}

/** 为指定设定种类解析线条图标；种类没有自己的图标时兜底 `ENTRY_PAGE_ICON`。 */
export function resolveKindIcon(kind: string, explicitIcon?: string): string {
    return ownKindIcon(kind, explicitIcon) ?? ENTRY_PAGE_ICON;
}

/**
 * 设定树里一个分组的图标：分组名就是一个种类时用那个种类的；作者起的别的名字看成员，都是同一种类时用它的；其余画文件夹。
 * `memberKind` 是成员共同的种类，混着时为 null；`registered` 是种类登记的图标。
 */
export function resolveFolderIcon(folder: string, memberKind: string | null, expanded: boolean, registered: Readonly<Record<string, string>>): string {
    const byName = folder.trim() === "" ? null : ownKindIcon(folder, registered[folder.trim()]);
    const byMembers = memberKind === null ? null : ownKindIcon(memberKind, registered[memberKind.trim()]);
    return byName ?? byMembers ?? (expanded ? FOLDER_ICONS.open : FOLDER_ICONS.closed);
}
