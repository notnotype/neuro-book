/**
 * `nbook.book-opening/cocreate`（docs/specs/writing/book-opening.md 的“星璃共创”）：浏览器请服务端替它问模型。三件事：能不能共创、给一片
 * 没到过的星域凝几颗灵感星、按现在这一幕接作者的一句话。服务端不留状态、不写任何文件；返回的全是建议，采不采用由浏览器里的草稿模型定。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {Type} from "typebox";
import type {Static} from "typebox";

export const BOOK_OPENING_PLUGIN = "nbook.book-opening";

/** 外部插件（如扫榜采风）将赛道分类与作者本人方向手记合入开书草稿的浏览器服务合同（严格保护 `by: "human"` 手写字段，零竞品书名污染）。 */
export interface BookOpeningDraftHandoffInput {
    readonly recommendedGenre: string | null;
    readonly subGenreCapsules: readonly string[];
    readonly seedNote: string;
}

export type BookOpeningHandoffResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly message: string};

export interface BookOpeningHandoffService {
    applyDraftHandoff(input: BookOpeningDraftHandoffInput): Promise<BookOpeningHandoffResult>;
}

export const bookOpeningHandoffKey: ServiceKey<BookOpeningHandoffService> = defineServiceKey<BookOpeningHandoffService>("nbook.book-opening/handoff");

const Locale = Type.Union([Type.Literal("zh-CN"), Type.Literal("en-US")]);
const Short = Type.String({maxLength: 200});
const Long = Type.String({maxLength: 2000});

/** 交给模型看的草稿：只有作者看得见的文字，`locked` 是作者亲手写过、模型不许改的格子。 */
export const BookDigestSchema = Type.Object({
    genre: Short,
    genes: Type.Array(Short, {maxItems: 12}),
    title: Short,
    premise: Long,
    hero: Long,
    foe: Long,
    stakes: Long,
    rules: Type.Array(Type.Object({name: Short, text: Long, cost: Long}, {additionalProperties: false}), {maxItems: 12}),
    places: Type.Array(Type.Object({name: Short, text: Long}, {additionalProperties: false}), {maxItems: 12}),
    people: Type.Array(Type.Object({name: Short, role: Short, want: Long, secret: Long}, {additionalProperties: false}), {maxItems: 12}),
    locked: Type.Array(Short, {maxItems: 40}),
}, {additionalProperties: false});
export type BookDigest = Static<typeof BookDigestSchema>;

export const InspiredStarSchema = Type.Object({title: Type.String(), seed: Type.String(), genre: Type.String()}, {additionalProperties: false});
export type InspiredStar = Static<typeof InspiredStarSchema>;

export const PactSuggestionSchema = Type.Object({
    title: Type.Optional(Type.String()),
    premise: Type.Optional(Type.String()),
    hero: Type.Optional(Type.String()),
    foe: Type.Optional(Type.String()),
    stakes: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type PactSuggestion = Static<typeof PactSuggestionSchema>;

export const RuleSuggestionSchema = Type.Object({name: Type.String(), text: Type.String(), cost: Type.String()}, {additionalProperties: false});
export const PlaceSuggestionSchema = Type.Object({name: Type.String(), text: Type.String()}, {additionalProperties: false});
export const PersonSuggestionSchema = Type.Object({name: Type.String(), role: Type.String(), want: Type.String(), secret: Type.String()}, {additionalProperties: false});
export const BondSuggestionSchema = Type.Object({from: Type.String(), to: Type.String(), label: Type.String()}, {additionalProperties: false});

/** 一次回应：一句承接、至多一个追问，加上这一幕的建议。没给的部分就是不改。 */
export const ComposeReplySchema = Type.Object({
    echo: Type.String(),
    question: Type.Union([Type.String(), Type.Null()]),
    pact: Type.Optional(PactSuggestionSchema),
    rules: Type.Optional(Type.Array(RuleSuggestionSchema)),
    places: Type.Optional(Type.Array(PlaceSuggestionSchema)),
    people: Type.Optional(Type.Array(PersonSuggestionSchema)),
    bonds: Type.Optional(Type.Array(BondSuggestionSchema)),
}, {additionalProperties: false});
export type ComposeReply = Static<typeof ComposeReplySchema>;

export const ComposeActSchema = Type.Union([Type.Literal("pact"), Type.Literal("world"), Type.Literal("cast")]);
export type ComposeAct = Static<typeof ComposeActSchema>;

const errors = {
    /** 没有可用的模型；`problem` 是模型服务的解析失败码。 */
    "no-model": Type.Object({problem: Type.String()}, {additionalProperties: false}),
    /**
     * 模型没答成：连不上、限流、截断或答得不成样子。`kind` 是内核的错误类别，或 `length`、`shapeless`；界面按它说哪里出了问题。
     * `provider` 是这次请求用的服务商，密钥与额度的问题要带作者去它那里改。
     */
    "model-failed": Type.Object({kind: Type.String(), retryable: Type.Boolean(), provider: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false}),
};

export const bookOpeningRemoteContract = defineRemoteService({
    id: "nbook.book-opening/cocreate",
    version: 2,
    provider: "server",
    callers: ["browser"],
    methods: {
        /** 只问解析得出模型没有，不发请求、不花钱。 */
        available: {input: Type.Object({}, {additionalProperties: false}), output: Type.Object({problem: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false}), effect: "read"},
        inspire: {
            input: Type.Object({
                locale: Locale,
                /** 可选的题材 id；模型只能从这里面选。 */
                genres: Type.Array(Type.Object({id: Short, name: Short}, {additionalProperties: false}), {minItems: 1, maxItems: 60}),
                genes: Type.Array(Short, {maxItems: 12}),
                /** 天上已经有的星名，不要重复。 */
                known: Type.Array(Short, {maxItems: 80}),
                /** 这片星域旁边的题材名，给模型一个方向。 */
                near: Type.Array(Short, {maxItems: 6}),
            }, {additionalProperties: false}),
            output: Type.Object({stars: Type.Array(InspiredStarSchema)}, {additionalProperties: false}),
            effect: "read",
            errors,
        },
        compose: {
            input: Type.Object({locale: Locale, act: ComposeActSchema, book: BookDigestSchema, say: Type.String({maxLength: 1000}), asked: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            output: ComposeReplySchema,
            effect: "read",
            errors,
        },
    },
    events: {},
});
