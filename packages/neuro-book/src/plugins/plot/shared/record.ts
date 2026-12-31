/**
 * 把正文记进世界（docs/specs/writing/record.md）：写作插件的流程调项目这边的三步。读一章的正文与没写的节拍、组提示词；照模型的回话合成
 * 一次写入；正文改了以后让对上过的节拍跟着走。这里只算不写：发布、重试与撤回在写作插件的服务端。
 *
 * 现在只对节拍。以后正文里新冒出来的设定、知情、因果也从同一份回话里读（每行按键认种类），合进同一次写入。
 */

import {WriteRequestSchema} from "@notnotype/nb-canon/schema";
import type {WriteRequest} from "@notnotype/nb-canon/schema";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static} from "typebox";

import {PLOT_PLUGIN_ID} from "./declarations";

/** 这两种写入各记在谁名下：撤回时连同后面自动跟着的一起退，别人写的不退。 */
export const RECORD_TASK = `${PLOT_PLUGIN_ID}.record`;
export const FOLLOW_TASK = `${PLOT_PLUGIN_ID}.record-follow`;

const Id = Type.String({minLength: 1, maxLength: 200});
const Code = Type.Object({code: Type.String()});

/** 一条对上了的节拍与它在正文里的那句。 */
export const MatchedSchema = Type.Object({change: Id, quote: Type.String({minLength: 1})});
export type Matched = Static<typeof MatchedSchema>;

const Nth = Type.Optional(Type.Integer({minimum: 1}));
/** 这一章记着的一句，跟着正文走到此刻的写法：对上了的、句子没了还记着的，与作者退掉的（`refused`，不自动再记）。 */
export const KnownSchema = Type.Object({
    ...MatchedSchema.properties,
    nth: Nth,
    /** 这一阵改动以前的写法。 */
    was: Type.Optional(Type.Object({quote: Type.String({minLength: 1}), nth: Nth, at: Type.Integer()})),
    refused: Type.Boolean(),
});
export type Known = Static<typeof KnownSchema>;
/** 早先某一刻的一章全文：拿它和此刻的对照，才分得清一句是改了几个字，还是删了、另有一句本来就像。 */
export const PastTextSchema = Type.Object({at: Type.Integer(), text: Type.String()});
export type PastText = Static<typeof PastTextSchema>;

/** 发出去那一刻的编号各指哪条节拍，与当时的话：等回话时作者改过的不算数。 */
export const RecordRefsSchema = Type.Array(Type.Object({change: Id, text: Type.String()}));
export type RecordRefs = Static<typeof RecordRefsSchema>;

/**
 * 世界拒收以后怎么让步，按先后一条条用上：`patch` 是那条节拍此刻的第几处设定变化，去掉它、先不生效；为 null 是说不出哪一处，整条先待定。
 */
export const YieldSchema = Type.Object({change: Id, patch: Type.Union([Type.Integer({minimum: 0}), Type.Null()])});
export type Yield = Static<typeof YieldSchema>;

const Where = {
    chapter: Id,
    /** 磁盘上这一章全文的 SHA-256；世界里的正文还没跟上时回 `stale-text`，调用方稍等再来。文件不在时为 null，不比。 */
    text: Type.Union([Type.String(), Type.Null()]),
};

export const RecordPromptSchema = Type.Object({system: Type.String(), user: Type.String(), maxTokens: Type.Integer({minimum: 1}), refs: RecordRefsSchema});
export type RecordPrompt = Static<typeof RecordPromptSchema>;

export const plotRecordContract = defineRemoteService({
    id: `${PLOT_PLUGIN_ID}/record`,
    version: 1,
    provider: "project",
    callers: ["server"],
    methods: {
        /** 没有正文，或没有还没写的节拍时回 null。 */
        prompt: {input: Type.Object(Where), output: Type.Union([RecordPromptSchema, Type.Null()]), effect: "read", errors: {plot: Code}},
        /** 照此刻的世界与正文合成写入；没有要写的 `request` 为 null。一行都认不出时 `readable` 为假。 */
        compose: {
            input: Type.Object({
                ...Where,
                requestId: Id,
                refs: RecordRefsSchema,
                reply: Type.String(),
                known: Type.Array(KnownSchema),
                /** 收下的那一稿，里面又写了一遍的照记；作者自己点的为 null，退掉过的也重新算。 */
                draft: Type.Union([Type.String(), Type.Null()]),
                yields: Type.Array(YieldSchema),
            }),
            output: Type.Object({
                readable: Type.Boolean(),
                request: Type.Union([WriteRequestSchema, Type.Null()]),
                matched: Type.Array(MatchedSchema),
                /** 对上了、但有设定变化先没生效的节拍。 */
                stuck: Type.Array(Type.Object({change: Id, text: Type.String()})),
                /** 问过、没对上的有几条。 */
                missing: Type.Integer({minimum: 0}),
                /** 写完以后这一章写进了正文的节拍。 */
                written: Type.Array(Id),
                /** 写成以后记着的。 */
                known: Type.Array(KnownSchema),
            }),
            effect: "read",
            errors: {plot: Code},
        },
        /** 有对上过的节拍的几章，与此刻正文的 SHA-256；`loose` 是记着的原句和正文已经对不上的。 */
        marked: {input: Type.Object({}), output: Type.Object({chapters: Type.Array(Type.Object({chapter: Id, text: Type.Union([Type.String(), Type.Null()]), loose: Type.Boolean()}))}), effect: "read", errors: {plot: Code}},
        /** 正文改了：对上过的换成新的原句，不在了的退回细纲，回来了的照旧标上。 */
        follow: {
            input: Type.Object({...Where, requestId: Id, past: Type.Array(PastTextSchema), known: Type.Array(KnownSchema), now: Type.Integer(), yields: Type.Array(YieldSchema)}),
            output: Type.Object({request: Type.Union([WriteRequestSchema, Type.Null()]), known: Type.Array(KnownSchema)}),
            effect: "read",
            errors: {plot: Code},
        },
    },
    events: {},
});
export type RecordComposed = {
    readonly readable: boolean;
    readonly request: WriteRequest | null;
    readonly matched: readonly Matched[];
    readonly stuck: readonly {readonly change: string; readonly text: string}[];
    readonly missing: number;
    readonly written: readonly string[];
    readonly known: readonly Known[];
};
export type RecordFollowed = {readonly request: WriteRequest | null; readonly known: readonly Known[]};
export type MarkedChapter = {readonly chapter: string; readonly text: string | null; readonly loose: boolean};
