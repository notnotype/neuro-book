/**
 * 当前对话的位置（docs/specs/workbench/files-explorer.md 的当前会话，`nbook.agent/focusedSession` 据此发布）：最近获得焦点
 * （或在里面按下指针）的那个对话位置。
 *
 * - 位置画出来时只在还没有当前对话时成为当前的：打开一个空的编辑区页面不抢走右栏开着的会话。
 * - 同一位置可能同时画着几个实例（视图浮出、编辑区页面换组时新旧交接）：按实例计数，最后一个卸掉才算这个位置不在了。
 * - 当前的位置不在了，退回最近获得过焦点、还画着的那个；都不在为 null。
 */

import {shallowRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

export interface ConversationFocus<P extends string> {
    readonly current: Readonly<ShallowRef<P | null>>;
    /** 一个实例画出来了；交回的函数在它卸掉时调用（幂等）。 */
    show(position: P): () => void;
    /** 焦点进了这个位置，或在里面按下了指针。 */
    focus(position: P): void;
}

export function createConversationFocus<P extends string>(): ConversationFocus<P> {
    const current: ShallowRef<P | null> = shallowRef<P | null>(null);
    const shown = new Map<P, number>();
    /** 获得过焦点的先后，最近的在末尾。 */
    const recent: P[] = [];
    const touch = (position: P): void => {
        const at = recent.indexOf(position);
        if (at >= 0) recent.splice(at, 1);
        recent.push(position);
    };
    return {
        current,
        show: (position) => {
            shown.set(position, (shown.get(position) ?? 0) + 1);
            if (current.value === null) {
                current.value = position;
                touch(position);
            }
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
                const at = recent.indexOf(position);
                if (at >= 0) recent.splice(at, 1);
                if (current.value !== position) return;
                const fallback = [...recent].reverse().find((candidate) => shown.has(candidate)) ?? shown.keys().next().value ?? null;
                current.value = fallback;
            };
        },
        focus: (position) => {
            touch(position);
            current.value = position;
        },
    };
}
