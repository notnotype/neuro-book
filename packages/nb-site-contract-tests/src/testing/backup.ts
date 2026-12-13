/**
 * 核对备份：按 `site.operations` 副作用与数据一节写明的布局（`<数据目录>/backups/<UTC 时间>/<模块>.db`）找到副本，
 * 只读打开、跑 SQLite 自己的 `quick_check`。备份核对不读被测模块的表：“副本是可以打开的一致快照”（输出 6）只需要 SQLite 认得它。
 * 文件末尾另有两个读运行中数据目录的只读辅助（凭证行数、发布者冻结状态）：拨了模块时钟之后没法再登录，只能直接读库。
 */

import {Database} from "bun:sqlite";
import {readdirSync} from "node:fs";
import {join} from "node:path";

/** 一份完整备份的目录名：UTC 时间到毫秒，例如 `20261124T031500123Z`（Spec 的数据目录布局）。 */
export const BACKUP_NAME = /^\d{8}T\d{9}Z$/u;

export function backupsDir(dataDir: string): string {
    return join(dataDir, "backups");
}

/** `backups/` 下名字是备份时间的目录，按名字排序（定宽数字，即按时间）。`backups/` 不存在时为空。 */
export function listBackups(dataDir: string): string[] {
    let entries;
    try {
        entries = readdirSync(backupsDir(dataDir), {withFileTypes: true});
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
    }
    return entries
        .filter((entry) => entry.isDirectory() && BACKUP_NAME.test(entry.name))
        .map((entry) => entry.name)
        .sort();
}

/** 只读打开一个副本，返回 `PRAGMA quick_check` 的每一行；一致的库只有一行 `ok`。打不开时照常抛出。 */
export function quickCheck(path: string): string[] {
    const db = new Database(path, {readonly: true});
    try {
        return db
            .query<{quick_check: string}, []>("PRAGMA quick_check")
            .all()
            .map((row) => row.quick_check);
    } finally {
        db.close();
    }
}

/** 账号站库里还剩多少条一方派生会话凭证行（`site.oauth-provider` 输出 18：过期再过 1 天宽限后由清理任务删除）。只读，服务在跑时也能读。 */
export function countFirstPartyGrants(dataDir: string): number {
    const db = new Database(join(dataDir, "identity.db"), {readonly: true});
    try {
        return db.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n;
    } finally {
        db.close();
    }
}

/** 市场库里某个发布者名的状态与冻结原因；没有这个发布者名时为 null。只读。 */
export function readPublisherFreeze(dataDir: string, name: string): {readonly state: string; readonly frozen_reason: string | null} | null {
    const db = new Database(join(dataDir, "market.db"), {readonly: true});
    try {
        return db.query<{state: string; frozen_reason: string | null}, [string]>(`SELECT state, frozen_reason FROM publishers WHERE name = ?`).get(name);
    } finally {
        db.close();
    }
}
