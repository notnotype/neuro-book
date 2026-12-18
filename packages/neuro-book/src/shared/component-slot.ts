/**
 * “恰好一条贡献交一个组件”的贡献位的接收端（书架的账号头像位 `projects.account`、向导的登录步骤 `onboarding.account-step`）。
 * 贡献的实现是 `{load(): Promise<Component>}`；只采用恰好一条：没有或多于一条时都不采用（多于一条记诊断），同 `workbench.home` 与案头
 * 贡献位 `projects.desk` 的裁决。宿主说要组件（`want()`）时才加载：没有画出贡献位的窗口不加载贡献方的组件；加载失败记诊断、不采用。
 */

import type {Component, ShallowRef} from "vue";

import type {ContributionPointDefinition, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

/** 本文件只有声明与类型，服务端也会经各插件的 `shared/contracts.ts` 引到它，所以不能有 vue 的运行时导入；接收端的实现在 `nbook/web/component-slot`。 */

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
