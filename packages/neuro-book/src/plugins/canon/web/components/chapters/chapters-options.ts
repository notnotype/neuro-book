/** 宿主（`chapters-view.ts`、插件入口）与目录组件共用的两个类型。宿主在后端类型检查的范围里，那里没有 DOM 类型，所以这个文件不引用组件库。 */

/** 目录的三种密度：当前章展开拍点、每章都带摘要、一章一行。 */
export type ChaptersDensity = "beats" | "digests" | "lines";

/** 属于别的插件与工作台的动作；宿主按装着什么给，没有的那一项不出现。 */
export interface ChaptersTools {
    /** 在全书中查找（搜索插件）；`shortcut` 是按平台写好的键位，没有时是空串。 */
    readonly find: {readonly shortcut: string; run(query: string): void} | null;
    /** 导出作品（导出插件）。 */
    readonly exportBook: (() => void) | null;
    /** 这块面板的浮动与最大化；不能用时（场景里）为 null。 */
    readonly panel: {readonly maximized: boolean; float(): void; toggleMaximized(panelId: string | null): void} | null;
}
