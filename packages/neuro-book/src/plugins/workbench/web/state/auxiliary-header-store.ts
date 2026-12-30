/**
 * 右栏顶头里钉着哪些视图（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：存容器 id，个人一份，不跟作品走。
 * 顺序不在这里：顶头按布局文档的入口顺序画。钉着的容器此刻不在右栏（搬走了、插件停了）时照样留着，回来后还是钉着的。
 */

import {computed, effect, shallowRef} from "@vue/reactivity";

import {defineStore} from "nbook/shared/store/store";

import {AUXILIARY_HEADER_RECORD} from "./records";
import type {AuxiliaryHeaderRecord} from "./records";

export const auxiliaryHeaderStore = defineStore("workbench-auxiliary-header", ({persist}) => {
    const field = persist<AuxiliaryHeaderRecord>(AUXILIARY_HEADER_RECORD, {initial: {pinned: []}});
    /** 读到的或用户动过的；都还没有时为 null。 */
    const local = shallowRef<AuxiliaryHeaderRecord | null>(null);
    // 只在第一次读完时取：之后别的窗口改了，这个窗口里的顶头不自己变。
    let opened = false;
    effect(() => {
        if (opened || !field.ready) return;
        opened = true;
        if (local.value === null && field.base?.status === "ok") local.value = {pinned: [...field.base.value.pinned]};
    });
    const pinned = computed<readonly string[]>(() => local.value?.pinned ?? []);
    return {
        state: {pinned, field},
        actions: {
            setPinned(container: string, on: boolean): void {
                if (pinned.value.includes(container) === on) return;
                const next = {pinned: on ? [...pinned.value, container] : pinned.value.filter((id) => id !== container)};
                local.value = next;
                void field.commit(() => next);
            },
        },
    };
});

export type AuxiliaryHeaderStore = ReturnType<(typeof auxiliaryHeaderStore)["create"]>;
