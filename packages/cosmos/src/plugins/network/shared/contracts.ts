/**
 * `cosmos.network` 公开合同：
 * - 出站代理选路服务键 `cosmosNetworkKey`（支持全局代理、分渠道分流、SecretStore 加密凭据、回环强制直连与出口测速）；
 * - 远程诊断合同 `cosmosNetworkContract`。
 */

import {Type} from "typebox";

import type {Egress, EgressRouter, EgressSummary, ProxyMode, ProxySetting} from "@notnotype/nb-host/network";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const COSMOS_NETWORK_CHANNELS = ["bilibili", "x", "rss", "media"] as const;
export type CosmosNetworkChannel = (typeof COSMOS_NETWORK_CHANNELS)[number];

export const PROXY_PROTOCOLS = ["http", "https", "socks5", "socks4"] as const;
export type ProxyProtocol = (typeof PROXY_PROTOCOLS)[number];

export type GlobalProxyMode = ProxyMode;
export type ChannelProxyPolicy = "global" | "custom" | "direct";

export interface GlobalProxyConfigView {
    /** `system`（跟随环境变量/系统）、`custom`（自定义代理）、`direct`（强制直连）。 */
    readonly mode: GlobalProxyMode;
    readonly protocol: ProxyProtocol;
    readonly host: string;
    readonly port: number | null;
    /** 凭据仅存 SecretStore，界面与接口永不回显明文密码。 */
    readonly hasCredentials: boolean;
    /** 仅用于提示已配置的非敏感用户名（可为空）。 */
    readonly username: string | null;
}

export interface ChannelProxyConfigView {
    readonly channel: CosmosNetworkChannel;
    readonly policy: ChannelProxyPolicy;
    readonly protocol: ProxyProtocol;
    readonly host: string;
    readonly port: number | null;
    readonly hasCredentials: boolean;
    readonly username: string | null;
}

export interface EnvProxySummary {
    readonly detected: boolean;
    readonly origin: string | null;
    readonly hasCredentials: boolean;
    readonly envKey: string | null;
}

export interface CosmosNetworkConfigView {
    readonly global: GlobalProxyConfigView;
    readonly env: EnvProxySummary;
    readonly channels: Readonly<Record<CosmosNetworkChannel, ChannelProxyConfigView>>;
    readonly loopbackHosts: readonly string[];
}

export interface ProxyEndpointInput {
    readonly protocol?: ProxyProtocol;
    /** 可填 `host`、`host:port` 或完整 `protocol://[user:pass@]host:port`（含账号密码时自动剥离并加密入库）。 */
    readonly host?: string;
    readonly port?: number | null;
    readonly username?: string;
    readonly password?: string;
    readonly clearCredentials?: boolean;
}

export interface GlobalProxyConfigInput extends ProxyEndpointInput {
    readonly mode?: GlobalProxyMode;
}

export interface ChannelProxyConfigInput extends ProxyEndpointInput {
    readonly policy?: ChannelProxyPolicy;
}

export interface CosmosNetworkConfigUpdateInput {
    readonly global?: GlobalProxyConfigInput;
    readonly channels?: Partial<Record<CosmosNetworkChannel, ChannelProxyConfigInput>>;
}

export interface CosmosNetworkTestInput {
    readonly channel?: "global" | CosmosNetworkChannel;
    readonly targetUrl?: string;
}

export interface CosmosNetworkTestResult {
    readonly ok: boolean;
    readonly channel: "global" | CosmosNetworkChannel;
    readonly targetUrl: string;
    readonly route: "proxy" | "bypassed" | "direct";
    /** 已脱敏的代理 origin（绝不含账号密码）。 */
    readonly proxyOrigin: string | null;
    readonly status: number | null;
    readonly latencyMs: number;
    readonly message: string;
}

export interface CosmosNetworkService extends Pick<Egress, "routeFor" | "fetchFor" | "describe"> {
    routeForChannel(channel: CosmosNetworkChannel, override?: ProxySetting): EgressRouter;
    fetchForChannel(channel: CosmosNetworkChannel, override?: ProxySetting): typeof fetch;
    describeChannel(channel: CosmosNetworkChannel, target?: URL, override?: ProxySetting): Promise<EgressSummary>;
    getConfig(): Promise<CosmosNetworkConfigView>;
    updateConfig(input: CosmosNetworkConfigUpdateInput): Promise<CosmosNetworkConfigView>;
    testConnectivity(input?: CosmosNetworkTestInput): Promise<CosmosNetworkTestResult>;
}

export const cosmosNetworkKey: ServiceKey<CosmosNetworkService> = defineServiceKey<CosmosNetworkService>("cosmos.network/network");

export const NETWORK_SETTING_KEYS = {
    proxyMode: "network.proxyMode",
    proxyUrl: "network.proxyUrl",
    proxyConfig: "network.proxy",
    catalogAutoUpdate: "network.catalogAutoUpdate",
} as const;

export const NETWORK_SECRET_REFS = {
    global: "sec_proxy_global",
    channel: (channel: CosmosNetworkChannel): string => `sec_proxy_channel_${channel}`,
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
