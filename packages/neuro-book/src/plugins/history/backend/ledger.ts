/**
 * 账本的打开与记账者（docs/specs/workspace/history.md 输出 1–3、12）。
 *
 * 一本书一份账本 `<书>/.nbook/history.sqlite`。同一本书可能被两个 NeuroBook 同时打开（runtime/projects.md 允许）：先拿到
 * `history.lock` 的项目实例接管账本，后开的不记账（nb-history 是单进程单写者）。锁是进程级的，进程怎么结束都会放掉。
 */

import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import type {FileLock} from "@notnotype/nb-flock";
import {HistoryFormatError, WorkspaceHistory} from "@notnotype/nb-history";
import type {OperationActor} from "@notnotype/nb-history";

import type {ChangeSource as FilesSource, Ledger} from "nbook/plugins/files/shared/contracts";

/** 记账时作者的身份：本机只有一个作者。 */
export const LOCAL_USER = "local";

/** 32 MB 以内的版本存内容（与记账槽交来字节的上限一致）。 */
const SNAPSHOT_LIMIT = 32 * 1024 * 1024;

export type OpenedLedger =
    | {readonly ok: true; readonly history: WorkspaceHistory; close(): Promise<void>}
    | {readonly ok: false; readonly reason: "locked" | "format" | "failed"; readonly detail: string};

/** 拿锁、打开账本、按缺省保留策略清理一次。拿不到锁、格式比本程序新、打不开时不接管。 */
export async function openLedger(projectRoot: string): Promise<OpenedLedger> {
    const directory = join(projectRoot, ".nbook");
    let lock: FileLock | null;
    try {
        await mkdir(directory, {recursive: true});
        lock = tryLock(join(directory, "history.lock"));
    } catch (error) {
        return {ok: false, reason: "failed", detail: `账本的锁拿不到：${String(error)}`};
    }
    if (lock === null) return {ok: false, reason: "locked", detail: "这本书在另一个 NeuroBook 里也开着，它的账本由那边记"};
    try {
        const history = await WorkspaceHistory.open({databasePath: join(directory, "history.sqlite"), config: {maxSnapshotBytes: SNAPSHOT_LIMIT}});
        // 打开之后的失败先关连接再放锁：放了锁另一个进程就能接管，不能还留着这边的连接。
        await history.prune().catch(async (error: unknown) => {
            await history.close().catch(() => undefined);
            throw error;
        });
        const held = lock;
        return {
            ok: true,
            history,
            close: async () => {
                try {
                    await history.close();
                } finally {
                    held.release();
                }
            },
        };
    } catch (error) {
        lock.release();
        if (error instanceof HistoryFormatError) return {ok: false, reason: "format", detail: error.message};
        return {ok: false, reason: "failed", detail: `账本打不开：${String(error)}`};
    }
}

/** Files 的写入来源 → 账本的操作者。 */
export function actorOf(source: FilesSource): OperationActor {
    switch (source.kind) {
        case "user":
            return source.restore === true ? {kind: "user", userId: LOCAL_USER, restore: true} : {kind: "user", userId: LOCAL_USER};
        case "agent":
            return source.entry === undefined ? {kind: "agent", sessionId: source.session} : {kind: "agent", sessionId: source.session, entryId: source.entry};
        case "system":
            return {kind: "system", source: source.plugin ?? "nbook"};
        case "external":
            return {kind: "external"};
    }
}

/**
 * 记账者：交来的一条只做一次账本写入。它在 Files 提交的锁里被调用，所以不能等任何别的东西（例如撤回）：撤回从不持有账本的
 * 写队列去等 Files 的写入，这里也就不会互等。
 */
export function ledgerFor(history: WorkspaceHistory): Ledger {
    return {
        record: async (entry) => {
            if (entry.root !== "project") return;
            await history.record({
                actor: actorOf(entry.source),
                path: entry.path,
                before: entry.before,
                after: entry.after,
                ...(entry.group === undefined ? {} : {group: entry.group}),
            });
        },
    };
}
