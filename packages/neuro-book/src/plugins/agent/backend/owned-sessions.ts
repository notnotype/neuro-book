/**
 * 有归属的根会话，与归属插件读自己会话的几个口子（docs/specs/agent/sessions.md 输出 36–38、40）：读索引、索引变化、活动、实际打开，让会话退役与换 Profile。
 *
 * 归属记在内存里：启动扫描、建会话、打开会话时登记。监听按插件过滤，过滤在通知的那一刻做，不在写入的那一刻做：建会话时索引先
 * 写好、归属后登记。
 */

import {randomUUID} from "node:crypto";

import type {SessionOwner, SessionIndexEntry, StorageResult} from "@notnotype/nb-harness/kernel/contracts";
import type {SessionOpened, SessionTable} from "@notnotype/nb-harness/kit/sessions";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {PushThrottle} from "nbook/shared/push-throttle";

import type {OwnedActivity, OwnedSessionsAccess, OwnedSessionOpened, StopDescendantsResult} from "../shared/contracts";
import type {Job, JobCenter} from "./jobs/center";
import {isLive} from "./jobs/center";
import type {SessionCatalog} from "./session-catalog";
import type {SessionRelations} from "./subagents/relations";

/** 两次 `onSessionsChanged` 之间至少隔这么久（sessions.md 输出 37）。 */
export const OWNED_SESSIONS_PUSH_MS = 1000;
/** `stopDescendants` 每一轮最多等这么久：正在派的子代理派出来、停下的任务收口。等不到的算停不下。 */
export const STOP_WAIT_MS = 10_000;
/** 停的途中可能又开出新的（正在派的子代理、收口时放行的话），一轮轮停到没有为止；到这么多轮还有就是有别处一直在开。 */
const STOP_ROUNDS = 16;

export interface OwnedSessionsOptions {
    /** 会话表在这个对象之后才建好。 */
    readonly table: () => SessionTable;
    readonly jobs: () => JobCenter;
    readonly entry: (sessionId: string) => Promise<StorageResult<SessionIndexEntry>>;
    readonly catalog: Pick<SessionCatalog, "onWritten">;
    readonly relations: Pick<SessionRelations, "rootOf">;
    readonly clock: RuntimeClock;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

type HeaderPart = Pick<SessionIndexEntry, "id" | "owner" | "caller">;

/** 归属只在根会话上：调用方是会话的（子会话）不算，同会话关系表认根的规则。 */
const ownerOf = (header: HeaderPart): SessionOwner | null => (header.owner === undefined || header.caller?.kind === "session" ? null : header.owner);

export class OwnedSessions {
    readonly #owners = new Map<string, SessionOwner>();
    readonly #notedListeners = new Set<(sessionId: string) => void>();
    readonly #openedListeners = new Set<(opened: SessionOpened) => void>();

    constructor(private readonly options: OwnedSessionsOptions) {}

    /** 有归属的根会话。 */
    has(sessionId: string): boolean {
        return this.#owners.has(sessionId);
    }

    /** 登记一个会话的归属；没有归属的与子会话不记。 */
    note(header: HeaderPart): void {
        const owner = ownerOf(header);
        if (owner === null || this.#owners.has(header.id)) return;
        this.#owners.set(header.id, owner);
        for (const listener of [...this.#notedListeners]) listener(header.id);
    }

    /** 会话表实际打开了一个会话。启动扫描漏掉的（那时读不了索引）在这里补上归属。 */
    opened(opened: SessionOpened): void {
        this.note(opened.header);
        for (const listener of [...this.#openedListeners]) listener(opened);
    }

    /** 核对归属：读会话头，不打开会话，也不看索引（索引只是缓存）。 */
    async #owned(plugin: string, sessionId: string): Promise<{readonly ok: true} | {readonly ok: false; readonly code: string; readonly detail?: unknown}> {
        this.options.table().gate();
        const header = await this.options.table().header(sessionId);
        if (!header.ok) return header;
        return ownerOf(header.value)?.plugin === plugin ? {ok: true} : {ok: false, code: "not-owner"};
    }

    /**
     * 停下一个根会话名下在跑的工作：先停后台任务（子代理的运行多半跟着一件任务），再停剩下的子会话运行（用户在子会话里自己开的）。
     * 都以用户的身份停，子会话里排着的话留着，同用户在界面上停一件任务。
     */
    async #stopDescendants(root: string): Promise<StopDescendantsResult> {
        const {options} = this;
        const jobs = options.jobs();
        const table = options.table();
        const under = (sessionId: string): boolean => options.relations.rootOf(sessionId) === root;
        const stopped = new Set<string>();
        const left = new Set<string>();
        const pending = (): {readonly jobs: Job[]; readonly runs: {readonly id: string; readonly runId?: string}[]} => ({
            jobs: jobs.live().filter((job) => under(job.owner) && !left.has(job.id)),
            runs: table.activityWithBackground().filter((item) => item.id !== root && item.state !== "held" && under(item.id) && !left.has(item.id)),
        });
        for (let round = 0; round < STOP_ROUNDS; round += 1) {
            const found = pending();
            if (found.jobs.length === 0 && found.runs.length === 0) return {ok: true, stopped: [...stopped], left: [...left]};
            const timeout = new AbortController();
            const cancel = options.clock.schedule(() => timeout.abort(), STOP_WAIT_MS);
            try {
                await Promise.all(found.jobs.map(async (job) => {
                    // 正在派的还停不了：等它派出来（下一轮停它）或没派成。
                    if (job.state === "starting") {
                        await jobs.until(() => job.state !== "starting" || jobs.get(job.id) === undefined, timeout.signal);
                        if (job.state === "starting" && jobs.get(job.id) !== undefined) left.add(job.id);
                        return;
                    }
                    const outcome = await jobs.kill(null, job.id).catch((error: unknown) => ({kind: "stop-failed" as const, code: error instanceof Error ? error.message : String(error)}));
                    if (typeof outcome === "object") {
                        left.add(job.id);
                        return;
                    }
                    // 停下之后任务才收口：不等的话下一轮又看到它。
                    await jobs.until(() => !isLive(job.state), timeout.signal);
                    (isLive(job.state) ? left : stopped).add(job.id);
                }));
                await Promise.all(pending().runs.map(async ({id, runId}) => {
                    const view = table.view(id);
                    const aborted = await view.abort({commandId: randomUUID(), keepQueue: true, ...(runId === undefined ? {} : {runId})});
                    if (!aborted.ok) left.add(id);
                    else if (aborted.value.aborted) stopped.add(id);
                    // 正在收口的停不了，等它收口；收口时又开了下一次的，下一轮停。
                    else if (runId !== undefined) await view.waitRun(runId);
                }));
            } finally {
                cancel();
            }
        }
        const rest = pending();
        return {ok: true, stopped: [...stopped], left: [...left, ...rest.jobs.map((job) => job.id), ...rest.runs.map((run) => run.id)]};
    }

    /** 一个归属插件看得到的那一份。 */
    accessFor(plugin: string): OwnedSessionsAccess {
        const {options} = this;
        const mine = (sessionId: string): boolean => this.#owners.get(sessionId)?.plugin === plugin;
        const activity = (): OwnedActivity[] => options.table().activityWithBackground().flatMap(({id, state}) => {
            const root = options.relations.rootOf(id);
            const owner = this.#owners.get(root);
            return owner?.plugin === plugin ? [{id, state, root, owner}] : [];
        });
        /** 监听者抛错只写诊断：不回到写日志、打开会话的调用栈里，也不影响别的监听者。 */
        const guarded = <T>(kind: string, listener: (value: T) => void) => (value: T): void => {
            try {
                listener(value);
            } catch (error) {
                options.report("owned-listener-failed", `an ${kind} listener of ${plugin} threw: ${error instanceof Error ? error.message : String(error)}`, {plugin});
            }
        };
        return {
            entry: async (sessionId) => {
                options.table().gate();
                const read = await options.entry(sessionId);
                if (!read.ok) return read;
                return ownerOf(read.value)?.plugin === plugin ? read : {ok: false, code: "not-owner"};
            },
            retire: async (sessionId) => {
                const owned = await this.#owned(plugin, sessionId);
                if (!owned.ok) return owned;
                // 键按会话固定：重复调用只交回第一次的结果，不再写日志。
                const retired = await options.table().view(sessionId).retire({commandId: `owned-retire-${sessionId}`});
                return retired.ok ? {ok: true} : {ok: false, code: retired.code, ...("detail" in retired && retired.detail !== undefined ? {detail: retired.detail} : {})};
            },
            stopDescendants: async (sessionId) => {
                const owned = await this.#owned(plugin, sessionId);
                return owned.ok ? this.#stopDescendants(sessionId) : owned;
            },
            changeProfile: async (sessionId, profile) => {
                // 登记过归属的不读会话头：实际打开的回调里同步调时，这条指令要排在引起这次打开的那条之前。
                if (!mine(sessionId)) {
                    const owned = await this.#owned(plugin, sessionId);
                    if (!owned.ok) return owned;
                }
                const changed = await options.table().view(sessionId, {kind: "user"}, {refusable: false}).changeProfile({commandId: randomUUID(), profile});
                return changed.ok ? {ok: true, changed: changed.value.changed} : {ok: false, code: changed.code, ...("detail" in changed && changed.detail !== undefined ? {detail: changed.detail} : {})};
            },
            onSessionsChanged: (listener) => {
                options.table().gate();
                const notify = guarded("onSessionsChanged", listener);
                const pending = new Set<string>();
                const throttle = new PushThrottle<readonly string[]>({
                    clock: options.clock,
                    intervalMs: OWNED_SESSIONS_PUSH_MS,
                    compute: () => {
                        const ids = [...pending];
                        pending.clear();
                        return ids;
                    },
                    push: notify,
                    failed: (error) => options.report("owned-listener-failed", `notifying ${plugin} of session changes failed: ${error instanceof Error ? error.message : String(error)}`, {plugin}),
                });
                const changed = (sessionId: string): void => {
                    if (!mine(sessionId)) return;
                    pending.add(sessionId);
                    throttle.trigger();
                };
                const stopWritten = options.catalog.onWritten(changed);
                // 建会话时先写索引、后登记归属：写入那一刻还认不出是谁的，登记时补这一次。
                this.#notedListeners.add(changed);
                return () => {
                    throttle.close();
                    stopWritten();
                    this.#notedListeners.delete(changed);
                };
            },
            activity: () => {
                options.table().gate();
                return activity();
            },
            onActivityChanged: (listener) => {
                options.table().gate();
                const notify = guarded("onActivityChanged", listener);
                // 会话表在这份活动之外的变化（别的会话、换运行、压缩）也发，内容没变就不调。
                let last = JSON.stringify(activity());
                return options.table().onActivityChanged(() => {
                    const items = activity();
                    const text = JSON.stringify(items);
                    if (text === last) return;
                    last = text;
                    notify(items);
                });
            },
            onSessionOpened: (listener) => {
                options.table().gate();
                const notify = guarded<OwnedSessionOpened>("onSessionOpened", listener);
                const entry = ({header, openMs, events, notices, profile}: SessionOpened): void => {
                    if (!mine(header.id)) return;
                    const own = notices.filter(({by}) => by.kind === "host" && by.source.plugin === plugin);
                    notify({sessionId: header.id, openMs, events, notices: own.map(({key, text}) => ({...(key === undefined ? {} : {key}), text})), profile});
                };
                this.#openedListeners.add(entry);
                return () => void this.#openedListeners.delete(entry);
            },
            isOpen: (sessionId) => {
                options.table().gate();
                return mine(sessionId) && options.table().isOpen(sessionId);
            },
        };
    }
}
