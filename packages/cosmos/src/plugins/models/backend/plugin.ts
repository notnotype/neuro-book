import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {Hono} from "hono";

import {openCredentials} from "@notnotype/nb-harness/models";
import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import type {ProviderProxy} from "@notnotype/nb-models/config";
import {createModelsCore, ICON_NAME} from "@notnotype/nb-models/core";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {startupEnvKey, stateRootKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosModelsContract, cosmosModelsKey} from "../shared/contracts";
import {createCosmosModelsConfigStore, createFileIconStore, createFileSourceStore, loadInstallSecret} from "./store";

function createModelIconRoutes(stateRoot: string): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);
    app.get("/icons/:name", async (c) => {
        const name = c.req.param("name");
        if (!ICON_NAME.test(name)) {
            return c.json({error: {code: "not-found", message: "图标不存在"}}, 404);
        }
        try {
            const bytes = await readFile(join(stateRoot, "agent", "provider-icons", name));
            return new Response(bytes, {
                headers: {
                    "content-type": "image/png",
                    "content-security-policy": "sandbox",
                    "x-content-type-options": "nosniff",
                    "cache-control": "private, max-age=31536000, immutable",
                },
            });
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return c.json({error: {code: "not-found", message: "图标不存在"}}, 404);
            }
            throw error;
        }
    });
    return app;
}

export const modelsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: cosmosSettingsKey},
            {key: stateRootKey},
            {key: startupEnvKey},
            {key: cosmosNetworkKey},
        ],
        provides: [cosmosModelsKey],
        remoteProvides: [cosmosModelsContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const record = (level: "info" | "warn", event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                diagnostics.record({level, event, message, ...(data ? {data} : {}), source: {plugin: descriptor.id}});
            };

            const stateRoot = context.services.require(stateRootKey).path;
            const agentRoot = join(stateRoot, "agent");
            const credentials = await openCredentials(join(agentRoot, "credentials.db"));
            context.scope.register({
                kind: "credential-store",
                label: `${descriptor.id} credentials`,
                value: credentials,
                release: (value) => value.close(),
            });

            const env = context.services.require(startupEnvKey).env;
            const rawCatalogUrl = env.COSMOS_MODELS_CATALOG_URL;
            const catalogUrl = rawCatalogUrl === undefined
                ? {}
                : {catalogUrl: rawCatalogUrl.trim() === "" ? null : rawCatalogUrl.trim()};
            const network = context.services.require(cosmosNetworkKey);
            const routeFor = (proxy: ProviderProxy | null) => network.routeFor(proxy ?? undefined);
            const settings = context.services.require(cosmosSettingsKey);

            const core = createModelsCore({
                config: createCosmosModelsConfigStore(settings),
                credentials,
                env,
                ...catalogUrl,
                routeFor,
                secret: await loadInstallSecret(join(agentRoot, "identity.key")),
                icons: createFileIconStore(stateRoot),
                sources: createFileSourceStore(stateRoot),
                record,
            });
            context.scope.register({
                kind: "models-core",
                label: `${descriptor.id} core`,
                value: core,
                release: (value) => value.close(),
            });
            await core.start();

            return {
                services: [provideService(cosmosModelsKey, core.service)],
                remote: [provideRemote(cosmosModelsContract, (consumer) => core.remote(consumer))],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createModelIconRoutes(stateRoot)}},
            };
        },
    })],
};
