/**
 * Cosmos 服务端宿主装配：调用 `@notnotype/nb-host/server` 的 `startHostServer`，
 * 接管状态根认领、回环/Host/Origin 安全门禁、RPC 端口与插件生命周期。
 */

import {randomUUID} from "node:crypto";

import {startHostServer} from "@notnotype/nb-host/server";
import type {DrainClock, ExitCode, ProcessEvents} from "@notnotype/nb-host/server";
import type {Application, StopResult} from "@notnotype/nb-runtime/application";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition, PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {productPlugins} from "cosmos/manifest";
import {clockKey, startupEnvKey, stateRootKey} from "cosmos/shared/host";
import {COSMOS_PLATFORM, PRODUCT_NAME} from "cosmos/shared/product";

import {createBrowserBootstrapRoute} from "./browser-bootstrap";
import type {CosmosServerConfig} from "./config";
import type {CosmosStateRootClaim} from "./instance";
import {assembleServerPlugins, HTTP_PLUGIN_ID} from "./plugins";
import type {ServerPluginContext} from "./plugins";
import {startupEnv} from "./startup-env";

export interface StartCosmosServerOptions {
    readonly config: CosmosServerConfig;
    readonly claim: CosmosStateRootClaim;
    readonly manifest?: ReadonlyArray<PluginDescriptor>;
    readonly plugins?: (context: ServerPluginContext) => ReadonlyArray<PluginDefinition>;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly process?: ProcessEvents;
    readonly signals?: ReadonlyArray<NodeJS.Signals>;
    readonly stopInput?: NodeJS.ReadableStream | null;
    readonly clock?: DrainClock;
    /** 产品时钟（定时采集、冷却窗口等读它）；缺省为系统时钟，测试注入手动时钟推进时间。 */
    readonly runtimeClock?: RuntimeClock;
    readonly onListening?: (url: string) => void;
    readonly onRpcListening?: (url: string) => void;
    readonly writeFatal?: (line: string) => void;
}

export interface CosmosServerStopOutcome {
    readonly exitCode: ExitCode;
    readonly failures: ReadonlyArray<unknown>;
    readonly result: StopResult;
}

export interface RunningCosmosServer {
    readonly application: Application;
    readonly ready: Promise<void>;
    readonly stopped: Promise<CosmosServerStopOutcome>;
    readonly url: string | null;
    readonly rpcUrl: string;
    readonly activeRequests: number;
    requestStop(source: string): void;
}

export function startCosmosServer(options: StartCosmosServerOptions): RunningCosmosServer {
    const manifest = options.manifest ?? productPlugins;
    const stateRoot = Object.freeze({path: options.config.stateRoot});
    const envSnapshot = options.env ?? startupEnv;
    const runId = randomUUID();

    const server = startHostServer({
        product: {name: PRODUCT_NAME},
        platform: COSMOS_PLATFORM,
        listen: {
            host: options.config.host,
            port: options.config.port,
            rpcPort: options.config.rpcPort,
            shiftPorts: options.config.shiftPorts,
            allowedOrigins: options.config.allowedOrigins,
        },
        logDirectory: options.config.logDirectory,
        claim: options.claim,
        http: {
            id: HTTP_PLUGIN_ID,
            staticRoot: options.config.webRoot,
            hostRoutes: ({rpc}) => [createBrowserBootstrapRoute(manifest, rpc, runId)],
        },
        plugins: (context) => {
            const config = {
                ...options.config,
                port: context.listen.port,
                rpcPort: context.listen.rpcPort,
            };
            return (options.plugins ?? assembleServerPlugins)({
                config,
                manifest,
                store: context.store,
                rpc: context.rpc,
                hostPlugins: context.hostPlugins,
            });
        },
        capabilities: () => [
            {id: "host.state-root", key: stateRootKey, create: () => stateRoot},
            {id: "host.startup-env", key: startupEnvKey, create: () => ({env: envSnapshot})},
            {id: "host.clock", key: clockKey, create: () => options.runtimeClock ?? systemClock},
        ],
        requiredPlugins: (plugins) => plugins.map((plugin) => plugin.id),
        readyInfo: () => ({}),
        process: options.process,
        signals: options.signals,
        stopInput: options.stopInput,
        clock: options.clock,
        onListening: options.onListening,
        onRpcListening: options.onRpcListening,
        writeFatal: options.writeFatal,
    });

    return {
        application: server.application,
        ready: server.ready,
        stopped: server.stopped,
        get url() {
            return server.url;
        },
        rpcUrl: server.rpcUrl,
        get activeRequests() {
            return server.activeRequests;
        },
        requestStop: (source) => server.requestStop(source),
    };
}
