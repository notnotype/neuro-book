/**
 * 浏览器引导路由：`GET /api/runtime/bootstrap`，向前端下发协议版本、RPC 端口与浏览器插件清单。
 */

import {createHash} from "node:crypto";

import type {HostRoute} from "@notnotype/nb-host/server";
import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {BROWSER_PROTOCOL_VERSION} from "cosmos/shared/browser-bootstrap";
import type {BrowserBootstrap} from "cosmos/shared/browser-bootstrap";
import {pluginsAt} from "cosmos/shared/definitions";

const ROUTE_PATH = "/bootstrap";

export function buildBrowserBootstrap(
    manifest: ReadonlyArray<PluginDescriptor>,
    rpc: BrowserBootstrap["rpc"],
    runId: string,
): BrowserBootstrap {
    const plugins = pluginsAt("browser", manifest)
        .map(({id, version}) => ({id, version}))
        .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    const revision = createHash("sha256")
        .update(plugins.map((plugin) => `${plugin.id}@${plugin.version}`).join("\n"))
        .digest("hex")
        .slice(0, 16);
    return {
        protocolVersion: BROWSER_PROTOCOL_VERSION,
        revision,
        runId,
        plugins,
        rpc: {port: rpc.port, path: rpc.path},
    };
}

export function createBrowserBootstrapRoute(
    manifest: ReadonlyArray<PluginDescriptor>,
    rpc: BrowserBootstrap["rpc"],
    runId: string,
): HostRoute {
    const payload = buildBrowserBootstrap(manifest, rpc, runId);
    return {
        method: "GET",
        path: ROUTE_PATH,
        handle: () => Response.json(payload, {headers: {"cache-control": "no-store"}}),
    };
}
