import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {JsonValue} from "@notnotype/nb-workflow";

import {cosmosMediaKey} from "cosmos/plugins/media/shared/contracts";
import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import {cosmosWorkflowsKey} from "cosmos/plugins/workflows/shared/contracts";
import {clockKey} from "cosmos/shared/host";
import {apiError, readBody} from "cosmos/shared/http";
import {registerWorkflowJob, startIntervalTimer} from "cosmos/shared/workflow-jobs";

import {descriptor} from "../plugin";
import {
    BILIBILI_SETTING_KEYS,
    BilibiliCollectBodySchema,
    BilibiliConfigPatchSchema,
    cosmosBilibiliKey,
} from "../shared/contracts";
import type {BilibiliCollectResult, CosmosBilibiliService} from "../shared/contracts";
import {createBilibiliCollector} from "./collector";

function createBilibiliRoutes(
    service: CosmosBilibiliService,
    collectViaWorkflow: (stream: "rcmd" | "dynamic" | "all") => Promise<BilibiliCollectResult>,
): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/status", async (c) => c.json(await service.status()));

    app.patch("/config", async (c) => {
        const patch = await readBody(c, BilibiliConfigPatchSchema);
        return c.json(await service.updateConfig(patch));
    });

    app.post("/auth/qrcode", async (c) => {
        try {
            return c.json(await service.generateQrCode());
        } catch (error) {
            throw apiError(502, "qrcode_failed", error instanceof Error ? error.message : "Failed to generate QR code.");
        }
    });

    app.get("/auth/poll", async (c) => {
        const key = c.req.query("key") ?? "";
        if (key.trim() === "") throw apiError(400, "missing_key", "Query parameter key is required.");
        return c.json(await service.pollQrCode(key));
    });

    app.post("/auth/probe", async (c) => c.json(await service.probe()));

    app.post("/auth/logout", async (c) => c.json(await service.logout()));

    app.post("/collect", async (c) => {
        let stream: "rcmd" | "dynamic" | "all" = "all";
        const contentType = c.req.header("content-type") ?? "";
        if (contentType.includes("application/json")) {
            const body = await readBody(c, BilibiliCollectBodySchema);
            stream = body.stream ?? "all";
        }
        return c.json(await collectViaWorkflow(stream));
    });

    return app;
}

export const bilibiliBackendPlugin: PluginDefinition = {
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
            {key: cosmosSettingsKey},
            {key: cosmosWorkflowsKey},
            {key: clockKey},
        ],
        provides: [cosmosBilibiliKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const settings = context.services.require(cosmosSettingsKey);
            const workflows = context.services.require(cosmosWorkflowsKey);
            const clock = context.services.require(clockKey);

            const service = createBilibiliCollector({
                storage: context.services.require(cosmosStorageKey),
                secrets: context.services.require(cosmosSecretsKey),
                network: context.services.require(cosmosNetworkKey),
                media: context.services.require(cosmosMediaKey),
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

            const collectJob = registerWorkflowJob<{stream: "rcmd" | "dynamic" | "all"}, JsonValue>(
                workflows,
                "cosmos.bilibili.collect",
                async ({stream}) => {
                    const result = await service.collect(stream, "manual");
                    return {
                        status: result.status,
                        reason: result.reason,
                        streams: result.streams.map((entry) => ({...entry})),
                    };
                },
            );
            const collectDueJob = registerWorkflowJob<{tick: number}, JsonValue>(
                workflows,
                "cosmos.bilibili.collect-due",
                async () => {
                    const result = await service.collectDue();
                    return {
                        status: result.status,
                        reason: result.reason,
                        streams: result.streams.map((entry) => ({...entry})),
                    };
                },
            );

            const tickSeconds = Math.max(1, settings.get<number>(BILIBILI_SETTING_KEYS.tickSeconds, 60));
            const timer = startIntervalTimer(
                clock,
                tickSeconds * 1000,
                async () => {
                    if (!(await service.hasDue())) return;
                    await collectDueJob.run({tick: clock.now()});
                },
                (error) => diagnostics.record({
                    level: "warn",
                    event: "cosmos.bilibili.tick-failed",
                    message: "Scheduled Bilibili collection pass failed",
                    error,
                    source: {plugin: descriptor.id},
                }),
            );
            context.scope.register({
                kind: "bilibili-timer",
                label: `${descriptor.id} scheduler`,
                value: timer,
                release: (value) => value.stop(),
            });

            const routes = createBilibiliRoutes(
                service,
                async (stream) => (await collectJob.run({stream})) as unknown as BilibiliCollectResult,
            );
            return {
                services: [provideService(cosmosBilibiliKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}},
            };
        },
    })],
};
