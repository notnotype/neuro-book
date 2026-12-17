/**
 * 真实启动整套 Cosmos 服务端（全部底座插件 + Phase 3 插件）的测试台：临时状态根、回环端口、可注入产品时钟。
 * 外部系统（订阅源、LLBot、SMTP、模型）由调用方用本机回环的假服务器提供，不出本机。
 */

import {Database} from "bun:sqlite";
import {readdirSync, readFileSync, rmSync, statSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {readCosmosServerConfig} from "../config";
import {claimCosmosStateRoot} from "../instance";
import {startCosmosServer} from "../start";
import type {RunningCosmosServer} from "../start";
import {makeCosmosTempDir} from "./temp-dir";

export interface TestApp {
    readonly stateRoot: string;
    readonly baseUrl: string;
    readonly server: RunningCosmosServer;
    /** 对插件路由发请求：`api("cosmos.collectors.rss", "POST", "/probe", {...})`。 */
    api<T = unknown>(plugin: string, method: string, path: string, body?: unknown): Promise<{readonly status: number; readonly body: T}>;
    /** 只读打开业务库，供断言落盘内容。 */
    sqlite(): Database;
    /** 递归读状态根下所有文件，返回包含 `needle` 的相对路径（用于断言明文没有落盘）。 */
    filesContaining(needle: string): string[];
    stop(): Promise<void>;
}

export interface TestAppOptions {
    readonly clock?: RuntimeClock;
    readonly env?: Readonly<Record<string, string | undefined>>;
    /** 启动前写进 `settings.json` 的非敏感设置（如 RSSHub 地址、LLBot 地址）。 */
    readonly settings?: Readonly<Record<string, unknown>>;
}

export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
    const stateRoot = makeCosmosTempDir("cosmos-app-");
    const config = readCosmosServerConfig(
        [],
        {COSMOS_STATE_ROOT: stateRoot, COSMOS_HOST: "127.0.0.1", COSMOS_PORT: "0", COSMOS_RPC_PORT: "0"},
        stateRoot,
    );
    if (options.settings !== undefined) writeFileSync(join(stateRoot, "settings.json"), JSON.stringify(options.settings));
    const claimed = await claimCosmosStateRoot({stateRoot, kind: "product", report: () => undefined});
    if (!claimed.ok) throw new Error("state root claim failed in test app");
    const server = startCosmosServer({
        config,
        claim: claimed.claim,
        env: {COSMOS_MODELS_CATALOG_URL: "", ...options.env},
        signals: [],
        stopInput: null,
        ...(options.clock === undefined ? {} : {runtimeClock: options.clock}),
    });
    await server.ready;
    const baseUrl = server.url;
    if (baseUrl === null) throw new Error("test app has no url");
    const databases: Database[] = [];
    let stopped = false;

    const walk = (dir: string, out: string[]): void => {
        for (const entry of readdirSync(dir)) {
            const full = join(dir, entry);
            let isDir = false;
            try {
                isDir = statSync(full).isDirectory();
            } catch {
                continue;
            }
            if (isDir) walk(full, out);
            else out.push(full);
        }
    };

    return {
        stateRoot,
        baseUrl,
        server,
        async api<T>(plugin: string, method: string, path: string, body?: unknown) {
            const response = await fetch(`${baseUrl}/api/${plugin}${path}`, {
                method,
                headers: body === undefined ? {} : {"content-type": "application/json"},
                ...(body === undefined ? {} : {body: JSON.stringify(body)}),
            });
            const text = await response.text();
            let parsed: unknown = text;
            try {
                parsed = text === "" ? null : JSON.parse(text);
            } catch {
                // 非 JSON 响应（例如 SSE 文本）原样交回
            }
            return {status: response.status, body: parsed as T};
        },
        sqlite() {
            const db = new Database(join(stateRoot, "cosmos.sqlite"), {readonly: true});
            databases.push(db);
            return db;
        },
        filesContaining(needle) {
            const files: string[] = [];
            walk(stateRoot, files);
            const hits: string[] = [];
            for (const file of files) {
                // 套接字、锁文件等读不了的忽略；SQLite 的 WAL 也要读，明文可能还没并回主库文件。
                try {
                    if (readFileSync(file).includes(needle)) hits.push(file.slice(stateRoot.length + 1));
                } catch {
                    continue;
                }
            }
            return hits;
        },
        async stop() {
            if (stopped) return;
            stopped = true;
            for (const db of databases) db.close();
            server.requestStop("test-stop");
            await server.stopped;
            rmSync(stateRoot, {recursive: true, force: true});
        },
    };
}
