/**
 * Markdown 富文本编辑器的扩展组（docs/specs/workbench/editor.md 输出 19）：Markdown 语言的全部语法扩展（编解码器按这份 schema
 * 读写），加编辑器界面层：作品内链接的引用小块装饰、图片与表情的节点视图、占位、行内代码快捷输入、焦点在卡片里时仍画出的选区、正文段落的首行缩进记号、文内查找的命中、还没收下的 AI 改稿、正在看的那条批注的标出与批注末尾的小符号。旧应用的 Agent 触发菜单、斜杠命令
 * 与行内 AI 引用不迁：它们依赖新应用还没有的服务。
 *
 * 开关主要管这里在语言之外加的界面层扩展。语言里认哪些语法（节点、读写法、语法自带的输入规则）由 `createMarkdownLanguage` 的语法列表定；
 * 例外是 `imageInput`：图片节点要留在语言里供读写，不给图片入口的宿主只在这里去掉它的输入规则。
 */

import type {AnyExtension} from "@tiptap/core";
import {Placeholder} from "@tiptap/extension-placeholder";

import type {MarkdownLanguage} from "../language/language";
import {MarkdownCommentMarkers, MarkdownShownComment} from "./comments";
import {MarkdownFind} from "./find";
import {MarkdownHeldSelection} from "./held-selection";
import {MarkdownImageViews} from "./image-views";
import {MarkdownImagePaste} from "./image-paste";
import {MarkdownProseIndent} from "./prose-indent";
import {MarkdownChapterDraft} from "./chapter-draft";
import {MarkdownInlineDraft} from "./inline-draft";
import {MarkdownInlineCodeShortcut} from "./inline-code-shortcut";
import {MarkdownLinkOpener} from "./link-open";
import {isAllowedHref, MarkdownLinkPolicy} from "./link-policy";
import {MarkdownReferenceLinks} from "./reference-links";
import {MarkdownBlockKeymap} from "./block-actions";
import {MarkdownSlashTrigger} from "./slash-trigger";
import {MarkdownStickerTrigger} from "./sticker-trigger";
import {MarkdownStickerViews} from "./sticker-views";
import type {MarkdownViewHost} from "./view-host";
import {MarkdownFrontmatter} from "./frontmatter";
import {MarkdownParagraphFocus} from "./paragraph-focus";

export interface MarkdownEditorExtensionOptions {
    readonly language: MarkdownLanguage;
    /** 空文档首行的占位文字；传函数时随外部状态（切语言、换文档类型）动态求值。 */
    readonly placeholder: string | (() => string);
    readonly host: MarkdownViewHost;
    /** 批注末尾小符号的可访问名称（输出 38），宿主按显示语言给；null 是不画符号（没有批注层接点击的宿主）。 */
    readonly commentMarkerLabel: string | null;
    /** 粘贴图片并经 `host.images` 存进作品（缺省开）。关掉只是不装这个插件：粘贴的 HTML 里的 `<img>` 仍按语言的图片节点读入。 */
    readonly imagePaste?: boolean;
    /** 表情的 `:` 补全与节点视图（缺省开）。关掉后语言里若仍有表情语法，节点照样读写，只是显示原文。 */
    readonly stickers?: boolean;
    /**
     * 打 `---` 新建 frontmatter 的输入规则与编辑动作 `properties`（缺省开）。语言用 `{frontmatter: false}` 的宿主要连这里一起关，
     * 否则第一块里打的 `---` 仍会变成文档属性、随正文写出。
     */
    readonly frontmatter?: boolean;
    /** 打 `![替代](地址)` 变成图片节点的输入规则（缺省开）。关掉后打出来的是纯文字；已有的图片照样读入与写回。 */
    readonly imageInput?: boolean;
    /**
     * 链接的协议白名单（不带冒号，如 `["http", "https", "mailto"]`）；不给时用缺省规则（见 `link-policy.ts`）。给了它，链接只能是
     * 名单里协议的绝对地址；宿主搬运已有内容的事务要带 `MARKDOWN_HOST_TRANSACTION`。
     */
    readonly linkProtocols?: ReadonlyArray<string>;
}

export function createMarkdownEditorExtensions(options: MarkdownEditorExtensionOptions): AnyExtension[] {
    const {host, imagePaste = true, imageInput = true, stickers = true, frontmatter = true, linkProtocols} = options;
    // `configure` 与 `extend` 出的是副本：语言（连同核心语法的扩展）全应用共用，不能改它本身。
    const syntax = options.language.extensions.map((extension) => {
        if (extension.name === "link" && linkProtocols !== undefined) return extension.configure({isAllowedUri: (url: string) => isAllowedHref(url, linkProtocols)});
        if (extension.name === "image" && !imageInput) return extension.extend({addInputRules: () => []});
        return extension;
    });
    const resolvePlaceholder = options.placeholder;
    return [
        ...syntax,
        MarkdownSlashTrigger,
        ...(stickers ? [MarkdownStickerTrigger] : []),
        MarkdownBlockKeymap,
        MarkdownReferenceLinks.configure({host}),
        MarkdownImageViews.configure({host}),
        ...(stickers ? [MarkdownStickerViews.configure({host})] : []),
        MarkdownLinkOpener.configure({host}),
        ...(imagePaste ? [MarkdownImagePaste.configure({host})] : []),
        Placeholder.configure({placeholder: typeof resolvePlaceholder === "function" ? () => resolvePlaceholder() : resolvePlaceholder, emptyEditorClass: "is-editor-empty"}),
        MarkdownInlineCodeShortcut,
        MarkdownHeldSelection,
        MarkdownFind,
        MarkdownParagraphFocus,
        MarkdownInlineDraft,
        MarkdownChapterDraft,
        MarkdownProseIndent,
        MarkdownShownComment,
        ...(frontmatter ? [MarkdownFrontmatter] : []),
        ...(linkProtocols === undefined ? [] : [MarkdownLinkPolicy.configure({protocols: linkProtocols})]),
        ...(options.commentMarkerLabel === null ? [] : [MarkdownCommentMarkers.configure({label: options.commentMarkerLabel})]),
    ];
}
