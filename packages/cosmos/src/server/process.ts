/**
 * Cosmos 后端进程主流程：读取配置 -> 认领状态根 -> 启动宿主服务端 -> 等待有序停机与 OMP 清理。
 */

import {writeSync} from "node:fs";

import {ServerAssemblyError, ServerStartupError} from "@notnotype/nb-host/server";
import type {InstanceKind} from "@notnotype/nb-host/server";
import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {CosmosServerConfigError, readCosmosServerConfig} from "./config";
import type {CosmosServerConfig} from "./config";
import {claimCosmosStateRoot} from "./instance";
import {ompProcess} from "./omp-process";
import {startCosmosServer} from "./start";
import type {RunningCosmosServer} from "./start";

function writeFatal(event: string, fields: Record<string, unknown>): void {
    writeSync(2, `${JSON.stringify({level: "fatal", event, ...fields})}\n`);
}

function readConfigOrExit(): CosmosServerConfig {
    try {
        return readCosmosServerConfig(process.argv.slice(2), process.env, process.cwd());
    } catch (error) {
        if (!(error instanceof CosmosServerConfigError)) throw error;
        writeFatal("cosmos.config.invalid", {code: error.code, message: error.message});
        process.exit(1);
    }
}

async function exitAfterOmpCleanup(code: number): Promise<never> {
    await ompProcess.cleanup();
    process.exit(code);
}

export interface RunCosmosServerProcessOptions {
    readonly kind?: InstanceKind;
    readonly config?: CosmosServerConfig;
    readonly quiet?: boolean;
}

export async function runCosmosServerProcess(
    manifest: ReadonlyArray<PluginDescriptor>,
    options: RunCosmosServerProcessOptions = {},
): Promise<never> {
    const config = options.config ?? readConfigOrExit();
    const claimed = await claimCosmosStateRoot({
        stateRoot: config.stateRoot,
        kind: options.kind ?? "product",
        report: (event, error) => writeFatal(`cosmos.claim.${event}`, {
            message: error instanceof Error ? error.message : String(error),
        }),
    });

    if (!claimed.ok) {
        writeFatal("cosmos.claim.rejected", {
            reason: claimed.reason,
            ...("detail" in claimed ? {detail: claimed.detail} : {instance: claimed.instance}),
        });
        return exitAfterOmpCleanup(1);
    }

    let server: RunningCosmosServer;
    try {
        server = startCosmosServer({
            config,
            claim: claimed.claim,
            manifest,
            stopInput: config.stopStdin ? process.stdin : null,
            onListening: (url) => {
                if (options.quiet !== true) console.log(`Listening on ${url}`);
            },
            onRpcListening: (url) => {
                if (options.quiet !== true) console.log(`RPC listening on ${url}`);
            },
        });
    } catch (error) {
        await claimed.claim.release();
        if (!(error instanceof ServerAssemblyError)) throw error;
        writeFatal("cosmos.assembly.failed", {message: error.message});
        return exitAfterOmpCleanup(1);
    }

    server.ready.catch((error: unknown) => {
        if (error instanceof ServerStartupError) {
            writeFatal("cosmos.startup.failed", {
                message: error.message,
                failures: error.failures.map((item) => ({
                    source: item.source,
                    reason: item.reason,
                    message: item.error?.message ?? null,
                })),
            });
        }
    });

    const outcome = await server.stopped;
    return exitAfterOmpCleanup(outcome.exitCode);
}
