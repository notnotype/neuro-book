/**
 * 窗口读取层交给界面的东西（docs/specs/canon/author-ui.md 输出 26、35）：canon 自己的界面与经 `canonReadsKey` 读的别的浏览器入口
 * 共用这些形状。实现在 `web/world.ts` 与 `web/reads-service.ts`；这里只放类型，共用目录不引前端的实现（Vue 只引类型）。
 */

import type {Component, ComputedRef, Ref} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon/schema";
import type {Text} from "@notnotype/nb-ui/text";

import type {CanonFailure, CanonInput, CanonMethod, CanonOutputs, CanonResult} from "./contracts";

export type WorldConnection = "connecting" | "online" | "ended" | "no-project";

export interface ReadState<T> {
    /** 最近一次读成功的结果；重读期间与重读失败后仍是它。 */
    readonly data: T | undefined;
    /** 最近一次读取的失败；读成功时清掉。 */
    readonly error: CanonFailure | null;
    /** 还没有读到过（第一次读取期间显示加载占位）。 */
    readonly loading: boolean;
    /**
     * 结果早于世界当前的版本：世界变了、重读还没读完（停放的视图回到前台、读取层里留着的结果也是这样）。还没读到过时为真。
     * 要按“现在的结果”做决定的调用方（待处理视图选第一条）等它变成假。
     */
    readonly stale: boolean;
}

/** 分页读取的状态：`data` 是最后读到的那一页（带游标），`items` 是到目前读过的各页接起来的项。 */
export interface PagedState<T, Item> extends ReadState<T> {
    readonly items: readonly Item[];
    /** 后面还有页。 */
    readonly more: boolean;
    /**
     * 外部列表：已读到的各页（按先后，`data` 是最后一页）。每页随带、只管这一页的东西（例如名字表）要合起来用，不能只看最后
     * 一页；世界的列表没有这一项。
     */
    readonly pages?: readonly T[];
}

/** 写入方法：输入都带请求 id（`publish` 的在 `request` 里，`editEntries` 的在 `input` 里）。 */
export type WriteMethod = "publish" | "editInPlace" | "recordDelta" | "recordNote" | "revert" | "editEntries";
/** 分页的读取方法：输入有 `cursor`、`limit`，结果有 `items` 与下一页的 `cursor`。 */
export type ListMethod = "tree" | "entries" | "origins" | "changes" | "tellings" | "presence" | "timeline" | "pending" | "decisions" | "records" | "suggestions" | "revisions" | "referrers";
export type ReadMethod = Exclude<CanonMethod, WriteMethod | ListMethod>;
type ListItem<M extends ListMethod> = CanonOutputs[M]["items"][number];

/**
 * 外部读取（输出 35）：调用方自己的一次远程读取。结果里有 `version`（世界版本）时，读取层拿它与自己已知的版本比，旧了就在下一轮
 * 再读一次。失败按 `CanonResult` 交回（失败码在 `failure.code`）；取数抛错由读取层换成 `external-failed`。
 */
export type ExternalFetch<I, T> = (input: I) => Promise<CanonResult<T>>;

/** 外部列表的一页：`cursor` 没有就是最后一页；同一份读取输入的各页 `inputDigest` 相同。 */
export interface ExternalPage<Item> {
    readonly items: readonly Item[];
    readonly cursor?: string;
    readonly version?: number;
    readonly inputDigest?: string;
}
export type ExternalPageFetch<I, P extends ExternalPage<unknown>> = (input: I, cursor: string | undefined, limit: number) => Promise<CanonResult<P>>;

/** 一条可选的线（输出 34）。 */
export interface LineOption {
    readonly id: string;
    /** 线的名字；主线为 null（界面写“主线”）。 */
    readonly name: string | null;
    /** 在线的树里的深度：主线 0。 */
    readonly depth: number;
}

/** 页头组件的属性（输出 35）：受控，位置的值与“按计划”存在页面自己的标签状态里；发 `update:position`、`update:planned`。 */
export interface PageHeadProps {
    readonly title: string;
    /** 位置选择的值；空串是缺省位置（最新一章末尾）。 */
    readonly position?: string;
    readonly planned?: boolean;
    /** 内容列封顶 1100 像素（表格页）；否则 760。 */
    readonly wide?: boolean;
    /** 不封顶，随页面铺满（横向的画布页，页头要与下面的画布对齐）；优先于 `wide`。 */
    readonly fluid?: boolean;
    /** 只要“在看”与世界状态，不画页头的框、标题与工具条：页面自己另有一条岛头时用。 */
    readonly bare?: boolean;
}

/**
 * 没存的历法草稿放在哪里：标签页切走时组件就没了，草稿要比它活得久。由用编辑器的一方建一份响应式对象（`shallowReactive`）、每次打开都
 * 交同一份；`draft` 只有编辑器写，内容只有它认得，别人看它是不是 null 就知道有没有没存的。
 */
export interface CalendarDraftSlot {
    draft: object | null;
    /** 要离开了：编辑器看到后改问“接着改还是丢掉”，并把它写回 false。 */
    asking: boolean;
}

/** 历法编辑的属性与事件：发 `close`、`saved`（带“改回上一份”，没存成时交回原因）、`update:dirty`。 */
export interface CalendarEditorProps {
    /** 不能改的原因；缺省能改。 */
    readonly blocked?: string | null;
    /** 返回键上的字；不给就不画返回键。 */
    readonly back?: string | null;
    /** 最上面一行左边让出多少像素，给浮在上面的页签；缺省不让。 */
    readonly lead?: number;
    /** 没存的草稿放在这里，卸载以后再打开还在；不给时草稿随组件丢掉。 */
    readonly keep?: CalendarDraftSlot | null;
    readonly onClose?: () => void;
    readonly onSaved?: (undo: () => Promise<string | null>) => void;
    readonly "onUpdate:dirty"?: (dirty: boolean) => void;
}

/** 主线的 id（nb-canon `lines/table.ts` 的 `MAIN_LINE`；浏览器代码不引 nb-canon 的主入口，这里写字面量）。 */
export const MAIN_LINE = "main";

/**
 * 组合函数只在组件的 `setup` 或别的效果作用域里调：输入（一个返回输入的函数）变了换一个读取，旧的在新的读到（或读失败）之前
 * 接着显示；输入为 null 时不读；作用域结束时释放。窗口没有绑定项目时 `connection` 是 `no-project`，组合函数都给 null。
 */
export interface CanonReads {
    readonly connection: Readonly<Ref<WorldConnection>>;
    /** 重试：订阅被提供方结束以后重新订阅、按当前版本重读（输出 27）；连接在线时把读失败了的读取（世界的与外部的）再读一次。 */
    retry(): Promise<void>;
    /** 经窗口读取层协调的写入（含 `unknown-outcome` 查结局与返回前本窗口重读）；未绑定项目时返回 `no-project`。 */
    write<M extends WriteMethod>(method: M, input: CanonInput<M>): Promise<CanonResult<CanonOutputs[M]>>;
    /** 当前已知的世界版本号；未读到或未绑定项目时为 null。 */
    readonly version: ComputedRef<number | null>;
    /** 当前窗口不能写入的原因（断开、只读、独占等）；可写时为 null。 */
    readonly writeBlocked: ComputedRef<Text | null>;
    useRead<M extends ReadMethod>(method: M, input: () => CanonInput<M> | null): ComputedRef<ReadState<CanonOutputs[M]> | null>;
    useList<M extends ListMethod>(method: M, input: () => Omit<CanonInput<M>, "cursor" | "limit"> | null, pageSize?: number): {readonly state: ComputedRef<PagedState<CanonOutputs[M], ListItem<M>> | null>; more(): void};
    /** `method` 与输入一起决定合并的键（读取层另加调用方插件的 id）：同一个方法、同一份输入，取数必须给出同样的东西。 */
    useExternal<I, T>(method: string, input: () => I | null, fetch: ExternalFetch<I, T>): ComputedRef<ReadState<T> | null>;
    /** 外部的分页读取：一页至多 200 条；世界变了以后按已读的条数从头翻回来，各页齐了才换上。 */
    useExternalList<I, P extends ExternalPage<unknown>>(method: string, input: () => I | null, fetch: ExternalPageFetch<I, P>, pageSize?: number): {readonly state: ComputedRef<PagedState<P, P["items"][number]> | null>; more(): void};
    /** 窗口在看的线（输出 34）：线的 id，空串是跟着章。读取位置在它非空时带上它。 */
    readonly line: Readonly<Ref<string>>;
    setLine(line: string): void;
    /** 可选的线：主线在最前，其余按线的树先序。 */
    readonly lineOptions: ComputedRef<readonly LineOption[]>;
    /**
     * 位置选择的值换成读取位置：空串或那一章已不在章表里时是缺省位置；窗口选了线时带上它。`line` 是这个位置实际读的线。
     * 章表还没读到时为 null。
     */
    usePosition(value: () => string): ComputedRef<{readonly position: ReadPosition; readonly line: string} | null>;
    /** 页头组件（标题、线、位置、“按计划”、世界状态槽），已绑好读取层与窗口的线。 */
    readonly PageHead: Component<PageHeadProps>;
    /** 历法、第 1 天与模糊词表的编辑，已绑好这本书的设置；没有绑定项目或没有设置服务时没有它。 */
    readonly CalendarEditor?: Component<CalendarEditorProps>;
}
