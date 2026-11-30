/**
 * 主文字的稿（docs/specs/canon/author-ui.md 输出 44 到 46）：记录、存下来的格式与主文字的主题。暂存、提交与结局的套路在
 * `draft-sessions.ts`，这里给它按块（`text-draft.ts`）与整篇（`text-whole.ts`）两种稿读、对齐、编成操作与存取。纯逻辑在
 * `text-draft.ts`。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {ReadPositionSchema} from "@notnotype/nb-canon/schema";
import type {EntryOp, ReadPosition} from "@notnotype/nb-canon/schema";

import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";

import {createDraftSessions} from "./draft-sessions";
import type {DraftSession, DraftSessions, DraftSessionsOptions, DraftState, DraftSubject, DraftSubmitResult, RejectedItem} from "./draft-sessions";
import {compile, emptyDraft, hasChanges, own, rebase, resolve} from "./text-draft";
import type {Blocked, Choice, Conflict, TextDraft, TextRead} from "./text-draft";
import {realign, resolveWhole} from "./text-whole";
import type {WholeConflict} from "./text-whole";

export {SUBMIT_ATTEMPTS} from "./draft-sessions";
export type {SavedState} from "./draft-sessions";

const Texts = Type.Record(Type.String(), Type.String());
const BlockAt = Type.Object({entry: Type.String(), path: Type.String()});
/**
 * 存下来的冻结请求里的一项操作。块的文字不再存一遍：改字的 `value` 与 `read`、加块的 `source` 与稿里那一块的文字相同时省掉
 * （几乎总是相同），读回来照稿补上。不省的话，一块几百 KB 的修改，稿存得下、请求发得出，冻结却存不下（同一段字在记录里有
 * 两三份）。冻结期间稿不变，补回来的与冻结时逐字相同。
 */
const StoredOpSchema = Type.Union([
    Type.Object({op: Type.Literal("set"), at: BlockAt, value: Type.Optional(Type.String()), read: Type.Optional(Type.String())}),
    Type.Object({op: Type.Literal("addBlock"), entry: Type.String(), source: Type.Optional(Type.String()), after: Type.Optional(Type.Union([Type.String(), Type.Null()]))}),
    Type.Object({op: Type.Literal("removeBlock"), at: BlockAt}),
]);
const DraftSchema = Type.Object({
    at: ReadPositionSchema,
    order: Type.Array(Type.String()),
    base: Texts,
    texts: Texts,
    removed: Type.Array(Type.String()),
    routes: Type.Optional(Texts),
    moved: Type.Optional(Type.Array(Type.String())),
    merged: Type.Optional(Type.Record(Type.String(), Type.Object({into: Type.String(), head: Type.String(), joined: Type.String(), unedited: Type.Optional(Type.Literal(true))}))),
    split: Type.Optional(Type.Record(Type.String(), Type.Object({from: Type.String(), text: Type.String()}))),
    whole: Type.Optional(Type.Object({base: Type.String(), text: Type.String()})),
    pending: Type.Optional(Type.Object({
        requestId: Type.String(),
        title: Type.String(),
        stamp: Type.Object({version: Type.Integer(), input: Type.String()}),
        ops: Type.Array(StoredOpSchema),
        keys: Type.Array(Type.String()),
    })),
});
type StoredDraft = Static<typeof DraftSchema>;
type StoredOp = Static<typeof StoredOpSchema>;

/** 一个条目一条，键是条目 id；只在这台机器的这份浏览器配置里（`local`）。 */
/** 一个条目一条，键是条目 id；只在这台机器的这份浏览器配置里（`local`）。 */
export const TEXT_DRAFTS_RECORD = defineRecord({key: "canon.text-drafts", scope: "project", locality: "local", version: 1, keyed: true, maxBytes: MAX_RECORD_MAX_BYTES, schema: DraftSchema});

/** 进不了编辑、或稿对不上世界的原因。`too-large` 是整个条目的主文字超过了一次读取能带回来的大小。 */
export type Blocker = "chapter-not-found" | "line-not-found" | "entry-missing" | "too-large" | "unavailable";

/** 一块下面要写的原因：稿模型给的，或内核的校验细项。 */
export type BlockProblem = {readonly kind: "blocked"; readonly reason: Blocked} | {readonly kind: "rejected"; readonly code: string; readonly message: string};

/** 按块改的稿是逐块的冲突；整篇的稿（`text-whole.ts`）至多一条。 */
type TextConflict = Conflict | WholeConflict;

export type SubmitResult = DraftSubmitResult<Blocker>;
export type TextDraftState = DraftState<TextDraft, TextRead, Blocker, TextConflict, BlockProblem>;
export type TextDraftSession = DraftSession<TextDraft, TextRead, ReadPosition, Blocker, TextConflict, Choice, BlockProblem>;
export type TextDrafts = DraftSessions<TextDraft, TextRead, ReadPosition, Blocker, TextConflict, Choice, BlockProblem>;
export type TextDraftsOptions = DraftSessionsOptions;

/** 主文字的主题：按块读（`textBlocks`），按块或整篇对齐与编成操作。 */
function textSubject(call: TextDraftsOptions["call"]): DraftSubject<TextDraft, TextRead, ReadPosition, Blocker, TextConflict, Choice, BlockProblem, StoredDraft> {
    const readBlocks = async (entry: string, position: ReadPosition): Promise<TextRead | Blocker> => {
        const result = await call("textBlocks", {id: entry, position});
        if (!result.ok) return result.failure.code === "chapter-not-found" || result.failure.code === "line-not-found" || result.failure.code === "too-large" ? result.failure.code : "unavailable";
        return result.value ?? "entry-missing";
    };
    return {
        record: TEXT_DRAFTS_RECORD,
        requestPrefix: "text",
        read: readBlocks,
        readFor: (entry, draft) => readBlocks(entry, draft.at),
        empty: (read) => emptyDraft(read),
        hasChanges,
        // 整篇的稿不按块对：别处新加的块不在稿里，按块对会把它悄悄留在作者的整篇后面（见 `text-whole.ts`）。
        align: (draft, read) => (draft.whole === undefined ? rebase(draft, read) : realign(draft, read)),
        compile: (draft, read, entry) => {
            const compiled = compile(draft, read, entry);
            return {...compiled, problems: Object.fromEntries([...compiled.problems].map(([key, reason]) => [key, {kind: "blocked" as const, reason}]))};
        },
        // 整篇的冲突只有“我的”与“现在的”两种选择；`keep`、`drop` 是按块的冲突才有的，界面不会对整篇给出它们。
        resolve: (draft, read, conflict, choice) => (conflict.kind === "whole" ? resolveWhole(draft, read, conflict, choice === "mine" ? "mine" : "theirs") : resolve(draft, read, conflict, choice)),
        rejected: (items, keys) => {
            // 用条目数组建字典：块 id 可以是任何字符串（`__proto__` 也是），逐个赋值会写到原型上。一块有几条问题时留最后一条。
            const problems: Array<[string, BlockProblem]> = [];
            for (const item of items as readonly RejectedItem[]) {
                const op = item.op ?? Number(/^ops\[(\d+)\]$/u.exec(item.path ?? "")?.[1] ?? Number.NaN);
                const key = keys[op];
                if (key !== undefined) problems.push([key, {kind: "rejected", code: item.code, message: item.message}]);
            }
            return problems.length > 0 ? Object.fromEntries(problems) : null;
        },
        position: (draft) => ({position: draft.at}),
        toStored,
        fromStored,
        pendingId: (stored) => stored.pending?.requestId ?? null,
    };
}

export function createTextDrafts(options: TextDraftsOptions): TextDrafts {
    return createDraftSessions(options, textSubject(options.call));
}

/** 稿存下去的样子：一份普通对象副本（存储的调用要结构化复制，响应式代理过不去），冻结的请求里省掉与稿重复的文字。 */
function toStored(draft: TextDraft): StoredDraft {
    const {pending, ...rest} = JSON.parse(JSON.stringify(draft)) as TextDraft;
    if (pending === undefined) return rest as StoredDraft;
    const ops = pending.ops.map((op, index): StoredOp => {
        const key = pending.keys[index] ?? "";
        if (op.op === "set") {
            const {value, read, ...kept} = op;
            return {...kept, ...(value === own(rest.texts, key) ? {} : {value}), ...(read === undefined || read === own(rest.base, key) ? {} : {read})} as StoredOp;
        }
        if (op.op === "addBlock") {
            const {source, ...kept} = op;
            return {...kept, ...(source === own(rest.texts, key) ? {} : {source})};
        }
        return op as StoredOp;
    });
    return {...rest, pending: {...pending, ops}} as StoredDraft;
}

/** 读回来的记录还原成稿：冻结的请求里省掉的文字照稿补上。 */
function fromStored(stored: StoredDraft): TextDraft {
    const {pending, ...rest} = stored;
    if (pending === undefined) return rest;
    const ops = pending.ops.map((op, index): EntryOp => {
        const key = pending.keys[index] ?? "";
        if (op.op === "set") return {...op, value: op.value ?? own(rest.texts, key) ?? "", read: op.read ?? own(rest.base, key) ?? ""};
        if (op.op === "addBlock") return {...op, source: op.source ?? own(rest.texts, key) ?? ""};
        return op;
    });
    return {...rest, pending: {...pending, ops}};
}
