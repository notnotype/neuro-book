import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {cosmosAgentKey} from "cosmos/plugins/agent/shared/contracts";
import {cosmosQqKey} from "cosmos/plugins/channels-qq/shared/contracts";
import {cosmosRssKey} from "cosmos/plugins/collectors-rss/shared/contracts";
import {cosmosDigestKey} from "cosmos/plugins/digest/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {cosmosWatchdogKey} from "cosmos/plugins/watchdog/shared/contracts";
import {clockKey} from "cosmos/shared/host";
import {apiError, readBody} from "cosmos/shared/http";

import {descriptor} from "../plugin";
import {cosmosOnboardingKey, Stage1BodySchema, Stage2BodySchema} from "../shared/contracts";
import type {CosmosOnboardingService} from "../shared/contracts";
import {createOnboardingService} from "./service";

function createOnboardingRoutes(service: CosmosOnboardingService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/status", async (c) => c.json(await service.status()));

    app.post("/stage1", async (c) => {
        const body = await readBody(c, Stage1BodySchema);
        const result = await service.submitStage1(body);
        if (!result.ok) throw apiError(result.code === "invalid_profile" || result.code === "invalid_connection" ? 400 : 500, result.code, result.message);
        return c.json(result.status);
    });

    app.post("/stage2", async (c) => {
        const body = await readBody(c, Stage2BodySchema);
        const result = await service.runStage2(body.rssSources === undefined ? {} : {rssSources: body.rssSources});
        if (!result.ok) throw apiError(409, result.code, result.message);
        return c.json(result.log);
    });

    return app;
}

export const onboardingBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: cosmosAgentKey},
            {key: cosmosQqKey},
            {key: cosmosRssKey},
            {key: cosmosWatchdogKey},
            {key: cosmosDigestKey},
            {key: cosmosSettingsKey},
            {key: clockKey},
        ],
        provides: [cosmosOnboardingKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const service = createOnboardingService({
                agent: context.services.require(cosmosAgentKey),
                qq: context.services.require(cosmosQqKey),
                rss: context.services.require(cosmosRssKey),
                watchdog: context.services.require(cosmosWatchdogKey),
                digest: context.services.require(cosmosDigestKey),
                settings: context.services.require(cosmosSettingsKey),
                clock: context.services.require(clockKey),
            });
            return {
                services: [provideService(cosmosOnboardingKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createOnboardingRoutes(service)}},
            };
        },
    })],
};
