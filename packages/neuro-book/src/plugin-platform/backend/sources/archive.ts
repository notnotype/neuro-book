/**
 * 插件包的解包（docs/specs/runtime/plugin-sources.md 输出 6）：把一个 zip 解成插件文件夹。包来自网络或用户的磁盘，解包是
 * 这条链上最先碰到不可信字节的地方，所以按“先查名单、再按实际字节解压、全部合格才落到目标目录”做。
 *
 * 1. **先读中央目录。** 一份名单（文件名、压缩方式、是否加密、写在包里的大小与 CRC）在解压之前就拿到，交给
 *    `checkPackageRange`（打包与上传文件夹用的同一套路径规则与上限）。名字不合格、文件数超限、加密条目、不认识的压缩方式、
 *    符号链接条目的包不解压任何内容。fflate 的流式 `Unzip` 不交出加密标志，所以这些只能在这里读。
 * 2. **流式解压，数实际字节。** 包里写的大小可以说谎，所以不信它：解压出的字节超过单个文件或总量的上限、或与中央目录写的大小
 *    和 CRC 对不上，都中止。喂给解压器的块很小（`SLICE`）：deflate 的压缩比至多约 1000 比 1，一块解出来的内存因此有界，
 *    中止不需要等整个包解完。流里的条目（本地头）要与中央目录一一对上，多出来的、缺的、重复的都不合格：我们按本地头解压，
 *    名单查的是中央目录，两边不一致就是在绕过检查。
 * 3. **先解到临时子目录。** 全部合格后才改名成目标目录，任何失败都删掉临时目录：调用方看到的要么是完整的文件夹，要么什么也没有。
 *
 * 解压与落盘在进程里一次只做一个（模块级的排队）：并发的几个包同时占内存和磁盘带宽，没有收益。
 */

import {randomUUID} from "node:crypto";
import {mkdir, open, readFile, realpath, rename, rm, rmdir, stat} from "node:fs/promises";
import {dirname, join} from "node:path";
import {crc32} from "node:zlib";

import {Unzip, UnzipInflate, UnzipPassThrough} from "fflate";
import type {UnzipFile} from "fflate";

import {checkPackageRange} from "nbook/plugin-platform/shared/package-format";
import {UPLOAD_LIMITS, uploadPathProblem} from "nbook/plugin-platform/shared/plugin-upload";
import type {UploadLimits} from "nbook/plugin-platform/shared/plugin-upload";

/** 插件包不合格（路径、上限、加密、损坏……）：失败码 `package-invalid`，`detail` 说明哪里不合格。 */
export class PackageInvalidError extends Error {
    readonly code = "package-invalid";

    constructor(detail: string) {
        super(detail);
        this.name = "PackageInvalidError";
    }
}

export interface UnpackOptions {
    /** 缺省与上传文件夹同一份上限；测试注入小的上限。 */
    readonly limits?: UploadLimits;
    /** 中止：下一块之前停下，删掉已写的，抛出中止的原因。 */
    readonly signal?: AbortSignal;
}

/** 每次喂给解压器的字节数；见文件头第 2 点。 */
const SLICE = 16 * 1024;
const STORED = 0;
const DEFLATED = 8;

/** zip 的签名。 */
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

interface CentralEntry {
    /** 原样的条目名（解码后）：流里的本地头要写同一个名字。 */
    readonly name: string;
    readonly directory: boolean;
    readonly method: number;
    readonly crc: number;
    readonly size: number;
}

/** 读中央目录并核对每条的标志；不合格抛 `PackageInvalidError`。不处理 zip64：插件包的上限远低于 4 GiB。 */
function readCentralDirectory(bytes: Uint8Array): ReadonlyArray<CentralEntry> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at -= 1) {
        if (view.getUint32(at, true) === SIG_EOCD) {
            eocd = at;
            break;
        }
    }
    if (eocd < 0) throw new PackageInvalidError("不是 zip 文件，或文件已损坏（找不到目录结尾）");
    const count = view.getUint16(eocd + 10, true);
    const size = view.getUint32(eocd + 12, true);
    const offset = view.getUint32(eocd + 16, true);
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new PackageInvalidError("不支持 zip64 的包");
    if (offset + size > eocd) throw new PackageInvalidError("zip 的目录位置不对，文件已损坏");

    const entries: CentralEntry[] = [];
    let at = offset;
    for (let index = 0; index < count; index += 1) {
        if (at + 46 > eocd || view.getUint32(at, true) !== SIG_CENTRAL) throw new PackageInvalidError("zip 的目录已损坏");
        const madeBy = view.getUint16(at + 4, true);
        const flags = view.getUint16(at + 8, true);
        const method = view.getUint16(at + 10, true);
        const crc = view.getUint32(at + 16, true);
        const compressed = view.getUint32(at + 20, true);
        const original = view.getUint32(at + 24, true);
        const nameLength = view.getUint16(at + 28, true);
        const tail = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
        const attributes = view.getUint32(at + 38, true);
        const localAt = view.getUint32(at + 42, true);
        const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
        if (at + 46 + nameLength + tail > eocd) throw new PackageInvalidError("zip 的目录已损坏");
        at += 46 + nameLength + tail;

        let name: string;
        try {
            name = (flags & 0x800) === 0 ? String.fromCharCode(...nameBytes) : new TextDecoder("utf-8", {fatal: true}).decode(nameBytes);
        } catch {
            throw new PackageInvalidError("条目名不是合法的 UTF-8");
        }
        if ((flags & 0x1) !== 0 || (flags & 0x40) !== 0) throw new PackageInvalidError(`${name}：加密的条目，不支持`);
        if (compressed === 0xffffffff || original === 0xffffffff) throw new PackageInvalidError("不支持 zip64 的包");
        const directory = name.endsWith("/");
        if (directory) {
            if (original !== 0) throw new PackageInvalidError(`${name}：目录条目带了内容`);
        } else if (method !== STORED && method !== DEFLATED) {
            throw new PackageInvalidError(`${name}：不认识的压缩方式 ${String(method)}（只收存储与 deflate）`);
        }
        // 由 Unix 系统写出的条目，外部属性的高 16 位是 st_mode；符号链接的内容是链接目标，不能当文件展开。
        if ((madeBy >> 8) === 3 && ((attributes >>> 16) & 0xf000) === 0xa000) throw new PackageInvalidError(`${name}：符号链接，不支持`);
        checkLocalHeader(bytes, view, localAt, offset, {name, nameBytes, flags, method, crc, compressed, original});
        entries.push({name, directory, method, crc, size: original});
    }
    return entries;
}

/**
 * 目录里的一条与它指向的本地头逐字段一致：流式解压读的是本地头，别的工具可能只读目录，两边说法不同的包按损坏拒收。
 * 本地头置了数据描述符位（bit 3）时，CRC 与两个大小允许写 0（真实值在数据之后），写了就要一致。
 */
function checkLocalHeader(
    bytes: Uint8Array,
    view: DataView,
    at: number,
    centralOffset: number,
    central: {readonly name: string; readonly nameBytes: Uint8Array; readonly flags: number; readonly method: number; readonly crc: number; readonly compressed: number; readonly original: number},
): void {
    const mismatch = (): PackageInvalidError => new PackageInvalidError(`${central.name}：包里的文件头与目录对不上`);
    if (at + 30 > centralOffset || view.getUint32(at, true) !== SIG_LOCAL) throw mismatch();
    const flags = view.getUint16(at + 6, true);
    const nameLength = view.getUint16(at + 26, true);
    if (at + 30 + nameLength > centralOffset) throw mismatch();
    if (flags !== central.flags || view.getUint16(at + 8, true) !== central.method) throw mismatch();
    const name = bytes.subarray(at + 30, at + 30 + nameLength);
    if (name.length !== central.nameBytes.length || name.some((byte, index) => byte !== central.nameBytes[index])) throw mismatch();
    const deferred = (flags & 0x8) !== 0;
    const fields: ReadonlyArray<readonly [number, number]> = [[view.getUint32(at + 14, true), central.crc], [view.getUint32(at + 18, true), central.compressed], [view.getUint32(at + 22, true), central.original]];
    for (const [local, expected] of fields) {
        if (local !== expected && !(deferred && local === 0)) throw mismatch();
    }
}

/** 解压到内存里、等着写盘的一个文件。 */
interface Pending {
    readonly entry: CentralEntry;
    readonly path: string;
    chunks: Uint8Array[];
    size: number;
    crc: number;
    done: boolean;
}

/** 一次只做一个：下一个任务在上一个结束（成功或失败）之后开始。 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
}

/**
 * 把插件包解到 `into`（目录不存在，或是空目录）。成功交回文件数与总字节数；包不合格抛 `PackageInvalidError`，别的失败
 * （写盘、`into` 不空）抛原错误。任何失败都不在 `into` 里留下东西，临时目录在 `into` 的同一个父目录下。
 */
export function unpackPackage(bytes: Uint8Array, into: string, options: UnpackOptions = {}): Promise<{readonly files: number; readonly bytes: number}> {
    return exclusive(async () => {
        const limits = options.limits ?? UPLOAD_LIMITS;
        options.signal?.throwIfAborted();
        if (bytes.length > limits.maxTotalBytes) throw new PackageInvalidError(`插件包超过 ${String(limits.maxTotalBytes)} 字节`);

        // 1. 名单：解压之前就查完路径、文件数与写在包里的大小。
        const central = readCentralDirectory(bytes);
        for (const entry of central) {
            const problem = entry.directory ? uploadPathProblem(entry.name.slice(0, -1)) : null;
            if (problem !== null) throw new PackageInvalidError(`${entry.name}：${problem}`);
        }
        const files = central.filter((entry) => !entry.directory);
        if (files.length === 0) throw new PackageInvalidError("插件包里没有文件");
        const declared = checkPackageRange(files.map((entry) => ({path: entry.name, size: entry.size})), limits);
        if (!declared.ok) throw new PackageInvalidError(declared.detail);
        const writtenOf = new Map(files.map((entry, index) => [entry.name, declared.written[index]!]));

        const parent = dirname(into);
        const scratch = `${into}.unpack-${randomUUID()}`;
        await mkdir(parent, {recursive: true});
        await mkdir(scratch);
        try {
            const actual = await extract(bytes, central, writtenOf, scratch, limits, options.signal);
            // 2. 按实际解压出的大小再过一遍同一套检查。
            const checked = checkPackageRange(files.map((entry) => ({path: entry.name, size: actual.get(entry.name)!})), limits);
            if (!checked.ok) throw new PackageInvalidError(checked.detail);
            options.signal?.throwIfAborted();
            // 目标可以是调用方刚建好的空目录；Windows 上改名不能覆盖已存在的目录，所以先删空目录（非空时 rmdir 失败，原样抛出）。
            await rmdir(into).catch((error: unknown) => {
                if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) throw error;
            });
            await rename(scratch, into);
            return {files: files.length, bytes: [...actual.values()].reduce((sum, size) => sum + size, 0)};
        } finally {
            await rm(scratch, {recursive: true, force: true});
        }
    });
}

/**
 * 路径是已存在的插件包文件（扩展名是平台档案的 `packageExtension`、不分大小写，且是普通文件）时交回它的真实路径；
 * 目录、不存在、扩展名不对为 null：调用方照文件夹处理，由插件管理给出 `path-rejected`。
 */
export async function packageFileAt(path: string, packageExtension: string): Promise<string | null> {
    if (!path.toLowerCase().endsWith(packageExtension.toLowerCase())) return null;
    try {
        const real = await realpath(path);
        return (await stat(real)).isFile() ? real : null;
    } catch {
        return null;
    }
}

/** 读磁盘上的插件包再解包；超过总量上限的不读进内存。 */
export async function unpackPackageFile(file: string, into: string, options: UnpackOptions = {}): Promise<{readonly files: number; readonly bytes: number}> {
    const limits = options.limits ?? UPLOAD_LIMITS;
    const info = await stat(file);
    if (info.size > limits.maxTotalBytes) throw new PackageInvalidError(`插件包超过 ${String(limits.maxTotalBytes)} 字节`);
    return unpackPackage(new Uint8Array(await readFile(file)), into, options);
}

/** 流式解压并把每个文件写进 `scratch`；交回条目名到实际大小的表。 */
async function extract(
    bytes: Uint8Array,
    central: ReadonlyArray<CentralEntry>,
    writtenOf: ReadonlyMap<string, string>,
    scratch: string,
    limits: UploadLimits,
    signal: AbortSignal | undefined,
): Promise<Map<string, number>> {
    const expected = new Map(central.map((entry) => [entry.name, entry]));
    const seen = new Set<string>();
    const sizes = new Map<string, number>();
    const completed: Pending[] = [];
    let total = 0;
    let failure: PackageInvalidError | null = null;
    const fail = (detail: string): void => {
        failure ??= new PackageInvalidError(detail);
    };

    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    unzip.register(UnzipPassThrough);
    unzip.onfile = (file: UnzipFile) => {
        if (failure !== null) return;
        const entry = expected.get(file.name);
        if (entry === undefined || seen.has(file.name)) {
            fail(`${file.name}：包里的文件头与目录对不上`);
            return;
        }
        seen.add(file.name);
        if (entry.directory) return;
        if (file.compression !== entry.method) {
            fail(`${file.name}：包里的压缩方式与目录对不上`);
            return;
        }
        const pending: Pending = {entry, path: join(scratch, ...writtenOf.get(file.name)!.split("/")), chunks: [], size: 0, crc: 0, done: false};
        file.ondata = (error, chunk, final) => {
            if (failure !== null) return;
            if (error !== null) {
                fail(`${file.name}：解压失败，包已损坏`);
                return;
            }
            pending.size += chunk.length;
            total += chunk.length;
            // 不信包里写的大小：超过目录里写的、单个文件的上限或总量的上限，立即中止，不再保留这一块。
            if (pending.size > entry.size) fail(`${file.name}：解压出的内容比目录里写的大`);
            else if (pending.size > limits.maxFileBytes) fail(`${file.name} 超过单个文件的上限 ${String(limits.maxFileBytes)} 字节`);
            else if (total > limits.maxTotalBytes) fail(`解压后的总大小超过 ${String(limits.maxTotalBytes)} 字节`);
            else {
                pending.crc = crc32(chunk, pending.crc);
                pending.chunks.push(chunk);
            }
            if (final && failure === null) {
                if (pending.size !== entry.size) fail(`${file.name}：解压出的大小与目录里写的不符`);
                else if (pending.crc >>> 0 !== entry.crc) fail(`${file.name}：内容的 CRC 对不上，包已损坏`);
                else {
                    pending.done = true;
                    sizes.set(file.name, pending.size);
                    completed.push(pending);
                }
            }
        };
        file.start();
    };

    const flush = async (): Promise<void> => {
        for (const pending of completed.splice(0)) {
            await mkdir(dirname(pending.path), {recursive: true});
            const handle = await open(pending.path, "wx");
            try {
                for (const chunk of pending.chunks) await handle.write(chunk);
            } finally {
                await handle.close();
            }
            pending.chunks = [];
        }
    };

    for (let offset = 0; offset < bytes.length; offset += SLICE) {
        signal?.throwIfAborted();
        const end = Math.min(offset + SLICE, bytes.length);
        try {
            unzip.push(bytes.subarray(offset, end), end === bytes.length);
        } catch {
            fail("包已损坏，解不开");
        }
        if (failure !== null) throw failure;
        await flush();
    }
    if (seen.size !== expected.size) throw new PackageInvalidError("包里的文件头比目录里写的少：包已损坏");
    for (const entry of central) if (!entry.directory && !sizes.has(entry.name)) throw new PackageInvalidError(`${entry.name}：内容不完整，包已损坏`);
    return sizes;
}
