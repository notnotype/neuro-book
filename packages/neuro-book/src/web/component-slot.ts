/**
 * 组件贡献位的接收端实现（声明与类型在 `nbook/shared/component-slot`，那里不能有 vue 的运行时导入）。
 */

import {shallowRef, watch} from "vue";
import type {Component} from "vue";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import type {ComponentSlot, ComponentSlotImplementation} from "nbook/shared/component-slot";

export function createComponentSlot(point: string, report: (event: string, message: string) => void): ComponentSlot {
    const handles = shallowRef<readonly ContributionHandle<unknown, ComponentSlotImplementation>[]>([]);
    const component = shallowRef<Component | null>(null);
    const wanted = shallowRef(false);
    const chosen = (): ContributionHandle<unknown, ComponentSlotImplementation> | null => (handles.value.length === 1 ? handles.value[0]! : null);

    watch([handles, wanted], ([list, want]) => {
        component.value = null;
        if (list.length > 1) report(`${point}.ambiguous`, `${point} 有 ${String(list.length)} 条贡献（${list.map((handle) => handle.id).join("、")}），都不采用`);
        const handle = chosen();
        if (handle === null || !want) return;
        void handle.implementation().load().then((loaded) => {
            // 加载期间撤回或又来了一条：这次作废。
            if (chosen() === handle && handle.published) component.value = loaded;
        }, (error: unknown) => {
            report(`${point}.load-failed`, `${handle.id} 的组件加载失败：${error instanceof Error ? error.message : String(error)}`);
        });
    });

    return {
        receiver: {
            published: (handle) => {
                handles.value = [...handles.value, handle];
            },
            revoke: (handle) => {
                handles.value = handles.value.filter((entry) => entry !== handle);
            },
        },
        component,
        want: () => {
            wanted.value = true;
        },
    };
}
