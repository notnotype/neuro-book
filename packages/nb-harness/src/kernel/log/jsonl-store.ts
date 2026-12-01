/**
 * 会话目录上的 JSONL 存储（docs/specs/harness/session.md）。
 *
 * 批的完整性判定依赖两条：一个会话只有一个写者（操作系统的独占锁，`@notnotype/nb-flock`），以及一批一次写入后同步到盘。
 * 所以只有文件末尾可能有写到一半的批，打开时截掉；写或同步失败后句柄进损坏状态、进程内不重试，
 * 重开以文件为准。大块内容在引用它的批之前写完并同步，所以完整的批引用的内容一定在盘上。
 */

import {join} from "node:path";

import type {FileLock} from "@notnotype/nb-flock";

import type {JsonValue, LogEvent, LogHandle, LogStore, SessionHeader, SessionIndexEntry, StorageError, StorageNotice, StorageResult} from "../api/index.js";
import {blobRefsOf, encodeBatch, toEventInPlace} from "./codec.js";
import {DirectorySyncError, nodeFiles, type AppendFile, type FilePort} from "./files.js";
import {advanceIndex, parseIndex, predatesRunIndex, startFold} from "./index-file.js";
import type {IndexFold} from "./index-file.js";
import {canonicalJson, sha256, utf8} from "./json.js";
import {isSessionId, LogReader, NEWLINE, parseHeaderLine, type ParsedLog} from "./validate.js";

const LOG = "session.jsonl";
const LOCK = "session.lock";
const OWNER = "session.owner";
const INDEX = "index.json";
const BLOBS = "blobs";
const READ_CHUNK = 1 << 20;

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
}

export interface JsonlStoreOptions {
    readonly root: string;
    readonly files?: FilePort;
    readonly now?: () => number;
    /** 打开时每次读多少字节；缺省 1 MiB。 */
    readonly readChunkBytes?: number;
}

function fail<T>(code: StorageError, detail?: Record<string, string | number>): StorageResult<T> {
    return detail === undefined ? {ok: false, code} : {ok: false, code, detail};
}

/** 只有会话头的日志（session.md 输出 30）：`detail.header` 是已有的会话头，调用方核对后带着它作为 `replaces` 再建。 */
function incomplete<T>(header: SessionHeader): StorageResult<T> {
    return {ok: false, code: "session-incomplete", detail: {header: header as unknown as JsonValue}};
}

/** 新建时目标目录里已有的日志：没有、只有会话头（或第一批没写完），或已有的会话（读不懂的也算，不覆盖它）。 */
type ExistingLog = {readonly state: "absent"} | {readonly state: "exists"} | {readonly state: "incomplete"; readonly header: SessionHeader};

/** `writeAtomic` 的临时文件名（`kernel/log/files.ts`）：进程被杀时留在会话目录或 `blobs/` 里，没有读者。 */
const TEMPORARY = /^\.\d+\.\d+\.tmp$/u;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const errorCode = (error: unknown): string | undefined => (typeof error === "object" && error !== null && "code" in error ? String((error as {code: unknown}).code) : undefined);

class JsonlHandle implements LogHandle {
    readonly notices: StorageNotice[] = [];
    broken = false;
    closed = false;

    constructor(
        readonly header: SessionHeader,
        readonly events: readonly LogEvent[],
        readonly directory: string,
        readonly file: AppendFile,
        readonly lock: FileLock,
        public size: number,
        public lastSeq: number,
        /** 索引与折叠它时跨批次带着的状态；写盘只写 `fold.index`。 */
        public fold: IndexFold,
        readonly blobs: Set<string>,
    ) {}
}

function internal(handle: LogHandle): JsonlHandle {
    if (!(handle instanceof JsonlHandle)) throw new TypeError("handle was not opened by this JSONL store");
    return handle;
}

export function createJsonlStore(options: JsonlStoreOptions): LogStore {
    const files = options.files ?? nodeFiles;
    const now = options.now ?? Date.now;
    const directoryOf = (id: string) => join(options.root, id);

    /** 索引是缓存：写失败只留通知，不影响日志。 */
    async function writeIndex(handle: JsonlHandle): Promise<void> {
        try {
            await files.writeAtomic(join(handle.directory, INDEX), utf8(JSON.stringify(handle.fold.index)), {sync: false});
        } catch (error) {
            handle.notices.push({code: "index-write-failed", detail: {message: message(error)}});
        }
    }

    /** 读文件的一段（打开时另存截下的尾部；尾部最多是一个写到一半的批）。 */
    async function readRange(path: string, start: number, end: number): Promise<Uint8Array> {
        const file = await files.openRead(path);
        if (file === null) return new Uint8Array(0);
        try {
            const buffer = new Uint8Array(end - start);
            let filled = 0;
            while (filled < buffer.length) {
                const read = await file.read(buffer.subarray(filled), start + filled);
                if (read === 0) break;
                filled += read;
            }
            return buffer.subarray(0, filled);
        } finally {
            await file.close();
        }
    }

    async function writeOwner(directory: string): Promise<void> {
        await files.writeAtomic(join(directory, OWNER), utf8(JSON.stringify({pid: process.pid, at: now()})), {sync: false});
    }

    /** 持有者信息只供显示：读不到、读不懂（持有者正在写）就不带，`session-busy` 本身照报。 */
    async function busy(directory: string): Promise<StorageResult<never>> {
        const owner = await readOwner(directory);
        return owner === null ? fail("session-busy") : fail("session-busy", {pid: owner.pid, since: owner.at});
    }

    async function readOwner(directory: string): Promise<{pid: number; at: number} | null> {
        try {
            const bytes = await files.read(join(directory, OWNER));
            const value = bytes === null ? null : (JSON.parse(new TextDecoder().decode(bytes)) as {pid?: unknown; at?: unknown});
            return typeof value?.pid === "number" && typeof value.at === "number" ? {pid: value.pid, at: value.at} : null;
        } catch {
            return null;
        }
    }

    function takeLock(directory: string): FileLock | null | "missing" {
        try {
            return files.lock(join(directory, LOCK));
        } catch (error) {
            if (errorCode(error) === "ENOENT") return "missing";
            throw error;
        }
    }

    /** 读回大块内容，核对哈希与长度；缺失或不符返回问题。 */
    /**
     * 按块读整份日志交给 `LogReader`：内存里只留解析好的记录、一块缓冲与跨块的半行（session.md 输出 6 的截断判定同样成立）。
     */
    /** 只读第一行（`header(id)`）：会话头一行写下，读到换行为止；没有换行（只写了一半，或不是日志）都是读不懂。 */
    async function readHeader(path: string, id: string): Promise<StorageResult<SessionHeader> | null> {
        const file = await files.openRead(path);
        if (file === null) return null;
        const chunk = new Uint8Array(options.readChunkBytes ?? READ_CHUNK);
        let line: Uint8Array = new Uint8Array(0);
        let position = 0;
        try {
            for (;;) {
                const read = await file.read(chunk, position);
                if (read === 0) return fail("log-corrupt", {line: 1, problem: "missing or unreadable session header"});
                const end = chunk.subarray(0, read).indexOf(NEWLINE);
                line = concat(line, chunk.subarray(0, end < 0 ? read : end));
                if (end >= 0) break;
                position += read;
            }
        } finally {
            await file.close();
        }
        const parsed = parseHeaderLine(line, id);
        return parsed.ok ? {ok: true, value: parsed.header} : {ok: false, code: parsed.code, detail: {...parsed.detail}};
    }

    /**
     * `firstBatchOnly` 时读到第一个完整的批、或已经判为读不懂就停（新建与 `inspect` 只要知道日志是不是只有会话头，
     * 长会话、坏日志不必整份读完）：这时交回的记录只是开头一段，`keepBytes`、`tailBytes` 没有意义。
     */
    async function readLog(path: string, id: string, firstBatchOnly = false): Promise<ParsedLog | null> {
        const file = await files.openRead(path);
        if (file === null) return null;
        const reader = new LogReader(id);
        const decided = () => firstBatchOnly && (reader.hasBatch || reader.failed);
        const chunk = new Uint8Array(options.readChunkBytes ?? READ_CHUNK);
        let carry: Uint8Array = new Uint8Array(0);
        let position = 0;
        try {
            for (;;) {
                if (decided()) break;
                const read = await file.read(chunk, position);
                if (read === 0) break;
                const data = carry.length === 0 ? chunk.subarray(0, read) : concat(carry, chunk.subarray(0, read));
                const base = position - carry.length;
                let start = 0;
                for (;;) {
                    const end = data.indexOf(NEWLINE, start);
                    if (end < 0 || decided()) break;
                    reader.line(data.subarray(start, end), base + end + 1);
                    start = end + 1;
                }
                carry = data.slice(start);
                position += read;
            }
        } finally {
            await file.close();
        }
        return reader.finish(position);
    }

    /**
     * 只读看已有的日志（`inspect`）：会话头之后有没有完整的第一批。第一批读不懂、它引用的大块内容缺失或不符，交与 `open`
     * 相同的码：fork 不能把这样的目标当成已建好的（session.md 输出 31）。读文件出错照常抛出，由调用方按 storage-failed 交回。
     * 新建不走这里（见 `existingLog`）。
     */
    async function inspectLog(directory: string, id: string): Promise<StorageResult<{header: SessionHeader; complete: boolean}>> {
        const parsed = await readLog(join(directory, LOG), id, true);
        if (parsed === null) return fail("session-not-found");
        if (!parsed.ok) return {ok: false, code: parsed.code, detail: {...parsed.detail}};
        if (parsed.records.length === 0) return {ok: true, value: {header: parsed.header, complete: false}};
        const blobs = await readBlobs(directory, blobRefsOf(parsed.records.map((record) => record.data)));
        if ("problem" in blobs) return fail("log-corrupt", {problem: blobs.problem});
        return {ok: true, value: {header: parsed.header, complete: true}};
    }

    /**
     * 新建撞到已有的日志时只解析日志、不读大块内容：有完整的第一批就是已有的会话，大块内容缺不缺、读不读得了都不改变
     * “不覆盖、得 session-exists”这个结论（输出 1），读了只多一种失败（读不了时交 storage-failed）和一遍 I/O。
     */
    async function existingLog(directory: string, id: string): Promise<ExistingLog> {
        const parsed = await readLog(join(directory, LOG), id, true);
        if (parsed === null) return {state: "absent"};
        // 读不懂（损坏、格式不认识）的也算已有的会话：不覆盖，打开时再报 log-corrupt 或 needs-migration（输出 1）。
        if (!parsed.ok || parsed.records.length > 0) return {state: "exists"};
        return {state: "incomplete", header: parsed.header};
    }

    /**
     * 删掉被杀的写入留下的临时文件（会话目录与 `blobs/` 里）：持锁时才调，这时这两处只有持锁方在写。不碰大块内容本身：
     * 没被引用的大块内容不回收。
     */
    async function removeTemporaries(directory: string): Promise<void> {
        for (const place of [directory, join(directory, BLOBS)]) {
            for (const name of await files.list(place)) if (TEMPORARY.test(name)) await files.remove(join(place, name));
        }
    }

    /**
     * 新建会话写盘的部分：查已有的日志 → 取锁 → 再查一次 → 写 owner → 写第一批引用的大块内容 → 会话头与第一批经临时文件改名
     * 一次写下（session.md 输出 29、30）。交回持有的锁；失败时锁已放。改名之前失败交 storage-failed，日志不在（或已有的原样）；
     * 改名之后同步目录失败交 log-broken，日志已带着完整的第一批。
     */
    async function writeNew(directory: string, header: SessionHeader, bytes: Uint8Array, blobs: ReadonlyMap<string, string>, replaces: SessionHeader | undefined): Promise<StorageResult<FileLock>> {
        // 只有会话头的日志只在调用方核对过、带着它来换时才替换：替换的是同一个会话头，别的会话头一律不碰。
        const refuse = (found: ExistingLog): StorageResult<FileLock> | null => {
            if (found.state === "exists") return fail("session-exists");
            if (found.state === "incomplete" && (replaces === undefined || canonicalJson(found.header) !== canonicalJson(replaces))) return incomplete(found.header);
            return null;
        };
        let lock: FileLock | null = null;
        try {
            await files.makeDirectories(options.root);
            if (!(await files.makeDirectory(directory))) {
                // 目录在、日志不在：上次建到一半（改名之前失败或进程被杀），接着建。
                const refused = refuse(await existingLog(directory, header.id));
                if (refused !== null) return refused;
            }
            const taken = takeLock(directory);
            if (taken === null || taken === "missing") return taken === null ? busy(directory) : fail("storage-failed", {message: "session directory vanished"});
            lock = taken;
            // 拿到锁之后再查一次：上面的检查与取锁之间，别人可能建好（或补好）了会话又关了（放了锁），这时不能覆盖它的日志。
            const refused = refuse(await existingLog(directory, header.id));
            if (refused !== null) {
                lock.release();
                return refused;
            }
            await removeTemporaries(directory);
            await writeOwner(directory);
            await files.makeDirectory(join(directory, BLOBS));
            for (const [hash, content] of blobs) await files.writeAtomic(join(directory, BLOBS, hash), utf8(content), {sync: true});
        } catch (error) {
            lock?.release();
            return fail("storage-failed", {message: message(error)});
        }
        try {
            await files.writeAtomic(join(directory, LOG), bytes, {sync: true});
            return {ok: true, value: lock};
        } catch (error) {
            lock.release();
            return fail(error instanceof DirectorySyncError ? "log-broken" : "storage-failed", {message: message(error)});
        }
    }

    async function readBlobs(directory: string, refs: ReadonlyMap<string, ReadonlySet<unknown>>): Promise<{contents: Map<string, string>} | {problem: string}> {
        const contents = new Map<string, string>();
        for (const [hash, sizes] of refs) {
            const bytes = await files.read(join(directory, BLOBS, hash));
            if (bytes === null) return {problem: `blob ${hash} is missing`};
            if (sha256(bytes) !== hash) return {problem: `blob ${hash} does not match its hash`};
            for (const size of sizes) if (size !== bytes.length) return {problem: `blob ${hash} has ${bytes.length} bytes but a reference says ${String(size)}`};
            contents.set(hash, new TextDecoder().decode(bytes));
        }
        return {contents};
    }

    return {
        async create(header, firstBatch, createOptions) {
            if (!isSessionId(header.id)) return fail("invalid-session-id");
            if (firstBatch.length === 0) throw new Error("create needs the first batch");
            firstBatch.forEach((event, index) => {
                if (event.seq !== index + 1) throw new Error(`create expected seq ${index + 1}, got ${event.seq}`);
            });
            // 先编码、先算索引：值不能如实写成 JSON、或事件折不进索引时在动任何文件之前抛出（与 append 编码失败一样）。
            // 放到写下之后才算，抛错时日志已在、锁拿着，调用方拿不到句柄去放（session.md 输出 11）。
            const headerBytes = utf8(`${JSON.stringify(header)}\n`);
            const encoded = encodeBatch(firstBatch, firstBatch[0]!.id);
            const fold = advanceIndex(startFold(header), firstBatch);
            const directory = directoryOf(header.id);
            const written = await writeNew(directory, header, concat(headerBytes, encoded.bytes), encoded.blobs, createOptions?.replaces);
            if (!written.ok) return written;
            const lock = written.value;
            let file: AppendFile;
            try {
                file = await files.openAppend(join(directory, LOG));
            } catch (error) {
                // 日志已经带着完整的第一批在盘上，会话其实建好了：与改名之后同步目录失败一样交 log-broken、放锁，打开以文件为准。
                lock.release();
                return fail("log-broken", {message: message(error)});
            }
            const handle = new JsonlHandle(header, firstBatch, directory, file, lock, headerBytes.length + encoded.bytes.length, firstBatch.at(-1)!.seq, fold, new Set(encoded.blobs.keys()));
            await writeIndex(handle);
            return {ok: true, value: handle};
        },

        async header(id) {
            if (!isSessionId(id)) return fail("session-not-found");
            try {
                return (await readHeader(join(directoryOf(id), LOG), id)) ?? fail("session-not-found");
            } catch (error) {
                return fail("storage-failed", {message: message(error)});
            }
        },

        async inspect(id) {
            if (!isSessionId(id)) return fail("invalid-session-id");
            try {
                return await inspectLog(directoryOf(id), id);
            } catch (error) {
                return fail("storage-failed", {message: message(error)});
            }
        },

        async open(id) {
            if (!isSessionId(id)) return fail("session-not-found");
            const directory = directoryOf(id);
            let lock: FileLock | null = null;
            try {
                const taken = takeLock(directory);
                if (taken === "missing") return fail("session-not-found");
                if (taken === null) return busy(directory);
                lock = taken;
                const parsed = await readLog(join(directory, LOG), id);
                if (parsed === null) {
                    lock.release();
                    return fail("session-not-found");
                }
                if (!parsed.ok) {
                    lock.release();
                    return {ok: false, code: parsed.code, detail: {...parsed.detail}};
                }
                // 只有会话头（或第一批没写完）：在写 owner、截尾、重建索引之前放锁交回，文件一个字节都不改（输出 30）。
                if (parsed.records.length === 0) {
                    lock.release();
                    return incomplete(parsed.header);
                }
                const blobs = await readBlobs(directory, blobRefsOf(parsed.records.map((record) => record.data)));
                if ("problem" in blobs) {
                    lock.release();
                    return fail("log-corrupt", {problem: blobs.problem});
                }
                await writeOwner(directory);
                const notices: StorageNotice[] = [];
                const file = await files.openAppend(join(directory, LOG));
                if (parsed.tailBytes > 0) {
                    // 截下的尾部另存一份供查看，再截文件：顺序反了，崩溃会让这段字节两处都没有。
                    const savedAs = `${LOG}.tail-${now()}`;
                    await files.writeAtomic(join(directory, savedAs), await readRange(join(directory, LOG), parsed.keepBytes, parsed.keepBytes + parsed.tailBytes), {sync: true});
                    await file.truncate(parsed.keepBytes);
                    await file.sync();
                    notices.push({code: "log-tail-truncated", detail: {bytes: parsed.tailBytes, savedAs}});
                }
                const events = parsed.records.map((record) => toEventInPlace(record, blobs.contents));
                const lastSeq = events.at(-1)?.seq ?? 0;
                const handle = new JsonlHandle(parsed.header, events, directory, file, lock, parsed.keepBytes, lastSeq, startFold(parsed.header), new Set(blobs.contents.keys()));
                handle.notices.push(...notices);
                const stored = parseIndex(await files.read(join(directory, INDEX)));
                handle.fold = advanceIndex(startFold(parsed.header), events);
                // 会话头里的后台标记与索引不符、或索引早于花费与运行的记录（旧版本写的索引没有这些字段），或运行的收口与按日志算的
                // 不同（加 `line` 之前写的索引）也重建。
                if (stored === null || stored.throughSeq !== lastSeq || stored.background !== handle.fold.index.background || predatesRunIndex(stored) || JSON.stringify(stored.runs) !== JSON.stringify(handle.fold.index.runs)) {
                    await writeIndex(handle);
                    handle.notices.push({code: "index-rebuilt", detail: {from: stored?.throughSeq ?? -1, to: lastSeq}});
                }
                return {ok: true, value: handle};
            } catch (error) {
                lock?.release();
                return fail("storage-failed", {message: message(error)});
            }
        },

        async append(handle, batch) {
            const state = internal(handle);
            if (state.closed) throw new Error("append on a closed session log");
            if (state.broken) return fail("log-broken");
            if (batch.length === 0) return {ok: true, value: undefined};
            batch.forEach((event, index) => {
                if (event.seq !== state.lastSeq + 1 + index) throw new Error(`append expected seq ${state.lastSeq + 1 + index}, got ${event.seq}`);
            });
            const encoded = encodeBatch(batch, batch[0]!.id);
            try {
                for (const [hash, content] of encoded.blobs) {
                    if (state.blobs.has(hash)) continue;
                    await files.writeAtomic(join(state.directory, BLOBS, hash), utf8(content), {sync: true});
                    state.blobs.add(hash);
                }
                await state.file.write(encoded.bytes, state.size);
                await state.file.sync();
            } catch (error) {
                state.broken = true;
                return fail("log-broken", {message: message(error)});
            }
            state.size += encoded.bytes.length;
            state.lastSeq = batch.at(-1)!.seq;
            state.fold = advanceIndex(state.fold, batch);
            await writeIndex(state);
            return {ok: true, value: undefined};
        },

        async list(filter) {
            try {
                const entries: SessionIndexEntry[] = [];
                for (const name of await files.list(options.root)) {
                    if (!isSessionId(name)) continue;
                    const index = parseIndex(await files.read(join(directoryOf(name), INDEX)));
                    if (index === null) continue;
                    if (filter?.project !== undefined && index.project !== filter.project) continue;
                    if (filter?.archived !== undefined && index.archived !== filter.archived) continue;
                    if (filter?.background !== undefined && index.background !== filter.background) continue;
                    entries.push(index);
                }
                return {ok: true, value: entries.sort((a, b) => b.lastActivityAt - a.lastActivityAt)};
            } catch (error) {
                return fail("storage-failed", {message: message(error)});
            }
        },

        async entry(id) {
            if (!isSessionId(id)) return fail("session-not-found");
            try {
                const index = parseIndex(await files.read(join(directoryOf(id), INDEX)));
                return index === null ? fail("session-not-found") : {ok: true, value: index};
            } catch (error) {
                return fail("storage-failed", {message: message(error)});
            }
        },

        async close(handle) {
            const state = internal(handle);
            if (state.closed) return;
            state.closed = true;
            try {
                await state.file.close();
            } finally {
                state.lock.release();
            }
        },
    };
}
