/**
 * 本机绝对路径的读写（docs/specs/harness/host-kit.md 输出 15），经 `@notnotype/nb-harness/kit/files/absolute` 交出。规范化后的
 * 绝对路径本身就是全局地址：`/home/u/a.ts`，Windows 上是 `C:/u/a.ts`，不另造方案，所以规则、结果与模型写的是同一种写法。
 *
 * 开不开放、哪些位置要保护由宿主定：宿主在自己的 `SessionFiles` 里把绝对路径交给它。没有根，所以没有 `outside-root`；写到链接
 * 时改链接指向的文件，链接本身保留。不加写锁、不记来源。
 */

import {randomUUID} from "node:crypto";
import {access, chmod, constants, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile} from "node:fs/promises";
import {basename, dirname, join, resolve} from "node:path";

import {isLocalPath} from "./index.js";
import type {Baseline, DirectoryListing, FileFailure, FileResult, Located, WriteExpect} from "./index.js";

/** 读的上限，取宿主文件服务常用的正文上限（docs/specs/workspace/resources.md 的“写入接口的读”）。 */
export const READ_LIMIT_BYTES = 32 * 1024 * 1024;

export const fail = (code: string, detail: string): FileFailure => ({ok: false, code, detail});
export const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;
const isFailure = (value: unknown): value is FileFailure => typeof value === "object" && value !== null && (value as {ok?: unknown}).ok === false;

export async function baselineOf(bytes: Uint8Array): Promise<Baseline> {
    const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
    return {hash: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")};
}

/** 文件系统的错误换成失败码；认不出的交 `io-failed`。系统错误的 message 带本机路径，不放进 detail（host-kit.md 输出 9）。 */
export function failureOf(error: unknown, address: string): FileFailure {
    switch (errnoOf(error)) {
        case "ENOENT":
            return fail("not-found", `${address} does not exist`);
        case "EACCES":
        case "EPERM":
        case "EROFS":
            return fail("permission-denied", `the system denied access to ${address}`);
        case "ENOTDIR":
            return fail("not-a-directory", `a parent of ${address} is not a directory`);
        case "EISDIR":
            return fail("not-a-file", `${address} is a directory`);
        default:
            return fail("io-failed", `${address}: ${errnoOf(error) ?? (error instanceof Error ? error.name : "unknown error")}`);
    }
}

/**
 * 绝对路径的全局写法：去掉 `.`、`..`、重复与结尾的分隔符，Windows 上分隔符统一成 `/`。不碰磁盘、不解析链接。不是这台机器的
 * 绝对路径（例如在 Linux 上写 `C:\a`）为 `invalid-address`。
 */
export function expandLocalPath(path: string): {readonly ok: true; readonly address: string} | FileFailure {
    const windows = process.platform === "win32";
    if (!isLocalPath(path) || path.includes("\0")) return fail("invalid-address", `not an absolute path: ${path}`);
    if (!windows && !path.startsWith("/")) return fail("invalid-address", `not an absolute path on this machine: ${path}`);
    const absolute = resolve(path);
    return {ok: true, address: windows ? absolute.replaceAll("\\", "/") : absolute};
}

export interface LocalPathsOptions {
    /**
     * 宿主要保护的位置：`real` 是解析过链接的真实路径（要新建的文件是最近的已存在祖先的真实路径接上余下的段）。交回失败就不读不写。
     */
    readonly guard?: (real: string, address: string, access: "read" | "write") => Promise<FileFailure | null>;
}

/** 绝对路径的四种操作；地址先经 `expandLocalPath`，所以没规范化的写法也收。 */
export interface LocalPaths {
    readPath(address: string): Promise<FileResult<Located>>;
    read(address: string, signal?: AbortSignal): Promise<FileResult<{readonly bytes: Uint8Array; readonly baseline: Baseline}>>;
    list(address: string): Promise<FileResult<DirectoryListing>>;
    write(address: string, content: Uint8Array | string, options: {readonly expect: WriteExpect; readonly createParents?: boolean; readonly signal?: AbortSignal}): Promise<FileResult<{readonly baseline: Baseline}>>;
}

/**
 * 写的真实落点。目标不存在时从最近的已存在祖先接上余下的段；断开的链接按 `not-found`：往它写会在链接指向的地方建出文件，模型
 * 说不清写到了哪里。
 */
async function realTarget(path: string): Promise<string> {
    try {
        return await realpath(path);
    } catch (error) {
        if (errnoOf(error) !== "ENOENT") throw error;
        const dangling = await lstat(path).then(() => true, () => false);
        const parent = dirname(path);
        if (dangling || parent === path) throw error;
        return join(await realTarget(parent), basename(path));
    }
}

export function localPaths(options: LocalPathsOptions = {}): LocalPaths {
    const guarded = async (real: string, address: string, access: "read" | "write"): Promise<FileFailure | null> => (await options.guard?.(real, address, access)) ?? null;

    /** 规范化、解析链接、过保护，再交给 `run`；文件系统的错误换成失败码。 */
    const existing = async <T>(raw: string, run: (real: string, address: string) => Promise<FileResult<T>>): Promise<FileResult<T>> => {
        const expanded = expandLocalPath(raw);
        if (!expanded.ok) return expanded;
        const {address} = expanded;
        try {
            const real = await realpath(address);
            return (await guarded(real, address, "read")) ?? (await run(real, address));
        } catch (error) {
            return failureOf(error, address);
        }
    };

    const write: LocalPaths["write"] = async (raw, content, {expect, createParents, signal}) => {
        const expanded = expandLocalPath(raw);
        if (!expanded.ok) return expanded;
        const {address} = expanded;
        const cancelled = (): FileFailure | null => (signal?.aborted === true ? fail("cancelled", `writing ${address} was cancelled`) : null);
        const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
        try {
            const real = await realTarget(address);
            const denied = await guarded(real, address, "write");
            if (denied !== null) return denied;
            const before = await stat(real).catch((error: unknown) => (errnoOf(error) === "ENOENT" ? null : Promise.reject(error)));
            // 设备、管道也不是普通文件：改名替换会把它们换成一份文件。
            if (before !== null && !before.isFile()) return fail("not-a-file", `${address} is not a regular file`);
            if (expect === "absent" ? before !== null : expect !== "any" && (before === null || (await baselineOf(new Uint8Array(await readFile(real)))).hash !== expect.hash)) return fail("conflict", `${address} changed since it was read`);
            // 改名替换只看目录的权限，会绕过文件自己的只读标志。
            if (before !== null) await access(real, constants.W_OK);
            const parent = dirname(real);
            if (createParents === true) {
                const blocked = await mkdir(parent, {recursive: true}).then(() => false, (error: unknown) => (errnoOf(error) === "EEXIST" ? true : Promise.reject(error)));
                if (blocked) return fail("not-a-directory", `a parent of ${address} is not a directory`);
            }
            const stopped = cancelled();
            if (stopped !== null) return stopped;
            return (await replace(real, bytes, before?.mode, cancelled)) ?? {ok: true, value: {baseline: await baselineOf(bytes)}};
        } catch (error) {
            return cancelled() ?? failureOf(error, address);
        }
    };

    return {
        readPath: (raw) => existing<Located>(raw, async (real) => {
            const info = await stat(real);
            return {ok: true, value: {path: real, kind: info.isFile() ? "file" : info.isDirectory() ? "directory" : "other"}};
        }),
        read: async (raw, signal) => {
            const result = await existing<{readonly bytes: Uint8Array; readonly baseline: Baseline}>(raw, async (real, address) => {
                const info = await stat(real);
                if (!info.isFile()) return fail("not-a-file", `${address} is not a regular file`);
                if (info.size > READ_LIMIT_BYTES) return fail("too-large", `${address} is larger than ${String(READ_LIMIT_BYTES)} bytes`);
                const bytes = new Uint8Array(await readFile(real, {signal}));
                return {ok: true, value: {bytes, baseline: await baselineOf(bytes)}};
            });
            return !result.ok && signal?.aborted === true ? fail("cancelled", `reading ${raw} was cancelled`) : result;
        },
        list: (raw) => existing<DirectoryListing>(raw, async (real, address) => {
            if (!(await stat(real)).isDirectory()) return fail("not-a-directory", `${address} is not a directory`);
            // readdir 的次序随文件系统而变：按名字的码点排，同一个目录在哪台机器上列出来都一样。
            const entries = (await readdir(real, {withFileTypes: true})).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
            return {ok: true, value: {entries: entries.map((entry) => ({name: entry.name, kind: entry.isFile() ? "file" : entry.isDirectory() ? "directory" : entry.isSymbolicLink() ? "link" : "other"}))}};
        }),
        write,
    };
}

/**
 * 写同目录的临时文件再改名，保留原来的权限位（脚本的可执行位）。目录不许新建文件、文件自己却可写时退回原地写：这种文件用编辑器
 * 也改得了。交回失败表示提交之前取消了。
 */
async function replace(real: string, bytes: Uint8Array, mode: number | undefined, cancelled: () => FileFailure | null): Promise<FileFailure | null> {
    const temporary = join(dirname(real), `.${randomUUID()}.tmp`);
    let handle;
    try {
        handle = await open(temporary, "wx");
    } catch (error) {
        if (mode === undefined || !["EACCES", "EPERM"].includes(errnoOf(error) ?? "")) throw error;
        await writeFile(real, bytes);
        return null;
    }
    try {
        try {
            await handle.writeFile(bytes);
        } finally {
            await handle.close();
        }
        if (mode !== undefined) await chmod(temporary, mode & 0o7777);
        const stopped = cancelled();
        if (stopped !== null) {
            await rm(temporary, {force: true});
            return stopped;
        }
        await rename(temporary, real);
        return null;
    } catch (error) {
        await rm(temporary, {force: true});
        throw error;
    }
}
