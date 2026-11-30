
/**
 * 条目页的一个分页（docs/specs/canon/author-ui.md 输出 9）：横排的 `Tabs` 与竖排的 `EntryPageNav` 读同一份，切换排法只换外形。
 */
export interface EntryTab {
    readonly value: string;
    readonly label: string;
    /** lucide 图标的类名；模块没声明时宿主给缺省的 `i-lucide-layers`。 */
    readonly iconClass: string;
    /** 分页名后写的条数；没有或为 0 时不写。 */
    readonly count?: number;
    /** `own`：模块与文字（可加可去的那一段）；`view`：不对应模块的看法（附加分页与“情节”）。 */
    readonly segment: "own" | "view";
    /** 这一页是一个模块、可以去掉（右键菜单里有“去掉这个模块”）。 */
    readonly removable?: boolean;
    /** 这一页能换着看（用户视图、AI视图、原始视图，输出 54）：选中时分页上有箭头、再点开看法菜单（输出 9）。 */
    readonly looks?: boolean;
}

/** 模块没声明图标时用的。 */
export const GROUP_ICON = "i-lucide-layers";
/** 模块类型的图标：它的视图声明里写的，没写时是 `GROUP_ICON`。分页、加模块与新建条目的勾选列表共用。 */
/** 模块类型的分页图标：类型声明里写的 `icon`（canon.components），没写时通用的“模块”图标（输出 9）。 */
export const componentIcon = (declarationOf: (type: string) => {readonly icon?: string} | undefined, type: string): string => declarationOf(type)?.icon ?? GROUP_ICON;
export const TEXT_ICON = "i-lucide-file-text";
export const PLOT_ICON = "i-lucide-git-commit-horizontal";
export const EXTRA_ICON = "i-lucide-panel-top";
