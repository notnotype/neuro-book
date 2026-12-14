/**
 * 当前对话的位置与画着的位置（docs/specs/agent/conversation.md 的“开着的对话”，docs/specs/workbench/files-explorer.md 的当前会话）：
 * `nbook.agent/focusedSession` 与交给资源管理器的清单都从这里出。
 *
 * - 位置画出来时只在还没有当前对话时成为当前的：打开一个空的编辑区页面不抢走右栏开着的会话。
 * - 同一位置可能同时画着几个实例（视图浮出、编辑区页面换组时新旧交接）：按实例计数，最后一个卸掉才算这个位置不在了。
 * - 交接也可能先卸旧的、后挂新的：最后一个实例卸掉后推到同一轮渲染之后（`defer`）才认定它不在了，不然当前对话会被换到别处、不再换回。
 * - 当前的位置不在了，退回最近获得过焦点、还画着的那个；都不在为 null。
 */

import {shallowRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

export interface ConversationFocus<P extends string> {
    readonly current: Readonly<ShallowRef<P | null>>;
    /** 画着的位置：当过当前的按最近在前，从没当过的按画出的先后排在后面。每次变化换一个新数组。 */
    readonly positions: Readonly<ShallowRef<readonly P[]>>;
    /** 一个实例画出来了；交回的函数在它卸掉时调用（幂等）。 */
    show(position: P): () => void;
    /** 焦点进了这个位置，或在里面按下了指针。 */
    focus(position: P): void;
}

export function createConversationFocus<P extends string>(defer: (task: () => void) => void = (task) => queueMicrotask(task)): ConversationFocus<P> {
    const current: ShallowRef<P | null> = shallowRef<P | null>(null);
    const positions: ShallowRef<readonly P[]> = shallowRef<readonly P[]>([]);
    const shown = new Map<P, number>();
    /** 当过当前对话的先后，最近的在末尾。 */
    const recent: P[] = [];
    const forget = (position: P): void => {
        const at = recent.indexOf(position);
        if (at >= 0) recent.splice(at, 1);
    };
    const touch = (position: P): void => {
        forget(position);
        recent.push(position);
    };
    const publish = (): void => {
        const next = [...[...recent].reverse().filter((position) => shown.has(position)), ...[...shown.keys()].filter((position) => !recent.includes(position))];
        if (next.length !== positions.value.length || next.some((position, index) => position !== positions.value[index])) positions.value = next;
    };
    const gone = (position: P): void => {
        if (shown.has(position)) return;
        forget(position);
        if (current.value === position) current.value = [...recent].reverse().find((candidate) => shown.has(candidate)) ?? shown.keys().next().value ?? null;
        publish();
    };
    return {
        current,
        positions,
        show: (position) => {
            shown.set(position, (shown.get(position) ?? 0) + 1);
            if (current.value === null) {
                current.value = position;
                touch(position);
            }
            publish();
            let released = false;
            return () => {
                if (released) return;
                released = true;
                const count = (shown.get(position) ?? 1) - 1;
                if (count > 0) {
                    shown.set(position, count);
                    return;
                }
                shown.delete(position);
                defer(() => gone(position));
            };
        },
        focus: (position) => {
            touch(position);
            current.value = position;
            publish();
        },
    };
}

/** 一个开着的对话；`current` 至多一个为真。 */
export type OpenConversation = {readonly sessionId: string; readonly current: boolean; readonly pending?: true};

/**
 * 画着的位置里开着的会话，按会话去重，当前对话排第一。`positions` 按上面的顺序给；当前位置还没开会话时没有哪一个是当前的。
 */
export function openConversations<P extends string>(positions: readonly P[], current: P | null, sessionAt: (position: P) => string | null): readonly OpenConversation[] {
    const focused = current === null ? null : sessionAt(current);
    const ids = new Set(positions.flatMap((position) => sessionAt(position) ?? []));
    const rest = [...ids].filter((id) => id !== focused);
    return [...(focused === null || !ids.has(focused) ? [] : [{sessionId: focused, current: true}]), ...rest.map((sessionId) => ({sessionId, current: false}))];
}

/**
 * 给资源管理器的“开着的”：去掉确知有归属的会话树（conversation.md 输出 72）；还判不出归属的子会话（`"pending"`：已知是子会话、祖先
 * 还没读到）带上 `pending`，由资源管理器先不列、读到之后再定。`owned` 读宿主的 `ownedTree`：`undefined`（还没读到、读失败）当没有归属、先留着，这一刻的结果不记成终值，
 * 读到了再算会变。只过滤清单，不改当前对话是谁，`focusedSession` 读的是过滤前的。
 */
export function withoutOwnedTrees(conversations: readonly OpenConversation[], owned: (sessionId: string) => boolean | "pending" | undefined): readonly OpenConversation[] {
    return conversations.flatMap((conversation) => {
        const state = owned(conversation.sessionId);
        if (state === true) return [];
        return [state === "pending" ? {...conversation, pending: true as const} : conversation];
    });
}
