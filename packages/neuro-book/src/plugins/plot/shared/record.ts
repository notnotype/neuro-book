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

/** 以前对上过的一条；`undone` 是最近一次对上它的那回被作者撤回了。 */
export const EarlierSchema = Type.Object({...MatchedSchema.properties, undone: Type.Boolean()});
export type Earlier = Static<typeof EarlierSchema>;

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
                /** 以前对上过的：作者退掉的那几句不再自动记。 */
                before: Type.Array(EarlierSchema),
                yields: Type.Array(YieldSchema),
            }),
            output: Type.Object({
                readable: Type.Boolean(),
                request: Type.Union([WriteRequestSchema, Type.Null()]),
                matched: Type.Array(MatchedSchema),
                /** 对上了、但有设定变化先没生效的节拍。 */
                stuck: Type.Array(Id),
                /** 问过、没对上的有几条。 */
                missing: Type.Integer({minimum: 0}),
                /** 写完以后这一章写进了正文的节拍。 */
                written: Type.Array(Id),
            }),
            effect: "read",
            errors: {plot: Code},
        },
        /** 正文改了：对上过的换成新的原句，不在了的退回细纲，回来了的照旧标上。不给章就是全书。 */
        follow: {
            input: Type.Object({chapter: Type.Union([Id, Type.Null()]), text: Where.text, requestId: Id, yields: Type.Array(YieldSchema)}),
            output: Type.Object({request: Type.Union([WriteRequestSchema, Type.Null()])}),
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
    readonly stuck: readonly string[];
    readonly missing: number;
    readonly written: readonly string[];
};
