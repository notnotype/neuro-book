/**
 * Cosmos 出站网络适配：
 * - 封装 `@notnotype/nb-host/network` 的 `createEgress`，继续兼容进程 `HTTP_PROXY` / `HTTPS_PROXY` 环境变量；
 * - 支持全局代理（HTTP / HTTPS / SOCKS5 / SOCKS4）与分渠道分流（B 站、X、RSS、媒体缓存）；
 * - 代理账号密码仅加密存入 `cosmos.secrets`（SecretStore），严禁写入 settings.json、SQLite 或日志，接口永不回显明文密码；
 * - 回环铁律：`127.0.0.1`、`localhost`、`::1` 在任何全局或渠道代理配置下恒定直连（`proxy: false`），保护本机 QQ LLBot；
 * - 提供服务端出口连通性与延迟测速（`testConnectivity`）。
 */

import {createEgress, isLocalHost} from "@notnotype/nb-host/network";
import type {EgressOptions, EgressRoute, EgressRouter, EgressSummary, ProxyMode, ProxySetting} from "@notnotype/nb-host/network";

import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";

import {
    COSMOS_NETWORK_CHANNELS,
    NETWORK_SECRET_REFS,
    NETWORK_SETTING_KEYS,
    PROXY_PROTOCOLS,
} from "../shared/contracts";
import type {
    ChannelProxyConfigInput,
    ChannelProxyConfigView,
    ChannelProxyPolicy,
    CosmosNetworkChannel,
    CosmosNetworkConfigUpdateInput,
    CosmosNetworkConfigView,
    CosmosNetworkService,
    CosmosNetworkTestInput,
    CosmosNetworkTestResult,
    EnvProxySummary,
    GlobalProxyConfigView,
    GlobalProxyMode,
    ProxyEndpointInput,
    ProxyProtocol,
} from "../shared/contracts";
import {fetchViaSocksProxy} from "./socks-fetch";

const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "::1"];

const DEFAULT_TEST_TARGETS: Readonly<Record<"global" | CosmosNetworkChannel, string>> = {
    global: "https://www.cloudflare.com/cdn-cgi/trace",
    bilibili: "https://api.bilibili.com/x/web-interface/nav",
    x: "https://x.com/robots.txt",
    rss: "https://www.cloudflare.com/cdn-cgi/trace",
    media: "https://www.cloudflare.com/cdn-cgi/trace",
};

interface StoredProxyEndpoint {
    readonly protocol: ProxyProtocol;
    readonly host: string;
    readonly port: number | null;
}

interface StoredGlobalProxy extends StoredProxyEndpoint {
    readonly mode: GlobalProxyMode;
}

interface StoredChannelProxy extends StoredProxyEndpoint {
    readonly policy: ChannelProxyPolicy;
}

interface StoredProxyConfig {
    readonly global: StoredGlobalProxy;
    readonly channels: Record<CosmosNetworkChannel, StoredChannelProxy>;
}

interface StoredProxyCredentials {
    readonly username: string;
    readonly password: string;
}

export interface CosmosEgressOptions extends EgressOptions {
    readonly settings?: CosmosSettingsService;
    readonly secrets?: CosmosSecretsService;
    readonly clock?: {now(): number};
    /** 测试注入：覆盖默认出口测速目标地址，避免单元测试访问公网。 */
    readonly testTargets?: Partial<Record<"global" | CosmosNetworkChannel, string>>;
}

export function isLoopbackHostname(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
    if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
    if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return true;
    if (/^127(?:\.\d{1,3}){3}$/u.test(normalized)) return true;
    return isLocalHost(normalized);
}

function isProxyProtocol(value: unknown): value is ProxyProtocol {
    return typeof value === "string" && (PROXY_PROTOCOLS as readonly string[]).includes(value);
}

function normalizeProtocol(raw: unknown, fallback: ProxyProtocol = "http"): ProxyProtocol {
    if (raw === "socks5h") return "socks5";
    return isProxyProtocol(raw) ? raw : fallback;
}

function normalizeGlobalMode(raw: unknown, fallback: GlobalProxyMode = "system"): GlobalProxyMode {
    return raw === "custom" || raw === "direct" || raw === "system" ? raw : fallback;
}

function normalizeChannelPolicy(raw: unknown, fallback: ChannelProxyPolicy = "global"): ChannelProxyPolicy {
    return raw === "global" || raw === "custom" || raw === "direct" ? raw : fallback;
}

function normalizePort(raw: unknown): number | null {
    if (raw === null || raw === undefined || raw === "") return null;
    const num = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
    return num;
}

function defaultEndpoint(): StoredProxyEndpoint {
    return {protocol: "http", host: "", port: null};
}

function defaultStoredConfig(legacyMode: GlobalProxyMode = "system", legacyUrl: string | null = null): StoredProxyConfig {
    const parsedLegacy = legacyUrl ? parseEndpointInput({host: legacyUrl}) : null;
    const global: StoredGlobalProxy = {
        mode: legacyMode,
        protocol: parsedLegacy?.endpoint.protocol ?? "http",
        host: parsedLegacy?.endpoint.host ?? "",
        port: parsedLegacy?.endpoint.port ?? null,
    };
    const channels = {} as Record<CosmosNetworkChannel, StoredChannelProxy>;
    for (const channel of COSMOS_NETWORK_CHANNELS) {
        channels[channel] = {policy: "global", ...defaultEndpoint()};
    }
    return {global, channels};
}

interface ParsedEndpointResult {
    readonly endpoint: StoredProxyEndpoint;
    readonly inlineCredentials: StoredProxyCredentials | null;
}

/**
 * 解析并清洗用户输入的代理地址：支持 `host`、`host:port` 或带协议/凭据的完整 URL；
 * 若输入内含 `user:pass@`，立即剥离出凭据交由 SecretStore 加密存储，endpoint 绝不保留凭据。
 */
export function parseEndpointInput(
    input: ProxyEndpointInput,
    current: StoredProxyEndpoint = defaultEndpoint(),
): ParsedEndpointResult {
    const fallbackProtocol = input.protocol !== undefined ? normalizeProtocol(input.protocol, current.protocol) : current.protocol;
    const rawHost = input.host !== undefined ? input.host.trim() : current.host;

    if (rawHost === "") {
        return {
            endpoint: {
                protocol: fallbackProtocol,
                host: "",
                port: input.port !== undefined ? normalizePort(input.port) : null,
            },
            inlineCredentials: null,
        };
    }

    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(rawHost);
    const candidate = hasScheme ? rawHost : `${fallbackProtocol}://${rawHost}`;
    let parsed: URL;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new Error(`无效的代理地址：${rawHost.replace(/\/\/[^/@]*@/u, "//***@")}`);
    }

    const schemeRaw = parsed.protocol.replace(/:$/u, "").toLowerCase();
    const scheme = schemeRaw === "socks5h" ? "socks5" : schemeRaw;
    if (!isProxyProtocol(scheme)) {
        throw new Error(`不支持的代理协议：${schemeRaw}（仅支持 http / https / socks5 / socks4）`);
    }
    if (parsed.hostname === "") {
        throw new Error("代理主机名不能为空");
    }

    const explicitPort = input.port !== undefined ? normalizePort(input.port) : undefined;
    const urlPort = parsed.port !== "" ? normalizePort(Number(parsed.port)) : null;
    const port = explicitPort !== undefined ? explicitPort : (urlPort ?? current.port);

    const inlineUsername = parsed.username !== "" ? decodeURIComponent(parsed.username) : "";
    const inlinePassword = parsed.password !== "" ? decodeURIComponent(parsed.password) : "";
    const inlineCredentials = inlineUsername !== "" || inlinePassword !== ""
        ? {username: inlineUsername, password: inlinePassword}
        : null;

    return {
        endpoint: {
            protocol: hasScheme ? scheme : fallbackProtocol,
            host: parsed.hostname.replace(/^\[|\]$/gu, ""),
            port,
        },
        inlineCredentials,
    };
}

function formatProxyOrigin(endpoint: StoredProxyEndpoint): string | null {
    const host = endpoint.host.trim();
    if (host === "") return null;
    const hostPart = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    const portPart = endpoint.port !== null ? `:${String(endpoint.port)}` : "";
    return `${endpoint.protocol}://${hostPart}${portPart}`;
}

function buildRuntimeProxyHref(endpoint: StoredProxyEndpoint, creds: StoredProxyCredentials | null): string | null {
    const origin = formatProxyOrigin(endpoint);
    if (origin === null) return null;
    const url = new URL(origin);
    if (creds !== null && (creds.username !== "" || creds.password !== "")) {
        url.username = creds.username;
        url.password = creds.password;
    }
    return url.href;
}

function sanitizeProxyOrigin(rawUrl: string): {readonly origin: string | null; readonly hasCredentials: boolean} {
    try {
        const withScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(rawUrl) ? rawUrl : `http://${rawUrl}`;
        const parsed = new URL(withScheme);
        const hostPart = parsed.hostname.includes(":") ? `[${parsed.hostname}]` : parsed.hostname;
        const portPart = parsed.port !== "" ? `:${parsed.port}` : "";
        return {
            origin: `${parsed.protocol}//${hostPart}${portPart}`,
            hasCredentials: parsed.username !== "" || parsed.password !== "",
        };
    } catch {
        return {origin: null, hasCredentials: false};
    }
}

function detectEnvProxy(env: Readonly<Record<string, string | undefined>>): EnvProxySummary {
    for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) {
        const value = env[key]?.trim();
        if (value !== undefined && value !== "") {
            const info = sanitizeProxyOrigin(value);
            return {
                detected: true,
                origin: info.origin,
                hasCredentials: info.hasCredentials,
                envKey: key,
            };
        }
    }
    return {detected: false, origin: null, hasCredentials: false, envKey: null};
}

function isSocksProxyHref(proxyHref: string): boolean {
    return /^socks(?:4|5h?):\/\//iu.test(proxyHref);
}

function sanitizeMessage(raw: string): string {
    return raw.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/giu, "$1***@");
}

export function createCosmosEgress(options: CosmosEgressOptions): CosmosNetworkService {
    const settings = options.settings;
    const secrets = options.secrets;
    const clock = options.clock ?? {now: () => Date.now()};

    const readStoredConfig = (): StoredProxyConfig => {
        const legacy = options.setting();
        const fallback = defaultStoredConfig(legacy.mode, legacy.url ?? null);
        if (settings === undefined) return fallback;

        const raw = settings.raw(NETWORK_SETTING_KEYS.proxyConfig);
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
            return fallback;
        }
        const record = raw as Record<string, unknown>;
        const rawGlobal = typeof record.global === "object" && record.global !== null ? record.global as Record<string, unknown> : {};
        const global: StoredGlobalProxy = {
            mode: normalizeGlobalMode(rawGlobal.mode, fallback.global.mode),
            protocol: normalizeProtocol(rawGlobal.protocol, fallback.global.protocol),
            host: typeof rawGlobal.host === "string" ? rawGlobal.host.trim() : fallback.global.host,
            port: normalizePort(rawGlobal.port),
        };
        const rawChannels = typeof record.channels === "object" && record.channels !== null ? record.channels as Record<string, unknown> : {};
        const channels = {} as Record<CosmosNetworkChannel, StoredChannelProxy>;
        for (const channel of COSMOS_NETWORK_CHANNELS) {
            const entry = typeof rawChannels[channel] === "object" && rawChannels[channel] !== null
                ? rawChannels[channel] as Record<string, unknown>
                : {};
            channels[channel] = {
                policy: normalizeChannelPolicy(entry.policy, "global"),
                protocol: normalizeProtocol(entry.protocol, "http"),
                host: typeof entry.host === "string" ? entry.host.trim() : "",
                port: normalizePort(entry.port),
            };
        }
        return {global, channels};
    };

    const readSecretCredentials = async (ref: string): Promise<StoredProxyCredentials | null> => {
        if (secrets === undefined) return null;
        const raw = await secrets.read(ref);
        if (raw === null || raw.trim() === "") return null;
        try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const username = typeof parsed.username === "string" ? parsed.username : "";
            const password = typeof parsed.password === "string" ? parsed.password : "";
            if (username === "" && password === "") return null;
            return {username, password};
        } catch {
            return null;
        }
    };

    const writeSecretCredentials = async (
        ref: string,
        input: ProxyEndpointInput,
        inline: StoredProxyCredentials | null,
    ): Promise<void> => {
        if (secrets === undefined) return;
        if (input.clearCredentials === true) {
            await secrets.delete(ref);
            return;
        }
        const hasUsernameInput = input.username !== undefined && input.username.trim() !== "";
        const hasPasswordInput = input.password !== undefined && input.password !== "";
        if (inline === null && !hasUsernameInput && !hasPasswordInput) {
            return;
        }
        const existing = await readSecretCredentials(ref);
        const username = hasUsernameInput
            ? input.username!.trim()
            : inline !== null && inline.username !== ""
                ? inline.username
                : (existing?.username ?? "");
        const password = hasPasswordInput
            ? input.password!
            : inline !== null && inline.password !== ""
                ? inline.password
                : (existing?.password ?? "");
        if (username === "" && password === "") {
            await secrets.delete(ref);
            return;
        }
        await secrets.put(ref, JSON.stringify({username, password}));
    };

    const base = createEgress({
        ...options,
        setting: () => {
            const cfg = readStoredConfig();
            const origin = formatProxyOrigin(cfg.global);
            if (cfg.global.mode === "custom" && origin !== null && (cfg.global.protocol === "http" || cfg.global.protocol === "https")) {
                return {mode: "custom", url: origin};
            }
            return {mode: cfg.global.mode === "direct" ? "direct" : "system", url: null};
        },
    });

    const resolveCustomEndpoint = async (
        endpoint: StoredProxyEndpoint,
        secretRef: string,
    ): Promise<{readonly decision: EgressRoute; readonly summary: EgressSummary}> => {
        const origin = formatProxyOrigin(endpoint);
        if (origin === null) {
            const message = "自定义代理缺少主机地址";
            return {
                decision: {ok: false, code: "proxy-invalid", message},
                summary: {
                    mode: "custom",
                    route: "direct",
                    source: {kind: "setting"},
                    origin: null,
                    hasCredentials: false,
                    error: {code: "proxy-invalid", message},
                },
            };
        }
        const creds = await readSecretCredentials(secretRef);
        const href = buildRuntimeProxyHref(endpoint, creds);
        if (href === null) {
            const message = "自定义代理地址无效";
            return {
                decision: {ok: false, code: "proxy-invalid", message},
                summary: {
                    mode: "custom",
                    route: "direct",
                    source: {kind: "setting"},
                    origin: null,
                    hasCredentials: false,
                    error: {code: "proxy-invalid", message},
                },
            };
        }
        return {
            decision: {ok: true, proxy: href},
            summary: {
                mode: "custom",
                route: "proxy",
                source: {kind: "setting"},
                origin,
                hasCredentials: creds !== null,
                error: null,
            },
        };
    };

    const resolveEffective = async (
        url: URL,
        channel: CosmosNetworkChannel | null,
        override?: ProxySetting,
    ): Promise<{readonly decision: EgressRoute; readonly summary: EgressSummary}> => {
        // 回环铁律：无论全局还是单渠道配置了何种代理，本机回环恒定直连（保障 QQ LLBot 等本机服务）
        if (isLoopbackHostname(url.hostname)) {
            const cfg = readStoredConfig();
            const mode: ProxyMode = override?.mode ?? cfg.global.mode;
            return {
                decision: {ok: true, proxy: false},
                summary: {
                    mode,
                    route: mode === "direct" ? "direct" : "bypassed",
                    source: mode === "direct" ? {kind: "direct"} : {kind: "local"},
                    origin: null,
                    hasCredentials: false,
                    error: null,
                },
            };
        }

        const cfg = readStoredConfig();

        // 1. 优先看渠道专属分流配置（独立代理或强制直连）
        if (channel !== null) {
            const ch = cfg.channels[channel];
            if (ch.policy === "direct") {
                return {
                    decision: {ok: true, proxy: false},
                    summary: {
                        mode: "direct",
                        route: "direct",
                        source: {kind: "direct"},
                        origin: null,
                        hasCredentials: false,
                        error: null,
                    },
                };
            }
            if (ch.policy === "custom") {
                return resolveCustomEndpoint(ch, NETWORK_SECRET_REFS.channel(channel));
            }
        }

        // 2. 若调用方给了显式 override（例如历史 X 独立代理）
        if (override !== undefined) {
            if (override.mode === "direct") {
                return {
                    decision: {ok: true, proxy: false},
                    summary: {
                        mode: "direct",
                        route: "direct",
                        source: {kind: "direct"},
                        origin: null,
                        hasCredentials: false,
                        error: null,
                    },
                };
            }
            if (override.mode === "custom" && override.url) {
                const parsed = parseEndpointInput({host: override.url});
                const href = buildRuntimeProxyHref(parsed.endpoint, parsed.inlineCredentials);
                const origin = formatProxyOrigin(parsed.endpoint);
                if (href !== null && origin !== null) {
                    return {
                        decision: {ok: true, proxy: href},
                        summary: {
                            mode: "custom",
                            route: "proxy",
                            source: {kind: "setting"},
                            origin,
                            hasCredentials: parsed.inlineCredentials !== null,
                            error: null,
                        },
                    };
                }
            }
            const [decision, summary] = await Promise.all([base.routeFor(override)(url), base.describe(url, override)]);
            return {decision, summary};
        }

        // 3. 全局代理策略
        if (cfg.global.mode === "direct") {
            return {
                decision: {ok: true, proxy: false},
                summary: {
                    mode: "direct",
                    route: "direct",
                    source: {kind: "direct"},
                    origin: null,
                    hasCredentials: false,
                    error: null,
                },
            };
        }

        if (cfg.global.mode === "custom") {
            return resolveCustomEndpoint(cfg.global, NETWORK_SECRET_REFS.global);
        }

        // 4. `system`：继续兼容进程 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY / NO_PROXY 与操作系统代理
        const [decision, summary] = await Promise.all([base.routeFor({mode: "system"})(url), base.describe(url, {mode: "system"})]);
        return {decision, summary};
    };

    const routeForChannel = (channel: CosmosNetworkChannel, override?: ProxySetting): EgressRouter => {
        return async (url: URL) => (await resolveEffective(url, channel, override)).decision;
    };

    const routeFor = (override?: ProxySetting): EgressRouter => {
        return async (url: URL) => (await resolveEffective(url, null, override)).decision;
    };

    const makeFetch = (channel: CosmosNetworkChannel | null, override?: ProxySetting): typeof fetch => {
        const send = options.fetch ?? fetch;
        return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
            const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const decided = (await resolveEffective(new URL(href), channel, override)).decision;
            if (!decided.ok) {
                throw new Error(decided.message);
            }
            if (typeof decided.proxy === "string" && isSocksProxyHref(decided.proxy) && options.fetch === undefined) {
                return fetchViaSocksProxy(decided.proxy, input, init);
            }
            return send(input, {...init, proxy: decided.proxy as string});
        }) as typeof fetch;
    };

    const fetchFor = (override?: ProxySetting): typeof fetch => makeFetch(null, override);
    const fetchForChannel = (channel: CosmosNetworkChannel, override?: ProxySetting): typeof fetch => makeFetch(channel, override);

    const describe = async (target?: URL, override?: ProxySetting): Promise<EgressSummary> => {
        const probeUrl = target ?? new URL(DEFAULT_TEST_TARGETS.global);
        return (await resolveEffective(probeUrl, null, override)).summary;
    };

    const describeChannel = async (channel: CosmosNetworkChannel, target?: URL, override?: ProxySetting): Promise<EgressSummary> => {
        const probeUrl = target ?? new URL(DEFAULT_TEST_TARGETS[channel]);
        return (await resolveEffective(probeUrl, channel, override)).summary;
    };

    const getConfig = async (): Promise<CosmosNetworkConfigView> => {
        const cfg = readStoredConfig();
        const globalCreds = await readSecretCredentials(NETWORK_SECRET_REFS.global);
        const globalView: GlobalProxyConfigView = {
            mode: cfg.global.mode,
            protocol: cfg.global.protocol,
            host: cfg.global.host,
            port: cfg.global.port,
            hasCredentials: globalCreds !== null,
            username: globalCreds?.username || null,
        };

        const channelEntries = await Promise.all(
            COSMOS_NETWORK_CHANNELS.map(async (channel): Promise<[CosmosNetworkChannel, ChannelProxyConfigView]> => {
                const entry = cfg.channels[channel];
                const creds = await readSecretCredentials(NETWORK_SECRET_REFS.channel(channel));
                return [
                    channel,
                    {
                        channel,
                        policy: entry.policy,
                        protocol: entry.protocol,
                        host: entry.host,
                        port: entry.port,
                        hasCredentials: creds !== null,
                        username: creds?.username || null,
                    },
                ];
            }),
        );

        return {
            global: globalView,
            env: detectEnvProxy(options.startupEnv),
            channels: Object.fromEntries(channelEntries) as Record<CosmosNetworkChannel, ChannelProxyConfigView>,
            loopbackHosts: LOOPBACK_HOSTS,
        };
    };

    const updateConfig = async (input: CosmosNetworkConfigUpdateInput): Promise<CosmosNetworkConfigView> => {
        const current = readStoredConfig();
        let nextGlobal = current.global;

        if (input.global !== undefined) {
            const parsed = parseEndpointInput(input.global, current.global);
            const nextMode = input.global.mode !== undefined ? normalizeGlobalMode(input.global.mode, current.global.mode) : current.global.mode;
            if (nextMode === "custom" && parsed.endpoint.host === "") {
                throw new Error("启用自定义全局代理时，代理主机地址不能为空");
            }
            nextGlobal = {
                mode: nextMode,
                ...parsed.endpoint,
            };
            await writeSecretCredentials(NETWORK_SECRET_REFS.global, input.global, parsed.inlineCredentials);
        }

        const nextChannels: Record<CosmosNetworkChannel, StoredChannelProxy> = {...current.channels};
        if (input.channels !== undefined) {
            for (const channel of COSMOS_NETWORK_CHANNELS) {
                const patch: ChannelProxyConfigInput | undefined = input.channels[channel];
                if (patch === undefined) continue;
                const prev = current.channels[channel];
                const parsed = parseEndpointInput(patch, prev);
                const nextPolicy = patch.policy !== undefined ? normalizeChannelPolicy(patch.policy, prev.policy) : prev.policy;
                if (nextPolicy === "custom" && parsed.endpoint.host === "") {
                    throw new Error(`渠道 ${channel} 选择独立代理时，代理主机地址不能为空`);
                }
                nextChannels[channel] = {
                    policy: nextPolicy,
                    ...parsed.endpoint,
                };
                await writeSecretCredentials(NETWORK_SECRET_REFS.channel(channel), patch, parsed.inlineCredentials);
            }
        }

        const nextStored: StoredProxyConfig = {global: nextGlobal, channels: nextChannels};
        if (settings !== undefined) {
            const saved = await settings.set(NETWORK_SETTING_KEYS.proxyConfig, nextStored);
            if (!saved.ok) {
                throw new Error(saved.detail);
            }
            // 同步精简后的无凭据旧键，保证老读口兼容
            const legacyUrl = nextGlobal.mode === "custom" ? formatProxyOrigin(nextGlobal) : null;
            await settings.set(NETWORK_SETTING_KEYS.proxyMode, nextGlobal.mode);
            await settings.set(NETWORK_SETTING_KEYS.proxyUrl, legacyUrl);
        }
        return getConfig();
    };

    const testConnectivity = async (input: CosmosNetworkTestInput = {}): Promise<CosmosNetworkTestResult> => {
        const channel = input.channel ?? "global";
        const configuredTarget = options.testTargets?.[channel] ?? DEFAULT_TEST_TARGETS[channel];
        let targetHref = configuredTarget;
        if (input.targetUrl !== undefined && input.targetUrl.trim() !== "") {
            let parsedTarget: URL;
            try {
                parsedTarget = new URL(input.targetUrl.trim());
            } catch {
                throw new Error("测速目标 URL 格式无效");
            }
            if (parsedTarget.protocol !== "http:" && parsedTarget.protocol !== "https:") {
                throw new Error("测速目标仅支持 http/https 协议");
            }
            targetHref = parsedTarget.href;
        }

        const targetUrl = new URL(targetHref);
        const scopedChannel = channel === "global" ? null : channel;
        const {summary} = await resolveEffective(targetUrl, scopedChannel);
        if (summary.error !== null) {
            return {
                ok: false,
                channel,
                targetUrl: targetHref,
                route: summary.route,
                proxyOrigin: summary.origin,
                status: null,
                latencyMs: 0,
                message: sanitizeMessage(summary.error.message),
            };
        }

        const started = clock.now();
        const fetcher = scopedChannel === null ? fetchFor() : fetchForChannel(scopedChannel);
        try {
            const response = await fetcher(targetHref, {
                method: "GET",
                redirect: "manual",
                signal: AbortSignal.timeout(8_000),
                headers: {"user-agent": "Cosmos-Network-Probe/1.0"},
            });
            await response.body?.cancel();
            const latencyMs = Math.max(0, clock.now() - started);
            const reachable = response.status >= 200 && response.status < 500;
            return {
                ok: reachable,
                channel,
                targetUrl: targetHref,
                route: summary.route,
                proxyOrigin: summary.origin,
                status: response.status,
                latencyMs,
                message: reachable
                    ? `出口连通（HTTP ${String(response.status)}）`
                    : `远端返回 HTTP ${String(response.status)}`,
            };
        } catch (error) {
            const latencyMs = Math.max(0, clock.now() - started);
            const detail = error instanceof Error ? error.message : String(error);
            return {
                ok: false,
                channel,
                targetUrl: targetHref,
                route: summary.route,
                proxyOrigin: summary.origin,
                status: null,
                latencyMs,
                message: sanitizeMessage(detail),
            };
        }
    };

    return {
        routeFor,
        fetchFor,
        describe,
        routeForChannel,
        fetchForChannel,
        describeChannel,
        getConfig,
        updateConfig,
        testConnectivity,
    };
}
