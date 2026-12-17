import {afterEach, describe, expect, test} from "bun:test";
import {rmSync} from "node:fs";

import type {PageLifecycleTarget} from "@notnotype/nb-host/web";

import {readCosmosServerConfig} from "cosmos/server/config";
import {claimCosmosStateRoot} from "cosmos/server/instance";
import {startCosmosServer} from "cosmos/server/start";
import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

import {createCosmosBrowserWindow} from "./window";

const createdDirs: string[] = [];

afterEach(() => {
    while (createdDirs.length > 0) {
        rmSync(createdDirs.pop()!, {recursive: true, force: true});
    }
});

describe("Cosmos 浏览器窗口启动", () => {
    test("页面没内置服务端要求的插件时报失败，并关掉已建立的 RPC 会话（不留自动重连）", async () => {
        const stateRoot = makeCosmosTempDir("cosmos-window-");
        createdDirs.push(stateRoot);
        const claimed = await claimCosmosStateRoot({stateRoot, kind: "product", report: () => undefined});
        expect(claimed.ok).toBe(true);
        if (!claimed.ok) return;
        const server = startCosmosServer({
            config: readCosmosServerConfig([], {
                COSMOS_STATE_ROOT: stateRoot,
                COSMOS_HOST: "127.0.0.1",
                COSMOS_PORT: "0",
                COSMOS_RPC_PORT: "0",
            }, stateRoot),
            claim: claimed.claim,
            env: {COSMOS_MODELS_CATALOG_URL: ""},
            signals: [],
            stopInput: null,
        });

        // 记下页面期间建立过的全部 WebSocket，失败后它们都必须已在关闭
        const RealWebSocket = globalThis.WebSocket;
        const sockets: WebSocket[] = [];
        class RecordingWebSocket extends RealWebSocket {
            constructor(...args: ConstructorParameters<typeof WebSocket>) {
                super(...args);
                sockets.push(this);
            }
        }
        globalThis.WebSocket = RecordingWebSocket as unknown as typeof WebSocket;
        try {
            await server.ready;
            const browserWindow = createCosmosBrowserWindow({
                baseUrl: server.url!,
                clientIdentity: "test-client",
                page: {} as PageLifecycleTarget,
                console,
                navigation: {
                    navigateDocument: () => undefined,
                    reloadDocument: () => undefined,
                    openExternal: () => "blocked",
                    currentUrl: () => server.url!,
                    replaceUrl: () => undefined,
                },
                builtin: [],
                definitions: {},
            });

            const outcome = await browserWindow.start();
            expect(outcome.status).toBe("failed");
            if (outcome.status === "failed") expect(outcome.reason).toContain("页面未内置");
            expect(sockets.length).toBeGreaterThan(0);
            for (const socket of sockets) {
                expect(socket.readyState).toBeGreaterThanOrEqual(WebSocket.CLOSING);
            }
        } finally {
            globalThis.WebSocket = RealWebSocket;
            server.requestStop("cleanup");
            await server.stopped;
        }
    });
});
