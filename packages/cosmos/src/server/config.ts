/**
 * Cosmos 服务端启动配置：解析并校验环境变量与命令行参数。
 *
 * 默认端口段：HTTP 4600 / RPC 4601（避开 42xx、4400/4401 与 45xx）。
 * 仅允许监听回环地址；状态根必须显式通过 COSMOS_STATE_ROOT 指定。
 */

import {join, resolve} from "node:path";

import {assertLoopbackHost, HostConfigError, parseAllowedOrigins} from "@notnotype/nb-host/server";

export interface CosmosServerConfig {
    readonly host: string;
    readonly port: number;
    readonly rpcPort: number;
    readonly stateRoot: string;
    readonly logDirectory: string;
    readonly webRoot: string | null;
    readonly stopStdin: boolean;
    readonly shiftPorts: boolean;
    readonly allowedOrigins: ReadonlyArray<string>;
}

export type CosmosServerConfigErrorCode =
    | "unknown-argument"
    | "invalid-port"
    | "non-loopback-host"
    | "missing-state-root"
    | "invalid-origin";

export class CosmosServerConfigError extends Error {
    readonly code: CosmosServerConfigErrorCode;

    constructor(code: CosmosServerConfigErrorCode, message: string) {
        super(message);
        this.name = "CosmosServerConfigError";
        this.code = code;
    }
}

export const COSMOS_DEFAULT_HOST = "127.0.0.1";
export const COSMOS_DEFAULT_PORT = 4600;
export const COSMOS_DEFAULT_RPC_PORT = 4601;

function isUnset(value: string | undefined): boolean {
    return value === undefined || value.trim() === "";
}

function parsePort(name: string, value: string | undefined, fallback: number): number {
    if (isUnset(value)) return fallback;
    const port = Number(value);
    if (!Number.isInteger(port) || port < 0 || port > 65_535) {
        throw new CosmosServerConfigError("invalid-port", `${name} 必须是 0..65535 的整数，收到 ${value}`);
    }
    return port;
}

function hostConfig<T>(check: () => T): T {
    try {
        return check();
    } catch (error) {
        if (error instanceof HostConfigError) {
            throw new CosmosServerConfigError(error.code, error.message);
        }
        throw error;
    }
}

export function readCosmosServerConfig(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    cwd: string,
): CosmosServerConfig {
    let stopStdin = false;
    for (const argument of argv) {
        if (argument === "--stop-stdin") {
            stopStdin = true;
        } else {
            throw new CosmosServerConfigError("unknown-argument", `未知参数：${argument}`);
        }
    }

    const host = env.COSMOS_HOST?.trim() || COSMOS_DEFAULT_HOST;
    hostConfig(() => assertLoopbackHost(host, `COSMOS_HOST=${host}`));
    const port = parsePort("COSMOS_PORT", env.COSMOS_PORT, COSMOS_DEFAULT_PORT);
    const rpcPort = parsePort("COSMOS_RPC_PORT", env.COSMOS_RPC_PORT, COSMOS_DEFAULT_RPC_PORT);
    const allowedOrigins = hostConfig(() => parseAllowedOrigins(env.COSMOS_ALLOWED_ORIGINS, "COSMOS_ALLOWED_ORIGINS"));

    const stateRootInput = env.COSMOS_STATE_ROOT?.trim();
    if (!stateRootInput) {
        throw new CosmosServerConfigError("missing-state-root", "缺少 COSMOS_STATE_ROOT：后端需要显式的状态根来存放日志、SQLite 与凭据");
    }
    const stateRoot = resolve(cwd, stateRootInput);
    const webRootInput = env.COSMOS_WEB_ROOT?.trim();
    const webRoot = webRootInput ? resolve(cwd, webRootInput) : null;
    const shiftPorts = isUnset(env.COSMOS_PORT) && isUnset(env.COSMOS_RPC_PORT);

    return {
        host,
        port,
        rpcPort,
        stateRoot,
        logDirectory: join(stateRoot, "logs"),
        webRoot,
        stopStdin,
        shiftPorts,
        allowedOrigins,
    };
}
