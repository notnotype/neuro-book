/**
 * 别的插件按类型引用的合同，只放类型；运行时的贡献点 id 与声明校验在 `../shared/contracts.ts`：
 * - `markdown.syntaxes` 的实现与语法模块的形状（docs/specs/workspace/markdown-syntaxes.md）；
 * - `markdown.annotations` 的实现（docs/specs/workbench/prose-marks.md）。
 */

import type {MarkdownSyntax} from "@notnotype/nb-markdown/language/types";

import type {AnnotationCard, AnnotationTone} from "../shared/annotations";

export type {AnnotationCard, AnnotationCardItem} from "../shared/annotations";
export type {MarkdownSyntax} from "@notnotype/nb-markdown/language/types";

/** `markdown.syntaxes` 的实现：交付后由 `nbook.markdown` 调用一次 `load()`。 */
export interface MarkdownSyntaxImplementation {
    load(): Promise<MarkdownSyntax>;
}

/** 一段正文。`text` 与段落等长：不该认的字、图片与换行是 U+FFFC，认的时候当成隔断。 */
export interface AnnotationBlock {
    /** 只在这一次请求里有效。 */
    readonly key: string;
    readonly text: string;
}

export interface AnnotationRequest {
    /** 这个标签页上这一份文档的代号；换文档、分屏各不相同。 */
    readonly binding: string;
    /** 正在写的文件的资源地址。 */
    readonly address: string;
    /** 要重算的段。一次不一定是全章，先后不承诺是正文的先后。 */
    readonly blocks: ReadonlyArray<AnnotationBlock>;
}

/** 一处标记：`from`、`to` 是那一段 `text` 的 UTF-16 下标，半开区间。 */
export interface AnnotationHit {
    readonly block: string;
    readonly from: number;
    readonly to: number;
    readonly tone: AnnotationTone;
    /** 这一处指的是什么，由贡献方自己定；`describe` 时原样交回。没有就不给。 */
    readonly detail?: string;
    /** 行下的小字，`note` 这种画法必给。`text` 是一句短话；`short` 是同一行放不下时换上的几个字，不给就不换。 */
    readonly note?: {readonly text: string; readonly short?: string};
    /** 小字说的是哪几件事，由贡献方起名：小卡片里同名的一行（`rows[].topic`）不再写一遍。 */
    readonly topics?: ReadonlyArray<string>;
}

export type AnnotationResult<Value> = {readonly ok: true; readonly value: Value} | {readonly ok: false; readonly code: string};

/** 停在一处标记上时要说明的那一处。 */
export interface AnnotationTarget {
    readonly binding: string;
    readonly address: string;
    readonly text: string;
    readonly detail: string;
}

/** `open` 的结果里可以说明为什么一处也没有，随手开关照它写。 */
export interface AnnotationReady {
    /** `empty`：这部作品还没有可标的东西（例如没有建过条目）。 */
    readonly status: "ready" | "empty";
}

/**
 * `markdown.annotations` 的实现。各方法只收发纯数据，拿不到编辑器、DOM 与样式。
 *
 * 调度全归宿主：同一类在一个标签页上同时只有一次请求；作者在改、在用输入法选字时不调；太慢、抛错的按失败算，连着三次就停下，
 * 直到 `onDidInvalidate`、开关或换文档。迟到的结果由宿主丢掉，贡献方不用管。
 */
export interface AnnotationProvider {
    /** 第一次给这份文档标之前、以及每次失效之后调一次，取好要用的东西。`signal` 在这份文档不再标的时候触发。 */
    open?(input: {readonly binding: string; readonly address: string}, signal: AbortSignal): Promise<AnnotationResult<AnnotationReady>>;
    /** 结果整段替换：请求里的每一段没有命中就是清空。要快，等数据的事放在 `open`。 */
    scan(request: AnnotationRequest, signal: AbortSignal): Promise<AnnotationResult<ReadonlyArray<AnnotationHit>>>;
    /**
     * 鼠标在一处带 `detail` 的标记上停住时调一次，结果放进小卡片；不给就不出卡片。作者移开、开始打字、换文档时 `signal` 触发。太慢、
     * 抛错、不合格的都写“没读到”，作者能再试。
     */
    describe?(target: AnnotationTarget, signal: AbortSignal): Promise<AnnotationResult<AnnotationCard>>;
    /**
     * 在随手开关里点了设置里关着的这一类：把自己声明的那个开关打开（`turnOnAnnotation`），写成了返回 true。设置只许声明它的插件写，
     * 编辑器代劳不了；不给时编辑器打开设置窗口的“正文标记”。
     */
    enable?(): Promise<boolean>;
    /** 同 `enable`，关掉（`turnOffAnnotation`）；不给时编辑器只在这个标签页里把它藏起来。 */
    disable?(): Promise<boolean>;
    /** 依据变了（词表、设置）时叫一声，宿主重新 `open` 再重标；返回取消函数。 */
    onDidInvalidate?(listener: () => void): () => void;
}
