/**
 * 审批按磁盘展开 shell 参数里的通配符时读目录（docs/specs/agent/permissions.md 输出 16）。只读：`readdir`、`lstat`；方言单元不碰磁盘，
 * 读盘集中在这里。
 */

import {lstat, readdir} from "node:fs/promises";

import type {DirectoryReader} from "../commands/index.js";

/** 不存在、路径中间不是目录：按“没有”交回；别的错误抛给展开，整个按算不出来。 */
const missing = (error: unknown): boolean => {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR";
};

export const diskReader: DirectoryReader = {
    async names(path) {
        try {
            return await readdir(path);
        } catch (error) {
            if (missing(error)) return null;
            throw error;
        }
    },
    async kind(path) {
        try {
            return (await lstat(path)).isDirectory() ? "directory" : "other";
        } catch (error) {
            if (missing(error)) return null;
            throw error;
        }
    },
};
