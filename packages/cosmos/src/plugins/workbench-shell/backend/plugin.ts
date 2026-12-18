import {existsSync, statSync} from "node:fs";

import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosAgentKey} from "cosmos/plugins/agent/shared/contracts";
import type {CosmosMemoryService} from "cosmos/plugins/agent/shared/contracts";
import {cosmosMediaKey} from "cosmos/plugins/media/shared/contracts";
import type {CosmosMediaService} from "cosmos/plugins/media/shared/contracts";
import {cosmosSafeHtmlKey} from "cosmos/plugins/safe-html/shared/contracts";
import type {CosmosSafeHtmlService} from "cosmos/plugins/safe-html/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {clockKey, stateRootKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosWorkbenchContract} from "../shared/contracts";
import type {MaintenanceMemoryFileView, MaintenanceOverviewView, SampleMode, SyncHistoryEntryView} from "../shared/dto";
import {buildSamplePayload, buildWatchdogStatus} from "./seed";

const PRIORITY_MEMORY_FILES = ["PROFILE.md", "notes.md", "vocab.md"] as const;

function safeFileSize(path: string): number {
    try {
        return existsSync(path) ? statSync(path).size : 0;
    } catch {
        return 0;
    }
}

/** 清理错误摘要中的凭据片段（URL user:pass、Bearer、cookie、token 等），绝不向维护视图回显敏感值。 */
function sanitizeSyncError(raw: string | null): string | null {
    if (raw === null) return null;
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const masked = trimmed
        .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/giu, "$1***@")
        .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/giu, "$1 ***")
        .replace(/\b(auth_token|ct0|sessdata|bili_jct|password|passwd|api[_-]?key|token|secret)\s*[:=]\s*[^\s;,&"']+/giu, "$1=***");
    return masked.length > 220 ? `${masked.slice(0, 217)}...` : masked;
}

interface MaintenanceDeps {
    readonly stateRoot: string;
    readonly storage: CosmosStorageService;
    readonly media: CosmosMediaService;
    readonly memory: CosmosMemoryService;
    readonly clock: {now(): number};
}

async function collectMemoryFiles(memory: CosmosMemoryService): Promise<Array<{readonly path: string; readonly content: string; readonly hash: string; readonly byteSize: number}>> {
    const paths = new Set<string>(PRIORITY_MEMORY_FILES);
    const listed = await memory.list("");
    if (listed.ok) {
        for (const entry of listed.value) {
            if (entry.kind === "file" && entry.path.endsWith(".md")) {
                paths.add(entry.path);
            }
        }
    }
    const ordered = [
        ...PRIORITY_MEMORY_FILES,
        ...[...paths].filter((p) => !(PRIORITY_MEMORY_FILES as readonly string[]).includes(p)).sort(),
    ];
    const files: Array<{readonly path: string; readonly content: string; readonly hash: string; readonly byteSize: number}> = [];
    for (const relPath of ordered) {
        const read = await memory.read(relPath);
        if (!read.ok) continue;
        files.push({
            path: read.value.path,
            content: read.value.content,
            hash: read.value.hash,
            byteSize: Buffer.byteLength(read.value.content, "utf8"),
        });
    }
    return files;
}

async function buildMaintenanceOverview(deps: MaintenanceDeps): Promise<MaintenanceOverviewView> {
    const db = deps.storage.db;
    const countOf = (table: string): number =>
        db.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0;

    const runs = db.query<{
        id: string;
        source_id: string;
        source_name: string | null;
        source_kind: string | null;
        trigger_kind: string;
        status: string;
        fetched_count: number;
        created_count: number;
        updated_count: number;
        duplicate_count: number;
        error_code: string | null;
        error_message: string | null;
        started_at: number;
        finished_at: number | null;
    }, []>(
        `SELECT r.id, r.source_id, s.name AS source_name, s.kind AS source_kind,
                r.trigger_kind, r.status, r.fetched_count, r.created_count,
                r.updated_count, r.duplicate_count, r.error_code, r.error_message,
                r.started_at, r.finished_at
         FROM ingest_runs r
         LEFT JOIN sources s ON s.id = r.source_id
         ORDER BY r.started_at DESC
         LIMIT 25`,
    ).all();

    const recentRuns: SyncHistoryEntryView[] = runs.map((row) => ({
        id: row.id,
        sourceId: row.source_id,
        sourceName: row.source_name ?? row.source_id,
        sourceKind: row.source_kind ?? "unknown",
        triggerKind: row.trigger_kind,
        status: row.status,
        fetchedCount: row.fetched_count,
        createdCount: row.created_count,
        updatedCount: row.updated_count,
        duplicateCount: row.duplicate_count,
        errorCode: row.error_code,
        errorSummary: sanitizeSyncError(row.error_message),
        startedAt: row.started_at,
        finishedAt: row.finished_at,
    }));

    const memFiles = await collectMemoryFiles(deps.memory);
    const memoryViews: MaintenanceMemoryFileView[] = memFiles.map((file) => ({
        path: file.path,
        byteSize: file.byteSize,
        hash: file.hash,
    }));

    const dbPath = deps.storage.dbPath;
    return {
        stateRoot: deps.stateRoot,
        database: {
            path: dbPath,
            byteSize: safeFileSize(dbPath),
            walByteSize: safeFileSize(`${dbPath}-wal`) + safeFileSize(`${dbPath}-shm`),
            counts: {
                items: countOf("items"),
                sources: db.query<{n: number}, []>("SELECT COUNT(*) AS n FROM sources WHERE deleted_at IS NULL").get()?.n ?? 0,
                stories: countOf("stories"),
                briefs: countOf("briefs"),
                mediaAssets: countOf("media_assets"),
                ingestRuns: countOf("ingest_runs"),
            },
        },
        media: deps.media.stats(),
        memory: {
            rootDir: deps.memory.rootDir,
            files: memoryViews,
        },
        recentRuns,
    };
}

function createWorkbenchHttpRoutes(safeHtml: CosmosSafeHtmlService, maintenance: MaintenanceDeps): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/status", (c) => {
        const rawMode = c.req.query("mode");
        const mode: SampleMode = rawMode === "empty" || rawMode === "degraded" ? rawMode : "sample";
        return c.json(buildSamplePayload(mode, safeHtml, new Date().toISOString()));
    });

    app.get("/maintenance/overview", async (c) => {
        return c.json(await buildMaintenanceOverview(maintenance));
    });

    app.get("/maintenance/memory-backup", async (c) => {
        const format = c.req.query("format") === "markdown" ? "markdown" : "json";
        const files = await collectMemoryFiles(maintenance.memory);
        const nowIso = new Date(maintenance.clock.now()).toISOString();
        const dateTag = nowIso.slice(0, 10);

        if (format === "markdown") {
            const sections = [
                `# Cosmos Memory Backup (${nowIso})`,
                "",
                ...files.flatMap((file) => [
                    `<!-- cosmos-memory-file: ${file.path} sha256=${file.hash} -->`,
                    `## memory/${file.path}`,
                    "",
                    file.content.trimEnd(),
                    "",
                ]),
            ];
            const body = sections.join("\n");
            return new Response(body, {
                status: 200,
                headers: {
                    "content-type": "text/markdown; charset=utf-8",
                    "content-disposition": `attachment; filename="cosmos-memory-backup-${dateTag}.md"`,
                    "cache-control": "no-store",
                },
            });
        }

        const payload = {
            schema: "cosmos.memory-backup/v1",
            exportedAt: nowIso,
            files: files.map((file) => ({
                path: file.path,
                hash: file.hash,
                byteSize: file.byteSize,
                content: file.content,
            })),
        };
        return new Response(JSON.stringify(payload, null, 2), {
            status: 200,
            headers: {
                "content-type": "application/json; charset=utf-8",
                "content-disposition": `attachment; filename="cosmos-memory-backup-${dateTag}.json"`,
                "cache-control": "no-store",
            },
        });
    });

    // SSE 实时心跳通道：严格登记 env.registerEventStream(close)，确保停机排空不挂起
    app.get("/events", (c) => {
        const encoder = new TextEncoder();
        let closed = false;
        let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;

        const closeStream = (): void => {
            if (closed) return;
            closed = true;
            try {
                controllerRef?.close();
            } catch {
                // 流可能已被客户端关闭
            }
        };

        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controllerRef = controller;
                c.env.registerEventStream(closeStream);
                const payload = JSON.stringify(buildWatchdogStatus(new Date().toISOString()));
                controller.enqueue(encoder.encode(`event: watchdog\ndata: ${payload}\n\n`));
            },
            cancel() {
                closeStream();
            },
        });

        return new Response(stream, {
            headers: {
                "content-type": "text/event-stream; charset=utf-8",
                "cache-control": "no-cache, no-transform",
                connection: "keep-alive",
            },
        });
    });

    return app;
}

export const workbenchShellBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: cosmosSafeHtmlKey},
            {key: stateRootKey},
            {key: cosmosStorageKey},
            {key: cosmosMediaKey},
            {key: cosmosAgentKey},
            {key: clockKey},
        ],
        remoteProvides: [cosmosWorkbenchContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const safeHtml = context.services.require(cosmosSafeHtmlKey);
            const maintenance: MaintenanceDeps = {
                stateRoot: context.services.require(stateRootKey).path,
                storage: context.services.require(cosmosStorageKey),
                media: context.services.require(cosmosMediaKey),
                memory: context.services.require(cosmosAgentKey).memory,
                clock: context.services.require(clockKey),
            };
            return {
                remote: [provideRemote(cosmosWorkbenchContract, () => ({
                    methods: {
                        getSample: async ({mode}, ctx) => ctx.ok(buildSamplePayload(mode ?? "sample", safeHtml, new Date().toISOString())),
                    },
                }))],
                contributions: {
                    [HTTP_ROUTES_POINT]: {
                        [descriptor.id]: createWorkbenchHttpRoutes(safeHtml, maintenance),
                    },
                },
            };
        },
    })],
};
