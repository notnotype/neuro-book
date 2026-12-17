/**
 * `cosmos.network` 公开合同：出站代理选路服务键 `cosmosNetworkKey` 与远程诊断接口。
 */

import {Type} from "typebox";

import type {Egress} from "@notnotype/nb-host/network";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export type CosmosNetworkService = Pick<Egress, "routeFor" | "fetchFor" | "describe">;

export const cosmosNetworkKey: ServiceKey<CosmosNetworkService> = defineServiceKey<CosmosNetworkService>("cosmos.network/network");

export const NETWORK_SETTING_KEYS = {
    proxyMode: "network.proxyMode",
    proxyUrl: "network.proxyUrl",
    catalogAutoUpdate: "network.catalogAutoUpdate",
} as const;

export const cosmosNetworkContract = defineRemoteService({
    id: "cosmos.network/network",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        describe: {
            effect: "read",
            input: Type.Object({
                targetUrl: Type.Optional(Type.String()),
            }),
            output: Type.Object({
                mode: Type.Union([Type.Literal("system"), Type.Literal("custom"), Type.Literal("direct")]),
                route: Type.Union([Type.Literal("proxy"), Type.Literal("bypassed"), Type.Literal("direct")]),
                origin: Type.Union([Type.String(), Type.Null()]),
                hasCredentials: Type.Boolean(),
            }),
            errors: {
                "invalid-url": Type.Object({detail: Type.String()}),
            },
        },
    },
});
