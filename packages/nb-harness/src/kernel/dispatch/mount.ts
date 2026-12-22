/**
 * 装上（extensions.md 输出 19–22）：会话打开或新建之后按装配序调用各扩展的 `mount`，全部完成才受理指令。
 *
 * - `mount` 有时限（缺省 30 秒）；超时或抛错写 `extensionFailed{entry: "mount"}`，这个扩展标为失败、不再派发给它，会话照常。
 *   超时之后 `mount` 才返回的，它交回的清理函数在返回之后立刻调一次（runtime.md 输出 129）。
 * - `mount` 里写的是外部事实：每次 `emit`、`set` 是一个写入批。空闲时排进队列立刻写，运行中先放进收件箱，
 *   到下一个边界按到达顺序写（`run/loop.ts` 的边界第 1 步）。
 * - 返回的清理函数在关闭会话时按装配序的逆序调用并等待（同样有时限），之后 `ctx.signal` 触发、`ctx.callback` 包的回调不再调用。
 * - 句柄坏了或会话关了就不再装后面的扩展（session.md 输出 12）：前一个扩展装上时写坏了日志，后面的照样装会让它们
 *   在坏会话上执行。已经装上的照常留到关闭时清理。
 * - 句柄坏的那一刻（`abortAll`，由会话的 broken 监听者在写失败的同一个同步步骤里调用）触发全部扩展的信号，含 `mount`
 *   还没返回的那一个：之后它们的外部写入只写诊断、`ctx.callback` 包的回调不再调用（runtime.md 输出 128）。
 * - 坏会话上撤回（`detach`，runtime.md 输出 129）：不经重新装配，直接摘下、调清理并等待；`mount` 还没返回的不等它，它返回之后
 *   立刻清理、不登记。摘下的不再留在 `#mounted` 里，关闭时的 `unmountAll` 不会再调它的清理，每个清理函数至多调一次。
 */

import type {JsonValue} from "../api/index.js";
import type {Assembled} from "../extension/assemble.js";
import {mountCtx, stateOf, type ViewEnvironment} from "../extension/ctx.js";
import type {EventDraft} from "../state/draft.js";
import {STATE_SET} from "../state/snapshot.js";
import {LogBrokenError, type SessionCore} from "./core.js";
import {writeAndReact, type ReactHost} from "./reactions.js";

export const MOUNT_TIMEOUT_MS = 30_000;

export interface MountHost extends ReactHost {
    /** 有运行在进行（外部事实要等到边界）。 */
    running(): boolean;
    /** 会话已开始关闭（关闭的第一步就为真，比 `core.closed` 早）：不再装后面的扩展。 */
    closing(): boolean;
}

interface Mounted {
    readonly item: Assembled;
    readonly controller: AbortController;
    cleanup: (() => void | Promise<void>) | null;
    /** `mount` 还没返回时已被 `detach` 摘下：返回之后立刻清理，不进 `#mounted`。 */
    detached: boolean;
}

export class Mounts {
    readonly #mounted: Mounted[] = [];
    /** `mount` 已调用、还没返回（或还没等到时限）的扩展。返回之后才进 `#mounted`。 */
    readonly #mounting = new Set<Mounted>();
    /**
     * 进行中的 `mountAll`（只 resolve、不 reject）。装上应当一次只有一个（重新装配先等前一次做完再进队列项），这里仍记全部：
     * 关闭要等的是每一个在途的扩展，漏等一个，它装完之后的清理与信号就没人触发。
     */
    readonly #inFlight = new Set<Promise<void>>();
    /** 进行中的 `detach` 清理（按扩展 id）。同一个扩展再被摘下时等同一个，`unmountAll` 先等它们做完。 */
    readonly #detaching = new Map<string, Promise<void>>();
    /**
     * 已不在 `#mounted` 里、清理还没做完的一批批条目：`unmountAll` 整批取出的，和超过时限之后才返回的 `mount`（它从没登记）。
     * 取出之后句柄才坏的话，`abortAll` 照样触发它们的信号（runtime.md 输出 128）；等撤回的放行（`settled`）也等其中自己那个
     * 扩展清理完，撤回才在清理之后完成（输出 129）；之后的 `unmountAll` 先等它们，关闭不会在清理途中关掉日志。
     * `finished[i]` 在 `entries[i]` 清理完时 resolve（一批按顺序清理，排在后面的要等前面的）。
     */
    readonly #releasing = new Set<{readonly entries: readonly Mounted[]; readonly finished: readonly Promise<void>[]; readonly done: Promise<void>}>();
    constructor(private readonly core: SessionCore, private readonly host: MountHost) {}

    /** 一个外部事实变成写入批：空闲时写，运行中进收件箱。 */
    #external(item: Assembled, write: {emit?: {name: string; data: JsonValue; key?: string}; set?: {slice: string; value: unknown}}): void {
        const {core} = this;
        const id = item.definition.id;
        // 已退役的会话只剩在跑的那次运行的收口要写（runtime.md 输出 145）：收口途中到的照常进收件箱，别的都丢掉。
        const dropRetired = (): void => void core.diagnostics.add({code: "late-result-dropped", extension: id, entry: "mount", subject: "session-retired", message: `${id} wrote an external fact after the session was retired; it is dropped`}, core.head);
        if (core.session.kernel.retired && !this.host.running()) return dropRetired();
        let draft: EventDraft | null = null;
        if (write.emit !== undefined) {
            if (write.emit.key !== undefined && core.hasKey(id, write.emit.key)) return;
            const spec = (item.definition.events as Record<string, {scope: "path" | "session"; kind: "conv" | "ext"; version: number}>)[write.emit.name]!;
            draft = {type: `${id}/${write.emit.name}`, kind: spec.kind, scope: spec.scope, version: spec.version, data: write.emit.data, source: id, ...(write.emit.key === undefined ? {} : {key: write.emit.key})};
        } else if (write.set !== undefined) {
            const scope = (item.definition.state as Record<string, {scope: "path" | "session"}>)[write.set.slice]!.scope;
            if (JSON.stringify(stateOf(core.stateAt(), id)[write.set.slice]) === JSON.stringify(write.set.value)) return;
            draft = {type: `${id}/${STATE_SET}`, kind: "ext", scope, data: {slice: write.set.slice, value: write.set.value as JsonValue}, source: id};
        }
        if (draft === null) return;
        if (this.host.running()) {
            core.inbox.push({drafts: [draft], source: id});
            return;
        }
        const batch = [draft];
        // 排在退役后面的也不写。
        core.queue.run(async () => (core.session.kernel.retired ? dropRetired() : void (await writeAndReact(core, batch, this.host)))).catch((error: unknown) => {
            core.diagnostics.add({code: "handler-threw", extension: id, entry: "mount", message: `${id} wrote an external fact that could not be written`, cause: error}, core.head);
        });
    }

    async mountAll(environment: Omit<ViewEnvironment, "now">): Promise<void> {
        // 先登记再开始：第一个扩展的 mount 在调用 `#mountAll` 的同步段里就开始执行，它同步发起的关闭也要看得到这次装上。
        const done = Promise.withResolvers<void>();
        this.#inFlight.add(done.promise);
        try {
            await this.#mountAll(environment);
        } finally {
            this.#inFlight.delete(done.promise);
            done.resolve();
        }
    }

    /** 有装上在进行。 */
    busy(): boolean {
        return this.#inFlight.size > 0;
    }

    /**
     * 等进行中的装上全部做完。装上在队列项之外跑，正在装的那个扩展还没登记进 `#mounted`：关闭会话在摘下之前等它
     * （runtime.md 输出 53），不等的话 `unmountAll` 看不到它，它的清理与信号就没人触发；重新装配在进队列项之前等它，
     * 否则它的 `unmountAll` 同样漏掉这个扩展，换装配之后还会再装一份。装上失败由发起它的调用方接住，这里只等它结束。
     */
    async idle(): Promise<void> {
        while (this.#inFlight.size > 0) await Promise.all(this.#inFlight);
    }

    async #mountAll(environment: Omit<ViewEnvironment, "now">): Promise<void> {
        const {core} = this;
        for (const item of core.assembly.order) {
            // 每轮都查：前一个扩展装上时写坏了日志（它的外部事实或失败标记写失败），关闭也可能在等它时开始。
            if (core.broken || this.host.closing() || core.closed) break;
            const mount = item.definition.mount as ((ctx: unknown) => unknown) | undefined;
            if (mount === undefined) continue;
            const id = item.definition.id;
            const controller = new AbortController();
            const entry: Mounted = {item, controller, cleanup: null, detached: false};
            const ctx = mountCtx({
                assembly: core.assembly,
                item,
                state: () => core.stateAt(),
                environment,
                resources: this.host.resources,
                session: this.host.session(),
                signal: controller.signal,
                // 看句柄本身，不只看这个扩展的信号：句柄坏时信号逐个触发，还没轮到的扩展这时已经失效（runtime.md 输出 128）。
                stopped: () => controller.signal.aborted || core.broken,
                // 摘下之后（关闭会话、换 Profile）或句柄坏了之后再写的外部事实只写诊断（runtime.md 输出 53、128）。
                external: (write) => {
                    if (core.broken) {
                        core.diagnostics.add({code: "late-result-dropped", extension: id, entry: "mount", subject: "log-broken", message: `${id} wrote an external fact after the session log broke; it is dropped`}, core.head);
                        return;
                    }
                    if (controller.signal.aborted || core.closed) {
                        core.diagnostics.add({code: "late-result-dropped", extension: id, entry: "mount", subject: "after-unmount", message: `${id} wrote an external fact after it was unmounted; it is dropped`}, core.head);
                        return;
                    }
                    this.#external(item, write);
                },
                invalid: (problem) => core.diagnostics.add({code: "handler-invalid-output", extension: id, entry: "mount", message: problem}, core.head),
                callbackFailed: (error) => core.diagnostics.add({code: "handler-threw", extension: id, entry: "mount", message: `a callback of ${id} threw`, cause: error}, core.head),
            });
            const timeout = item.definition.timeoutMs ?? MOUNT_TIMEOUT_MS;
            this.#mounting.add(entry);
            const timerController = new AbortController();
            const timer = core.clock.wait(timeout, timerController.signal).then(() => "timeout" as const, () => "cancelled" as const);
            const work = (async () => {
                try {
                    return {ok: true as const, value: await mount(ctx)};
                } catch (error) {
                    return {ok: false as const, error};
                }
            })();
            const settled = await Promise.race([work, timer]);
            timerController.abort();
            this.#mounting.delete(entry);
            if (settled === "timeout" || settled === "cancelled" || !settled.ok) {
                controller.abort();
                core.failedExtensions.add(id);
                const code = settled === "timeout" || settled === "cancelled" ? "timeout" : "threw";
                if (code === "timeout") this.#cleanupWhenReturned(entry, work);
                // 句柄坏了（mount 期间它自己或别人写坏的）：失败只进诊断，不把 LogBrokenError 抛出 mountAll。会话坏了由调用方
                // 自己看句柄：新建、打开（session.md 输出 12）与换 Profile（runtime.md 输出 38）在装上之后都按 log-broken 交回。
                const persisted = await this.#writeFailure(id, code);
                core.diagnostics.add({code: code === "timeout" ? "mount-timeout" : "mount-failed", extension: id, entry: "mount", params: {timeoutMs: timeout}, message: code === "timeout" ? `mount of ${id} did not finish within ${timeout} ms; the extension is disabled for this session` : `mount of ${id} threw; the extension is disabled for this session`, ...(typeof settled === "object" && !settled.ok ? {cause: settled.error} : {}), persisted}, core.head);
                continue;
            }
            if (typeof settled.value === "function") entry.cleanup = settled.value as () => void | Promise<void>;
            if (entry.detached) {
                // 还没返回时被摘下了（坏会话上撤回）：撤回没等它，这里返回后立刻清理；不登记，关闭时也就不再调。
                await this.#cleanup(entry);
                continue;
            }
            this.#mounted.push(entry);
            // mount 里 emit、set 的外部事实空闲时各排一项写，mount 同步返回时它们可能还没写完（存储有 I/O 延迟）：等写完再进下一轮，
            // 下一轮开头看到的句柄才包含这个扩展写坏的情况。
            await core.queue.drain();
        }
    }

    /**
     * `mount` 超过时限之后才返回（runtime.md 输出 129，健康与坏会话一样）：扩展已标为失败、不登记，它交回的清理函数在返回之后
     * 调一次，清理期间记在 `#releasing` 里，关闭与等撤回的放行等它做完。一直不返回的没有清理可调，也不等它。
     */
    #cleanupWhenReturned(entry: Mounted, work: Promise<{ok: true; value: unknown} | {ok: false; error: unknown}>): void {
        // `work` 不会 reject（mount 的抛错在里面接住），`#release` 也不会：清理的抛错与超时由 `#cleanup` 写诊断。
        void work.then((result) => {
            if (!result.ok || typeof result.value !== "function") return;
            entry.cleanup = result.value as () => void | Promise<void>;
            return this.#release([entry]);
        });
    }

    /** 写下 `extensionFailed`；句柄已坏或这一批写坏了句柄时不写，交回 false（失败只留在诊断里）。 */
    async #writeFailure(id: string, code: "timeout" | "threw"): Promise<boolean> {
        const {core} = this;
        try {
            await core.queue.run(() => core.write([{type: "extensionFailed", kind: "ctrl", scope: "path", data: {extension: id, entry: "mount", code}}]));
            return true;
        } catch (error) {
            // 句柄坏掉由 core 通知它的 broken 监听者（状态帧）；别的异常（例如会话已关闭）不是这里该收的，照旧抛出。
            if (error instanceof LogBrokenError) return false;
            throw error;
        }
    }

    /**
     * 运行中撤回一个扩展（runtime.md 输出 57）：触发它在 mount 里拿着的信号，之后它的外部写入只写诊断、回调不再执行。
     * 清理函数仍留到这次运行结束、重新装配时随 `unmountAll` 调用。
     */
    revoke(id: string): void {
        for (const entry of this.#mounted) if (entry.item.definition.id === id) entry.controller.abort();
    }

    /** 句柄坏了：触发全部扩展的信号（已装上的与 `mount` 还没返回的），不调清理函数，清理留给撤回或关闭（runtime.md 输出 128）。 */
    abortAll(): void {
        for (const entry of this.#mounted) entry.controller.abort();
        for (const entry of this.#mounting) entry.controller.abort();
        for (const batch of this.#releasing) for (const entry of batch.entries) entry.controller.abort();
    }

    /**
     * 坏会话上撤回（runtime.md 输出 129）：已装上的从 `#mounted` 拿掉，触发信号、调清理并等待（有时限）；`mount` 还没返回的
     * 标为已摘下、触发信号，不等它（它返回后由 `#mountAll` 清理）。交回的 Promise 只 resolve。
     */
    detach(ids: Iterable<string>): Promise<void> {
        const waits: Promise<void>[] = [];
        for (const id of ids) {
            const running = this.#detaching.get(id);
            if (running !== undefined) {
                waits.push(running);
                continue;
            }
            for (const entry of this.#mounting) {
                if (entry.item.definition.id !== id) continue;
                entry.detached = true;
                entry.controller.abort();
            }
            const index = this.#mounted.findIndex((entry) => entry.item.definition.id === id);
            if (index === -1) continue;
            const [entry] = this.#mounted.splice(index, 1);
            const done = this.#cleanup(entry!).finally(() => this.#detaching.delete(id));
            this.#detaching.set(id, done);
            waits.push(done);
        }
        return Promise.all(waits).then(() => undefined);
    }

    /**
     * 这几个扩展在途的清理（`detach` 的、`unmountAll` 已取出的、超过时限之后才返回的 `mount` 的）做完。只等这几个：撤回只取决于
     * 它自己那个扩展的清理，别的扩展卡住的清理不拖住它（runtime.md 输出 129）。`mount` 还没返回的不等。交回的 Promise 只 resolve。
     */
    settled(ids: Iterable<string>): Promise<void> {
        const wanted = new Set(ids);
        const waits: Promise<void>[] = [];
        for (const id of wanted) {
            const running = this.#detaching.get(id);
            if (running !== undefined) waits.push(running);
        }
        for (const batch of this.#releasing) {
            batch.entries.forEach((entry, index) => {
                if (wanted.has(entry.item.definition.id)) waits.push(batch.finished[index]!);
            });
        }
        return Promise.all(waits).then(() => undefined);
    }

    /** 进行中的清理（`detach` 的与 `unmountAll` 已取出的）全部做完；没有时为 null。 */
    detaching(): Promise<void> | null {
        const waits = [...this.#detaching.values(), ...[...this.#releasing].map((batch) => batch.done)];
        return waits.length === 0 ? null : Promise.all(waits).then(() => undefined);
    }

    /** 关闭会话或换装配时：先等在途的清理（`detaching`），再逆序调用清理函数并等待（各有时限），触发各自的信号。 */
    async unmountAll(): Promise<void> {
        for (let pending = this.detaching(); pending !== null; pending = this.detaching()) await pending;
        // 先整批取出再逐个清理。关闭不在队列项里，清理途中别的扩展的外部写入可能写坏句柄，broken 监听者随即 `detach` 撤回的扩展：
        // 原地遍历时它在 `#mounted` 里找到正在清理的条目再调一次，splice 还让遍历跳过下一个、那个的清理就漏了（输出 129）。
        await this.#release(this.#mounted.splice(0).reverse());
    }

    /** 按顺序清理一批已不在 `#mounted` 里的条目；清理期间记在 `#releasing` 里。 */
    async #release(entries: readonly Mounted[]): Promise<void> {
        const finished = entries.map(() => Promise.withResolvers<void>());
        const batch = {entries, finished: finished.map((item) => item.promise), done: (async () => {
            for (const [index, entry] of entries.entries()) {
                await this.#cleanup(entry);
                finished[index]!.resolve();
            }
        })()};
        this.#releasing.add(batch);
        try {
            await batch.done;
        } finally {
            this.#releasing.delete(batch);
        }
    }

    /** 触发信号，调清理函数并等待（有时限）；抛错与超时只写诊断。 */
    async #cleanup(entry: Mounted): Promise<void> {
        const {core} = this;
        entry.controller.abort();
        if (entry.cleanup === null) return;
        const id = entry.item.definition.id;
        const timerController = new AbortController();
        const timer = core.clock.wait(entry.item.definition.timeoutMs ?? MOUNT_TIMEOUT_MS, timerController.signal).then(() => "timeout" as const, () => "cancelled" as const);
        const cleanup = entry.cleanup;
        const work = (async () => {
            try {
                await cleanup();
                return "done" as const;
            } catch (error) {
                core.diagnostics.add({code: "handler-threw", extension: id, entry: "mount", message: `cleanup of ${id} threw`, cause: error}, core.head);
                return "done" as const;
            }
        })();
        const settled = await Promise.race([work, timer]);
        timerController.abort();
        if (settled === "timeout") core.diagnostics.add({code: "mount-timeout", extension: id, entry: "mount", message: `cleanup of ${id} did not finish in time`}, core.head);
    }
}
