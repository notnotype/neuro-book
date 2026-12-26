/**
 * `nbook.models` 的第二个浏览器入口：每个窗口提供一份接上模型面板（窗口服务 `connectPanelKey`，docs/specs/models/connect.md）。
 * 启动就激活但不读任何东西：面板第一次挂上时才读模板表；组件在 `load()` 里动态导入，入口本身不碰 DOM。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h} from "vue";
import type {Component} from "vue";

import {clockKey} from "nbook/shared/host";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";

import {connectPanelKey, modelsSettingsContract, PROVIDERS_SECTION} from "../shared/contracts";
import type {ConnectPanelService} from "../shared/contracts";
import {createConnectPanel} from "./connect/panel-state";
import type {ConnectPanelState} from "./connect/panel-state";

/** 把这个窗口的面板状态与“去设置”绑进组件：宿主只挂组件、听 `leave`，不经手状态。 */
function boundPanel(component: Component, panel: ConnectPanelState, openSettings: (() => void) | undefined): Component {
    return defineComponent({
        name: "ConnectPanelHost",
        inheritAttrs: false,
        setup: (_props, {attrs}) => () => h(component, {...attrs, panel, openSettings}),
    });
}

export const connectEntry = defineEntry({
    id: "connect",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: clockKey}, {key: commandServiceKey, required: false}],
    provides: [connectPanelKey],
    activate: (context) => {
        const panel = createConnectPanel({remote: context.remote.use(modelsSettingsContract), clock: context.services.require(clockKey)});
        context.onStop(() => panel.dispose());
        /** 面板第一次挂上时取命令服务；没装命令插件时不给“去设置里配”。 */
        const settingsOpener = async (): Promise<(() => void) | undefined> => {
            const commands = await context.services.resolve(commandServiceKey);
            if (commands.status !== "resolved") return undefined;
            return () => void commands.instance.execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, layer: "user"});
        };
        let loaded: Promise<Component> | null = null;
        const service: ConnectPanelService = {
            load: () => (loaded ??= Promise.all([import("./components/connect/ConnectPanel.vue"), settingsOpener()]).then(([module, openSettings]) => boundPanel(module.default, panel, openSettings))),
            reset: () => panel.reset(),
        };
        return {services: [provideService(connectPanelKey, service)]};
    },
});
