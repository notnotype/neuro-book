/**
 * 一个 Markdown 控件此刻这份文档的标记调度（docs/specs/workbench/prose-marks.md 的“状态与转换”）。
 *
 * 结果按段落节点记（`WeakMap<节点, 命中>`）：ProseMirror 的节点不可变，没改过的段落在新文档里还是同一个对象，改过的一定是新对象。
 * 所以“哪些段要重算”就是“哪些节点没有结果”，迟到的结果也不会画错：它记在旧节点上，旧节点已经不在文档里。
 *
 * 每一类各跑各的：`open` 一次，然后一批一批 `scan`，同时至多一个请求。画上去只有 `#flush` 一处，输入法选字时不画也不算。
 */

import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {ANNOTATION_TONES} from "../../../shared/annotations";
import type {AnnotationHit, AnnotationProvider, AnnotationResult} from "../../contracts";
import {blockText, proseBlocks} from "./blocks";
import type {ProseBlock} from "./blocks";
import type {ActiveAnnotation, AnnotationReport} from "./catalog";
import {clearAnnotations, paintAnnotations, settleAnnotations} from "./paint";
import type {PaintedHit, PaintStyle} from "./paint";

/** 停手这么久就重算；一直在打字时最多隔 `INPUT_MAX_MS` 也算一次。 */
export const INPUT_IDLE_MS = 60;
export const INPUT_MAX_MS = 200;
export const SCAN_TIMEOUT_MS = 250;
export const OPEN_TIMEOUT_MS = 2000;
const RETRY_MS = 200;
/** 连着失败这么多次就停下，直到失效通知、开关或换文档。 */
const MAX_FAILURES = 3;
/** 一次请求至多这么多字：整章分几批，先画看得见的。 */
const BATCH_CHARS = 8000;
const MAX_HITS_PER_BLOCK = 2000;
/** 淡入 260ms，放完再摘记号。 */
const SETTLE_MS = 320;

export interface AnnotationSessionOptions {
    readonly clock: RuntimeClock;
    readonly report: AnnotationReport;
    /** 某一类的条数或状态变了。 */
    readonly changed: () => void;
    /** 看得见的正文从哪个文档位置开始；量不出来为 null，从头算。 */
    readonly viewport: () => number | null;
}

/** `waiting`：还没有第一批结果；`empty`：贡献方说没有可标的；`failed`：连着失败，停下了。 */
export type AnnotationStatus = "waiting" | "ready" | "empty" | "failed";

const styleOf = ({declaration}: ActiveAnnotation): PaintStyle => ({channel: declaration.channel, warning: declaration.level === "warning"});

interface Run {
    readonly kind: ActiveAnnotation;
    readonly lifetime: AbortController;
    readonly provider: AnnotationProvider | null;
    unsubscribe: (() => void) | null;
    status: AnnotationStatus;
    /** 每次失效加一，之前发出的请求结果作废。 */
    version: number;
    opened: boolean;
    busy: AbortController | null;
    failures: number;
    cancelRetry: (() => void) | null;
    results: WeakMap<PMNode, ReadonlyArray<PaintedHit>>;
    /** 已经画上去的那一份结果；和 `results` 里的不是同一个数组就要重画。 */
    painted: WeakMap<PMNode, ReadonlyArray<PaintedHit>>;
}

export class AnnotationSession {
    readonly #options: AnnotationSessionOptions;
    #target: {readonly editor: Editor; readonly binding: string; readonly address: string} | null = null;
    #runs = new Map<string, Run>();
    /** 选字中途撤下的类别，选完再清。 */
    readonly #clearing = new Set<string>();
    #cancelInput: (() => void) | null = null;
    #inputSince: number | null = null;
    #cancelSettle: (() => void) | null = null;

    constructor(options: AnnotationSessionOptions) {
        this.#options = options;
    }

    /** 接上一份文档。控件在此之前已经把它的编辑状态换进编辑器。 */
    attach(editor: Editor, binding: string, address: string, kinds: ReadonlyArray<ActiveAnnotation>): void {
        this.detach();
        this.#target = {editor, binding, address};
        // 换回来的编辑状态里不该有标记（`detach` 清过）；从别处带来的也不算数。
        clearAnnotations(editor, null);
        this.use(kinds);
    }

    /** 放开这份文档：在途的作废，画上去的清掉，免得随编辑状态存下、换回来时先闪出旧的。 */
    detach(): void {
        const editor = this.#target?.editor;
        for (const run of this.#runs.values()) this.#stop(run);
        this.#runs = new Map();
        this.#clearing.clear();
        this.#cancelInput?.();
        this.#cancelSettle?.();
        this.#cancelInput = this.#cancelSettle = this.#inputSince = null;
        this.#target = null;
        if (editor !== undefined) clearAnnotations(editor, null);
    }

    /** 换成这几类：少了的当场清掉，多了的开始算，同一份交付还在的不动。 */
    use(kinds: ReadonlyArray<ActiveAnnotation>): void {
        if (this.#target === null) return;
        const next = new Map<string, Run>();
        for (const [id, run] of this.#runs) {
            if (kinds.includes(run.kind)) continue;
            this.#stop(run);
            this.#clearing.add(id);
        }
        for (const kind of kinds) next.set(kind.id, this.#runs.get(kind.id)?.kind === kind ? this.#runs.get(kind.id)! : this.#start(kind));
        this.#runs = next;
        this.#flush();
        this.#options.changed();
    }

    /** 编辑器的每个事务都交来。 */
    transaction(transaction: Transaction): void {
        if (this.#target === null || !transaction.docChanged) return;
        // 挪动段落会把同一个节点对象放到新位置，装饰不会跟着走：动过的地方都当成没画过。
        transaction.mapping.maps.forEach((map, index) => {
            const rest = transaction.mapping.slice(index + 1);
            map.forEach((_from, _to, from, to) => {
                const size = transaction.doc.content.size;
                transaction.doc.nodesBetween(Math.min(rest.map(from, -1), size), Math.min(rest.map(to, 1), size), (node) => {
                    if (!node.isTextblock) return true;
                    for (const run of this.#runs.values()) run.painted.delete(node);
                    return false;
                });
            });
        });
        this.#afterInput();
    }

    /** 输入法选完字：这一拍编辑器的状态可能还没落定，照停手处理。 */
    compositionEnd(): void {
        if (this.#target !== null) this.#afterInput();
    }

    status(kind: string): AnnotationStatus {
        return this.#runs.get(kind)?.status ?? "waiting";
    }

    /** 这份文档里一共标出几处。 */
    count(kind: string): number {
        const run = this.#runs.get(kind);
        if (run === undefined || this.#target === null) return 0;
        return proseBlocks(this.#target.editor.state.doc).reduce((sum, {node}) => sum + (run.results.get(node)?.length ?? 0), 0);
    }

    #start(kind: ActiveAnnotation): Run {
        let provider: AnnotationProvider | null = null;
        try {
            provider = kind.provider();
        } catch (error) {
            this.#options.report(kind.id, "unavailable", `正文标记 ${kind.id} 取不到实现`, error);
        }
        const run: Run = {kind, provider, lifetime: new AbortController(), unsubscribe: null, status: provider === null ? "failed" : "waiting", version: 0, opened: false, busy: null, failures: 0, cancelRetry: null, results: new WeakMap(), painted: new WeakMap()};
        try {
            run.unsubscribe = provider?.onDidInvalidate?.(() => this.#invalidate(run)) ?? null;
        } catch (error) {
            this.#options.report(kind.id, "threw", `正文标记 ${kind.id} 的失效订阅抛错`, error);
        }
        return run;
    }

    #stop(run: Run): void {
        run.lifetime.abort();
        run.busy?.abort();
        run.cancelRetry?.();
        try {
            run.unsubscribe?.();
        } catch (error) {
            this.#options.report(run.kind.id, "threw", `正文标记 ${run.kind.id} 取消失效订阅时抛错`, error);
        }
    }

    /** 依据变了：旧结果全部作废，画着的留到新结果来替换，免得全文闪一下。重新取依据失败到停下时才清掉。 */
    #invalidate(run: Run): void {
        if (run.lifetime.signal.aborted) return;
        run.version += 1;
        run.busy?.abort();
        run.busy = null;
        run.cancelRetry?.();
        run.cancelRetry = null;
        run.opened = false;
        run.failures = 0;
        run.results = new WeakMap();
        if (run.status === "failed") run.status = "waiting";
        this.#flush();
    }

    #afterInput(): void {
        const now = this.#options.clock.now();
        this.#inputSince ??= now;
        this.#cancelInput?.();
        this.#cancelInput = this.#options.clock.schedule(() => {
            this.#cancelInput = null;
            this.#inputSince = null;
            this.#flush();
        }, Math.max(0, Math.min(INPUT_IDLE_MS, this.#inputSince + INPUT_MAX_MS - now)));
    }

    /** 画上已有的结果，再去算还没有的。选字中途什么都不做：动它旁边的元素会打断输入法，选完由 `compositionEnd` 再来。 */
    #flush(): void {
        const target = this.#target;
        if (target === null || target.editor.view.composing) return;
        const {editor} = target;
        for (const id of this.#clearing) clearAnnotations(editor, id);
        this.#clearing.clear();
        const blocks = proseBlocks(editor.state.doc);
        let painted = false;
        for (const run of this.#runs.values()) {
            const due = blocks.flatMap(({node, pos}) => {
                const hits = run.results.get(node);
                return hits === undefined || run.painted.get(node) === hits ? [] : [{node, pos, hits}];
            });
            if (due.length > 0) {
                paintAnnotations(editor, run.kind.id, styleOf(run.kind), due);
                for (const {node, hits} of due) run.painted.set(node, hits);
                painted = true;
            }
            void this.#work(run, blocks);
        }
        if (painted) {
            this.#cancelSettle?.();
            this.#cancelSettle = this.#options.clock.schedule(() => this.#settle(), SETTLE_MS);
            this.#options.changed();
        }
    }

    #settle(): void {
        this.#cancelSettle = null;
        if (this.#target === null) return;
        if (this.#target.editor.view.composing) {
            this.#cancelSettle = this.#options.clock.schedule(() => this.#settle(), SETTLE_MS);
            return;
        }
        settleAnnotations(this.#target.editor);
    }

    async #work(run: Run, blocks: ReadonlyArray<ProseBlock>): Promise<void> {
        const target = this.#target;
        const {provider} = run;
        if (target === null || provider === null || run.busy !== null || run.status === "failed" || run.cancelRetry !== null) return;
        const {binding, address} = target;
        const version = run.version;
        if (!run.opened) {
            const opened = provider.open === undefined
                ? {ok: true as const, value: {status: "ready" as const}}
                : await this.#call(run, OPEN_TIMEOUT_MS, () => provider.open!({binding, address}, run.lifetime.signal));
            if (run.version !== version || run.lifetime.signal.aborted) return;
            if (!opened.ok) return this.#failed(run, opened.code, []);
            run.opened = true;
            run.status = opened.value.status;
            this.#options.changed();
            this.#flush();
            return;
        }
        const batch = this.#batch(run, blocks);
        if (batch.length === 0) return;
        const request = batch.map(({node}, index) => ({key: String(index), text: blockText(node)}));
        const scanned = await this.#call(run, SCAN_TIMEOUT_MS, (signal) => provider.scan({binding, address, blocks: request}, signal));
        if (run.version !== version || run.lifetime.signal.aborted) return;
        if (!scanned.ok) return this.#failed(run, scanned.code, batch.map(({node}) => node));
        run.failures = 0;
        const accepted = this.#accept(run, request, scanned.value);
        batch.forEach(({node}, index) => run.results.set(node, accepted[index]!));
        this.#flush();
    }

    /** 还没有结果的段落，从看得见的地方往后、再绕回开头，凑够一批的字数。 */
    #batch(run: Run, blocks: ReadonlyArray<ProseBlock>): ReadonlyArray<ProseBlock> {
        const missing = blocks.filter(({node}) => !run.results.has(node));
        if (missing.length === 0) return missing;
        const from = missing.length === 1 ? null : this.#options.viewport();
        const first = from === null ? 0 : Math.max(0, missing.findIndex(({node, pos}) => pos + node.nodeSize > from));
        const batch: ProseBlock[] = [];
        let chars = 0;
        for (const block of [...missing.slice(first), ...missing.slice(0, first)]) {
            if (batch.length > 0 && chars + block.node.content.size > BATCH_CHARS) break;
            batch.push(block);
            chars += block.node.content.size;
        }
        return batch;
    }

    async #call<Value>(run: Run, timeout: number, start: (signal: AbortSignal) => Promise<AnnotationResult<Value>>): Promise<AnnotationResult<Value>> {
        const busy = new AbortController();
        run.busy = busy;
        let cancel: () => void = () => undefined;
        try {
            const expired = new Promise<AnnotationResult<Value>>((resolve) => {
                cancel = this.#options.clock.schedule(() => {
                    resolve({ok: false, code: "timeout"});
                    busy.abort();
                }, timeout);
            });
            return await Promise.race([start(busy.signal), expired]);
        } catch (error) {
            this.#options.report(run.kind.id, "threw", `正文标记 ${run.kind.id} 抛错`, error);
            return {ok: false, code: "threw"};
        } finally {
            cancel();
            if (run.busy === busy) run.busy = null;
        }
    }

    /** 这几段原来画的清掉；还没连着失败够次数就过一会儿再试，够了就停下、整类清掉。 */
    #failed(run: Run, code: string, nodes: ReadonlyArray<PMNode>): void {
        run.failures += 1;
        if (run.failures >= MAX_FAILURES) {
            this.#options.report(run.kind.id, code, `正文标记 ${run.kind.id} 连着失败 ${String(MAX_FAILURES)} 次，先停下`);
            run.status = "failed";
            run.results = new WeakMap();
            run.painted = new WeakMap();
            this.#clearing.add(run.kind.id);
            this.#flush();
            this.#options.changed();
            return;
        }
        const target = this.#target;
        if (target !== null && !target.editor.view.composing && nodes.length > 0) {
            const stale = new Set(nodes);
            paintAnnotations(target.editor, run.kind.id, styleOf(run.kind), proseBlocks(target.editor.state.doc).filter(({node}) => stale.has(node)).map(({pos}) => ({pos, hits: []})));
        }
        run.cancelRetry = this.#options.clock.schedule(() => {
            run.cancelRetry = null;
            this.#flush();
        }, RETRY_MS * run.failures);
    }

    /**
     * 逐条核对交来的命中：越界、空的、切开一个字的都丢掉，不让一个写错的插件把画面弄坏。同一段里重叠的留先开始、再留长的；
     * 行下的小字可以重叠（一句话碰到两件事），只去掉说得一样的。
     */
    #accept(run: Run, blocks: ReadonlyArray<{readonly key: string; readonly text: string}>, hits: ReadonlyArray<AnnotationHit>): ReadonlyArray<ReadonlyArray<PaintedHit>> {
        const byKey = new Map(blocks.map(({key}, index) => [key, index]));
        const accepted: PaintedHit[][] = blocks.map(() => []);
        const {channel} = run.kind.declaration;
        const noted = channel === "note";
        let dropped = 0;
        for (const hit of hits) {
            const index = byKey.get(hit.block);
            const text = index === undefined ? "" : blocks[index]!.text;
            const list = index === undefined ? undefined : accepted[index];
            const sound = (channel !== "speech" || hit.to - hit.from >= 2) && Number.isInteger(hit.from) && Number.isInteger(hit.to) && hit.from >= 0 && hit.from < hit.to && hit.to <= text.length && !splitsPair(text, hit.from) && !splitsPair(text, hit.to) && ANNOTATION_TONES.includes(hit.tone) && (!noted || (typeof hit.note?.text === "string" && hit.note.text.trim() !== ""));
            if (list === undefined || !sound || list.length >= MAX_HITS_PER_BLOCK) dropped += 1;
            else list.push({from: hit.from, to: hit.to, tone: hit.tone, ...(typeof hit.detail === "string" ? {detail: hit.detail} : {}), ...(noted ? {note: {text: hit.note!.text.trim(), ...(typeof hit.note!.short === "string" && hit.note!.short.trim() !== "" ? {short: hit.note!.short.trim()} : {}), topics: hit.topics ?? []}} : {})});
        }
        if (dropped > 0) this.#options.report(run.kind.id, "invalid-hit", `正文标记 ${run.kind.id} 交来的命中有 ${String(dropped)} 处不合格，没有画`);
        return accepted.map((list) => {
            let end = 0;
            const said = new Set<string>();
            return list.sort((a, b) => a.from - b.from || b.to - a.to).filter((hit) => {
                if (noted) return !said.has(`${String(hit.from)}\n${hit.note!.text}`) && said.add(`${String(hit.from)}\n${hit.note!.text}`) !== undefined;
                if (hit.from < end) return false;
                end = hit.to;
                return true;
            });
        });
    }
}

/** 这个下标落在一个代理对中间。 */
function splitsPair(text: string, at: number): boolean {
    const before = text.charCodeAt(at - 1);
    const after = text.charCodeAt(at);
    return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}
