import type {ProxyMode} from "@notnotype/nb-host/network";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {startupEnvKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosNetworkContract, cosmosNetworkKey, NETWORK_SETTING_KEYS} from "../shared/contracts";
import {createCosmosEgress} from "./egress";

function readProxyMode(raw: unknown): ProxyMode {
    return raw === "custom" || raw === "direct" ? raw : "system";
}

export const networkBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [{key: cosmosSettingsKey}, {key: startupEnvKey}],
        provides: [cosmosNetworkKey],
        remoteProvides: [cosmosNetworkContract],
        activate: (context) => {
            const settings = context.services.require(cosmosSettingsKey);
            const env = context.services.require(startupEnvKey).env;

            const service = createCosmosEgress({
                setting: () => ({
                    mode: readProxyMode(settings.get(NETWORK_SETTING_KEYS.proxyMode, "system")),
                    url: settings.get<string | null>(NETWORK_SETTING_KEYS.proxyUrl, null),
                }),
                startupEnv: env,
                platform: process.platform,
            });

            return {
                services: [provideService(cosmosNetworkKey, service)],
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
