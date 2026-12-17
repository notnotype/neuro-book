import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosSafeHtmlKey} from "cosmos/plugins/safe-html/shared/contracts";
import type {CosmosSafeHtmlService} from "cosmos/plugins/safe-html/shared/contracts";

import {descriptor} from "../plugin";
import {cosmosWorkbenchContract} from "../shared/contracts";
import {buildSamplePayload, buildWatchdogStatus} from "./seed";
import type {SampleMode} from "../shared/dto";

function createWorkbenchHttpRoutes(safeHtml: CosmosSafeHtmlService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/status", (c) => {
        const rawMode = c.req.query("mode");
        const mode: SampleMode = rawMode === "empty" || rawMode === "degraded" ? rawMode : "sample";
        return c.json(buildSamplePayload(mode, safeHtml, new Date().toISOString()));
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
        dependencies: [{key: diagnosticsKey}, {key: cosmosSafeHtmlKey}],
        remoteProvides: [cosmosWorkbenchContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const safeHtml = context.services.require(cosmosSafeHtmlKey);
            return {
                remote: [provideRemote(cosmosWorkbenchContract, () => ({
                    methods: {
                        getSample: async ({mode}, ctx) => ctx.ok(buildSamplePayload(mode ?? "sample", safeHtml, new Date().toISOString())),
                    },
                }))],
                contributions: {
                    [HTTP_ROUTES_POINT]: {
                        [descriptor.id]: createWorkbenchHttpRoutes(safeHtml),
                    },
                },
            };
        },
    })],
};
