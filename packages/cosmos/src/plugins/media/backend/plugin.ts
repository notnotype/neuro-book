import {join} from "node:path";

import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import {clockKey, stateRootKey} from "cosmos/shared/host";
import {apiError} from "cosmos/shared/http";

import {descriptor} from "../plugin";
import {cosmosMediaKey} from "../shared/contracts";
import type {CosmosMediaService} from "../shared/contracts";
import {createMediaService} from "./service";

function createMediaRoutes(service: CosmosMediaService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    // 只读受控媒体读取：仅按库内已登记的 mediaId 提供本地缓存，严禁开放任意 URL 代理。
    app.get("/assets/:id", (c) => {
        const asset = service.readAsset(c.req.param("id"));
        if (asset === null) {
            throw apiError(404, "media_not_found", "Cached media asset not found.");
        }
        return new Response(asset.bytes.buffer as ArrayBuffer, {
            status: 200,
            headers: {
                "content-type": asset.mimeType,
                "content-length": String(asset.byteSize),
                "cache-control": "public, max-age=604800, immutable",
                "x-content-type-options": "nosniff",
                "content-security-policy": "default-src 'none'; sandbox",
            },
        });
    });

    app.get("/stats", (c) => {
        return c.json(service.stats());
    });

    app.post("/prune", async (c) => {
        let maxAgeDays = 30;
        try {
            const body = (await c.req.json()) as Record<string, unknown>;
            if (typeof body?.maxAgeDays === "number" && Number.isFinite(body.maxAgeDays) && body.maxAgeDays >= 0) {
                maxAgeDays = body.maxAgeDays;
            }
        } catch {
            // 无 body 时使用默认 30 天
        }
        return c.json(service.pruneExpired({maxAgeDays}));
    });

    return app;
}

export const mediaBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: stateRootKey},
            {key: cosmosStorageKey},
            {key: cosmosNetworkKey},
            {key: clockKey},
        ],
        provides: [cosmosMediaKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const stateRoot = context.services.require(stateRootKey).path;
            const service = createMediaService({
                storage: context.services.require(cosmosStorageKey),
                network: context.services.require(cosmosNetworkKey),
                cacheDir: join(stateRoot, "media-cache"),
                clock: context.services.require(clockKey),
            });
            return {
                services: [provideService(cosmosMediaKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createMediaRoutes(service)}},
            };
        },
    })],
};
