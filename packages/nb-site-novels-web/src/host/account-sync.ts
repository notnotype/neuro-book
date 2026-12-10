/**
 * 把阅读同步引擎（`reading-sync.ts`）接到会话上：谁登录了、什么时候拉、退出时本机留什么。
 *
 * 阅读存档与偏好在账号登录后属于这个账号，所以要防两件事：
 * - 同一个浏览器换账号：上一个账号的存档不能被推进下一个账号。本机记着“这份存档最后同步给了谁”（`SYNC_OWNER_KEY`），
 *   登录的不是同一个人就先清空本机存档再拉。游客期间读过的书没有属主，第一次登录时并进那个账号（这是并入，不是泄露）。
 * - 主动退出：先把待推的冲刷掉，再清本机存档与属主记录，下一个人用这个浏览器时是干净的；这些数据在账号里，再登录会拉回来。
 */
import type {NovelsApiClient} from "../http/api";
import {createReadingSync, READER_PREFS_STAMP_KEY, type ReadingSync} from "./reading-sync";
import {listReadingPositions, removeReadingPosition} from "./storage";

export const SYNC_OWNER_KEY = "nb-site-novels.sync-owner";

/** 退出前最多等这么久让待推的位置推完。 */
const LOGOUT_FLUSH_WAIT_MS = 3_000;

export interface AccountSync {
    /** 会话确认已登录（`userId`）或已确认没登录（`null`）时调；同一个人重复调不会重复拉。 */
    onSession(userId: number | null): void;
    /** 阅读器写了某本书的本机位置之后调；没登录时什么都不做。 */
    notePositionWritten(workId: string): void;
    /** 阅读偏好被用户改了之后调；没登录时什么都不做。 */
    notePrefsChanged(): void;
    /** 页面隐藏时调：把待推的用 keepalive 推掉。 */
    flushOnHide(): void;
    /** 主动退出前调：把待推的冲刷掉（退出之后会话没了，推不出去）。 */
    beforeLogout(): Promise<void>;
    /** 退出成功之后调：停掉同步，清本机存档与属主。退出失败时不调，会话还在，同步照常。 */
    afterLogout(): void;
}

function clearLocalReading(storage: Storage | null): void {
    for (const {workId} of listReadingPositions(storage)) removeReadingPosition(storage, workId);
    try {
        storage?.removeItem(READER_PREFS_STAMP_KEY);
        storage?.removeItem(SYNC_OWNER_KEY);
    } catch {
        // 存储不可用时没有本机数据可留
    }
}

export function createAccountSync(options: {
    readonly api: NovelsApiClient;
    readonly storage: Storage | null;
    /** 同步写了本机存档或偏好之后调。 */
    readonly onLocalChanged?: () => void;
    /** 本机存档的属主已不是当前账号（另一个标签页退出或换了账号）：引擎已停，宿主应重新确认会话。 */
    readonly onOwnerLost?: () => void;
    /** 退出前等待冲刷的上限毫秒数，缺省 3 秒；测试里注入短的。 */
    readonly logoutFlushWaitMs?: number;
}): AccountSync {
    const {api, storage} = options;
    let engine: ReadingSync | null = null;
    let currentUser: number | null = null;

    function stop(): void {
        engine?.dispose();
        engine = null;
        currentUser = null;
    }

    return {
        onSession(userId) {
            if (userId === currentUser) return;
            stop();
            if (userId === null) return;
            try {
                const owner = storage?.getItem(SYNC_OWNER_KEY) ?? null;
                if (owner !== null && owner !== String(userId)) clearLocalReading(storage);
                storage?.setItem(SYNC_OWNER_KEY, String(userId));
            } catch {
                // 读不到属主就按没有属主处理：并入
            }
            currentUser = userId;
            engine = createReadingSync({
                api,
                storage,
                onLocalChanged: options.onLocalChanged,
                ownerLost: () => {
                    try {
                        return storage !== null && storage.getItem(SYNC_OWNER_KEY) !== String(userId);
                    } catch {
                        return false;
                    }
                },
                onOwnerLost() {
                    stop();
                    options.onOwnerLost?.();
                },
            });
            void engine.pull();
        },
        notePositionWritten: (workId) => engine?.notePositionWritten(workId),
        notePrefsChanged: () => engine?.notePrefsChanged(),
        flushOnHide() {
            void engine?.flush({keepalive: true});
        },
        async beforeLogout() {
            // 推送没有超时：网络卡住时不能让退出按钮一直转，到点放弃（没推出去的位置本机已有，账号里没有）
            await Promise.race([engine?.flush(), new Promise<void>((resolve) => setTimeout(resolve, options.logoutFlushWaitMs ?? LOGOUT_FLUSH_WAIT_MS))]);
        },
        afterLogout() {
            stop();
            clearLocalReading(storage);
        },
    };
}
