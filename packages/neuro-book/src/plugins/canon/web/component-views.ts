/**
 * 模块的界面收到的读写入口（docs/specs/canon/author-ui.md 输入一节的 context，tags.md 的视图标签）与附加分页的 context：条目页按
 * 视图标签摆在哪里给可写或只读的那一份（`EntryPageHost`）。只有类型，交付与加载在 `contribution-views.ts`。
 */

import type {Component, ComputedRef, InjectionKey} from "vue";

import type {FieldDeclaration, FieldDraft, FieldState, Point, ReadPosition} from "@notnotype/nb-canon";
import type {Text} from "@notnotype/nb-ui/text";

import type {CanonOutputs} from "../shared/contracts";
import type {PagedState} from "../shared/reads";
import type {OriginsPage} from "./origin-pages";

/** 写入的结果：失败的原因由界面自己显示。 */
export type ViewWriteResult = {readonly ok: true} | {readonly ok: false; readonly reason: Text};

/** 同一条目上另一个模块的只读视图（`context.other` 的 `present`）：改它的字段、看它的来历到它自己的分页去（`showTab`）。 */
export interface ComponentPeer {
    readonly namespace: string;
    readonly fields: Readonly<Record<string, FieldState>>;
    readonly declarations: readonly FieldDeclaration[];
}

/** 同一条目上另一个模块此刻的情况（author-ui.md 输入一节的 `other`）。 */
export type OtherComponent =
    | {readonly status: "present"; readonly peer: ComponentPeer}
    /** 没加过。 */
    | {readonly status: "absent"}
    /** 去掉过，可以恢复。 */
    | {readonly status: "removed"}
    /** 加了，所选位置上还没启用；`from` 是“第 N 章”这样的写法。 */
    | {readonly status: "later"; readonly from: string}
    /** 类型没登记或不可用。 */
    | {readonly status: "unavailable"};

/** 就地改的编辑器（`context.FieldEditor`）的属性：`path` 是这个命名空间里的字段名。 */
export interface FieldEditorProps {
    readonly path: string;
    /**
     * 两种都是锚在 `anchor`（值或原文按钮）下方的浮层（输出 51）。`popover`（缺省）：短项用，单行输入，点外面放弃；`block`：
     * 成段的文字用，多行输入、与原文同宽，点外面不收起。
     */
    readonly layout?: "popover" | "block";
    /** 文字字段这一处的建议值（例如现在穿的：衣柜里各套的名字）；给了就用输入框加候选。 */
    readonly suggestions?: readonly string[];
    /** 浮层贴着的元素（值按钮）。写成 `object`：这个文件也在服务端的类型检查里，那里没有 DOM 的类型。 */
    readonly anchor?: object | null;
}

/** 都是响应式读取：条目页换位置、世界发布新修订以后，同一个 context 给出新的值。 */
export interface ComponentViewContext {
    readonly entry: string;
    readonly namespace: string;
    readonly position: ReadPosition;
    readonly mode: "actual" | "planned";
    /** 世界版本。界面自己另读别处的数据时，按它变了重读。 */
    readonly version: number;
    /** 这个命名空间在所选位置上的字段状态（含最近一次改动）。 */
    readonly fields: Readonly<Record<string, FieldState>>;
    /** 这个类型的字段声明，含条目上实例声明的。 */
    readonly declarations: readonly FieldDeclaration[];
    /** 引用字段指向的条目在所选位置上的名字（按条目 id；project.md 的 `entry`）：值只存 id，显示时换成名字。 */
    readonly refNames?: Readonly<Record<string, string>>;
    /** 这个分页在标签上的状态：界面组件随标签卸载，要跨“切走再回来”保留的放在这里。 */
    readonly state: Record<string, unknown>;
    /** 写入入口不可用时的原因；可以写时为 null。 */
    readonly blocked: Text | null;
    /** 把一条剧情变更写成它一拍的章（“第 N 章”，没讲过的写“「一句话」”），先后上的点写成“「一句话」之后”；还没读到时为空串。 */
    place(at: string | Point): string;
    /** 一个地址的来历的一页，从最近一步往前；`path` 是这个命名空间里的路径。失败时 reject。 */
    origins(path: string, cursor?: string): Promise<OriginsPage>;
    /**
     * 指向这个条目的条目（project.md 的 `referrers`，author-ui.md 输出 60）：`via` 是别的类型的字段地址（`<命名空间>.<字段>`），
     * `detail` 是副信息的地址。在调用它的组件的 setup 里调：读取挂在那个组件的作用域上，卸载时释放；位置、模式、世界版本变了重读，
     * 重读期间旧的结果留着。读取不受写入限制，只读的入口同样给；宿主没有世界时不给。
     */
    readonly referrers?: (via: string, detail?: string) => ReferrersRead;
    /**
     * 改这个地址（输出 16、51）：`inline` 为真、并且此刻挂着这条路径的 `FieldEditor` 时由它画，否则出页面顶上的确认条；`value`、
     * `intent` 预先填好（换装用）。
     */
    edit(path: string, options?: {readonly inline?: boolean; readonly value?: unknown; readonly intent?: "creative" | "story"}): void;
    /** 对这个地址记一笔；语义档只给 `text`。 */
    record(path: string, input: {readonly text: string; readonly delta?: number}): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: Text}>;
    /**
     * 列表（canon.revisions 输出 25 的 `listAdd`、`listRemove`、元素子字段的 `set`）：让条目页打开加一项、改一项的对话框，或去掉一项的
     * 确认。`path` 是这个命名空间里的列表字段名。条目页以外的宿主可以不给。
     */
    listAdd?(path: string): void;
    listEdit?(path: string, element: string): void;
    listRemove?(path: string, element: string): void;
    /** 打开一个条目、一条剧情变更的页面。 */
    open(ref: {readonly kind: "entry" | "change"; readonly id: string}): void;
    /**
     * 这一页的通用字段表（输出 12），专门界面嵌进自己的内容里：值、来历与“改”同通用字段表；`fields` 只列其中几个字段（字段名），
     * 不传列全部。它展开着哪个字段记在 `state.open`，专门界面自己的状态别用这个键。
     */
    readonly FieldTable: Component<{readonly fields?: readonly string[]}>;
    /*
     * 以下都可以不给：条目页给全，别的宿主（Lab、测试）缺哪一项，界面就退到没有它时的做法（输入一节）。
     */
    /** 同一条目上另一个模块；只认声明里 `uses` 列了的类型。在渲染或 computed 里读，不要存起来。 */
    other?(type: string): OtherComponent;
    /** 给这个条目加上（去掉过的是恢复）一个模块。 */
    addComponent?(type: string): Promise<ViewWriteResult>;
    /** 切到那个模块的分页；没有这个分页时什么也不做。 */
    showTab?(type: string): void;
    /**
     * 在这个条目的这个模块上新增字段、改显示名、去掉、恢复（条目页总给；类型不允许实例字段时写入被拒，原因在 `reason` 里）；`path`
     * 是字段名。新增给数组时几项在同一次
     * 修订里按先后加（数值的上限在前、本体的 `max` 指向它）。
     */
    fieldAdd?(field: FieldDraft | readonly FieldDraft[]): Promise<ViewWriteResult>;
    fieldRename?(path: string, label: string): Promise<ViewWriteResult>;
    fieldRemove?(path: string): Promise<ViewWriteResult>;
    fieldRestore?(path: string): Promise<ViewWriteResult>;
    /** 这个模块上去掉过的字段，给“恢复”用。 */
    readonly removedFields?: readonly {readonly id: string; readonly label: string}[];
    /** 这个类型的预设字段（canon.components 输出 24），“添加一项资料”里列。 */
    readonly presets?: readonly FieldDeclaration[];
    /** 就地改的编辑器与一个值的细节（来历、语义档的各句、记一句）；`path` 是字段名。 */
    readonly FieldEditor?: Component<FieldEditorProps>;
    readonly FieldDetail?: Component<{readonly path: string}>;
    /** 正在就地改、正在看细节的字段（字段名）；没有时为 null。 */
    readonly editing?: string | null;
    readonly detail?: string | null;
    showDetail?(path: string | null): void;
}

/**
 * 按命名空间取这个条目上某个模块的读写入口（条目页 provide）：canon 自己的通用字段表 `<Fields module="…" />` 按属性挑模块，不走视图标签
 * 按类型的绑定（tags.md 的视图标签）。在那个模块自己的分页里是可写的入口，别处是只读的；没有这个模块时为 null。不开放给第三方的界面。
 */
export const MODULE_CONTEXT_KEY: InjectionKey<(namespace: string) => ComponentViewContext | null> = Symbol("canon.module-context");

/**
 * 附加分页（`canon.entry-tabs`，输出 36）的组件收到的 `context`：同 `ComponentViewContext` 去掉命名空间、字段与写入入口。
 * 都是响应式读取：条目页换位置、世界发布新修订以后，同一个 context 给出新的值。
 */
export interface EntryTabContext {
    readonly entry: string;
    /** 所选位置；窗口选了线时带着线（输出 34）。 */
    readonly position: ReadPosition;
    readonly mode: "actual" | "planned";
    readonly version: number;
    /** 这个分页在标签上的状态（按贡献 id），寿命同输出 7。 */
    readonly state: Record<string, unknown>;
    place(at: string | Point): string;
    open(ref: {readonly kind: "entry" | "change"; readonly id: string}): void;
}

/** `ComponentViewContext.referrers` 的结果：一页页接起来的项，“显示更多”与读失败后的重试。 */
export interface ReferrersRead {
    readonly state: ComputedRef<PagedState<CanonOutputs["referrers"], CanonOutputs["referrers"]["items"][number]> | null>;
    /** 读下一页；读完（或失败）时完成。 */
    more(): Promise<void>;
    /** 读失败以后再读一次；读完时完成。 */
    retry(): Promise<void>;
}
