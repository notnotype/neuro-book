/**
 * “恰好一条贡献交一个组件”的贡献位的接收端（书架的账号头像位 `projects.account`、向导的登录步骤 `onboarding.account-step`）。
 * 贡献的实现是 `{load(): Promise<Component>}`；只采用恰好一条：没有或多于一条时都不采用（多于一条记诊断），同 `workbench.home` 与案头
 * 贡献位 `projects.desk` 的裁决。宿主说要组件（`want()`）时才加载：没有画出贡献位的窗口不加载贡献方的组件；加载失败记诊断、不采用。
 */

import {shallowRef, watch} from "vue";
import type {Component, ShallowRef} from "vue";

import type {ContributionHandle, ContributionPointDefinition, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

export interface ComponentSlotImplementation {
    load(): Promise<Component>;
}

export interface ComponentSlot {
    readonly receiver: ContributionReceiver<unknown, ComponentSlotImplementation>;
    /** 采用的那条贡献的组件；没有、还没加载完或失败时为 null。 */
    readonly component: ShallowRef<Component | null>;
    /** 宿主画出了贡献位：要组件。 */
    want(): void;
}

/** 只接受浏览器入口的、带实现的贡献点定义；贡献 id 以贡献方的插件 id 开头。 */
export function componentSlotPoint(id: string): ContributionPointDefinition<Record<string, never>> {
    return {
        id,
        implementation: "required",
        idPrefix: "plugin",
        validate: (descriptor) => (descriptor.location === "browser" ? null : `${id} 只接受浏览器入口的贡献`),
    };
}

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
