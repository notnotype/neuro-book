/**
 * 一章的草稿、作用与目标字数（docs/specs/plot/author-ui.md 输出 36）与读写它的远程服务 `nbook.plot/chapter-draft`。
 *
 * 不和写作指示放在一张表里：写作指示进诊断与简报，改一个字就让依赖它的结论重算；草稿停笔就存，谁都不依赖它。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static} from "typebox";

/** 作用：铺垫、过渡、推进、爽点、高潮、收尾。 */
export const CHAPTER_ROLES = ["setup", "transition", "advance", "payoff", "climax", "wrapUp"] as const;
export type ChapterRole = (typeof CHAPTER_ROLES)[number];

export const DRAFT_TEXT_MAX = 50_000;
export const TARGET_WORDS_MAX = 100_000;

const fields = {
    text: Type.String({maxLength: DRAFT_TEXT_MAX}),
    roles: Type.Array(Type.Union([Type.Literal("setup"), Type.Literal("transition"), Type.Literal("advance"), Type.Literal("payoff"), Type.Literal("climax"), Type.Literal("wrapUp")]), {maxItems: CHAPTER_ROLES.length, uniqueItems: true}),
    target: Type.Union([Type.Integer({minimum: 1, maximum: TARGET_WORDS_MAX}), Type.Null()]),
    /** 每条是从草稿的哪几个字来的：`quote` 是原话，`at` 是它当时在草稿里从第几个字起。草稿改了以后靠 `quote` 找。 */
    sources: Type.Array(Type.Object({beat: Type.String({minLength: 1}), quote: Type.String({minLength: 1, maxLength: 2_000}), at: Type.Integer({minimum: 0})}, {additionalProperties: false}), {maxItems: 500}),
    /** 拆过、没拆出东西的几段（作者写给自己的话之类），只留字的写法：再拆时不送（docs/specs/plot/split.md 输出 4）。 */
    passed: Type.Optional(Type.Array(Type.String({maxLength: 2_000}), {maxItems: 2_000})),
};

export const ChapterDraftSchema = Type.Object(fields, {additionalProperties: false});
export type ChapterDraft = Static<typeof ChapterDraftSchema>;
export type ChapterDraftPatch = Partial<ChapterDraft>;

export const EMPTY_CHAPTER_DRAFT: ChapterDraft = {text: "", roles: [], target: null, sources: []};

const Version = Type.Union([Type.String(), Type.Null()]);
const errors = {plot: Type.Object({code: Type.String()})};
const Chapter = Type.String({minLength: 1});

const methods = {
    /** 没写过时 `version` 为 null、`draft` 是空的。 */
    read: {input: Type.Object({chapter: Chapter}), output: Type.Object({version: Version, draft: ChapterDraftSchema}), effect: "read", errors},
    /** 只改给了的几项；`base` 是读到的 `version`，对不上回 `draft-conflict`、什么都不写。 */
    put: {
        input: Type.Object({chapter: Chapter, base: Version, patch: Type.Partial(Type.Object(fields), {additionalProperties: false})}),
        output: Type.Object({version: Type.String()}),
        effect: "write",
        errors,
    },
} as const;

export const plotChapterDraftContract = defineRemoteService({id: "nbook.plot/chapter-draft", version: 1, provider: "project", callers: ["browser", "server"], methods, events: {}});
export type ChapterDraftMethod = keyof typeof methods;
export type ChapterDraftInput<M extends ChapterDraftMethod> = Static<(typeof methods)[M]["input"]>;
export type ChapterDraftOutput<M extends ChapterDraftMethod> = Static<(typeof methods)[M]["output"]>;
