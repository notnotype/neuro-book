import type {Database} from "bun:sqlite";

import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {JsonValue} from "@notnotype/nb-workflow";

import {cosmosMediaKey} from "cosmos/plugins/media/shared/contracts";
import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosSafeHtmlKey} from "cosmos/plugins/safe-html/shared/contracts";
import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import {cosmosWorkflowsKey} from "cosmos/plugins/workflows/shared/contracts";
import {clockKey} from "cosmos/shared/host";
import {apiError, intQuery, readBody} from "cosmos/shared/http";
import {registerWorkflowJob, startIntervalTimer} from "cosmos/shared/workflow-jobs";

import {descriptor} from "../plugin";
import {
    cosmosRssKey,
    RSS_SETTING_KEYS,
    RssProbeBodySchema,
    RssSourceBodySchema,
    RssSourcePatchSchema,
} from "../shared/contracts";
import type {CosmosRssService, RssCollectResult} from "../shared/contracts";
import {createRssCollector} from "./collector";

function createRssRoutes(service: CosmosRssService, collectSource: (sourceId: string) => Promise<RssCollectResult>, db: Database): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/sources", (c) => c.json({sources: service.listSources()}));

    app.post("/sources", async (c) => {
        const body = await readBody(c, RssSourceBodySchema);
        try {
            return c.json({source: await service.addSource(body)}, 201);
        } catch (error) {
            throw apiError(400, "invalid-source", error instanceof Error ? error.message : "Invalid source.");
        }
    });

    app.get("/sources/:id", (c) => {
        const source = service.getSource(c.req.param("id"));
        if (source === null) throw apiError(404, "not-found", "Source not found.");
        return c.json({source});
    });

    app.patch("/sources/:id", async (c) => {
        const patch = await readBody(c, RssSourcePatchSchema);
        try {
            const source = await service.updateSource(c.req.param("id"), patch);
            if (source === null) throw apiError(404, "not-found", "Source not found.");
            return c.json({source});
        } catch (error) {
            if (error instanceof Error && "getResponse" in error) throw error;
            throw apiError(400, "invalid-source", error instanceof Error ? error.message : "Invalid source.");
        }
    });

    app.delete("/sources/:id", async (c) => {
        const removed = await service.removeSource(c.req.param("id"));
        if (!removed) throw apiError(404, "not-found", "Source not found.");
        return c.json({removed: true});
    });

    app.post("/probe", async (c) => c.json(await service.probe(await readBody(c, RssProbeBodySchema))));

    app.post("/sources/:id/collect", async (c) => {
        const id = c.req.param("id");
        if (service.getSource(id) === null) throw apiError(404, "not-found", "Source not found.");
        return c.json(await collectSource(id));
    });

    app.get("/sources/:id/runs", (c) => {
        const id = c.req.param("id");
        if (service.getSource(id) === null) throw apiError(404, "not-found", "Source not found.");
        const limit = intQuery(c.req.query("limit"), 20, 1, 100);
        const runs = db.query<{
            id: string; trigger_kind: string; status: string; fetched_count: number; created_count: number;
            updated_count: number; duplicate_count: number; error_code: string | null; started_at: number; finished_at: number | null;
        }, [string, number]>(
            `SELECT id, trigger_kind, status, fetched_count, created_count, updated_count, duplicate_count, error_code, started_at, finished_at
             FROM ingest_runs WHERE source_id = ? ORDER BY started_at DESC, id DESC LIMIT ?`,
        ).all(id, limit).map((row) => ({
            id: row.id,
            trigger: row.trigger_kind,
            status: row.status,
            fetched: row.fetched_count,
            created: row.created_count,
            updated: row.updated_count,
            duplicates: row.duplicate_count,
            errorCode: row.error_code,
            startedAt: row.started_at,
            finishedAt: row.finished_at,
        }));
        return c.json({runs});
    });

    return app;
}

export const rssBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: cosmosStorageKey},
            {key: cosmosSecretsKey},
            {key: cosmosNetworkKey},
            {key: cosmosMediaKey},
            {key: cosmosSafeHtmlKey},
            {key: cosmosSettingsKey},
            {key: cosmosWorkflowsKey},
            {key: clockKey},
        ],
        provides: [cosmosRssKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const storage = context.services.require(cosmosStorageKey);
            const settings = context.services.require(cosmosSettingsKey);
            const workflows = context.services.require(cosmosWorkflowsKey);
            const clock = context.services.require(clockKey);

            const service = createRssCollector({
                storage,
                secrets: context.services.require(cosmosSecretsKey),
                network: context.services.require(cosmosNetworkKey),
                media: context.services.require(cosmosMediaKey),
                safeHtml: context.services.require(cosmosSafeHtmlKey),
                settings,
                clock,
                report: (event, message, data) => diagnostics.record({
                    level: "warn",
                    event,
                    message,
                    ...(data ? {data} : {}),
                    source: {plugin: descriptor.id},
                }),
            });

            // 手动与定时采集都经 cosmos.workflows 运行，状态与结果可在工作流面板追踪。
            const collectSourceJob = registerWorkflowJob<{sourceId: string}, JsonValue>(
                workflows,
                "cosmos.rss.collect-source",
                async ({sourceId}) => ({...(await service.collect(sourceId, "manual"))}),
            );
            const collectDueJob = registerWorkflowJob<{tick: number}, JsonValue>(
                workflows,
                "cosmos.rss.collect-due",
                async () => ({results: (await service.collectDue()).map((result) => ({...result}))}),
            );

            const tickSeconds = Math.max(1, settings.get<number>(RSS_SETTING_KEYS.tickSeconds, 60));
            const timer = startIntervalTimer(
                clock,
                tickSeconds * 1000,
                async () => {
                    // 空转的 tick 不登记工作流运行：否则每分钟一条持久记录，没有到期源时也照写。
                    if (!service.hasDue()) return;
                    await collectDueJob.run({tick: clock.now()});
                },
                (error) => diagnostics.record({
                    level: "warn",
                    event: "cosmos.rss.tick-failed",
                    message: "Scheduled RSS collection pass failed",
                    error,
                    source: {plugin: descriptor.id},
                }),
            );
            context.scope.register({
                kind: "rss-timer",
                label: `${descriptor.id} scheduler`,
                value: timer,
                release: (value) => value.stop(),
            });

            const routes = createRssRoutes(
                service,
                async (sourceId) => (await collectSourceJob.run({sourceId})) as unknown as RssCollectResult,
                storage.db,
            );
            return {
                services: [provideService(cosmosRssKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}},
            };
        },
    })],
};
