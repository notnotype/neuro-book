/**
 * 阅读位置与阅读偏好的账号同步：把“本机有什么、服务端有什么”算成“要做哪几件事”的纯函数（w00062 t04 plan 的“同步语义”）。
 * 不碰存储与网络，所以每条规则都能用输入输出直接测；落地（写本机、推服务端、去抖、冲刷）在 `reading-sync.ts`。
 *
 * 每部作品只有三方：本机记录 L、服务端有效记录 S、服务端删除标记 R，各有一个毫秒时间戳（`updatedAt`、`removedAt`）。
 * 规则只有一条主线，谁的时间戳大听谁的；相等时服务端胜，与服务端的取新规则一致，两端同一时刻互推不会来回覆盖：
 * - S 存在：S 新（或本机没有）就写本机；L 新就推；相等不动。
 * - 只有 R：L 不比 R 新就删本机（它是另一台设备删掉的）；L 比 R 新说明删除之后又读过，推上去复活。
 * - 都没有：本机独有的记录推上去。登录后第一次同步时，游客期间读过的书就是这样并进账号的。
 */
import type {ReaderPrefsDoc, ReadingSyncResponse, SyncedReadingPosition} from "@notnotype/nb-site-novels-contract/constants";

import type {ReadingPosition, StoredReadingPosition} from "./storage";

export interface PositionSyncPlan {
    /** 服务端更新：写进本机。不带 `scrollTop`、`pageIndex`，它们依赖设备版面，不同步。 */
    readonly writeLocal: readonly {readonly workId: string; readonly position: ReadingPosition}[];
    /** 另一台设备删除了：从本机删。 */
    readonly removeLocal: readonly string[];
    /** 本机更新：推给服务端。 */
    readonly push: readonly SyncedReadingPosition[];
}

export function planPositionSync(local: readonly StoredReadingPosition[], sync: ReadingSyncResponse): PositionSyncPlan {
    const serverByWork = new Map(sync.positions.map((item) => [item.workId, item]));
    const removedByWork = new Map(sync.removals.map((item) => [item.workId, item.removedAt]));
    const writeLocal: {workId: string; position: ReadingPosition}[] = [];
    const removeLocal: string[] = [];
    const push: SyncedReadingPosition[] = [];
    const localWorks = new Set<string>();

    for (const {workId, position} of local) {
        localWorks.add(workId);
        const server = serverByWork.get(workId);
        const removedAt = removedByWork.get(workId);
        if (server !== undefined) {
            if (server.updatedAt >= position.updatedAt) {
                if (server.updatedAt > position.updatedAt) writeLocal.push({workId, position: fromServer(server)});
            } else {
                push.push(toServer(workId, position));
            }
        } else if (removedAt !== undefined && position.updatedAt <= removedAt) {
            removeLocal.push(workId);
        } else {
            push.push(toServer(workId, position));
        }
    }
    // 服务端有、本机没有：新设备或清过存储，拉下来
    for (const server of sync.positions) {
        if (!localWorks.has(server.workId)) writeLocal.push({workId: server.workId, position: fromServer(server)});
    }
    return {writeLocal, removeLocal, push: push.sort((a, b) => b.updatedAt - a.updatedAt)};
}

function fromServer(item: SyncedReadingPosition): ReadingPosition {
    return {
        chapterId: item.chapterId,
        paragraphKey: item.paragraphKey,
        blockIndex: item.blockIndex ?? undefined,
        updatedAt: item.updatedAt,
    };
}

function toServer(workId: string, position: ReadingPosition): SyncedReadingPosition {
    return {
        workId,
        chapterId: position.chapterId,
        paragraphKey: position.paragraphKey ?? null,
        blockIndex: position.blockIndex ?? null,
        // 时间戳缺失的旧存档是 0，合同要求正整数；按 1 推，服务端有更新的记录时自然是 stale
        updatedAt: Math.max(1, Math.trunc(position.updatedAt)),
    };
}

export interface LocalPrefsStamp {
    readonly prefs: ReaderPrefsDoc;
    /** 本机偏好最后一次被用户改动的时刻；从没改过（只有缺省值）时为 null。 */
    readonly updatedAt: number | null;
}

export type PrefsSyncPlan =
    | {readonly kind: "none"}
    | {readonly kind: "adopt"; readonly prefs: ReaderPrefsDoc; readonly updatedAt: number}
    | {readonly kind: "push"; readonly prefs: ReaderPrefsDoc; readonly updatedAt: number};

/**
 * 偏好整份比较。本机没有时间戳说明用户在这台设备上从没改过，只有缺省值：不推（缺省值不该盖掉账号里的设置），有服务端的就采用。
 */
export function planPrefsSync(local: LocalPrefsStamp, server: ReadingSyncResponse["prefs"]): PrefsSyncPlan {
    if (server === null) {
        return local.updatedAt === null ? {kind: "none"} : {kind: "push", prefs: local.prefs, updatedAt: local.updatedAt};
    }
    if (local.updatedAt === null || server.updatedAt > local.updatedAt) {
        return {kind: "adopt", prefs: server.prefs, updatedAt: server.updatedAt};
    }
    if (local.updatedAt > server.updatedAt) return {kind: "push", prefs: local.prefs, updatedAt: local.updatedAt};
    return {kind: "none"};
}
