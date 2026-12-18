/** 条目属性对话框（同名 `EntryPropertiesDialog.md`）填的东西：受控，宿主给初值、收 `confirm`。 */

/** 左栏：条目在设定里的位置与身份（保存时只发改了的几项，`place`）。 */
export interface PlaceDraft {
    /** 上级条目；null 是没有上级（界面写“无”）。 */
    parent: string | null;
    /** 上级的名字（选择器里显示）。 */
    parentName: string;
    folder: string;
    kind: string;
    /** `keep` 不动同层的顺序，`first` 放在这一层最前。换了上级时排在新的一层最后（内核）。 */
    order: "keep" | "first";
    /**
     * 出场：null 是一开始就在，章 id 是那一章的开头，`APPEARS_KEEP` 是原来存着的点不动（它不是某一章的开头，例如是 Agent 写的
     * “某一拍之后”）；保存时章按开头现在的换算取点（`chapterStartPoint`），`APPEARS_KEEP` 不写。
     */
    appears: string | null;
    /** 是谁的马甲（本体）；null 是不是马甲。 */
    sameAs: string | null;
    sameAsName: string;
}

/** `PlaceDraft.appears` 的一个保留值：保持原来存着的出场点。不是章 id（章 id 不会以冒号开头）。 */
export const APPEARS_KEEP = ":keep";

export interface PropertiesDraft {
    readonly place: PlaceDraft;
    /** 要加上（含加回去掉过的）的类型 id，次序同勾的先后。 */
    readonly adding: readonly string[];
    /** 条目上已有、要去掉的类型 id。 */
    readonly removing: readonly string[];
}

/** 打开时焦点落在哪：页头的种类、出场，或分页上的“＋”（窄时也先看“模块”那一页）。 */
export type PropertiesFocus = "kind" | "appears" | "modules";

/** 左栏除种类、出场以外改了没有：分组、上级、马甲、顺序。种类、分组按去掉首尾空白比（内核存的是 trim 过的）。 */
export function placeMoved(from: PlaceDraft, to: PlaceDraft): boolean {
    return from.folder.trim() !== to.folder.trim() || from.parent !== to.parent || from.sameAs !== to.sameAs || to.order !== "keep";
}

/** 这次保存会不会写东西。 */
export function propertiesChanged(from: PlaceDraft, draft: PropertiesDraft): boolean {
    return draft.place.kind.trim() !== from.kind.trim() || draft.place.appears !== from.appears || placeMoved(from, draft.place) || draft.adding.length > 0 || draft.removing.length > 0;
}
