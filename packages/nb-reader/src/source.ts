/**
 * 阅读器的内容模型。块的形状与服务端 `RenderedBlock`（`nb-site-novels-contract`）按结构对齐，
 * 但本包不依赖合同包：宿主把接口返回的块原样传进来即可。
 */

export interface ReaderBlock {
    readonly blockIndex: number;
    /** 段评挂靠的稳定键；`null` 表示这一块不是段落（分隔线、标注等）。 */
    readonly paragraphKey: string | null;
    readonly commentable: boolean;
    readonly blockType: string;
    /** 服务端已净化的块 HTML。阅读器只渲染它，不再净化，也不假设它只含哪些标签。 */
    readonly renderedHtml: string;
}

/**
 * 阅读器的内容来源。现在只有服务端净化后的块序列；HTML、EPUB、MDX 等来源以后各加一个 `kind`，
 * 但阅读位置与评论锚点目前以块序号和段落键定位，加新来源之前要先泛化定位（见 ADR 0069 决策 2），不在这里预埋。
 */
export type ReaderSource = {
    readonly kind: "blocks";
    readonly blocks: readonly ReaderBlock[];
};
