/**
 * 有归属的根会话，与归属插件读自己会话的几个口子（docs/specs/agent/sessions.md 输出 36、37）：读索引、索引变化、活动、实际打开。
 *
 * 归属记在内存里：启动扫描、建会话、打开会话时登记。监听按插件过滤，过滤在通知的那一刻做，不在写入的那一刻做：建会话时索引先
 * 写好、归属后登记。
 */

import type {SessionOwner, SessionIndexEntry, StorageResult} from "@notnotype/nb-harness/kernel/contracts";
import type {SessionOpened, SessionTable} from "@notnotype/nb-harness/kit/sessions";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {PushThrottle} from "nbook/shared/push-throttle";

import type {OwnedActivity, OwnedSessionsAccess, OwnedSessionOpened} from "../shared/contracts";
import type {SessionCatalog} from "./session-catalog";
import type {SessionRelations} from "./subagents/relations";

/** 两次 `onSessionsChanged` 之间至少隔这么久（sessions.md 输出 37）。 */
export const OWNED_SESSIONS_PUSH_MS = 1000;

export interface OwnedSessionsOptions {
    /** 会话表在这个对象之后才建好。 */
    readonly table: () => SessionTable;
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
                const entry = ({header, openMs, events}: SessionOpened): void => {
                    if (mine(header.id)) notify({sessionId: header.id, openMs, events});
                };
                this.#openedListeners.add(entry);
                return () => void this.#openedListeners.delete(entry);
            },
        };
    }
}
