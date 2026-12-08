/**
 * `nbooke dev` 的监视过滤（dev.ts）：哪些文件系统事件不算源码改动。
 *
 * 三类都会让“构建、安装、重启”白跑一整轮，甚至自己触发自己：产物与依赖目录、开发状态根（实例的日志、认领套接字与登记表
 * 都写在里面，状态根在作者目录里时每次重启都会写）、编辑器的临时文件（保存一次常常先后写出临时名与正式名）。
 */

import {realpath} from "node:fs/promises";
import {basename, dirname, isAbsolute, join, relative, sep} from "node:path";

/** 作者目录里固定不看的顶层目录：产物、依赖、缺省的开发状态根与版本库自己的改动不是源码改动。 */
const IGNORED_TOP_LEVEL = new Set(["dist", "node_modules", ".nbook-dev", ".git"]);

/**
 * 文件名是不是编辑器或工具的临时文件：vim 的交换文件（`.x.swp`、`.x.swx`）与探测写权限的 `4913`，emacs 的锁文件 `.#x`，
 * 常见的备份 `x~` 与临时文件 `x.tmp`。只看最后一段（目录名不算）。
 */
export function isEditorTemporary(name: string): boolean {
    return name.endsWith("~") || name.endsWith(".tmp") || name === "4913" || name.startsWith(".#") || /^\..+\.sw[px]$/u.test(name);
}

/** 路径的真实位置：路径本身还不存在（状态根在第一次启动前不存在）时，取最近一个存在的祖先的真实位置再接上剩下的部分。 */
async function realPathOrNearest(path: string): Promise<string> {
    try {
        return await realpath(path);
    } catch (error) {
        const parent = dirname(path);
        if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === path) throw error;
        return join(await realPathOrNearest(parent), basename(path));
    }
}

/** 开发状态根与作者目录是同一个目录：状态根里的写入就是作者目录里的改动，监视无法分开它们。 */
export class StateRootIsAuthorRootError extends Error {}

/**
 * 监视事件的过滤函数：交回“这个事件不算源码改动”。`filename` 是 `fs.watch` 给的、相对作者目录的路径；null（平台没给）按改动算。
 * 开发状态根按真实路径比较：`--state-root` 指到作者目录里的任意位置（含符号链接绕过去的）都排除它，指到作者目录之外时没有影响。
 */
export async function createWatchFilter(root: string, stateRoot: string): Promise<(filename: string | null) => boolean> {
    const inside = relative(await realPathOrNearest(root), await realPathOrNearest(stateRoot));
    const stateSegments = inside === "" ? null : inside.split(sep);
    if (stateSegments === null) throw new StateRootIsAuthorRootError("开发状态根不能是作者目录本身");
    const stateInside = stateSegments[0] !== ".." && !isAbsolute(inside) ? stateSegments : null;
    return (filename) => {
        if (filename === null) return false;
        const segments = filename.split(/[\\/]/u).filter((segment) => segment !== "");
        if (segments[0] !== undefined && IGNORED_TOP_LEVEL.has(segments[0])) return true;
        // 状态根自己与它里面的一切，加上通向它的各级目录本身（第一次启动时建这些目录的事件）；这些目录里别的文件仍是源码改动。
        if (stateInside !== null && segments.every((segment, index) => stateInside[index] === segment)) return true;
        if (stateInside !== null && stateInside.every((segment, index) => segments[index] === segment)) return true;
        const last = segments.at(-1);
        return last !== undefined && isEditorTemporary(last);
    };
}
