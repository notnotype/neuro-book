/**
 * `nbook.account` 的浏览器入口（docs/specs/runtime/account-login.md“界面”）：把远程服务 `nbook.account/account` 包成窗口服务
 * （`accountWindowKey`，状态与轮询只有这一份），并向三处贡献界面：书架右上角的头像位（`projects.account`）、工作台头像位
 * （`workbench.account`，场景模式标题栏最右与 IDE 模式活动栏底部）与首次引导的登录步骤（`onboarding.account-step`）。
 * 各处的组件都在对应位置画出来时才加载。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h, markRaw} from "vue";
import type {Component} from "vue";

import {accountStepPoint, ONBOARDING_ACCOUNT_POINT} from "nbook/plugins/onboarding/shared/contracts";
import {PROJECTS_ACCOUNT_POINT} from "nbook/plugins/projects/shared/contracts";
import {WORKBENCH_ACCOUNT_POINT} from "nbook/plugins/workbench/shared/contracts";
import {clockKey, windowNavigationKey} from "nbook/shared/host";
import type {ComponentSlotImplementation} from "nbook/shared/component-slot";

import {descriptor} from "../plugin";
import {accountRemoteContract, accountWindowKey} from "../shared/contracts";
import type {AccountWindowService} from "../shared/contracts";
import {createAccountModel} from "./account-model";

export {accountStepPoint};

const AVATAR_CONTRIBUTION = "nbook.account.avatar";
const STEP_CONTRIBUTION = "nbook.account.step";

/** 把窗口服务绑到一个账号组件上：组件只收 `view` 与三个动作（`AccountAvatar`、`AccountPanel` 同一套），宿主传入的位置等属性照常透传。 */
export function bindAccount(component: Component, service: AccountWindowService, extra: Readonly<Record<string, unknown>> = {}): Component {
    return markRaw(defineComponent({
        name: "AccountBound",
        inheritAttrs: false,
        setup: (_, {attrs}) => () => h(component, {
            ...attrs,
            ...extra,
            view: service.view.value,
            onLogin: () => void service.login(),
            onCancel: () => void service.cancel(),
            onLogout: () => void service.logout(),
        }),
    }));
}

export const accountBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: clockKey}, {key: windowNavigationKey}],
        provides: [accountWindowKey],
        contributions: [
            {capability: PROJECTS_ACCOUNT_POINT, id: AVATAR_CONTRIBUTION, declaration: {}},
            {capability: WORKBENCH_ACCOUNT_POINT, id: AVATAR_CONTRIBUTION, declaration: {}},
            {capability: ONBOARDING_ACCOUNT_POINT, id: STEP_CONTRIBUTION, declaration: {}},
        ],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const navigation = context.services.require(windowNavigationKey);
            const model = createAccountModel({
                remote: context.remote.use(accountRemoteContract),
                clock: context.services.require(clockKey),
                origin: () => new URL(navigation.currentUrl()).origin,
                openExternal: (href) => navigation.openExternal(href),
                report: (event, message, data) => diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}}),
            });
            context.onStop(() => model.stop());
            void model.refresh();
            // 用户在别的标签页或系统浏览器里登录、退出之后回到这个窗口：窗口重新获得焦点时读一次，不用等下一次点击。
            // 这个文件在后端的类型检查范围里，没有 DOM 类型：监听挂在 globalThis 上。
            const target = globalThis as {addEventListener?: (type: "focus", listener: () => void) => void; removeEventListener?: (type: "focus", listener: () => void) => void};
            const onFocus = (): void => void model.refresh();
            target.addEventListener?.("focus", onFocus);
            context.onStop(() => target.removeEventListener?.("focus", onFocus));

            const avatar: ComponentSlotImplementation = {load: async () => bindAccount((await import("./components/AccountAvatar.vue")).default, model)};
            const step: ComponentSlotImplementation = {load: async () => bindAccount((await import("./components/AccountPanel.vue")).default, model, {variant: "step"})};
            return {
                services: [provideService(accountWindowKey, model)],
                contributions: {
                    [PROJECTS_ACCOUNT_POINT]: {[AVATAR_CONTRIBUTION]: avatar},
                    [WORKBENCH_ACCOUNT_POINT]: {[AVATAR_CONTRIBUTION]: avatar},
                    [ONBOARDING_ACCOUNT_POINT]: {[STEP_CONTRIBUTION]: step},
                },
            };
        },
    })],
};
