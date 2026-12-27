/**
 * 批量写盘前的编辑器文档三遍收敛结算（docs/specs/search/search.md 输出 16、docs/specs/workspace/history.md 输出 14）：
 * 先 `save` 将已打开的 dirty 文档保存为独立基线，再 `begin` 刷入视图缓冲并冻结新保存，最后 `affected` 复核在异步保存与加租约间隙中
 * 用户是否又敲入新字；若仍有未保存输入则释放租约重试，最多 `maxAttempts` 遍。
 *
 * 严禁先 `begin` 再 `save`：租约会挡住后续保存，自己等自己形成死锁。
 */

import type {DocumentCoordinator, DocumentLease} from "./contracts";

export const DEFAULT_BATCH_SETTLE_ATTEMPTS = 3;

export type BatchSettleResult =
    | {readonly ok: true; readonly lease: DocumentLease | null}
    | {readonly ok: false; readonly documents: ReadonlyArray<string>};

export async function settleDocumentsForBatch(
    coordinator: DocumentCoordinator | null,
    addresses: ReadonlyArray<string>,
    maxAttempts = DEFAULT_BATCH_SETTLE_ATTEMPTS,
): Promise<BatchSettleResult> {
    if (coordinator === null || addresses.length === 0) return {ok: true, lease: null};
    let blocked: ReadonlyArray<string> = [];
    const attempts = Math.max(1, maxAttempts);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const failed = (await coordinator.save(addresses)).filter((result) => !result.ok).map((result) => result.address);
        if (failed.length > 0) return {ok: false, documents: failed};
        const begun = await coordinator.begin(addresses);
        if (!begun.ok) return {ok: false, documents: begun.documents.map((document) => document.address)};
        blocked = coordinator.affected(addresses).map((document) => document.address);
        if (blocked.length === 0) return {ok: true, lease: begun.lease};
        begun.lease.end({kind: "done"});
    }
    return {ok: false, documents: blocked};
}
