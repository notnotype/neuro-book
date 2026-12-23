/** `nbook.mcp-server` 的服务端入口（docs/specs/agent/mcp-server.md）：路由挂在 `/api/nbook.mcp-server/mcp`。 */

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteHandler} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {externalAgentKey} from "nbook/plugins/agent/shared/contracts";
import {clockKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {createMcpEndpoint} from "./handler";

export const mcpServerBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: clockKey}, {key: externalAgentKey}],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const endpoint = createMcpEndpoint({
                agent: context.services.require(externalAgentKey),
                clock: context.services.require(clockKey),
                report: (event, message, data) => void diagnostics.record({level: "warn", event: `mcp-server.${event}`, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}}),
            });
            const routes: HttpRouteHandler = {fetch: async (request) => {
                if (new URL(request.url).pathname !== "/mcp") return Response.json({code: "not-found"}, {status: 404});
                return endpoint(request);
            }};
            return {contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}}};
        },
    })],
};
