/**
 * 照存储合同（src/shared/storage.ts 的 `RecordHandle`）写的内存记录，给置顶记录的单测用：`update` 用共用的 `updateRecord`，
 * 条件保存按 revision 比对、冲突交回 `conflict`，`reset` 在坏记录上先把原件记进原件区。真实存储在本机造不出读失败、
 * `unknown-outcome` 与重置时的冲突，这几种由下面的开关造；损坏、版本不认识两种真实存储造得出，由 bots.test.ts 用真实内核测。
 */

import {updateRecord} from "nbook/shared/storage";
import type {RecordHandle, RecordSnapshot, StorageFailure, StorageService, WriteResult} from "nbook/shared/storage";

type Stored<T> = {readonly status: "missing"} | {readonly status: "ok"; readonly value: T} | {readonly status: "corrupt" | "unsupported-version"};

export interface MemoryRecord<T> {
    /** 交给被测代码的存储：`open` 总交回同一个句柄。 */
    readonly storage: StorageService;
    /** 此刻存着的（不经开关）。 */
    stored(): Stored<T>;
    /** 成功的保存与重置各算一次。 */
    writes(): number;
    /** 重置时存进原件区的原件个数。 */
    originals(): number;
    /** 接下来的 `count` 次读取交回 `error`（`io-error`）。 */
    failReads(count: number): void;
    /**
     * 下一次保存或重置：`code` 为 `unknown-outcome` 时 `written` 定它其实写没写下；别的码不写。只作用一次。
     */
    failNextWrite(code: StorageFailure, options?: {readonly written?: boolean}): void;
    /** 别处写下一个值（revision 跟着变）。 */
    put(value: T): void;
}

export function memoryRecord<T>(initial: Stored<T>): MemoryRecord<T> {
    let stored: Stored<T> = initial;
    let revision: number | null = initial.status === "missing" ? null : 1;
    let writes = 0;
    let originals = 0;
    let failReads = 0;
    let nextFailure: {readonly code: StorageFailure; readonly written: boolean} | null = null;

    const commit = (value: T): void => {
        stored = {status: "ok", value: structuredClone(value)};
        revision = (revision ?? 0) + 1;
        writes += 1;
    };
    const write = (value: T, expect: string | null, onCorrupt: () => void): WriteResult => {
        const failure = nextFailure;
        nextFailure = null;
        if (failure !== null && failure.code !== "unknown-outcome") return {ok: false, code: failure.code, detail: `造出的 ${failure.code}`};
        if (expect !== (revision === null ? null : String(revision))) return {ok: false, code: "conflict", detail: "别人先写了"};
        if (stored.status === "corrupt" || stored.status === "unsupported-version") onCorrupt();
        if (failure === null || failure.written) commit(value);
        if (failure !== null) return {ok: false, code: "unknown-outcome", detail: "回执丢了"};
        return {ok: true, revision: String(revision)};
    };
    const handle = {
        read: async (): Promise<RecordSnapshot<T>> => {
            if (failReads > 0) {
                failReads -= 1;
                return {status: "error", code: "io-error", detail: "读不了"};
            }
            if (stored.status === "missing") return {status: "missing", revision: revision === null ? null : String(revision)};
            if (stored.status === "ok") return {status: "ok", value: structuredClone(stored.value), revision: String(revision)};
            return {status: stored.status, revision: String(revision), detail: "读不懂"};
        },
        save: async (value: T, options: {readonly expect: string | null}): Promise<WriteResult> => write(value, options.expect, () => undefined),
        reset: async (value: T, options: {readonly expect: string | null}): Promise<WriteResult> => write(value, options.expect, () => {
            originals += 1;
        }),
    };
    const record = {...handle, update: (change: (current: T | null) => T) => updateRecord(handle, change)} as unknown as RecordHandle<T>;
    return {
        storage: {open: async () => ({ok: true, handle: record})} as unknown as StorageService,
        stored: () => stored,
        writes: () => writes,
        originals: () => originals,
        failReads(count) {
            failReads = count;
        },
        failNextWrite(code, options = {}) {
            nextFailure = {code, written: options.written ?? false};
        },
        put(value) {
            stored = {status: "ok", value: structuredClone(value)};
            revision = (revision ?? 0) + 1;
        },
    };
}
