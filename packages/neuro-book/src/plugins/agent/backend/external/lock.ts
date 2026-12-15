/**
 * 外部会话的读写锁：外部调用在一个会话上的并发合同。
 *
 * 外部会话没有模型运行，顶层的工具执行不经内核的任何锁，所以这个会话上全部工具执行的串行规则只在这里：声明了 `concurrency: "shared"`
 * 的调用可以并发，`exclusive` 的等在途的都结束后独占。先到先排：排在 `exclusive` 后面的 `shared` 不插队，免得写调用被读调用无限推迟。
 * 排队时被取消的当场出队并抛 `ExternalCallCancelled`；已经拿到锁的不受取消影响，由调用自己结束。
 */

export class ExternalCallCancelled extends Error {
    constructor() {
        super("the external call was cancelled while waiting for the session lock");
        this.name = "ExternalCallCancelled";
    }
}

type Mode = "shared" | "exclusive";

interface Waiter {
    readonly mode: Mode;
    readonly grant: () => void;
}

export class SessionLock {
    #shared = 0;
    #exclusive = false;
    readonly #queue: Waiter[] = [];

    /** 取锁；交回的函数释放它（幂等）。`signal` 在排队期间触发则抛 `ExternalCallCancelled`。 */
    async acquire(mode: Mode, signal: AbortSignal): Promise<() => void> {
        if (signal.aborted) throw new ExternalCallCancelled();
        if (this.#queue.length === 0 && this.#fits(mode)) return this.#take(mode);
        return new Promise<() => void>((resolve, reject) => {
            const waiter: Waiter = {mode, grant: () => {
                signal.removeEventListener("abort", onAbort);
                resolve(this.#take(mode));
            }};
            const onAbort = (): void => {
                const index = this.#queue.indexOf(waiter);
                if (index < 0) return;
                this.#queue.splice(index, 1);
                reject(new ExternalCallCancelled());
                // 队首被取消后，后面的可能已经能放行。
                this.#drain();
            };
            signal.addEventListener("abort", onAbort, {once: true});
            this.#queue.push(waiter);
        });
    }

    /** 此刻持有与排队的数量，测试与诊断用。 */
    get state(): {readonly shared: number; readonly exclusive: boolean; readonly waiting: number} {
        return {shared: this.#shared, exclusive: this.#exclusive, waiting: this.#queue.length};
    }

    #fits(mode: Mode): boolean {
        return mode === "shared" ? !this.#exclusive : !this.#exclusive && this.#shared === 0;
    }

    #take(mode: Mode): () => void {
        if (mode === "shared") this.#shared += 1;
        else this.#exclusive = true;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            if (mode === "shared") this.#shared -= 1;
            else this.#exclusive = false;
            this.#drain();
        };
    }

    /** 按先后放行队首能放行的：队首是 `shared` 时连续的 `shared` 一起放，遇到 `exclusive` 停。 */
    #drain(): void {
        while (this.#queue.length > 0 && this.#fits(this.#queue[0]!.mode)) this.#queue.shift()!.grant();
    }
}
