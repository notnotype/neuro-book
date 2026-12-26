/**
 * 世界日志用到的文件操作，收成一个很窄的接口（t29 计划“node 存储”）：产品用 `nodeFiles`，测试另有按脚本注入失败的
 * 实现（tests/fixtures/faulty-files.ts），两者跑同一组契约测试，替身才可信（docs/testing/README.md“依赖用真的”）。
 *
 * 每个写操作返回时都已落盘：追加与截断后 fsync 文件，新建文件后再 fsync 所在目录，免得断电后目录项丢失。Windows 上没有
 * “同步目录”这一步（见 `syncDir`），文件本身的 fsync 在每个平台都做。
 */

import {constants} from "node:fs";
import {mkdir, open, readdir, readFile, stat} from "node:fs/promises";
import type {FileHandle} from "node:fs/promises";
import {dirname} from "node:path";

export interface LogFiles {
    /** 目录里的文件名；目录不存在时为空。 */
    list(dir: string): Promise<string[]>;
    read(path: string): Promise<Uint8Array>;
    /** 文件长度；不存在时为 null。 */
    size(path: string): Promise<number | null>;
    /** 追加并落盘。失败时可能已写进一部分，由调用方截回。 */
    append(path: string, bytes: Uint8Array): Promise<void>;
    /** 截到给定长度并落盘。 */
    truncate(path: string, length: number): Promise<void>;
    /** 新建一个文件（已存在就失败）并落盘，连同所在目录。 */
    create(path: string, bytes: Uint8Array): Promise<void>;
    mkdirp(path: string): Promise<void>;
}

/** 运行在什么系统上。产品用缺省值；测试在别的平台上照 Windows 的规矩跑同一段代码时才给。 */
export interface FileHost {
    readonly platform?: NodeJS.Platform;
    readonly open?: typeof open;
}

export const nodeFiles: LogFiles = createNodeFiles();

export function createNodeFiles(host: FileHost = {}): LogFiles {
    const openFile = host.open ?? open;
    return {
        async list(dir) {
            try {
                return await readdir(dir);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
                throw error;
            }
        },
        async read(path) {
            return new Uint8Array(await readFile(path));
        },
        async size(path) {
            try {
                return (await stat(path)).size;
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
                throw error;
            }
        },
        async append(path, bytes) {
            const handle = await openFile(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT);
            try {
                await writeAll(handle, bytes);
                await handle.sync();
            } finally {
                await handle.close();
            }
        },
        async truncate(path, length) {
            const handle = await openFile(path, constants.O_WRONLY);
            try {
                await handle.truncate(length);
                await handle.sync();
            } finally {
                await handle.close();
            }
        },
        async create(path, bytes) {
            const handle = await openFile(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL);
            try {
                await writeAll(handle, bytes);
                await handle.sync();
            } finally {
                await handle.close();
            }
            await syncDir(dirname(path), host);
        },
        async mkdirp(path) {
            await mkdir(path, {recursive: true});
        },
    };
}

/** 写到全部字节都进文件为止：磁盘快满时系统可能只写进一部分、照样报成功，只写一次会把残缺的内容当成写好了。 */
async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
    for (let offset = 0; offset < bytes.length;) {
        const {bytesWritten} = await handle.write(bytes, offset, bytes.length - offset);
        if (bytesWritten === 0) throw new Error(`只写进 ${String(offset)} 个字节，共 ${String(bytes.length)} 个`);
        offset += bytesWritten;
    }
}

/**
 * 同步目录，让新建或改名后的目录项也落盘。Windows 不支持：目录的只读句柄打得开，fsync 却报 EPERM，所以跳过，目录项由
 * NTFS 自己的日志保证。别的平台上失败照常抛出，调用方据此知道目录项可能没落盘。
 */
export async function syncDir(path: string, host: FileHost = {}): Promise<void> {
    if ((host.platform ?? process.platform) === "win32") return;
    const handle = await (host.open ?? open)(path, constants.O_RDONLY);
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
}
