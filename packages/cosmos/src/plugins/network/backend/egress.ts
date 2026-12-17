/**
 * Cosmos 出站网络适配：封装 `@notnotype/nb-host/network` 的 `createEgress`，
 * 并以显式防线保证 `127.0.0.1`、`localhost`、`::1` 回环地址在任何代理配置下始终直连（`proxy: false`），
 * 防止本地 QQ LLBot（`http://127.0.0.1:3000`）被代理劫持。
 */

import {createEgress, isLocalHost} from "@notnotype/nb-host/network";
import type {EgressOptions, EgressRouter, EgressSummary, ProxyMode, ProxySetting} from "@notnotype/nb-host/network";

import type {CosmosNetworkService} from "../shared/contracts";

export function isLoopbackHostname(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
    if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
    if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return true;
    if (/^127(?:\.\d{1,3}){3}$/u.test(normalized)) return true;
    return isLocalHost(normalized);
}

export function createCosmosEgress(options: EgressOptions): CosmosNetworkService {
    const base = createEgress(options);

    const routeFor = (override?: ProxySetting): EgressRouter => {
        const inner = base.routeFor(override);
        return async (url: URL) => {
            if (isLoopbackHostname(url.hostname)) {
                return {ok: true, proxy: false};
            }
            return inner(url);
        };
    };

    const fetchFor = (override?: ProxySetting): typeof fetch => {
        const route = routeFor(override);
        const send = options.fetch ?? fetch;
        return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
            const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const decided = await route(new URL(href));
            if (!decided.ok) {
                throw new Error(decided.message);
            }
            return send(input, {...init, proxy: decided.proxy as string});
        }) as typeof fetch;
    };

    const describe = async (target?: URL, override?: ProxySetting): Promise<EgressSummary> => {
        if (target !== undefined && isLoopbackHostname(target.hostname)) {
            const mode: ProxyMode = (override ?? options.setting()).mode;
            return {
                mode,
                route: mode === "direct" ? "direct" : "bypassed",
                source: mode === "direct" ? {kind: "direct"} : {kind: "local"},
                origin: null,
                hasCredentials: false,
                error: null,
            };
        }
        return base.describe(target, override);
    };

    return {routeFor, fetchFor, describe};
}
