/**
 * 内置方言的结构声明（docs/specs/workspace/markdown-syntaxes.md 输出 1、9）：纯 TS 结构类型，零 TypeBox 依赖，
 * 以裸方言名（不含宿主插件前缀 `nbook.markdown.`）为键。
 *
 * 宿主（例如 `neuro-book` 的 `plugins/markdown/shared/dialects.ts`）在此基础上补插件 id 前缀并用 TypeBox 校验外来贡献；
 * `order` 与标签名与各语法模块保持一致（由 `neuro-book` 的 `web/word-count.test.ts` 逐项核对）。
 */

export interface DialectTagWordRule {
    readonly tag: string;
    readonly content: "count" | "skip";
}

export interface DialectDeclarationLike {
    /** 同一种词法单元有几种方言认领时，小的先试；相同按 id 的码元顺序。 */
    readonly order: number;
    readonly blockTags?: ReadonlyArray<string>;
    readonly inlineTags?: ReadonlyArray<string>;
    /** 标签里的字计不计；没列出的声明标签计入。属性一律不计。 */
    readonly tagWords?: ReadonlyArray<DialectTagWordRule>;
}

export type BuiltinDialectName =
    | "comment"
    | "callout"
    | "align"
    | "bilingual"
    | "html-embed"
    | "ruby"
    | "text-marks"
    | "sticker";

/** 八种内置方言的声明（按 `order` 升序）。 */
export const BUILTIN_DIALECT_DECLARATIONS: Readonly<Record<BuiltinDialectName, DialectDeclarationLike>> = {
    comment: {order: 10, blockTags: ["comment"], inlineTags: ["comment", "inline-comment"]},
    callout: {order: 20},
    align: {order: 30, blockTags: ["align"]},
    bilingual: {order: 40, blockTags: ["bilingual"]},
    "html-embed": {order: 50, blockTags: ["html"]},
    ruby: {order: 60, inlineTags: ["ruby"]},
    "text-marks": {order: 70, inlineTags: ["span", "mark", "sup", "sub"]},
    sticker: {order: 80},
};
