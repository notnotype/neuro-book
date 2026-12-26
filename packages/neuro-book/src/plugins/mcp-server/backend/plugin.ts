/**
 * `nbook.mcp-server` 的服务端入口（docs/specs/agent/mcp-server.md）：
 * - HTTP 路由挂在 `/api/nbook.mcp-server/mcp`；
 * - 远程服务 `localServiceContract` 向浏览器窗口提供当前服务与本机其它活跃实例的状态与有序启停。
 */

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteHandler} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {externalAgentKey} from "nbook/plugins/agent/shared/contracts";
import {clockKey, serverInstanceKey, serverRestartKey, userDirectoriesKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {localServiceContract} from "../shared/contracts";
import {createMcpEndpoint} from "./handler";
import {createLocalServiceRemote} from "./local-service";

export const mcpServerBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [
            {key: diagnosticsKey},
            {key: clockKey},
            {key: externalAgentKey},
            {key: serverInstanceKey, required: false},
            {key: serverRestartKey, required: false},
            {key: userDirectoriesKey, required: false},
        ],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        remoteProvides: [localServiceContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const clock = context.services.require(clockKey);
            const [instanceResolved, restartResolved, dirsResolved] = await Promise.all([
                context.services.resolve(serverInstanceKey),
                context.services.resolve(serverRestartKey),
                context.services.resolve(userDirectoriesKey),
            ]);
            const endpoint = createMcpEndpoint({
                agent: context.services.require(externalAgentKey),
                clock,
                report: (event, message, data) => void diagnostics.record({level: "warn", event: `mcp-server.${event}`, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}}),
            });
            const routes: HttpRouteHandler = {fetch: async (request) => {
                if (new URL(request.url).pathname !== "/mcp") return Response.json({code: "not-found"}, {status: 404});
                return endpoint(request);
            }};
            return {
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}},
                remote: [createLocalServiceRemote({
                    instance: instanceResolved.status === "resolved" ? instanceResolved.instance : null,
                    restart: restartResolved.status === "resolved" ? restartResolved.instance : null,
                    userDirs: dirsResolved.status === "resolved" ? dirsResolved.instance : null,
                    clock,
                    signal: context.signal,
                })],
            };
        },
    })],
};
