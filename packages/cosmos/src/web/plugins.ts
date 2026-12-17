/**
 * 浏览器侧插件装配表：将清单中具有浏览器入口的插件映射到定义。
 */

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {productPlugins} from "cosmos/manifest";
import {workbenchShellBrowserPlugin} from "cosmos/plugins/workbench-shell/web/plugin";
import {pluginsAt} from "cosmos/shared/definitions";

export const builtinBrowserPlugins = pluginsAt("browser", productPlugins);

export const browserPluginDefinitions: Readonly<Record<string, PluginDefinition>> = {
    "cosmos.workbench-shell": workbenchShellBrowserPlugin,
};
