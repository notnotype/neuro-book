/**
 * 模块版式的稿（w00055 t08；docs/specs/canon/author-ui.md 的编辑版式）：记录、存下来的格式与版式的主题。暂存、提交与结局的套路在
 * `draft-sessions.ts`，与主文字的稿共用。
 *
 * - **每个条目至多一份版式稿**：记录按条目 id 打开（存储不能按前缀列举，标签条在读到命名空间之前就要问有没有未提交的），值里写
 *   命名空间与类型。开始编辑另一个模块的版式时，那份没有改动就丢掉重开，有改动就不开（`beginLayout`）。
 * - **与位置无关**：版式不随剧情变，内核写版式只看初值。读用不带位置的 `layoutSource`，请求不带位置，作者编辑时可以换章看值。
 * - **整段当一份**：稿是开始时读到的源文字（`base`）与作者的（`text`），对齐照整篇的规则（`text-whole.ts` 的 `realign`）：作者没改
 *   就跟着读到的走；读到的与开始时不同、与作者的也不同时出一条整篇冲突。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {EntryOp} from "@notnotype/nb-canon/schema";

import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";

import type {CanonOutputs} from "../shared/contracts";
import {createDraftSessions} from "./draft-sessions";
import type {DraftSession, DraftSessions, DraftSessionsOptions, DraftSubject, DraftSubmitResult, PendingSubmit} from "./draft-sessions";
import type {WholeConflict} from "./text-whole";

/** 一份版式稿。`pending` 在的期间别的字段不改。 */
export interface LayoutDraft {
    readonly namespace: string;
    /** 开始编辑时模块存下的类型 id：写入按它（`{op: "layout", type}`）。 */
    readonly type: string;
    /** 开始编辑时读到的版式源文字（存下的，没存时类型的默认）。 */
    readonly base: string;
    readonly text: string;
    readonly pending?: PendingSubmit;
}

/** 一次 `layoutSource` 读取（可用的那种）。 */
export type LayoutRead = Exclude<NonNullable<CanonOutputs["layoutSource"]>, {readonly unavailable: unknown}>;

/** 读不出来的原因：条目被删了、条目上没有这个模块（去掉了）、条目不在了、连不上。 */
export type LayoutBlocker = "deleted" | "component-missing" | "entry-missing" | "unavailable";

/** 内核拒收的一条问题：写在编辑器下面，说明里带行号（“(3:1)”）。 */
export interface LayoutProblem {
    readonly code: string;
    readonly message: string;
}

/** 版式的问题都对回这一个键：一次写入只有一项版式操作。 */
export const LAYOUT_KEY = "layout";

export interface LayoutStart {
    readonly namespace: string;
}

const StoredOpSchema = Type.Object({
    op: Type.Literal("layout"),
    entry: Type.String(),
    type: Type.String(),
    // 与稿的 `text` 相同时省掉（总是相同），读回来照稿补上：不省的话一段几万字的版式在记录里存两份。
    source: Type.Optional(Type.String()),
});
const DraftSchema = Type.Object({
    namespace: Type.String(),
    type: Type.String(),
    base: Type.String(),
    text: Type.String(),
    pending: Type.Optional(Type.Object({
        requestId: Type.String(),
        title: Type.String(),
        stamp: Type.Object({version: Type.Integer(), input: Type.String()}),
        ops: Type.Array(StoredOpSchema),
        keys: Type.Array(Type.String()),
    })),
});
type StoredDraft = Static<typeof DraftSchema>;

/** 一个条目一条，键是条目 id；只在这台机器的这份浏览器配置里（`local`）。 */
export const LAYOUT_DRAFTS_RECORD = defineRecord({key: "canon.layout-drafts", scope: "project", locality: "local", version: 1, keyed: true, maxBytes: MAX_RECORD_MAX_BYTES, schema: DraftSchema});

export type LayoutSubmitResult = DraftSubmitResult<LayoutBlocker>;
export type LayoutDraftSession = DraftSession<LayoutDraft, LayoutRead, LayoutStart, LayoutBlocker, WholeConflict, "mine" | "theirs", readonly LayoutProblem[]>;
export type LayoutDrafts = DraftSessions<LayoutDraft, LayoutRead, LayoutStart, LayoutBlocker, WholeConflict, "mine" | "theirs", readonly LayoutProblem[]>;

const hasChanges = (draft: LayoutDraft): boolean => draft.text !== draft.base;

function layoutSubject(call: DraftSessionsOptions["call"]): DraftSubject<LayoutDraft, LayoutRead, LayoutStart, LayoutBlocker, WholeConflict, "mine" | "theirs", readonly LayoutProblem[], StoredDraft> {
    const read = async (entry: string, namespace: string): Promise<LayoutRead | LayoutBlocker> => {
        const result = await call("layoutSource", {entry, namespace});
        if (!result.ok) return "unavailable";
        if (result.value === null) return "entry-missing";
        return "unavailable" in result.value ? result.value.unavailable : result.value;
    };
    return {
        record: LAYOUT_DRAFTS_RECORD,
        requestPrefix: "layout",
        read: (entry, start) => read(entry, start.namespace),
        readFor: (entry, draft) => read(entry, draft.namespace),
        empty: (got, start) => ({namespace: start.namespace, type: got.type, base: got.source, text: got.source}),
        hasChanges,
        align: (draft, got) => {
            const theirs = got.source;
            // 作者没改：跟着读到的走。两边改成一样的、别处没改：不问。
            if (draft.text === draft.base) return {draft: {...draft, base: theirs, text: theirs}, conflicts: []};
            if (draft.text === theirs || draft.base === theirs) return {draft: {...draft, base: theirs}, conflicts: []};
            return {draft, conflicts: [{kind: "whole", mine: draft.text, theirs}]};
        },
        compile: (draft, got, entry) => {
            // 删空了写 `""`：`null` 是恢复默认（另一条路，不经稿）。
            const ops: EntryOp[] = draft.text === got.source ? [] : [{op: "layout", entry, type: draft.type, source: draft.text} as EntryOp];
            return {ops, keys: ops.map(() => LAYOUT_KEY), problems: {}, tooMany: false};
        },
        // 选“我的”认下别处的版本、以自己的为准（之后别处再改还会再问）；“现在的”放弃自己的改动。
        resolve: (draft, _got, conflict, choice) => (choice === "mine" ? {...draft, base: conflict.theirs} : {...draft, base: conflict.theirs, text: conflict.theirs}),
        rejected: (items, keys) => {
            const problems = items.filter((item) => keys[item.op ?? Number(/^ops\[(\d+)\]$/u.exec(item.path ?? "")?.[1] ?? Number.NaN)] === LAYOUT_KEY).map(({code, message}) => ({code, message}));
            return problems.length > 0 ? {[LAYOUT_KEY]: problems} : null;
        },
        position: () => ({}),
        toStored: (draft) => {
            const {pending, ...rest} = JSON.parse(JSON.stringify(draft)) as LayoutDraft;
            if (pending === undefined) return rest;
            // 版式稿只发一项写源文字的版式操作（恢复默认不经稿），`source` 总是字符串。
            const ops = pending.ops.map((op) => {
                const {source, ...kept} = op as Extract<EntryOp, {op: "layout"}> & {readonly source: string};
                return {...kept, ...(source === rest.text ? {} : {source})};
            });
            return {...rest, pending: {...pending, keys: [...pending.keys], ops}};
        },
        fromStored: (stored) => {
            const {pending, ...rest} = stored;
            if (pending === undefined) return rest;
            return {...rest, pending: {...pending, ops: pending.ops.map((op) => ({...op, source: op.source ?? rest.text}) as EntryOp)}};
        },
        pendingId: (stored) => stored.pending?.requestId ?? null,
    };
}

export function createLayoutDrafts(options: DraftSessionsOptions): LayoutDrafts {
    return createDraftSessions(options, layoutSubject(options.call));
}

/**
 * 开始编辑这个模块的版式。会话按条目一份：已有的稿（本窗口的，或从存储读到的别的窗口的）是另一个模块的时，那份没有改动、也不在
 * 等结局就丢掉、重开这一个；有改动就不开，返回 `other-module`，由页面提示先提交或放弃那一份（稿还在会话里，`state.draft` 是它）。
 */
export async function beginLayout(session: LayoutDraftSession, start: LayoutStart): Promise<LayoutBlocker | "other-module" | null> {
    const other = (): boolean => session.state.draft !== null && session.state.draft.namespace !== start.namespace;
    const occupied = (): boolean => session.state.draft !== null && (hasChanges(session.state.draft) || session.state.draft.pending !== undefined);
    if (other() && occupied()) return "other-module";
    if (other() && !(await session.discard())) return "unavailable";
    const result = await session.begin(start);
    if (!other()) return result;
    if (occupied()) return "other-module";
    // 存储里读到的是另一个模块的、没有改动的稿：丢掉再开一次。再开时又读到别的窗口刚写下的另一份，就照有改动处理。
    if (!(await session.discard())) return "unavailable";
    const again = await session.begin(start);
    return other() ? "other-module" : again;
}
