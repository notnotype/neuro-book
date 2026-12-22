/**
 * 日志存储的端口。产品用会话目录里的 JSONL（`kernel/log/`），测试缺省用每次读写都做 JSON 往返的内存存储。
 * 落盘格式、批的完整性、锁与修复见 docs/specs/harness/session.md。
 */

import type {JsonValue} from "./basics.js";
import type {StorageError} from "./codes.js";
import type {LogEvent, SessionHeader} from "./events.js";

export type StorageResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: StorageError; readonly detail?: Readonly<Record<string, JsonValue>>};

/** 索引里记的一次运行的收口。 */
export interface IndexedRun {
    readonly runId: string;
    readonly reason: string;
    readonly endedAt: number;
    /** 那次运行交给调用方的一行（`runLine`：最后一条回复的首句，没有文字时取结构化结果），至多 120 个字符；都没有的没有它（session.md 输出 22）。 */
    readonly line?: string;
    /** 那次运行最后一条回复在日志里的 seq；没有回复的没有它，加它之前写的索引也没有、打开会话时补上（session.md 输出 22）。 */
    readonly seq?: number;
}

/** 会话列表用的小索引；`list` 只读它，崩溃后到下次打开之前可能略旧。 */
export interface SessionIndexEntry {
    readonly id: string;
    readonly profile: string;
    readonly project?: string;
    readonly title: string | null;
    readonly description: string | null;
    readonly archived: boolean;
    readonly background: boolean;
    /** 会话头的调用方（子会话）；没有调用方的会话没有（session.md 输出 22）。 */
    readonly caller?: SessionHeader["caller"];
    /** 会话头的归属（session.md 输出 25）；加这一项之前写的索引读作没有。 */
    readonly owner?: SessionHeader["owner"];
    /** fork 出来的会话：来源会话的 id。 */
    readonly origin?: string;
    /** 累计花费，与快照的 `spend` 同口径；没有这一项的旧索引读作 0。 */
    readonly spend?: {readonly cost: number; readonly unpriced: number};
    /** 最近 20 次收口的运行，旧的在前。 */
    readonly runs?: readonly IndexedRun[];
    readonly createdAt: number;
    readonly lastActivityAt: number;
    readonly turns: number;
    /** 会话已退役（session.md 输出 33）；没退役的与加这一项之前写的索引没有。 */
    readonly retired?: true;
    readonly throughSeq: number;
}

/** 存储层要报给会话的事（会话把它们转成诊断）：截掉了尾部、索引重建或写失败。 */
export interface StorageNotice {
    readonly code: "log-tail-truncated" | "index-rebuilt" | "index-write-failed";
    readonly detail: Readonly<Record<string, JsonValue>>;
}

/** 打开会话得到的句柄：持锁；`events` 是打开时读回的全部事件（之后的事件由会话自己保存）。 */
export interface LogHandle {
    readonly header: SessionHeader;
    readonly events: readonly LogEvent[];
    /** 存储层累积的通知；会话按下标读新增的。 */
    readonly notices: readonly StorageNotice[];
    /** 写失败过：之后的写入都得 `log-broken`。 */
    readonly broken: boolean;
}

export interface LogStore {
    /**
     * 新建会话目录并取锁，把会话头与第一个写入批（建会话的那一批；fork 是复制批）一次写下（session.md 输出 29）：
     * 改名之前失败交 `storage-failed`，日志不在；改名之后同步目录失败交 `log-broken`，日志已带着完整的第一批。
     * 交回的句柄 `events` 就是第一批。第一批的 `seq` 从 1 起连续。
     *
     * 目标已有完整的日志得 `session-exists`；只有会话头（或第一批没写完）得 `session-incomplete`，`detail.header` 是已有的会话头。
     * 调用方核对后把它作为 `replaces` 再调：持锁时再看一次，仍只有这个会话头才整个替换，否则按那时的情况交回（输出 30）。
     */
    create(header: SessionHeader, firstBatch: readonly LogEvent[], options?: {readonly replaces?: SessionHeader}): Promise<StorageResult<LogHandle>>;
    /** 取锁 → 截掉不完整的尾部 → 校验 → 读回大块内容。只有会话头的日志放锁交 `session-incomplete`，不改文件（输出 30）。 */
    open(id: string): Promise<StorageResult<LogHandle>>;
    /**
     * 只读会话头（session.md 输出 26）：不取锁、不修复、不写，别的进程持有时也能读。会话头建后不变，读到的就是权威值。
     * 不在得 `session-not-found`，第一行读不懂得 `log-corrupt`，`format` 不认识得 `needs-migration`。
     */
    header(id: string): Promise<StorageResult<SessionHeader>>;
    /**
     * 只读看一个 id 上已有的日志：会话头，以及会话头之后有没有完整的第一批（`complete`；没有的是只有会话头的日志，输出 30）。
     * 不取锁、不修复、不写，读到能判断为止。第一批读不懂、它引用的大块内容缺失或不符，交与 `open` 相同的 `log-corrupt`、
     * `needs-migration`；不在得 `session-not-found`，id 不合法得 `invalid-session-id`。建会话在建宿主资源之前、fork 撞到
     * 已有的目标时用它（输出 1、31）；能不能写仍以 `create` 持锁时的判断为准。
     */
    inspect(id: string): Promise<StorageResult<{readonly header: SessionHeader; readonly complete: boolean}>>;
    /** 一个写入批：一次写入后同步到盘。失败时句柄进损坏状态，结果对调用方不确定，重开以文件为准。 */
    append(handle: LogHandle, batch: readonly LogEvent[]): Promise<StorageResult<void>>;
    list(filter?: {readonly project?: string; readonly archived?: boolean; readonly background?: boolean}): Promise<StorageResult<readonly SessionIndexEntry[]>>;
    /** 只读一个会话的索引（session.md 输出 23）；没有这个会话、索引读不懂时 `session-not-found`。 */
    entry(id: string): Promise<StorageResult<SessionIndexEntry>>;
    /** 释放锁。句柄已坏时只做清理。 */
    close(handle: LogHandle): Promise<void>;
}
