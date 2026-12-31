/**
 * `nbook.markdown` 对其它插件公开的合同（docs/specs/workspace/markdown-syntaxes.md）：方言的两个贡献点、服务键与它的形状、字数。
 *
 * 服务只交组件。语言、编解码器与语法模块只在这些组件里用，组件第一次挂上时才加载，引用本合同的插件与首屏都不带它们。
 * 贡献方言实现的插件按类型引用 `nbook/plugins/markdown/web/contracts` 的 `MarkdownSyntaxImplementation`。
 */

import type {Component} from "vue";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export {BUILTIN_DIALECT_TABLE, countWords, dialectTable} from "@notnotype/nb-markdown-core";
export type {DialectTable} from "@notnotype/nb-markdown-core";

export {ANNOTATIONS_SECTION, defineAnnotationKind, MARKDOWN_ANNOTATIONS_POINT, turnOffAnnotation, turnOnAnnotation} from "./annotations";
export type {AnnotationKind, AnnotationTone} from "./annotations";
export {MARKDOWN_DIALECTS_POINT, MARKDOWN_SYNTAXES_POINT, validateDialectDeclaration, validateSyntaxContribution} from "./dialects";
export type {DialectDeclaration} from "./dialects";
export {annotationShown} from "./settings";
export {MARKDOWN_PROPERTIES_POINT} from "./properties";
export type {PropertyDeclaration, PropertyKind} from "./properties";
export {encodeFileTarget} from "./targets";

export interface MarkdownComponents {
    /** Markdown 富文本控件，按编辑器区的控件合同（`nbook/plugins/editor/shared/contracts.ts`）收属性、交句柄。 */
    readonly MarkdownControl: Component;
    /** Markdown 展示器（docs/specs/ui/markdown-display.md）。 */
    readonly MarkdownDisplay: Component;
    /** 行内小块（nb-markdown 的 `chip/InlineChip.md`），交出时带上 nbook 的目标分类与文件图标。 */
    readonly InlineChip: Component;
    /** Markdown 里的一张图片（nb-markdown 的 `display/MarkdownImage.md`）。 */
    readonly MarkdownImage: Component;
    /** 写给 Agent 的编辑组件（docs/specs/ui/prompt-editor.md）。 */
    readonly PromptEditor: Component;
    /** 已发送文字的静态显示，与 PromptEditor 同一套文字写法（docs/specs/ui/prompt-editor.md 输出 14）。 */
    readonly PromptTextView: Component;
}

export interface MarkdownService {
    readonly components: MarkdownComponents;
    /**
     * 在稿面上缘放一个浮层（docs/specs/workbench/editor.md 的“稿面上缘”），返回撤下它的函数。组件的属性是 `{address: string | null}`：
     * 正在编辑的文件，看不见的标签不挂它。它排在正文上面、不占高度，没有事的时候组件自己什么都不画。
     */
    registerPaperEdge(component: Component): () => void;
}

export const markdownKey: ServiceKey<MarkdownService> = defineServiceKey<MarkdownService>("nbook.markdown/markdown");
