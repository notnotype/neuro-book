import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import type {ProxyMode} from "@notnotype/nb-host/network";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {clockKey, startupEnvKey} from "cosmos/shared/host";
import {apiError} from "cosmos/shared/http";

import {descriptor} from "../plugin";
import {
    COSMOS_NETWORK_CHANNELS,
    cosmosNetworkContract,
    cosmosNetworkKey,
    NETWORK_SETTING_KEYS,
} from "../shared/contracts";
import type {
    CosmosNetworkChannel,
    CosmosNetworkConfigUpdateInput,
    CosmosNetworkService,
    CosmosNetworkTestInput,
} from "../shared/contracts";
import {createCosmosEgress} from "./egress";

function readProxyMode(raw: unknown): ProxyMode {
    return raw === "custom" || raw === "direct" ? raw : "system";
}

function isValidTestChannel(raw: unknown): raw is "global" | CosmosNetworkChannel {
    return raw === "global" || (typeof raw === "string" && (COSMOS_NETWORK_CHANNELS as readonly string[]).includes(raw));
}

function createNetworkRoutes(service: CosmosNetworkService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/config", async (c) => {
        return c.json(await service.getConfig());
    });

    app.put("/config", async (c) => {
        let body: unknown;
        try {
            body = await c.req.json();
        } catch {
            throw apiError(400, "invalid_json", "Request body must be valid JSON.");
        }
        if (typeof body !== "object" || body === null || Array.isArray(body)) {
            throw apiError(400, "invalid_payload", "Network config payload must be an object.");
        }
        try {
            const updated = await service.updateConfig(body as CosmosNetworkConfigUpdateInput);
            return c.json(updated);
        } catch (error) {
            throw apiError(400, "invalid_proxy_config", error instanceof Error ? error.message : String(error));
        }
    });

    app.post("/test", async (c) => {
        let body: Record<string, unknown> = {};
        try {
            const parsed = await c.req.json();
            if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
                body = parsed as Record<string, unknown>;
            }
        } catch {
            // 允许空 body，默认测全球出口
        }
        const channel = body.channel === undefined ? "global" : body.channel;
        if (!isValidTestChannel(channel)) {
            throw apiError(400, "invalid_channel", "Unsupported network test channel.");
        }
        const input: CosmosNetworkTestInput = {
            channel,
            ...(typeof body.targetUrl === "string" && body.targetUrl.trim() !== "" ? {targetUrl: body.targetUrl.trim()} : {}),
        };
        try {
            const result = await service.testConnectivity(input);
            return c.json(result);
        } catch (error) {
            throw apiError(400, "invalid_target_url", error instanceof Error ? error.message : String(error));
        }
    });

    return app;
}

export const networkBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: cosmosSettingsKey},
            {key: cosmosSecretsKey},
            {key: startupEnvKey},
            {key: clockKey},
        ],
        provides: [cosmosNetworkKey],
        remoteProvides: [cosmosNetworkContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const settings = context.services.require(cosmosSettingsKey);
            const secrets = context.services.require(cosmosSecretsKey);
            const env = context.services.require(startupEnvKey).env;
            const clock = context.services.require(clockKey);

            const service = createCosmosEgress({
                setting: () => ({
                    mode: readProxyMode(settings.get(NETWORK_SETTING_KEYS.proxyMode, "system")),
                    url: settings.get<string | null>(NETWORK_SETTING_KEYS.proxyUrl, null),
                }),
                settings,
                secrets,
                clock,
                startupEnv: env,
                platform: process.platform,
            });

            return {
                services: [provideService(cosmosNetworkKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createNetworkRoutes(service)}},
                remote: [provideRemote(cosmosNetworkContract, () => ({
                    methods: {
                        describe: async ({targetUrl}, ctx) => {
                            let target: URL | undefined;
                            if (targetUrl !== undefined) {
                                try {
                                    target = new URL(targetUrl);
                                } catch {
                                    return ctx.fail("invalid-url", {detail: `无效 URL：${targetUrl}`});
                                }
                            }
                            const summary = await service.describe(target);
                            return ctx.ok({
                                mode: summary.mode,
                                route: summary.route,
                                origin: summary.origin,
                                hasCredentials: summary.hasCredentials,
                            });
                        },
                    },
                }))],
            };
        },
    })],
};
