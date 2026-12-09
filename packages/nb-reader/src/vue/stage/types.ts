/** 阅读舞台对外上报的载荷与内部子组件共用的形状。 */

import type {ReaderParaSpacing} from "../../prefs";

export interface ReaderPageChangePayload {
    /** 当前页下标，从 0 起；对开时是左页的下标。 */
    readonly pageIndex: number;
    readonly totalPages: number;
    readonly isSpread: boolean;
    readonly firstBlockIndex: number;
    /** 当前页是否有单块超高、在页内滚动。 */
    readonly overflowScroll: boolean;
    /** 非末页里页尾剩余空白的最大值，宿主据此判断是否有大块留白。 */
    readonly maxRemainingHeightPx: number;
}

export interface ReaderProgressPayload {
    /** 章内进度，0 到 100。 */
    readonly percent: number;
    readonly firstBlockIndex: number;
}

/** 阅读位置：首个可见块。重排后靠它找回页或滚动位置，段落键优先于块序号。 */
export interface StageAnchor {
    readonly blockIndex: number;
    readonly paragraphKey: string | null;
}

/** 块列表渲染要用的那部分偏好与评论状态，滚动、单页、对开三处共用。 */
export interface StageBlockView {
    readonly fontSize: number;
    readonly paraSpacing: ReaderParaSpacing;
    /** 偏好里的“显示段评”；关闭时气泡轨道仍占宽，不推动正文。 */
    readonly showBubbles: boolean;
    readonly activeParagraphKey: string | null;
    /**
     * 各段落键的评论条数。`null` 表示宿主没有评论能力（例如作者以读者视角预览），不画气泡；
     * 空对象表示有评论能力但暂时都是 0 条，此时可评论的块画“发表段评”入口。
     */
    readonly commentCounts: Readonly<Record<string, number>> | null;
}
