/**
 * 检查用的只读文件访问（`CheckFiles`）：直接按磁盘读，不经文件服务（docs/specs/runtime/projects.md 输出 27）。在线的工具与命令行
 * 离线都用它，所以同一静止目录上两边读到的一样。
 *
 * 路径相对根、用 `/` 分段；含 `..`、绝对路径或空字节的一律当不存在。符号链接不跟随：读它得 `null`，列目录时算 `other`，
 * 这样链接不能把检查带到作品之外，也不会绕进环。
 */

import {lstat, readdir, readFile} from "node:fs/promises";
import {isAbsolute, join} from "node:path";

import type {CheckEntryKind, CheckFiles} from "nbook/plugins/projects/shared/check";

/** 读文本的上限：清单与身份文件都远小于它，更大的当作读不了。 */
const READ_LIMIT = 1024 * 1024;

function locate(root: string, path: string): string | null {
    if (path === "") return root;
    if (path.includes("\0") || isAbsolute(path) || path.split(/[\\/]/u).some((segment) => segment === ".." || segment === "")) return null;
    return join(root, ...path.split("/"));
}

const kindOf = (stats: {isFile(): boolean; isDirectory(): boolean}): CheckEntryKind => stats.isFile() ? "file" : stats.isDirectory() ? "directory" : "other";

export function diskFiles(root: string): CheckFiles {
    return {
        read: async (path) => {
            const absolute = locate(root, path);
            if (absolute === null) return null;
            try {
                const stats = await lstat(absolute);
                if (!stats.isFile() || stats.size > READ_LIMIT) return null;
                const bytes = await readFile(absolute);
                return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
            } catch {
                return null;
            }
        },
        list: async (directory) => {
            const absolute = locate(root, directory);
            if (absolute === null) return null;
            try {
                if (!(await lstat(absolute)).isDirectory()) return null;
                return (await readdir(absolute, {withFileTypes: true})).map((entry) => ({name: entry.name, kind: kindOf(entry)}));
            } catch {
                return null;
            }
        },
        stat: async (path) => {
            const absolute = locate(root, path);
            if (absolute === null) return null;
            try {
                return {kind: kindOf(await lstat(absolute))};
            } catch {
                return null;
            }
        },
    };
}
