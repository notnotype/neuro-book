/**
 * `@notnotype/nb-markdown-core/marked`：不带编辑器的 Markdown 词法与方言标签扫描工具
 * （docs/specs/workspace/markdown-syntaxes.md）。运行时仅依赖 `marked`、`marked-cjk-friendly` 与 `entities`。
 *
 * 这里的类型直接用到 `marked` 的类型，随 `marked` 升级可能不兼容。
 */

export {ATOM_CAPACITY, atomAt, createLexing, isAtomIdentity, lexAtoms, PLACEHOLDER_SOURCE, placeholderAt} from "./lexing";
export type {Atom, AtomPlacement, AtomSpan, LexedAtoms, Lexing, MarkdownLexing} from "./lexing";

export {createRawMarked} from "./raw";
export {cellCount, coreLexing, isBreakOnlyHtml} from "./core";

export {blockStart, blockTagExtension, closeBlock, closeInline, lastMatch, lexingInline, nextMatch, openTagAt, openTagIndex, paragraphEnd, skipInline} from "./tags";
export type {BlockTagToken, OpenTag} from "./tags";

export {
    ALIGN_VALUES,
    alignLexing,
    bilingualLexing,
    COMMENT_TAG_NAMES,
    commentLexing,
    defaultMarkdownLexing,
    htmlEmbedLexing,
    rubyLexing,
    TEXT_MARK_TAGS,
    textMarksLexing,
} from "./dialects";
export type {AlignValue, CommentToken, RubyStyle, RubyToken, TextMarkTag, TextMarkToken} from "./dialects";
