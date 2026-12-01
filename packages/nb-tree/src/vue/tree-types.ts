/** VirtualTree（同名 .md）对外的类型：落点反馈的形状与行插槽的参数。 */

/** 树里的落点反馈：浅底的行（连同它展开的子孙），那一行再深一档的头，插入线落在哪一行的下沿、缩进到哪一层。 */
export interface TreeDropFeedback {
    /** 写在反馈层上的 `data-tree-drop`，样式与测试按它区分（例如移入与放到某个位置）。 */
    readonly kind: string;
    readonly band?: string | null;
    /** 浅底的那一行本身再深一档（移入目录时）。 */
    readonly header?: boolean;
    readonly line?: {readonly row: string; readonly depth: number} | null;
}

/**
 * 行插槽要原样绑在行的根元素上的东西（`v-bind="slot.bind"`）：定位的类与 `top`、FLIP 的位移，`data-tree-row` 与几个标记。
 * 漏绑时没有报错，但行会叠在一起、拖动认不出行，所以每种行（包括宿主合成的分组行、状态行）都要绑。
 */
export interface TreeRowBind {
    readonly class: string;
    readonly style: Readonly<Record<string, string>>;
    readonly "data-tree-row": string;
    readonly "data-tree-drag-source": "" | undefined;
    readonly "data-motion-moved": "" | undefined;
    readonly "data-motion-glow": "" | undefined;
    readonly "data-expand-pending": "" | undefined;
}

/** 行插槽拿到的：树要它绑在根上的 `bind`（定位、过渡、拖动源与动画的标记、`data-tree-row`），与几样状态和三个回调。 */
export interface TreeRowSlot<Row> {
    readonly row: Row;
    readonly index: number;
    readonly domId: string;
    readonly selected: boolean;
    /** 焦点行，且树有焦点。 */
    readonly active: boolean;
    readonly height: number;
    readonly editing: boolean;
    /** 要加深的那一层缩进参考线（层号同 `depth`）；null 是不加深。 */
    readonly guideActive: number | null;
    readonly bind: TreeRowBind;
    press(event: MouseEvent, part: "twisty" | "row"): void;
    activate(): void;
    context(event: MouseEvent): void;
}
