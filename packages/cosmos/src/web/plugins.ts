/**
 * 浏览器侧插件装配表：将清单中具有浏览器入口的插件映射到定义。
 */

import {createBrowserDiagnosticsPlugin} from "@notnotype/nb-host/web";
import type {DiagnosticsConsole} from "@notnotype/nb-host/web";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {productPlugins} from "cosmos/manifest";
import {workbenchShellBrowserPlugin} from "cosmos/plugins/workbench-shell/web/plugin";
import {pluginsAt} from "cosmos/shared/definitions";

export interface BrowserPluginContext {
    readonly store: DiagnosticsStore;
    readonly console: DiagnosticsConsole;
}

export const builtinBrowserPlugins = pluginsAt("browser", productPlugins);

export const browserPluginDefinitions: Readonly<Record<string, PluginDefinition>> = {
    "cosmos.workbench-shell": workbenchShellBrowserPlugin,
};

export function createBrowserHostDiagnostics(context: BrowserPluginContext): PluginDefinition {
    return createBrowserDiagnosticsPlugin({store: context.store, console: context.console});
}
