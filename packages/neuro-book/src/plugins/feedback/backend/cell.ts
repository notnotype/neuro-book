/**
 * 一条记录的读写（surveys.md“副作用与数据”、messages.md 的两条记录共用）：每次改动经记录的 `update` 一次写完，`update` 的回调只做纯计算、
 * 不发网络请求，冲突时由存储重跑回调。
 *
 * 存储的 `update` 每次都写盘（版本号前进），所以只读的判断用 `read`。读与写之前都按 `normalize` 整理一遍（问卷记录按此刻清理过期的
 * 项）。记录还不存在时：给了 `initial` 就从它起写，没给就以 `missing` 失败（问卷记录由 `plugin.ts` 第一次激活时写下初值）。
 */

import type {RecordHandle} from "nbook/shared/storage";

export type CellRead<T> = {readonly ok: true; readonly state: T} | {readonly ok: false; readonly code: string; readonly detail: string};
export type CellUpdate<T, Result> = {readonly ok: true; readonly state: T; readonly result: Result} | {readonly ok: false; readonly code: string; readonly detail: string};

export interface CellOptions<T> {
    /** 读写之前的整理；缺省不整理。 */
    readonly normalize?: (value: T) => T;
    /** 记录还不存在时的初值；缺省时记录不存在算失败。 */
    readonly initial?: () => T;
}

export class RecordCell<T> {
    readonly #handle: RecordHandle<T>;
    readonly #normalize: (value: T) => T;
    readonly #initial: (() => T) | undefined;

    constructor(handle: RecordHandle<T>, options: CellOptions<T> = {}) {
        this.#handle = handle;
        this.#normalize = options.normalize ?? ((value) => value);
        this.#initial = options.initial;
    }

    async read(): Promise<CellRead<T>> {
        const snapshot = await this.#handle.read();
        if (snapshot.status === "ok") return {ok: true, state: this.#normalize(snapshot.value)};
        if (snapshot.status === "missing" && this.#initial !== undefined) return {ok: true, state: this.#normalize(this.#initial())};
        return {ok: false, code: snapshot.status, detail: snapshot.status === "missing" ? "the record is missing" : snapshot.detail};
    }

    async update<Result>(change: (state: T) => {readonly state: T; readonly result: Result}): Promise<CellUpdate<T, Result>> {
        let result: {value: Result} | null = null;
        let current: T | null = null;
        const written = await this.#handle.update((value) => {
            const base = value ?? this.#initial?.() ?? null;
            if (base === null) throw new MissingRecordError();
            const next = change(this.#normalize(base));
            result = {value: next.result};
            current = next.state;
            return next.state;
        }).catch((error: unknown) => {
            if (error instanceof MissingRecordError) return {ok: false as const, code: "missing", detail: error.message};
            throw error;
        });
        if (!written.ok) return {ok: false, code: written.code, detail: written.detail};
        // `update` 成功时回调至少跑过一次，最后一次的结果就是写下的那一份。
        const settled = result as {value: Result} | null;
        if (settled === null || current === null) throw new Error("record update settled without running the change");
        return {ok: true, state: current, result: settled.value};
    }
}

class MissingRecordError extends Error {
    constructor() {
        super("the record is missing");
        this.name = "MissingRecordError";
    }
}
