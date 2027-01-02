/**
 * 书籍信息窗口的分区贡献点 `projects.book-pages`（docs/specs/workbench/bookshelf.md 的“书籍信息窗口”）：作品插件画外框、“书籍信息”与
 * “作品文件”两页，别的插件把自己管的那一页交进来（故事时间、单独设置、导出作品）。依赖方向是“贡献方 → 作品插件”。
 * 声明是纯数据，两端共用；实现只引用 Vue 的类型。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";
import type {Component, Ref, RendererElement} from "vue";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import {TextSchema} from "nbook/shared/text";

export const PROJECTS_BOOK_PAGES_POINT = "projects.book-pages";

export const BookPageDeclarationSchema = Type.Object({
    title: TextSchema,
    /** 目录里的图标类名。 */
    icon: Type.String({pattern: "^i-[a-z0-9-]+$", maxLength: 80}),
    /** `book` 排在“书籍信息”之后；`actions` 排在“作品操作”小标题下面。 */
    group: Type.Union([Type.Literal("book"), Type.Literal("actions")]),
    order: Type.Integer({minimum: -1_000_000, maximum: 1_000_000}),
    /** 在“书籍信息”的“设定与文件”里也列一行，右边写 `summary().line`。 */
    listed: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export type BookPageDeclaration = Static<typeof BookPageDeclarationSchema>;

function validate(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${PROJECTS_BOOK_PAGES_POINT} 只接受浏览器入口的贡献`;
    if (Value.Check(BookPageDeclarationSchema, descriptor.declaration)) return null;
    const first = [...Value.Errors(BookPageDeclarationSchema, descriptor.declaration)][0];
    return `书籍信息的分区 ${descriptor.id} 的声明不合格：${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}：${first.message}`}`;
}

export const bookPagesPoint: ContributionPointDefinition = {id: PROJECTS_BOOK_PAGES_POINT, implementation: "required", idPrefix: "plugin", validate};

/** 一处还没保存的改动。窗口要离开它时先问；`save` 不给时只能放弃或继续编辑。 */
export interface BookPageDraft {
    /** 改的是什么，写进“「…」改了还没保存”。 */
    readonly label: string;
    /** 保存；返回 false 时留在原处，原因由页面自己写。 */
    readonly save?: () => Promise<boolean>;
    /** 本来就是改完即存的一格（离开输入框时存）：离开时直接 `save`，存不上才问，那时只能放弃或继续编辑。 */
    readonly auto?: boolean;
    /** 页面把改动丢掉，回到存着的样子。 */
    readonly discard: () => void;
}

/**
 * 交给分区组件的宿主（唯一的属性 `host`）。组件只在自己那一页开着时挂载。自己滚动的内容用绝对定位铺满正文区，根元素带
 * `data-book-page-fill`：窗口这时不滚动，也不给滚动条留地方。页面里自己的“保存、取消”那一排带 `data-book-page-actions`：窗口在底下问
 * “要不要保存”时它退到后面、点不动，免得两处保存摆在一起。
 */
export interface BookPageHost {
    readonly projectId: string;
    /** 书名；改名后跟着变。 */
    readonly title: Readonly<Ref<string>>;
    /** 简介；没有为空串。 */
    readonly description: Readonly<Ref<string>>;
    /** 此刻进到的二级页；在这一页的第一级时为 null。 */
    readonly sub: Readonly<Ref<string | null>>;
    /** 进到二级页：窗口把标题换成“‹ 分区 / `title`”，返回由窗口处理；有没保存的改动时先问。 */
    openSub(id: string, title: string): void;
    /** 从二级页回到第一级；有没保存的改动时先问。 */
    closeSub(): void;
    /** 登记（或用 null 撤销）没保存的改动。 */
    draft(value: BookPageDraft | null): void;
    /** 留在这一页换到另一处去改：有没保存的改动时先问，再做 `run`。 */
    settle(run: () => void): void;
    /** 刚存好：标题右边闪一下“已保存”。 */
    saved(): void;
    /** 关掉窗口再做 `run`；有没保存的改动时先问。要打开别的窗口的动作走它，不在这扇窗上再叠一层。 */
    leave(run: () => void): void;
    /** 固定在底部的操作栏：页面用 `<Teleport :to>` 画进去，空着时不显示。窗口还没挂好时为 null。 */
    readonly foot: Readonly<Ref<RendererElement | null>>;
}

/** 交给 `preview` 组件的宿主（唯一的属性 `host`）。 */
export interface BookPagePreviewHost {
    readonly title: Readonly<Ref<string>>;
    readonly description: Readonly<Ref<string>>;
    /** 转到这个分区；有没保存的改动时先问。 */
    open(): void;
}

export interface BookPageSummary {
    /** 目录里这一项右边的小字；空串不画。 */
    readonly badge: string;
    /** “设定与文件”里这一行右边的一句话。 */
    readonly line: string;
    /** 有值得留意的内容（例如另设了几项）：用强调色。 */
    readonly accent?: boolean;
}

export interface BookPageImplementation {
    /** 第一次显示这一页时才调用；组件收 `{host: BookPageHost}`。 */
    load(): Promise<Component>;
    /** 在“书籍信息”页上先给看一眼：排在封面下面、“设定与文件”上面，组件自己画整组（标题连卡片）。没有就不画。 */
    preview?(): Promise<Component>;
    /** 响应式读取；页面没打开过也要给得出来。没有可说的时返回 null。 */
    summary?(): BookPageSummary | null;
}
