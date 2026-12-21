/**
 * `nbook.models` 的第二个浏览器入口：每个窗口提供一份接上模型面板（窗口服务 `connectPanelKey`，docs/specs/models/connect.md）。
 * 启动就激活但不读任何东西：面板第一次挂上时才读模板表；组件在 `load()` 里动态导入，入口本身不碰 DOM。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h} from "vue";
import type {Component} from "vue";

import {clockKey} from "nbook/shared/host";

import {connectPanelKey, modelsSettingsContract} from "../shared/contracts";
import type {ConnectPanelService} from "../shared/contracts";
import {createConnectPanel} from "./connect/panel-state";
import type {ConnectPanelState} from "./connect/panel-state";

/** 把这个窗口的面板状态绑进组件：宿主只挂组件、听 `leave`，不经手状态。 */
function boundPanel(component: Component, panel: ConnectPanelState): Component {
    return defineComponent({
        name: "ConnectPanelHost",
        inheritAttrs: false,
        setup: (_props, {attrs}) => () => h(component, {...attrs, panel}),
    });
}

export const connectEntry = defineEntry({
    id: "connect",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: clockKey}],
    provides: [connectPanelKey],
    activate: (context) => {
        const panel = createConnectPanel({remote: context.remote.use(modelsSettingsContract), clock: context.services.require(clockKey)});
        context.onStop(() => panel.dispose());
        let loaded: Promise<Component> | null = null;
        const service: ConnectPanelService = {
            load: () => (loaded ??= import("./components/connect/ConnectPanel.vue").then((module) => boundPanel(module.default, panel))),
            reset: () => panel.reset(),
        };
        return {services: [provideService(connectPanelKey, service)]};
    },
});
