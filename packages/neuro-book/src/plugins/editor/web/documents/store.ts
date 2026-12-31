/**
 * 一个窗口里打开的文档（docs/specs/workbench/editor.md 输出 11–18、21–25 与“时序与寿命”）：按地址持有权威正文、磁盘
 * 基线与状态，经文件客户端读取与按基线保存，订阅两个方案的变化，给资源管理器提供文档协调服务。活到编辑器入口停止。
 *
 * 几处先后关系是这份代码最容易改错的地方：
 * - 读取等该方案的订阅 `ready` 之后才发：先读后订阅的间隙里发生的变化不会有事件（审查实测）。
 * - 读取在途时该文件有变化，结果回来后再读一次；接纳读取结果时再核对输入修订没有前进、没有 dirty、没有在途保存。
 * - 变化事件不带基线，来源也分不出是不是本窗口：一律读一次，用读到的哈希与本窗口已提交或正在提交的正文比较。
 * - 正文与磁盘、或两个视图之间都改过时先按段合并（`merge.ts`），撞在同一段才留给用户裁决。三方的起点各有出处：与磁盘并时是已保存的
 *   正文，视图的输入并进来时是视图交来的起点。
 * - 输入法正在组字的视图不结算：半截拼音不该进正文。它挡住的是保存（等它上屏），不挡别处的修改进入文档；那个视图自己压着不跟，交出时合并。
 * - 每份文档的保存排成一列：一次保存开始时固定快照，下一次用它完成后的基线；租约期间新的保存等租约结束。
 * - 条目按地址一份，文本标签与字节标签（图片这类，输出 41）共用它的生命周期：改名、删除、外部变化都只在这里判定。只有
 *   文本引用时才读正文；只剩字节引用时不读，文件有变化就把 `version` 加一，交给按字节显示的控件重新取。
 */

import {computed, ref, shallowRef, watch as watchRef} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import type {Baseline, FilesService, WatchMessage, WatchUnit} from "nbook/plugins/files/shared/contracts";
import type {DisplayText} from "nbook/shared/localized-text";

import type {AffectedDocument, AppendedText, DocumentCoordinator, DocumentLease, EditorDocumentSnapshot, LeaseResult, SettleState} from "../../shared/contracts";
import {editorText} from "../../shared/text";
import {fileAddressOf, isWithin, rebase, textHash, unitOf} from "./address";
import {mergeParagraphs} from "./merge";
import {saveFailureText} from "./save-outcome";
import type {SaveCode} from "./save-outcome";

/** 写不出的视图交出的抢救正文的说明（输出 61）：文字引用，终态页按当时的界面语言翻译。 */
const LOST_FORMAT = editorText("rescue.lostFormat");

/** 空正文的 SHA-256：删除后重建时排他新建的空文件就是这个基线。 */
export const EMPTY_HASH = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export type DocumentStatus = "loading" | "ready" | "failed" | "deleted";

/** 文档身份（命令目录 `nbook.editor.go-to-line` 的四字段）：改名只换 `path`。 */
export interface DocumentTarget {
    readonly workspaceKey: string;
    readonly generation: number;
    readonly documentId: string;
    readonly path: string;
}

export interface DocumentProblem {
    readonly code: string;
    readonly detail: string;
}

/** 视图看到的文档：都是只读的响应式值，改动只经 store 的方法。 */
export interface TextDocument {
    readonly target: Readonly<ShallowRef<DocumentTarget>>;
    readonly status: Readonly<Ref<DocumentStatus>>;
    /** 打开失败的原因（status 为 failed 时）。 */
    readonly failure: Readonly<Ref<DocumentProblem | null>>;
    readonly text: Readonly<Ref<string>>;
    /** 正文修订：每次接受输入或换成磁盘内容加一；视图的输入回执按它判定基线。 */
    readonly revision: Readonly<Ref<number>>;
    readonly dirty: ComputedRef<boolean>;
    readonly saving: ComputedRef<boolean>;
    /** 磁盘冲突：保存时磁盘的当前基线；没有为 null。 */
    readonly conflict: Readonly<Ref<Baseline | null>>;
    /** dirty 时磁盘被别处改过：下一次保存会得到冲突。 */
    readonly diskChanged: Readonly<Ref<boolean>>;
    /** 方案的订阅结束的原因：之后不可保存。 */
    readonly ended: Readonly<Ref<string | null>>;
    /** 最近一次保存失败的原因（冲突另见 conflict）；保存成功时清除。 */
    readonly saveProblem: Readonly<Ref<DocumentProblem | null>>;
    /** 有未裁决输入的视图标识。 */
    readonly unresolved: ComputedRef<ReadonlyArray<string>>;
    /** 写不出的视图（输出 61）：视图标识 → 写不出的那一块与抢救用的正文。 */
    readonly blocked: Readonly<ShallowRef<ReadonlyMap<string, BlockedInput>>>;
    readonly writable: ComputedRef<boolean>;
    /** 磁盘上这个文件每有一次变化（变更事件、resync）加一：按字节显示的控件据此重新取。 */
    readonly version: Readonly<Ref<number>>;
}

/**
 * 一个视图写不出的输入（输出 61）：哪一块（编辑器文档里的位置，与给人看的第几块、开头几个字）、原因，与终态页抢救用的正文。
 */
export interface BlockedInput {
    /** 编解码器给的原因（诊断用，界面不显示：它是内部的说法）。 */
    readonly reason: string;
    readonly from: number;
    readonly to: number;
    /** 第几块（顶层块，从 1 起）。 */
    readonly index: number;
    /** 这一块开头的几个字；没有文字时为空串。 */
    readonly excerpt: string;
    readonly fallback: string;
}

/** `merged`：视图的基线旧了，但改的不是同一段，已与别处的修改并成一份；`revision` 是并好的正文的修订，视图要照它更新自己。 */
export type CommitResult = {readonly status: "accepted" | "merged"; readonly revision: number} | {readonly status: "conflict"; readonly revision: number} | {readonly status: "stale"};

export type SaveResult = {readonly ok: true} | {readonly ok: false; readonly code: SaveCode; readonly detail?: string};

export type StoreEvent =
    /** `kept`：地址在 from 之下、却没有跟过去的文档（目标地址上有一份要保留的文档，见 `rebind`）。 */
    | {readonly kind: "rebound"; readonly from: string; readonly to: string; readonly kept: ReadonlyArray<string>}
    | {readonly kind: "closed"; readonly addresses: ReadonlyArray<string>};

export interface DocumentReference {
    readonly document: TextDocument;
    /** 释放这次打开；最后一个引用释放时文档丢弃（关闭前的询问由标签的拥有者负责）。幂等。 */
    release(): void;
}

export interface DocumentStore {
    /** `text` 为假时是字节引用：不读正文（输出 41）；缺省为文本引用。 */
    acquire(address: string, options?: {readonly text?: boolean}): DocumentReference;
    /** 已打开的文档；没有为 null。 */
    get(address: string): TextDocument | null;
    /**
     * 视图交来输入（输入回执）：`baseRevision` 是视图上次照着更新的修订，`baseText` 是这次输入的起点（控件合同 `commit`）。修订过期时用它
     * 合并；不给就直接算未裁决。
     */
    commit(document: TextDocument, token: string, baseRevision: number, text: string, baseText?: string): CommitResult;
    /** 裁决一份未裁决输入：采用当前正文（丢弃它），或以最新修订重新提交它。 */
    resolve(document: TextDocument, token: string, choice: "adopt-current" | "keep-view"): void;
    /** 丢弃一个视图的未裁决输入与写不出的输入（用户选择不保存、视图关闭）。 */
    discardInput(document: TextDocument, token: string): void;
    /** 视图写不出（输出 61）：这次输入没有交出，记下它；每次写不出都按视图此刻的内容更新。 */
    block(document: TextDocument, token: string, input: BlockedInput): void;
    /** 视图不再写不出：它的一次输入交出成功（提交时自动解除），或用户选了采用当前正文。 */
    unblock(document: TextDocument, token: string): void;
    /**
     * 视图登记自己的结算函数：保存、切换、资源管理器的操作之前同步调用，让视图把还没交出的输入交给文档。`pending`：这个
     * 视图手里有还没交出的输入或正在组字时为真；不给就是没有缓冲。`composing`：输入法正在这个视图里组字，保存等它变假
     * 再开始；不给就是不组字。
     */
    attachView(document: TextDocument, flush: () => void, pending?: () => boolean, composing?: Readonly<Ref<boolean>>): () => void;
    /** 这份文档有视图手里还有没交出的输入（或正在组字）：此刻结算会把半截输入写进正文。文档已关闭为假。 */
    pending(document: TextDocument): boolean;
    /** 有视图正在组字：此刻保存要等它上屏。文档已关闭为假。 */
    composing(document: TextDocument): boolean;
    /** 同步结算这份文档全部视图的输入，组字途中的也照样交出：调用方马上要放掉视图或离开页面，不交就丢了。 */
    settle(document: TextDocument): void;
    /** 有视图正在组字时等它上屏再存；`now` 不等（离开页面时）。已经排着的保存不重复排。 */
    save(document: TextDocument, how?: {readonly now?: boolean}): Promise<SaveResult>;
    /** 丢弃修改，重新读磁盘。 */
    revert(document: TextDocument): Promise<void>;
    /** 磁盘冲突时以冲突带回的当前基线写入。 */
    overwrite(document: TextDocument): Promise<SaveResult>;
    /** 重试打开失败的文档。 */
    retry(document: TextDocument): void;
    readonly coordinator: DocumentCoordinator;
    /** 未保存的正文、未裁决输入与写不出的视图的抢救正文（终态页）；同步返回。 */
    rescue(): ReadonlyArray<{readonly path: string; readonly text: string; readonly note?: DisplayText}>;
    subscribe(listener: (event: StoreEvent) => void): () => void;
    dispose(): void;
}

export interface DocumentStoreOptions {
    readonly files: FilesService;
    readonly workspaceKey: string;
    readonly generation: number;
    readonly report: (error: unknown) => void;
}

interface Entry {
    address: string;
    refs: number;
    /** 其中的文本引用：为 0 时不读正文。 */
    textRefs: number;
    /** `textRefs > 0` 的响应式副本：只按字节的条目不可写（输出 41）。 */
    readonly textual: Ref<boolean>;
    readonly version: Ref<number>;
    closed: boolean;
    readonly document: TextDocument;
    readonly target: ShallowRef<DocumentTarget>;
    readonly status: Ref<DocumentStatus>;
    readonly failure: Ref<DocumentProblem | null>;
    readonly text: Ref<string>;
    readonly revision: Ref<number>;
    /** 基线对应的正文；还没读到时为 null。 */
    readonly saved: Ref<string | null>;
    baseline: Baseline | null;
    /** 正由别处接到文件末尾的一截，见 `DocumentCoordinator.appending`。 */
    appended: AppendedText | null;
    readonly conflict: Ref<Baseline | null>;
    readonly diskChanged: Ref<boolean>;
    readonly ended: Ref<string | null>;
    readonly saveProblem: Ref<DocumentProblem | null>;
    readonly candidates: ShallowRef<Map<string, string>>;
    readonly blocked: ShallowRef<Map<string, BlockedInput>>;
    /** 视图的结算函数与它的两个查询（没有缓冲、不组字的视图不给）。 */
    readonly flushers: Map<() => void, {readonly pending: (() => boolean) | undefined; readonly composing: Readonly<Ref<boolean>> | undefined}>;
    /** 等视图上屏的保存：有视图上屏、摘下，或条目关闭时叫醒，醒来重新看。 */
    readonly composeWaiters: Array<() => void>;
    /** 排着的这次保存不再等上屏：页面要离开了。 */
    hurry: boolean;
    /** 结果未知的那次保存的快照：之后的核对读到它的哈希就算已保存。 */
    uncertain: {readonly text: string; readonly hash: Promise<string>} | null;
    /** 用户选了“覆盖磁盘版本”：下一次保存以这个基线写入（正文与旧的已保存正文相同也写）。 */
    overwrite: Baseline | null;
    /** 正在提交的快照：回声核对用它的哈希。 */
    readonly inflight: Ref<{readonly text: string; readonly hash: Promise<string>} | null>;
    /** 排队还没开始的保存：重复保存合并到它。 */
    readonly pending: ShallowRef<Promise<SaveResult> | null>;
    /** 保存队列的尾。 */
    queue: Promise<unknown>;
    reading: boolean;
    reread: boolean;
    leases: number;
    readonly leaseWaiters: Array<() => void>;
}

interface Watch {
    readonly ready: Promise<void>;
    readonly release: () => void;
    ended: string | null;
    /** 推过 `ready`：之后的结束才可能是“目录被换掉”这类能重订的。 */
    live: boolean;
}

/** 挂载点订阅的这几种结束可以重订：服务端已摘下旧挂载点（`root-gone`）或监视目录没了又可能再建出来（`watch-gone`）。 */
const RESUBSCRIBE: ReadonlySet<string> = new Set(["root-gone", "watch-gone"]);

/** 一次保存里遇到磁盘冲突、并好再写的次数上限：磁盘一直在变时交给用户。 */
const MERGE_ATTEMPTS = 3;

export function createDocumentStore(options: DocumentStoreOptions): DocumentStore {
    const {files} = options;
    const entries = new Map<string, Entry>();
    /** 按订阅单位（本地方案的根、挂载方案的挂载点）各一条订阅：两个打开着的会话文件互不影响。 */
    const watches = new Map<string, Watch>();
    /** 挂载方案的根（虚拟目录）没有订阅单位：读一次就是全部。 */
    const unwatched: Watch = {ready: Promise.resolve(), release: () => undefined, ended: null, live: true};
    const listeners = new Set<(event: StoreEvent) => void>();
    /** 本窗口的保存形成的身份链：地址 → 旧令牌 → 新令牌。 */
    const chains = new Map<string, Map<string, string>>();
    let nextId = 0;
    let disposed = false;

    const emit = (event: StoreEvent): void => {
        for (const listener of [...listeners]) {
            try {
                listener(event);
            } catch (error) {
                options.report(error);
            }
        }
    };

    const entryOf = (document: TextDocument): Entry | null => {
        for (const entry of entries.values()) if (entry.document === document) return entry;
        return null;
    };

    const isDirty = (entry: Entry): boolean => entry.saved.value !== null && entry.text.value !== entry.saved.value;

    const watchFor = (address: string): Watch => {
        const of = unitOf(address);
        if (of === null) return unwatched;
        const {unit, key} = of;
        const existing = watches.get(key);
        if (existing !== undefined) return existing;
        let markReady = (): void => undefined;
        const ready = new Promise<void>((resolve) => {
            markReady = resolve;
        });
        const watch: Watch = {ready, release: () => undefined, ended: null, live: false};
        watches.set(key, watch);
        let first = true;
        (watch as {release: () => void}).release = files.watch(unit, (message) => {
            if (disposed) return;
            // 一上来就结束（方案已撤回、挂载点不在）不会再有 `ready`，也不是“监视停了”：放行等着的读取，读到的失败码
            // （`unknown-scheme`、`not-found`）按“不存在”显示，不停在加载中；摘掉这条记录，之后再打开这个单位时重新订。
            if (message.kind === "ended" && first) {
                first = false;
                markReady();
                if (watches.get(key) === watch) watches.delete(key);
                return;
            }
            if (message.kind === "ready" && first) {
                first = false;
                watch.live = true;
                markReady();
                // 字节引用不等订阅就绪：控件先取了一次，订阅建好之前的变化没有事件。就绪时让持有字节引用的条目再取一次（同时
                // 有文本引用的也算：文本随就绪读到新正文，字节不会跟着变）。
                for (const entry of entries.values()) if (entry.refs > entry.textRefs && unitOf(entry.address)?.key === key) entry.version.value += 1;
                return;
            }
            onMessage(unit, key, watch, message);
        });
        return watch;
    };

    /** 换一条新订阅：旧的放手，这个单位的条目清掉结束标记、重读（重读先等新订阅就绪）。 */
    const resubscribe = (key: string, old: Watch, affected: readonly Entry[]): void => {
        old.release();
        if (watches.get(key) === old) watches.delete(key);
        const first = affected[0];
        if (first === undefined) return;
        watchFor(first.address);
        for (const entry of affected) {
            entry.ended.value = null;
            recheck(entry);
        }
    };

    /**
     * 挂载点上没有条目了就撤掉它的订阅：挂载点的个数随浏览过的会话增长，每条订阅在服务端是一个递归监视。本地方案只有两个根，
     * 订阅一直留着。
     */
    const releaseUnused = (address: string): void => {
        const of = unitOf(address);
        if (of === null || of.unit.kind !== "mounted") return;
        if ([...entries.values()].some((entry) => unitOf(entry.address)?.key === of.key)) return;
        const watch = watches.get(of.key);
        if (watch === undefined) return;
        watches.delete(of.key);
        watch.release();
    };

    const onMessage = (unit: WatchUnit, key: string, watch: Watch, message: WatchMessage): void => {
        const inScheme = (): Entry[] => [...entries.values()].filter((entry) => unitOf(entry.address)?.key === key);
        // 事件路径都相对方案根（挂载方案的带挂载点名）。
        const scheme = unit.scheme;
        switch (message.kind) {
            case "ready":
            case "resync":
                for (const entry of inScheme()) recheck(entry);
                return;
            case "ended":
                // 挂载点的目录被换掉、监视目录没了：服务端已摘下旧挂载点，重订一条新的、条目重读（计划由客户端重订）。只重订就绪过的
                // 订阅：建立阶段就结束的（容器不可用）再订还是结束，不重试免得打转。
                if (unit.kind === "mounted" && RESUBSCRIBE.has(message.reason) && watch.live) {
                    resubscribe(key, watch, inScheme());
                    return;
                }
                watch.ended = message.reason;
                for (const entry of inScheme()) entry.ended.value = message.reason;
                return;
            case "batch":
                for (const event of message.events) {
                    const address = `${scheme}://${event.path}`;
                    if (event.type === "renamed") {
                        rebind(`${scheme}://${event.from}`, address);
                        continue;
                    }
                    for (const entry of inScheme()) {
                        const touched = event.type === "deleted" ? isWithin(entry.address, address) : entry.address === address;
                        if (!touched) continue;
                        // 只有字节引用的条目不读正文，事件本身就是全部消息：删除标为已删除，别的变化（含删除后又出现）回到就绪。
                        if (entry.textRefs === 0) entry.status.value = event.type === "deleted" ? "deleted" : "ready";
                        recheck(entry);
                    }
                }
        }
    };

    /** 读一次磁盘并按接纳规则应用；读取在途时只记下要再读。 */
    const recheck = (entry: Entry): void => {
        if (entry.closed || disposed) return;
        entry.version.value += 1;
        if (entry.textRefs === 0) return;
        if (entry.reading) {
            entry.reread = true;
            return;
        }
        void read(entry);
    };

    const read = async (entry: Entry): Promise<void> => {
        entry.reading = true;
        try {
            await watchFor(entry.address).ready;
            for (;;) {
                entry.reread = false;
                const address = entry.address;
                const revision = entry.revision.value;
                const result = await files.read(address);
                if (entry.closed || disposed) return;
                // 读取期间最后一个文本标签关了：不再需要正文。
                if (entry.textRefs === 0) return;
                // 读取期间改名了或又有变化：这份结果已经过时，再读一次。
                if (entry.reread || entry.address !== address) continue;
                await apply(entry, result, revision);
                if (!entry.reread) return;
            }
        } catch (error) {
            options.report(error);
        } finally {
            entry.reading = false;
        }
    };

    const apply = async (entry: Entry, result: Awaited<ReturnType<FilesService["read"]>>, revisionAtStart: number): Promise<void> => {
        const status = entry.status.value;
        if (!result.ok) {
            // 方案不在（撤回了，或窗口刚加载时恢复的标签指向已不注册的方案）按文件不存在显示，不抛错。
            if (result.code === "not-found" || result.code === "unknown-scheme") {
                if (status === "loading" || status === "failed") {
                    entry.failure.value = {code: result.code, detail: result.detail};
                    entry.status.value = "failed";
                } else {
                    entry.status.value = "deleted";
                }
                return;
            }
            if (status === "loading" || status === "failed") {
                entry.failure.value = {code: result.code, detail: result.detail};
                entry.status.value = "failed";
            }
            // 已打开的文档读不到（断线之类）：保持原样，下一次变化或 resync 再核对。
            return;
        }
        const {text, baseline} = result.value;
        if (status === "loading" || status === "failed") {
            adopt(entry, text, baseline);
            entry.failure.value = null;
            entry.status.value = "ready";
            return;
        }
        if (status === "deleted") {
            // 文件又出现了：不 dirty 就用磁盘的；dirty 时保留正文，基线不动，下一次保存得到冲突。
            entry.status.value = "ready";
            if (!isDirty(entry) && entry.candidates.value.size === 0) adopt(entry, text, baseline);
            else entry.diskChanged.value = true;
            return;
        }
        const uncertain = entry.uncertain;
        if (uncertain !== null) {
            entry.uncertain = null;
            if (baseline.hash === (await uncertain.hash)) {
                entry.baseline = baseline;
                entry.saved.value = uncertain.text;
                entry.saveProblem.value = null;
                return;
            }
            // 核对完了、那次写入没有落盘：不再是“结果未知”，是一次失败，组顶部说明并给“重试保存”（输出 14）。
            if (entry.saveProblem.value?.code === "unknown-outcome") entry.saveProblem.value = {code: "not-written", detail: ""};
        }
        if (baseline.hash === entry.baseline?.hash) return;
        // 视图里可能还有没交出的输入（控件有输入延迟）：先结算，再按 dirty 决定换不换正文。正在组字的那个不动，它交出时自己合并。
        flush(entry, "settled");
        const inflight = entry.inflight.value;
        if (inflight !== null && baseline.hash === (await inflight.hash)) return;
        if (entry.closed) return;
        const quiet = !isDirty(entry) && entry.inflight.value === null && entry.pending.value === null && entry.candidates.value.size === 0 && entry.conflict.value === null && entry.revision.value === revisionAtStart;
        if (quiet) adopt(entry, text, baseline);
        // 保存在途时不并：它回来会带着冲突，那时按最新的磁盘内容并（`saveNow`）。
        else if (entry.inflight.value !== null || entry.conflict.value !== null || !absorb(entry, text, baseline)) entry.diskChanged.value = true;
    };

    /** 按段合并；撞在一起、而那边只是在末尾接了登记过的一截时，先并别的，再把它接回末尾。 */
    const mergeOf = (entry: Entry, base: string, mine: string, theirs: string): string | null => {
        const merged = mergeParagraphs(base, mine, theirs);
        const {appended} = entry;
        if (merged !== null || appended === null) return merged;
        const bare = appended.lift(theirs);
        if (bare === null) return null;
        const without = mergeParagraphs(base, mine, bare.trimEnd() === base.trimEnd() ? base : bare);
        return without === null ? null : appended.land(without);
    };

    /**
     * 磁盘与正文都改过、改的不是同一段：并成一份，基线与已保存的正文换成磁盘的，正文仍是 dirty 的。并不了、或有未裁决输入（它整份替换
     * 正文，并进来的修改会被它一起换掉）时什么也不动，返回假。
     */
    const absorb = (entry: Entry, disk: string, baseline: Baseline): boolean => {
        const saved = entry.saved.value;
        if (saved === null || entry.status.value !== "ready" || entry.candidates.value.size > 0) return false;
        const merged = mergeOf(entry, saved, entry.text.value, disk);
        if (merged === null) return false;
        entry.baseline = baseline;
        entry.saved.value = disk;
        entry.diskChanged.value = false;
        entry.conflict.value = null;
        entry.saveProblem.value = null;
        if (merged !== entry.text.value) {
            entry.text.value = merged;
            entry.revision.value += 1;
        }
        return true;
    };

    /**
     * 换成磁盘内容：正文、已保存的正文与基线一起，修订前进让视图更新。之前失败的那次保存不再相关（正文已经是磁盘上的）：
     * 留着它，重新载入之后组顶部还会写“保存失败”。
     */
    const adopt = (entry: Entry, text: string, baseline: Baseline): void => {
        entry.saveProblem.value = null;
        entry.baseline = baseline;
        entry.saved.value = text;
        entry.text.value = text;
        entry.revision.value += 1;
        entry.diskChanged.value = false;
        entry.conflict.value = null;
    };

    const create = (address: string): Entry => {
        nextId += 1;
        const target = shallowRef<DocumentTarget>({workspaceKey: options.workspaceKey, generation: options.generation, documentId: String(nextId), path: address});
        const status = ref<DocumentStatus>("loading");
        const text = ref("");
        const saved = ref<string | null>(null);
        const candidates = shallowRef(new Map<string, string>());
        const blocked = shallowRef(new Map<string, BlockedInput>());
        const inflight = ref<{readonly text: string; readonly hash: Promise<string>} | null>(null);
        const pending = shallowRef<Promise<SaveResult> | null>(null);
        const ended = ref<string | null>(watches.get(unitOf(address)?.key ?? "")?.ended ?? null);
        const conflict = ref<Baseline | null>(null);
        const version = ref(0);
        const textual = ref(false);
        const document: TextDocument = {
            target,
            status,
            failure: ref(null),
            text,
            revision: ref(0),
            dirty: computed(() => saved.value !== null && text.value !== saved.value),
            saving: computed(() => inflight.value !== null || pending.value !== null),
            conflict,
            diskChanged: ref(false),
            ended,
            saveProblem: ref(null),
            unresolved: computed(() => [...candidates.value.keys()]),
            blocked,
            // 外部删除后只读（输出 18）：dirty 的正文仍可保存重建，那是保存的事，不是继续输入。
            // 只剩字节引用的条目没有正文可改（输出 41）。
            writable: computed(() => status.value === "ready" && ended.value === null && textual.value),
            version,
        };
        const entry: Entry = {
            address,
            refs: 0,
            textRefs: 0,
            textual,
            version,
            closed: false,
            document,
            target,
            status,
            failure: document.failure as Ref<DocumentProblem | null>,
            text,
            revision: document.revision as Ref<number>,
            saved,
            appended: null,
            baseline: null,
            conflict,
            diskChanged: document.diskChanged as Ref<boolean>,
            ended,
            saveProblem: document.saveProblem as Ref<DocumentProblem | null>,
            candidates,
            blocked,
            flushers: new Map(),
            composeWaiters: [],
            hurry: false,
            uncertain: null,
            overwrite: null,
            inflight,
            pending,
            queue: Promise.resolve(),
            reading: false,
            reread: false,
            leases: 0,
            leaseWaiters: [],
        };
        return entry;
    };

    /** 开始为文本引用读正文；订阅已结束时直接失败（与第一次打开同一表现）。 */
    const startText = (entry: Entry): void => {
        if (entry.ended.value !== null) {
            entry.failure.value = {code: "ended", detail: entry.ended.value};
            entry.status.value = "failed";
            return;
        }
        if (entry.saved.value === null) entry.status.value = "loading";
        if (entry.reading) entry.reread = true;
        else void read(entry);
    };

    /** 不再有文本引用：正文、基线与正文相关的标记都清掉，状态回到“就绪、没有正文”（已删除的保持）。 */
    const stopText = (entry: Entry): void => {
        entry.text.value = "";
        entry.saved.value = null;
        entry.baseline = null;
        entry.revision.value += 1;
        entry.candidates.value = new Map();
        entry.blocked.value = new Map();
        entry.conflict.value = null;
        entry.diskChanged.value = false;
        entry.saveProblem.value = null;
        entry.failure.value = null;
        entry.uncertain = null;
        if (entry.status.value !== "deleted") entry.status.value = "ready";
    };

    /** 这个视图的输入已经在正文里了（或被丢弃了）：它之前的未裁决输入不再算数。 */
    const settleCandidate = (entry: Entry, token: string): void => {
        if (!entry.candidates.value.has(token)) return;
        const candidates = new Map(entry.candidates.value);
        candidates.delete(token);
        entry.candidates.value = candidates;
    };

    const unblockEntry = (entry: Entry, token: string): void => {
        if (!entry.blocked.value.has(token)) return;
        const blocked = new Map(entry.blocked.value);
        blocked.delete(token);
        entry.blocked.value = blocked;
    };

    const drop = (entry: Entry): void => {
        if (entries.get(entry.address) === entry) entries.delete(entry.address);
        entry.closed = true;
        entry.flushers.clear();
        wake(entry);
        releaseUnused(entry.address);
    };

    /** 需要结算的文档：关掉它会丢东西。 */
    const holdsWork = (entry: Entry): boolean => isDirty(entry) || entry.candidates.value.size > 0 || entry.blocked.value.size > 0 || entry.inflight.value !== null || entry.pending.value !== null || entry.conflict.value !== null;

    /**
     * 改名或移动：from 之下的文档改到新地址。目标地址上已经有一份文档时（磁盘上没有这个文件，它是外部删除后保留着的，
     * 或还没读到），地址只能归一份：那份文档要结算时它留在原地并核对磁盘（会看到文件又出现了），移过来的这份留在旧
     * 地址、标为已删除，两份正文都不丢；不用结算时关掉它，移过来的这份照常改地址。已经标为已删除的文本到了新地址重新核对磁盘。
     */
    const rebind = (from: string, to: string): void => {
        if (from === to) return;
        const candidates = [...entries.values()].filter((entry) => isWithin(entry.address, from));
        const movedSet = new Set(candidates);
        const kept: Entry[] = [];
        const displaced: Entry[] = [];
        for (const entry of candidates) {
            const occupant = entries.get(rebase(entry.address, from, to));
            if (occupant === undefined || movedSet.has(occupant)) continue;
            if (holdsWork(occupant)) kept.push(entry);
            else displaced.push(occupant);
        }
        if (displaced.length > 0) {
            for (const entry of displaced) drop(entry);
            emit({kind: "closed", addresses: displaced.map((entry) => entry.address)});
        }
        for (const entry of kept) {
            entry.status.value = "deleted";
            const occupant = entries.get(rebase(entry.address, from, to));
            if (occupant !== undefined) recheck(occupant);
        }
        const moved = candidates.filter((entry) => !kept.includes(entry));
        for (const entry of moved) entries.delete(entry.address);
        for (const entry of moved) {
            const next = rebase(entry.address, from, to);
            const chain = chains.get(entry.address);
            if (chain !== undefined) {
                chains.delete(entry.address);
                chains.set(next, chain);
            }
            entry.address = next;
            entry.target.value = {...entry.target.value, path: next};
            entries.set(next, entry);
            // 移动的消息可能晚于磁盘的变化：别的写入方直接在磁盘上改名时，监视先报旧文件删了、新文件出现，那时还没有条目在新地址上，
            // 等租约结束才改过来的这份已经标成“已删除”，没有别的事件会让它回到可写。
            if (entry.status.value === "deleted") recheck(entry);
        }
        if (moved.length > 0) emit({kind: "rebound", from, to, kept: kept.map((entry) => entry.address)});
    };

    /** `settled`：跳过正在组字的视图。 */
    const flush = (entry: Entry, which: "all" | "settled" = "all"): void => {
        for (const [settle, {composing}] of [...entry.flushers]) {
            if (which === "settled" && composing?.value === true) continue;
            try {
                settle();
            } catch (error) {
                options.report(error);
            }
        }
    };

    const waitForLeases = async (entry: Entry): Promise<void> => {
        while (entry.leases > 0) await new Promise<void>((resolve) => entry.leaseWaiters.push(resolve));
    };

    const isComposing = (entry: Entry): boolean => [...entry.flushers.values()].some(({composing}) => composing?.value === true);
    const wake = (entry: Entry): void => {
        for (const resume of entry.composeWaiters.splice(0)) resume();
    };

    const save = (entry: Entry, now = false): Promise<SaveResult> => {
        if (now) {
            entry.hurry = true;
            wake(entry);
        }
        if (entry.pending.value !== null) return entry.pending.value;
        const run = entry.queue.then(async (): Promise<SaveResult> => {
            // 等租约时可能又开始组字，等上屏时可能又来了租约：两样都没有了才往下走。
            while (entry.leases > 0 || (!entry.hurry && !entry.closed && isComposing(entry))) {
                await waitForLeases(entry);
                if (!entry.hurry && !entry.closed && isComposing(entry)) await new Promise<void>((resolve) => entry.composeWaiters.push(resolve));
            }
            entry.hurry = false;
            entry.pending.value = null;
            return saveNow(entry);
        });
        entry.pending.value = run;
        entry.queue = run.catch((error: unknown) => options.report(error));
        return run;
    };

    const saveNow = async (entry: Entry): Promise<SaveResult> => {
        const overwrite = entry.overwrite;
        entry.overwrite = null;
        if (entry.closed) return {ok: false, code: "closed"};
        flush(entry);
        if (entry.candidates.value.size > 0) return {ok: false, code: "unresolved"};
        if (entry.blocked.value.size > 0) return {ok: false, code: "unrepresentable"};
        if (entry.conflict.value !== null && overwrite === null) return {ok: false, code: "conflict"};
        if (entry.ended.value !== null) return {ok: false, code: "ended", detail: entry.ended.value};
        const status = entry.status.value;
        if (status === "loading" || status === "failed") return {ok: false, code: "not-ready"};
        // 覆盖时正文可能已改回旧的已保存正文（不 dirty），磁盘却是别人的版本：照样写。
        if (status !== "deleted" && !isDirty(entry) && overwrite === null) return {ok: true};
        const address = entry.address;
        try {
            let snapshot = {text: entry.text.value, hash: textHash(entry.text.value)};
            entry.inflight.value = snapshot;
            let baseline = overwrite ?? entry.baseline;
            if (status === "deleted") {
                const created = await files.create(address, "file");
                if (!created.ok) return failed(entry, created.code === "conflict" ? "exists" : created.code, created.detail);
                // 排他新建的是空文件：以空正文为基线写入；写入失败时如实记下“已有一个空文件”。
                baseline = {hash: EMPTY_HASH};
                entry.baseline = baseline;
                entry.saved.value = "";
                entry.status.value = "ready";
            }
            if (baseline === null) return {ok: false, code: "not-ready"};
            let result = await files.write(address, snapshot.text, baseline);
            // 磁盘已被别处改过，改的不是同一段就并好再写。用户选了“覆盖磁盘版本”的不并。
            for (let attempt = 0; attempt < MERGE_ATTEMPTS && overwrite === null && !result.ok && result.code === "conflict"; attempt += 1) {
                const disk = await files.read(address);
                if (entry.closed) return {ok: false, code: "closed"};
                if (!disk.ok || entry.address !== address || !absorb(entry, disk.value.text, disk.value.baseline)) break;
                // 并完与磁盘相同：没有要写的了。
                if (!isDirty(entry)) return {ok: true};
                snapshot = {text: entry.text.value, hash: textHash(entry.text.value)};
                entry.inflight.value = snapshot;
                result = await files.write(address, snapshot.text, disk.value.baseline);
            }
            if (result.ok) {
                entry.baseline = result.value.baseline;
                entry.saved.value = snapshot.text;
                entry.conflict.value = null;
                entry.diskChanged.value = false;
                entry.saveProblem.value = null;
                const identity = result.value.identity;
                if (identity !== undefined) {
                    const chain = chains.get(entry.address) ?? new Map<string, string>();
                    chain.set(identity.before, identity.after);
                    chains.set(entry.address, chain);
                }
                return {ok: true};
            }
            if (result.code === "conflict") {
                entry.conflict.value = result.current ?? null;
                return {ok: false, code: "conflict"};
            }
            if (result.code === "unknown-outcome") {
                // 写可能已经落盘：记下快照，下一次核对（马上读一次，读不到就等重连后的 resync）读到它的哈希即为已保存。
                entry.uncertain = snapshot;
                recheck(entry);
            }
            return failed(entry, result.code, result.detail);
        } finally {
            entry.inflight.value = null;
        }
    };

    const failed = (entry: Entry, code: SaveCode, detail: string): SaveResult => {
        entry.saveProblem.value = {code, detail};
        return {ok: false, code, detail};
    };

    const settleState = (entry: Entry): SettleState | null => {
        // 写不出优先：它连“先保存”都不能（复制询问按它去掉“先保存再复制”），未裁决输入还能先裁决再保存。
        if (entry.blocked.value.size > 0) return "unrepresentable";
        if (entry.candidates.value.size > 0) return "unresolved";
        if (entry.conflict.value !== null) return "conflict";
        if (entry.inflight.value !== null || entry.pending.value !== null) return "saving";
        return isDirty(entry) ? "dirty" : null;
    };

    const within = (addresses: ReadonlyArray<string>): Entry[] => [...entries.values()].filter((entry) => addresses.some((address) => isWithin(entry.address, address)));

    const coordinator: DocumentCoordinator = {
        affected: (addresses) => within(addresses).flatMap((entry): AffectedDocument[] => {
            const state = settleState(entry);
            return state === null ? [] : [{address: entry.address, state}];
        }),
        begin: async (addresses): Promise<LeaseResult> => {
            for (const entry of within(addresses)) flush(entry);
            // 等在途与排队的保存都结束。等一份的时候另一份可能开始保存，所以每次等完都整体重查；全部空闲的那一刻同步
            // 加租约，中间不让出执行权，之后的保存等租约结束。
            let affected = within(addresses);
            for (;;) {
                const busy = affected.find((entry) => entry.inflight.value !== null || entry.pending.value !== null);
                if (busy === undefined) break;
                await busy.queue;
                affected = within(addresses);
            }
            const blocked = affected.flatMap((entry): AffectedDocument[] => {
                const state = settleState(entry);
                return state === "unresolved" || state === "unrepresentable" || state === "conflict" ? [{address: entry.address, state}] : [];
            });
            if (blocked.length > 0) return {ok: false, reason: "blocked", documents: blocked};
            for (const entry of affected) entry.leases += 1;
            let ended = false;
            const lease: DocumentLease = {
                end: (result) => {
                    if (ended || result.kind === "unknown") return;
                    ended = true;
                    for (const moved of result.moved ?? []) rebind(moved.from, moved.to);
                    for (const entry of affected) {
                        entry.leases -= 1;
                        if (entry.leases === 0) for (const resume of entry.leaseWaiters.splice(0)) resume();
                    }
                },
            };
            return {ok: true, lease};
        },
        save: async (addresses) => {
            const results = [];
            for (const entry of within(addresses)) {
                // 先结算视图输入再看要不要保存：控件的输入延迟里可能还有没交出的修改。
                flush(entry);
                if (!isDirty(entry) && entry.candidates.value.size === 0 && entry.blocked.value.size === 0 && entry.conflict.value === null) continue;
                const result = await save(entry);
                results.push(result.ok ? {address: entry.address, ok: true} : {address: entry.address, ok: false, code: result.code, reason: saveFailureText(result.code), ...(result.detail === undefined ? {} : {detail: result.detail})});
            }
            return results;
        },
        appending: (address, appended) => {
            const entry = entries.get(address);
            if (entry === undefined) return () => undefined;
            entry.appended = appended;
            return () => {
                if (entry.appended === appended) entry.appended = null;
            };
        },
        translate: (address, token) => {
            const chain = chains.get(address);
            let current = token;
            const seen = new Set<string>();
            while (chain?.has(current) === true && !seen.has(current)) {
                seen.add(current);
                current = chain.get(current) as string;
            }
            return current;
        },
        close: (addresses) => {
            const closed = within(addresses);
            for (const entry of closed) drop(entry);
            if (closed.length > 0) emit({kind: "closed", addresses: closed.map((entry) => entry.address)});
        },
        snapshots: (addresses) => {
            const selected = addresses === undefined ? [...entries.values()] : within(addresses);
            const result: EditorDocumentSnapshot[] = [];
            for (const entry of selected) {
                if (entry.closed || entry.textRefs === 0) continue;
                const status = entry.status.value;
                if (status !== "ready" && status !== "deleted") continue;
                flush(entry);
                const state = settleState(entry);
                const target = entry.target.value;
                result.push({
                    address: entry.address,
                    workspaceKey: target.workspaceKey,
                    generation: target.generation,
                    documentId: target.documentId,
                    revision: entry.revision.value,
                    baselineHash: entry.baseline?.hash ?? null,
                    text: entry.text.value,
                    dirty: isDirty(entry),
                    state: state ?? "clean",
                });
            }
            return result;
        },
    };

    const live = (document: TextDocument): Entry => {
        const entry = entryOf(document);
        if (entry === null) throw new RangeError(`Document ${document.target.value.path} is closed`);
        return entry;
    };

    return {
        acquire: (address, acquireOptions = {}) => {
            fileAddressOf(address);
            const text = acquireOptions.text !== false;
            let entry = entries.get(address);
            if (entry === undefined) {
                entry = create(address);
                entries.set(address, entry);
                // 字节引用不读正文，也不等订阅：条目一建好就是就绪（控件自己读字节、自己报失败）。订阅照样建，变化才进得来。
                const watch = watchFor(address);
                if (!text) entry.status.value = "ready";
                if (watch.ended !== null) entry.ended.value = watch.ended;
            }
            if (text) {
                entry.textRefs += 1;
                entry.textual.value = true;
                // 第一个文本引用：开始读正文。只有字节引用时条目是“就绪、没有正文”，这里回到加载中。
                if (entry.textRefs === 1) startText(entry);
            }
            entry.refs += 1;
            const held = entry;
            let released = false;
            return {
                document: held.document,
                release: () => {
                    if (released) return;
                    released = true;
                    held.refs -= 1;
                    if (text) {
                        held.textRefs -= 1;
                        held.textual.value = held.textRefs > 0;
                        // 最后一个文本标签关了、还有字节标签：正文已在关闭前结算（输出 4），丢掉它，回到只按字节的条目。在途或排队
                        // 的保存回来时还要写基线与已保存的正文（关闭时选了“不保存”，保存也可能已经在路上）：排在它们后面丢，
                        // 期间又来了文本引用就不丢。
                        if (held.textRefs === 0 && held.refs > 0) {
                            held.queue = held.queue.then(() => {
                                if (held.textRefs === 0 && !held.closed) stopText(held);
                            });
                        }
                    }
                    if (held.refs <= 0) drop(held);
                },
            };
        },
        get: (address) => entries.get(address)?.document ?? null,
        commit: (document, token, baseRevision, text, baseText) => {
            const entry = entryOf(document);
            // 订阅结束只挡保存，不挡输入进入正文：结束之前敲下、还没交出的输入要能抢救（输出 22）。
            const status = entry?.status.value;
            if (entry === null || entry.textRefs === 0 || (status !== "ready" && status !== "deleted")) return {status: "stale"};
            // 这个视图写得出了、输入交了出来（成为正文或未裁决输入）：不再写不出。
            unblockEntry(entry, token);
            const revision = entry.revision.value;
            if (text === entry.text.value) {
                settleCandidate(entry, token);
                return {status: "accepted", revision};
            }
            if (baseRevision === revision) {
                settleCandidate(entry, token);
                entry.text.value = text;
                entry.revision.value = revision + 1;
                // 改回了已保存的正文：上次保存的失败不再相关，留着它组顶部还写“保存失败”，“重试保存”也无事可做。
                if (!isDirty(entry)) entry.saveProblem.value = null;
                return {status: "accepted", revision: revision + 1};
            }
            const merged = baseText === undefined ? null : mergeOf(entry, baseText, text, entry.text.value);
            if (merged !== null) {
                settleCandidate(entry, token);
                if (merged === entry.text.value) return {status: "merged", revision};
                entry.text.value = merged;
                entry.revision.value = revision + 1;
                if (!isDirty(entry)) entry.saveProblem.value = null;
                return {status: "merged", revision: revision + 1};
            }
            const candidates = new Map(entry.candidates.value);
            candidates.set(token, text);
            entry.candidates.value = candidates;
            return {status: "conflict", revision};
        },
        resolve: (document, token, choice) => {
            const entry = live(document);
            const candidate = entry.candidates.value.get(token);
            if (candidate === undefined) return;
            settleCandidate(entry, token);
            if (choice === "keep-view" && candidate !== entry.text.value) {
                entry.text.value = candidate;
                entry.revision.value += 1;
            }
        },
        discardInput: (document, token) => {
            const entry = entryOf(document);
            if (entry === null) return;
            unblockEntry(entry, token);
            settleCandidate(entry, token);
        },
        block: (document, token, input) => {
            const entry = entryOf(document);
            if (entry === null || entry.textRefs === 0) return;
            // 这个视图之前的未裁决输入是它更早的内容，屏幕上的已经比它新、又写不出：两份不并存，丢掉旧的，只剩“写不出”
            // （组顶部给写不出的提示，“采用当前正文”一次丢掉这个视图的输入）。
            settleCandidate(entry, token);
            entry.blocked.value = new Map(entry.blocked.value).set(token, input);
        },
        unblock: (document, token) => {
            const entry = entryOf(document);
            if (entry !== null) unblockEntry(entry, token);
        },
        attachView: (document, settle, pending, composing) => {
            const entry = live(document);
            entry.flushers.set(settle, {pending, composing});
            const stop = composing === undefined ? null : watchRef(composing, (value) => {
                if (!value) wake(entry);
            });
            return () => {
                stop?.();
                entry.flushers.delete(settle);
                wake(entry);
            };
        },
        pending: (document) => {
            const entry = entryOf(document);
            if (entry === null) return false;
            for (const {pending} of entry.flushers.values()) {
                if (pending?.() === true) return true;
            }
            return false;
        },
        composing: (document) => {
            const entry = entryOf(document);
            return entry !== null && isComposing(entry);
        },
        settle: (document) => {
            const entry = entryOf(document);
            if (entry !== null) flush(entry);
        },
        save: (document, how) => save(live(document), how?.now === true),
        revert: async (document) => {
            const entry = live(document);
            const result = await files.read(entry.address);
            if (entry.closed) return;
            if (!result.ok) {
                if (result.code === "not-found") entry.status.value = "deleted";
                return;
            }
            entry.candidates.value = new Map();
            // 写不出不随之解除（输出 61）：那些视图的输入从没进过正文，重新载入丢不掉它们；视图保留自己的内容，由用户在那一组
            // 定位修改或采用当前正文。
            entry.status.value = "ready";
            adopt(entry, result.value.text, result.value.baseline);
        },
        overwrite: async (document) => {
            const entry = live(document);
            const current = entry.conflict.value;
            if (current === null) return save(entry);
            // 以磁盘的当前基线写入；成功之后才推进基线、清掉冲突，失败时冲突与正文都保持。
            entry.overwrite = current;
            return save(entry);
        },
        retry: (document) => {
            const entry = live(document);
            if (entry.status.value !== "failed") return;
            entry.status.value = "loading";
            void read(entry);
        },
        coordinator,
        rescue: () => {
            const found: Array<{path: string; text: string; note?: DisplayText}> = [];
            for (const entry of entries.values()) {
                flush(entry);
                if (isDirty(entry)) found.push({path: entry.address, text: entry.text.value});
                for (const candidate of entry.candidates.value.values()) found.push({path: entry.address, text: candidate});
                for (const input of entry.blocked.value.values()) found.push({path: entry.address, text: input.fallback, note: LOST_FORMAT});
            }
            return found;
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        dispose: () => {
            if (disposed) return;
            disposed = true;
            for (const watch of watches.values()) watch.release();
            watches.clear();
            for (const entry of [...entries.values()]) drop(entry);
            listeners.clear();
        },
    };
}
