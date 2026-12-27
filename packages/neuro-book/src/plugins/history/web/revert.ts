/**
 * 窗口里的撤回（docs/specs/workspace/history.md 输出 14、15）：撤回会改写开着的稿子，所以先把这些文件在编辑器里结算好，
 * 再请项目实例撤回。
 *
 * 先后：列出选中的改动 → 保存这些文件里没保存的修改 → 取租约（结算视图输入、等在途保存、挡住新保存）→ 再看一遍有没有
 * 没保存的修改 → 撤回 → 放开租约。
 * - 保存在前：撤回是拿磁盘上的当前内容做三方合并，没保存的字不在磁盘上，撤回之后编辑器只能把它们当成与磁盘冲突。
 * - 取租约后再看：保存与取租约之间用户还在打字，租约挡的是保存、不挡输入；这时放开租约重来，最多三遍，还有就交回
 *   `documents-blocked`，一个字都不写。
 * - 撤回期间用户照样能打字：这些字在编辑器里是没保存的修改，撤回写盘后编辑器按它的磁盘冲突处理，不丢（已知限制写在 Spec）。
 * - 租约总以 `done` 结束：撤回的结果未知（断线、超时）时也一样。项目端的写入带着读到的内容哈希，之后用户保存的新版本让它
 *   重读重合并，不会盖掉；挡着保存等一个不会再来的结果反而让用户的字存不下来。
 */

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {DocumentCoordinator, DocumentLease} from "nbook/plugins/editor/shared/contracts";

import {historyProjectContract} from "../shared/contracts";
import type {HistoryRevert, RevertCallOptions, RevertOutcome, RevertSelector} from "../shared/contracts";

const PROJECT = "project://";
/** 保存后、取租约前又有了没保存的修改时，重来的次数上限。 */
const SETTLE_ATTEMPTS = 3;

export interface RevertOptions {
    readonly client: Pick<RemoteClient<typeof historyProjectContract>, "changes" | "latest" | "revert" | "restore">;
    /** 编辑器的文档协调服务；窗口里没有编辑器时为 null，直接撤回。 */
    readonly documents: DocumentCoordinator | null;
}

export function createHistoryRevert(options: RevertOptions): HistoryRevert {
    const {client, documents} = options;

    /** 结算这些地址下的文档并取租约；挡着的文档交回它们的地址。 */
    const settle = async (addresses: ReadonlyArray<string>): Promise<{readonly ok: true; readonly lease: DocumentLease | null} | {readonly ok: false; readonly documents: ReadonlyArray<string>}> => {
        if (documents === null) return {ok: true, lease: null};
        let blocked: ReadonlyArray<string> = [];
        for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt += 1) {
            const failed = (await documents.save(addresses)).filter((result) => !result.ok).map((result) => result.address);
            if (failed.length > 0) return {ok: false, documents: failed};
            const begun = await documents.begin(addresses);
            if (!begun.ok) return {ok: false, documents: begun.documents.map((document) => document.address)};
            // 租约挡住了保存；此刻还 dirty 的是保存之后打的字，放开租约回去再存一遍。
            blocked = documents.affected(addresses).map((document) => document.address);
            if (blocked.length === 0) return {ok: true, lease: begun.lease};
            begun.lease.end({kind: "done"});
        }
        return {ok: false, documents: blocked};
    };

    return {
        latest: async (address) => {
            if (!address.startsWith(PROJECT)) return null;
            const found = await client.latest({path: address.slice(PROJECT.length)});
            return found.ok ? found.value.groups[0] ?? null : null;
        },
        restore: async (address, ref) => {
            if (!address.startsWith(PROJECT)) return {status: "failed", code: "not-found"};
            const settled = await settle([address]);
            if (!settled.ok) return {status: "documents-blocked", documents: settled.documents};
            try {
                const restored = await client.restore({path: address.slice(PROJECT.length), ref});
                return restored.ok ? restored.value : {status: "failed", code: restored.code};
            } finally {
                settled.lease?.end({kind: "done"});
            }
        },
        revert: async (selector: RevertSelector, callOptions?: RevertCallOptions): Promise<RevertOutcome> => {
            const listed = await client.changes({selector: "groups" in selector ? {groups: [...selector.groups]} : {session: selector.session, entries: [...selector.entries]}});
            if (!listed.ok) return {status: "failed", code: listed.code};
            if (!listed.value.available) return {status: "failed", code: "history-unavailable"};
            const entries = listed.value.groups.flatMap((group) => group.entries).filter((entry) => !entry.reverted);
            if (entries.length === 0) return {status: "nothing", files: []};
            const addresses = [...new Set(entries.map((entry) => `project://${entry.path}`))];
            const settled = await settle(addresses);
            if (!settled.ok) return {status: "documents-blocked", documents: settled.documents};
            const skipFlag = callOptions?.skipConflicts === true ? {skipConflicts: true} : {};
            try {
                const reverted = await client.revert("groups" in selector ? {groups: [...selector.groups], ...skipFlag} : {entries: entries.map((entry) => entry.id), ...skipFlag});
                return reverted.ok ? reverted.value : {status: "failed", code: reverted.code};
            } finally {
                settled.lease?.end({kind: "done"});
            }
        },
    };
}
