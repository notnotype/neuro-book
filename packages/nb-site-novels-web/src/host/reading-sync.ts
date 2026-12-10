/**
 * 阅读位置与阅读偏好的账号同步引擎（w00062 t04 plan 的“同步语义”）。只对登录用户创建；游客不创建它，行为与以前完全一致。
 *
 * 本机存储（`storage.ts`）仍是阅读器的即时存储，引擎只在它与服务端之间搬数据：
 * - `pull()`：会话确认已登录时调一次。拉服务端数据，按 `reading-sync-plan.ts` 的规则写本机、推本机更新的部分。
 * - `notePositionWritten(workId)`、`notePrefsChanged()`：阅读器写了本机之后告诉引擎；它去抖后批量推，页面隐藏时 `keepalive` 冲刷。
 *
 * 没有持久化的“待推队列”：推失败或页面关掉时，下次 `pull()` 会按时间戳重新算出哪些要推（本机比服务端新的就是待推的），
 * 所以失败只是延后，不会丢。推送的结果只用来决定是否清掉内存里的待推标记，`stale` 与 `skipped` 都算处理完。
 *
 * 并发：`pull()` 同一时刻只跑一个（再调等同一个）；拉到结果后“取本机快照、算计划、写本机”在同一个同步段里完成，
 * 阅读器不会在中间插进一条新位置被覆盖。
 */
import type {ReaderPrefsDoc, SyncedReadingPosition} from "@notnotype/nb-site-novels-contract/constants";
import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";

import type {ApiResult, NovelsApiClient} from "../http/api";
import {planPositionSync, planPrefsSync, type LocalPrefsStamp} from "./reading-sync-plan";
import {listReadingPositions, readReadingPosition, READER_PREFS_KEY, removeReadingPosition, writeReadingPosition} from "./storage";

/** 本机偏好最后一次被用户改动的毫秒时间戳；偏好本身存在 `READER_PREFS_KEY`，`nb-reader` 不管时间，所以另存一个键。 */
export const READER_PREFS_STAMP_KEY = "nb-site-novels.reader-prefs-at";

/** 推送的合并窗口：持续阅读时每个标签页至多每 10 秒推一次，多设备同时读也远低于账号 60 次每分钟的同步限流。 */
const DEFAULT_DEBOUNCE_MS = 10_000;
const PREFS_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,31}$/u;

export interface ReadingSyncOptions {
    readonly api: Pick<NovelsApiClient, "getReadingSync" | "pushReadingPositions" | "pushReaderPrefs">;
    readonly storage: Storage | null;
    readonly now?: () => number;
    readonly debounceMs?: number;
    readonly setTimer?: (callback: () => void, ms: number) => unknown;
    readonly clearTimer?: (handle: unknown) => void;
    /** 同步写了本机阅读存档或偏好之后调：首页“继续阅读”条与已挂载的阅读器、设置页据此重读。 */
    readonly onLocalChanged?: () => void;
    /**
     * 推送前问一句：本机存档现在还是这个引擎的账号的吗。同一浏览器的另一个标签页可能已经退出或换了账号，
     * cookie 与 localStorage 是各标签页共享的，这时再推会把读到的位置记到新账号名下。返回 true 表示已不是，
     * 引擎丢掉待推的并调 `onOwnerLost`（宿主据此停掉引擎、重新确认会话）。
     */
    readonly ownerLost?: () => boolean;
    readonly onOwnerLost?: () => void;
}

export interface ReadingSync {
    pull(): Promise<boolean>;
    notePositionWritten(workId: string): void;
    notePrefsChanged(): void;
    /** 马上推掉待推的；页面隐藏时用 `keepalive`。 */
    flush(options?: {keepalive?: boolean}): Promise<void>;
    dispose(): void;
}

/** 从本机读出偏好文档：只收合同允许的形状（键名模式、至多 16 个键、值为短串、数或布尔），其余丢掉。 */
export function readLocalPrefsDoc(storage: Storage | null): LocalPrefsStamp {
    const empty: LocalPrefsStamp = {prefs: {}, updatedAt: null};
    if (storage === null) return empty;
    try {
        const stamp = Number(storage.getItem(READER_PREFS_STAMP_KEY));
        const raw = storage.getItem(READER_PREFS_KEY);
        const parsed: unknown = raw === null ? {} : JSON.parse(raw);
        const prefs: ReaderPrefsDoc = {};
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            for (const [key, value] of Object.entries(parsed)) {
                if (Object.keys(prefs).length >= NOVELS_LIMITS.readerPrefsMaxKeys) break;
                if (!PREFS_KEY_PATTERN.test(key)) continue;
                if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.length <= 32)) {
                    prefs[key] = value;
                }
            }
        }
        return {prefs, updatedAt: Number.isFinite(stamp) && stamp > 0 ? stamp : null};
    } catch {
        return empty;
    }
}

function writeLocalPrefs(storage: Storage | null, prefs: ReaderPrefsDoc, updatedAt: number): void {
    if (storage === null) return;
    try {
        storage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
        storage.setItem(READER_PREFS_STAMP_KEY, String(updatedAt));
    } catch {
        // 存储不可用时静默降级，同步照常按内存里的状态进行
    }
}

export function createReadingSync(options: ReadingSyncOptions): ReadingSync {
    const {api, storage} = options;
    const now = options.now ?? Date.now;
    const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

    const pendingWorks = new Set<string>();
    let prefsDirty = false;
    let timer: unknown = null;
    let pulling: Promise<boolean> | null = null;
    let flushing: Promise<void> = Promise.resolve();
    let disposed = false;

    /** 本机存档已不属于这个引擎的账号：丢掉待推的、通知宿主。每次推送前调。 */
    function lostOwner(): boolean {
        if (options.ownerLost?.() !== true) return false;
        pendingWorks.clear();
        prefsDirty = false;
        disposed = true;
        options.onOwnerLost?.();
        return true;
    }

    function schedule(): void {
        if (disposed || timer !== null) return;
        timer = setTimer(() => {
            timer = null;
            void flush();
        }, debounceMs);
    }

    function positionsOf(workIds: Iterable<string>): SyncedReadingPosition[] {
        const items: SyncedReadingPosition[] = [];
        for (const workId of workIds) {
            const position = readReadingPosition(storage, workId);
            if (position === null) continue;
            items.push({
                workId,
                chapterId: position.chapterId,
                paragraphKey: position.paragraphKey ?? null,
                blockIndex: position.blockIndex ?? null,
                updatedAt: Math.max(1, Math.trunc(position.updatedAt)),
            });
        }
        return items;
    }

    async function pushPositions(items: readonly SyncedReadingPosition[], keepalive: boolean): Promise<boolean> {
        let ok = true;
        // 一次至多 readingPushItemsMax 条；keepalive 的请求体有 64 KB 上限，20 条远低于它
        for (let start = 0; start < items.length; start += NOVELS_LIMITS.readingPushItemsMax) {
            const res: ApiResult<unknown> = await api.pushReadingPositions({items: items.slice(start, start + NOVELS_LIMITS.readingPushItemsMax)}, {keepalive});
            if (!res.ok) ok = false;
        }
        return ok;
    }

    async function pushPrefs(keepalive: boolean): Promise<boolean> {
        const local = readLocalPrefsDoc(storage);
        if (local.updatedAt === null) return true;
        const res = await api.pushReaderPrefs({prefs: local.prefs, updatedAt: local.updatedAt}, {keepalive});
        return res.ok;
    }

    function flush(flushOptions: {keepalive?: boolean} = {}): Promise<void> {
        if (timer !== null) {
            clearTimer(timer);
            timer = null;
        }
        const keepalive = flushOptions.keepalive === true;
        const run = async (): Promise<void> => {
            if (disposed || lostOwner()) return;
            const works = [...pendingWorks];
            const prefs = prefsDirty;
            pendingWorks.clear();
            prefsDirty = false;
            if (works.length > 0 && !(await pushPositions(positionsOf(works), keepalive))) {
                for (const workId of works) pendingWorks.add(workId);
            }
            if (prefs && !(await pushPrefs(keepalive))) prefsDirty = true;
        };
        // 串行：上一次推还没回来时，新的等它，避免同一本书的两次推在网络上乱序。
        // keepalive 的冲刷不等：它在页面转入后台时发，排在慢请求后面会等到页面被卸载也发不出去；服务端按时间戳取新，乱序无害。
        flushing = keepalive ? Promise.all([flushing, run()]).then(() => undefined) : flushing.then(run);
        return flushing;
    }

    async function runPull(): Promise<boolean> {
        const res = await api.getReadingSync();
        if (!res.ok || disposed) return false;
        const sync = res.value;

        // 下面到写完本机之间没有 await：阅读器不会在中间写进新位置
        const positionPlan = planPositionSync(listReadingPositions(storage), sync);
        const prefsPlan = planPrefsSync(readLocalPrefsDoc(storage), sync.prefs);
        for (const item of positionPlan.writeLocal) writeReadingPosition(storage, item.workId, item.position);
        for (const workId of positionPlan.removeLocal) removeReadingPosition(storage, workId);
        if (prefsPlan.kind === "adopt") writeLocalPrefs(storage, prefsPlan.prefs, prefsPlan.updatedAt);
        if (positionPlan.writeLocal.length > 0 || positionPlan.removeLocal.length > 0 || prefsPlan.kind === "adopt") options.onLocalChanged?.();

        if (lostOwner()) return false;
        const pushed = await pushPositions(positionPlan.push, false);
        const prefsPushed = prefsPlan.kind === "push" ? (await api.pushReaderPrefs({prefs: prefsPlan.prefs, updatedAt: prefsPlan.updatedAt})).ok : true;
        return pushed && prefsPushed;
    }

    return {
        pull() {
            pulling ??= runPull().finally(() => {
                pulling = null;
            });
            return pulling;
        },
        notePositionWritten(workId) {
            if (disposed || workId === "") return;
            pendingWorks.add(workId);
            schedule();
        },
        notePrefsChanged() {
            if (disposed) return;
            try {
                storage?.setItem(READER_PREFS_STAMP_KEY, String(now()));
            } catch {
                // 存不下时间戳就没法比较新旧，这次改动只在本机生效
                return;
            }
            prefsDirty = true;
            schedule();
        },
        flush,
        dispose() {
            disposed = true;
            if (timer !== null) clearTimer(timer);
            timer = null;
        },
    };
}
