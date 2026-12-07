/**
 * 磁盘剩余空间水位检查（`site.novels` 输出 13）：
 * 低于配置安全水位时拒收封面上传与导入暂存，回 507 `storage_low` 并写 warn 日志。
 */

import {statfsSync} from "node:fs";

import {NovelsFailure} from "./errors";
import type {NovelsLog} from "./log";

export function assertDiskSpaceAvailable(dataDir: string, minFreeBytes: number, log: NovelsLog): void {
    if (minFreeBytes <= 0) return;
    let freeBytes: number;
    try {
        const stats = statfsSync(dataDir);
        freeBytes = Number(stats.bavail) * Number(stats.bsize);
    } catch (error) {
        log.warn("novels.storage_statfs_failed", "could not inspect free disk space", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
        return;
    }
    if (Number.isFinite(freeBytes) && freeBytes < minFreeBytes) {
        log.warn("novels.storage_low", "available disk space below configured threshold", {
            freeBytes,
            minFreeBytes,
        });
        throw new NovelsFailure("storage_low", "server storage is low");
    }
}
