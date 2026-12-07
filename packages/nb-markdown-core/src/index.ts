/**
 * `@notnotype/nb-markdown-core` 根入口：运行时仅依赖 `entities`，不加载 `marked`、Vue、TipTap 或平台 API。
 * 需要 `marked` 词法与标签扫描时请导入 `@notnotype/nb-markdown-core/marked`。
 */

export {
    ATTRIBUTES_SOURCE,
    CALLOUT_HEAD_PATTERN,
    CALLOUT_HEAD_SOURCE,
    escapeAttribute,
    FOOTNOTE_REF_SOURCE,
    HTML_EMBED_CLOSE_LINE,
    HTML_EMBED_CLOSE_SOURCE,
    HTML_EMBED_OPEN_LINE,
    LONE_TAG,
    MATH_INLINE_SOURCE,
    OPENS_HTML_BLOCK,
    parseAttributes,
    parseCalloutHead,
    READABLE_INLINE_HTML,
    VOID_HTML_TAGS,
} from "./dialect";
export type {CalloutHead} from "./dialect";

export {isPunctuation, isSpace, leftFlanking, rightFlanking} from "./flanking";
export {isColor, onlyColor} from "./color";

export {BUILTIN_DIALECT_DECLARATIONS} from "./builtin-dialects";
export type {BuiltinDialectName, DialectDeclarationLike, DialectTagWordRule} from "./builtin-dialects";

export {BUILTIN_DIALECT_TABLE, countWords, dialectTable} from "./word-count";
export type {DialectTable} from "./word-count";
