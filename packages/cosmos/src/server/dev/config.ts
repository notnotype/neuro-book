/**
 * Cosmos 开发模式端口与状态根参数：
 * - 页面服务（Vite）：COSMOS_DEV_PORT（默认 4600）
 * - 内核 RPC 端口：COSMOS_DEV_RPC_PORT（默认 4601）
 * - 后端 HTTP 端口：COSMOS_DEV_BACKEND_PORT（默认 4602，页面服务代理 /api 至此端口）
 */

import {join, resolve} from "node:path";

export interface CosmosDevConfig {
    readonly host: string;
    readonly pagePort: number;
    readonly rpcPort: number;
    readonly backendPort: number;
    readonly shiftPorts: boolean;
    readonly stateRoot: string;
}

export class CosmosDevConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CosmosDevConfigError";
    }
}

function parseDevPort(env: Readonly<Record<string, string | undefined>>, name: string, fallback: number): number {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const port = Number(raw);
    // 不接受 0：开发模式要在启动前就把页面端口写进允许来源、后端端口写进 Vite 代理目标，
    // 系统随机分配的端口在那之前不可知。
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new CosmosDevConfigError(`${name} 必须是 1..65535 的整数，收到 ${raw}`);
    }
    return port;
}

export function readCosmosDevConfig(env: Readonly<Record<string, string | undefined>>, packageRoot: string): CosmosDevConfig {
    const stateRootInput = env.COSMOS_STATE_ROOT?.trim();
    return {
        host: "127.0.0.1",
        pagePort: parseDevPort(env, "COSMOS_DEV_PORT", 4600),
        rpcPort: parseDevPort(env, "COSMOS_DEV_RPC_PORT", 4601),
        backendPort: parseDevPort(env, "COSMOS_DEV_BACKEND_PORT", 4602),
        shiftPorts: ["COSMOS_DEV_PORT", "COSMOS_DEV_RPC_PORT", "COSMOS_DEV_BACKEND_PORT"].every((key) => !env[key]?.trim()),
        stateRoot: stateRootInput ? resolve(packageRoot, stateRootInput) : join(packageRoot, ".dev-state"),
    };
}
