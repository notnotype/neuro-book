/**
 * 小说站抽象 `BlobStore`（ADR 0065 / `site.novels` 副作用与数据）：
 * 第一版落本地 `<dataDir>/blobs/novels/<前两位>/<sha256>.<ext>`，与 `nb-site-server` 的 `backupBlobs` 约定严格对齐。
 * 所有相对路径 POSIX `/` 分隔、内容不可变（按内容 SHA-256 寻址）、落盘经临时文件 + `fsyncSync` + 原子改名。
 */

import {chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {sha256Hex} from "./crypto";

const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;

export interface BlobStore {
    /** 原子存入不可变对象，返回相对 `<dataDir>/blobs/novels/` 的 POSIX 路径（如 `covers/ab/<sha256>.png`）。 */
    put(category: "covers", bytes: Uint8Array, ext: string): string;
    /** 读取指定相对路径的字节；缺失或非普通文件返回 `null`。 */
    get(relPath: string): Uint8Array | null;
    /** 删除指定相对路径（仅在确认数据库零引用且过宽限期后由 `purge` 调用）。 */
    remove(relPath: string): void;
}

function assertSafeRelPath(relPath: string): readonly string[] {
    if (relPath === "" || relPath.startsWith("/") || relPath.endsWith("/") || relPath.includes("\\") || relPath.includes("\0")) {
        throw new Error("unsafe blob relative path");
    }
    const segments = relPath.split("/");
    for (const seg of segments) {
        if (seg === "" || seg === "." || seg === "..") throw new Error("unsafe blob relative path segment");
    }
    return segments;
}

export function createLocalBlobStore(dataDir: string): BlobStore {
    const rootDir = join(dataDir, "blobs", "novels");

    return {
        put(category: "covers", bytes: Uint8Array, ext: string): string {
            const safeExt = ext.replace(/[^a-z0-9]/gu, "").toLowerCase();
            if (safeExt === "") throw new Error("invalid blob extension");
            const hash = sha256Hex(bytes);
            const shard = hash.slice(0, 2);
            const relPath = `${category}/${shard}/${hash}.${safeExt}`;
            const dir = join(rootDir, category, shard);
            mkdirSync(dir, {recursive: true, mode: PRIVATE_DIR_MODE});
            const finalPath = join(dir, `${hash}.${safeExt}`);
            try {
                const st = lstatSync(finalPath);
                if (!st.isSymbolicLink() && st.isFile() && st.size === bytes.byteLength) {
                    return relPath;
                }
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            }
            const tmpPath = `${finalPath}.tmp.${String(process.pid)}.${String(Date.now())}.${Math.random().toString(16).slice(2, 8)}`;
            let fd: number | undefined;
            try {
                writeFileSync(tmpPath, bytes, {mode: PRIVATE_FILE_MODE});
                chmodSync(tmpPath, PRIVATE_FILE_MODE);
                fd = openSync(tmpPath, "r+");
                fsyncSync(fd);
                closeSync(fd);
                fd = undefined;
                renameSync(tmpPath, finalPath);
            } catch (error) {
                if (fd !== undefined) {
                    try {
                        closeSync(fd);
                    } catch {
                        // ignore
                    }
                }
                rmSync(tmpPath, {force: true});
                throw error;
            }
            return relPath;
        },

        get(relPath: string): Uint8Array | null {
            const segments = assertSafeRelPath(relPath);
            const fullPath = join(rootDir, ...segments);
            try {
                const st = lstatSync(fullPath);
                if (st.isSymbolicLink() || !st.isFile()) return null;
                return new Uint8Array(readFileSync(fullPath));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
                throw error;
            }
        },

        remove(relPath: string): void {
            const segments = assertSafeRelPath(relPath);
            const fullPath = join(rootDir, ...segments);
            rmSync(fullPath, {force: true});
        },
    };
}
