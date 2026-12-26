/**
 * 资源管理器里的章节文件变化送给活页夹（`binder.ts` 的 `followFiles`）：订阅作品的文件变更，只挑作者自己做的新建、改名与移动。Agent、
 * 别的程序与本插件自己的写入不跟：它们会自己改清单，或照规矩算没列入的文件（docs/specs/workspace/folder-kinds.md 的活页夹清单）。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteResult, RemoteSubscription} from "@notnotype/nb-runtime/remote";

import {BINDER_DIR} from "nbook/plugins/canon/shared/contracts";
import type {ChangesMessage} from "nbook/plugins/files/shared/contracts";

import type {BinderFileChange, BinderManager} from "./binder";

/**
 * 变化之后等多久再跟。跟的时候可能给文件补编号（改名）：作者新建文件后常常立刻按原名双击它，等它开好了再改名，标签跟着换过去；
 * 立即改名会让那一下打开一个已经不在的地址。
 */
export const FOLLOW_DELAY_MS = 400;

export interface BinderFollowOptions {
    readonly changes: {subscribe(filter: Record<string, never>, listener: (message: ChangesMessage) => void): Promise<RemoteResult<RemoteSubscription>>};
    readonly clock: RuntimeClock;
    readonly manager: Pick<BinderManager, "followFiles">;
    readonly signal: AbortSignal;
    readonly warn: (event: string, detail: string) => void;
}

export function followBinderFiles(options: BinderFollowOptions): void {
    const {clock, manager, signal, warn} = options;
    let pending: BinderFileChange[] = [];
    let cancel: (() => void) | null = null;
    signal.addEventListener("abort", () => cancel?.(), {once: true});

    const flush = (): void => {
        cancel = null;
        const changes = pending;
        pending = [];
        void manager.followFiles(changes).then(
            (result) => {
                if (!result.ok) warn("plot.binder.follow-failed", `${result.code}: ${result.detail ?? ""}`);
            },
            (error: unknown) => warn("plot.binder.follow-failed", error instanceof Error ? error.message : String(error)),
        );
    };
    void options.changes.subscribe({}, (message) => {
        if (message.kind !== "batch" || signal.aborted) return;
        for (const event of message.events) {
            if (event.source.kind !== "user" || (event.type !== "created" && event.type !== "renamed") || !event.path.startsWith(`${BINDER_DIR}/`)) continue;
            pending.push({path: event.path, from: event.type === "renamed" ? event.from : null});
        }
        if (pending.length === 0) return;
        cancel?.();
        cancel = clock.schedule(flush, FOLLOW_DELAY_MS);
    }).then((subscribed) => {
        if (!subscribed.ok) warn("plot.binder.follow-unavailable", `${subscribed.code}: ${JSON.stringify(subscribed.detail ?? null)}`);
    });
}
