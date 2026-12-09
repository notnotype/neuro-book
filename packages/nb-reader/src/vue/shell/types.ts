/** 装配外壳对外的形状：宿主经 props、emit、插槽与外壳交换的位置、评论范围与抽屉种类。 */

/** 当前打开的面板：目录、进度、设置、评论（按段评与章评分）；`closed` 是都没开。 */
export type ReaderDrawerKind = "closed" | "toc" | "progress" | "settings" | "paragraph" | "chapter";

/** 评论面板的范围：某一段的评论，或整章的评论。 */
export type ReaderCommentsKind = "paragraph" | "chapter";

/** `comments` 插槽的作用域，也是 `open-comments` 的载荷。`paragraphKey` 只在 `kind` 为 `paragraph` 时非空。 */
export interface ReaderCommentsScope {
    readonly kind: ReaderCommentsKind;
    readonly paragraphKey: string | null;
}

/**
 * 章内的阅读位置。块序号与段落键是可靠的定位：页码与滚动比例随字号、列宽变化，只在同一次阅读里有意义。
 * 恢复时宿主传回 `startAnchor`，外壳优先按段落键找块（改稿后块序号可能变），找不到再用块序号。
 */
export interface ReaderAnchorPosition {
    readonly paragraphKey: string | null;
    readonly blockIndex: number;
    /** 分页模式下当前页的下标，从 0 起；滚动模式没有。 */
    readonly pageIndex?: number;
    /** 滚动偏移（px）。舞台目前不上报它，外壳不填；保留给以后按像素恢复的来源。 */
    readonly scrollTop?: number;
}

/** `anchor-change` 的载荷：位置加它属于哪一章，宿主换章后晚到的旧锚点不会记到新章上。 */
export interface ReaderAnchor extends ReaderAnchorPosition {
    readonly chapterId: string;
}

/** `navigate-chapter` 的载荷：翻到上一章或下一章，`chapterId` 是目标章。 */
export interface ReaderChapterNavigation {
    readonly direction: "prev" | "next";
    readonly chapterId: string;
}
