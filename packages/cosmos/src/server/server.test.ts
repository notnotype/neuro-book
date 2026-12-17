import {afterEach, describe, expect, test} from "bun:test";
import {rmSync} from "node:fs";

import {readCosmosServerConfig} from "./config";
import {claimCosmosStateRoot} from "./instance";
import {startCosmosServer} from "./start";
import {makeCosmosTempDir} from "./testing/temp-dir";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = makeCosmosTempDir("cosmos-server-");
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        rmSync(createdDirs.pop()!, {recursive: true, force: true});
    }
});

describe("Cosmos server host assembly", () => {
    test("真实启动全部底座插件，提供 /api/runtime/health、/api/runtime/bootstrap 与 workbench-shell 状态/SSE 并优雅排空停机", async () => {
        const stateRoot = createTempDir();
        const config = readCosmosServerConfig(
            [],
            {
                COSMOS_STATE_ROOT: stateRoot,
                COSMOS_HOST: "127.0.0.1",
                COSMOS_PORT: "0",
                COSMOS_RPC_PORT: "0",
            },
            stateRoot,
        );

        const claimed = await claimCosmosStateRoot({
            stateRoot,
            kind: "product",
            report: () => undefined,
        });
        expect(claimed.ok).toBe(true);
        if (!claimed.ok) return;

        const server = startCosmosServer({
            config,
            claim: claimed.claim,
            env: {COSMOS_MODELS_CATALOG_URL: ""},
            signals: [],
            stopInput: null,
        });

        try {
            await server.ready;
            expect(server.url).not.toBeNull();
            const baseUrl = server.url!;

            const healthRes = await fetch(`${baseUrl}/api/runtime/health`);
            expect(healthRes.status).toBe(200);
            expect(await healthRes.json()).toEqual({status: "ok"});

            const bootstrapRes = await fetch(`${baseUrl}/api/runtime/bootstrap`);
            expect(bootstrapRes.status).toBe(200);
            const bootstrap = (await bootstrapRes.json()) as {
                protocolVersion: number;
                plugins: Array<{id: string}>;
                rpc: {port: number; path: string};
            };
            expect(bootstrap.protocolVersion).toBe(1);
            expect(bootstrap.plugins.map((p) => p.id)).toContain("cosmos.workbench-shell");
            expect(bootstrap.rpc.port).toBeGreaterThan(0);

            const statusRes = await fetch(`${baseUrl}/api/cosmos.workbench-shell/status`);
            expect(statusRes.status).toBe(200);
            const shellState = (await statusRes.json()) as {feed: {cards: Array<{kind: string}>}; watchdog: {state: string}};
            expect(shellState.watchdog.state).toBe("watching");
            expect(new Set(shellState.feed.cards.map((card) => card.kind))).toEqual(new Set(["deep_article", "interactive_brief", "qq_topic", "vocab_app"]));

            // 验证 SSE 通道发首包后，后端请求停机能通过 registerEventStream 优雅排空不卡死
            const sseRes = await fetch(`${baseUrl}/api/cosmos.workbench-shell/events`);
            expect(sseRes.status).toBe(200);
            const reader = sseRes.body!.getReader();
            const firstChunk = await reader.read();
            expect(firstChunk.done).toBe(false);
            expect(new TextDecoder().decode(firstChunk.value)).toContain("event: watchdog");

            server.requestStop("test-shutdown");
            const outcome = await server.stopped;
            await reader.cancel().catch(() => undefined);
            expect(outcome.exitCode).toBe(0);
            expect(outcome.failures).toEqual([]);
        } finally {
            server.requestStop("cleanup");
            await server.stopped;
        }
    // 整机启动（约 25 个插件装配、迁移、密钥与模型服务初始化）是确定的同步 CPU 工作，不是在等竞态；
    // 机器负载升高时耗时按比例放大，会越过 bun 默认的 5 秒，所以显式放宽到 30 秒而不去掩盖任何等待。
    }, 30_000);
});
