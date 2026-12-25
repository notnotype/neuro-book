/**
 * 照 Windows 的规矩同步文件的 `FileHost`：目录打得开、fsync 报 EPERM（issue #285 在 Windows 11 上实测），普通文件照常落盘。
 * 其余都是真实的文件系统，好让 Linux 上的测试也走到 Windows 那条路。不含断言。
 */

import {open} from "node:fs/promises";

import type {FileHost} from "../../src/node/files";

export interface WindowsHost extends FileHost {
    /** 已经同步过的普通文件，按先后。 */
    readonly synced: readonly string[];
}

/** `failSync` 给了时，路径合乎它的普通文件同步失败（磁盘写不进）。 */
export function windowsHost(failSync: (path: string) => boolean = () => false): WindowsHost {
    const synced: string[] = [];
    const openLikeWindows: typeof open = async (path, flags, mode) => {
        const handle = await open(path, flags, mode);
        const sync = handle.sync.bind(handle);
        handle.sync = async () => {
            if ((await handle.stat()).isDirectory()) throw Object.assign(new Error("EPERM: operation not permitted, fsync"), {code: "EPERM"});
            if (failSync(String(path))) throw Object.assign(new Error("EIO: i/o error, fsync"), {code: "EIO"});
            await sync();
            synced.push(String(path));
        };
        return handle;
    };
    return {platform: "win32", open: openLikeWindows, synced};
}
